/**
 * 上传功能回归（离线，不依赖开普云 / UCAP_KB_TOKEN）：
 *   · 文件大小格式化 / multipart 构造
 *   · 上传接口 403 与 401 的区分（403 不要求重新绑定）
 *   · ucap_kb_upload_kb_file 工具与路由注册、参数 schema
 *
 * 用法：node test/verify-upload.js
 */

const { Readable } = require('stream')

const ucapKb = require('../lib/ucap-kb-api')

let pass = 0
let fail = 0
function check(ok, label, extra) {
  if (ok) { pass++; console.log('  PASS ' + label + (extra === undefined ? '' : ' — ' + extra)) }
  else { fail++; console.log('  FAIL ' + label + (extra === undefined ? '' : ' — ' + extra)) }
}

// ── 假 ctx / req / res ──────────────────────────────────────
function makeCreds() {
  let record = null
  return {
    async readRecord() { return record },
    async modifyRecord(_key, mutate) { record = await mutate(record); return record },
    async deleteRecord() { record = null },
  }
}

function makeCtx(creds) {
  const tools = []
  const routes = []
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
        cb({ effect: (fn) => { fn(); return () => {} }, systemPrompt: { section: () => () => {} } })
      }
    },
  }
  return { ctx, tools, routes }
}

// 用真正的 Readable 模拟请求体：插件会先 await 凭证再读 body，
// 若用 nextTick 手动 emit，事件可能在监听器挂上之前就丢了，导致卡死。
function makeReq(method, url, body, headers) {
  const chunks = body === undefined || body === null
    ? []
    : [Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body))]
  const req = Readable.from(chunks)
  req.method = method
  req.url = url
  req.headers = headers || {}
  return req
}

function makeRes() {
  return {
    statusCode: 0,
    body: '',
    writeHead(status) { this.statusCode = status },
    end(chunk) { if (chunk) this.body += chunk },
  }
}

async function callRoute(routes, method, url, body, headers) {
  const res = makeRes()
  await routes[0].handler(makeReq(method, url, body, headers), res)
  let parsed = null
  try { parsed = JSON.parse(res.body) } catch { parsed = res.body }
  return { status: res.statusCode, body: parsed }
}

// ── 离线部分：格式化 + multipart ────────────────────────────
function offline() {
  console.log('=== 1) 文件大小格式化（字节 → KB/MB）===')
  const cases = [
    [0, '0 B'], [46, '46 B'], [1023, '1023 B'], [1024, '1.0 KB'],
    [16066, '15.7 KB'], [7122713, '6.8 MB'], [1073741824, '1.0 GB'],
    ['16066', '15.7 KB'],
  ]
  for (const [input, want] of cases) {
    const got = ucapKb.formatBytes(input)
    check(got === want, 'formatBytes(' + JSON.stringify(input) + ') = ' + JSON.stringify(got), 'want ' + want)
  }
  for (const bad of [null, undefined, '', 'abc', -5]) {
    check(ucapKb.formatBytes(bad) === '', '非法值 ' + JSON.stringify(bad) + ' → 空串')
  }
  check(ucapKb.toBytes('46') === 46 && ucapKb.toBytes(46) === 46 && ucapKb.toBytes('x') === null, 'toBytes 兼容 string/number')

  console.log('\n=== 2) multipart 构造 ===')
  const mp = ucapKb.buildMultipart([
    { name: 'file', filename: '测试 文件.txt', contentType: 'text/plain', data: Buffer.from('hello') },
    { name: 'biz', value: '/app-admin/corpus/20261118' },
  ])
  const text = mp.body.toString('utf8')
  check(/^multipart\/form-data; boundary=/.test(mp.contentType), 'Content-Type 带 boundary', mp.contentType)
  check(text.includes('name="file"; filename="测试 文件.txt"'), '有 file 段且文件名保留中文')
  check(text.includes('name="biz"') && text.includes('/app-admin/corpus/20261118'), '有 biz 段')
  check(text.trimEnd().endsWith('--'), '以结束分隔符收尾')
  check(mp.body.length > Buffer.from('hello').length, 'body 含文件字节')
}

// ── 403 不等于 key 失效（上传接口对 API Key 不开放时不能把人踢去重新绑定） ──
async function forbiddenVsAuth() {
  console.log('\n=== 2b) 上传接口 403 / 401 的区分 ===')
  const http = require('http')

  const startUpstream = (payload, status) => new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      req.resume()
      req.on('end', () => {
        res.writeHead(status, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify(payload))
      })
    })
    server.listen(0, '127.0.0.1', () => resolve(server))
  })

  // 403：接口不允许通过 API Key 访问 —— key 本身是好的，不该提示重新绑定
  const s403 = await startUpstream({ success: false, code: 403, message: '该接口不允许通过 API Key 访问' }, 403)
  try {
    const creds = makeCreds()
    const { ctx, routes } = makeCtx(creds)
    require('../lib/index.js').apply(ctx, { baseUrl: 'http://127.0.0.1:' + s403.address().port })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'api-key', key: 'tk' }))
    const r = await callRoute(routes, 'POST', '/api/ucap-kb/upload?kbId=kb1', Buffer.from('hello'), {
      'x-file-name': 'a.md', 'content-length': '5', 'content-type': 'text/markdown',
    })
    check(r.body && r.body.ok === false, '403 时上传失败', r.body && r.body.message)
    check(r.body && r.body.error === 'forbidden', '403 归类为 forbidden（不是鉴权错）', r.body && r.body.error)
    check(r.body && !r.body.needBind, '403 不要求重新绑定', JSON.stringify(r.body && r.body.needBind))
    check(!ucapKb.isAuthError({ code: 'forbidden', status: 403 }), 'isAuthError 不再把 403 当鉴权')
  } finally { s403.close() }

  // 401：真的 key 过期 —— 仍要走重新绑定
  const s401 = await startUpstream({ success: false, code: 401, message: 'Token失效，请重新登录!' }, 401)
  try {
    const creds = makeCreds()
    const { ctx, routes } = makeCtx(creds)
    require('../lib/index.js').apply(ctx, { baseUrl: 'http://127.0.0.1:' + s401.address().port })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'api-key', key: 'tk' }))
    const r = await callRoute(routes, 'POST', '/api/ucap-kb/upload?kbId=kb1', Buffer.from('hello'), {
      'x-file-name': 'a.md', 'content-length': '5', 'content-type': 'text/markdown',
    })
    check(r.body && r.body.ok === false, '401 时上传失败')
    check(r.body && r.body.error === 'auth_expired', '401 归类为 auth_expired', r.body && r.body.error)
    check(r.body && r.body.needBind === true, '401 要求重新绑定')
  } finally { s401.close() }
}

// ── 工具 / 路由注册（离线，不发请求） ──────────────────────
function registration() {
  console.log('\n=== 3) 上传工具 / 路由注册 ===')
  const creds = makeCreds()
  const { ctx, tools, routes } = makeCtx(creds)
  require('../lib/index.js').apply(ctx, { baseUrl: 'http://127.0.0.1:1' })

  const names = tools.map((t) => t.name)
  check(names.includes('ucap_kb_upload_kb_file'), '注册了 ucap_kb_upload_kb_file 工具', names.join(', '))
  const uploadTool = tools.find((t) => t.name === 'ucap_kb_upload_kb_file')
  const schema = uploadTool && uploadTool.parameters
  check(!!schema && schema.required && schema.required.includes('file_path'), '工具 schema 要求 file_path')
  check(!!schema && schema.properties && schema.properties.knowledge_base_id, '工具 schema 有 knowledge_base_id')
  check(routes.some((r) => String(r.prefix || r.path || '').includes('ucap-kb')), '注册了 /api/ucap-kb 路由')
}

;(async () => {
  offline()
  await forbiddenVsAuth()
  registration()
  console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
  process.exit(fail ? 1 : 0)
})().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exit(1) })
