/**
 * 文件下载流式接口（离线 mock 上游）：
 *   · 带 x-api-key、转发 Range
 *   · 透传 206 / Content-Type / Content-Range / Accept-Ranges
 *   · 401 归类为鉴权错误
 *   · 下载路径来自配置
 *
 * 用法：node test/verify-download.js
 */

// 回归用例打的是真实客户端链路：显式关掉本地模拟后端（见 lib/mock.js）
process.env.UCAP_KB_MOCK = '0'

const http = require('http')
const { loadConfig } = require('../lib/config')
const ucapKb = require('../lib/ucap-kb-api')

let pass = 0
let fail = 0
function check(ok, label, extra) {
  if (ok) { pass++; console.log('  PASS ' + label + (extra === undefined ? '' : ' — ' + extra)) }
  else { fail++; console.log('  FAIL ' + label + (extra === undefined ? '' : ' — ' + extra)) }
}

function readStream(stream) {
  return new Promise((resolve, reject) => {
    const chunks = []
    stream.on('data', (c) => chunks.push(c))
    stream.on('end', () => resolve(Buffer.concat(chunks)))
    stream.on('error', reject)
  })
}

function startUpstream() {
  const calls = []
  const server = http.createServer((req, res) => {
    calls.push({ url: req.url, headers: req.headers })
    if (req.url.startsWith('/api/v1/kbdoc/download')) {
      if (req.headers['x-api-key'] !== 'tk') {
        res.writeHead(401, { 'content-type': 'application/json' })
        return res.end(JSON.stringify({ success: false, code: 401, message: 'Token失效，请重新登录!' }))
      }
      const range = req.headers.range
      if (range === 'bytes=0-4') {
        res.writeHead(206, {
          'content-type': 'application/octet-stream',
          'content-length': '5',
          'content-range': 'bytes 0-4/10',
          'accept-ranges': 'bytes',
        })
        return res.end(Buffer.from('hello'))
      }
      res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': '10', 'accept-ranges': 'bytes' })
      return res.end(Buffer.from('0123456789'))
    }
    if (req.url.startsWith('/custom/download')) {
      res.writeHead(200, { 'content-type': 'text/plain', 'content-length': '7' })
      return res.end(Buffer.from('custom!'))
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

async function main() {
  const { server, calls, baseUrl } = await startUpstream()
  try {
    const client = ucapKb.createClient({ baseUrl, token: 'tk', config: loadConfig() })

    console.log('=== 1) 普通下载 ===')
    const full = await client.openDocFile('d1')
    const buf = await readStream(full.stream)
    check(full.statusCode === 200, '状态 200', String(full.statusCode))
    check(full.headers['content-type'] === 'application/pdf', '透传 Content-Type', full.headers['content-type'])
    check(full.headers['accept-ranges'] === 'bytes', '透传 Accept-Ranges')
    check(buf.toString('utf8') === '0123456789', '字节完整', buf.toString('utf8'))
    check(calls[0].headers['x-api-key'] === 'tk', '请求带 x-api-key')

    console.log('\n=== 2) Range 透传 ===')
    const part = await client.openDocFile('d1', { range: 'bytes=0-4' })
    const partBuf = await readStream(part.stream)
    check(part.statusCode === 206, '状态 206', String(part.statusCode))
    check(part.headers['content-range'] === 'bytes 0-4/10', '透传 Content-Range', part.headers['content-range'])
    check(partBuf.toString('utf8') === 'hello', '只返回请求的字节段')
    check(calls[1].headers.range === 'bytes=0-4', 'Range 已转发给上游')

    console.log('\n=== 3) 401 → 鉴权错误 ===')
    const noToken = ucapKb.createClient({ baseUrl, token: 'bad', config: loadConfig() })
    let authErr = null
    try {
      await noToken.openDocFile('d1')
    } catch (e) { authErr = e }
    check(!!authErr && (authErr.code === 'auth_expired' || authErr.code === 'auth_invalid'), '归类为鉴权错误', authErr && authErr.code)
    check(ucapKb.isAuthError(authErr) === true, 'isAuthError 命中')

    console.log('\n=== 4) 下载路径来自配置 ===')
    const cfg = loadConfig({ doc: { download: { url: '/custom/download' } } })
    const c2 = ucapKb.createClient({ baseUrl, token: 'tk', config: cfg })
    const r2 = await c2.openDocFile('d2')
    const b2 = await readStream(r2.stream)
    check(b2.toString('utf8') === 'custom!', '走覆盖后的路径', b2.toString('utf8'))
    check(calls.some((c) => c.url.startsWith('/custom/download?id=d2')), '请求了 /custom/download?id=d2')
  } finally {
    server.close()
  }

  console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
  if (fail) process.exitCode = 1
}

main().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exitCode = 1 })