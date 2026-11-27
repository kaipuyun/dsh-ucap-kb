/**
 * 回归验证：语义搜索测试（/api/ucap-kb/search-test）的真实链路。
 *
 *   A. 选了库 → 逐库各查一次，每条片段带 kbName
 *   B. 没选库 → 同样逐库各查一次（否则标不出来源库名），scope=all
 *   C. 选中的库都不存在 → ok:false not_found
 *   D. 部分库不存在 → 跳过它，其余照常返回
 *   E. 空问题 → invalid
 *
 * 全部走本地 mock 上游，不需要真实环境、不依赖 UCAP_KB_TOKEN。
 *
 * 用法：node test/verify-search-test.js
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

function chunkFor(ids) {
  const id = ids && ids.length ? ids[0] : 'all'
  return {
    fileName: 'file-' + id + '.pdf',
    content: '这是 ' + id + ' 的原文片段，用来验证来源标注。',
    pointId: 'point-' + id,
  }
}

/** 记录 chatForSearch 的请求体，按 vars 造分片 */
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

      if (req.url.startsWith('/api/v1/kb/list')) {
        return send({ success: true, code: 200, message: '', result: { total: KBS.length, records: KBS } })
      }
      if (req.url.startsWith('/api/v1/model/chatForSearch')) {
        const ids = parsed && parsed.vars && Array.isArray(parsed.vars.knowledges) ? parsed.vars.knowledges : []
        // kb2 故意失败：验证「个别库检索失败只跳过它」
        if (ids[0] === 'kb2') return send({ success: false, code: 500, message: 'kb2 检索引擎超时', result: null })
        // kb3 也失败：用于验证「全部失败要把上游原话透出去」
        if (ids[0] === 'kb3') return send({ success: false, code: 500, message: '未找到对应智能体', result: null })
        return send({ success: true, code: 200, message: '', result: [chunkFor(ids)] })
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

async function main() {
  const { server, calls, baseUrl } = await startServer()
  try {
    const { ctx, tools, routes, creds } = makeCtx()
    require('../lib/index.js').apply(ctx, { baseUrl })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'api-key', key: 'tk' }))

    console.log('\n=== A. 选了库：逐库检索 + 标来源')
    calls.length = 0
    const selected = await callRoute(routes, 'POST', '/api/ucap-kb/search-test', { query: '补贴标准', kbIds: ['kb1', 'kb2'] })
    const searches = calls.filter((c) => c.url.startsWith('/api/v1/model/chatForSearch'))
    check('按库各查一次', searches.length === 2, 'calls=' + searches.length)
    check('每次只带一个库', searches.every((c) => c.body.vars && c.body.vars.knowledges.length === 1),
      JSON.stringify(searches.map((c) => c.body.vars)))
    check('结果 ok（个别库失败不拖垮整次）', selected.body.ok === true)
    check('好的库照常返回片段', selected.body.chunks.length === 1, 'chunks=' + selected.body.chunks.length)
    check('片段带来源库名', selected.body.chunks[0].kbName === '库一', selected.body.chunks[0].kbName)
    check('片段带 kbId', selected.body.chunks[0].kbId === 'kb1')
    check('scope=selected', selected.body.scope === 'selected')
    check('失败的库记在 failedKnowledgeBases',
      Array.isArray(selected.body.failedKnowledgeBases)
      && selected.body.failedKnowledgeBases.length === 1
      && selected.body.failedKnowledgeBases[0].id === 'kb2',
      JSON.stringify(selected.body.failedKnowledgeBases))

    console.log('\n=== B. 没选库：全部知识库逐个检索，仍标来源')
    calls.length = 0
    const all = await callRoute(routes, 'POST', '/api/ucap-kb/search-test', { query: '补贴标准', kbIds: [] })
    const allSearches = calls.filter((c) => c.url.startsWith('/api/v1/model/chatForSearch'))
    check('每个库各查一次', allSearches.length === KBS.length, 'calls=' + allSearches.length)
    check('每次只带一个库', allSearches.every((c) => c.body.vars && c.body.vars.knowledges.length === 1),
      JSON.stringify(allSearches.map((c) => c.body.vars)))
    check('全部模式也带来源库名', all.body.chunks.every((c) => typeof c.kbName === 'string' && c.kbName),
      JSON.stringify(all.body.chunks.map((c) => c.kbName)))
    check('全部模式片段来自 kb1', all.body.chunks.length === 1 && all.body.chunks[0].kbId === 'kb1')
    // 另外两个库的 mock 是故意失败的，应按「个别库失败」处理而不是整次失败
    check('失败的库照旧记在 failedKnowledgeBases',
      Array.isArray(all.body.failedKnowledgeBases) && all.body.failedKnowledgeBases.length === 2)
    check('scope=all', all.body.scope === 'all')

    console.log('\n=== C. 选中的库都不存在')
    const none = await callRoute(routes, 'POST', '/api/ucap-kb/search-test', { query: 'x', kbIds: ['ghost'] })
    check('返回 not_found', none.body.ok === false && none.body.error === 'not_found', JSON.stringify(none.body))

    console.log('\n=== D. 部分库不存在：跳过不拖累')
    const partial = await callRoute(routes, 'POST', '/api/ucap-kb/search-test', { query: 'x', kbIds: ['kb1', 'ghost'] })
    check('仍然返回结果', partial.body.ok === true && partial.body.chunks.length === 1)
    check('跳过的库记在 skippedKnowledgeBaseIds',
      JSON.stringify(partial.body.skippedKnowledgeBaseIds) === JSON.stringify(['ghost']),
      JSON.stringify(partial.body.skippedKnowledgeBaseIds))

    console.log('\n=== D2. 选中的库全部失败：把上游原话透出去')
    const allFail = await callRoute(routes, 'POST', '/api/ucap-kb/search-test', { query: 'x', kbIds: ['kb2', 'kb3'] })
    check('返回 ok:false（不是「没有命中片段」）', allFail.body.ok === false, JSON.stringify(allFail.body).slice(0, 160))
    check('message 是上游原话', allFail.body.message === 'kb2 检索引擎超时', allFail.body.message)
    check('failedKnowledgeBases 带两个库', Array.isArray(allFail.body.failedKnowledgeBases)
      && allFail.body.failedKnowledgeBases.length === 2)

    console.log('\n=== E. 空问题')
    const empty = await callRoute(routes, 'POST', '/api/ucap-kb/search-test', { query: '  ', kbIds: [] })
    check('返回 invalid', empty.body.ok === false && empty.body.error === 'invalid')

    console.log('\n=== F. 工具侧不受影响')
    const tool = tools.find((t) => t.name === 'ucap_kb_search_knowledge')
    const r = JSON.parse((await tool.execute({ query: '补贴标准' })).text)
    check('agent 检索仍然可用', r.ok === true && Array.isArray(r.chunks) && r.chunks.length === 1)
  } finally { server.close() }

  console.log('\n结果：' + (failures ? failures + ' 项 FAIL' : '全部 PASS'))
  process.exitCode = failures ? 1 : 0
}

main().catch((e) => { console.error(e); process.exitCode = 1 })