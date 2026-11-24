/**
 * 宿主文件路由回归（离线 mock 上游 + 真 HTTP socket）：
 *   · /api/ucap-kb/file 下载/内联、Range、Content-Disposition、HTML 降级为纯文本
 *   · /api/ucap-kb/preview 预览页
 *   · /api/ucap-kb/viewer.js 预览引擎资源
 *   · /api/ucap-kb/config 下发新路由与上传限额
 *   · /api/ucap-kb/upload 在读取 body 前拦截不支持的类型 / 超限
 *
 * 用法：node test/verify-file-routes.js
 */

// 回归用例打的是真实客户端链路：显式关掉本地模拟后端（见 lib/mock.js）
process.env.UCAP_KB_MOCK = '0'

const http = require('http')
const { EventEmitter } = require('events')

const { loadConfig } = require('../lib/config')
const ucapKb = require('../lib/ucap-kb-api')

let pass = 0
let fail = 0
function check(ok, label, extra) {
  if (ok) { pass++; console.log('  PASS ' + label + (extra === undefined ? '' : ' — ' + extra)) }
  else { fail++; console.log('  FAIL ' + label + (extra === undefined ? '' : ' — ' + extra)) }
}

// ── 假 ctx ─────────────────────────────────────────────────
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

// ── mock 上游 ──────────────────────────────────────────────
function startUpstream() {
  const calls = []
  const server = http.createServer((req, res) => {
    calls.push({ url: req.url, headers: req.headers, method: req.method })
    if (req.url.startsWith('/api/v1/kb/list')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ success: true, code: 200, message: '', result: { records: [], total: 0 } }))
    }
    if (req.url.startsWith('/api/v1/kbdoc/download')) {
      if (req.headers['x-api-key'] !== 'tk') {
        res.writeHead(401, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ success: false, code: 401, message: 'Token失效，请重新登录!' }))
      }
      const isHtml = /id=html/.test(req.url)
      const isDenied = /id=denied/.test(req.url)
      if (isDenied) {
        res.writeHead(401, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ success: false, code: 401, message: 'Token失效，请重新登录!' }))
      }
      if (req.headers.range === 'bytes=0-4') {
        res.writeHead(206, {
          'content-type': isHtml ? 'text/html' : 'application/octet-stream',
          'content-length': '5',
          'content-range': 'bytes 0-4/10',
          'accept-ranges': 'bytes',
        })
        return res.end(Buffer.from('hello'))
      }
      res.writeHead(200, {
        'content-type': isHtml ? 'text/html; charset=utf-8' : 'application/pdf',
        'content-length': '10',
        'accept-ranges': 'bytes',
      })
      return res.end(Buffer.from('0123456789'))
    }
    if (req.url.startsWith('/sys/common/uploadCorpus')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        success: true,
        code: 200,
        message: '',
        result: { fileName: '说明.doc', cacheKey: 'cache-doc', fileSize: '12', url: '/stored/说明.doc' },
      }))
    }
    if (req.url.startsWith('/api/v1/kbdoc/addBatch')) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        success: true,
        code: 200,
        message: '',
        result: [{ id: 'doc1', name: '说明.doc', type: 2, parentId: '0' }],
      }))
    }
    res.writeHead(404)
    res.end()
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, calls, baseUrl: 'http://127.0.0.1:' + server.address().port })
    })
  })
}

function request(port, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, path,
      method: options.method || 'GET',
      headers: options.headers || {},
      timeout: 15000,
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }))
    })
    req.on('error', reject)
    req.on('timeout', () => req.destroy(new Error('timeout')))
    req.end(options.body)
  })
}

function makeReq(method, url, headers) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers || {}
  process.nextTick(() => req.emit('end'))
  return req
}
function makeRes() {
  return {
    statusCode: 0,
    headers: null,
    body: '',
    writableEnded: false,
    headersSent: false,
    writeHead(status, headers) { this.statusCode = status; this.headers = headers || null; this.headersSent = true },
    end(chunk) { if (chunk) this.body += chunk; this.writableEnded = true },
    destroy() { this.writableEnded = true },
  }
}

async function main() {
  const up = await startUpstream()
  const creds = makeCreds()
  const { ctx, routes } = makeCtx(creds)
  require('../lib/index.js').apply(ctx, { server: { baseUrl: up.baseUrl } })

  const server = http.createServer((req, res) => { void routes[0].handler(req, res) })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const port = server.address().port

  try {
    console.log('=== 0) 保存 token ===')
    const auth = await request(port, '/api/ucap-kb/auth', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token: 'tk' }),
    })
    check(JSON.parse(auth.body.toString()).ok === true, 'token 已保存')

    console.log('\n=== 1) 下载（attachment）===')
    const dl = await request(port, '/api/ucap-kb/file?id=d1&name=' + encodeURIComponent('报告.pdf') + '&mode=attachment')
    const dlText = dl.body.toString('utf8')
    check(dl.status === 200, '状态 200', String(dl.status))
    check(dl.headers['content-type'] === 'application/pdf', '透传 Content-Type', dl.headers['content-type'])
    check(/^attachment;/.test(dl.headers['content-disposition'] || ''), 'Content-Disposition 是 attachment', dl.headers['content-disposition'])
    check(/filename\*=UTF-8''%E6%8A%A5%E5%91%8A\.pdf/.test(dl.headers['content-disposition'] || ''), '中文文件名用 filename* 编码')
    check(dl.headers['x-content-type-options'] === 'nosniff', '带 nosniff')
    check(dlText === '0123456789', '文件字节完整', dlText)

    console.log('\n=== 2) 内联 + Range ===')
    const inline = await request(port, '/api/ucap-kb/file?id=d1&name=a.pdf&mode=inline', { headers: { range: 'bytes=0-4' } })
    check(inline.status === 206, '状态 206', String(inline.status))
    check(/^inline;/.test(inline.headers['content-disposition'] || ''), 'Content-Disposition 是 inline', inline.headers['content-disposition'])
    check(inline.headers['content-range'] === 'bytes 0-4/10', '透传 Content-Range')
    check(inline.body.toString('utf8') === 'hello', '只返回 Range 段')

    console.log('\n=== 3) HTML 一律降级为纯文本（防同源 XSS）===')
    const html = await request(port, '/api/ucap-kb/file?id=html&name=a.html&mode=inline')
    check(/^text\/plain/.test(html.headers['content-type'] || ''), 'Content-Type 被改成 text/plain', html.headers['content-type'])

    console.log('\n=== 4) 预览页 ===')
    const pv = await request(port, '/api/ucap-kb/preview?id=d1&name=' + encodeURIComponent('报告.pdf'))
    const pvHtml = pv.body.toString('utf8')
    check(pv.status === 200, '状态 200', String(pv.status))
    check(/^text\/html/.test(pv.headers['content-type'] || ''), '返回 HTML', pv.headers['content-type'])
    check(pvHtml.includes('/api/ucap-kb/viewer.js'), '引用 viewer.js')
    check(pvHtml.includes('/api/ucap-kb/file?id=d1'), '预览源指向 file 路由')
    check(pvHtml.includes('mode=attachment'), '页面内有下载入口')
    check(pvHtml.includes('报告.pdf'), '标题带文件名')

    console.log('\n=== 5) viewer.js 资源 ===')
    const vj = await request(port, '/api/ucap-kb/viewer.js')
    check(vj.status === 200, '状态 200', String(vj.status))
    check(/javascript/.test(vj.headers['content-type'] || ''), 'Content-Type 是 JavaScript', vj.headers['content-type'])
    const vjText = vj.body.toString('utf8')
    check(vjText.includes('__UCAP_KB_VIEWER__'), '资源里设置了 __UCAP_KB_VIEWER__')
    check(!vjText.includes('__UCAP_KB_VIEWER__=null'), '不是缺失兜底桩')
    check(vjText.includes('createViewer'), '包含 createViewer 实现')
    check(vj.body.length > 100 * 1024, '是完整引擎（>100KB）', vj.body.length + ' bytes')

    console.log('\n=== 6) /config 下发新路由与限额 ===')
    const cfgRes = await request(port, '/api/ucap-kb/config')
    const cfg = JSON.parse(cfgRes.body.toString())
    check(cfg.client.routes.file === '/api/ucap-kb/file', '下发了 file 路由')
    check(cfg.client.routes.preview === '/api/ucap-kb/preview', '下发了 preview 路由')
    check(cfg.client.routes.viewer === '/api/ucap-kb/viewer.js', '下发了 viewer 路由')
    check(Array.isArray(cfg.client.upload.allowedExtensions), '下发了上传白名单')
    check(cfg.client.upload.sizeLimits.pdf === 157286400, '下发了 PDF 150MB 上限')
    check(cfg.client.upload.sizeLimits.md === 10485760, '下发了 MD 10MB 上限')
    check(cfg.client.preview.extensions.includes('doc'), '预览扩展名包含 doc')

    console.log('\n=== 7) 上传在读取 body 前拦截 ===')
    const badType = await callRoute(routes[0], 'POST', '/api/ucap-kb/upload?kbId=kb1', { 'x-file-name': encodeURIComponent('a.zip') })
    const badTypeJson = JSON.parse(badType.body)
    check(badTypeJson.ok === false && badTypeJson.error === 'unsupported_type', 'zip 被拒绝', badType.body)
    const uploadCalls = up.calls.filter((c) => c.url.startsWith('/sys/common/uploadCorpus'))
    check(uploadCalls.length === 0, '被拒绝的上传没有打到上游')

    const tooLarge = await callRoute(routes[0], 'POST', '/api/ucap-kb/upload?kbId=kb1', {
      'x-file-name': encodeURIComponent('a.pdf'),
      'content-length': String(150 * 1024 * 1024 + 1),
    })
    const tooLargeJson = JSON.parse(tooLarge.body)
    check(tooLargeJson.ok === false && tooLargeJson.error === 'too_large', 'PDF 超过 150MB 被拒绝', tooLarge.body)

    console.log('\n=== 7b) .doc 上传可以通过 ===')
    const docBody = Buffer.from('fake legacy word bytes')
    const upDoc = await request(port, '/api/ucap-kb/upload?kbId=kb1&parentId=0', {
      method: 'POST',
      headers: {
        'content-type': 'application/msword',
        'x-file-name': encodeURIComponent('说明.DOC'),
        'content-length': String(docBody.length),
      },
      body: docBody,
    })
    const upDocJson = JSON.parse(upDoc.body.toString())
    check(upDocJson.ok === true, '.doc 上传返回 ok', upDoc.body.toString())
    check(upDocJson.id === 'doc1', '返回语料 id', String(upDocJson.id))
    check(upDoc.status === 200, 'HTTP 200', String(upDoc.status))
    check(up.calls.some((c) => c.url.startsWith('/sys/common/uploadCorpus')), '已调用 uploadCorpus')
    check(up.calls.some((c) => c.url.startsWith('/api/v1/kbdoc/addBatch')), '已调用 addBatch')

    console.log('\n=== 8) 下载鉴权错误 ===')
    const denied = await request(port, '/api/ucap-kb/file?id=denied&name=a.pdf')
    const deniedJson = JSON.parse(denied.body.toString())
    check(deniedJson.ok === false && deniedJson.needBind === true, '返回 needBind', denied.body.toString())
  } finally {
    await new Promise((resolve) => server.close(resolve))
    up.server.close()
  }

  console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
  if (fail) process.exitCode = 1
}

async function callRoute(route, method, url, headers) {
  const res = makeRes()
  await route.handler(makeReq(method, url, headers), res)
  return { status: res.statusCode, body: res.body }
}

main().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exitCode = 1 })