/**
 * Host 半的接线自测：用一个假的 ctx 把插件 apply 起来，
 * 直接调 5 个工具和 /api/ucap-kb/* 的每个路由（真实请求打到开普云）。
 *
 * 目的：验证工具注册、路由前缀匹配、请求体解析、错误映射，
 *      不依赖 DSH web 服务的 peer 认证。
 */

const { EventEmitter } = require('events')
const fs = require('fs')
const path = require('path')

const TOKEN = process.env.UCAP_KB_TOKEN
const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'

if (!TOKEN) { console.error('需要 KPU_TOKEN 环境变量'); process.exit(1) }

// ── 假的 ctx ───────────────────────────────────────────────
function makeCreds(initial) {
  let record = initial || null
  return {
    async readRecord() { return record },
    async modifyRecord(_key, mutate) { record = await mutate(record); return record },
    async deleteRecord() { record = null },
    _state: () => record,
  }
}

function makeCtx(creds) {
  const tools = []
  const routes = []
  const sections = []
  const ctx = {
    tools: { register: (def) => { tools.push(def); return () => {} } },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    on: () => () => {},
    get: (key) => (key === 'credentials' ? creds : undefined),
    fiber: { entry: { id: 'dsh-ucap-kb' } },
    inject: (names, cb) => {
      if (names.includes('webServer')) {
        cb({
          effect: (fn) => { fn(); return () => {} },
          webServer: { register: (route) => { routes.push(route); return () => {} } },
        })
      }
      if (names.includes('systemPrompt')) {
        cb({
          effect: (fn) => { fn(); return () => {} },
          systemPrompt: { section: (s) => { sections.push(s); return () => {} } },
        })
      }
    },
  }
  return { ctx, tools, routes, sections }
}

// ── 假的 req / res ─────────────────────────────────────────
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
  const res = {
    statusCode: 0,
    headers: null,
    body: '',
    writeHead(status, headers) { this.statusCode = status; this.headers = headers },
    end(chunk) { if (chunk) this.body += chunk },
  }
  return res
}

async function callRoute(routes, method, url, body) {
  const route = routes[0]
  const res = makeRes()
  await route.handler(makeReq(method, url, body), res)
  let parsed = null
  try { parsed = JSON.parse(res.body) } catch { parsed = res.body }
  return { status: res.statusCode, body: parsed }
}

function show(label, value, max) {
  const s = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  console.log('\n=== ' + label)
  console.log(s.length > (max || 1200) ? s.slice(0, max || 1200) + '\n…' : s)
  return value
}

async function main() {
  const creds = makeCreds(null)
  const { ctx, tools, routes, sections } = makeCtx(creds)

  const plugin = require('../lib/index.js')
  console.log('plugin.name =', plugin.name, '| inject =', JSON.stringify(plugin.inject))
  plugin.apply(ctx, { baseUrl: BASE })

  console.log('注册的工具：', tools.map((t) => t.name).join(', '))
  console.log('注册的路由：', routes.map((r) => r.kind + ' ' + r.path).join(', '))
  console.log('系统提示 section：', sections.map((s) => s.name).join(', ') || '(无)')

  // 未配置 token 时，工具应给出明确的指引而不是崩
  const notConfigured = await tools.find((t) => t.name === 'ucap_kb_list_knowledge_bases').execute({})
  show('未配置 token 时的工具返回', notConfigured.text, 500)

  // 1) 状态
  show('GET /api/ucap-kb/status（未配置）', await callRoute(routes, 'GET', '/api/ucap-kb/status'))

  // 2) 保存 token（会先验证一次）
  const authRes = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: TOKEN, baseUrl: BASE })
  show('POST /api/ucap-kb/auth', authRes)

  // 3) 工具：知识库列表
  const kbTool = tools.find((t) => t.name === 'ucap_kb_list_knowledge_bases')
  const kbOut = await kbTool.execute({ page_size: 3 })
  const kbJson = JSON.parse(kbOut.text)
  show('工具 ucap_kb_list_knowledge_bases', { ok: kbJson.ok, total: kbJson.total, first: kbJson.knowledgeBases && kbJson.knowledgeBases[0] })

  const kb = kbJson.knowledgeBases.find((k) => k.name === '多库测试-10') || kbJson.knowledgeBases[0]

  // 4) 路线：知识库列表
  show('GET /api/ucap-kb/kbs', await callRoute(routes, 'GET', '/api/ucap-kb/kbs?pageNo=1&pageSize=2'), 800)

  // 5) 工具：文件列表
  const fileTool = tools.find((t) => t.name === 'ucap_kb_list_kb_files')
  const filesOut = await fileTool.execute({ knowledge_base_id: kb.id, page_size: 3 })
  show('工具 ucap_kb_list_kb_files', JSON.parse(filesOut.text), 900)

  // 6) 路线：文件列表
  show('GET /api/ucap-kb/docs', await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=' + kb.id + '&parentId=0&pageSize=2'), 700)

  // 7) 工具：检索（用已建索引的库）
  const allKbs = JSON.parse((await kbTool.execute({ page_size: 200 })).text).knowledgeBases
  const indexed = allKbs.find((k) => k.name === '新冠知识库')
  if (indexed) {
    const searchTool = tools.find((t) => t.name === 'ucap_kb_search_knowledge')
    const s = JSON.parse((await searchTool.execute({ query: '新冠肺炎有哪些症状？', knowledge_base_id: indexed.id, limit: 3 })).text)
    show('工具 ucap_kb_search_knowledge', { ok: s.ok, matched: s.matched, returned: s.returned, first: s.chunks && s.chunks[0] })
    show('POST /api/ucap-kb/search', await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '戴口罩', kbIds: [indexed.id] }), 600)
  } else {
    console.log('没找到「新冠知识库」，跳过检索测试')
  }

  // 8) 删除往返：先建临时文件夹，再用工具删掉
  const { rawRequest } = require('../lib/ucap-kb-api')
  await rawRequest(BASE, '/api/v1/kbdoc/add?kbId=' + kb.id, {
    method: 'POST', headers: { 'x-api-key': TOKEN },
    body: JSON.stringify({ name: 'dsh-ucap-kb-hosttest', type: 1, parentId: '0' }),
  })
  const docsRoute = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=' + kb.id + '&parentId=0&pageSize=200')
  const folder = docsRoute.body.items.find((d) => d.name === 'dsh-ucap-kb-hosttest')
  console.log('\n临时文件夹：', folder && folder.id)

  if (folder) {
    const delTool = tools.find((t) => t.name === 'ucap_kb_delete_kb_file')
    const noConfirm = JSON.parse((await delTool.execute({ file_id: folder.id })).text)
    show('删除工具：未确认时', noConfirm)
    const confirmed = JSON.parse((await delTool.execute({ file_id: folder.id, confirm: true })).text)
    show('删除工具：confirm=true', confirmed)
    const after = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=' + kb.id + '&parentId=0&pageSize=200')
    console.log('删干净了：', !after.body.items.some((d) => d.id === folder.id))
  }

  // 9) 未知路由
  show('GET /api/ucap-kb/nope', await callRoute(routes, 'GET', '/api/ucap-kb/nope'))

  // 10) 断开
  show('POST /api/ucap-kb/logout', await callRoute(routes, 'POST', '/api/ucap-kb/logout'))
  show('GET /api/ucap-kb/status（断开后）', await callRoute(routes, 'GET', '/api/ucap-kb/status'))
}

main().catch((e) => { console.error('FAILED:', e && e.stack || e); process.exitCode = 1 })