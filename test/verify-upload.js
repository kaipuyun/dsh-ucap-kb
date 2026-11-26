/**
 * 上传功能回归：/api/ucap-kb/upload 路由 + ucap_kb_upload_kb_file 工具 + 文件大小格式化。
 *
 * 用法：
 *   node test/verify-upload.js                 # 只跑离线部分（格式化 / multipart）
 *   UCAP_KB_TOKEN=<x-api-key> node test/verify-upload.js    # 加上真实上传往返
 *
 * 真实上传默认打到「123」测试库（可用 UCAP_KB_UPLOAD_KB 覆盖），跑完会删掉自己传的文件。
 */

const { EventEmitter } = require('events')
const fs = require('fs')
const os = require('os')
const path = require('path')

const ucapKb = require('../lib/ucap-kb-api')

const TOKEN = process.env.UCAP_KB_TOKEN || process.env.KPU_TOKEN || ''
const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
const UPLOAD_KB = process.env.UCAP_KB_UPLOAD_KB || '2019218618395500546'   // 「123」
const READONLY_KB = '2122167041704177666'                              // 多库测试-10

let pass = 0
let fail = 0
function check(ok, label, extra) {
  if (ok) { pass++; console.log('  PASS ' + label + (extra === undefined ? '' : ' — ' + extra)) }
  else { fail++; console.log('  FAIL ' + label + (extra === undefined ? '' : ' — ' + extra)) }
}

// ── 假 ctx / req / res（沿用 smoke-host.js 的路子，补上二进制 body 和 headers） ──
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

function makeReq(method, url, body, headers) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers || {}
  process.nextTick(() => {
    if (body !== undefined && body !== null) {
      req.emit('data', Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)))
    }
    req.emit('end')
  })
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
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))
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
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))
    const r = await callRoute(routes, 'POST', '/api/ucap-kb/upload?kbId=kb1', Buffer.from('hello'), {
      'x-file-name': 'a.md', 'content-length': '5', 'content-type': 'text/markdown',
    })
    check(r.body && r.body.ok === false, '401 时上传失败')
    check(r.body && r.body.error === 'auth_expired', '401 归类为 auth_expired', r.body && r.body.error)
    check(r.body && r.body.needBind === true, '401 要求重新绑定')
  } finally { s401.close() }
}

// ── 在线部分 ────────────────────────────────────────────────
async function online() {
  const creds = makeCreds()
  const { ctx, tools, routes } = makeCtx(creds)
  const plugin = require('../lib/index.js')
  plugin.apply(ctx, { baseUrl: BASE })

  console.log('\n=== 3) 工具/路由注册 ===')
  const names = tools.map((t) => t.name)
  check(names.includes('ucap_kb_upload_kb_file'), '注册了 ucap_kb_upload_kb_file 工具', names.join(', '))
  const uploadTool = tools.find((t) => t.name === 'ucap_kb_upload_kb_file')
  const schema = uploadTool && uploadTool.parameters
  check(!!schema && schema.required && schema.required.includes('file_path'), '工具 schema 要求 file_path')
  check(schema && schema.properties && schema.properties.knowledge_base_id, '工具 schema 有 knowledge_base_id')

  const auth = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: TOKEN, baseUrl: BASE })
  check(auth.body && auth.body.ok === true, '保存 token 成功', auth.body && auth.body.tokenHint)

  console.log('\n=== 4) 列表带文件大小（KB/MB）===')
  const listTool = tools.find((t) => t.name === 'ucap_kb_list_kb_files')
  const listOut = JSON.parse((await listTool.execute({ knowledge_base_id: READONLY_KB, page_size: 5 })).text)
  check(listOut.ok === true, '列表工具 ok')
  const md = (listOut.items || []).find((x) => x.name === '冠盛二期新需求实现方案.md')
  if (md) {
    check(md.size === 8620, 'md 的 size 是字节数', String(md.size))
    check(md.sizeText === '8.4 KB', 'md 的 sizeText 是 KB', md.sizeText)
  } else {
    console.log('  SKIP 没找到「冠盛二期新需求实现方案.md」，跳过大小断言')
  }

  const docsRoute = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=' + READONLY_KB + '&parentId=0&pageSize=5')
  const first = docsRoute.body && docsRoute.body.items && docsRoute.body.items[0]
  check(!!first && typeof first.sizeText === 'string' && first.sizeText.length > 0, 'docs 路由每项带 sizeText', first && first.sizeText)

  console.log('\n=== 5) 路由上传（原始字节 + x-file-name）===')
  const st = 'route-' + Date.now() + '.txt'
  const payload = Buffer.from('route upload 回归 ' + new Date().toISOString() + '\n', 'utf8')
  const up = await callRoute(
    routes, 'POST',
    '/api/ucap-kb/upload?kbId=' + UPLOAD_KB + '&parentId=0',
    payload,
    { 'x-file-name': encodeURIComponent('dsh-ucap-kb-' + st), 'content-type': 'text/plain' },
  )
  check(up.body && up.body.ok === true, '上传接口 ok', up.body && up.body.message)
  check(!!(up.body && up.body.id), '返回了新语料 id', up.body && up.body.id)
  check(up.body && up.body.size === payload.length, '返回字节数与本地一致', up.body && up.body.size)
  check(up.body && typeof up.body.sizeText === 'string' && up.body.sizeText.endsWith('B'), '返回 sizeText', up.body && up.body.sizeText)

  const missingName = await callRoute(routes, 'POST', '/api/ucap-kb/upload?kbId=' + UPLOAD_KB, payload, {})
  check(missingName.body && missingName.body.ok === false && missingName.body.error === 'invalid', '缺 x-file-name 时明确报 invalid')

  const emptyBody = await callRoute(routes, 'POST', '/api/ucap-kb/upload?kbId=' + UPLOAD_KB, Buffer.alloc(0), { 'x-file-name': 'empty.txt' })
  check(emptyBody.body && emptyBody.body.ok === false, '空文件被拦下')

  console.log('\n=== 6) 工具上传（本机文件路径）===')
  const tmp = path.join(os.tmpdir(), '冠盛-工具上传回归-' + Date.now() + '.md')
  fs.writeFileSync(tmp, '# 工具上传回归\n\n' + '内容行\n'.repeat(50), 'utf8')
  const sizeOnDisk = fs.statSync(tmp).size
  let toolJson = null
  try {
    toolJson = JSON.parse((await uploadTool.execute({ knowledge_base_id: UPLOAD_KB, file_path: tmp })).text)
  } finally {
    try { fs.unlinkSync(tmp) } catch { /* 忽略 */ }
  }
  check(toolJson && toolJson.ok === true, '工具上传 ok', toolJson && toolJson.message)
  check(toolJson && toolJson.id, '工具返回语料 id', toolJson && toolJson.id)
  check(toolJson && toolJson.size === sizeOnDisk, '工具返回字节数正确', toolJson && toolJson.size)
  check(toolJson && toolJson.sizeText === ucapKb.formatBytes(sizeOnDisk), '工具返回 sizeText', toolJson && toolJson.sizeText)

  const notFound = JSON.parse((await uploadTool.execute({ knowledge_base_id: UPLOAD_KB, file_path: path.join(os.tmpdir(), 'no-such-file-xyz.bin') })).text)
  check(notFound.ok === false && notFound.error === 'file_not_found', '不存在的路径明确报 file_not_found')

  const noKb = JSON.parse((await uploadTool.execute({ file_path: tmp })).text)
  check(noKb.ok === false && noKb.error === 'invalid', '缺 knowledge_base_id 时报 invalid')

  console.log('\n=== 7) 入库后列表能拿到真实 fileSize ===')
  const ids = [up.body.id, toolJson && toolJson.id].filter(Boolean)
  let listed = []
  for (let i = 0; i < 12; i++) {
    const r = JSON.parse((await listTool.execute({ knowledge_base_id: UPLOAD_KB, page_size: 50 })).text)
    listed = (r.items || []).filter((x) => ids.includes(x.id))
    if (listed.length === ids.length && listed.every((x) => x.size !== null)) break
    await new Promise((s) => setTimeout(s, 1500))
  }
  check(listed.length === ids.length, '两个新文件都出现在列表里', listed.length + '/' + ids.length)
  for (const x of listed) {
    check(x.size !== null && /(B|KB|MB)$/.test(x.sizeText || ''), '入库后大小可读：' + x.name, x.size + ' → ' + x.sizeText)
  }

  console.log('\n=== 8) 清理 ===')
  const delTool = tools.find((t) => t.name === 'ucap_kb_delete_kb_file')
  for (const id of ids) {
    const d = JSON.parse((await delTool.execute({ file_id: id, confirm: true })).text)
    check(d.ok === true, '删除 ' + id, d.message || d.deletedId)
  }

  await realSocket(routes, delTool)
}

/**
 * 真 HTTP 连接回归：把插件路由挂到一个真的 http.Server 上，用真 socket 上传。
 * 这一步专门盯「读请求体会不会卡死」——之前的假 req 测不出流相关的问题。
 */
async function realSocket(routes, delTool) {
  const http = require('http')
  console.log('\n=== 9) 真 socket 上传（含 chunked）===')

  const server = http.createServer((req, res) => { void routes[0].handler(req, res) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port

  const post = (path, body, headers) => new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, path, method: 'POST', headers, timeout: 30000,
    }, (res) => {
      const c = []
      res.on('data', (d) => c.push(d))
      res.on('end', () => {
        let json = null
        try { json = JSON.parse(Buffer.concat(c).toString('utf8')) } catch { /* 非 JSON */ }
        resolve({ status: res.statusCode, body: json })
      })
    })
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('请求卡住了（30s 没响应）')))
    req.end(body)
  })

  const created = []
  try {
    // 9.1 带 Content-Length
    const buf = Buffer.from('real socket 上传回归 ' + new Date().toISOString() + '\n', 'utf8')
    const name = 'dsh-ucap-kb-socket-' + Date.now() + '.txt'
    const r1 = await post(
      '/api/ucap-kb/upload?kbId=' + UPLOAD_KB + '&parentId=0',
      buf,
      { 'content-type': 'text/plain', 'x-file-name': encodeURIComponent(name), 'content-length': buf.length },
    )
    check(r1.body && r1.body.ok === true, '真 socket 上传成功（带 Content-Length）', r1.body && r1.body.message)
    check(r1.body && r1.body.size === buf.length, '字节数与本地一致', r1.body && r1.body.size)
    if (r1.body && r1.body.id) created.push(r1.body.id)

    // 9.2 不带 Content-Length（Node 自动用 chunked 发送）
    const buf2 = Buffer.from('chunked 上传回归\n', 'utf8')
    const name2 = 'dsh-ucap-kb-chunked-' + Date.now() + '.txt'
    const r2 = await post(
      '/api/ucap-kb/upload?kbId=' + UPLOAD_KB + '&parentId=0',
      buf2,
      { 'content-type': 'text/plain', 'x-file-name': encodeURIComponent(name2) },
    )
    check(r2.body && r2.body.ok === true, '真 socket 上传成功（chunked）', r2.body && r2.body.message)
    check(r2.body && r2.body.size === buf2.length, 'chunked 字节数一致', r2.body && r2.body.size)
    if (r2.body && r2.body.id) created.push(r2.body.id)

    // 9.3 不存在的 action 要快速 404，而不是挂着
    const r3 = await post('/api/ucap-kb/nope?kbId=' + UPLOAD_KB, Buffer.from('x'), { 'content-type': 'text/plain' })
    check(r3.status === 404, '不存在的接口返回 404（不卡住）', String(r3.status))
    check(r3.body && r3.body.error === 'unknown_action', '404 带 unknown_action', r3.body && r3.body.error)
  } finally {
    await new Promise((resolve) => server.close(resolve))
    for (const id of created) {
      try {
        const d = JSON.parse((await delTool.execute({ file_id: id, confirm: true })).text)
        check(d.ok === true, '清理真 socket 上传的 ' + id)
      } catch (e) { check(false, '清理失败 ' + id, e.message) }
    }
  }
}

;(async () => {
  offline()
  await forbiddenVsAuth()
  if (!TOKEN) {
    console.log('\n（没有 KPU_TOKEN / UCAP_KB_TOKEN，跳过在线部分）')
  } else {
    await online()
  }
  console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
  if (fail) process.exitCode = 1
})().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exitCode = 1 })