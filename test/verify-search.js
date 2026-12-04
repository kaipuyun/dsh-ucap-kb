/**
 * 回归验证：语义检索（/api/ucap-kb/search）的真实链路，面板与 agent 工具共用一次整批逻辑。
 *
 * 关键约定：不管选 0 个、1 个还是多个知识库，都只发一次 chatForSearch。
 *   · 不选库  → 不传 vars.knowledges，服务端自行解析全部库
 *   · 选了库  → ID 整批放进 vars.knowledges
 *
 *   A. 选两个库 → 1 次请求、整批带 2 个 ID
 *   B. 不选库   → 1 次请求、不带 ID、scope=all
 *   C. 只选一个库 → 片段直接用该库标来源（单库来源是确定的）
 *   D. 选中的库都不存在 → not_found
 *   E. 部分库不存在 → 跳过并记在 skippedKnowledgeBaseIds
 *   F. 上游按库分组返回（{ <kbId>: [...] }）→ 片段自动带上 kbId / kbName
 *   G. 上游报错 → 原样透出（不再有「个别库失败只跳过」）
 *   H. 空问题 → invalid
 *   I. agent 工具同样一次整批
 *   J. 真实返回结构（projectId / projectName / shardPointId / corpusName）→ 能标出库名与文件名
 *   K. 上游给 20 条：面板全出、agent 工具按 toolLimit 截 10 条（可要更少）
 *
 * 全部走本地 mock 上游，不需要真实环境、不依赖 UCAP_KB_TOKEN。
 *
 * 用法：node test/verify-search.js
 */
const http = require('http')
const { EventEmitter } = require('events')

let failures = 0
function check(label, cond, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

const KBS = [
  { id: 'kb1', name: '库一' },
  { id: 'kb2', name: '库二' },
  { id: 'kb3', name: '库三' },
]

function chunkFor(tag) {
  return {
    fileName: 'file-' + tag + '.pdf',
    content: '这是 ' + tag + ' 的原文片段，用来验证来源标注。',
    pointId: 'point-' + tag,
  }
}

/** 线上真实返回的一条分片（只留与本用例相关的字段，正文截短） */
const REAL_CHUNK = {
  corpusName: 'Q4工作内容.txt',
  fileName: 'Q4工作内容.txt',
  fileCharSize: 24971,
  projectType: 1,
  type: 'ES',
  content: '判断逻辑错误，导致搜索时报错。整篇正文……',
  metadataId: '2126148064814383105',
  score: 0.21617697,
  corpusId: '2126148062862704642',
  documentFieldId: '1002',
  shardContent: '装机【可自动化】\n1. 调用SDK-SERVER生成一对公私钥……',
  resultScore: 0.21617697,
  documentId: '2126148076805898242',
  strategyId: '1',
  fields: {},
  projectName: '我的知识库11',
  projectId: '2125900335931260929',
  shardPointId: '834b05cb-2293-421f-9bf7-8752a61f2d3a',
  order: 0,
}

/** 记录 chatForSearch 的请求体，按 vars / query 造分片 */
function startServer() {
  const calls = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      let parsed = null
      try { parsed = body ? JSON.parse(body) : null } catch { /* 非 JSON */ }
      calls.push({ method: req.method, url: req.url, body: parsed })

      const send = (payload) => {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(payload))
      }
      const ids = parsed && parsed.vars && Array.isArray(parsed.vars.knowledges) ? parsed.vars.knowledges : []
      const q = String((parsed && parsed.query) || '')

      if (req.url.startsWith('/api/v1/kb/list')) {
        return send({ success: true, code: 200, message: '', result: { total: KBS.length, records: KBS } })
      }
      if (req.url.startsWith('/api/v1/kb/queryById')) {
        const id = new URL(req.url, 'http://x').searchParams.get('id')
        const kb = KBS.find((k) => k.id === id)
        if (!kb) return send({ success: false, code: 404, message: '知识库不存在', result: null })
        return send({ success: true, code: 200, message: '', result: kb })
      }
      if (req.url.startsWith('/api/v1/model/chatForSearch')) {
        // 上游报错：整批都失败
        if (ids.includes('kb3')) return send({ success: false, code: 500, message: '未找到对应智能体', result: null })
        // 上游一次给 20 条（智能体召回数量配成 20 时的规模）
        if (q.includes('20条')) {
          const many = []
          for (let i = 1; i <= 20; i++) many.push(chunkFor('p' + i))
          return send({ success: true, code: 200, message: '', result: many })
        }
        // 真实形态：平铺数组，但每条分片自带 projectId / projectName
        if (q.includes('真实')) return send({ success: true, code: 200, message: '', result: [REAL_CHUNK] })
        // 按库分组返回：{ <kbId>: [分片] }
        if (q.includes('分组')) {
          const grouped = {}
          for (const id of ids) grouped[id] = [chunkFor(id)]
          return send({ success: true, code: 200, message: '', result: grouped })
        }
        // 常见形态：平铺数组，分片里没有库标识
        return send({ success: true, code: 200, message: '', result: [chunkFor(ids[0] || 'all')] })
      }
      return send({ success: false, code: 404, message: 'no route ' + req.url })
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({ server, calls, baseUrl: 'http://127.0.0.1:' + server.address().port }))
  })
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
  return { ctx, tools, routes, creds }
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
const searchesOf = (calls) => calls.filter((c) => c.url.startsWith('/api/v1/model/chatForSearch'))

async function main() {
  const { server, calls, baseUrl } = await startServer()
  try {
    const { ctx, tools, routes, creds } = makeCtx()
    require('../lib/index.js').apply(ctx, { baseUrl })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'api-key', key: 'tk' }))

    console.log('\n=== A. 选两个库：一次请求、整批传 ID')
    calls.length = 0
    const two = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '补贴标准', kbIds: ['kb1', 'kb2'] })
    const searches = searchesOf(calls)
    check('只发一次 chatForSearch', searches.length === 1, 'calls=' + searches.length)
    check('一次带上两个库 ID', JSON.stringify(searches[0].body.vars.knowledges) === JSON.stringify(['kb1', 'kb2']),
      JSON.stringify(searches[0].body.vars))
    check('结果 ok', two.body.ok === true, JSON.stringify(two.body).slice(0, 120))
    check('scope=selected', two.body.scope === 'selected')
    check('多库且上游没给库标识时不瞎标来源',
      two.body.chunks.length === 1 && two.body.chunks[0].kbId === undefined && two.body.chunks[0].kbName === undefined,
      JSON.stringify(two.body.chunks[0]))

    console.log('\n=== B. 不选库：一次请求、不带 ID、scope=all')
    calls.length = 0
    const all = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '补贴标准', kbIds: [] })
    const allSearches = searchesOf(calls)
    check('只发一次 chatForSearch', allSearches.length === 1, 'calls=' + allSearches.length)
    check('请求体里没有 vars.knowledges', !(allSearches[0].body.vars && allSearches[0].body.vars.knowledges),
      JSON.stringify(allSearches[0].body))
    check('scope=all', all.body.scope === 'all')
    check('有片段返回', all.body.chunks.length === 1, 'chunks=' + all.body.chunks.length)

    console.log('\n=== C. 只选一个库：直接用该库标来源')
    calls.length = 0
    const one = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '补贴标准', kbIds: ['kb1'] })
    check('只发一次 chatForSearch', searchesOf(calls).length === 1)
    check('片段带 kbId', one.body.chunks[0].kbId === 'kb1', String(one.body.chunks[0].kbId))
    check('片段带库名', one.body.chunks[0].kbName === '库一', String(one.body.chunks[0].kbName))

    console.log('\n=== D. 选中的库都不存在')
    const none = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: 'x', kbIds: ['ghost'] })
    check('返回 not_found', none.body.ok === false && none.body.error === 'not_found', JSON.stringify(none.body))

    console.log('\n=== E. 部分库不存在：跳过不拖累')
    const partial = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: 'x', kbIds: ['kb1', 'ghost'] })
    check('仍然返回结果', partial.body.ok === true && partial.body.chunks.length === 1)
    check('跳过的库记在 skippedKnowledgeBaseIds',
      JSON.stringify(partial.body.skippedKnowledgeBaseIds) === JSON.stringify(['ghost']),
      JSON.stringify(partial.body.skippedKnowledgeBaseIds))

    console.log('\n=== F. 上游按库分组返回：自动补来源')
    const grouped = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '分组', kbIds: ['kb1', 'kb2'] })
    check('两条片段各带自己的 kbId',
      grouped.body.chunks.length === 2
      && grouped.body.chunks.map((c) => c.kbId).join(',') === 'kb1,kb2',
      JSON.stringify(grouped.body.chunks.map((c) => c.kbId)))
    check('库名按 kbId 回填',
      grouped.body.chunks.map((c) => c.kbName).join(',') === '库一,库二',
      JSON.stringify(grouped.body.chunks.map((c) => c.kbName)))

    console.log('\n=== G. 上游报错：原样透出')
    const boom = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: 'x', kbIds: ['kb3'] })
    check('ok:false', boom.body.ok === false, JSON.stringify(boom.body).slice(0, 120))
    check('message 是上游原话', boom.body.message === '未找到对应智能体', boom.body.message)

    console.log('\n=== H. 空问题')
    const empty = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '  ', kbIds: [] })
    check('返回 invalid', empty.body.ok === false && empty.body.error === 'invalid')

    console.log('\n=== I. agent 工具：同样一次整批')
    const tool = tools.find((t) => t.name === 'ucap_kb_search_knowledge')
    calls.length = 0
    const r = JSON.parse((await tool.execute({ query: '补贴标准', knowledge_base_ids: ['kb1', 'kb2'] })).text)
    check('工具返回 ok', r.ok === true && Array.isArray(r.chunks) && r.chunks.length === 1, JSON.stringify(r).slice(0, 120))
    check('工具也是一次请求', searchesOf(calls).length === 1, 'calls=' + searchesOf(calls).length)

    console.log('\n=== J. 真实返回结构：projectId / projectName / shardPointId')
    // 全部知识库：此时 r.knowledgeBases 为空，来源只能靠分片自带的 projectName
    const real = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '真实', kbIds: [] })
    const rc = real.body.chunks[0] || {}
    check('库名取自 projectName', rc.kbName === '我的知识库11', String(rc.kbName))
    check('全部库检索时 kbId 不填中台 ID', rc.kbId === undefined, String(rc.kbId))
    check('文件名取自 fileName', rc.fileName === 'Q4工作内容.txt', String(rc.fileName))
    check('正文取 shardContent 而不是整篇 content',
      rc.snippet.startsWith('装机【可自动化】'), String(rc.snippet).slice(0, 30))

    // 多库：库名不靠「选中列表」也能标出来，但仍然不能把中台 ID 当 kbId
    const realMulti = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '真实', kbIds: ['kb1', 'kb2'] })
    const rm = realMulti.body.chunks[0] || {}
    check('多库时仍按分片的 projectName 标来源', rm.kbName === '我的知识库11', String(rm.kbName))
    check('多库时 kbId 不填中台 ID', rm.kbId !== '2125900335931260929', String(rm.kbId))

    // 单库：分片必然属于该库 → 用助手 ID 回填，模型可直接拿去列文件
    const realOne = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '真实', kbIds: ['kb1'] })
    const ro = realOne.body.chunks[0] || {}
    check('单库时 kbId 回填成助手 ID', ro.kbId === 'kb1', String(ro.kbId))

    console.log('\n=== K. 上游给 20 条时的口径')
    const many = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '20条', kbIds: [] })
    check('面板不截断，20 条全返回', many.body.chunks.length === 20, 'chunks=' + many.body.chunks.length)
    check('matched = returned = 20', many.body.matched === 20 && many.body.returned === 20,
      many.body.matched + '/' + many.body.returned)
    calls.length = 0
    const toolMany = JSON.parse((await tool.execute({ query: '20条' })).text)
    check('agent 工具默认 10 条（toolLimit）', toolMany.returned === 10, 'returned=' + toolMany.returned)
    calls.length = 0
    const toolCap = JSON.parse((await tool.execute({ query: '20条', limit: 50 })).text)
    check('工具传超上限被夹到 toolLimitMax（20）', toolCap.returned === 20, 'returned=' + toolCap.returned)
    calls.length = 0
    const toolManyAsk = JSON.parse((await tool.execute({ query: '20条', limit: 20 })).text)
    check('模型按上游规模要 20 条就真给 20 条', toolManyAsk.returned === 20, 'returned=' + toolManyAsk.returned)
    check('没被截断时不写 truncated', toolManyAsk.truncated === undefined)
    calls.length = 0
    const toolFew = JSON.parse((await tool.execute({ query: '20条', limit: 3 })).text)
    check('工具可以要求更少（limit=3）', toolFew.returned === 3, 'returned=' + toolFew.returned)
    check('截断时明说 matched/returned 并带 note',
      toolFew.matched === 20 && toolFew.returned === 3 && toolFew.truncated === true
      && /命中共 20 条/.test(String(toolFew.note)), JSON.stringify(toolFew.note))
  } finally { server.close() }

  console.log('\n结果：' + (failures ? failures + ' 项 FAIL' : '全部 PASS'))
  process.exitCode = failures ? 1 : 0
}

main().catch((e) => { console.error(e); process.exitCode = 1 })
