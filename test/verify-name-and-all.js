/**
 * 回归验证：文件列表按文件名过滤 + 「不选库 = 查全部知识库」。
 *
 * 用法：UCAP_KB_TOKEN=xxx node test/verify-name-and-all.js
 *
 * 覆盖：
 *   1. wildcardName 纯函数（* 包装 / 已带 * 不重复包装 / 空串）
 *   2. client.listKnowledgeBaseDocs({ name }) —— 裸关键词能命中（修复前恒 0 条）
 *   3. client.listKnowledgeBases({ name })    —— 裸关键词命中（kb/list 不能加 *）
 *   4. client.searchKnowledge 不传库          —— scope=all，分片 > 0
 *   5. 插件工具 ucap_kb_list_kb_files({ name })   —— 命中
 *   6. 插件工具 ucap_kb_search_knowledge 不传 ID  —— scope=all，分片 > 0
 *   7. 路由 /api/ucap-kb/docs?name=               —— 命中
 *   8. 路由 /api/ucap-kb/search（kbIds=[]）        —— ok，scope=all
 */
const { EventEmitter } = require('events')
const ucapKb = require('../lib/ucap-kb-api')

const TOKEN = process.env.UCAP_KB_TOKEN
const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
const KB_ID = process.env.UCAP_KB_ID || '2122167041704177666'
const KEYWORD = '冠盛'
const QUERY = '冠盛二期 多级管理员 授权粒度'

if (!TOKEN) { console.error('需要 UCAP_KB_TOKEN 环境变量'); process.exit(1) }

let failures = 0
function check(label, cond, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

function makeCtx() {
  const tools = []
  const routes = []
  let record = null
  const creds = {
    async readRecord() { return record },
    async modifyRecord(_k, mutate) { record = await mutate(record); return record },
    async deleteRecord() { record = null },
  }
  const ctx = {
    tools: { register: (def) => { tools.push(def); return () => {} } },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    on: () => () => {},
    get: (k) => (k === 'credentials' ? creds : undefined),
    fiber: { entry: { id: 'dsh-ucap-kb' } },
    inject: (names, cb) => {
      if (names.includes('webServer')) {
        cb({ effect: (fn) => { fn(); return () => {} }, webServer: { register: (r) => { routes.push(r); return () => {} } } })
      }
      if (names.includes('systemPrompt')) {
        cb({ effect: (fn) => { fn(); return () => {} }, systemPrompt: { section: () => () => {} } })
      }
    },
  }
  return { ctx, tools, routes }
}

function makeReq(method, url, body) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = {}
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.from(JSON.stringify(body)))
    req.emit('end')
  })
  return req
}

function makeRes() {
  return {
    statusCode: 0, headers: null, body: '',
    writeHead(s, h) { this.statusCode = s; this.headers = h },
    end(c) { if (c) this.body += c },
  }
}

async function callRoute(routes, method, url, body) {
  const res = makeRes()
  await routes[0].handler(makeReq(method, url, body), res)
  return { status: res.statusCode, body: JSON.parse(res.body) }
}

async function main() {
  // token 失效就直接跳过（这不是插件回归，是需要重新绑定）
  try {
    await ucapKb.createClient({ baseUrl: BASE, token: TOKEN }).listKnowledgeBases({ pageNo: 1, pageSize: 1 })
  } catch (e) {
    if (ucapKb.isAuthError(e)) {
      console.log('\n跳过：UCAP_KB_TOKEN 已失效（' + String(e.message).slice(0, 60) + '…）')
      console.log('请重新登录开普云助手，更新 UCAP_KB_TOKEN 后重跑。')
      process.exit(0)
    }
    throw e
  }

  // ── 1. 纯函数 ──────────────────────────────────────────
  console.log('\n=== 1. wildcardName')
  check('裸词包成 *词*', ucapKb.wildcardName('冠盛') === '*冠盛*', ucapKb.wildcardName('冠盛'))
  check('已带 * 不重复包装', ucapKb.wildcardName('*冠盛*') === '*冠盛*', ucapKb.wildcardName('*冠盛*'))
  check('半通配也保留', ucapKb.wildcardName('冠盛*') === '冠盛*', ucapKb.wildcardName('冠盛*'))
  check('空串仍为空', ucapKb.wildcardName('') === '' && ucapKb.wildcardName(null) === '' && ucapKb.wildcardName(undefined) === '')

  // ── 2/3. client 层 ─────────────────────────────────────
  const client = ucapKb.createClient({ baseUrl: BASE, token: TOKEN })

  console.log('\n=== 2. client.listKnowledgeBaseDocs(name)')
  const docsBare = await client.listKnowledgeBaseDocs({ kbId: KB_ID, name: KEYWORD, parentId: '0' })
  check('裸关键词命中（修复前 0 条）', docsBare.total > 0, 'total=' + docsBare.total + ' names=' + docsBare.items.map((d) => d.name).join('|'))
  const docsStar = await client.listKnowledgeBaseDocs({ kbId: KB_ID, name: '*' + KEYWORD + '*', parentId: '0' })
  check('显式 *词* 结果一致', docsStar.total === docsBare.total, 'total=' + docsStar.total)

  console.log('\n=== 3. client.listKnowledgeBases(name)（kb/list 保持裸词）')
  const kbBare = await client.listKnowledgeBases({ name: '多库', pageSize: 200 })
  check('裸关键词命中知识库', kbBare.total > 0, 'total=' + kbBare.total)
  const kbStar = await client.listKnowledgeBases({ name: '*多库*', pageSize: 200 })
  check('传 *多库* 仍是 0 条（确认没被误改）', kbStar.total === 0, 'total=' + kbStar.total)

  // ── 4. client.searchKnowledge 不传库 ───────────────────
  console.log('\n=== 4. client.searchKnowledge 不传库 → 全部库')
  const t0 = Date.now()
  const all = await client.searchKnowledge({ query: QUERY })
  check('scope=all', all.scope === 'all', 'scope=' + all.scope + ' 库数=' + all.knowledgeBases.length)
  check('拿到分片', all.chunks.length > 0, 'chunks=' + all.chunks.length + ' 用时=' + (Date.now() - t0) + 'ms')
  check('全部库检索时 knowledgeBases 为空（由服务端解析全部库）',
    Array.isArray(all.knowledgeBases) && all.knowledgeBases.length === 0,
    '知识库数=' + all.knowledgeBases.length)

  // ── 5-8. 插件层（工具 + 路由） ─────────────────────────
  const { ctx, tools, routes } = makeCtx()
  require('../lib/index.js').apply(ctx, { baseUrl: BASE })
  const auth = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: TOKEN, baseUrl: BASE })
  check('auth 成功', auth.body.ok === true, JSON.stringify(auth.body).slice(0, 160))

  console.log('\n=== 5. 工具 ucap_kb_list_kb_files({ name })')
  const filesTool = tools.find((t) => t.name === 'ucap_kb_list_kb_files')
  const filesOut = JSON.parse((await filesTool.execute({ knowledge_base_id: KB_ID, name: KEYWORD })).text)
  check('工具按文件名命中', filesOut.ok && filesOut.total > 0, JSON.stringify(filesOut).slice(0, 200))

  console.log('\n=== 6. 工具 ucap_kb_search_knowledge 不传 ID')
  const searchTool = tools.find((t) => t.name === 'ucap_kb_search_knowledge')
  const searchOut = JSON.parse((await searchTool.execute({ query: QUERY })).text)
  check('工具不传 ID 也能检索', searchOut.ok && searchOut.matched > 0,
    'scope=' + searchOut.scope + ' matched=' + searchOut.matched + ' kb=' + (searchOut.knowledgeBases || []).length)

  console.log('\n=== 7. 路由 /api/ucap-kb/docs?name=')
  const docsRoute = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=' + KB_ID + '&parentId=0&pageNo=1&pageSize=100&name=' + encodeURIComponent(KEYWORD))
  check('路由按文件名命中', docsRoute.body.ok && docsRoute.body.items.length > 0,
    'items=' + (docsRoute.body.items || []).length + ' total=' + docsRoute.body.total)

  console.log('\n=== 8. 路由 /api/ucap-kb/search（kbIds=[]）')
  const searchRoute = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: QUERY, kbIds: [] })
  check('路由不选库也能检索', searchRoute.body.ok === true && searchRoute.body.matched > 0,
    'scope=' + searchRoute.body.scope + ' matched=' + searchRoute.body.matched)

  console.log('\n结果：' + (failures === 0 ? '全部 PASS' : failures + ' 项 FAIL'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exit(1) })