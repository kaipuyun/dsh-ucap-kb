/**
 * 本地模拟后端（mock）。
 *
 * 背景：SaaS 版的授权链路要靠开悟助手 `/secretkey` 页申请 API Key，
 * 但该页面的接口还没上线。为了让「知识库 / 文档解析测试」两块能在本地直接看效果，
 * 宿主半提供这一份内存假后端：数据结构、方法签名、错误形态都对齐
 * `lib/ucap-kb-api.js` 的 createClient()，所以 index.js 里换一行就能切过来，
 * 浏览器半完全无感。
 *
 * 开关（见 config.default.json 的 mock 组）：
 *   · config.mock.enabled 默认 true；
 *   · 环境变量 UCAP_KB_MOCK=0 / false 可强制关掉，=1 / true 可强制打开。
 *
 * 模拟数据只在本进程内存里，重启 DSH 就回到初始种子。
 * 想测「key 失效」的横幅：把 API Key 填成 `expired` 开头即可（返回 auth_expired）。
 */

const { Readable } = require('stream')
const ucapKb = require('./ucap-kb-api')

const MOCK_TOKEN_PREFIX_EXPIRED = 'expired'

/** 假 key 的校验：以 expired 开头 → 401，其它非空 → 通过 */
function checkToken(token) {
  const t = String(token || '')
  if (!t) throw new ucapKb.UcapKbError('尚未配置 API Key', 'no_token')
  if (t.toLowerCase().startsWith(MOCK_TOKEN_PREFIX_EXPIRED)) {
    throw new ucapKb.UcapKbError('Token失效，请重新登录!', 'auth_expired')
  }
}

function nowText() {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate())
    + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds())
}

function sizeText(bytes) {
  try { return ucapKb.formatBytes(bytes) } catch { return String(bytes) + ' B' }
}

// ── 种子数据 ───────────────────────────────────────────────
const KB_SEED = [
  { id: 'kb-mock-1001', name: '产品文档库', description: '产品手册、安装指南、接口说明', createTime: '2026-11-18 10:20:00' },
  { id: 'kb-mock-1002', name: '售后工单库', description: '历史工单与处理记录', createTime: '2026-11-19 15:02:00' },
  { id: 'kb-mock-1003', name: '制度规范库', description: '合规、财务与人事制度', createTime: '2026-11-20 09:41:00' },
]

const DOC_SEED = [
  { id: 'doc-mock-1001-01', kbId: 'kb-mock-1001', name: '2026 版', isFolder: true, parentId: '0', status: null },
  { id: 'doc-mock-1001-02', kbId: 'kb-mock-1001', name: '产品白皮书.pdf', isFolder: false, parentId: 'doc-mock-1001-01', status: 2, progress: 100, size: 1894400 },
  { id: 'doc-mock-1001-03', kbId: 'kb-mock-1001', name: '安装指南.docx', isFolder: false, parentId: 'doc-mock-1001-01', status: 1, progress: 45, size: 268288 },
  { id: 'doc-mock-1001-04', kbId: 'kb-mock-1001', name: '接口说明.md', isFolder: false, parentId: '0', status: 0, progress: 0 },
  { id: 'doc-mock-1002-01', kbId: 'kb-mock-1002', name: '退款流程说明.md', isFolder: false, parentId: '0', status: 2, progress: 100, size: 12288 },
  { id: 'doc-mock-1002-02', kbId: 'kb-mock-1002', name: '常见问题汇总.txt', isFolder: false, parentId: '0', status: 2, progress: 100, size: 8192 },
  { id: 'doc-mock-1003-01', kbId: 'kb-mock-1003', name: '财务', isFolder: true, parentId: '0', status: null },
  { id: 'doc-mock-1003-02', kbId: 'kb-mock-1003', name: '差旅报销标准.pdf', isFolder: false, parentId: 'doc-mock-1003-01', status: 2, progress: 100, size: 512000 },
]

/** 检索用的假语料：命中后原样当片段返回，让人能看出「检索是按内容来的」 */
const CHUNK_SEED = [
  {
    kbId: 'kb-mock-1001',
    fileName: '产品白皮书.pdf',
    text: '产品定位：面向政企客户的知识库与智能问答平台。核心能力包括文档解析、语义检索、多轮问答与知识图谱。'
      + '部署形态支持公有云 SaaS 与本地私有化两种，两种形态共用同一套检索接口。',
  },
  {
    kbId: 'kb-mock-1001',
    fileName: '安装指南.docx',
    text: '安装步骤：一、准备容器运行环境；二、导入镜像并配置存储目录；三、初始化数据库；四、访问管理后台完成管理员初始化。'
      + '常见失败原因：宿主机磁盘不足、端口被占用、反向代理没有透传 X-Access-Token。',
  },
  {
    kbId: 'kb-mock-1001',
    fileName: '接口说明.md',
    text: '鉴权方式：所有接口使用 x-api-key 请求头。检索接口为 POST /api/v1/model/chatForSearch，'
      + '请求体包含 moduleType、query、promptCode、templateCode，选库时在 vars.knowledges 里传知识库 ID 数组。',
  },
  {
    kbId: 'kb-mock-1002',
    fileName: '退款流程说明.md',
    text: '退款申请需在购买后 7 天内提出，超过 7 天按服务协议处理。审批链路：客户经理 → 财务复核 → 出纳打款，'
      + '全流程一般 3 到 5 个工作日。退款金额按实际使用天数折算。',
  },
  {
    kbId: 'kb-mock-1002',
    fileName: '常见问题汇总.txt',
    text: '高频问题：一、发票如何重开；二、账号被锁定怎么办；三、知识库容量上限是多少；四、文档解析失败怎么排查。'
      + '容量上限：标准版 20GB，专业版 200GB，旗舰版不限。',
  },
  {
    kbId: 'kb-mock-1003',
    fileName: '差旅报销标准.pdf',
    text: '差旅报销标准：一线城市住宿每晚不超过 600 元，二线城市不超过 450 元，其它城市不超过 350 元。'
      + '交通费凭票报销，市内交通每日上限 100 元。补贴标准：出差每日餐补 100 元，按自然日计算。',
  },
]

/** 把种子变成可变的运行态（reset 复用它，别写两遍） */
function seedState() {
  return {
    kbs: KB_SEED.map((kb) => ({ ...kb })),
    docs: DOC_SEED.map((doc) => ({
      ...doc,
      // 上传的模拟文件靠 startedAt 推进入库进度
      startedAt: 0,
      fileType: doc.isFolder ? '' : String(doc.name).split('.').pop(),
      downloadLink: '',
    })),
    seq: 0,
  }
}

// 进程内存状态
const state = seedState()

function nextId(prefix) {
  state.seq += 1
  return prefix + '-' + state.seq + '-' + Date.now().toString(36)
}

/** 根据 elapsed 推进「上传后入库」的状态：0 未处理 → 1 处理中 → 2 处理完成 */
function progressOf(doc, now) {
  if (!doc.startedAt) return { status: doc.status, progress: doc.progress }
  const elapsed = now - doc.startedAt
  if (elapsed < 2000) return { status: 0, progress: 0 }
  if (elapsed < 12000) {
    return { status: 1, progress: Math.min(99, Math.round(10 + (elapsed / 12000) * 89)) }
  }
  return { status: 2, progress: 100 }
}

function normalizeKb(kb) {
  return {
    id: kb.id,
    name: kb.name,
    description: kb.description || '',
    createTime: kb.createTime,
    createBy: kb.createBy || '演示账号',
  }
}

function normalizeDoc(doc, now) {
  const p = progressOf(doc, now)
  const out = {
    id: doc.id,
    name: doc.name,
    isFolder: !!doc.isFolder,
    fileType: doc.isFolder ? '' : (doc.fileType || ''),
    parentId: doc.parentId || '0',
    status: doc.isFolder ? null : p.status,
    progress: doc.isFolder ? null : p.progress,
    createTime: doc.createTime || nowText(),
    downloadLink: doc.downloadLink || '',
  }
  // 只有入库完成的文件才有大小（和真实环境一致：解析完才写回 fileSize）
  if (!doc.isFolder && p.status === 2 && doc.size) {
    out.size = Number(doc.size)
    out.sizeText = sizeText(doc.size)
  } else if (!doc.isFolder && p.status === 2) {
    out.size = null
  }
  return out
}

/** query 拆成中文二元组，用来做「假装是按内容匹配」的打分 */
function grams(text) {
  const s = String(text || '').replace(/\s+/g, '')
  const out = []
  for (let i = 0; i < s.length - 1; i++) out.push(s.slice(i, i + 2))
  return out
}

function pickChunks(query, kbId, limit) {
  const q = grams(query)
  const scored = CHUNK_SEED
    .filter((c) => !kbId || c.kbId === kbId)
    .map((c) => {
      const text = c.text
      let score = 0
      for (const g of q) if (text.includes(g)) score += 1
      return { c, score }
    })
    .sort((a, b) => b.score - a.score)
  // 一个字都没命中时也给两条，方便看结果列表的样子（真实环境这时会是「检索结果为空」）
  const picked = scored.filter((x) => x.score > 0)
  const list = (picked.length ? picked : scored.slice(0, 2)).slice(0, limit)
  return list.map((x) => ({
    fileName: x.c.fileName,
    text: x.c.text,
    kbId: x.c.kbId,
    pointId: 'mock-' + x.c.kbId + '-' + x.c.fileName,
    corpusId: 'mock-corpus-' + x.c.kbId,
    type: '',
  }))
}

function findDoc(id) {
  return state.docs.find((d) => String(d.id) === String(id)) || null
}

function fileBody(doc) {
  return [
    '# ' + doc.name,
    '',
    '这是本地模拟文件（模拟数据），用来验证下载 / 预览链路。',
    '文件 ID：' + doc.id,
    '所属知识库：' + doc.kbId,
    '生成时间：' + nowText(),
    '',
    '真实环境下这里会是文件原始字节；模拟模式统一返回纯文本，',
    '所以 PDF / DOCX 在预览里显示为文本属正常现象。',
  ].join('\n')
}

/**
 * 造一个和 ucap-kb-api.createClient() 同形的客户端。
 * opts: { baseUrl, config, token, getToken }
 */
function createClient(opts = {}) {
  const cfg = opts.config || {}
  const limitOf = () => (cfg.search && cfg.search.result && cfg.search.result.routeLimit) || 200

  async function token() {
    const t = opts.token || (opts.getToken ? await opts.getToken() : '')
    checkToken(t)
    return t
  }

  return {
    baseUrl: opts.baseUrl || 'mock://local',

    async listKnowledgeBases({ pageNo = 1, pageSize = 20, name = '' } = {}) {
      await token()
      const key = String(name || '').trim().toLowerCase()
      const all = state.kbs
        .filter((kb) => !key || String(kb.name).toLowerCase().includes(key))
        .map((kb) => ({
          ...normalizeKb(kb),
          // 选库弹窗里显示「N 项」用；真实接口的 kb/list 不返回这个字段
          docCount: state.docs.filter((d) => String(d.kbId) === String(kb.id) && !d.isFolder).length,
        }))
      const start = (Math.max(1, pageNo) - 1) * Math.max(1, pageSize)
      return {
        total: all.length,
        knowledgeBases: all.slice(start, start + Math.max(1, pageSize)),
      }
    },

    /** 翻页拉全（和真实客户端同名，parseTest 直接复用） */
    async listAllKnowledgeBases() {
      const r = await this.listKnowledgeBases({ pageNo: 1, pageSize: 1000 })
      return { total: r.total, pageNo: 1, pageSize: 1000, knowledgeBases: r.knowledgeBases }
    },

    async addKnowledgeBase({ name, description } = {}) {
      await token()
      const kb = {
        id: nextId('kb-mock'),
        name: String(name || '').trim(),
        description: description || '',
        createTime: nowText(),
        createBy: '演示账号',
      }
      state.kbs.unshift(kb)
      return normalizeKb(kb)
    },

    async deleteKnowledgeBase(id) {
      await token()
      const i = state.kbs.findIndex((kb) => String(kb.id) === String(id))
      if (i < 0) throw new ucapKb.UcapKbError('知识库不存在：' + id, 'not_found')
      state.kbs.splice(i, 1)
      state.docs = state.docs.filter((d) => String(d.kbId) !== String(id))
      return { id: String(id) }
    },

    async listKnowledgeBaseDocs({ kbId, parentId = '0', pageNo = 1, pageSize = 20, name = '', status = '' } = {}) {
      await token()
      if (!kbId) throw new ucapKb.UcapKbError('缺少 kbId', 'invalid')
      const now = Date.now()
      const parent = String(parentId || '0')
      const keyword = String(name || '').replace(/\*/g, '').trim().toLowerCase()
      const wantStatus = status === '' || status === null || status === undefined ? '' : String(status)
      const all = state.docs
        .filter((d) => String(d.kbId) === String(kbId) && String(d.parentId || '0') === parent)
        .map((d) => normalizeDoc(d, now))
        .filter((d) => !keyword || String(d.name).toLowerCase().includes(keyword))
        .filter((d) => wantStatus === '' || (d.status !== null && String(d.status) === wantStatus))
        // 文件夹永远排前面
        .sort((a, b) => (a.isFolder === b.isFolder ? 0 : a.isFolder ? -1 : 1))
      const start = (Math.max(1, pageNo) - 1) * Math.max(1, pageSize)
      return { total: all.length, items: all.slice(start, start + Math.max(1, pageSize)) }
    },

    async addFolder({ kbId, name, parentId = '0' } = {}) {
      await token()
      const doc = {
        id: nextId('doc-mock'),
        kbId: String(kbId),
        name: String(name || '').trim(),
        isFolder: true,
        parentId: String(parentId || '0'),
        status: null,
        progress: null,
        fileType: '',
        createTime: nowText(),
        startedAt: 0,
      }
      state.docs.push(doc)
      return normalizeDoc(doc, Date.now())
    },

    async deleteDoc(id) {
      await token()
      const target = findDoc(id)
      if (!target) throw new ucapKb.UcapKbError('文件不存在：' + id, 'not_found')
      const doomed = new Set([String(target.id)])
      // 文件夹连子项一起删
      let grew = true
      while (grew) {
        grew = false
        for (const d of state.docs) {
          if (!doomed.has(String(d.id)) && doomed.has(String(d.parentId || '0'))) {
            doomed.add(String(d.id))
            grew = true
          }
        }
      }
      state.docs = state.docs.filter((d) => !doomed.has(String(d.id)))
      return { id: String(id), deleted: doomed.size }
    },

    /**
     * 上传：真实环境是 uploadCorpus → kbdoc/addBatch 两步，这里直接落一条「未处理」的语料，
     * 之后由 listDocStatus 按 elapsed 推进入库进度。
     */
    async uploadDocument({ kbId, fileName, parentId = '0', data } = {}) {
      await token()
      const size = data && data.length ? data.length : 0
      const doc = {
        id: nextId('doc-mock'),
        kbId: String(kbId),
        name: String(fileName || '未命名文件'),
        isFolder: false,
        parentId: String(parentId || '0'),
        status: 0,
        progress: 0,
        size,
        fileType: String(fileName || '').split('.').pop().toLowerCase(),
        createTime: nowText(),
        startedAt: Date.now(),
        downloadLink: '',
      }
      state.docs.push(doc)
      return {
        fileName: doc.name,
        parentId: doc.parentId,
        size,
        sizeText: sizeText(size),
        downloadLink: '',
        doc: normalizeDoc(doc, Date.now()),
      }
    },

    async listDocStatus(ids) {
      await token()
      const now = Date.now()
      return (Array.isArray(ids) ? ids : [])
        .map((id) => findDoc(id))
        .filter((d) => d && !d.isFolder)
        .map((d) => {
          const p = progressOf(d, now)
          return {
            id: d.id,
            name: d.name,
            fileType: d.fileType || '',
            status: p.status,
            progress: p.progress,
            mpCorpusId: 'mock-corpus-' + d.id,
          }
        })
    },

    /** 下载/预览：返回和 ucap-kb-api.openDocFile 同形的 { statusCode, headers, stream } */
    async openDocFile(id) {
      await token()
      const doc = findDoc(id)
      if (!doc) throw new ucapKb.UcapKbError('文件不存在：' + id, 'not_found')
      const body = Buffer.from(fileBody(doc), 'utf8')
      return {
        statusCode: 200,
        headers: {
          'content-type': 'text/plain; charset=utf-8',
          'content-length': String(body.length),
          'accept-ranges': 'none',
        },
        stream: Readable.from([body]),
      }
    },

    /**
     * 检索：按二元组命中打分挑语料。
     * 内容和真实接口一样只返回「分片」，不带模型答案。
     */
    async searchKnowledge(params = {}) {
      await token()
      const query = String(params.query || '').trim()
      if (!query) throw new ucapKb.UcapKbError('缺少检索问题 query', 'invalid')

      let ids = []
      if (Array.isArray(params.knowledgeBaseIds)) ids.push(...params.knowledgeBaseIds)
      if (params.knowledgeBaseId) ids.push(params.knowledgeBaseId)
      ids = Array.from(new Set(ids.map(String).filter(Boolean)))

      const scope = ids.length ? 'selected' : 'all'
      const known = ids.filter((id) => state.kbs.some((kb) => String(kb.id) === id))
      const skipped = ids.filter((id) => !known.includes(id))
      if (scope === 'selected' && !known.length) {
        throw new ucapKb.UcapKbError('指定的知识库都不存在或不可用', 'not_found')
      }

      const targets = scope === 'all' ? state.kbs.map((kb) => kb.id) : known
      const chunks = []
      const seen = new Set()
      for (const kbId of targets) {
        for (const c of pickChunks(query, kbId, 4)) {
          if (seen.has(c.pointId + '|' + c.text.slice(0, 40))) continue
          seen.add(c.pointId + '|' + c.text.slice(0, 40))
          chunks.push(c)
        }
      }

      return {
        query,
        scope,
        knowledgeBases: (scope === 'all'
          ? state.kbs
          : state.kbs.filter((kb) => known.includes(String(kb.id)))
        ).map((kb) => ({ id: kb.id, name: kb.name })),
        ...(skipped.length ? { skippedKnowledgeBaseIds: skipped } : {}),
        chunks: chunks.slice(0, limitOf()),
        text: '',
        raw: null,
      }
    },
  }
}

/** 测试用：把内存状态恢复到种子（只在测试里调） */
function resetMockState() {
  const fresh = seedState()
  state.kbs = fresh.kbs
  state.docs = fresh.docs
  state.seq = fresh.seq
}

module.exports = { createClient, resetMockState }