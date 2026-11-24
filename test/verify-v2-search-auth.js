/**
 * 回归验证（检索 + 鉴权）：
 *   A. 检索报文 —— POST /api/v1/model/chatForSearch（普通 JSON）
 *      选中库：vars.knowledges 是助手知识库 ID 字符串数组；
 *      全部库：不传 vars。
 *   B. 鉴权头 —— x-api-key；401 / body code=401 归类 auth_expired / auth_invalid。
 *   C. 插件层 —— 路由和工具在没有密钥 / 密钥过期时都带 needBind。
 *   D. 接口失败 —— success=false（含「检索结果为空」）原样透传。
 *   E. result 三种分片形态都能解析。
 *   F. 入库进度接口。
 *
 * 全部走本地 mock 服务，不需要真实环境、不依赖 UCAP_KB_TOKEN。
 *
 * 用法：node test/verify-v2-search-auth.js
 */
// 回归用例打的是真实客户端链路：显式关掉本地模拟后端（见 lib/mock.js）
process.env.UCAP_KB_MOCK = '0'

const http = require('http')
const { EventEmitter } = require('events')
const ucapKb = require('../lib/ucap-kb-api')

let failures = 0
function check(label, cond, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

const KB_LIST_PAYLOAD = {
  success: true, code: 200, message: '',
  result: {
    total: 2,
    records: [
      { id: 'kb1', name: '库一' },
      { id: 'kb2', name: '库二' },
    ],
  },
}

const CHUNKS = [
  { fileName: '冠盛方案.md', content: '第一段原文', pointId: 'p1', corpusId: 'c1' },
  { fileName: '冠盛方案.md', content: '第二段原文', pointId: 'p2', corpusId: 'c1' },
]

/** 起一个 mock 开普云；mode: ok | stringJson | emptyFail | html | expired | invalid | body401 */
function startServer(mode) {
  const calls = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      let parsedBody = null
      try { parsedBody = body ? JSON.parse(body) : null } catch { /* 非 JSON */ }
      calls.push({ method: req.method, url: req.url, body: parsedBody, headers: req.headers })

      if (mode === 'expired') {
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(JSON.stringify({ success: true, code: 401, message: 'Token失效，请重新登录!', result: null }))
      }
      if (mode === 'invalid') {
        res.writeHead(401, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(JSON.stringify({ success: true, code: 401, message: 'token非法无效!', result: null }))
      }
      if (mode === 'body401') {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(JSON.stringify({ success: false, code: 401, message: 'Token失效，请重新登录!', result: null }))
      }
      if (mode === 'html') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        return res.end('<html><body>gateway</body></html>')
      }
      if (req.url.startsWith('/api/v1/kbdoc/getStatusByCorpus')) {
        const ids = String(new URL(req.url, 'http://x').searchParams.get('ids') || '').split(',').filter(Boolean)
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(JSON.stringify({
          success: true, code: 200, message: '获取状态成功',
          result: ids.map((id) => ({ id, status: 1, progress: 42, name: 'f-' + id, fileType: 'pdf' })),
        }))
      }
      if (req.url.startsWith('/api/v1/kb/list')) {
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(JSON.stringify(KB_LIST_PAYLOAD))
      }
      if (req.url.startsWith('/api/v1/model/chatForSearch')) {
        if (mode === 'emptyFail') {
          res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
          return res.end(JSON.stringify({ success: false, code: 500, message: '检索结果为空', result: null }))
        }
        const result = mode === 'stringJson' ? JSON.stringify(CHUNKS) : CHUNKS
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
        return res.end(JSON.stringify({ success: true, code: 200, message: '', result }))
      }
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ success: false, code: 404, message: 'no route' }))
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

async function partA() {
  console.log('\n=== A. 检索报文（chatForSearch，JSON）')
  const { server, calls, baseUrl } = await startServer('ok')
  try {
    const client = ucapKb.createClient({ baseUrl, token: 'tk' })

    const selected = await client.searchKnowledge({ knowledgeBaseIds: ['kb1', 'kb2'], query: '冠盛需求有哪些' })
    const posts = calls.filter((c) => c.url.startsWith('/api/v1/model/chatForSearch'))
    check('只发了一次 chatForSearch', posts.length === 1, '次数=' + posts.length)

    const expect = {
      moduleType: '3',
      query: '冠盛需求有哪些',
      promptCode: 'pmt_point_000003',
      templateCode: 'tpl_point_000003',
      vars: { knowledges: ['kb1', 'kb2'] },
    }
    check('选中库报文与约定完全一致', JSON.stringify(posts[0] && posts[0].body) === JSON.stringify(expect),
      JSON.stringify(posts[0] && posts[0].body))
    check('鉴权头是 x-api-key', posts[0] && posts[0].headers['x-api-key'] === 'tk'
      && posts[0].headers['x-access-token'] === undefined)
    check('解析出分片', selected.chunks.length === CHUNKS.length, 'chunks=' + selected.chunks.length)
    check('分片带文件名/原文', selected.chunks[0] && selected.chunks[0].fileName === '冠盛方案.md'
      && selected.chunks[0].text === '第一段原文')
    check('scope=selected', selected.scope === 'selected')
    check('knowledgeBases 只含 id/name', selected.knowledgeBases.length === 2
      && selected.knowledgeBases[0].id === 'kb1' && selected.knowledgeBases[0].name === '库一'
      && Object.keys(selected.knowledgeBases[0]).sort().join(',') === 'id,name')

    const before = calls.length
    const all = await client.searchKnowledge({ query: '全部库检索' })
    const allPosts = calls.slice(before).filter((c) => c.url.startsWith('/api/v1/model/chatForSearch'))
    check('全部库只发一次 chatForSearch', allPosts.length === 1)
    const allBody = allPosts[0] && allPosts[0].body
    check('全部库不传 vars', !!allBody && allBody.vars === undefined
      && allBody.moduleType === '3' && allBody.promptCode === 'pmt_point_000003')
    check('全部库不拉本地库列表', calls.slice(before).every((c) => !c.url.startsWith('/api/v1/kb/list')))
    check('全部库 scope=all', all.scope === 'all')
    check('全部库 knowledgeBases 为空', Array.isArray(all.knowledgeBases) && all.knowledgeBases.length === 0)
  } finally { server.close() }
}

async function partB() {
  console.log('\n=== B. 鉴权失败')
  // SaaS 版走「解除绑定 → 去开悟助手申请 API Key → 粘贴」，不再是 F12 抄 x-api-key
  check('AUTH_REBIND_HINT 指向重新绑定', ucapKb.AUTH_REBIND_HINT.includes('重新绑定')
    || ucapKb.AUTH_REBIND_HINT.includes('解除绑定'))
  check('提示里用 API Key 和开悟入口', ucapKb.AUTH_REBIND_HINT.includes('API Key')
    && ucapKb.AUTH_REBIND_HINT.includes('开悟'))
  for (const [mode, wantCode, wantWord] of [
    ['expired', 'auth_expired', '重新登录'],
    ['invalid', 'auth_invalid', '非法'],
    ['body401', 'auth_expired', '重新登录'],
  ]) {
    const { server, baseUrl } = await startServer(mode)
    try {
      const client = ucapKb.createClient({ baseUrl, token: 'tk' })
      let err = null
      try { await client.listKnowledgeBases({ pageNo: 1, pageSize: 1 }) } catch (e) { err = e }
      check(mode + ' → code=' + wantCode, err && err.code === wantCode, err && err.code)
      check(mode + ' → 归为鉴权错误', ucapKb.isAuthError(err))
      check(mode + ' → 消息含「' + wantWord + '」', !!err && err.message.includes(wantWord))
    } finally { server.close() }
  }
}

async function partC() {
  console.log('\n=== C. 插件层（路由 + 工具）')
  const { server, baseUrl } = await startServer('expired')
  try {
    const { ctx, tools, routes } = makeCtx()
    require('../lib/index.js').apply(ctx, { baseUrl })

    // 直接塞一个密钥（绕过 auth 路由的验证，因为 mock 会 401）
    const creds = ctx.get('credentials')
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({
      kind: 'grant',
      payload: { token: 'tk' },
    }))

    const names = tools.map((t) => t.name)
    check('新增工具已注册', ['ucap_kb_create_knowledge_base', 'ucap_kb_delete_knowledge_base', 'ucap_kb_create_folder']
      .every((n) => names.includes(n)), names.join(','))

    const searchTool = tools.find((t) => t.name === 'ucap_kb_search_knowledge')
    const toolOut = JSON.parse((await searchTool.execute({ query: '测试' })).text)
    check('工具返回 needToken', toolOut.needToken === true)
    check('工具返回 needBind', toolOut.needBind === true)
    check('工具返回 expired', toolOut.expired === true)
    check('工具提示重新绑定', String(toolOut.hint || '').includes('重新绑定'))
    check('工具 error=auth_expired', toolOut.error === 'auth_expired', toolOut.error)

    const routeOut = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '测试', kbIds: [] })
    check('路由返回 needBind', routeOut.body.needBind === true)
    check('路由返回 expired', routeOut.body.expired === true)
    check('路由 ok=false', routeOut.body.ok === false)

    const kbsRoute = await callRoute(routes, 'GET', '/api/ucap-kb/kbs')
    check('知识库路由 401 也带 needBind', kbsRoute.body.needBind === true,
      JSON.stringify(kbsRoute.body).slice(0, 120))
  } finally { server.close() }
}

async function partD() {
  console.log('\n=== D. 接口失败原样透传')

  const empty = await startServer('emptyFail')
  try {
    const client = ucapKb.createClient({ baseUrl: empty.baseUrl, token: 'tk' })
    let err = null
    try { await client.searchKnowledge({ knowledgeBaseIds: ['kb1'], query: 'q' }) } catch (e) { err = e }
    check('「检索结果为空」按失败返回', !!err && err.message === '检索结果为空', err && err.message)
    check('失败码为 api', !!err && err.code === 'api', err && err.code)
  } finally { empty.server.close() }

  const html = await startServer('html')
  try {
    const client = ucapKb.createClient({ baseUrl: html.baseUrl, token: 'tk' })
    let err = null
    try { await client.searchKnowledge({ knowledgeBaseIds: ['kb1'], query: 'q' }) } catch (e) { err = e }
    check('HTML 响应明确报 bad_payload', !!err && err.code === 'bad_payload', err && err.code)
  } finally { html.server.close() }

  const strJson = await startServer('stringJson')
  try {
    const client = ucapKb.createClient({ baseUrl: strJson.baseUrl, token: 'tk' })
    const r = await client.searchKnowledge({ knowledgeBaseIds: ['kb1'], query: 'q' })
    check('result 为 JSON 字符串也能解析出分片', r.chunks.length === CHUNKS.length)
  } finally { strJson.server.close() }
}

async function partE() {
  console.log('\n=== E. result 三种形态都能解析 ===')
  const shard = (id) => ({ fileName: 'a.md', content: '正文' + id, pointId: id, corpusId: 'c1' })
  const forms = [
    ['数组', [shard('p1'), shard('p2')]],
    ['{shards}', { shards: [shard('p1'), shard('p2')], content: '整篇文档正文' }],
    ['{pointId: [...]}', { q1: [shard('p1')], q2: [shard('p2')] }],
    ['JSON 字符串的 pointId map', JSON.stringify({ q1: [shard('p1'), shard('p2')] })],
  ]
  for (const [label, content] of forms) {
    const r = ucapKb.parseContent(content)
    check(label + ' → 2 分片', r.chunks.length === 2, 'chunks=' + r.chunks.length + ' textLen=' + r.text.length)
  }
  const plain = ucapKb.parseContent('这是一段答案')
  check('纯文本 → text', plain.chunks.length === 0 && plain.text === '这是一段答案')
  const docOnly = ucapKb.parseContent({ shards: [], content: '整篇文档正文' })
  check('shards 为空时不把文档正文当答案', docOnly.chunks.length === 0 && docOnly.text === '')

  console.log('\n=== F. 入库进度接口 ===')
  const { server, baseUrl } = await startServer('ok')
  try {
    const client = ucapKb.createClient({ baseUrl, token: 'tk' })
    const rows = await client.listDocStatus(['a1', 'a2'])
    check('返回 2 条进度', rows.length === 2, JSON.stringify(rows.slice(0, 2)))
    check('progress=42', rows.every((x) => x.progress === 42))
    check('status=1', rows.every((x) => x.status === 1))
    const empty = await client.listDocStatus([])
    check('空 ids 不发请求', Array.isArray(empty) && empty.length === 0)
  } finally { server.close() }
}

async function main() {
  await partA()
  await partB()
  await partC()
  await partD()
  await partE()
  console.log('\n结果：' + (failures === 0 ? '全部 PASS' : failures + ' 项 FAIL'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exit(1) })