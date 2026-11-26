/**
 * 配置化回归（离线，不依赖开普云 / UCAP_KB_TOKEN）：
 *   A. config/default.json 默认值与深合并
 *   B. 旧的扁平 config.baseUrl 兼容
 *   C. ucap-kb-api 实际请求的路径来自配置
 *   D. 宿主 /config 下发客户端配置（含自定义 routePrefix）
 *   E. 凭证只存 token，不再写 baseUrl
 *
 * 用法：node test/verify-config.js
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { EventEmitter } = require('events')

// schema 需要从 DSH profile 的 node_modules 解析 schemastery，必须在隔离 HOME 之前加载
const { Config, DEFAULT_BASE_URL } = require('../lib/schema')

// 隔离凭证文件，避免命中本机真实的 ~/.dsh-ucap-kb/credentials.json
const TMP_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dsh-ucap-kb-config-'))
process.env.HOME = TMP_HOME
process.env.USERPROFILE = TMP_HOME

const { loadConfig, DEFAULTS } = require('../lib/config')
const ucapKb = require('../lib/ucap-kb-api')
const { createStore } = require('../lib/store')

let failures = 0
function check(label, cond, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

// ── A. 默认值与深合并 ──────────────────────────────────────
function partA() {
  console.log('\n=== A. 默认值与深合并')
  const cfg = loadConfig()
  check('default.json 不再写 baseUrl', DEFAULTS.server.baseUrl === undefined
    && cfg.server.baseUrl === undefined)
  check('认证头为 x-api-key', cfg.server.tokenHeader === 'x-api-key')
  // schemastery 是可选依赖：没装时 Config 为 null（插件照常工作，只是不注册配置 schema），
  // 这时只校验默认常量，装了再校验 hidden。
  check('schema 提供开发环境 baseUrl 且 hidden'
  + (Config ? '' : '（本机没装 schemastery，只校验默认常量）'),
  DEFAULT_BASE_URL === 'http://192.168.1.95:14017'
    && (!Config || (Config().baseUrl === DEFAULT_BASE_URL
      && Config.dict.baseUrl.meta.hidden === true)))
  // 授权页前缀每个环境都不一样（dev/test/master），所以默认留空、由部署方在 profile 里配；
  // 留空时面板会把跳转卡片置灰并提示「未配置授权地址」，不会静默失效。
  check('授权跳转地址默认为空（不写死环境前缀）',
    typeof cfg.auth.authorizeUrl === 'string' && cfg.auth.authorizeUrl === '')
  check('授权跳转地址可被 profile 覆盖',
    loadConfig({ auth: { authorizeUrl: 'https://example.test/prefix/#/secretkey?source=dsh' } })
      .auth.authorizeUrl === 'https://example.test/prefix/#/secretkey?source=dsh')
  check('语义搜索测试路由已注册', cfg.host.routes.searchTest === '/search-test')
  check('12 个上游路径齐全',
    ['kbList', 'kbQueryById', 'kbAdd', 'kbDelete', 'docList', 'docStatus', 'docDelete',
      'docDownload', 'docFolderAdd', 'docAddBatch', 'uploadCorpus', 'chatForSearch']
      .every((k) => typeof {
        kbList: cfg.knowledgeBase.list.url,
        kbQueryById: cfg.knowledgeBase.detail.url,
        kbAdd: cfg.knowledgeBase.add.url,
        kbDelete: cfg.knowledgeBase.delete.url,
        docList: cfg.doc.list.url,
        docStatus: cfg.doc.status.url,
        docDelete: cfg.doc.delete.url,
        docDownload: cfg.doc.download.url,
        docFolderAdd: cfg.doc.folderAdd.url,
        docAddBatch: cfg.doc.addBatch.url,
        uploadCorpus: cfg.doc.upload.url,
        chatForSearch: cfg.search.url,
      }[k] === 'string'))
  check('上传白名单/限额在 doc.upload',
    cfg.doc.upload.allowedExtensions.includes('pdf')
    && cfg.doc.upload.allowedExtensions.includes('xlsx')
    && !cfg.doc.upload.allowedExtensions.includes('zip')
    && cfg.doc.upload.sizeLimits.pdf === 157286400
    && cfg.doc.upload.sizeLimits.md === 10485760)
  check('检索参数在 search.param', cfg.search.param.promptCode === 'pmt_point_000003'
    && cfg.search.param.templateCode === 'tpl_point_000003'
    && cfg.search.param.moduleType === '3'
    && cfg.search.param.maxDocCharSize === undefined)
  check('结果裁剪在 search.result', cfg.search.result.toolLimit === 10
    && cfg.search.result.routeLimit === 200)

  const partial = loadConfig({ search: { result: { toolLimit: 3 } } })
  check('部分覆盖生效', partial.search.result.toolLimit === 3)
  check('未覆盖字段保留默认值', partial.search.result.routeLimit === 200
    && partial.search.param.promptCode === 'pmt_point_000003')
  check('返回配置被冻结', Object.isFrozen(partial) && Object.isFrozen(partial.search))
  check('默认值对象未被修改', DEFAULTS.search.result.toolLimit === 10)
}

// ── B. legacy 扁平 baseUrl ────────────────────────────────
function partB() {
  console.log('\n=== B. legacy 扁平 baseUrl')
  const cfg = loadConfig({ baseUrl: 'http://10.0.0.9:8080' })
  check('扁平 baseUrl 映射到 server.baseUrl', cfg.server.baseUrl === 'http://10.0.0.9:8080')
  check('不再保留顶层 baseUrl', cfg.baseUrl === undefined)
  const nested = loadConfig({ baseUrl: 'http://a', server: { baseUrl: 'http://b' } })
  check('嵌套 server.baseUrl 优先于扁平值', nested.server.baseUrl === 'http://b')
}

// ── C. 上游请求使用配置路径 ───────────────────────────────
function startUpstream() {
  const calls = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', (c) => { body += c })
    req.on('end', () => {
      calls.push({ method: req.method, url: req.url, body })
      let result = { records: [], total: 0 }
      if (req.url.startsWith('/custom/upload')) {
        result = { fileName: 'a.txt', url: '/stored/a.txt', fileSize: '12' }
      } else if (req.url.startsWith('/custom/addBatch')) {
        result = [{ id: 'd1', name: 'a.txt', type: 2, parentId: '0' }]
      } else if (req.url.startsWith('/custom/delete')) {
        result = 'ok'
      }
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' })
      res.end(JSON.stringify({ success: true, code: 200, message: '', result }))
    })
  })
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, calls, baseUrl: 'http://127.0.0.1:' + server.address().port })
    })
  })
}

async function partC() {
  console.log('\n=== C. 上游请求路径来自配置')
  const { server, calls, baseUrl } = await startUpstream()
  try {
    const cfg = loadConfig({
      knowledgeBase: { list: { url: '/custom/kb/list' } },
      doc: { upload: { url: '/custom/upload' }, addBatch: { url: '/custom/addBatch' }, delete: { url: '/custom/delete' } },
    })
    const client = ucapKb.createClient({ baseUrl, token: 'tk', config: cfg })

    await client.listKnowledgeBases({ pageNo: 2, pageSize: 5 })
    await client.listKnowledgeBaseDocs({ kbId: 'kb1', pageNo: 1 })
    await client.listDocStatus(['a', 'b'])
    await client.deleteDoc('d1')
    await client.uploadCorpus({ fileName: 'a.txt', data: Buffer.from('hello') })
    await client.addDocsBatch({ kbId: 'kb1', docs: [{ name: 'a.txt', downloadLink: '/stored/a.txt' }] })

    const urls = calls.map((c) => c.url)
    check('知识库列表用覆盖后的路径', urls.some((u) => u.startsWith('/custom/kb/list?pageNo=2')))
    check('文件列表用默认路径', urls.some((u) => u.startsWith('/api/v1/kbdoc/list?kbId=kb1')))
    check('进度接口用默认路径', urls.some((u) => u.startsWith('/api/v1/kbdoc/getStatusByCorpus?ids=a%2Cb')
      || u.startsWith('/api/v1/kbdoc/getStatusByCorpus?ids=a,b')))
    check('删除接口用覆盖路径', urls.some((u) => u.startsWith('/custom/delete?id=d1')))
    check('上传接口用覆盖路径', urls.some((u) => u.startsWith('/custom/upload')))
    check('登记语料用覆盖路径', urls.some((u) => u.startsWith('/custom/addBatch?kbId=kb1')))
  } finally {
    server.close()
  }
}

// ── D. 宿主 /config 路由 ──────────────────────────────────
function makeCtx() {
  const tools = []
  const routes = []
  const creds = {
    async readRecord() { return null },
    async modifyRecord(_k, mutate) { return mutate(null) },
    async deleteRecord() { return undefined },
  }
  const ctx = {
    tools: { register: (def) => { tools.push(def); return () => {} } },
    effect: (fn) => { const d = fn(); return typeof d === 'function' ? d : () => {} },
    on: () => () => {},
    get: (key) => (key === 'credentials' ? creds : undefined),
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

function makeReq(method, url) {
  const req = new EventEmitter()
  req.method = method
  req.url = url
  req.headers = {}
  process.nextTick(() => req.emit('end'))
  return req
}
function makeRes() {
  return {
    statusCode: 0, body: '',
    writeHead(s) { this.statusCode = s },
    end(c) { if (c) this.body += c },
  }
}

async function partD() {
  console.log('\n=== D. 宿主 /config 下发')
  const { ctx, tools, routes } = makeCtx()
  require('../lib/index.js').apply(ctx, {
    server: { baseUrl: 'http://127.0.0.1:9' },
    auth: { authorizeUrl: 'https://example.test/prefix/#/secretkey?source=dsh' },
    host: {
      routePrefix: '/custom/api',
      routes: { status: '/state' },
      tools: { listKnowledgeBases: 'custom_list_kbs' },
    },
  })

  check('工具名来自配置', tools.some((t) => t.name === 'custom_list_kbs'))
  check('路由前缀来自配置', routes[0] && routes[0].path === '/custom/api')

  const res = makeRes()
  await routes[0].handler(makeReq('GET', '/custom/api/config'), res)
  const body = JSON.parse(res.body)
  check('/config 返回 ok', body.ok === true)
  check('自定义路由已解析为完整路径', body.client.routes.status === '/custom/api/state')
  check('未覆盖的动作仍保留默认段', body.client.routes.docs === '/custom/api/docs')
  check('新增动作已下发', body.client.routes.kbAdd === '/custom/api/kb-add'
    && body.client.routes.kbDelete === '/custom/api/kb-delete'
    && body.client.routes.folderAdd === '/custom/api/folder-add')
  check('客户端轮询/分页已下发', body.client.poll.docProgressMs === 4000
    && body.client.paging.docPageSize === 100)
  check('状态颜色已下发', body.client.docStatusMeta['2'].color === '#16a34a')
  check('文件路由已下发', body.client.routes.file === '/custom/api/file'
    && body.client.routes.preview === '/custom/api/preview'
    && body.client.routes.viewer === '/custom/api/viewer.js')
  check('上传白名单/限额已下发', Array.isArray(body.client.upload.allowedExtensions)
    && body.client.upload.sizeLimits.pdf === 157286400
    && body.client.upload.sizeLimits.xlsx === 10485760)
  check('授权跳转地址原样下发', body.client.auth.authorizeUrl === 'https://example.test/prefix/#/secretkey?source=dsh')
  check('预览配置已下发', body.client.preview.enabled === true
    && Array.isArray(body.client.preview.extensions)
    && body.client.preview.extensions.includes('doc'))
}

// ── F. 授权地址按 baseUrl 自动匹配（部署方不用手配） ────────
async function partF() {
  console.log('\n=== F. 授权地址按 baseUrl 自动匹配')
  const readAuthorizeUrl = async (config) => {
    const { ctx, routes } = makeCtx()
    require('../lib/index.js').apply(ctx, config)
    const res = makeRes()
    await routes[0].handler(makeReq('GET', '/api/ucap-kb/config'), res)
    return JSON.parse(res.body).client.auth.authorizeUrl
  }

  const cases = [
    ['http://192.168.1.95:14017', 'http://192.168.1.95/ai-kaiwu-assistant-dev/#/secretkey?source=dsh'],
    ['http://192.168.1.95:14017/', 'http://192.168.1.95/ai-kaiwu-assistant-dev/#/secretkey?source=dsh'],
    ['http://192.168.1.95:24017', 'http://192.168.1.95/ai-kaiwu-assistant-test/#/secretkey?source=dsh'],
    ['https://ai.ucap.com.cn/ai-app-assistant/api', 'https://ai.ucap.com.cn/ai-app-assistant/#/secretkey?source=dsh'],
    ['https://ai.ucap.com.cn/ai-app-assistant', 'https://ai.ucap.com.cn/ai-app-assistant/#/secretkey?source=dsh'],
  ]
  for (const [baseUrl, want] of cases) {
    const got = await readAuthorizeUrl({ server: { baseUrl } })
    check('baseUrl=' + baseUrl + ' → ' + want.split('/#')[0], got === want, got)
  }

  const unknown = await readAuthorizeUrl({ server: { baseUrl: 'http://10.0.0.9:9999' } })
  check('没匹配到的环境不下发地址（面板会提示未配置）', unknown === '', unknown)

  const explicit = await readAuthorizeUrl({
    server: { baseUrl: 'http://192.168.1.95:14017' },
    auth: { authorizeUrl: 'https://example.test/override/#/secretkey?source=dsh' },
  })
  check('显式 authorizeUrl 优先于自动匹配', explicit === 'https://example.test/override/#/secretkey?source=dsh', explicit)
}

// ── E. 凭证只存 token ─────────────────────────────────────
async function partE() {
  console.log('\n=== E. 凭证只存 token')
  let record = null
  const creds = {
    async readRecord() { return record },
    async modifyRecord(_k, mutate) { record = await mutate(record); return record },
    async deleteRecord() { record = null },
  }
  const store = createStore({ get: () => creds }, { key: 'k', file: '.dsh-ucap-kb/credentials.json' })
  await store.save({ token: 'abc', baseUrl: 'http://should-not-be-saved' })
  check('payload 只含 token', record && record.payload.token === 'abc'
    && record.payload.baseUrl === undefined)
  const back = await store.read()
  check('读取返回 token', back && back.token === 'abc')
  check('读取不再返回 baseUrl', back.baseUrl === undefined)
}

async function main() {
  partA()
  partB()
  await partC()
  await partD()
  await partE()
  await partF()
  console.log('\n结果：' + (failures === 0 ? '全部 PASS' : failures + ' 项 FAIL'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error('FAILED:', (e && e.stack) || e); process.exit(1) })