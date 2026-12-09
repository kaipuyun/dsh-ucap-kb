/**
 * dsh-ucap-kb — 开悟知识库 Host 半。
 *
 * 做三件事：
 *   1. 注册 agent 工具：知识库列表/新增/删除、文件列表/上传/下载/删除（含文件夹）、知识库检索
 *   2. 注册 /api/ucap-kb/* 路由，给浏览器半用（同源 fetch，绕开浏览器直连的 CORS 限制）
 *   3. 往系统提示里挂一段「这里有哪些知识库」的动态说明，让 agent 知道该去查
 *
 * 认证：x-api-key，由用户在面板里粘贴，存在框架的凭证服务里。
 */

const fs = require('fs')
const path = require('path')
const ucapKb = require('./ucap-kb-api')
const { loadConfig, DEFAULTS } = require('./config')
const { createStore, maskToken } = require('./store')
const { Config, DEFAULT_BASE_URL, DEFAULT_AUTHORIZE_URL } = require('./schema')

// 插件模块名在加载期确定，取默认配置里的 host.id。
const PLUGIN_ID = DEFAULTS.host.id

// 粘贴的 key 校验失败时，除了「无效/过期」还可能是对面环境没开放 API Key 申请。
// 这类失败统一带 notReady:true，文案由面板按当前语言渲染。

// ── 工具定义的本地构造（不强依赖框架的 defineTool） ──────────
/** 取 url 的协议+主机+端口；解析不了返回空串（用于「是否同一个环境」的判断）。 */
function originOf(url) {
  try {
    return new URL(url).origin
  } catch {
    return ''
  }
}

function prop(spec) {
  const out = { type: spec.type }
  if (spec.description) out.description = spec.description
  if (spec.items) out.items = spec.items
  if (spec.enum) out.enum = spec.enum
  return out
}

function defineTool(options) {
  const properties = {}
  const required = []
  for (const [key, spec] of Object.entries(options.parameters || {})) {
    properties[key] = prop(spec)
    if (spec.required) required.push(key)
  }
  const schema = {
    type: 'object',
    additionalProperties: false,
    properties,
    ...(required.length ? { required } : {}),
  }
  return {
    name: options.name,
    description: options.description,
    parameters: schema,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: { text: { type: 'string' } },
        required: ['text'],
      },
      render: (_args, value) => [{ type: 'text', text: value.text }],
    },
    execute: options.execute,
  }
}

function jsonText(obj) {
  return { text: JSON.stringify(obj, null, 2) }
}

/**
 * 把 searchKnowledge 的结果整理成对外 payload（工具和 /api/ucap-kb/search 共用）。
 */
/**
 * 分片 → 对外片段（检索与语义搜索测试共用：序号、文件名、截断后的正文，带来源库时补 kbId/kbName）。
 */
function mapChunks(chunks, opts = {}) {
  const limit = Math.max(Number(opts.limit) || 200, 1)
  const snippetLimit = opts.snippetLimit || 600
  return chunks.slice(0, limit).map((c, i) => {
    const item = {
      index: i + 1,
      fileName: c.fileName,
      snippet: c.text.length > snippetLimit ? c.text.slice(0, snippetLimit) + '…' : c.text,
    }
    if (c.kbName) item.kbName = c.kbName
    if (c.kbId) item.kbId = c.kbId
    return item
  })
}

/**
 * 检索结果 → 对外 payload（面板 /search 与 agent 工具共用）。
 * 不传 limit = 有多少给多少（面板要看全部召回）；传了 limit 就按上限截断并说明。
 */
function searchPayload(r, opts = {}) {
  const maxLimit = Number(opts.maxLimit) > 0 ? Number(opts.maxLimit) : Number.POSITIVE_INFINITY
  const wanted = Number(opts.limit) > 0 ? Number(opts.limit) : maxLimit
  const limit = Math.min(wanted, maxLimit)
  const chunks = mapChunks(r.chunks, { limit, snippetLimit: opts.snippetLimit || 600 })
  const out = {
    ok: true,
    query: r.query,
    // all = 没指定库、检索了全部知识库；selected = 只查了指定的库
    scope: r.scope || 'selected',
    knowledgeBases: r.knowledgeBases,
    matched: r.chunks.length,
    returned: chunks.length,
    chunks,
  }
  if (Array.isArray(r.skippedKnowledgeBaseIds) && r.skippedKnowledgeBaseIds.length) {
    // 个别库不存在/不可用被跳过，其余库照常返回
    out.skippedKnowledgeBaseIds = r.skippedKnowledgeBaseIds
  }
  if (!r.chunks.length) {
    out.note = r.scope === 'all'
      ? '在当前账号的全部知识库里没有命中任何片段。'
        + '可能原因：这些库的文件还没解析/建索引，或问题与库内容无关。'
      : '没有命中任何片段。可能原因：该知识库的文件还没解析/建索引，或问题与该库内容无关。'
  } else if (chunks.length < r.chunks.length) {
    // 被 limit 截断了就说清楚，别让模型以为“命中的就这么多”
    out.truncated = true
    out.note = '命中共 ' + r.chunks.length + ' 条，按 limit 只返回了前 ' + chunks.length
      + ' 条；需要更多可把 limit 调大（最多 ' + maxLimit + '）。'
  }
  return out
}

function fail(e, extra) {
  const body = {
    ok: false,
    error: (e && e.code) || 'unknown',
    message: (e && e.message) || String(e),
  }
  if (ucapKb.isAuthError(e)) {
    const expired = (e && e.code) === 'auth_expired'
    body.needToken = true
    body.needBind = true
    body.expired = expired
    body.hint = (expired
      ? 'API Key 已过期，需要重新绑定开悟知识库。'
      : 'API Key 无效，需要重新绑定开悟知识库。') + ucapKb.AUTH_REBIND_HINT
  }
  return jsonText(Object.assign(body, extra || {}))
}

// 文件处理状态文案来自 host.docStatus（默认 0 未处理 / 1 处理中 / 2 处理完成 / -3 处理失败）
function statusLabel(v, statusMap) {
  const map = statusMap || {}
  return map[String(v)] || (v === undefined || v === null ? '未知' : String(v))
}

/**
 * 配额缓存本地加减（上传 +1 / 删除 -1），不重新请求接口。
 */
function applyQuotaDelta(v, deltaFiles, deltaBytes) {
  const cur = v || {}
  const fileCount = Math.max(0, Number(cur.fileCount || 0) + (Number(deltaFiles) || 0))
  const fileTotalSize = Math.max(0, Number(cur.fileTotalSize || 0) + (Number(deltaBytes) || 0))
  const fileMaxCount = Number(cur.fileMaxCount)
  const fileMaxTotalSize = Number(cur.fileMaxTotalSize)
  const limitedByCount = fileMaxCount > 0
  const limitedBySize = fileMaxTotalSize > 0
  return Object.assign({}, cur, {
    fileCount,
    fileTotalSize,
    fileRemain: limitedByCount ? Math.max(0, fileMaxCount - fileCount) : null,
    fileFull: limitedByCount ? fileCount >= fileMaxCount : false,
    sizeFull: limitedBySize ? fileTotalSize >= fileMaxTotalSize : false,
  })
}

// ── 插件主体 ────────────────────────────────────────────────
const plugin = {
  name: PLUGIN_ID,
  inject: ['tools'],

  apply(ctx, config) {
    const cfg = loadConfig(config)

    const store = createStore(ctx, cfg.host.credentials)
    const tools = cfg.host.tools
    const docStatus = cfg.host.docStatus
    const routePath = (action) => cfg.host.routePrefix + cfg.host.routes[action]

    async function auth() {
      return store.read()
    }

    function currentBaseUrl() {
      return ucapKb.normalizeBaseUrl(cfg.server.baseUrl || DEFAULT_BASE_URL)
    }

    /**
     * 接口和授权页必须指向同一个环境：要么都在生产域名下，要么都不在。
     *
     * 内网 dev / test 的接口与页面本来就不在同一个 origin（端口、路径前缀都不同），
     * 所以这里不做同源比较，只比较「是否算生产」。
     */
    function authEnvMismatch() {
      const prod = originOf(DEFAULT_BASE_URL)
      const baseIsProd = originOf(currentBaseUrl()) === prod
      const pageIsProd = originOf((cfg.auth && cfg.auth.authorizeUrl) || DEFAULT_AUTHORIZE_URL) === prod
      return baseIsProd !== pageIsProd
    }

    /**
     * 授权页地址。环境不一致时返回空串，让面板把按钮置灰——宁可置灰，
     * 也不要让用户在同一份配置里「接口在 A、授权页在 B」而毫无察觉。
     */
    function currentAuthorizeUrl() {
      const url = (cfg.auth && cfg.auth.authorizeUrl) || DEFAULT_AUTHORIZE_URL
      if (!url || authEnvMismatch()) return ''
      return url
    }

    // 启动自查：两项指向不同环境时提示一次（面板同样会置灰按钮）。
    if (authEnvMismatch()) {
      console.warn('[dsh-ucap-kb] 接口与授权页不在同一个环境，授权页按钮会置灰\n'
        + '  接口  ：' + currentBaseUrl() + '\n'
        + '  授权页：' + ((cfg.auth && cfg.auth.authorizeUrl) || DEFAULT_AUTHORIZE_URL) + '\n'
        + '  两项需要成对覆盖：config.baseUrl + config.auth.authorizeUrl')
    }

    async function makeClient() {
      const a = await auth()
      if (!a || !a.token) throw new ucapKb.UcapKbError('尚未配置 API Key', 'no_token')
      return ucapKb.createClient({
        baseUrl: currentBaseUrl(),
        config: cfg,
        getToken: async () => {
          const fresh = await auth()
          return fresh ? fresh.token : ''
        },
      })
    }

    /**
     * 配额（带 5 秒缓存）。
     * 批量上传时每个文件都要判断一次，缓存一下免得 200 个文件查 200 次；
     * 5 秒的延迟对「刚删完文件又想马上传」的影响可以接受。
     */
    let quotaCache = { at: 0, value: null }
    async function getQuotaCached(ttlMs = 5000) {
      const now = Date.now()
      if (quotaCache.value && now - quotaCache.at < ttlMs) return quotaCache.value
      const client = await makeClient()
      const q = await client.getQuota()
      quotaCache = { at: now, value: q }
      return q
    }

    /**
     * 上传/删除成功后，直接在缓存上做 +1/-1，而不是整体失效。
     *
     * 整体失效的话，批量上传 200 个文件就要查 200 次配额接口；
     * 但完全不动缓存又会让「额度已用完」还继续放行，每个超限文件白传一次再补偿删除。
     * 本地加减两头兼顾：不多打请求，判断也不滞后。
     */
    function bumpQuotaCache(deltaFiles, deltaBytes) {
      if (!quotaCache.value) return
      quotaCache = { at: quotaCache.at, value: applyQuotaDelta(quotaCache.value, deltaFiles, deltaBytes) }
    }

    // ── 一、agent 工具 ──────────────────────────────────────
    const register = (def) => ctx.tools.register(defineTool(def))

    register({
      name: tools.listKnowledgeBases,
      description: '列出开悟知识库。用户问"我的知识库有哪些""开悟里有什么库"时用。'
        + '返回每个知识库的 id、名称、创建时间。拿到 id 后可查文件或做检索。',
      parameters: {
        page_no: { type: 'integer', description: '页码，默认 1' },
        page_size: {
          type: 'integer',
          description: '每页条数，默认 ' + cfg.knowledgeBase.list.pageSize
            + '，最大 ' + cfg.knowledgeBase.list.maxPageSize,
        },
        name: { type: 'string', description: '按名称模糊过滤，可空' },
      },
      async execute(args = {}) {
        try {
          const client = await makeClient()
          const r = await client.listKnowledgeBases({
            pageNo: args.page_no || 1,
            pageSize: args.page_size || cfg.knowledgeBase.list.pageSize,
            name: args.name || '',
          })
          return jsonText({
            ok: true,
            total: r.total,
            count: r.knowledgeBases.length,
            knowledgeBases: r.knowledgeBases.map((kb) => ({
              id: kb.id,
              name: kb.name,
              description: kb.description,
              createTime: kb.createTime,
              createBy: kb.createBy,
            })),
          })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.listKbFiles,
      description: '列出开悟某个知识库里的文件和文件夹。knowledge_base_id 必须来自 ' + tools.listKnowledgeBases + '。'
        + '传 parent_id 可进入子文件夹（列表里 isFolder=true 的项，其 id 就是子文件夹的 parent_id）。',
      parameters: {
        knowledge_base_id: { type: 'string', required: true, description: '知识库 ID（助手侧 ID，来自 ' + tools.listKnowledgeBases + '；不要用检索结果里的中台 ID）' },
        parent_id: { type: 'string', description: '父文件夹 ID，根目录为 0（默认）' },
        page_no: { type: 'integer', description: '页码，默认 1' },
        page_size: {
          type: 'integer',
          description: '每页条数，默认 ' + cfg.doc.list.pageSize
            + '，最大 ' + cfg.doc.list.maxPageSize,
        },
        name: { type: 'string', description: '按文件名模糊过滤（自动补 * 通配符，直接传关键词即可），可空' },
        status: { type: 'string', description: '按状态过滤：0 未处理 / 1 处理中 / 2 处理完成 / -3 处理失败；不传=全部' },
      },
      async execute(args = {}) {
        try {
          if (!args.knowledge_base_id) return jsonText({ ok: false, error: 'invalid', message: '缺少 knowledge_base_id，请先调 ' + tools.listKnowledgeBases })
          const client = await makeClient()
          const r = await client.listKnowledgeBaseDocs({
            kbId: args.knowledge_base_id,
            parentId: args.parent_id === undefined || args.parent_id === '' ? '0' : args.parent_id,
            pageNo: args.page_no || 1,
            pageSize: args.page_size || cfg.doc.list.pageSize,
            name: args.name || '',
            status: args.status === undefined || args.status === null ? '' : String(args.status),
          })
          return jsonText({
            ok: true,
            total: r.total,
            count: r.items.length,
            items: r.items.map((d) => ({
              id: d.id,
              name: d.name,
              isFolder: d.isFolder,
              fileType: d.fileType,
              status: statusLabel(d.status, docStatus),
              statusCode: d.status,
              // 处理中/未处理的文件带入库进度（0-100）
              progress: typeof d.progress === 'number' ? d.progress : null,
              // 文件大小：字节 + 人类可读（KB/MB）。刚上传、还没入库的文件可能没有大小
              size: d.size === undefined ? null : d.size,
              sizeText: d.sizeText || '',
              createTime: d.createTime,
            })),
            // 不再回吐裸 downloadLink：agent 拿去 curl 会因缺网关凭证失败，改走下载工具
            ...(r.items.length ? { note: '读取文件全文请用 ' + tools.downloadKbFile + ' 下载（file_id + 本机绝对路径 file_path）；不要直接访问 downloadLink。' } : {}),
          })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.deleteKbFile,
      description: '删除开悟知识库里的一个文件或文件夹（不可恢复，folder 会连同其子项一起删）。'
        + 'file_id 来自 ' + tools.listKbFiles + '。这是破坏性操作：必须先让用户明确确认，'
        + '调用时把 confirm 设为 true；不确定就先问用户。',
      parameters: {
        file_id: { type: 'string', required: true, description: '要删除的文件/文件夹 ID' },
        confirm: { type: 'boolean', description: '用户已明确同意删除时传 true；否则不要调用' },
      },
      async execute(args = {}) {
        try {
          if (!args.file_id) return jsonText({ ok: false, error: 'invalid', message: '缺少 file_id，请先调 ' + tools.listKbFiles })
          if (args.confirm !== true) {
            return jsonText({
              ok: false,
              error: 'confirm_required',
              message: '删除不可恢复。请先向用户确认要删除「' + args.file_id + '」，确认后带上 confirm: true 再调用。',
            })
          }
          const client = await makeClient()
          const result = await client.deleteDoc(args.file_id)
          return jsonText({ ok: true, deletedId: args.file_id, result })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.uploadKbFile,
      description: '把本机的一个文件上传到开悟知识库（两步：上传文件本体 → 登记为语料）。'
        + 'file_path 必须是本机可读的绝对路径；knowledge_base_id 来自 ' + tools.listKnowledgeBases + '。'
        + '上传后语料会异步解析入库，状态可用 ' + tools.listKbFiles + ' 查看（0 未处理 / 1 处理中 / 2 处理完成）。',
      parameters: {
        knowledge_base_id: { type: 'string', required: true, description: '目标知识库 ID' },
        file_path: { type: 'string', required: true, description: '本机文件的绝对路径' },
        parent_id: { type: 'string', description: '目标文件夹 ID，根目录为 0（默认）' },
        name: { type: 'string', description: '知识库里的文件名，默认取本机文件名' },
      },
      async execute(args = {}) {
        try {
          if (!args.knowledge_base_id) return jsonText({ ok: false, error: 'invalid', message: '缺少 knowledge_base_id，请先调 ' + tools.listKnowledgeBases })
          const filePath = String(args.file_path || '').trim()
          if (!filePath) return jsonText({ ok: false, error: 'invalid', message: '缺少 file_path（本机文件绝对路径）' })
          const abs = path.resolve(filePath)

          let stat
          try {
            stat = await fs.promises.stat(abs)
          } catch (e) {
            return jsonText({ ok: false, error: 'file_not_found', message: '读不到这个文件：' + abs + '（' + e.message + '）' })
          }
          if (!stat.isFile()) return jsonText({ ok: false, error: 'invalid', message: '不是一个文件：' + abs })

          const fileName = String(args.name || '').trim() || path.basename(abs)
          // 类型白名单 + 分类型上限：和浏览器上传走同一套规则
          const check = ucapKb.checkUploadFile(fileName, stat.size)
          if (!check.ok) {
            return jsonText({ ok: false, error: check.code, message: check.message })
          }

          const data = await fs.promises.readFile(abs)
          const client = await makeClient()
          const r = await client.uploadDocument({
            kbId: args.knowledge_base_id,
            fileName,
            parentId: args.parent_id || '0',
            data,
          })

          return jsonText({
            ok: true,
            name: r.fileName,
            id: r.doc ? r.doc.id : null,
            parentId: r.parentId,
            size: r.size,
            sizeText: r.sizeText,
            status: r.doc ? statusLabel(r.doc.status, docStatus) : '未处理',
            statusCode: r.doc ? r.doc.status : null,
            note: '已上传并登记为语料，正在后台解析入库；用 ' + tools.listKbFiles
              + ' 查看状态（2 = 处理完成）。需要读取文件全文时用 ' + tools.downloadKbFile + '（file_id 为上一条返回的 id）。',
          })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.downloadKbFile,
      description: '把开悟知识库里的一个文件下载到本机。file_id 来自 ' + tools.listKbFiles + '；'
        + 'file_path 传本机绝对路径（父目录不存在会自动创建）。'
        + '这是读取文件全文的正确方式——不要直接 curl 文件列表里的 downloadLink，'
        + '那个静态直链需要网关凭证，会下载失败。',
      parameters: {
        file_id: { type: 'string', required: true, description: '要下载的文件 ID，来自 ' + tools.listKbFiles },
        file_path: { type: 'string', required: true, description: '本机保存的绝对路径' },
      },
      async execute(args = {}) {
        try {
          const fileId = String(args.file_id || '').trim()
          if (!fileId) return jsonText({ ok: false, error: 'invalid', message: '缺少 file_id，请先调 ' + tools.listKbFiles })
          const rawPath = String(args.file_path || '').trim()
          if (!rawPath) return jsonText({ ok: false, error: 'invalid', message: '缺少 file_path（本机绝对路径）' })
          const abs = path.resolve(rawPath)
          await fs.promises.mkdir(path.dirname(abs), { recursive: true })

          const client = await makeClient()
          const r = await client.saveDocFile(fileId, abs)
          return jsonText({
            ok: true,
            fileId,
            filePath: abs,
            size: r.size,
            sizeText: r.sizeText,
            contentType: r.contentType,
          })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.createKnowledgeBase,
      description: '在开悟新建一个知识库。用户说"新建知识库""创建知识库"时用。'
        + '名称必填，描述可空；创建后可继续用 ' + tools.uploadKbFile + ' 上传文件。',
      parameters: {
        name: { type: 'string', required: true, description: '知识库名称' },
        description: { type: 'string', description: '知识库描述，可空' },
      },
      async execute(args = {}) {
        try {
          const name = String(args.name || '').trim()
          if (!name) return jsonText({ ok: false, error: 'invalid', message: '缺少知识库名称' })
          const client = await makeClient()
          const kb = await client.addKnowledgeBase({ name, description: args.description || '' })
          void refreshKbPrompt(true)
          return jsonText({
            ok: true,
            knowledgeBase: kb,
            note: '知识库已创建，可用 ' + tools.listKbFiles + ' 查看文件，或用 ' + tools.uploadKbFile + ' 上传。',
          })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.deleteKnowledgeBase,
      description: '删除开悟知识库（不可恢复，库内所有文件会一起删除）。'
        + 'knowledge_base_id 来自 ' + tools.listKnowledgeBases + '。这是破坏性操作：必须先让用户明确确认，'
        + '调用时把 confirm 设为 true；不确定就先问用户。',
      parameters: {
        knowledge_base_id: { type: 'string', required: true, description: '要删除的知识库 ID' },
        confirm: { type: 'boolean', description: '用户已明确同意删除时传 true；否则不要调用' },
      },
      async execute(args = {}) {
        try {
          const id = String(args.knowledge_base_id || '').trim()
          if (!id) return jsonText({ ok: false, error: 'invalid', message: '缺少 knowledge_base_id，请先调 ' + tools.listKnowledgeBases })
          if (args.confirm !== true) {
            return jsonText({
              ok: false,
              error: 'confirm_required',
              message: '删除知识库不可恢复。请先向用户确认要删除「' + id + '」，确认后带上 confirm: true 再调用。',
            })
          }
          const client = await makeClient()
          const result = await client.deleteKnowledgeBase(id)
          void refreshKbPrompt(true)
          return jsonText({ ok: true, deletedId: id, result })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.createFolder,
      description: '在开悟知识库里新建文件夹。knowledge_base_id 来自 ' + tools.listKnowledgeBases + '；'
        + 'parent_id 是要创建在哪个文件夹下，根目录为 0（默认）。',
      parameters: {
        knowledge_base_id: { type: 'string', required: true, description: '知识库 ID' },
        name: { type: 'string', required: true, description: '文件夹名称' },
        parent_id: { type: 'string', description: '父文件夹 ID，根目录为 0（默认）' },
      },
      async execute(args = {}) {
        try {
          const kbId = String(args.knowledge_base_id || '').trim()
          if (!kbId) return jsonText({ ok: false, error: 'invalid', message: '缺少 knowledge_base_id，请先调 ' + tools.listKnowledgeBases })
          const name = String(args.name || '').trim()
          if (!name) return jsonText({ ok: false, error: 'invalid', message: '缺少文件夹名称' })
          const client = await makeClient()
          const folder = await client.addFolder({
            kbId,
            name,
            parentId: args.parent_id === undefined || args.parent_id === null ? '0' : String(args.parent_id),
          })
          return jsonText({ ok: true, folder })
        } catch (e) { return fail(e) }
      },
    })

    register({
      name: tools.searchKnowledge,
      description: '在开悟知识库里做语义检索：给定一个问题，返回命中的原文分片（带文件名）。'
        + '用户问"资料里怎么说的""开悟知识库里关于 XX 的内容"时用。'
        + '不传 knowledge_base_id / knowledge_base_ids 时，检索当前账号下的**全部知识库**'
        + '（由服务端自行解析用户可见的全部知识库），所以不确定在哪个库时可以不传 ID。'
        + '已知库 ID 时可以传一个或多个；个别库不存在/不可用会被跳过。'
        + '这里的 knowledge_base_id 与返回片段里的 kbId 都是助手侧 ID，可直接回传给 '
        + tools.listKbFiles + '。'
        + '返回的片段带文件名，引用时请注明来源文件。',
      parameters: {
        query: { type: 'string', required: true, description: '要检索的问题或关键词' },
        knowledge_base_id: { type: 'string', description: '单个知识库 ID（可省略，省略=检索全部库）' },
        knowledge_base_ids: { type: 'array', items: { type: 'string' }, description: '多个知识库 ID（与 knowledge_base_id 二选一，都省略=检索全部库）' },
        limit: {
          type: 'integer',
          description: '最多返回多少条片段。默认 ' + cfg.search.result.toolLimit
            + '，最多 ' + cfg.search.result.toolLimitMax
            + '（上游一次最多也就返回这么多，取更多没有意义）',
        },
      },
      async execute(args = {}) {
        try {
          const q = String(args.query || '').trim()
          if (!q) return jsonText({ ok: false, error: 'invalid', message: '缺少 query' })
          const ids = []
          if (Array.isArray(args.knowledge_base_ids)) ids.push(...args.knowledge_base_ids)
          if (args.knowledge_base_id) ids.push(args.knowledge_base_id)

          const client = await makeClient()
          // ids 为空 → searchKnowledge 自动展开为全部知识库
          const r = await client.searchKnowledge({ knowledgeBaseIds: ids, query: q })
          return jsonText(searchPayload(r, {
            // 模型显式要 N 条就按 N 给（上限 toolLimitMax，与上游召回数量对齐），
            // 不传则按 toolLimit。之前把上限也设成 toolLimit，模型传 limit:20
            // 会被悄悄夹回 10，参数等于白传。
            limit: args.limit || cfg.search.result.toolLimit,
            maxLimit: cfg.search.result.toolLimitMax,
            snippetLimit: cfg.search.result.snippetLimit,
          }))
        } catch (e) { return fail(e) }
      },
    })

    console.log('[dsh-ucap-kb] agent 工具注册完成')

    // ── 二、系统提示里的「知识库目录」 ───────────────────────
    // 只注册工具不够：模型不知道有这么个库，就不会主动去查。
    // 用 systemPrompt.section 的动态 text（每次组装时同步求值），
    // 后台异步刷新缓存，sync 回调只读缓存。
    const kbCache = { at: 0, text: '', count: 0, loading: false, configured: false, error: '' }
    const promptCfg = cfg.host.prompt
    const KB_PROMPT_TTL = promptCfg.ttlMs

    async function refreshKbPrompt(force) {
      if (kbCache.loading) return
      const now = Date.now()
      if (!force && kbCache.text && now - kbCache.at < KB_PROMPT_TTL) return
      kbCache.loading = true
      try {
        const a = await auth()
        kbCache.configured = !!a
        if (!a) { kbCache.text = ''; kbCache.count = 0; kbCache.at = now; return }
        const client = ucapKb.createClient({
          baseUrl: currentBaseUrl(),
          config: cfg,
          getToken: async () => (await auth()).token,
        })
        const r = await client.listKnowledgeBases({ pageNo: 1, pageSize: promptCfg.pageSize })
        const list = r.knowledgeBases
        if (!list.length) { kbCache.text = ''; kbCache.count = 0; kbCache.at = now; return }
        const shown = list.slice(0, promptCfg.maxShown)
        const lines = shown.map((kb) => '· ' + kb.name + '（id=' + kb.id + '）')
        if (list.length > shown.length) lines.push('· …… 等共 ' + r.total + ' 个')
        kbCache.text = [
          '[开悟知识库] 用户已接入开悟知识库，可以直接查。现有知识库：',
          ...lines,
          '',
          '需要用户的资料、文档、政策文件时，先去这些库里找，不要凭空猜，也不要说"我看不到"：',
          '· 浏览某个库有什么 → ' + tools.listKbFiles + '（knowledge_base_id 用上面的 id）',
          '· 问"资料里怎么说" → ' + tools.searchKnowledge + '（语义检索，返回原文片段）',
          '· 不确定在哪个库 → ' + tools.searchKnowledge + ' 不传 knowledge_base_id，会检索全部知识库',
          '· 不确定有哪些库 → ' + tools.listKnowledgeBases,
          '· 要把本机文件存进某个库 → ' + tools.uploadKbFile + '（file_path 传绝对路径）',
          '· 要读取/下载某个文件的全文 → ' + tools.downloadKbFile + '（file_id + 本机绝对路径 file_path；不要 curl downloadLink）',
          '· 新建知识库 → ' + tools.createKnowledgeBase + '（名称必填）',
          '· 在库里新建文件夹 → ' + tools.createFolder + '（knowledge_base_id + name）',
          '· 删文件/文件夹是破坏性操作，必须先让用户确认（' + tools.deleteKbFile + ' 要求 confirm=true）',
          '· 删知识库同样是破坏性操作（' + tools.deleteKnowledgeBase + ' 要求 confirm=true）',
        ].join('\n')
        kbCache.count = r.total
        kbCache.at = now
        kbCache.error = ''
      } catch (e) {
        kbCache.error = e.message
        // 拉不到就保留旧文本，别把已有目录清空
      } finally {
        kbCache.loading = false
      }
    }

    ctx.effect(() => {
      void refreshKbPrompt(true)
      return () => { kbCache.text = ''; kbCache.at = 0 }
    }, 'dsh-ucap-kb: warm knowledge base catalog')

    ctx.inject(['systemPrompt'], (promptCtx) => {
      promptCtx.effect(() => promptCtx.systemPrompt.section({
        name: promptCfg.sectionName,
        order: promptCfg.order,
        // 同步读缓存；缓存过期时顺带踢一次后台刷新
        text: () => {
          if (!kbCache.text || Date.now() - kbCache.at > KB_PROMPT_TTL) void refreshKbPrompt(false)
          return kbCache.text
        },
      }), 'dsh-ucap-kb: knowledge base catalog section')
      console.log('[dsh-ucap-kb] 系统提示已挂载知识库目录')
    })

    // ── 三、浏览器半用的 HTTP 路由 ──────────────────────────
    function sendJson(res, obj, status) {
      res.writeHead(status || 200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      })
      res.end(JSON.stringify(obj))
    }

    /** 文件名只保留最后一段，并去掉 CR/LF（防 header 注入） */
    function safeBaseName(name) {
      const s = String(name || '').replace(/[\r\n]/g, ' ').trim()
      return (s.split(/[\\/]/).pop() || '').slice(0, 200)
    }

    /** RFC 5987：ASCII 兜底 + filename* 保留中文 */
    function contentDisposition(fileName, mode) {
      const name = safeBaseName(fileName) || 'download'
      const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_')
      const encoded = encodeURIComponent(name).replace(/['()]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())
      return (mode === 'attachment' ? 'attachment' : 'inline')
        + '; filename="' + ascii + '"; filename*=UTF-8\'\'' + encoded
    }

    function escapeHtml(value) {
      return String(value === undefined || value === null ? '' : value).replace(/[&<>"']/g, (c) => ({
        '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
      }[c]))
    }

    /** 内嵌到 <script> 里的 JSON：转义 < 和行分隔符，避免提前闭合标签 */
    function scriptJson(value) {
      return JSON.stringify(value === undefined ? null : value)
        .replace(/</g, '\\u003c')
        .replace(/\u2028/g, '\\u2028')
        .replace(/\u2029/g, '\\u2029')
    }

    function readBody(req, maxBytes) {
      const cap = maxBytes || cfg.http.bodyLimitBytes
      return new Promise((resolve, reject) => {
        let raw = ''
        req.on('data', (c) => {
          raw += c
          if (raw.length > cap) { reject(new Error('请求体太大')); req.destroy() }
        })
        req.on('end', () => {
          if (!raw) return resolve({})
          try { resolve(JSON.parse(raw)) } catch { reject(new Error('请求体不是合法 JSON')) }
        })
        req.on('error', reject)
      })
    }

    /**
     * 读原始二进制 body（上传文件用）。
     * 注意不能用 readBody：那是按字符串拼的，会把 xlsx / pdf 这类二进制文件弄坏。
     */
    function readRawBody(req, maxBytes) {
      const cap = maxBytes || cfg.doc.upload.maxBytes
      return new Promise((resolve, reject) => {
        const chunks = []
        let total = 0
        let done = false
        req.on('data', (c) => {
          if (done) return
          total += c.length
          if (total > cap) {
            done = true
            reject(new Error('文件太大（上限 ' + ucapKb.formatBytes(cap) + '）'))
            req.destroy()
            return
          }
          chunks.push(c)
        })
        req.on('end', () => { if (!done) resolve(Buffer.concat(chunks)) })
        req.on('error', (e) => { if (!done) reject(e) })
      })
    }

    async function statusPayload() {
      const info = await store.describe()
      const baseUrl = currentBaseUrl()
      const payload = {
        ok: true,
        configured: info.configured,
        tokenHint: info.tokenHint,
        baseUrl,
        source: info.source,
        storePath: info.storePath,
        caps: Object.keys(cfg.host.routes).filter((name) => name !== 'config'),
      }
      // 打开面板时就把 token 校验掉：失效的话前端直接进绑定页，
      // 不用等用户点进文件列表/检索才发现 401。
      if (info.configured) {
        try {
          const a = await store.read()
          const client = ucapKb.createClient({ baseUrl, config: cfg, token: a ? a.token : '' })
          await client.listKnowledgeBases({ pageNo: 1, pageSize: 1 })
          payload.tokenValid = true
        } catch (e) {
          if (ucapKb.isAuthError(e)) {
            payload.tokenValid = false
            payload.expired = (e && e.code) === 'auth_expired'
            payload.authMessage = (e && e.message) || String(e)
            payload.needBind = true
          } else {
            // 网络/服务不可达不是 token 的锅，别误判成「要重新绑定」
            payload.tokenValid = null
            payload.statusError = (e && e.message) || String(e)
          }
        }
      }
      return payload
    }

    const PREVIEW_CSP = [
      "default-src 'self' blob: data:",
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:",
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' blob: data:",
      "font-src 'self' data:",
      "connect-src 'self' blob: data:",
      "worker-src 'self' blob:",
      "frame-src 'self' blob:",
    ].join('; ')

    /** 预览页：只负责挂载预览引擎；顶部文件名/返回/下载都交给面板，这里不做第二套工具条 */
    function renderPreviewHtml(opts) {
      const name = escapeHtml(opts.fileName || '文件预览')
      return '<!doctype html>\n'
        + '<html lang="zh-CN"><head><meta charset="utf-8">'
        + '<meta name="viewport" content="width=device-width,initial-scale=1">'
        + '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(PREVIEW_CSP) + '">'
        + '<title>' + name + '</title>'
        + '<style>'
        + 'html,body{margin:0;height:100%;background:#fff;color:#1a1a1a;font:13px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}'
        + 'body{display:flex;flex-direction:column;height:100%}'
        + '#stage{flex:1;min-height:0;overflow:auto;display:flex}'
        + '#stage>*{flex:1;min-height:0}'
        + 'iframe{border:0;width:100%;height:100%}'
        + '.fallback{padding:28px;color:#666;line-height:1.8}'
        + '</style></head><body>'
        + '<div id="stage"></div>'
        + '<script>(function(){'
        + 'var source=' + scriptJson(opts.fileUrl) + ';'
        + 'var fileName=' + scriptJson(opts.fileName || '') + ';'
        + 'var viewerUrl=' + scriptJson(opts.viewerUrl) + ';'
        + 'var stage=document.getElementById("stage");'
        + 'function fail(msg){stage.innerHTML="";var d=document.createElement("div");d.className="fallback";'
        + 'd.textContent=msg+" 可以返回文件列表，从文件行的下载入口用本地应用打开。";stage.appendChild(d)}'
        + 'var ext=String(fileName).split(".").pop().toLowerCase();'
        // PDF 不加载 6MB 的预览引擎，直接交给浏览器原生
        + 'if(ext==="pdf"){var f=document.createElement("iframe");f.src=source;f.title=fileName;stage.appendChild(f);return}'
        + 'function mount(){var V=window.__UCAP_KB_VIEWER__;'
        + 'if(!V||typeof V.createViewer!=="function"){return fail("预览引擎加载失败。")}'
        + 'try{if(V.css){var s=document.createElement("style");s.textContent=V.css;document.head.appendChild(s)}}catch(e){}'
        + 'try{V.createViewer({container:stage,file:source,fileName:fileName,width:"100%",height:"100%",'
        + 'fit:"contain",toolbar:true,theme:"auto",plugins:V.makePlugins(),'
        + 'onUnsupported:function(){fail("这个格式暂时无法内联预览。")},'
        + 'onError:function(){fail("文件渲染失败。")}})}catch(e){fail("文件渲染失败。")}}'
        + 'var sc=document.createElement("script");sc.src=viewerUrl;sc.onload=mount;'
        + 'sc.onerror=function(){fail("预览引擎加载失败。")};document.body.appendChild(sc);'
        + '})();</script></body></html>'
    }

    let viewerBundleCache = null
    function readViewerBundle() {
      if (viewerBundleCache !== null) return viewerBundleCache
      try {
        viewerBundleCache = fs.readFileSync(path.join(__dirname, 'viewer.bundle.js'), 'utf8')
      } catch (e) {
        viewerBundleCache = 'window.__UCAP_KB_VIEWER__=null;'
          + 'console.error("[dsh-ucap-kb] preview bundle missing:",' + scriptJson(e.message) + ');'
      }
      return viewerBundleCache
    }

    /**
     * 说明文档：面板头部的「了解更多」直接展示 README.md 正文。
     * README 随包发布（package.json 的 files 里有），运行期不会变，读一次就缓存。
     */
    let readmeCache = null
    async function readReadme() {
      if (readmeCache !== null) return readmeCache
      const raw = await fs.promises.readFile(path.join(__dirname, '..', 'README.md'), 'utf8')
      // README 里的相对图片（docs/xxx.png）在浏览器里没有同源路径，重写成图片服务路由，
      // 让前端渲染器拿到的 <img> src 能直接命中 /api/ucap-kb/docs/xxx.png。
      const imgBase = cfg.host.routePrefix + '/docs/'
      readmeCache = raw.replace(/!\[([^\]]*)\]\((\.\/)?docs\/([^)\s]+)\)/g, '![$1](' + imgBase + '$3)')
      return readmeCache
    }

    /** 图片 MIME：按扩展名给一个准确的 content-type，让 <img> 正确解码。 */
    function imageContentType(name) {
      const ext = (name.split('.').pop() || '').toLowerCase()
      const map = {
        png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
        webp: 'image/webp', svg: 'image/svg+xml',
      }
      return map[ext] || 'application/octet-stream'
    }

    /** 把上游文件流转发给浏览器；Range/206/Content-Disposition 都原样处理 */    async function pipeDocFile(req, res, url) {
      const id = String(url.searchParams.get('id') || '').trim()
      if (!id) {
        res.writeHead(400, { 'content-type': 'application/json; charset=utf-8' })
        res.end(JSON.stringify({ ok: false, error: 'invalid', message: '缺少文件 id' }))
        return
      }
      const client = await makeClient()
      const upstream = await client.openDocFile(id, {
        range: req.headers.range,
        ifRange: req.headers['if-range'],
      })

      const mode = url.searchParams.get('mode') === 'attachment' ? 'attachment' : 'inline'
      const fileName = safeBaseName(url.searchParams.get('name'))
      let contentType = upstream.headers['content-type'] || ''
      // 上游常把文件统一标成 octet-stream；按扩展名补一个更准确的值，PDF 才能在浏览器里直接看
      if (!contentType || /^application\/octet-stream/i.test(contentType)) {
        contentType = ucapKb.guessContentType(fileName)
      }
      // 即便上游把上传的 HTML 当页面返回，也绝不按 text/html 内联（同源 XSS）
      if (/^text\/html|^application\/xhtml/i.test(contentType)) contentType = 'text/plain; charset=utf-8'

      const headers = {
        'content-type': contentType,
        'content-disposition': contentDisposition(fileName || id, mode),
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
      }
      for (const key of ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified']) {
        if (upstream.headers[key] !== undefined) headers[key] = upstream.headers[key]
      }

      res.writeHead(upstream.statusCode, headers)
      await new Promise((resolve) => {
        let done = false
        const finish = () => { if (!done) { done = true; resolve() } }
        req.on('close', () => { try { upstream.stream.destroy() } catch { /* 已结束 */ } })
        upstream.stream.on('error', () => { try { res.destroy() } catch { /* 已断开 */ } ; finish() })
        res.on('close', finish)
        res.on('finish', finish)
        upstream.stream.pipe(res)
      })
    }

    const routes = {
      // 浏览器半启动时拉取：只下发客户端需要的路径与行为参数，不含 token。
      config: async () => ({
        ok: true,
        client: {
          routes: {
            status: routePath('status'),
            auth: routePath('auth'),
            logout: routePath('logout'),
            kbs: routePath('kbs'),
            docs: routePath('docs'),
            quota: routePath('quota'),
            progress: routePath('progress'),
            file: routePath('file'),
            preview: routePath('preview'),
            viewer: routePath('viewer'),
            delete: routePath('delete'),
            kbAdd: routePath('kbAdd'),
            kbEdit: routePath('kbEdit'),
            kbDelete: routePath('kbDelete'),
            docMove: routePath('docMove'),
            docRename: routePath('docRename'),
            folderTree: routePath('folderTree'),
            folderAdd: routePath('folderAdd'),
            upload: routePath('upload'),
            search: routePath('search'),
            test: routePath('test'),
            readme: routePath('readme'),
          },
          // 授权页地址：生产默认值，内网环境由 profile 覆盖；只配一半时下发空串（面板置灰）
          auth: { authorizeUrl: currentAuthorizeUrl() },
          poll: cfg.client.poll,
          paging: cfg.client.paging,
          docStatusMeta: cfg.client.docStatusMeta,
          // 上传白名单/限额只定义一份，浏览器和宿主共用
          upload: {
            allowedExtensions: cfg.doc.upload.allowedExtensions,
            sizeLimits: cfg.doc.upload.sizeLimits,
            maxBytes: cfg.doc.upload.maxBytes,
          },
          preview: {
            enabled: cfg.preview.enabled !== false,
            viewerVersion: cfg.preview.viewerVersion,
            extensions: Array.isArray(cfg.preview.extensions) && cfg.preview.extensions.length
              ? cfg.preview.extensions
              : cfg.doc.upload.allowedExtensions,
          },
        },
      }),

      status: async () => statusPayload(),

      // 保存 API Key（并顺手验证一次：验证不过就不落盘）
      // 面板只需要用户填 key；服务地址沿用已保存的 / 配置里的。
      auth: async (req) => {
        const body = await readBody(req)
        const token = String((body && body.token) || '').trim()
        const baseUrl = currentBaseUrl()
        if (!token) return { ok: false, error: 'invalid', message: 'API Key 不能为空' }
        try {
          const probe = ucapKb.createClient({ baseUrl, token, config: cfg })
          const r = await probe.listKnowledgeBases({ pageNo: 1, pageSize: 1 })
          await store.save({ token })
          void refreshKbPrompt(true)
          console.log('[dsh-ucap-kb] 已保存 API Key（' + maskToken(token) + '）')
          return {
            ok: true,
            configured: true,
            tokenHint: maskToken(token),
            baseUrl,
            knowledgeBaseTotal: r.total,
          }
        } catch (e) {
          const expired = (e && e.code) === 'auth_expired'
          return {
            ok: false,
            error: (e && e.code) || 'unknown',
            message: (e && e.message) || String(e),
            ...(ucapKb.isAuthError(e)
              ? {
                needToken: true,
                needBind: true,
                expired,
                hint: (expired ? 'API Key 已过期。' : 'API Key 无效。')
                  + '请重新在开悟 AI 助手页面申请 API Key 后粘贴保存。',
              }
              : {}),
            // 后端还没就绪时，用户会一直看到「无效」，分不清是自己贴错还是环境没开
            notReady: true,
          }
        }
      },

      logout: async () => {
        const removed = await store.clear()
        void refreshKbPrompt(true)
        return { ok: true, removed, configured: false }
      },

      kbs: async (_req, url) => {
        const client = await makeClient()
        const r = await client.listKnowledgeBases({
          pageNo: Number(url.searchParams.get('pageNo')) || 1,
          pageSize: Number(url.searchParams.get('pageSize')) || cfg.knowledgeBase.list.pageSize,
          name: url.searchParams.get('name') || '',
        })
        return { ok: true, ...r }
      },

      // 新增知识库：body { name, description }
      kbAdd: async (req) => {
        const body = await readBody(req)
        const name = String((body && body.name) || '').trim()
        if (!name) return { ok: false, error: 'invalid', message: '缺少知识库名称' }
        const client = await makeClient()
        const kb = await client.addKnowledgeBase({
          name,
          description: (body && body.description) || '',
        })
        void refreshKbPrompt(true)
        console.log('[dsh-ucap-kb] 已新增知识库', name)
        return { ok: true, knowledgeBase: kb }
      },

      // 修改知识库：body { id, name, description }
      kbEdit: async (req) => {
        const body = await readBody(req)
        const id = String((body && body.id) || '').trim()
        if (!id) return { ok: false, error: 'invalid', message: '缺少知识库 id' }
        const name = String((body && body.name) || '').trim()
        if (!name) return { ok: false, error: 'invalid', message: '缺少知识库名称' }
        const client = await makeClient()
        const result = await client.editKnowledgeBase({
          id,
          name,
          description: (body && body.description) || '',
        })
        void refreshKbPrompt(true)
        console.log('[dsh-ucap-kb] 已修改知识库', id, name)
        return { ok: true, result }
      },

      // 删除知识库：body { id }，不可恢复
      kbDelete: async (req) => {
        const body = await readBody(req)
        const id = String((body && body.id) || '').trim()
        if (!id) return { ok: false, error: 'invalid', message: '缺少要删除的知识库 id' }
        const client = await makeClient()
        const result = await client.deleteKnowledgeBase(id)
        void refreshKbPrompt(true)
        console.log('[dsh-ucap-kb] 已删除知识库', id)
        return { ok: true, deletedId: id, result }
      },

      // 新增文件夹：body { kbId, name, parentId }
      folderAdd: async (req) => {
        const body = await readBody(req)
        const kbId = String((body && body.kbId) || '').trim()
        if (!kbId) return { ok: false, error: 'invalid', message: '缺少 kbId' }
        const name = String((body && body.name) || '').trim()
        if (!name) return { ok: false, error: 'invalid', message: '缺少文件夹名称' }
        const client = await makeClient()
        const folder = await client.addFolder({
          kbId,
          name,
          parentId: body && body.parentId !== undefined && body.parentId !== null ? String(body.parentId) : '0',
        })
        console.log('[dsh-ucap-kb] 已新增文件夹', name, '→ kb', kbId)
        return { ok: true, folder }
      },

      docs: async (_req, url) => {
        const kbId = url.searchParams.get('kbId')
        if (!kbId) return { ok: false, error: 'invalid', message: '缺少 kbId' }
        const client = await makeClient()
        const r = await client.listKnowledgeBaseDocs({
          kbId,
          parentId: url.searchParams.get('parentId') || '0',
          pageNo: Number(url.searchParams.get('pageNo')) || 1,
          pageSize: Number(url.searchParams.get('pageSize')) || cfg.doc.list.routePageSize,
          name: url.searchParams.get('name') || '',
          // '' / null = 不过滤；0 未处理 / 1 处理中 / 2 处理完成 / -3 处理失败
          status: url.searchParams.get('status') === null ? '' : url.searchParams.get('status'),
        })
        return {
          ok: true,
          total: r.total,
          items: r.items.map((d) => ({ ...d, statusLabel: statusLabel(d.status, docStatus) })),
        }
      },

      // 套餐配额：知识库数 / 文件数 / 已用容量。上传前先查，能提前拦住「文件数已满」的一整批上传。
      quota: async () => {
        const client = await makeClient()
        const q = await client.getQuota()
        return Object.assign({ ok: true }, q, {
          fileTotalSizeText: ucapKb.formatBytes(q.fileTotalSize),
          fileMaxTotalSizeText: ucapKb.formatBytes(q.fileMaxTotalSize),
        })
      },

      // 移动文件/文件夹：body { id, parentId }
      docMove: async (req) => {
        const body = await readBody(req)
        const id = String((body && body.id) || '').trim()
        if (!id) return { ok: false, error: 'invalid', message: '缺少文件 id' }
        const client = await makeClient()
        const result = await client.moveDoc({
          id,
          parentId: body && body.parentId !== undefined && body.parentId !== null ? String(body.parentId) : '0',
        })
        console.log('[dsh-ucap-kb] 已移动文件', id, '→ parent', body && body.parentId)
        return { ok: true, result }
      },

      // 重命名文件夹：body { id, name }
      docRename: async (req) => {
        const body = await readBody(req)
        const id = String((body && body.id) || '').trim()
        const name = String((body && body.name) || '').trim()
        if (!id) return { ok: false, error: 'invalid', message: '缺少文件 id' }
        if (!name) return { ok: false, error: 'invalid', message: '名称不能为空' }
        const client = await makeClient()
        const result = await client.renameDoc({ id, name })
        console.log('[dsh-ucap-kb] 已重命名', id, '→', name)
        return { ok: true, result }
      },

      // 文件夹树（移动时选目标目录）：?kbId=
      folderTree: async (_req, url) => {
        const kbId = String(url.searchParams.get('kbId') || '').trim()
        if (!kbId) return { ok: false, error: 'invalid', message: '缺少 kbId' }
        const client = await makeClient()
        const tree = await client.listFolderTree(kbId)
        return { ok: true, tree }
      },

      // 批量查入库进度（只给未处理/处理中的文件用）
      progress: async (_req, url) => {
        const ids = String(url.searchParams.get('ids') || '').split(',').map((s) => s.trim()).filter(Boolean)
        if (!ids.length) return { ok: true, items: [] }
        const client = await makeClient()
        const items = await client.listDocStatus(ids)
        return { ok: true, items: items.map((x) => ({ ...x, statusLabel: statusLabel(x.status, docStatus) })) }
      },

      // 文件下载 / 内联预览：x-api-key 只在宿主侧使用，不暴露给浏览器
      file: async (req, _url, res) => {
        await pipeDocFile(req, res, _url)
      },

      // 预览页（iframe 挂载）
      preview: async (_req, url, res) => {
        const id = String(url.searchParams.get('id') || '').trim()
        if (!id) {
          res.writeHead(400, { 'content-type': 'text/html; charset=utf-8' })
          res.end('<!doctype html><meta charset="utf-8"><p>缺少文件 id</p>')
          return
        }
        const fileName = safeBaseName(url.searchParams.get('name')) || id
        const fileUrl = routePath('file') + '?' + new URLSearchParams({ id, name: fileName, mode: 'inline' }).toString()
        const viewerUrl = routePath('viewer') + '?v=' + encodeURIComponent(cfg.preview.viewerVersion || '1')
        const html = renderPreviewHtml({ fileName, fileUrl, viewerUrl })
        res.writeHead(200, {
          'content-type': 'text/html; charset=utf-8',
          'cache-control': 'no-store',
          'content-security-policy': PREVIEW_CSP,
          'x-content-type-options': 'nosniff',
        })
        res.end(html)
      },

      // 预览引擎（构建产物）：按需加载，带长缓存
      viewer: async (_req, _url, res) => {
        const js = readViewerBundle()
        res.writeHead(200, {
          'content-type': 'application/javascript; charset=utf-8',
          'cache-control': 'public, max-age=31536000, immutable',
          'x-content-type-options': 'nosniff',
        })
        res.end(js)
      },

      delete: async (req) => {
        const body = await readBody(req)
        const id = String((body && body.id) || '').trim()
        if (!id) return { ok: false, error: 'invalid', message: '缺少要删除的文件/文件夹 id' }
        const client = await makeClient()
        const result = await client.deleteDoc(id)
        // 删掉后本地配额也减一，紧接着上传时前置检查才不会误判「已满」
        bumpQuotaCache(-1, 0)
        console.log('[dsh-ucap-kb] 已删除文件/文件夹', id)
        return { ok: true, deletedId: id, result }
      },

      /**
       * 上传文件到知识库。
       * 浏览器把文件原始字节放在 body 里（不套 multipart，省一层解析），
       * 文件名走 x-file-name 头（encodeURIComponent，避免中文/空格被 header 编码搞坏），
       * 目标库和父目录走 query：?kbId=xxx&parentId=0。
       * Host 侧再按开悟的两步流程：uploadCorpus → kbdoc/addBatch。
       */
      upload: async (req, url) => {
        const kbId = String(url.searchParams.get('kbId') || '').trim()
        if (!kbId) return { ok: false, error: 'invalid', message: '缺少 kbId' }
        const parentId = String(url.searchParams.get('parentId') || '0')
        const rawName = String(req.headers['x-file-name'] || '')
        let fileName = rawName
        try { fileName = decodeURIComponent(rawName) } catch { /* 没编码过就用原样 */ }
        fileName = fileName.trim()
        if (!fileName) return { ok: false, error: 'invalid', message: '缺少文件名（x-file-name 头）' }

        // 类型白名单 + 分类型上限：先按 Content-Length 拦一次，读完再按真实字节数拦一次
        const declared = Number(req.headers['content-length'])
        const pre = ucapKb.checkUploadFile(fileName, Number.isFinite(declared) && declared >= 0 ? declared : null)
        if (!pre.ok) return { ok: false, error: pre.code, message: pre.message }

        // 配额前置检查：已满就别把文件传到文件服务了，省掉一次白传。
        // 后台拦截器只在 addBatch 才拒，那时文件已经落盘；虽然有 deleteUploadFile 兜底补偿删除，
        // 但「先传再删」毕竟浪费带宽和一次请求，能提前拦住就提前拦。
        try {
          const q = await getQuotaCached()
          // 无配额（state=UNLIMITED）：放行，哪怕缓存里残留了旧的 fileFull 也不拦。
          // 上限为 -1 时「已满」本身没有意义，宁可不拦也不能把整个上传堵死。
          const unlimited = q.unlimited === true || String(q.state || '').toUpperCase() === 'UNLIMITED'
          if (!unlimited && (q.fileFull || q.sizeFull)) {
            // 不读 body 就直接返回时，浏览器那头还在往管道里写，容易被当成连接重置。
            // 先丢弃剩余请求体，保证这条错误能正常回到前端。
            try { req.resume() } catch { /* 已结束就算了 */ }
            return {
              ok: false,
              error: 'quota_full',
              message: q.fileFull
                ? '知识库文件数已达上限（' + q.fileCount + '/' + q.fileMaxCount + '）'
                : '知识库容量已达上限（' + ucapKb.formatBytes(q.fileTotalSize) + '/' + ucapKb.formatBytes(q.fileMaxTotalSize) + '）',
              quota: q,
            }
          }
        } catch { /* 配额接口不可用时放行，由 addBatch 兜底 */ }

        let body
        try {
          body = await readRawBody(req, pre.limit)
        } catch (e) {
          return {
            ok: false,
            error: 'too_large',
            message: '文件太大：' + fileName + ' 超过上限 ' + ucapKb.formatBytes(pre.limit),
          }
        }
        if (!body || !body.length) return { ok: false, error: 'invalid', message: '文件内容为空：' + fileName }
        const after = ucapKb.checkUploadFile(fileName, body.length)
        if (!after.ok) return { ok: false, error: after.code, message: after.message }

        const client = await makeClient()
        let r
        try {
          r = await client.uploadDocument({
            kbId,
            fileName,
            parentId,
            data: body,
            contentType: String(req.headers['content-type'] || '') || undefined,
          })
        } catch (e) {
          // addBatch 被拦截器拒（最典型就是超限）：uploadDocument 已按 cacheKey 补偿删除了临时文件。
          // 转成 quota_full 让客户端明确「整库级拒绝」，立即停止后续文件，别再一个个白传。
          if (e && e.quotaFull) {
            return {
              ok: false,
              error: 'quota_full',
              message: (e && e.message) || '知识库配额已达上限',
              cleaned: !!(e.cleanup && e.cleanup.ok),
            }
          }
          throw e
        }
        // 本地把配额计数加上，下一个文件的前置检查才不会滞后
        bumpQuotaCache(1, r.size || 0)
        console.log('[dsh-ucap-kb] 已上传语料', fileName, r.sizeText || '', '→ kb', kbId)
        return {
          ok: true,
          id: r.doc ? r.doc.id : null,
          name: r.fileName,
          parentId: r.parentId,
          size: r.size,
          sizeText: r.sizeText,
          statusLabel: statusLabel(r.doc ? r.doc.status : 0, docStatus),
          status: r.doc ? r.doc.status : 0,
          downloadLink: r.downloadLink,
        }
      },

      /**
       * 语义检索：面板的「语义搜索测试」走这里（agent 走进程内工具，不经过 HTTP）。
       *
       * 一次请求搞定：没选库 → 不传 kbIds，服务端自行解析「全部知识库」；
       * 选了多个库 → 把 ID 整批放进 vars.knowledges，同样只发一次。
       * 面板承诺「有多少显示多少、不分页」，所以不传 limit（不截断）。
       *
       * 片段来源库：检索返回的每个分片自带 projectId / projectName（见 normalizeChunk），
       * 直接用它标「来源知识库」；只选了一个库时即便分片没带也直接标它；
       * 多库/全部且分片真没带标识时不猜，宁可只显示文件名。
       */
      search: async (req) => {
        const body = await readBody(req)
        const query = String((body && body.query) || '').trim()
        if (!query) return { ok: false, error: 'invalid', message: '缺少检索问题' }
        // kbIds 为空 = 面板没勾选任何库 = 检索全部知识库（由 client.searchKnowledge 解析）
        const ids = Array.isArray(body && body.kbIds) ? body.kbIds.filter(Boolean).map(String) : []
        const client = await makeClient()
        const r = await client.searchKnowledge({ knowledgeBaseIds: ids, query })

        const nameById = new Map(r.knowledgeBases.map((kb) => [String(kb.id), kb.name || '']))
        const single = r.knowledgeBases.length === 1 ? r.knowledgeBases[0] : null
        const chunks = r.chunks.map((c) => {
          if (c.kbId) return { ...c, kbName: c.kbName || nameById.get(String(c.kbId)) || '' }
          // 只选了一个库时来源是确定的；多库/全部且上游没返回标识就留空，不瞎猜
          return single ? { ...c, kbId: String(single.id), kbName: single.name || '' } : c
        })

        return searchPayload({
          query,
          scope: r.scope,
          knowledgeBases: r.knowledgeBases,
          chunks,
          skippedKnowledgeBaseIds: r.skippedKnowledgeBaseIds,
        }, { snippetLimit: cfg.search.result.panelSnippetLimit })
      },

      test: async (req) => {
        const body = await readBody(req)
        const token = String((body && body.token) || '').trim()
        const baseUrl = currentBaseUrl()
        if (!token) return { ok: false, error: 'invalid', message: 'API Key 不能为空' }
        try {
          const probe = ucapKb.createClient({ baseUrl, token, config: cfg })
          const r = await probe.listKnowledgeBases({ pageNo: 1, pageSize: 1 })
          return { ok: true, baseUrl, knowledgeBaseTotal: r.total }
        } catch (e) {
          return { ok: false, error: (e && e.code) || 'unknown', message: (e && e.message) || String(e) }
        }
      },

      // 面板头部「了解更多」：把随包发布的 README 正文交给前端渲染，
      // 不在客户端硬编码一份，说明文档只有 README 这一个来源。
      readme: async () => {
        try {
          return { ok: true, markdown: await readReadme() }
        } catch (e) {
          return { ok: false, error: 'readme_unavailable', message: (e && e.message) || String(e) }
        }
      },
    }

    const servedRoutes = {}
    for (const [action, handler] of Object.entries(routes)) {
      servedRoutes[routePath(action)] = handler
    }

    ctx.inject(['webServer'], (webCtx) => {
      webCtx.effect(() => webCtx.webServer.register({
        kind: 'prefix',
        path: cfg.host.routePrefix,
        handler: async (req, res) => {
          let url
          try { url = new URL(req.url || '/', 'http://x') } catch { return sendJson(res, { ok: false, error: 'bad_url' }, 400) }

          // README 配图：/api/ucap-kb/docs/xxx.png 直接返回包内 docs/ 目录的静态图片。
          const imgPrefix = cfg.host.routePrefix + '/docs/'
          if (url.pathname.startsWith(imgPrefix)) {
            const name = safeBaseName(url.pathname.slice(imgPrefix.length))
            if (!name || !/^[a-z0-9._-]+$/i.test(name)) {
              return sendJson(res, { ok: false, error: 'bad_name', message: '非法图片名' }, 400)
            }
            const filePath = path.join(__dirname, '..', 'docs', name)
            try {
              const buf = await fs.promises.readFile(filePath)
              res.writeHead(200, {
                'content-type': imageContentType(name),
                'cache-control': 'public, max-age=86400',
              })
              return res.end(buf)
            } catch {
              return sendJson(res, { ok: false, error: 'not_found', message: '图片不存在' }, 404)
            }
          }

          const handler = servedRoutes[url.pathname]
          if (!handler) {
            return sendJson(res, {
              ok: false,
              error: 'unknown_action',
              message: '接口不存在（' + url.pathname + '）。插件更新后需要重启 DSH 才会生效。',
            }, 404)
          }
          try {
            const result = await handler(req, url, res)
            // file / preview / viewer 直接写 res（二进制或 HTML），不能再套 JSON
            if (res.writableEnded || res.headersSent) return
            return sendJson(res, result, 200)
          } catch (e) {
            if (res.writableEnded || res.headersSent) {
              try { res.destroy() } catch { /* 已经断开 */ }
              return
            }
            if (ucapKb.isAuthError(e)) {
              // token 过期/无效：让面板弹「重新绑定开悟账号」
              const expired = (e && e.code) === 'auth_expired'
              return sendJson(res, {
                ok: false,
                error: (e && e.code) || 'auth',
                expired,
                message: (e && e.message) || String(e),
                needToken: true,
                needBind: true,
                hint: (expired ? 'API Key 已过期，需要重新绑定开悟知识库。' : 'API Key 无效，需要重新绑定开悟知识库。')
                  + ucapKb.AUTH_REBIND_HINT,
              })
            }
            console.warn('[dsh-ucap-kb] 路由处理失败：', e && e.message)
            return sendJson(res, { ok: false, error: (e && e.code) || 'unknown', message: (e && e.message) || String(e) })
          }
        },
      }), 'dsh-ucap-kb: ' + cfg.host.routePrefix + ' routes')
      console.log('[dsh-ucap-kb] HTTP 路由已注册：' + cfg.host.routePrefix + '/{' + Object.keys(routes).join(',') + '}')
    })

    ctx.effect(() => () => {
      console.log('[dsh-ucap-kb] 插件卸载')
    })
  },
}

// DSH 通过 Config 生成配置 schema；解析不到 schemastery 时不注册（插件功能不受影响）。
if (Config) plugin.Config = Config

module.exports = plugin
// 单测用：不启动插件也能验证配额缓存的加减规则（-1 = 不限）
plugin.__applyQuotaDelta = applyQuotaDelta