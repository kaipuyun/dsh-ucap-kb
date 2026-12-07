/**
 * 文件列表服务端翻页的回归测试（jsdom + 真 React）。
 *
 * 覆盖：
 *   A. 打开知识库后，文件列表请求带 pageNo=1&pageSize=10；
 *      渲染当页 10 条，底部出现知识库列表同款 Pager（共 N 条 + 页码 + 跳至）；
 *   B. 点第 2 页发出 pageNo=2 请求并渲染下一页；
 *   C. 「全部文件」旁边不再显示「N 个文件」计数（右下角总数已覆盖）；
 *   D. 总数不超过一页时只显示「共 N 条」，不出页码按钮。
 *
 * 宿主接口全部在本地假 fetch 里，不碰真实环境、不需要 API Key。
 *
 * 用法：node test/file-pagination.js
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

// React 必须在 jsdom 全局就位之后加载（否则 input 事件会走 IE polyfill，onChange 不触发）
const React = require(resolveDep('react'))
const ReactDOMClient = require(resolveDep('react-dom/client'))
const { act } = React

let failures = 0
function assert(cond, label, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

// ── 测试数据 ───────────────────────────────────────────────
const DOC_PAGE_SIZE = 10
// 25 个文件，名字 file-01…file-25；createTime 相同 → 页内稳定排序不改变服务端顺序
const DOCS = Array.from({ length: 25 }, (_, i) => {
  const n = String(i + 1).padStart(2, '0')
  return {
    id: 'd' + n, name: 'file-' + n + '.pdf', isFolder: false,
    status: 2, statusLabel: '处理完成', progress: 100, size: 1024,
    createTime: '2026-01-01 00:00:00',
  }
})
let docTotal = DOCS.length

// 知识库数据：第 1 个固定叫「测试知识库」（文件用例要靠它进详情），其余按序号命名
const KB_PAGE_SIZE = 11
const KB_POOL = Array.from({ length: 25 }, (_, i) => ({
  id: 'kb-' + (i + 1),
  name: i === 0 ? '测试知识库' : '知识库-' + String(i + 1).padStart(2, '0'),
  createTime: '2026-01-01 00:00:00',
}))
let kbTotal = 1

// ── 假宿主（fetch 拦截） ────────────────────────────────────
const calls = []

global.fetch = async (url, init) => {
  const u = String(url)
  calls.push({ url: u, method: (init && init.method) || 'GET', body: init && init.body })
  const json = (payload) => ({ ok: true, status: 200, json: async () => payload })

  if (u.startsWith('/api/ucap-kb/config')) {
    return json({
      ok: true,
      client: {
        routes: {
          status: '/api/ucap-kb/status',
          kbs: '/api/ucap-kb/kbs',
          docs: '/api/ucap-kb/docs',
          progress: '/api/ucap-kb/progress',
          quota: '/api/ucap-kb/quota',
        },
        auth: { authorizeUrl: 'http://127.0.0.1/#/secretkey?source=dsh' },
        poll: { docProgressMs: 4000 },
        paging: { docPageSize: DOC_PAGE_SIZE, kbPageSize: KB_PAGE_SIZE },
        docStatusMeta: {
          0: { color: '#9ca3af', key: 'statusPending' },
          1: { color: '#2563eb', key: 'statusProcessing' },
          2: { color: '#16a34a', key: 'statusDone' },
          '-3': { color: '#dc2626', key: 'statusFailed' },
        },
      },
    })
  }
  if (u.startsWith('/api/ucap-kb/status')) {
    return json({ ok: true, configured: true, tokenHint: 'abcd****wxyz', tokenValid: true })
  }
  if (u.startsWith('/api/ucap-kb/kbs')) {
    const params = new URL(u, 'http://127.0.0.1').searchParams
    const pageNo = Number(params.get('pageNo')) || 1
    const pageSize = Number(params.get('pageSize')) || KB_PAGE_SIZE
    const pool = KB_POOL.slice(0, kbTotal)
    const start = (pageNo - 1) * pageSize
    return json({ ok: true, total: kbTotal, knowledgeBases: pool.slice(start, start + pageSize) })
  }
  if (u.startsWith('/api/ucap-kb/docs')) {
    const params = new URL(u, 'http://127.0.0.1').searchParams
    const pageNo = Number(params.get('pageNo')) || 1
    const pageSize = Number(params.get('pageSize')) || DOC_PAGE_SIZE
    // docTotal 可能小于 DOCS.length（用于模拟「总数不超过一页」场景）
    const pool = DOCS.slice(0, docTotal)
    const start = (pageNo - 1) * pageSize
    return json({ ok: true, total: docTotal, items: pool.slice(start, start + pageSize) })
  }
  if (u.startsWith('/api/ucap-kb/progress')) return json({ ok: true, items: [] })
  if (u.startsWith('/api/ucap-kb/quota')) {
    return json({
      ok: true, state: 'UNLIMITED', kbCount: 1, fileCount: docTotal,
      kbMaxCount: -1, fileMaxCount: -1, fileMaxTotalSize: -1,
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
  return reg.find((r) => r.opts.name === 'main').comp
}

const rootEl = () => dom.window.document.getElementById('root')
const text = () => rootEl().textContent || ''
const buttons = () => Array.from(rootEl().querySelectorAll('button'))
const btnByText = (label) => buttons().find((b) => (b.textContent || '').trim() === label)
async function flush() { await act(async () => { await new Promise((r) => setTimeout(r, 0)) }) }
async function click(el) {
  assert(!!el, '可点击元素存在')
  if (!el) return
  await act(async () => { el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush()
}
const rows = () => Array.from(rootEl().querySelectorAll('tbody tr'))
const docsCalls = () => calls.filter((c) => c.url.includes('/api/ucap-kb/docs?'))
const queryOf = (call) => new URL(call.url, 'http://127.0.0.1').searchParams

let root = null
async function mountFresh() {
  if (root) await act(async () => { root.unmount() })
  rootEl().innerHTML = ''
  const Comp = mount()
  root = ReactDOMClient.createRoot(rootEl())
  await act(async () => { root.render(React.createElement(Comp)) })
  await flush()
  await flush()
}

async function openKb() {
  const card = rootEl().querySelector('[title="测试知识库"]')
  await click(card)
  await flush()
}

async function main() {
  // ── A/B/C. 多页：每页 10 条 + 翻页 + 顶部无计数 ──
  console.log('\n=== A. 多页：每页 10 条，请求带 pageNo/pageSize')
  docTotal = DOCS.length
  calls.length = 0
  await mountFresh()
  await openKb()

  const p1 = docsCalls().pop()
  assert(!!p1, '打开知识库后请求了文件列表')
  assert(p1 && queryOf(p1).get('pageNo') === '1', '首次请求 pageNo=1')
  assert(p1 && queryOf(p1).get('pageSize') === String(DOC_PAGE_SIZE), '请求 pageSize=10')
  assert(rows().length === 10, '第 1 页渲染 10 条', '实际 ' + rows().length)
  assert(text().includes('file-01') && text().includes('file-10'), '第 1 页内容正确')
  assert(!text().includes('file-11'), '第 1 页不含第 2 页内容')
  assert(text().includes('共 25 条'), '底部显示总数「共 25 条」')
  assert(text().includes('跳至') && !!btnByText('2'), '底部出现翻页器（页码 2 + 跳至）')
  assert(!/\d+\s*个文件/.test(text()), '「全部文件」旁不再显示「N 个文件」')

  console.log('\n=== B. 点第 2 页 → pageNo=2')
  calls.length = 0
  await click(btnByText('2'))
  const p2 = docsCalls().pop()
  assert(!!p2 && queryOf(p2).get('pageNo') === '2', '切页请求 pageNo=2')
  assert(p2 && queryOf(p2).get('pageSize') === String(DOC_PAGE_SIZE), '切页仍 pageSize=10')
  assert(rows().length === 10, '第 2 页渲染 10 条', '实际 ' + rows().length)
  assert(text().includes('file-11') && text().includes('file-20'), '第 2 页内容正确')
  assert(!text().includes('file-01'), '第 2 页不含第 1 页内容')
  assert(text().includes('共 25 条'), '第 2 页仍显示总数')

  // ── D. 单页：只有总数，无页码按钮 ──
  console.log('\n=== D. 总数不超过一页：只显示「共 N 条」')
  docTotal = 3
  calls.length = 0
  await mountFresh()
  await openKb()

  const p1s = docsCalls().pop()
  assert(!!p1s && queryOf(p1s).get('pageSize') === String(DOC_PAGE_SIZE), '单页也按 pageSize=10 请求')
  assert(rows().length === 3, '单页渲染 3 条', '实际 ' + rows().length)
  assert(text().includes('共 3 条'), '显示「共 3 条」')
  assert(!btnByText('2') && !text().includes('跳至'), '单页不渲染页码/跳至')
  assert(!/\d+\s*个文件/.test(text()), '单页时顶部也无「N 个文件」计数')

  const kbCalls = () => calls.filter((c) => c.url.includes('/api/ucap-kb/kbs?'))

  // ── E. 知识库多页：每页 11 条 + 翻页 ──
  console.log('\n=== E. 知识库多页：每页 11 条 + 翻页')
  kbTotal = 13
  calls.length = 0
  await mountFresh()
  const kp1 = kbCalls().find((c) => queryOf(c).get('pageNo') === '1')
  assert(!!kp1 && queryOf(kp1).get('pageSize') === String(KB_PAGE_SIZE), '知识库首次请求 pageSize=11')
  assert(text().includes('共 13 条'), '知识库底部显示「共 13 条」')
  assert(!!btnByText('2'), '知识库出现页码 2')
  assert(text().includes('知识库-02') && !text().includes('知识库-12'), '知识库第 1 页内容正确')

  console.log('\n=== F. 知识库第 2 页 → pageNo=2')
  calls.length = 0
  await click(btnByText('2'))
  const kp2 = kbCalls().find((c) => queryOf(c).get('pageNo') === '2')
  assert(!!kp2, '知识库切页请求 pageNo=2')
  assert(text().includes('知识库-12') && text().includes('知识库-13'), '知识库第 2 页内容正确')
  assert(!text().includes('知识库-02'), '知识库第 2 页不含第 1 页内容')

  // ── G. 知识库单页：显示「共 N 条」，无页码 ──
  console.log('\n=== G. 知识库单页：显示「共 N 条」')
  kbTotal = 3
  calls.length = 0
  await mountFresh()
  assert(text().includes('共 3 条'), '知识库单页显示「共 3 条」')
  assert(!btnByText('2') && !text().includes('跳至'), '知识库单页无页码/跳至')

  console.log(failures === 0 ? '\n全部通过 ✅' : '\n失败 ' + failures + ' 项 ❌')
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error(e); process.exit(1) })
