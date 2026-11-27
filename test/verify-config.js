/**
 * 配置化回归（离线，不依赖开普云 / UCAP_KB_TOKEN）：
 *   A. config/default.json 默认值与深合并
 *   B. 旧的扁平 config.baseUrl 兼容
 *   C. ucap-kb-api 实际请求的路径来自配置
 *   D. 宿主 /config 下发客户端配置（含自定义 routePrefix）
 *   E. 凭证记录格式（api-key）
 *   F. 授权页地址：默认值与环境一致性
 *
 * 用法：node test/verify-config.js
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { EventEmitter } = require('events')

// schema 需要从 DSH profile 的 node_modules 解析 schemastery，必须在隔离 HOME 之前加载
const { Config, DEFAULT_BASE_URL, DEFAULT_AUTHORIZE_URL } = require('../lib/schema')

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
  check('schema 提供 baseUrl 默认值且 hidden'
  + (Config ? '' : '（本机没装 schemastery，只校验默认常量）'),
  typeof DEFAULT_BASE_URL === 'string' && DEFAULT_BASE_URL.startsWith('https://')
    && (!Config || (Config().baseUrl === DEFAULT_BASE_URL
      && Config.dict.baseUrl.meta.hidden === true)))
  // 授权页地址跟 baseUrl 一样是「环境值」：默认值放 schema，换环境由 profile 成对覆盖。
  check('schema 提供授权页默认值且 hidden'
  + (Config ? '' : '（本机没装 schemastery，只校验默认常量）'),
  typeof DEFAULT_AUTHORIZE_URL === 'string' && DEFAULT_AUTHORIZE_URL.startsWith('https://')
    && (!Config || (Config().auth.authorizeUrl === DEFAULT_AUTHORIZE_URL
      && Config.dict.auth.dict.authorizeUrl.meta.hidden === true)))
  check('default.json 不再存环境地址（auth.authorizeUrls 已移除）',
    DEFAULTS.auth === undefined && loadConfig().auth === undefined)
  check('授权跳转地址可被 profile 覆盖',
    loadConfig({ auth: { authorizeUrl: 'https://example.test/prefix/#/secretkey?source=dsh' } })
      .auth.authorizeUrl === 'https://example.test/prefix/#/secretkey?source=dsh')
  check('语义检索路由唯一（/search，不再有 search-test）',
    cfg.host.routes.search === '/search' && cfg.host.routes.searchTest === undefined)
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
    && cfg.search.result.snippetLimit === 600
    && cfg.search.result.panelSnippetLimit === 800)
  check('工具取数上限 20（与上游召回数量对齐）',
    cfg.search.result.toolLimitMax === 20, String(cfg.search.result.toolLimitMax))

  const partial = loadConfig({ search: { result: { toolLimit: 3 } } })
  check('部分覆盖生效', partial.search.result.toolLimit === 3)
  check('未覆盖字段保留默认值', partial.search.result.panelSnippetLimit === 800
    && partial.search.param.promptCode === 'pmt_point_000003')
  check('部分覆盖时上限也跟着保留', partial.search.result.toolLimitMax === 20,
    String(partial.search.result.toolLimitMax))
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

// ── F. 授权页地址：默认值 + 环境一致性 ─────────────────────
async function partF() {
  console.log('\n=== F. 授权页地址（默认值 / 环境一致性）')
  const readAuthorizeUrl = async (config) => {
    const { ctx, routes } = makeCtx()
    require('../lib/index.js').apply(ctx, config)
    const res = makeRes()
    await routes[0].handler(makeReq('GET', '/api/ucap-kb/config'), res)
    return JSON.parse(res.body).client.auth.authorizeUrl
  }

  const INNER_API = 'http://10.0.0.9:14017'
  const INNER_PAGE = 'http://page.example.test/dev/#/secretkey?source=dsh'

  // 1) 零配置 → 默认授权页（终端用户的状态）
  check('零配置 → 默认授权页', (await readAuthorizeUrl({})) === DEFAULT_AUTHORIZE_URL)

  // 2) 默认 baseUrl 的几种写法都算同一环境（末尾斜杠归一、不带 /api 也认）
  for (const baseUrl of [DEFAULT_BASE_URL, DEFAULT_BASE_URL + '/', DEFAULT_BASE_URL.replace(/\/api$/, '')]) {
    check('baseUrl 变体 ' + baseUrl + ' → 同一环境',
      (await readAuthorizeUrl({ baseUrl })) === DEFAULT_AUTHORIZE_URL)
  }

  // 3) 只配一半：两个方向都拦下，宁可置灰也不跳到错误环境
  check('只改 baseUrl → 不下发', (await readAuthorizeUrl({ baseUrl: INNER_API })) === '')
  check('只改授权页 → 不下发', (await readAuthorizeUrl({ auth: { authorizeUrl: INNER_PAGE } })) === '')
  check('嵌套 server.baseUrl 同样受保护', (await readAuthorizeUrl({ server: { baseUrl: INNER_API } })) === '')

  // 4) 成对覆盖
  check('baseUrl + auth.authorizeUrl 成对覆盖生效',
    (await readAuthorizeUrl({ baseUrl: INNER_API, auth: { authorizeUrl: INNER_PAGE } })) === INNER_PAGE)

  // 5) 已废弃的映射表不再参与解析
  check('auth.authorizeUrls 已废弃（不再查表）',
    (await readAuthorizeUrl({
      baseUrl: INNER_API,
      auth: { authorizeUrls: { [INNER_API]: INNER_PAGE } },
    })) === '')
}

// ── E. 凭证记录：kind api-key ──────────────────────────────
async function partE() {
  console.log('\n=== E. 凭证记录（api-key）')
  let record = null
  const creds = {
    async readRecord() { return record },
    async modifyRecord(_k, mutate) { record = await mutate(record); return record },
    async deleteRecord() { record = null },
  }
  const store = createStore({ get: () => creds }, { key: 'k', file: '.dsh-ucap-kb/credentials.json' })

  await store.save({ token: 'abc' })
  check('存成 api-key，只带 key',
    record && record.kind === 'api-key' && record.key === 'abc'
      && Object.keys(record).length === 2, JSON.stringify(record))
  const back = await store.read()
  check('读取返回 token', back && back.token === 'abc')
  check('读取不返回 baseUrl', back.baseUrl === undefined)

  // 异常记录不给下游一个空 key，一律当未配置
  record = { kind: 'api-key' }
  check('api-key 但没有 key → 视为未配置', (await store.read()) === null)
  record = { kind: 'grant', payload: { token: 'x' } }
  check('非 api-key 记录 → 视为未配置', (await store.read()) === null)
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