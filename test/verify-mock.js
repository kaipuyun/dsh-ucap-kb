/**
 * 回归验证：本地模拟后端（lib/mock.js）。
 *
 * 用途：开悟助手 `/secretkey` 的接口还没上线，拿不到 API Key，
 * 所以面板留了一个 mock 开关，让「知识库 / 文档解析测试」能直接看效果。
 * 这条用例保证这个口子是真的通的，而且不会悄悄污染真实链路。
 *
 *   A. 未绑定 → 试绑定（任意 key 都过）→ 已绑定，tokenHint 是前6+****+后4
 *   B. 知识库 / 文件：种子数据、文件夹、状态与进度
 *   C. 检索与文档解析测试：不选库=全部、选库=带库名
 *   D. 上传 → 未处理 → 入库进度能查到
 *   E. 失效 key（expired 开头）→ needBind，面板据此回粘贴页
 *   F. 解除绑定 → 回到未绑定
 *   G. mock 关掉时同一条链路走真实客户端（不会命中 mock）
 *
 * 用法：node test/verify-mock.js
 */
// 这条用例专测 mock 后端：即使外部环境变量把它关掉，也要在本进程里打开
process.env.UCAP_KB_MOCK = '1'

const { EventEmitter } = require('events')
const mockBackend = require('../lib/mock')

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
  return { ctx, tools, routes, creds }
}

function makeReq(method, url, body, headers) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = headers || {}
  process.nextTick(() => {
    if (body !== undefined) req.emit('data', Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)))
    req.emit('end')
  })
  return req
}
function makeRes() {
  // pipeDocFile 会把 res 当可写流用，所以这里得是个真的 EventEmitter
  const res = new EventEmitter()
  res.statusCode = 0
  res.headers = null
  res.body = ''
  // 这两个标记决定路由层「已经自己写过响应，不要再套 JSON」，必须照着真实 ServerResponse 置位
  res.headersSent = false
  res.writableEnded = false
  res.writeHead = (s, h) => {
    res.statusCode = s; res.headers = h; res.headersSent = true; return res
  }
  res.write = (c) => { res.body += Buffer.isBuffer(c) ? c.toString('utf8') : String(c); return true }
  res.end = (c) => {
    if (c) res.write(c)
    res.writableEnded = true
    res.emit('finish')
    return res
  }
  res.destroy = () => {}
  return res
}
async function callRoute(routes, method, url, body, headers) {
  const res = makeRes()
  await routes[0].handler(makeReq(method, url, body, headers), res)
  return { status: res.statusCode, body: res.body ? JSON.parse(res.body) : null }
}

/** 挂一个插件实例（每个场景一份，避免互相影响），并打开 mock */
function mount(opts) {
  mockBackend.resetMockState()
  const h = makeCtx()
  require('../lib/index.js').apply(h.ctx, Object.assign({ mock: { enabled: true } }, opts || {}))
  return h
}

async function partA() {
  console.log('\n=== A. 绑定流程')
  const { routes } = mount()

  const before = await callRoute(routes, 'GET', '/api/ucap-kb/status')
  check('初始未绑定', before.body.configured === false)
  check('status 带 mock 标记', before.body.mock === true)

  const bind = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: 'abcdef1234567890wxyz' })
  check('任意非空 key 都能绑定', bind.body.ok === true, JSON.stringify(bind.body).slice(0, 120))
  check('tokenHint 是前6+****+后4', bind.body.tokenHint === 'abcdef****wxyz', bind.body.tokenHint)
  check('绑定后能看到知识库数', bind.body.knowledgeBaseTotal === 3, 'total=' + bind.body.knowledgeBaseTotal)

  const after = await callRoute(routes, 'GET', '/api/ucap-kb/status')
  check('已绑定', after.body.configured === true)
  check('key 校验通过', after.body.tokenValid === true)
  check('status 不下发明文 key', !JSON.stringify(after.body).includes('abcdef1234567890'))

  const empty = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: '   ' })
  check('空 key 被拒', empty.body.ok === false && empty.body.error === 'invalid')
}

async function partB() {
  console.log('\n=== B. 知识库与文件')
  const { routes, creds } = mount()
  await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

  const kbs = await callRoute(routes, 'GET', '/api/ucap-kb/kbs?pageNo=1&pageSize=50')
  check('3 个知识库', kbs.body.knowledgeBases.length === 3, 'n=' + kbs.body.knowledgeBases.length)

  const root = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=kb-mock-1001&parentId=0')
  check('根目录 2 项（1 文件夹 + 1 文件）', root.body.total === 2, 'total=' + root.body.total)
  const folder = root.body.items.find((d) => d.isFolder)
  check('文件夹排在最前', !!folder && root.body.items[0].isFolder === true)
  check('文件夹没有状态/进度', folder.status === null && folder.progress === null)

  const inner = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=kb-mock-1001&parentId=' + folder.id)
  check('文件夹里 2 个文件', inner.body.total === 2, 'total=' + inner.body.total)
  const processing = inner.body.items.find((d) => d.status === 1)
  const done = inner.body.items.find((d) => d.status === 2)
  check('有一个处理中的文件（带进度）', !!processing && processing.progress > 0)
  check('处理完成的文件有大小', !!done && typeof done.size === 'number' && !!done.sizeText)

  const filtered = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=kb-mock-1001&parentId=0&name=接口')
  check('按名称过滤生效', filtered.body.total === 1 && filtered.body.items[0].name === '接口说明.md')

  const created = await callRoute(routes, 'POST', '/api/ucap-kb/kb-add', { name: '演示新库', description: '' })
  check('新建知识库', created.body.ok === true && created.body.knowledgeBase.name === '演示新库')

  const newFolder = await callRoute(routes, 'POST', '/api/ucap-kb/folder-add', { kbId: 'kb-mock-1001', name: '临时目录' })
  check('新建文件夹', newFolder.body.ok === true && newFolder.body.folder.isFolder === true)

  const delDoc = await callRoute(routes, 'POST', '/api/ucap-kb/delete', { id: newFolder.body.folder.id })
  check('删除文件夹', delDoc.body.ok === true)

  const delKb = await callRoute(routes, 'POST', '/api/ucap-kb/kb-delete', { id: created.body.knowledgeBase.id })
  check('删除知识库', delKb.body.ok === true)
}

async function partC() {
  console.log('\n=== C. 检索与文档解析测试')
  const { routes, creds } = mount()
  await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

  const all = await callRoute(routes, 'POST', '/api/ucap-kb/parse-test', { query: '差旅报销标准', kbIds: [] })
  check('不选库=全部', all.body.scope === 'all' && all.body.chunks.length > 0, 'chunks=' + all.body.chunks.length)
  check('全部模式没有来源库名', all.body.chunks.every((c) => !c.kbName))
  check('片段带文件名与正文', all.body.chunks.every((c) => !!c.fileName && !!c.snippet))

  const picked = await callRoute(routes, 'POST', '/api/ucap-kb/parse-test', {
    query: '差旅报销标准', kbIds: ['kb-mock-1001', 'kb-mock-1003'],
  })
  check('选库=2 个库都有命中', picked.body.scope === 'selected' && picked.body.chunks.length >= 2)
  check('不截断：returned 等于 matched',
    picked.body.returned === picked.body.matched, picked.body.returned + '/' + picked.body.matched)
  const names = new Set(picked.body.chunks.map((c) => c.kbName))
  check('每条片段带来源库名', picked.body.chunks.every((c) => !!c.kbName))
  check('两个库都出现在结果里', names.size === 2, JSON.stringify(Array.from(names)))

  const hits = await callRoute(routes, 'POST', '/api/ucap-kb/parse-test', {
    query: '差旅报销', kbIds: ['kb-mock-1003'],
  })
  const top = hits.body.chunks[0]
  check('命中的片段确实和问题相关', !!top && /报销/.test(top.snippet), top && top.snippet.slice(0, 40))

  const empty = await callRoute(routes, 'POST', '/api/ucap-kb/parse-test', { query: '', kbIds: [] })
  check('空问题返回 invalid', empty.body.ok === false && empty.body.error === 'invalid')

  const search = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '退款', kbIds: [] })
  check('/search 依旧可用', search.body.ok === true && search.body.chunks.length > 0)
}

async function partD() {
  console.log('\n=== D. 上传与入库进度')
  const { routes, creds } = mount()
  await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

  const upload = await callRoute(
    routes,
    'POST',
    '/api/ucap-kb/upload?kbId=kb-mock-1001&parentId=0',
    Buffer.from('模拟文件内容'),
    { 'content-type': 'text/plain', 'x-file-name': encodeURIComponent('模拟上传.md') },
  )
  check('上传成功', upload.body.ok === true, JSON.stringify(upload.body).slice(0, 140))
  check('上传后状态是未处理', upload.body.status === 0)
  check('返回字节数', upload.body.size === Buffer.byteLength('模拟文件内容'))

  const list = await callRoute(routes, 'GET', '/api/ucap-kb/docs?kbId=kb-mock-1001&parentId=0')
  check('新文件出现在列表里', list.body.items.some((d) => d.name === '模拟上传.md'))

  const progress = await callRoute(routes, 'GET', '/api/ucap-kb/progress?ids=' + upload.body.id)
  check('进度接口返回这条文件', progress.body.items.length === 1 && progress.body.items[0].id === upload.body.id,
    JSON.stringify(progress.body.items))

  const fileRes = makeRes()
  await routes[0].handler(makeReq('GET', '/api/ucap-kb/file?id=' + upload.body.id + '&name=x&mode=attachment'), fileRes)
  check('下载返回 200', fileRes.statusCode === 200, String(fileRes.statusCode))
  check('下载内容是模拟文件正文', /模拟上传\.md/.test(fileRes.body))
  check('下载标记为附件', String(fileRes.headers['content-disposition'] || '').startsWith('attachment'))
}

async function partE() {
  console.log('\n=== E. key 失效')
  const { routes, creds } = mount()
  await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'expired-token' } }))

  const kbs = await callRoute(routes, 'GET', '/api/ucap-kb/kbs')
  check('返回 needBind', kbs.body.ok === false && kbs.body.needBind === true, JSON.stringify(kbs.body).slice(0, 160))
  check('标记为过期', kbs.body.expired === true && kbs.body.error === 'auth_expired')

  const status = await callRoute(routes, 'GET', '/api/ucap-kb/status')
  check('status 把过期 key 判为失效', status.body.tokenValid === false && status.body.needBind === true)

  const bind = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: 'expired-token' })
  check('过期 key 绑不上', bind.body.ok === false && bind.body.needBind === true)
  check('带兜底标记（环境可能没开放）', bind.body.notReady === true)
}

async function partF() {
  console.log('\n=== F. 解除绑定')
  const { routes, creds } = mount()
  await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

  const out = await callRoute(routes, 'POST', '/api/ucap-kb/logout', {})
  check('解除绑定成功', out.body.ok === true && out.body.configured === false)

  const status = await callRoute(routes, 'GET', '/api/ucap-kb/status')
  check('回到未绑定', status.body.configured === false)
  check('tokenHint 已清空', !status.body.tokenHint)
}

async function partG() {
  console.log('\n=== G. 关掉 mock 不会命中假数据')
  // 本文件把 env 钉在 '1'；这一段要验证关掉的分支，临时改成 '0'
  process.env.UCAP_KB_MOCK = '0'
  mockBackend.resetMockState()
  const h = makeCtx()
  // 指向一个没人监听的端口：关掉 mock 后请求必然失败，说明确实没走 mock
  require('../lib/index.js').apply(h.ctx, { baseUrl: 'http://127.0.0.1:1', mock: { enabled: false } })
  await h.creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

  const status = await callRoute(h.routes, 'GET', '/api/ucap-kb/status')
  check('mock 已关', status.body.mock === false)
  check('连不上时 tokenValid 为 null（不误判成失效）', status.body.tokenValid === null,
    JSON.stringify(status.body).slice(0, 160))

  const kbs = await callRoute(h.routes, 'GET', '/api/ucap-kb/kbs')
  check('拿不到假知识库', kbs.body.ok !== true || !kbs.body.knowledgeBases)
  process.env.UCAP_KB_MOCK = '1'
}

async function main() {
  await partA()
  await partB()
  await partC()
  await partD()
  await partE()
  await partF()
  await partG()
  console.log('\n结果：' + (failures ? failures + ' 项 FAIL' : '全部 PASS'))
  process.exitCode = failures ? 1 : 0
}

main().catch((e) => { console.error(e); process.exitCode = 1 })