/**
 * 集成验证：通过插件真实注册的 ucap_kb_search_knowledge 工具做多库检索。
 * 现在的语义：一次整批传；个别库不存在/有问题不影响其他库。
 *
 * 用法：UCAP_KB_TOKEN=xxx node test/verify-host-multikb.js
 */
const { EventEmitter } = require('events')

const TOKEN = process.env.UCAP_KB_TOKEN
const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
if (!TOKEN) { console.error('需要 UCAP_KB_TOKEN 环境变量'); process.exit(1) }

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
  return { ctx, tools, routes }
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

const IDS15 = [
  '2122167041704177666', '2122167007403159553', '2122166989606727682',
  '2122166972024205314', '2122166951711191041', '2122166934950752258',
  '2122166914394468353', '2122166888029073409', '2122166866390659073',
  '2122152631468142593', '1859203113333944321', '1859193360205606913',
  '2085265288010518530', '2019218618395500546', '1924665024678313986',
]

let failures = 0
function check(label, cond, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

async function main() {
  const { ctx, tools, routes } = makeCtx()
  require('../lib/index.js').apply(ctx, { baseUrl: BASE })
  const auth = await callRoute(routes, 'POST', '/api/ucap-kb/auth', { token: TOKEN })
  console.log('auth:', auth.body.ok, auth.body.knowledgeBaseTotal)
  if (!auth.body.ok && auth.body.needBind) {
    console.log('\n跳过：UCAP_KB_TOKEN 已失效（' + String(auth.body.message || '').slice(0, 60) + '…）')
    console.log('请重新登录开普云助手，更新 UCAP_KB_TOKEN 后重跑。')
    process.exit(0)
  }
  check('token 有效', auth.body.ok === true)

  const search = tools.find((t) => t.name === 'ucap_kb_search_knowledge')

  console.log('\n=== 工具：15 库 ===')
  const t0 = Date.now()
  const out15 = JSON.parse((await search.execute({ query: '冠盛需求有哪些', knowledge_base_ids: IDS15 })).text)
  check('15 库拿到分片', out15.ok && out15.matched > 0,
    'matched=' + out15.matched + ' returned=' + out15.returned + ' 用时=' + (Date.now() - t0) + 'ms')
  check('没有 degraded 字段', !('degraded' in out15))

  console.log('\n=== 工具：2 好 + 1 不存在 ===')
  const mixed = JSON.parse((await search.execute({
    query: '冠盛需求有哪些',
    knowledge_base_ids: [IDS15[0], '999999999999999999', IDS15[1]],
  })).text)
  check('坏库不影响其他库', mixed.ok && mixed.matched > 0, 'matched=' + mixed.matched)
  check('返回 skippedKnowledgeBaseIds',
    Array.isArray(mixed.skippedKnowledgeBaseIds) && mixed.skippedKnowledgeBaseIds.includes('999999999999999999'),
    JSON.stringify(mixed.skippedKnowledgeBaseIds))

  console.log('\n=== 工具：不传库（全部）===')
  const all = JSON.parse((await search.execute({ query: '冠盛需求有哪些' })).text)
  check('不传库检索全部', all.ok && all.matched > 0 && all.scope === 'all',
    'scope=' + all.scope + ' matched=' + all.matched + ' kb=' + (all.knowledgeBases || []).length)

  console.log('\n=== 路由：POST /api/ucap-kb/search（15 库）===')
  const routeOut = await callRoute(routes, 'POST', '/api/ucap-kb/search', { query: '冠盛需求有哪些', kbIds: IDS15 })
  check('路由也能拿到分片', routeOut.body.ok && routeOut.body.matched > 0, 'matched=' + routeOut.body.matched)

  console.log('\n结果：' + (failures === 0 ? '全部 PASS' : failures + ' 项 FAIL'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error('FAILED:', e && e.stack || e); process.exit(1) })