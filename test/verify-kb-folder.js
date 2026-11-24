/**
 * 回归验证：知识库 / 文件夹的新增与删除。
 *
 *   A. 客户端报文：kb/add、kb/delete、kbdoc/add、kbdoc/delete
 *   B. 宿主路由：/api/ucap-kb/kb-add、/kb-delete、/folder-add、/delete
 *   C. 接口失败原样透传（success=false 的 message）
 *   D. 工具层：删除确认 / 新增调用
 *
 * 全部走本地 mock 服务，不需要真实环境、不依赖 UCAP_KB_TOKEN。
 *
 * 用法：node test/verify-kb-folder.js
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

/** mode: ok | failAdd */
function startServer(mode) {
  const calls = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      let parsedBody = null
      try { parsedBody = body ? JSON.parse(body) : null } catch { /* 非 JSON */ }
      calls.push({ method: req.method, url: req.url, body: parsedBody, headers: req.headers })

      const send = (payload, status) => {
        res.writeHead(status || 200, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify(payload))
      }

      if (req.url.startsWith('/api/v1/kb/add')) {
        if (mode === 'failAdd') return send({ success: false, code: 500, message: '知识库名称已存在', result: null })
        return send({ success: true, code: 200, message: '', result: { id: 'new-kb', name: parsedBody.name, description: parsedBody.description } })
      }
      if (req.url.startsWith('/api/v1/kb/delete')) return send({ success: true, code: 200, message: '', result: 'ok' })
      if (req.url.startsWith('/api/v1/kbdoc/add')) {
        return send({ success: true, code: 200, message: '', result: { id: 'folder1', name: parsedBody.name, type: parsedBody.type, parentId: parsedBody.parentId } })
      }
      if (req.url.startsWith('/api/v1/kbdoc/delete')) return send({ success: true, code: 200, message: '', result: 'ok' })
      if (req.url.startsWith('/api/v1/kb/list')) {
        return send({ success: true, code: 200, message: '', result: { total: 1, records: [{ id: 'kb1', name: '库一' }] } })
      }
      return send({ success: false, code: 404, message: 'no route' }, 404)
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

async function partA() {
  console.log('\n=== A. 客户端报文')
  const { server, calls, baseUrl } = await startServer('ok')
  try {
    const client = ucapKb.createClient({ baseUrl, token: 'tk' })

    const kb = await client.addKnowledgeBase({ name: '新库', description: '说明' })
    const add = calls.find((c) => c.url.startsWith('/api/v1/kb/add'))
    check('新增知识库路径正确', !!add && add.method === 'POST')
    check('新增知识库报文正确', JSON.stringify(add.body) === JSON.stringify({
      name: '新库', description: '说明', graphFlag: '0', dataType: '1', moduleType: '5',
    }), JSON.stringify(add.body))
    check('新增知识库带 x-api-key', add.headers['x-api-key'] === 'tk')
    check('返回知识库已归一化', kb && kb.id === 'new-kb' && kb.name === '新库')

    await client.deleteKnowledgeBase('kb1')
    const del = calls.find((c) => c.url.startsWith('/api/v1/kb/delete'))
    check('删除知识库方法与参数正确', del && del.method === 'DELETE' && del.url === '/api/v1/kb/delete?id=kb1')

    const folder = await client.addFolder({ kbId: 'kb1', name: '目录一', parentId: '0' })
    const fadd = calls.find((c) => c.url.startsWith('/api/v1/kbdoc/add'))
    check('新增文件夹路径带 kbId', fadd && fadd.url === '/api/v1/kbdoc/add?kbId=kb1')
    check('新增文件夹报文正确', JSON.stringify(fadd.body) === JSON.stringify({ name: '目录一', type: 1, parentId: '0' }),
      JSON.stringify(fadd.body))
    check('返回文件夹已归一化', folder && folder.id === 'folder1' && folder.isFolder === true)

    await client.deleteDoc('folder1')
    const ddoc = calls.find((c) => c.url.startsWith('/api/v1/kbdoc/delete'))
    check('删除文件夹复用 kbdoc/delete', ddoc && ddoc.method === 'DELETE' && ddoc.url === '/api/v1/kbdoc/delete?id=folder1')
  } finally { server.close() }
}

async function partB() {
  console.log('\n=== B. 宿主路由')
  const { server, baseUrl } = await startServer('ok')
  try {
    const { ctx, routes, creds } = makeCtx()
    require('../lib/index.js').apply(ctx, { baseUrl })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

    const addKb = await callRoute(routes, 'POST', '/api/ucap-kb/kb-add', { name: '来自路由', description: '' })
    check('kb-add 返回成功', addKb.body.ok === true && addKb.body.knowledgeBase.id === 'new-kb',
      JSON.stringify(addKb.body).slice(0, 120))

    const addKbBad = await callRoute(routes, 'POST', '/api/ucap-kb/kb-add', { name: '' })
    check('kb-add 缺名称返回 invalid', addKbBad.body.ok === false && addKbBad.body.error === 'invalid')

    const delKb = await callRoute(routes, 'POST', '/api/ucap-kb/kb-delete', { id: 'kb1' })
    check('kb-delete 返回成功', delKb.body.ok === true && delKb.body.deletedId === 'kb1')

    const addFolder = await callRoute(routes, 'POST', '/api/ucap-kb/folder-add', { kbId: 'kb1', name: '目录', parentId: '0' })
    check('folder-add 返回成功', addFolder.body.ok === true && addFolder.body.folder.id === 'folder1')

    const delDoc = await callRoute(routes, 'POST', '/api/ucap-kb/delete', { id: 'folder1' })
    check('delete 可删文件夹', delDoc.body.ok === true && delDoc.body.deletedId === 'folder1')
  } finally { server.close() }
}

async function partC() {
  console.log('\n=== C. 接口失败原样透传')
  const { server, baseUrl } = await startServer('failAdd')
  try {
    const client = ucapKb.createClient({ baseUrl, token: 'tk' })
    let err = null
    try { await client.addKnowledgeBase({ name: '新库' }) } catch (e) { err = e }
    check('客户端抛出服务端 message', !!err && err.message === '知识库名称已存在', err && err.message)
    check('失败码为 api', !!err && err.code === 'api', err && err.code)

    const { ctx, routes, creds } = makeCtx()
    require('../lib/index.js').apply(ctx, { baseUrl })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))
    const r = await callRoute(routes, 'POST', '/api/ucap-kb/kb-add', { name: '新库' })
    check('路由返回失败 message', r.body.ok === false && r.body.message === '知识库名称已存在',
      JSON.stringify(r.body).slice(0, 120))
  } finally { server.close() }
}

async function partD() {
  console.log('\n=== D. 工具层')
  const { server, baseUrl } = await startServer('ok')
  try {
    const { ctx, tools, creds } = makeCtx()
    require('../lib/index.js').apply(ctx, { baseUrl })
    await creds.modifyRecord('dsh-ucap-kb/api-key', () => ({ kind: 'grant', payload: { token: 'tk' } }))

    const createKb = tools.find((t) => t.name === 'ucap_kb_create_knowledge_base')
    const created = JSON.parse((await createKb.execute({ name: '工具新建' })).text)
    check('工具新增知识库成功', created.ok === true && created.knowledgeBase.id === 'new-kb')

    const delKb = tools.find((t) => t.name === 'ucap_kb_delete_knowledge_base')
    const noConfirm = JSON.parse((await delKb.execute({ knowledge_base_id: 'kb1' })).text)
    check('删除知识库未确认时拒绝', noConfirm.ok === false && noConfirm.error === 'confirm_required')
    const confirmed = JSON.parse((await delKb.execute({ knowledge_base_id: 'kb1', confirm: true })).text)
    check('删除知识库确认后执行', confirmed.ok === true && confirmed.deletedId === 'kb1')

    const createFolder = tools.find((t) => t.name === 'ucap_kb_create_folder')
    const folder = JSON.parse((await createFolder.execute({ knowledge_base_id: 'kb1', name: '工具目录' })).text)
    check('工具新增文件夹成功', folder.ok === true && folder.folder.id === 'folder1')
  } finally { server.close() }
}

async function main() {
  await partA()
  await partB()
  await partC()
  await partD()
  console.log('\n结果：' + (failures === 0 ? '全部 PASS' : failures + ' 项 FAIL'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exit(1) })