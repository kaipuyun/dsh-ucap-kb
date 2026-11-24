/**
 * 浏览器半的交互冒烟测试：jsdom + 真 React，把面板真实的几条路径走一遍。
 *  1. 未配置 → 出接入表单
 *  2. 已配置 → 知识库列表
 *  3. 点知识库 → 文件列表
 *  4. 删除 → 二次确认 → 发出 delete 请求
 *  5. 检索 → 渲染命中片段
 *
 * 网络全部用 mock，不碰真实环境。
 */

const webNM = 'D:/appcode/deepseek-harness/apps/web/node_modules'
const React = require(webNM + '/react')
const ReactDOMClient = require(webNM + '/react-dom/client')
const { Simulate } = require(webNM + '/react-dom/test-utils')
const { JSDOM } = require('D:/appcode/deepseek-harness/node_modules/jsdom')

const { act } = React
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3080/',
  pretendToBeVisual: true,
})
global.window = dom.window
global.document = dom.window.document
global.navigator = dom.window.navigator
global.HTMLElement = dom.window.HTMLElement
global.Event = dom.window.Event
global.Node = dom.window.Node
global.IS_REACT_ACT_ENVIRONMENT = true

// ── mock 后端 ──────────────────────────────────────────────
const calls = []
let configured = true
// 模拟 token 过期：kbs 接口返回 needBind
let tokenExpired = false
// 模拟打开面板时 status 就判定 token 失效（null = 不返回 tokenValid 字段）
let statusTokenValid = null
// 模拟上传接口失败（用于验证错误文案不会被「上传中…」盖住）
let uploadFails = false
// 模拟旧宿主：/config 还没有 upload 限额（插件更新但 DSH 未重启时会出现）
let includeUploadConfig = true
// 模拟配置里扩展名/限额键写成大写
let uppercaseUploadConfig = false

const KB_LIST = {
  ok: true, total: 2, pageNo: 1, pageSize: 200,
  knowledgeBases: [
    { id: 'kb1', name: '新冠知识库', createTime: '2026-11-16 11:00:00' },
    { id: 'kb2', name: '多库测试-10', createTime: '2026-11-16 11:17:05' },
  ],
}
const DOC_LIST = {
  ok: true, total: 4,
  items: [
    { id: 'd1', name: '手册.pdf', isFolder: false, status: 2, statusLabel: '处理完成', size: 2048, progress: 100, createTime: '2026-11-16 11:51:57' },
    { id: 'd2', name: '子目录', isFolder: true, status: null, statusLabel: '—', size: null, progress: null, createTime: '2026-11-16 11:51:57' },
    { id: 'd3', name: '待入库.docx', isFolder: false, status: 1, statusLabel: '处理中', size: 4096, progress: 30, createTime: '2026-11-16 11:52:57' },
    { id: 'd4', name: '旧版文档.doc', isFolder: false, status: 2, statusLabel: '处理完成', size: 8192, progress: 100, createTime: '2026-11-16 11:53:57' },
  ],
}
// 进度轮询返回：第一次把 30% 推到 65%
let progressReply = { id: 'd3', status: 1, progress: 65, statusLabel: '处理中' }
const SEARCH_RESULT = {
  ok: true, query: '隔离条件', matched: 1,
  chunks: [{ index: 1, fileName: '手册.pdf', snippet: '至少需要一个单独、能通风的房间，配备体温计、口罩等防疫物资。' }],
}

global.fetch = async (url, init) => {
  const u = String(url)
  calls.push({
    url: u,
    method: (init && init.method) || 'GET',
    body: init && init.body,
    headers: (init && init.headers) || {},
  })
  let payload = { ok: true }
  if (u.startsWith('/api/ucap-kb/config')) {
    payload = {
      ok: true,
      client: {
        routes: {
          status: '/api/ucap-kb/status', auth: '/api/ucap-kb/auth', logout: '/api/ucap-kb/logout',
          kbs: '/api/ucap-kb/kbs', docs: '/api/ucap-kb/docs', progress: '/api/ucap-kb/progress',
          delete: '/api/ucap-kb/delete', kbAdd: '/api/ucap-kb/kb-add', kbDelete: '/api/ucap-kb/kb-delete',
          folderAdd: '/api/ucap-kb/folder-add', upload: '/api/ucap-kb/upload', search: '/api/ucap-kb/search',
          file: '/api/ucap-kb/file', preview: '/api/ucap-kb/preview', viewer: '/api/ucap-kb/viewer.js',
          test: '/api/ucap-kb/test',
        },
        poll: { docProgressMs: 4000 },
        paging: { docPageSize: 100, kbPageSize: 200 },
        ...(includeUploadConfig ? {
          upload: uppercaseUploadConfig ? {
            allowedExtensions: ['PDF', 'DOC', 'DOCX', 'MD', 'TXT', 'XLS', 'XLSX'],
            sizeLimits: {
              PDF: 157286400, DOC: 157286400, DOCX: 157286400,
              MD: 10485760, TXT: 10485760, XLS: 10485760, XLSX: 10485760,
            },
            maxBytes: 157286400,
          } : {
            allowedExtensions: ['pdf', 'doc', 'docx', 'md', 'txt', 'xls', 'xlsx'],
            sizeLimits: {
              pdf: 157286400, doc: 157286400, docx: 157286400,
              md: 10485760, txt: 10485760, xls: 10485760, xlsx: 10485760,
            },
            maxBytes: 157286400,
          },
        } : {}),
        preview: {
          enabled: true,
          viewerVersion: '1.0.0',
          extensions: ['pdf', 'doc', 'docx', 'md', 'txt', 'xls', 'xlsx'],
        },
        docStatusMeta: {
          0: { color: '#9ca3af', key: 'statusPending' },
          1: { color: '#2563eb', key: 'statusProcessing' },
          2: { color: '#16a34a', key: 'statusDone' },
          '-3': { color: '#dc2626', key: 'statusFailed' },
        },
      },
    }
  } else if (u.startsWith('/api/ucap-kb/status')) {
    const valid = statusTokenValid === null ? {} : (statusTokenValid
      ? { tokenValid: true }
      : { tokenValid: false, expired: true, needBind: true, authMessage: 'Token失效，请重新登录!' })
    payload = configured
      ? { ok: true, configured: true, tokenHint: 'eyJraW****JZzw', baseUrl: 'https://ai.ucap.com.cn/ai-app-assistant/api', source: 'credentials', ...valid }
      : { ok: true, configured: false, tokenHint: '', baseUrl: 'https://ai.ucap.com.cn/ai-app-assistant/api', source: '' }
  } else if (u.startsWith('/api/ucap-kb/kb-add')) {
    payload = { ok: true, knowledgeBase: { id: 'kb-new', name: '面板新建库' } }
  } else if (u.startsWith('/api/ucap-kb/kb-delete')) {
    payload = { ok: true, deletedId: 'kb2', result: '删除成功!' }
  } else if (u.startsWith('/api/ucap-kb/folder-add')) {
    payload = { ok: true, folder: { id: 'f-new', name: '面板新目录', isFolder: true } }
  } else if (u.startsWith('/api/ucap-kb/kbs')) {
    payload = tokenExpired
      ? {
        ok: false, error: 'auth_expired', expired: true, needBind: true,
        message: 'Token失效，请重新登录!（HTTP 401）',
        hint: 'X-API-Key 已过期，需要重新绑定开普云账号。',
      }
      : KB_LIST
  }
  else if (u.startsWith('/api/ucap-kb/docs')) payload = DOC_LIST
  else if (u.startsWith('/api/ucap-kb/upload')) payload = uploadFails
    ? { ok: false, error: 'api', message: '上传失败测试' }
    : { ok: true, id: 'new1', name: '测试 上传.pdf', size: 5555, sizeText: '5.4 KB', status: 0, statusLabel: '未处理' }
  else if (u.startsWith('/api/ucap-kb/progress')) payload = { ok: true, items: [progressReply] }
  else if (u.startsWith('/api/ucap-kb/delete')) payload = { ok: true, deletedId: 'd1', result: '删除成功!' }
  else if (u.startsWith('/api/ucap-kb/search')) payload = SEARCH_RESULT
  else if (u.startsWith('/api/ucap-kb/auth')) { configured = true; payload = { ok: true, configured: true, knowledgeBaseTotal: 2 } }
  return { ok: true, status: 200, json: async () => payload }
}

// ── 加载 client.js ────────────────────────────────────────
let captured = null
global.window.__ModuleLoader__ = { load: (def) => { captured = def } }
require('../lib/client.js')

const mod = captured.factory((id) => {
  if (id === 'react') return React
  throw new Error('未预期的 require：' + id)
})

const registered = []
mod.apply({
  get: () => undefined,
  effect: (fn) => { fn(); return () => {} },
  slots: {
    inject: (key, cb) => { cb(); return () => {} },
    register: (opts, comp) => { registered.push({ opts, comp }); return () => {} },
  },
})
const Panel = registered.find((r) => r.opts.name === 'main').comp

// ── 小工具 ────────────────────────────────────────────────
let failures = 0
function assert(cond, message) {
  if (cond) { console.log('  ✓ ' + message) }
  else { failures++; console.log('  ✗ ' + message) }
}
function text() { return dom.window.document.getElementById('root').textContent || '' }
function buttons() { return Array.from(dom.window.document.querySelectorAll('button')) }
function findByText(sel, label) {
  const all = Array.from(dom.window.document.querySelectorAll(sel))
    .filter((el) => (el.textContent || '').trim() === label)
  // 取最内层那个（后代更少的），点它事件才会冒泡到带 onClick 的行
  return all.sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0]
}
async function flush() { await act(async () => { await new Promise((r) => setTimeout(r, 0)) }) }
function setInputValue(input, value) {
  // 用 React 自己的 Simulate：直接走合成事件，不依赖 valueTracker
  Simulate.change(input, { target: { value } })
  if (input.value !== value) input.value = value
}

async function mount() {
  const container = dom.window.document.getElementById('root')
  const root = ReactDOMClient.createRoot(container)
  await act(async () => { root.render(React.createElement(Panel)) })
  await flush()
  return root
}

/**
 * 重新调用一次 factory，得到全新的闭包（CLIENT_CONFIG / configPromise 都是新的）。
 * 用来模拟「宿主 /config 返回不同的配置」——同一个进程里普通 mount 会复用第一次的配置。
 */
async function mountFresh() {
  const reg = []
  const mod2 = captured.factory((id) => {
    if (id === 'react') return React
    throw new Error('未预期的 require：' + id)
  })
  mod2.apply({
    get: () => undefined,
    effect: (fn) => { fn(); return () => {} },
    slots: {
      inject: (key, cb) => { cb(); return () => {} },
      register: (opts, comp) => { reg.push({ opts, comp }); return () => {} },
    },
  })
  const Comp = reg.find((r) => r.opts.name === 'main').comp
  const container = dom.window.document.getElementById('root')
  const root = ReactDOMClient.createRoot(container)
  await act(async () => { root.render(React.createElement(Comp)) })
  await flush()
  return root
}

async function main() {
  // 1) 已配置：知识库列表
  console.log('\n[1] 已配置 → 知识库列表')
  configured = true
  let root = await mount()
  assert(text().includes('新冠知识库'), '列出知识库「新冠知识库」')
  assert(text().includes('多库测试-10'), '列出知识库「多库测试-10」')

  // 1b) 新建知识库
  console.log('\n[1b] 新建知识库')
  const newKbBtn = buttons().find((b) => (b.textContent || '').trim() === '+')
  assert(!!newKbBtn, '左侧有「+」新建按钮')
  await act(async () => { newKbBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const kbNameInput = dom.window.document.querySelector('input[placeholder="知识库名称"]')
  const kbDescInput = dom.window.document.querySelector('input[placeholder="描述（可空）"]')
  assert(!!kbNameInput && !!kbDescInput, '出现名称/描述输入框')
  await act(async () => { setInputValue(kbNameInput, '面板新建库'); setInputValue(kbDescInput, '说明') })
  await flush()
  const createKbBtn = buttons().find((b) => (b.textContent || '').trim() === '创建')
  await act(async () => { createKbBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const kbAddCall = calls.find((c) => c.url.includes('/api/ucap-kb/kb-add'))
  assert(!!kbAddCall, '发出新增知识库请求')
  assert(kbAddCall && JSON.parse(kbAddCall.body).name === '面板新建库', '新增请求带名称')

  // 1c) 删除知识库 → 二次确认
  console.log('\n[1c] 删除知识库')
  const kbDelBtn = buttons().find((b) => b.getAttribute('title') === '删除知识库')
  assert(!!kbDelBtn, '知识库行有删除按钮')
  await act(async () => { kbDelBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  assert(text().includes('知识库及库内文件将全部删除'), '出现删除确认说明')
  assert(!calls.some((c) => c.url.includes('/api/ucap-kb/kb-delete')), '确认之前不发删除请求')
  const kbDelConfirm = buttons().find((b) => (b.textContent || '').trim() === '确认删除知识库')
  await act(async () => { kbDelConfirm.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const kbDelCall = calls.find((c) => c.url.includes('/api/ucap-kb/kb-delete'))
  assert(!!kbDelCall, '确认后发出删除知识库请求')
  assert(kbDelCall && JSON.parse(kbDelCall.body).id === 'kb1', '删除请求带 kb1')

  // 2) 点知识库 → 文件列表
  console.log('\n[2] 点击知识库 → 文件列表')
  const kbRow = findByText('div', '新冠知识库')
  await act(async () => { kbRow.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  assert(calls.some((c) => c.url.includes('/api/ucap-kb/docs?') && c.url.includes('kbId=kb1')), '请求了文件列表 kbId=kb1')
  assert(text().includes('手册.pdf'), '文件列表出现「手册.pdf」')
  assert(text().includes('子目录'), '文件列表出现文件夹「子目录」')

  // 2b) 状态圆点 + 进度列 + 进度轮询
  console.log('\n[2b] 状态圆点 / 进度 / 轮询')
  const rootHtml = dom.window.document.getElementById('root').innerHTML
  assert(text().includes('处理完成'), '已入库文件显示「处理完成」')
  assert(text().includes('处理中'), '处理中文件显示「处理中」')
  // 圆点：span[title] 的 background 就是状态色（jsdom 会把 hex 规范成 rgb，所以两种都认）
  const dots = Array.from(dom.window.document.querySelectorAll('span[title]'))
  const dotOf = (label) => dots.find((el) => el.getAttribute('title') === label)
  const bg = (el) => String((el && el.style && el.style.background) || '')
  assert(/16a34a|22,\s*163,\s*74/.test(bg(dotOf('处理完成'))), '处理完成用绿色圆点 — ' + bg(dotOf('处理完成')))
  assert(/2563eb|37,\s*99,\s*235/.test(bg(dotOf('处理中'))), '处理中用蓝色圆点 — ' + bg(dotOf('处理中')))
  assert(text().includes('进度'), '有「进度」列')
  // 轮询：mock 的 progress 把 d3 的 30% 推到 65%，tick 立即执行一次
  assert(calls.some((c) => c.url.includes('/api/ucap-kb/progress') && c.url.includes('d3')), '请求了入库进度接口（带 d3）')
  assert(text().includes('65%'), '进度从 30% 更新为 65%')
  const bars = Array.from(dom.window.document.querySelectorAll('span'))
    .filter((el) => el.style && el.style.width === '65%')
  assert(bars.length > 0, '进度条宽度跟着更新到 65%')
  assert(rootHtml.includes('处理完成'), '状态列渲染在表格里')

  // 2c) 文件大小：字节 → KB 显示
  console.log('\n[2c] 文件大小按 KB/MB 显示')
  assert(text().includes('2.0 KB'), '2048 字节显示成 2.0 KB')
  assert(text().includes('4.0 KB'), '4096 字节显示成 4.0 KB')
  assert(text().includes('大小'), '有「大小」列')
  assert(!text().includes('2048'), '不直接暴露原始字节数')

  // 2a) 文件夹面包屑：点文件夹进入，链路可点击返回
  console.log('\n[2a] 文件夹面包屑')
  const folderBtn = findByText('button', '子目录')
  assert(!!folderBtn, '文件夹名是可点击按钮')
  await act(async () => { folderBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const docsAfterFolder = calls.filter((c) => c.url.includes('/api/ucap-kb/docs'))
  assert(docsAfterFolder[docsAfterFolder.length - 1].url.includes('parentId=d2'), '进入文件夹后按 parentId=d2 拉列表')
  assert(text().includes('全部文件'), '面包屑显示「全部文件」')
  assert(text().includes('子目录'), '面包屑显示当前文件夹')
  const bcRoot = buttons().find((b) => (b.textContent || '').trim() === '全部文件')
  assert(!!bcRoot, '「全部文件」可点击')
  await act(async () => { bcRoot.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const docsBackRoot = calls.filter((c) => c.url.includes('/api/ucap-kb/docs'))
  assert(docsBackRoot[docsBackRoot.length - 1].url.includes('parentId=0'), '点「全部文件」回到根目录')

  // 2a2) 下载与预览入口
  console.log('\n[2a2] 下载与预览')
  const dlLink = Array.from(dom.window.document.querySelectorAll('a'))
    .find((a) => (a.textContent || '').trim() === '下载')
  assert(!!dlLink, '文件行有「下载」链接')
  assert(dlLink && dlLink.getAttribute('href').includes('/api/ucap-kb/file?id=d1'), '下载链接指向 file 路由')
  assert(dlLink && dlLink.getAttribute('href').includes('mode=attachment'), '下载用 attachment')
  const pvBtn = buttons().find((b) => (b.textContent || '').trim() === '预览')
  assert(!!pvBtn, '文件行有「预览」按钮')
  await act(async () => { pvBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const frame = dom.window.document.querySelector('iframe')
  assert(!!frame, '预览打开 iframe')
  assert(frame && String(frame.getAttribute('src')).includes('/api/ucap-kb/preview?id=d1'), 'iframe 指向 preview 路由')
  const backBtn = buttons().find((b) => (b.textContent || '').includes('返回列表'))
  assert(!!backBtn, '预览有「返回列表」')
  await act(async () => { backBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  assert(!dom.window.document.querySelector('iframe'), '返回后关闭预览')

  // .doc（老式 Word 二进制）也要能预览
  const docRow = Array.from(dom.window.document.querySelectorAll('tr'))
    .find((tr) => (tr.textContent || '').includes('旧版文档.doc'))
  assert(!!docRow, '文件列表出现「旧版文档.doc」')
  const docPvBtn = docRow && Array.from(docRow.querySelectorAll('button'))
    .find((b) => (b.textContent || '').trim() === '预览')
  assert(!!docPvBtn, '.doc 也有「预览」按钮')

  // 2d) 上传文件
  console.log('\n[2d] 上传文件')
  const uploadBtn = buttons().find((b) => (b.textContent || '').trim() === '上传文件')
  assert(!!uploadBtn, '文件页有「上传文件」按钮')
  const fileInput = dom.window.document.querySelector('input[type="file"]')
  assert(!!fileInput, '有隐藏的 file input')
  assert(fileInput && fileInput.multiple === true, 'file input 支持多选')

  const fakeFile = new dom.window.File([Buffer.from('hello ucap-kb')], '测试 上传.pdf', { type: 'application/pdf' })
  Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true })
  await act(async () => { Simulate.change(fileInput) })
  await flush()

  const upCall = calls.find((c) => c.url.includes('/api/ucap-kb/upload'))
  assert(!!upCall, '发出上传请求')
  assert(upCall && upCall.method === 'POST', '上传用 POST')
  assert(upCall && upCall.url.includes('kbId=kb1') && upCall.url.includes('parentId=0'), '上传带 kbId/parentId — ' + (upCall && upCall.url))
  assert(upCall && upCall.headers['x-file-name'] === encodeURIComponent('测试 上传.pdf'), '文件名编码后放在 x-file-name 头')
  assert(upCall && upCall.headers['content-type'] === 'application/pdf', 'content-type 用文件自己的类型')
  assert(upCall && upCall.body === fakeFile, 'body 是文件本体（不额外包 JSON）')
  assert(text().includes('已上传'), '上传后给出提示')
  assert(calls.filter((c) => c.url.includes('/api/ucap-kb/docs')).length >= 2, '上传后重新拉了文件列表')

  // 2d2) 上传类型/大小在浏览器侧先拦下，不发请求
  console.log('\n[2d2] 上传类型/大小校验')
  const uploadCount = () => calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).length
  const beforeBad = uploadCount()
  const zipFile = new dom.window.File([Buffer.from('zip')], '资料.zip', { type: 'application/zip' })
  Object.defineProperty(fileInput, 'files', { value: [zipFile], configurable: true })
  await act(async () => { Simulate.change(fileInput) })
  await flush()
  assert(text().includes('不支持的文件类型'), 'zip 被浏览器侧拒绝')
  assert(uploadCount() === beforeBad, 'zip 没有发出上传请求')

  const bigPdf = new dom.window.File([Buffer.from('x')], '大文件.pdf', { type: 'application/pdf' })
  Object.defineProperty(bigPdf, 'size', { value: 150 * 1024 * 1024 + 1, configurable: true })
  Object.defineProperty(fileInput, 'files', { value: [bigPdf], configurable: true })
  await act(async () => { Simulate.change(fileInput) })
  await flush()
  assert(text().includes('文件太大'), '超过 PDF 150MB 被浏览器侧拒绝')
  assert(uploadCount() === beforeBad, '超限文件没有发出上传请求')

  // .doc 属于白名单，应正常通过预检并上传
  const docUploadFile = new dom.window.File([Buffer.from('legacy word')], '说明.DOC', { type: 'application/msword' })
  Object.defineProperty(fileInput, 'files', { value: [docUploadFile], configurable: true })
  await act(async () => { Simulate.change(fileInput) })
  await flush()
  assert(uploadCount() === beforeBad + 1, '.doc 通过预检并发出上传请求')
  const docUploadCall = calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).pop()
  assert(docUploadCall && docUploadCall.headers['x-file-name'] === encodeURIComponent('说明.DOC'),
    '.doc 文件名（大写）原样编码上传')

  // 2e) 状态筛选
  console.log('\n[2e] 状态筛选')
  const statusSelect = Array.from(dom.window.document.querySelectorAll('select'))
    .find((el) => Array.from(el.options).some((o) => o.textContent === '全部状态'))
  assert(!!statusSelect, '有状态筛选下拉框')
  const optTexts = statusSelect ? Array.from(statusSelect.options).map((o) => o.textContent) : []
  assert(optTexts.includes('全部状态'), '有「全部状态」选项')
  assert(optTexts.includes('未处理') && optTexts.includes('处理中') && optTexts.includes('处理完成') && optTexts.includes('处理失败'),
    '四个状态选项齐全 — ' + optTexts.join('/'))
  const optValues = statusSelect ? Array.from(statusSelect.options).map((o) => o.value) : []
  assert(optValues.includes('0') && optValues.includes('1') && optValues.includes('2') && optValues.includes('-3'),
    '状态值与接口一致（0/1/2/-3）')

  const docsBefore = calls.filter((c) => c.url.includes('/api/ucap-kb/docs')).length
  await act(async () => { Simulate.change(statusSelect, { target: { value: '2' } }) })
  await flush()
  const docsCalls = calls.filter((c) => c.url.includes('/api/ucap-kb/docs'))
  assert(docsCalls.length > docsBefore, '切换状态会重新拉列表')
  assert(docsCalls[docsCalls.length - 1].url.includes('status=2'), '请求带上 status=2 — ' + docsCalls[docsCalls.length - 1].url)

  // 切回全部：不应再带 status 参数
  await act(async () => { Simulate.change(statusSelect, { target: { value: '' } }) })
  await flush()
  const docsCalls2 = calls.filter((c) => c.url.includes('/api/ucap-kb/docs'))
  assert(!docsCalls2[docsCalls2.length - 1].url.includes('status='), '「全部状态」不传 status')

  // 2f) 上传失败：错误必须显示出来，不能停在「上传中…」
  console.log('\n[2f] 上传失败要能看见错误')
  uploadFails = true
  Object.defineProperty(fileInput, 'files', { value: [fakeFile], configurable: true })
  await act(async () => { Simulate.change(fileInput) })
  await flush()
  assert(text().includes('上传失败测试'), '显示了真实错误信息')
  assert(!text().includes('上传中'), '失败后不再显示「上传中…」')
  uploadFails = false

  // 3) 删除 → 二次确认
  console.log('\n[3] 删除流程')
  const delBtn = buttons().find((b) => (b.textContent || '').trim() === '删除')
  assert(!!delBtn, '有「删除」按钮')
  await act(async () => { delBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  assert(text().includes('确认删除'), '点删除后出现「确认删除」')
  assert(!calls.some((c) => c.url.includes('/api/ucap-kb/delete')), '确认之前没有发出删除请求')

  const confirmBtn = buttons().find((b) => (b.textContent || '').trim() === '确认删除')
  await act(async () => { confirmBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const delCall = calls.find((c) => c.url.includes('/api/ucap-kb/delete'))
  assert(!!delCall, '确认后发出删除请求')
  assert(delCall && String(delCall.body).includes('d1'), '删除请求带的是 d1')

  // 4) 检索
  console.log('\n[4] 检索')
  const searchTab = buttons().find((b) => (b.textContent || '').trim() === '检索')
  assert(!!searchTab, '有「检索」页签')
  await act(async () => { searchTab.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()

  const searchInput = dom.window.document.querySelector('input[placeholder*="例如"]')
  assert(!!searchInput, '检索页有输入框')
  await act(async () => { setInputValue(searchInput, '隔离条件') })
  await flush()
  // 页签和提交按钮文案都是「检索」，提交按钮是后渲染的那个
  const runBtn = buttons().filter((b) => (b.textContent || '').trim() === '检索').pop()
  await act(async () => { runBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const searchCall = calls.find((c) => c.url.includes('/api/ucap-kb/search'))
  if (!searchCall) {
    console.log('    [debug] 页面文本：', text().slice(0, 400))
    console.log('    [debug] 检索按钮数：', buttons().filter((b) => (b.textContent || '').trim() === '检索').length)
    console.log('    [debug] 输入框值：', dom.window.document.querySelector('input[placeholder*="例如"]').value)
    console.log('    [debug] 已发出的请求：', calls.map((c) => c.method + ' ' + c.url).join(' | '))
  }
  assert(!!searchCall, '发出检索请求')
  assert(searchCall && String(searchCall.body).includes('kbIds'), '检索请求带 kbIds')
  assert(text().includes('至少需要一个单独、能通风的房间'), '渲染出命中片段')
  assert(text().includes('手册.pdf'), '片段标注了来源文件')

  // 4b) 清空选择 → 不选库也能检索（不传 kbIds = 当前用户全部知识库）
  console.log('\n[4b] 清空选择 → 不选库检索')
  const clearBtn = buttons().find((b) => (b.textContent || '').trim() === '清空选择')
  assert(!!clearBtn, '有「清空选择」按钮')
  await act(async () => { clearBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  assert(text().includes('全部知识库'), '范围显示「全部知识库」')

  const before = calls.filter((c) => c.url.includes('/api/ucap-kb/search')).length
  const runBtn2 = buttons().filter((b) => (b.textContent || '').trim() === '检索').pop()
  await act(async () => { runBtn2.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const searchCalls = calls.filter((c) => c.url.includes('/api/ucap-kb/search'))
  assert(searchCalls.length > before, '不选库也发出检索请求（修复前会被拦下）')
  const lastBody = JSON.parse(searchCalls[searchCalls.length - 1].body)
  assert(!('kbIds' in lastBody), '不选库时不传 kbIds，由后端查询当前用户全部知识库')

  // 4c) 换号重新绑定 → 旧账号的选中知识库不能留到新账号
  console.log('\n[4c] 重新绑定 → 清空旧账号的选中库')
  // 先重新打开一个库，让选中集里带上 kb1
  const kbRowAgain = findByText('div', '新冠知识库')
  await act(async () => { kbRowAgain.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  assert(text().includes('1 已选'), '打开知识库后选中集里有 1 个库')
  assert(text().includes('手册.pdf'), '文件列表按 kb1 加载')

  // 进设置重新绑定 token
  const settingsBtn = buttons().find((b) => (b.textContent || '').trim() === '设置')
  assert(!!settingsBtn, '有「设置」按钮')
  await act(async () => { settingsBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const rebindInput = dom.window.document.querySelector('input[placeholder*="X-API-Key"]')
  assert(!!rebindInput, '设置页有 token 输入框')
  await act(async () => { setInputValue(rebindInput, 'eyJhbGciOiJSUzI1NiJ9.other.user.token') })
  await flush()
  const rebindForm = dom.window.document.querySelector('form')
  await act(async () => { rebindForm.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })) })
  await flush()

  assert(!text().includes('1 已选'), '重绑后旧账号的选中库被清空')
  assert(!text().includes('手册.pdf'), '重绑后不再保留上一个账号打开的文件列表')
  assert(text().includes('还没有知识库'), '重绑后回到未打开知识库的空状态')

  // 再做一次检索：不应带上旧账号的 kbId
  const searchTab2 = buttons().find((b) => (b.textContent || '').trim() === '检索')
  await act(async () => { searchTab2.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const searchInput2 = dom.window.document.querySelector('input[placeholder*="例如"]')
  await act(async () => { setInputValue(searchInput2, '隔离条件') })
  await flush()
  const runBtn3 = buttons().filter((b) => (b.textContent || '').trim() === '检索').pop()
  await act(async () => { runBtn3.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const searchCalls2 = calls.filter((c) => c.url.includes('/api/ucap-kb/search'))
  const rebindBody = JSON.parse(searchCalls2[searchCalls2.length - 1].body)
  assert(!('kbIds' in rebindBody), '重绑后的检索不传旧 kbIds')
  assert(text().includes('检索范围：全部知识库'), '重绑后检索范围为全部知识库')

  await act(async () => { root.unmount() })

  // 5) 未配置：接入表单
  console.log('\n[5] 未配置 → 接入表单')
  configured = false
  root = await mount()
  assert(text().includes('先接入开普云'), '显示接入引导')
  assert(!!dom.window.document.querySelector('input[placeholder*="X-API-Key"]'), '有 token 输入框')
  const connectBtn = buttons().find((b) => (b.textContent || '').includes('连接并保存'))
  assert(!!connectBtn, '有「连接并保存」按钮')

  // 填 token 并提交（jsdom 里点 submit 按钮不一定触发 submit，直接派发 submit 更稳）
  const tokenInput = dom.window.document.querySelector('input[placeholder*="X-API-Key"]')
  await act(async () => { setInputValue(tokenInput, 'eyJhbGciOiJSUzI1NiJ9.fake.token') })
  await flush()
  const form = dom.window.document.querySelector('form')
  assert(!!form, '有接入表单')
  await act(async () => { form.dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true })) })
  await flush()
  // 取最后一次 auth：4c 的重新绑定也会走这个接口
  const authCall = calls.filter((c) => c.url.includes('/api/ucap-kb/auth')).pop()
  assert(!!authCall, '提交后发出 auth 请求')
  assert(authCall && String(authCall.body).includes('fake.token'), 'auth 请求带上了 token')

  await act(async () => { root.unmount() })

  // 6) token 过期 → 横幅提示重新绑定
  console.log('\n[6] token 过期 → 提示重新绑定开普云账号')
  configured = true
  tokenExpired = true
  root = await mount()
  assert(text().includes('已过期'), '显示「X-API-Key 已过期」横幅')
  assert(text().includes('需重新绑定'), '头部状态徽标变成「需重新绑定」')
  const rebindBtn = buttons().find((b) => (b.textContent || '').trim() === '重新绑定')
  assert(!!rebindBtn, '横幅上有「重新绑定」按钮')
  if (rebindBtn) {
    await act(async () => { rebindBtn.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
    await flush()
    assert(text().includes('Token 已失效'), '跳转到绑定表单并给出说明')
    assert(!!dom.window.document.querySelector('input[placeholder*="X-API-Key"]'), '表单里有 token 输入框')
  }

  await act(async () => { root.unmount() })
  tokenExpired = false

  // 7) 打开面板时 token 已失效 → 直接进绑定页（不进主界面）
  console.log('\n[7] 打开面板时 token 已失效 → 直接进绑定页')
  configured = true
  statusTokenValid = false
  root = await mount()
  assert(text().includes('重新绑定开普云账号'), '直接显示「重新绑定开普云账号」绑定页')
  assert(!text().includes('新冠知识库'), '没有渲染主界面（知识库列表）')
  assert(!buttons().some((b) => (b.textContent || '').includes('返回知识库列表')), '没有「返回知识库列表」按钮')
  assert(!!dom.window.document.querySelector('input[placeholder*="X-API-Key"]'), '绑定页有 token 输入框')
  assert(!dom.window.document.querySelector('input[placeholder*="http"]'), '绑定页没有服务地址输入框')
  assert(text().includes('Token 已失效'), '绑定页说明 token 已失效')

  await act(async () => { root.unmount() })
  statusTokenValid = null

  // 8) 旧宿主没下发 upload 配置时，不能把白名单当空数组误拦
  console.log('\n[8] 旧宿主未下发 upload 配置')
  includeUploadConfig = false
  configured = true
  root = await mountFresh()
  const kbRow2 = findByText('div', '新冠知识库')
  await act(async () => { kbRow2.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const fileInput2 = dom.window.document.querySelector('input[type="file"]')
  const txtFile = new dom.window.File([Buffer.from('txt content')], '说明.TXT', { type: 'text/plain' })
  Object.defineProperty(fileInput2, 'files', { value: [txtFile], configurable: true })
  const uploadsBefore = calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).length
  await act(async () => { Simulate.change(fileInput2) })
  await flush()
  const uploadsAfter = calls.filter((c) => c.url.includes('/api/ucap-kb/upload'))
  assert(uploadsAfter.length > uploadsBefore, '没有 upload 配置时 txt 仍然发出上传请求')
  assert(uploadsAfter.length > uploadsBefore
    && uploadsAfter[uploadsAfter.length - 1].headers['x-file-name'] === encodeURIComponent('说明.TXT'),
  '大写 .TXT 文件名原样编码上传')
  await act(async () => { root.unmount() })
  includeUploadConfig = true

  // 9) 配置里扩展名/限额键写成大写时也要兼容
  console.log('\n[9] 配置键大写兼容')
  uppercaseUploadConfig = true
  root = await mountFresh()
  const kbRow3 = findByText('div', '新冠知识库')
  await act(async () => { kbRow3.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
  const fileInput3 = dom.window.document.querySelector('input[type="file"]')
  Object.defineProperty(fileInput3, 'files', { value: [txtFile], configurable: true })
  const upBefore3 = calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).length
  await act(async () => { Simulate.change(fileInput3) })
  await flush()
  assert(calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).length > upBefore3, '大写 TXT 配置下 txt 仍可上传')

  const bigPdf2 = new dom.window.File([Buffer.from('x')], 'big.PDF', { type: 'application/pdf' })
  Object.defineProperty(bigPdf2, 'size', { value: 150 * 1024 * 1024 + 1, configurable: true })
  Object.defineProperty(fileInput3, 'files', { value: [bigPdf2], configurable: true })
  const upBefore4 = calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).length
  await act(async () => { Simulate.change(fileInput3) })
  await flush()
  assert(text().includes('文件太大'), '大写 PDF 限额键仍然生效')
  assert(calls.filter((c) => c.url.includes('/api/ucap-kb/upload')).length === upBefore4, '超限文件没有发出请求')
  await act(async () => { root.unmount() })
  uppercaseUploadConfig = false

  console.log(failures === 0 ? '\n全部通过' : '\n失败 ' + failures + ' 项')
  if (failures) process.exitCode = 1
}

main().catch((e) => { console.error('FAILED:', e && e.stack || e); process.exitCode = 1 })