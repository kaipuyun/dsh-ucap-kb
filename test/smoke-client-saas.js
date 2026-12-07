/**
 * SaaS 版面板的交互冒烟测试：jsdom + 真 React，把四屏状态机和两个 tab 走一遍。
 *
 *   A. 未绑定：只有授权流程，不出现 tab
 *   B. 获取授权 → 粘贴页：跳转卡片 / 输入框 / 取消
 *   C. 空 key 不发请求；填 key → 授权完成页（脱敏 key）
 *   D. 完成 → 主界面：两个 tab + 知识库列表
 *   E. 知识库 tab：点库 → 文件列表
 *   F. 语义搜索测试：默认全部 → 结果无库名
 *   G. 选库弹窗：多选 → 确定 → 范围变化 → 结果带库名
 *   H. 范围持久化到 localStorage
 *   I. 解除绑定：二次确认 → 回到未绑定
 *   J. key 失效：直接进粘贴页 + 顶部横幅
 *   K. 重新打开面板：已绑定直接进主界面，不再重复展示授权完成
 *
 * 宿主接口全部在本地假 fetch 里，不碰真实环境、不需要 API Key。
 *
 * 用法：node test/smoke-client-saas.js
 * React / jsdom 不随插件发布，按下面的候选路径找（可用 DSH_DEPS_DIR 指定）。
 */
const path = require('path')
const fs = require('fs')

function resolveDep(name) {
  const candidates = [
    process.env.DSH_DEPS_DIR,
    path.join(__dirname, '..', 'node_modules'),
  ].filter(Boolean)
  for (const dir of candidates) {
    try { return require.resolve(name, { paths: [dir] }) } catch { /* 换下一个目录 */ }
  }
  throw new Error('找不到依赖 ' + name + '，可用 DSH_DEPS_DIR 指向一个装了它的 node_modules')
}

const { JSDOM } = require(resolveDep('jsdom'))

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1:3080/',
  pretendToBeVisual: true,
})
global.window = dom.window
global.document = dom.window.document
global.navigator = dom.window.navigator
global.HTMLElement = dom.window.HTMLElement
global.Event = dom.window.Event
global.localStorage = dom.window.localStorage
global.IS_REACT_ACT_ENVIRONMENT = true

// React 必须在 jsdom 全局就位之后加载：否则 canUseDOM / input 事件探测按「无 DOM」
// 缓存，React 19 会误走 IE 的 input 事件 polyfill，导致 onChange 不触发。
const React = require(resolveDep('react'))
const ReactDOMClient = require(resolveDep('react-dom/client'))
const { act } = React

let failures = 0
function assert(cond, label, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

// ── 假宿主（fetch 拦截） ────────────────────────────────────
const calls = []
const opened = []
let configured = false
let tokenValid = null
// 旧宿主（插件更新过但 DSH 没重启）的 /config 还没有 upload / preview 两段
let oldHostConfig = false
// 模拟配置里没写 auth.authorizeUrl（比如 /config 拉失败或漏配）
let missingAuthorizeUrl = false
// 让 /search 回上游那种 500「未找到对应智能体」
let testFails = false

const KB_LIST = {
  ok: true, total: 3,
  knowledgeBases: [
    { id: 'kb1', name: '产品文档库', createTime: '2026-11-18 10:20:00' },
    { id: 'kb2', name: '售后工单库', createTime: '2026-11-19 15:02:00' },
    { id: 'kb3', name: '制度规范库', createTime: '2026-11-20 09:41:00' },
    // 别人共享给我的库：只读，不能编辑/删除
    { id: 'kb4', name: '共享库', createTime: '2026-11-21 10:00:00', isOwner: false, editable: false },
    // 接入实时语料的库：能看见但打不开
    { id: 'kb5', name: '实时语料库', createTime: '2026-11-22 10:00:00', accessCorpusType: 2 },
  ],
}
const DOC_LIST = {
  ok: true, total: 2,
  items: [
    { id: 'd1', name: '2026 版', isFolder: true, status: null, progress: null, size: null, createTime: '2026-11-18 10:21:00' },
    {
      id: 'd2', name: '产品白皮书.pdf', isFolder: false, status: 2, statusLabel: '处理完成',
      size: 1894400, sizeText: '1.8 MB', progress: 100, createTime: '2026-11-18 10:22:00',
    },
  ],
}
const CHUNK_ALL = [{ index: 1, fileName: '产品白皮书.pdf', snippet: '产品定位：面向政企客户的知识库与智能问答平台。' }]
const CHUNK_PICKED = [
  { index: 1, fileName: '产品白皮书.pdf', kbId: 'kb1', kbName: '产品文档库', snippet: '产品定位：面向政企客户的知识库与智能问答平台。' },
  { index: 2, fileName: '差旅报销标准.pdf', kbId: 'kb3', kbName: '制度规范库', snippet: '差旅报销标准：一线城市住宿每晚不超过 600 元。' },
]

global.fetch = async (url, init) => {
  const u = String(url)
  const body = init && init.body
  calls.push({ url: u, method: (init && init.method) || 'GET', body })
  const json = (payload) => ({ ok: true, status: 200, json: async () => payload })

  if (u.startsWith('/api/ucap-kb/config')) {
    return json({
      ok: true,
      client: {
        routes: {
          status: '/api/ucap-kb/status',
          auth: '/api/ucap-kb/auth',
          logout: '/api/ucap-kb/logout',
          kbs: '/api/ucap-kb/kbs',
          docs: '/api/ucap-kb/docs',
          progress: '/api/ucap-kb/progress',
          file: '/api/ucap-kb/file',
          preview: '/api/ucap-kb/preview',
          viewer: '/api/ucap-kb/viewer.js',
          delete: '/api/ucap-kb/delete',
          kbAdd: '/api/ucap-kb/kb-add',
          kbDelete: '/api/ucap-kb/kb-delete',
          folderAdd: '/api/ucap-kb/folder-add',
          upload: '/api/ucap-kb/upload',
          search: '/api/ucap-kb/search',
          test: '/api/ucap-kb/test',
        },
        auth: missingAuthorizeUrl
          ? {}
          : { authorizeUrl: 'http://192.168.1.95/ai-kaiwu-assistant-dev/#/secretkey?source=dsh' },
        poll: { docProgressMs: 4000 },
        paging: { docPageSize: 100, kbPageSize: 200 },
        docStatusMeta: {
          0: { color: '#9ca3af', key: 'statusPending' },
          1: { color: '#2563eb', key: 'statusProcessing' },
          2: { color: '#16a34a', key: 'statusDone' },
          '-3': { color: '#dc2626', key: 'statusFailed' },
        },
        ...(oldHostConfig ? {} : {
          upload: { allowedExtensions: ['pdf', 'doc', 'docx', 'md', 'txt'], sizeLimits: { pdf: 157286400 } },
          preview: { enabled: true, viewerVersion: '1.0.0', extensions: ['pdf', 'md'] },
        }),
      },
    })
  }
  if (u.startsWith('/api/ucap-kb/status')) {
    return json({
      ok: true,
      configured,
      tokenHint: configured ? 'abcdef****wxyz' : '',
      tokenValid: configured ? tokenValid : undefined,
      needBind: tokenValid === false,
    })
  }
  if (u.startsWith('/api/ucap-kb/auth')) {
    const token = JSON.parse(body || '{}').token || ''
    if (!token) return json({ ok: false, error: 'invalid', message: 'API Key 不能为空' })
    configured = true
    tokenValid = true
    return json({ ok: true, configured: true, tokenHint: 'abcdef****wxyz', knowledgeBaseTotal: 3 })
  }
  if (u.startsWith('/api/ucap-kb/logout')) {
    configured = false
    tokenValid = null
    return json({ ok: true, removed: true, configured: false })
  }
  if (u.startsWith('/api/ucap-kb/kbs')) return json(KB_LIST)
  if (u.startsWith('/api/ucap-kb/kb-add')) {
    const parsed = JSON.parse(body || '{}')
    return json({ ok: true, knowledgeBase: { id: 'kb-new', name: parsed.name, description: parsed.description || '' } })
  }
  if (u.startsWith('/api/ucap-kb/kb-delete')) return json({ ok: true, deletedId: JSON.parse(body || '{}').id })
  if (u.startsWith('/api/ucap-kb/docs')) return json(DOC_LIST)
  if (u.startsWith('/api/ucap-kb/progress')) return json({ ok: true, items: [] })
  if (u.startsWith('/api/ucap-kb/search')) {
    const parsed = JSON.parse(body || '{}')
    if (testFails) return json({ ok: false, error: 'api', message: '未找到对应智能体', failedKnowledgeBases: [{ id: 'kb1', name: '产品文档库', message: '未找到对应智能体' }] })
    const kbIds = parsed.kbIds || []
    const chunks = kbIds.length ? CHUNK_PICKED : CHUNK_ALL
    return json({
      ok: true,
      query: parsed.query,
      scope: kbIds.length ? 'selected' : 'all',
      matched: chunks.length,
      returned: chunks.length,
      chunks,
    })
  }
  return json({ ok: false, error: 'unknown_action', message: 'no route ' + u })
}

// ── 加载插件（浏览器半） ────────────────────────────────────
let captured = null
dom.window.__ModuleLoader__ = { load: (mod) => { captured = mod } }
const source = fs.readFileSync(path.join(__dirname, '..', 'lib', 'client.js'), 'utf8')
// eslint-disable-next-line no-new-func
new Function('window', 'document', 'localStorage', 'fetch', 'console', source)(
  dom.window, dom.window.document, global.localStorage, global.fetch, console,
)

function mount() {
  const reg = []
  const mod = captured.factory((id) => {
    if (id === 'react') return React
    throw new Error('未预期的 require：' + id)
  })
  mod.apply({
    get: () => undefined,
    effect: (fn) => { fn(); return () => {} },
    // 可选依赖注入：client.js 会 ctx.inject(['pluginNavigation'], cb)
    inject: (names, cb) => cb({ pluginNavigation: undefined, effect: (fn) => { fn(); return () => {} } }),
    slots: {
      inject: (key, cb) => { cb(); return () => {} },
      register: (opts, comp) => { reg.push({ opts, comp }); return () => {} },
    },
  })
  const Comp = reg.find((r) => r.opts.name === 'main').comp
  return { Comp, reg }
}

const rootEl = () => dom.window.document.getElementById('root')
const text = () => rootEl().textContent || ''
const buttons = () => Array.from(rootEl().querySelectorAll('button'))
const btn = (label) => buttons().find((b) => (b.textContent || '').trim() === label)
// 按钮文案带图标/箭头时，按包含匹配
const btnContains = (label) => buttons().find((b) => (b.textContent || '').includes(label))
const byTitle = (title) => Array.from(rootEl().querySelectorAll('button')).find((b) => b.getAttribute('title') === title)
async function flush() { await act(async () => { await new Promise((r) => setTimeout(r, 0)) }) }
async function click(el) {
  assert(!!el, '可点击元素存在')
  if (!el) return
  await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
}
function setInput(el, value) {
  // React 19 已移除 react-dom/test-utils 的 Simulate。这里用原生 setter 写值再派发事件，
  // 绕过 React 的 valueTracker，确保 onChange 被触发（jsdom 下直接赋 value 不会触发）。
  const proto = el.tagName === 'TEXTAREA'
    ? dom.window.HTMLTextAreaElement.prototype
    : el.tagName === 'SELECT'
      ? dom.window.HTMLSelectElement.prototype
      : dom.window.HTMLInputElement.prototype
  const setter = Object.getOwnPropertyDescriptor(proto, 'value').set
  setter.call(el, value)
  el.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  el.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
}
function inputByPlaceholder(p) { return rootEl().querySelector('input[placeholder="' + p + '"]') }

let root = null
async function mountFresh() {
  if (root) await act(async () => { root.unmount() })
  rootEl().innerHTML = ''
  const { Comp } = mount()
  root = ReactDOMClient.createRoot(rootEl())
  await act(async () => { root.render(React.createElement(Comp)) })
  await flush()
}

async function main() {
  // 每次测试都从干净状态开始
  dom.window.localStorage.clear()
  dom.window.open = (url) => { opened.push(String(url)); return null }

  console.log('\n=== A. 未绑定')
  configured = false
  tokenValid = null
  await mountFresh()
  assert(text().includes('尚未绑定开悟知识库'), '出现「尚未绑定开悟知识库」')
  assert(text().includes('未绑定'), '头部徽标是「未绑定」')
  assert(!!btn('获取授权'), '出现「获取授权」按钮')
  assert(!text().includes('语义搜索测试'), '未绑定时不渲染 tab')
  assert(text().includes('授权流程说明'), '未绑定页有「授权流程说明」')
  assert(text().includes('7.') && text().includes('返回 DeepSeek Harness'), '流程说明有 9 步（抽查第 7 步）')
  assert(!text().includes('解除绑定'), '未绑定时没有「解除绑定」')

  console.log('\n=== B. 获取授权 → 直接开申请页 + 进粘贴页')
  opened.length = 0
  await click(btn('获取授权'))
  assert(opened.some((u) => u.includes('/#/secretkey?source=dsh')), '点「获取授权」就把 /secretkey 开出来了')
  assert(text().includes('粘贴 API Key'), '出现「粘贴 API Key」')
  assert(text().includes('点击跳转开悟 AI 助手'), '出现跳转卡片')
  assert(!!btn('验证并完成绑定'), '出现「验证并完成绑定」')
  assert(!!btn('取消'), '出现「取消」')
  assert(text().includes('授权流程说明'), '粘贴页也有「授权流程说明」')
  const jumpCard = rootEl().querySelector('[role=button]')
  assert(!!jumpCard, '跳转卡片可点击（role=button）')
  await click(jumpCard)
  assert(opened.some((u) => u.includes('/#/secretkey?source=dsh')), '点了跳转到 /secretkey')
  // 点卡片文字区域以外也要能开：这里点的是按钮本体，已覆盖

  console.log('\n=== C. 校验与授权完成页')
  const input = inputByPlaceholder('粘贴开悟创建的 API Key')
  assert(!!input, '有 API Key 输入框')
  await act(async () => { setInput(input, '   ') })
  await click(btn('验证并完成绑定'))
  assert(!calls.some((c) => c.url.startsWith('/api/ucap-kb/auth')), '空 key 不发绑定请求')
  assert(text().includes('API Key 不能为空'), '空 key 有报错')

  await act(async () => { setInput(inputByPlaceholder('粘贴开悟创建的 API Key'), 'abcdef1234567890wxyz') })
  await click(btn('验证并完成绑定'))
  assert(calls.some((c) => c.url.startsWith('/api/ucap-kb/auth')), '发出绑定请求')
  assert(text().includes('授权完成'), '出现「授权完成」')
  assert(text().includes('开悟知识库已成功接入 DeepSeek Harness。'), '出现接入说明')
  assert(text().includes('已授权'), '展示「已授权」')
  assert(text().includes('abcdef****wxyz'), '展示脱敏后的 API Key')
  assert(!!btn('完成'), '出现「完成」按钮')
  assert(text().includes('已绑定'), '头部徽标变成「已绑定」')
  assert(text().includes('解除绑定'), '已绑定后出现「解除绑定」')

  console.log('\n=== D. 完成 → 主界面')
  await click(btn('完成'))
  assert(text().includes('语义搜索测试'), '出现「语义搜索测试」tab')
  assert(text().includes('产品文档库'), '知识库卡片渲染')
  assert(calls.some((c) => c.url.startsWith('/api/ucap-kb/kbs')), '拉了知识库列表')
  assert(text().includes('暂无描述信息'), '没有简介的卡片显示占位文案')
  assert(text().includes('新建知识库'), '卡片网格里有「新建知识库」卡片')

  console.log('\n=== E. 知识库 tab：文件列表')
  const kbRow = Array.from(rootEl().querySelectorAll('div'))
    .filter((el) => (el.textContent || '').trim() === '产品文档库')
    .sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0]
  await click(kbRow)
  assert(calls.some((c) => c.url.includes('/api/ucap-kb/docs?') && c.url.includes('kbId=kb1')), '请求了文件列表')
  assert(text().includes('产品白皮书.pdf'), '文件列表出现「产品白皮书.pdf」')
  assert(text().includes('处理完成'), '状态列渲染')
  assert(text().includes('docx') || text().includes('pdf'), '类型列渲染')
  assert(text().includes('创建时间'), '有创建时间列')
  assert(!!byTitle('返回知识库'), '详情页有返回按钮')
  assert(!!btnContains('添加文件'), '详情页有「添加文件」按钮')
  assert(text().includes('创建于'), '详情页显示创建时间')

  console.log('\n=== E2. 文件行：预览 / 下载 / 状态筛选 / 删除')
  const rowOf = (name) => Array.from(rootEl().querySelectorAll('tr'))
    .find((tr) => (tr.textContent || '').includes(name))
  const cellBtn = (name, label) => {
    const tr = rowOf(name)
    return tr ? Array.from(tr.querySelectorAll('button')).find((b) => (b.textContent || '').trim() === label) : null
  }

  const dl = rowOf('产品白皮书.pdf').querySelector('a[download]')
  assert(!!dl, '文件行有下载链接')
  assert(dl && dl.getAttribute('href').includes('/api/ucap-kb/file?'), '下载走宿主代理路由')
  assert(dl && dl.getAttribute('href').includes('mode=attachment'), '下载标记为附件')

  const rowBtnByTitle = (name, title) => {
    const tr = rowOf(name)
    return tr ? Array.from(tr.querySelectorAll('button,a')).find((b) => b.getAttribute('title') === title) : null
  }
  await click(rowBtnByTitle('产品白皮书.pdf', '预览'))
  const iframe = rootEl().querySelector('iframe')
  assert(!!iframe, '点预览出现 iframe')
  assert(iframe && iframe.getAttribute('src').includes('/api/ucap-kb/preview?'), '预览走宿主预览页')
  await click(btn('← 返回文件列表'))
  assert(!rootEl().querySelector('iframe'), '返回后回到列表')

  const statusSelect = rootEl().querySelector('select')
  assert(!!statusSelect, '有状态筛选下拉')
  await act(async () => { setInput(statusSelect, '1') })
  await flush()
  assert(calls.some((c) => c.url.includes('/api/ucap-kb/docs?') && c.url.includes('status=1')),
    '选了状态就带上 status=1')

  await click(rowBtnByTitle('产品白皮书.pdf', '删除'))
  assert(text().includes('无法恢复'), '删除前出现确认文案')
  assert(!calls.some((c) => c.url.startsWith('/api/ucap-kb/delete')), '确认前不发删除请求')
  await click(btn('删除'))
  const delCall = calls.filter((c) => c.url.startsWith('/api/ucap-kb/delete')).pop()
  assert(!!delCall && JSON.parse(delCall.body).id === 'd2', '确认后删除对应文件')

  console.log('\n=== E1b. 共享库 / 实时语料库的权限')
  // 回到卡片网格
  await click(byTitle('返回知识库'))
  // 卡片 div 上带了 title=库名（只读卡片里可能一个 button 都没有，不能再按 button 找）
  const cardOf = (name) => rootEl().querySelector('[title="' + name + '"]')
  const iconsIn = (name) => {
    const card = cardOf(name)
    return card ? Array.from(card.querySelectorAll('button')).filter((b) => ['编辑知识库', '删除知识库'].includes(b.getAttribute('title'))) : []
  }
  assert(iconsIn('产品文档库').length === 2, '自己的库有编辑 + 删除')
  assert(iconsIn('共享库').length === 0, '共享库没有编辑/删除')

  calls.length = 0
  await click(cardOf('共享库'))
  assert(text().includes('该知识库暂无权限查看详情'), '点共享库提示没有权限')
  assert(!calls.some((c) => c.url.includes('/api/ucap-kb/docs?')), '共享库不会去拉文件列表')
  assert(!text().includes('‹ 返回知识库'), '共享库没有进详情页')

  calls.length = 0
  await click(cardOf('实时语料库'))
  assert(text().includes('该知识库接入实时语料，无法查看'), '实时语料库提示无法查看')
  assert(!calls.some((c) => c.url.includes('/api/ucap-kb/docs?')), '实时语料库不会去拉文件列表')

  console.log('\n=== E3. 新建知识库弹窗')
  // E1b 结束时已经在卡片网格；如果在详情页就先返回
  if (byTitle('返回知识库')) await click(byTitle('返回知识库'))
  assert(text().includes('新建知识库'), '在卡片网格')
  const newTile = Array.from(rootEl().querySelectorAll('button'))
    .find((b) => (b.textContent || '').replace(/\s/g, '').includes('新建知识库'))
  await click(newTile)
  assert(!!inputByPlaceholder('知识库名称'), '弹窗里有名称输入框')
  await act(async () => { setInput(inputByPlaceholder('知识库名称'), '面板新建库') })
  await click(btn('创建'))
  const addCall = calls.filter((c) => c.url.startsWith('/api/ucap-kb/kb-add')).pop()
  assert(!!addCall && JSON.parse(addCall.body).name === '面板新建库', '发出新增知识库请求')
  assert(!inputByPlaceholder('知识库名称'), '创建后弹窗关闭')
  // 回到某个库，后面的用例还要用文件列表
  const kbRowBack = Array.from(rootEl().querySelectorAll('div'))
    .filter((el) => (el.textContent || '').trim() === '产品文档库')
    .sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0]
  await click(kbRowBack)

  console.log('\n=== F. 语义搜索测试：默认全部')
  await click(btn('语义搜索测试'))
  assert(text().includes('全部知识库'), '默认范围是「全部知识库」')
  const q1 = rootEl().querySelector('input[placeholder^="输入要测试的问题"]')
  assert(!!q1, '有测试输入框')
  await act(async () => { setInput(q1, '补贴标准是怎么规定的？') })
  await click(btn('测试'))
  const call1 = calls.filter((c) => c.url.startsWith('/api/ucap-kb/search')).pop()
  assert(!!call1 && !('kbIds' in JSON.parse(call1.body)), '不选库时不传 kbIds（由后端按全部知识库测试）')
  assert(text().includes('命中 1 条片段'), '展示命中条数')
  assert(text().includes('产品定位：面向政企客户的知识库与智能问答平台。'), '展示片段正文')
  assert(!rootEl().querySelector('[title^="来源知识库"]'), '全部模式没有来源库名')

  console.log('\n=== G. 选库弹窗：多选')
  await click(byTitle('选择知识库'))
  assert(text().includes('选择知识库'), '弹窗打开')
  assert(text().includes('全选'), '弹窗有全选')
  const checks = Array.from(rootEl().querySelectorAll('input[type=checkbox]'))
  assert(checks.length >= 4, '弹窗里有 全选 + 每个库一个勾选框', 'n=' + checks.length)
  await click(checks[1])   // 产品文档库
  await click(checks[3])   // 制度规范库
  assert(text().includes('已选 2 个'), '底栏显示已选 2 个')
  await click(btn('确定'))
  assert(!text().includes('搜索知识库'), '弹窗关闭')
  assert(text().includes('已选 2 个知识库'), '范围变成「已选 2 个知识库」')

  await act(async () => { setInput(rootEl().querySelector('input[placeholder^="输入要测试的问题"]'), '差旅报销标准') })
  await click(btn('测试'))
  const call2 = calls.filter((c) => c.url.startsWith('/api/ucap-kb/search')).pop()
  const sentIds = JSON.parse(call2.body).kbIds
  assert(sentIds.length === 2 && sentIds.includes('kb1') && sentIds.includes('kb3'), '选库后带上两个 kbId — ' + JSON.stringify(sentIds))
  // 来源做成两个标签：「来源知识库：x」+「来源文件：y」，都挂在 title 上
  const kbTags = Array.from(rootEl().querySelectorAll('[title^="来源知识库"]'))
    .map((el) => el.getAttribute('title'))
  const fileTags = Array.from(rootEl().querySelectorAll('[title^="来源文件"]'))
    .map((el) => el.getAttribute('title'))
  assert(kbTags.includes('来源知识库：产品文档库') && kbTags.includes('来源知识库：制度规范库'),
    '结果里带来源库名 — ' + kbTags.join(' , '))
  assert(fileTags.includes('来源文件：产品白皮书.pdf') && fileTags.includes('来源文件：差旅报销标准.pdf'),
    '结果里同时带文件名 — ' + fileTags.join(' , '))

  console.log('\n=== H. 范围持久化')
  const stored = JSON.parse(dom.window.localStorage.getItem('dsh-ucap-kb/test-scope') || '[]')
  assert(JSON.stringify(stored) === JSON.stringify(['kb1', 'kb3']), '写入 localStorage', JSON.stringify(stored))
  await mountFresh()
  await click(btn('语义搜索测试'))
  assert(text().includes('已选 2 个知识库'), '重新挂载后范围还在')

  console.log('\n=== G2. 重新绑定（401 后换号）要清掉旧账号的选库范围')
  configured = true
  tokenValid = false
  await mountFresh()
  assert(text().includes('粘贴 API Key'), '失效后进粘贴页')
  const rebindInput = inputByPlaceholder('粘贴开悟创建的 API Key')
  await act(async () => { setInput(rebindInput, 'newaccount1234567890abcd') })
  await click(btn('验证并完成绑定'))
  assert(text().includes('授权完成'), '重绑成功进授权完成页')
  await click(btn('完成'))
  assert(text().includes('产品文档库'), '重绑后重新拉知识库列表')
  await click(btn('语义搜索测试'))
  assert(text().includes('全部知识库'), '重绑后测试范围回到「全部知识库」')
  assert(!text().includes('已选 2 个知识库'), '旧账号的 2 个选库没有留到新账号')
  const storedAfterRebind = JSON.parse(dom.window.localStorage.getItem('dsh-ucap-kb/test-scope') || '[]')
  assert(storedAfterRebind.length === 0, '本地存的选库范围也清了', JSON.stringify(storedAfterRebind))
  await act(async () => { setInput(rootEl().querySelector('input[placeholder^="输入要测试的问题"]'), '补贴标准') })
  await click(btn('测试'))
  const rebindCall = calls.filter((c) => c.url.startsWith('/api/ucap-kb/search')).pop()
  assert(!('kbIds' in JSON.parse(rebindCall.body)), '重绑后的测试不带旧 kbIds')

  console.log('\n=== G3. 服务端已没有的库，从选库范围里剔除')
  dom.window.localStorage.setItem('dsh-ucap-kb/test-scope', JSON.stringify(['kb1', 'ghost-kb']))
  configured = true
  tokenValid = true
  await mountFresh()
  await click(btn('语义搜索测试'))
  assert(text().includes('已选 1 个知识库'), '只保留仍然存在的 kb1')
  const pruned = JSON.parse(dom.window.localStorage.getItem('dsh-ucap-kb/test-scope') || '[]')
  assert(JSON.stringify(pruned) === '["kb1"]', '不存在的库 ID 被剔除并写回', JSON.stringify(pruned))

  console.log('\n=== I. 解除绑定')
  await click(btn('解除绑定'))
  assert(text().includes('需重新绑定方可继续使用'), '出现二次确认说明')
  assert(!calls.some((c) => c.url.startsWith('/api/ucap-kb/logout')), '确认前不发 logout')
  await click(btn('确认解除'))
  assert(calls.some((c) => c.url.startsWith('/api/ucap-kb/logout')), '确认后发出 logout')
  assert(text().includes('尚未绑定开悟知识库'), '回到未绑定页')
  assert(!text().includes('语义搜索测试'), 'tab 消失')

  console.log('\n=== J. key 失效：直接进粘贴页')
  configured = true
  tokenValid = false
  await mountFresh()
  assert(text().includes('粘贴 API Key'), '失效时直接进粘贴页')
  assert(text().includes('API Key 已失效'), '顶部有失效横幅')
  assert(text().includes('需重新绑定'), '头部徽标是「需重新绑定」')

  console.log('\n=== K. 重新打开面板：已绑定直接进主界面')
  configured = true
  tokenValid = true
  await mountFresh()
  assert(text().includes('产品文档库'), '已绑定直接进主界面')
  assert(!text().includes('授权完成'), '不再重复展示「授权完成」页')

  console.log('\n=== L. 旧宿主（/config 缺 upload/preview）也能用')
  oldHostConfig = true
  configured = true
  tokenValid = true
  await mountFresh()
  assert(text().includes('产品文档库'), '知识库列表照常渲染')
  const kbRowOld = Array.from(rootEl().querySelectorAll('div'))
    .filter((el) => (el.textContent || '').trim() === '产品文档库')
    .sort((a, b) => a.querySelectorAll('*').length - b.querySelectorAll('*').length)[0]
  await click(kbRowOld)
  assert(text().includes('产品白皮书.pdf'), '文件列表照常渲染')
  const rowOld = Array.from(rootEl().querySelectorAll('tr'))
    .find((tr) => (tr.textContent || '').includes('产品白皮书.pdf'))
  assert(rowOld && !Array.from(rowOld.querySelectorAll('button')).some((b) => (b.textContent || '').trim() === '预览'),
    '没有预览配置时不显示「预览」（避免点开空 iframe）')
  oldHostConfig = false

  console.log('\n=== I2. 检索接口报错：透出原文 + 已知状态翻译')
  testFails = true
  configured = true
  tokenValid = true
  await mountFresh()
  await click(btn('语义搜索测试'))
  await act(async () => { setInput(rootEl().querySelector('input[placeholder^="输入要测试的问题"]'), '补贴标准') })
  await click(btn('测试'))
  assert(text().includes('未找到对应智能体'), '错误原文透出来')
  assert(text().includes('还没给 API Key 打通'), '已知状态翻译成可读提示')
  assert(!text().includes('没有命中片段'), '不再伪装成「没有命中片段」')
  testFails = false

  console.log('\n=== H2. 没配授权地址：卡片置灰并说明')
  missingAuthorizeUrl = true
  configured = false
  tokenValid = null
  opened.length = 0
  await mountFresh()
  await click(btn('获取授权'))
  assert(text().includes('粘贴 API Key'), '仍然进粘贴页（不会卡在未绑定页）')
  assert(text().includes('未配置授权地址，请联系管理员'), '卡片上有缺失说明')
  assert(!opened.length, '没有地址时不打开任何链接')
  assert(!rootEl().querySelector('[role=button]'), '卡片不再伪装成可点')
  missingAuthorizeUrl = false

  console.log('\n结果：' + (failures ? failures + ' 项 FAIL' : '全部 PASS'))
  // 面板里有定时器（配额刷新），置 exitCode 不足以让进程退出，这里显式结束
  process.exit(failures ? 1 : 0)
}

main().catch((e) => { console.error(e); process.exit(1) })