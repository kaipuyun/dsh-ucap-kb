/**
 * 开悟（Kaiwu）知识库 API 客户端。
 *
 * 只依赖 Node 内置模块，Host 侧直接可用。
 *
 * 已验证的接口契约：
 *   · 认证头：x-api-key（X-Sign / X-TIMESTAMP 不是必需的）
 *   · 统一响应：{ success, code, message, result, timestamp }
 *   · 知识库列表：GET /api/v1/kb/list?pageNo&pageSize&column&order
 *                 name 是「裸词模糊匹配」（name=多库 能命中，name=*多库* 反而 0 条）
 *   · 新增知识库：POST /api/v1/kb/add
 *   · 删除知识库：DELETE /api/v1/kb/delete?id=
 *   · 文件列表：  GET /api/v1/kbdoc/list?kbId&parentId&pageNo&pageSize&column&order&name&status
 *                 name 是「平台自己的通配符匹配」，必须 name=*关键词*；传裸词 0 条
 *   · 新增文件夹：POST /api/v1/kbdoc/add?kbId=（body: { name, type:1, parentId }）
 *   · 文件删除：  DELETE /api/v1/kbdoc/delete?id=（文件、文件夹共用）
 *   · 移动文件：  POST /api/v1/kbdoc/move（body: { ids: [id], targetParentId }，只支持文件）
 *   · 重命名：    PUT /api/v1/kbdoc/rename（body: { id, name }）
 *   · 知识库检索：POST /api/v1/model/chatForSearch（普通 JSON，非 SSE）
 *
 * 检索报文里的 vars.knowledges 是**助手知识库 ID（kb.id）字符串数组**：
 *   · 选中库时传 ["id1", "id2"]；
 *   · 检索全部知识库时不传 vars，由服务端自行解析当前用户的全部可见知识库。
 *
 * 鉴权：x-api-key。过期时服务端返回 HTTP 401 +
 * `{"success":true,"code":401,"message":"Token失效，请重新登录!"}`，
 * 客户端统一归类为 auth_expired / auth_invalid，由上层提示「重新绑定开悟账号」。
 */

const fs = require('fs')
const http = require('http')
const https = require('https')
const { loadConfig } = require('./config')

let deleteUploadFileDisabled = false

class UcapKbError extends Error {
  constructor(message, code, detail) {
    super(message)
    this.name = 'UcapKbError'
    this.code = code || 'unknown'
    this.detail = detail
  }
}

/** 鉴权类错误里最常要引导用户做的一件事：重新绑定开悟账号 */
const AUTH_REBIND_HINT = '请在 DSH 侧边栏「开悟知识库」面板点「解除绑定」后，'
  + '重新到开悟 AI 助手的「API 密钥」页面申请 API Key 再粘贴保存。'

/**
 * 把服务端的鉴权报错归类，便于上层给出「过期」还是「无效」的文案。
 *   · 过期：Token失效，请重新登录! / token 过期 / expired
 *   · 非法：token非法无效!
 */
function authCodeFromMessage(message) {
  const msg = String(message || '')
  if (/过期|失效|超时|expired|重新登录|重新登陆/i.test(msg)) return 'auth_expired'
  return 'auth_invalid'
}

/**
 * 403 有两种完全不同的含义，不能混为一谈：
 *   · 「该接口不允许通过 API Key 访问」→ 是**权限策略**，key 本身是好的，
 *     让用户去重新绑定只会白折腾（上传接口 /sys/common/uploadCorpus 就是这种）
 *   · 「Token失效 / token非法无效」→ 才真的是 key 的问题
 */
function isForbiddenMessage(message) {
  return /不允许通过\s*API\s*Key|无权限|没有权限|禁止访问|forbidden|not\s*allowed/i
    .test(String(message || ''))
}

function isAuthError(e) {
  return !!e && (e.code === 'auth' || e.code === 'auth_expired' || e.code === 'auth_invalid'
    || e.code === 'unauthorized' || e.status === 401)
}

/** 去掉尾部斜杠，补默认协议 */
function normalizeBaseUrl(raw) {
  let base = String(raw || '').trim()
  if (!base) return ''
  if (!/^https?:\/\//i.test(base)) base = 'http://' + base
  return base.replace(/\/+$/, '')
}

/**
 * 发一个 HTTP 请求，把完整响应体读成字符串。
 * 开悟这套接口的响应体量都很小，整包读完再解析最简单。
 */
function rawRequest(baseUrl, path, options = {}) {
  return new Promise((resolve, reject) => {
    let url
    try {
      url = new URL(baseUrl + path)
    } catch (e) {
      return reject(new UcapKbError('服务地址不合法：' + baseUrl, 'invalid_base_url'))
    }
    const lib = url.protocol === 'https:' ? https : http
    // 上传语料是 multipart 二进制，不能走 String()（会破坏非 UTF-8 内容），
    // 所以 Buffer 原样发；其它情况仍然按 JSON 文本处理。
    const body = options.body === undefined || options.body === null
      ? null
      : (Buffer.isBuffer(options.body) ? options.body : Buffer.from(String(options.body), 'utf8'))
    const headers = Object.assign({ Accept: 'application/json, text/plain, */*' }, options.headers)
    if (body) {
      // 调用方显式给了 Content-Type（例如 multipart 的 boundary）就不要覆盖
      if (!headers['Content-Type'] && !headers['content-type']) {
        headers['Content-Type'] = 'application/json; charset=utf-8'
      }
      headers['Content-Length'] = body.length
    }

    const timeoutMs = options.timeoutMs || loadConfig().http.defaultTimeoutMs
    const req = lib.request(url, {
      method: options.method || 'GET',
      headers,
      // 内网常见自签证书；开悟服务也常以 https + 自签形式部署
      rejectUnauthorized: false,
      timeout: timeoutMs,
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8')
        if (res.statusCode === 401 || res.statusCode === 403) {
          // 服务端会带一句具体原因，比如：
          //   {"success":true,"code":401,"message":"Token失效，请重新登录!"}
          //   {"success":true,"code":401,"message":"token非法无效!"}
          //   {"success":false,"code":403,"message":"该接口不允许通过 API Key 访问"}
          // 把原话带出去，上层才能区分「过期」「填错了」「这个接口压根不开放」。
          let msg = ''
          try {
            const payload = JSON.parse(text)
            msg = (payload && payload.message) || ''
          } catch { /* 非 JSON（如网关 HTML）就忽略 */ }
          if (res.statusCode === 403 && isForbiddenMessage(msg)) {
            const err = new UcapKbError((msg || '该接口无权限') + '（HTTP 403）', 'forbidden', text.slice(0, 400))
            err.status = res.statusCode
            return reject(err)
          }
          const err = new UcapKbError(
            (msg || 'x-api-key 无效或已过期') + '（HTTP ' + res.statusCode + '）',
            authCodeFromMessage(msg),
            text.slice(0, 400),
          )
          err.status = res.statusCode
          return reject(err)
        }
        if (res.statusCode >= 400) {
          const err = new UcapKbError('开悟接口返回 HTTP ' + res.statusCode, 'http_' + res.statusCode, text.slice(0, 400))
          err.status = res.statusCode
          return reject(err)
        }
        resolve({ status: res.statusCode, headers: res.headers, text })
      })
    })
    req.on('timeout', () => req.destroy(new UcapKbError('请求开悟超时（' + timeoutMs + 'ms）', 'timeout')))
    req.on('error', (e) => {
      if (e instanceof UcapKbError) return reject(e)
      const hint = /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT/.test(String(e.code)) 
        ? '连不上开悟服务，请确认服务地址、网络（内网/VPN）是否可达' 
        : e.message
      reject(new UcapKbError(hint, 'network', e.code))
    })
    if (body) req.write(body)
    req.end()
  })
}

/**
 * 发一个「响应体不解码」的请求，用于文件下载。
 *
 * 和 rawRequest 的区别：
 *   · 2xx 时不读 body，直接把 IncomingMessage 交给调用方（可 pipe、可转发 Range）；
 *   · 4xx/5xx 时才把 body 读成文本来解析错误信息。
 */
function requestStream(baseUrl, path, options = {}) {
  return new Promise((resolve, reject) => {
    let url
    try {
      url = new URL(baseUrl + path)
    } catch (e) {
      return reject(new UcapKbError('服务地址不合法：' + baseUrl, 'invalid_base_url'))
    }
    const lib = url.protocol === 'https:' ? https : http
    const headers = Object.assign({ Accept: '*/*' }, options.headers)
    if (options.token && options.tokenHeader) headers[options.tokenHeader] = options.token
    const timeoutMs = options.timeoutMs || loadConfig().http.defaultTimeoutMs

    const req = lib.request(url, {
      method: options.method || 'GET',
      headers,
      rejectUnauthorized: false,
      timeout: timeoutMs,
    }, (res) => {
      const code = res.statusCode
      if (code === 401 || code === 403) {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          let msg = ''
          try { msg = (JSON.parse(text) || {}).message || '' } catch { /* 网关 HTML */ }
          if (code === 403 && isForbiddenMessage(msg)) {
            const err = new UcapKbError((msg || '该接口无权限') + '（HTTP 403）', 'forbidden', text.slice(0, 400))
            err.status = code
            reject(err)
            return
          }
          const err = new UcapKbError(
            (msg || 'x-api-key 无效或已过期') + '（HTTP ' + code + '）',
            authCodeFromMessage(msg),
            text.slice(0, 400),
          )
          err.status = code
          reject(err)
        })
        return
      }
      if (code >= 400) {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8')
          const err = new UcapKbError('开悟接口返回 HTTP ' + code, 'http_' + code, text.slice(0, 400))
          err.status = code
          reject(err)
        })
        return
      }
      resolve({ statusCode: code, headers: res.headers, stream: res })
    })
    req.on('timeout', () => req.destroy(new UcapKbError('请求开悟超时（' + timeoutMs + 'ms）', 'timeout')))
    req.on('error', (e) => {
      if (e instanceof UcapKbError) return reject(e)
      const hint = /ECONNREFUSED|ENOTFOUND|EHOSTUNREACH|ETIMEDOUT/.test(String(e.code))
        ? '连不上开悟服务，请确认服务地址、网络（内网/VPN）是否可达'
        : e.message
      reject(new UcapKbError(hint, 'network', e.code))
    })
    req.end()
  })
}

/**
 * 把上游文件流写成本地文件（流式，不整文件进内存）。
 * 返回写入字节数；中途出错会销毁两端并删除半截文件，避免留下坏文件。
 */
function streamToFile(stream, destPath) {
  return new Promise((resolve, reject) => {
    let size = 0
    let settled = false
    const out = fs.createWriteStream(destPath)
    const cleanup = () => { try { fs.unlink(destPath, () => {}) } catch { /* 忽略 */ } }
    const fail = (e) => {
      if (settled) return
      settled = true
      try { stream.destroy() } catch { /* 已结束 */ }
      out.destroy()
      cleanup()
      reject(e)
    }
    stream.on('data', (c) => { size += c.length })
    stream.on('error', fail)
    out.on('error', fail)
    out.on('finish', () => {
      if (settled) return
      settled = true
      resolve(size)
    })
    stream.pipe(out)
  })
}

/** JSON 接口调用：校验 success/code，返回 result */
async function apiRequest(baseUrl, token, path, options = {}, tokenHeader = 'x-api-key') {
  const headers = Object.assign({}, options.headers)
  if (token) headers[tokenHeader] = token
  const r = await rawRequest(baseUrl, path, Object.assign({}, options, { headers }))
  let payload
  try {
    payload = JSON.parse(r.text)
  } catch {
    throw new UcapKbError('开悟返回的不是 JSON：' + r.text.slice(0, 200), 'bad_payload')
  }
  if (payload && payload.success === false) {
    const msg = payload.message || ('接口返回 code=' + payload.code)
    const numericCode = Number(payload.code)
    // 开悟有时 HTTP 200、但 body 里 code=401 表示 token 失效
    const isAuth = numericCode === 401 || numericCode === 403
      || /token|登录|登陆|鉴权|未授权|认证|失效|过期/i.test(msg)
    if (isAuth) {
      throw new UcapKbError(msg, authCodeFromMessage(msg), payload.code)
    }
    throw new UcapKbError(msg, 'api', payload.code)
  }
  return payload ? payload.result : null
}

function qs(params) {
  const sp = new URLSearchParams()
  for (const [k, v] of Object.entries(params || {})) {
    if (v === undefined || v === null) continue
    sp.set(k, String(v))
  }
  const s = sp.toString()
  return s ? '?' + s : ''
}

/**
 * 文件列表的 name 过滤要补通配符。
 *
 * 实测（2026-11-17，KB 2122167041704177666，172 个文件）：
 *   name=冠盛     → total 0
 *   name=*冠盛*   → total 1（冠盛二期新需求实现方案.md）
 *   name=%冠盛%   → total 0
 * 即 kbdoc/list 用的是平台自己的通配符语法（`*`），不是 SQL 的 `%`。
 *
 * 注意 kb/list 恰好相反：它是裸词模糊匹配，传 `*多库*` 会 0 条。
 * 所以只有文件列表走这里，知识库列表保持原样。
 */
function wildcardName(name) {
  const raw = String(name === undefined || name === null ? '' : name).trim()
  if (!raw) return ''
  if (raw.includes('*')) return raw
  return '*' + raw + '*'
}

/**
 * 文件大小统一成字节数。
 *
 * 实测同一个 fileSize 字段会以两种类型出现：
 *   · kbdoc/list           → number（16066）
 *   · /sys/common/uploadCorpus → string（"46"）
 * 而且刚 addBatch 完、还没解析的文件在 list 里可能干脆没有 fileSize。
 * 所以这里统一兜底成 number|null，显示层再用 formatBytes 转 KB/MB。
 */
function toBytes(value) {
  if (value === undefined || value === null || value === '') return null
  if (typeof value === 'number') return Number.isFinite(value) && value >= 0 ? value : null
  const n = Number(String(value).trim())
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** 字节 → 人类可读（B / KB / MB / GB），未知返回 '' */
function formatBytes(value) {
  const v = toBytes(value)
  if (v === null) return ''
  const fixed = (x) => (x >= 100 ? String(Math.round(x)) : x.toFixed(1))
  if (v < 1024) return v + ' B'
  if (v < 1024 * 1024) return fixed(v / 1024) + ' KB'
  if (v < 1024 * 1024 * 1024) return fixed(v / 1024 / 1024) + ' MB'
  return fixed(v / 1024 / 1024 / 1024) + ' GB'
}

/** 取小写扩展名（不含点）；没有扩展名返回 '' */
function fileExtension(name) {
  const s = String(name || '').trim()
  const i = s.lastIndexOf('.')
  if (i <= 0 || i === s.length - 1) return ''
  return s.slice(i + 1).toLowerCase()
}

/**
 * 上传白名单与分类型大小上限。
 *
 * 默认口径（config/default.json → doc.upload）：
 *   · PDF / DOC / DOCX        150 MB
 *   · MD / TXT / XLS / XLSX    10 MB
 *   · 其它类型一律拒绝
 *
 * size 未知（null/undefined）时只校验类型；调用方拿到真实字节数后应再校验一次。
 */
function checkUploadFile(fileName, size, uploadCfg) {
  const cfg = uploadCfg || loadConfig().doc.upload
  // 配置里的扩展名/限额键统一按小写处理，避免用户写成 .PDF / TXT 时匹配不上
  const rawLimits = (cfg && cfg.sizeLimits) || {}
  const limits = {}
  for (const [key, value] of Object.entries(rawLimits)) limits[String(key).toLowerCase()] = value
  const allowed = (cfg && Array.isArray(cfg.allowedExtensions) && cfg.allowedExtensions.length)
    ? cfg.allowedExtensions
    : Object.keys(limits)
  const allowedSet = new Set(allowed.map((x) => String(x).toLowerCase()))
  const ext = fileExtension(fileName)

  if (!ext || !allowedSet.has(ext) || limits[ext] === undefined) {
    return {
      ok: false,
      code: 'unsupported_type',
      ext,
      message: '不支持的文件类型：' + (ext ? '.' + ext : '无扩展名')
        + '（仅支持 PDF/DOC/DOCX/MD/TXT/XLS/XLSX）',
    }
  }

  const limit = toBytes(limits[ext])
  const actual = toBytes(size)
  if (limit !== null && actual !== null && actual > limit) {
    const limitText = formatBytes(limit)
    const actualText = formatBytes(actual)
    return {
      ok: false,
      code: 'too_large',
      ext,
      limit,
      size: actual,
      // 150MB+1 会被四舍五入回 "150 MB"，这时不重复写当前值，避免看起来没超
      message: '文件太大：' + ext.toUpperCase() + ' 上限 ' + limitText
        + (actualText && actualText !== limitText ? '，当前 ' + actualText : ''),
    }
  }
  return { ok: true, ext, limit }
}

/** 上传用的 biz 目录：服务端约定 /app-admin/corpus/YYYYMMDD */
function todayBiz(prefix) {
  const d = new Date()
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return (prefix || '/app-admin/corpus') + '/' + y + m + day
}

/** 按扩展名猜 Content-Type（服务端只用来落文件，宽松即可） */
const MIME_BY_EXT = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
  md: 'text/markdown',
  csv: 'text/csv',
  json: 'application/json',
  html: 'text/html',
  htm: 'text/html',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  zip: 'application/zip',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
}

function guessContentType(fileName) {
  const ext = String(fileName || '').split('.').pop().toLowerCase()
  return MIME_BY_EXT[ext] || 'application/octet-stream'
}

/**
 * 拼一个 multipart/form-data 请求体。
 * 开悟上传语料的报文就两段：file（二进制）+ biz（落盘目录），
 * 用 Node 内置能力手拼即可，不引第三方依赖。
 */
function buildMultipart(fields, boundary) {
  const B = boundary || '----dshUcapKb' + Date.now().toString(16) + Math.random().toString(16).slice(2, 8)
  // 文件名直接进 header 段：引号和换行会破坏分段，先剔掉（中文保持原样，服务端按 UTF-8 存）
  const safeName = (name) => String(name || 'file').replace(/["\r\n]/g, '_')
  const chunks = []
  for (const f of fields) {
    if (f && f.data !== undefined) {
      chunks.push(Buffer.from(
        '--' + B + '\r\n'
        + 'Content-Disposition: form-data; name="' + f.name + '"; filename="' + safeName(f.filename) + '"\r\n'
        + 'Content-Type: ' + (f.contentType || guessContentType(f.filename)) + '\r\n\r\n',
      ))
      chunks.push(Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8'))
      chunks.push(Buffer.from('\r\n'))
    } else if (f && f.value !== undefined) {
      chunks.push(Buffer.from(
        '--' + B + '\r\n'
        + 'Content-Disposition: form-data; name="' + f.name + '"\r\n\r\n'
        + String(f.value) + '\r\n',
      ))
    }
  }
  chunks.push(Buffer.from('--' + B + '--\r\n'))
  return { body: Buffer.concat(chunks), contentType: 'multipart/form-data; boundary=' + B }
}

/** 分片 → 统一结构（字段兼容老/新两种返回） */
function normalizeChunk(item) {
  if (typeof item === 'string') return { text: item }
  return {
    // 实测文件名在 fileName，个别版本只有 corpusName
    fileName: item.fileName || item.corpusName || item.title || '',
    // 长文本正文在 content，命中的那一段在 shardContent —— 取片段，不取整篇
    text: item.shardContent || item.content || item.text || '',
    corpusId: item.corpusId || item.mpCorpusId || '',
    metadataId: item.metadataId || '',
    // 分片级唯一 ID：新返回叫 shardPointId，老返回叫 pointId
    pointId: item.pointId || item.shardPointId || '',
    type: item.type || '',
    projectId: String(item.projectId || ''),
    projectName: item.projectName || '',
    kbId: String(item.knowledgeId || item.knowledgeBaseId || item.kbId || item.knowledge_id || ''),
    kbName: item.knowledgeName || item.knowledgeBaseName || item.kbName || '',
  }
}

/** 一组分片 → 统一结构 */
function toChunks(list) {
  return (Array.isArray(list) ? list : []).map(normalizeChunk).filter((c) => c && c.text)
}

/**
 * 解析检索接口返回的 result。
 *
 * 服务端这个字段的形态会变，实测见过三种：
 *   1. `[ {...}, {...} ]`                                  —— 纯分片数组
 *   2. `{ "shards": [ {...} ] }`                            —— shards 包一层
 *   3. `{ "<pointId>": [ {...} ], "<pointId2>": [ {...} ] }` —— 按命中的 query point 分组
 * 第 3 种是现在实际返回的，所以这里做通用兜底：只要是「对象里带数组值」，就把这些数组都当分片。
 * 注意对象里的 content 是整篇文档正文，不是模型答案，不能当答案拼进 text。
 */
function parseContent(content) {
  if (content === undefined || content === null) return { chunks: [], text: '', buckets: [] }

  let value = content
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return { chunks: [], text: '', buckets: [] }
    if (!trimmed.startsWith('[') && !trimmed.startsWith('{')) {
      return { chunks: [], text: value, buckets: [] }   // 纯文本答案
    }
    try {
      value = JSON.parse(trimmed)
    } catch {
      return { chunks: [], text: value, buckets: [] }   // 长得像 JSON 但解析不了，当文本
    }
  }

  if (Array.isArray(value)) return { chunks: toChunks(value), text: '', buckets: [] }

  if (value && typeof value === 'object') {
    // 形态 2 / 类似包装
    for (const key of ['shards', 'data', 'records', 'list']) {
      if (Array.isArray(value[key])) return { chunks: toChunks(value[key]), text: '', buckets: [] }
    }
    // 形态 3：{ <key>: [shards...] }。key 实测是命中的 query point；
    // 如果服务端改成按知识库分组返回，key 就是库 ID，这里把分组一并交出去（见 searchKnowledge）
    const keyed = Object.entries(value).filter(([, v]) => Array.isArray(v))
    if (keyed.length) {
      const buckets = keyed.map(([key, list]) => ({ key, chunks: toChunks(list) }))
      return { chunks: buckets.flatMap((b) => b.chunks), text: '', buckets }
    }
    // 纯文本答案
    const t = value.answer || value.text || ''
    return { chunks: [], text: typeof t === 'string' ? t : '', buckets: [] }
  }

  return { chunks: [], text: String(value || ''), buckets: [] }
}

/** 按 id 去重知识库 */
function dedupeKbs(kbs) {
  const seen = new Set()
  const out = []
  for (const kb of kbs) {
    const id = String(kb.id)
    if (seen.has(id)) continue
    seen.add(id)
    out.push(kb)
  }
  return out
}

/**
 * 分片去重用的 key。
 * 注意：同一文件的所有分片共享同一个 corpusId，只有 pointId 是分片级唯一的，
 * 所以优先用 pointId，退化时才用 corpusId + 正文指纹。
 */
function chunkKey(c) {
  if (c.pointId) return 'point:' + c.pointId
  const text = String(c.text || '')
  const id = c.corpusId || c.metadataId
  if (id) return 'corpus:' + id + ':' + text.length + ':' + text.slice(0, 80)
  return 'text:' + (c.fileName || '') + '|' + text.slice(0, 120)
}

/**
 * 建一个绑定到「服务地址 + token」的客户端。
 * 每次调用都重新读 token，便于用户换 token 后立即生效。
 */
function createClient(options = {}) {
  const config = options.config || loadConfig()
  const baseUrl = normalizeBaseUrl(options.baseUrl || config.server.baseUrl)
  const tokenHeader = config.server.tokenHeader || 'x-api-key'
  const getToken = typeof options.getToken === 'function' ? options.getToken : () => options.token
  const timeoutMs = options.timeoutMs || config.http.defaultTimeoutMs

  async function call(path, opts = {}) {
    const token = await getToken()
    if (!token) throw new UcapKbError('尚未配置 x-api-key', 'no_token')
    return apiRequest(baseUrl, token, path, Object.assign({ timeoutMs }, opts), tokenHeader)
  }

  const kbCache = { at: 0, list: null }
  const KB_TTL = config.knowledgeBase.list.cacheTtlMs

  async function listKnowledgeBases(params = {}) {
    const pageNo = params.pageNo || 1
    const listCfg = config.knowledgeBase.list
    const pageSize = Math.min(Math.max(params.pageSize || listCfg.pageSize, 1), listCfg.maxPageSize)
    const result = await call(listCfg.url + qs({
      pageNo, pageSize,
      column: params.column || 'id',
      order: params.order || 'desc',
      name: params.name || '',
    }))
    const records = (result && result.records) || []
    return {
      total: (result && result.total) || records.length,
      pageNo, pageSize,
      knowledgeBases: records.map(normalizeKb),
    }
  }

  function normalizeKb(kb) {
    return {
      id: String(kb.id),
      name: kb.name || '(未命名知识库)',
      description: kb.description || '',
      createBy: kb.createBy || '',
      createTime: kb.createTime || '',
      releaseStatus: kb.releaseStatus,
      // 权限字段原样带上，面板要据此决定能不能进详情、能不能改/删：
      //   editable === false      → 「该知识库暂无权限查看详情。」
      //   isOwner  === false      → 不显示编辑/删除
      //   accessCorpusType === 2  → 接入实时语料，「无法查看」
      editable: kb.editable !== false,
      isOwner: kb.isOwner !== false,
      accessCorpusType: kb.accessCorpusType === undefined || kb.accessCorpusType === null
        ? null
        : Number(kb.accessCorpusType),
      templateName: kb.templateName || '',
      graphFlag: kb.graphFlag,
    }
  }

  async function getKnowledgeBase(id) {
    const result = await call(config.knowledgeBase.detail.url + qs({ id }))
    return result ? normalizeKb(result) : null
  }

  /**
   * 新增知识库。
   *   POST /api/v1/kb/add
   *   body: { name, description, graphFlag: "0", dataType: "1", moduleType: "5" }
   * moduleType=5 表示知识库，dataType=1 表示普通库，graphFlag=0 不启用知识图谱。
   */
  async function addKnowledgeBase(options = {}) {
    const name = String(options.name || '').trim()
    if (!name) throw new UcapKbError('知识库名称不能为空', 'invalid')
    const body = {
      name,
      description: options.description === undefined || options.description === null
        ? ''
        : String(options.description),
      graphFlag: options.graphFlag === undefined || options.graphFlag === null ? '0' : String(options.graphFlag),
      dataType: options.dataType === undefined || options.dataType === null ? '1' : String(options.dataType),
      moduleType: options.moduleType === undefined || options.moduleType === null ? '5' : String(options.moduleType),
    }
    const result = await call(config.knowledgeBase.add.url, {
      method: 'POST',
      body: JSON.stringify(body),
    })
    invalidateKbCache()
    return result ? normalizeKb(result) : null
  }

  /**
   * 修改知识库（名称 / 描述）。
   *   PUT /api/v1/kb/edit
   */
  async function editKnowledgeBase(options = {}) {
    const id = String(options.id || '').trim()
    if (!id) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const name = String(options.name || '').trim()
    if (!name) throw new UcapKbError('知识库名称不能为空', 'invalid')
    const body = {
      id,
      name,
      description: options.description === undefined || options.description === null
        ? ''
        : String(options.description),
    }
    const result = await call(config.knowledgeBase.edit.url, {
      method: 'PUT',
      body: JSON.stringify(body),
    })
    invalidateKbCache()
    return result
  }

  /** 删除知识库（不可恢复）。DELETE /api/v1/kb/delete?id= */
  async function deleteKnowledgeBase(id) {
    const kbId = String(id || '').trim()
    if (!kbId) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const result = await call(config.knowledgeBase.delete.url + qs({ id: kbId }), { method: 'DELETE' })
    invalidateKbCache()
    return result
  }

  /**
   * 在知识库里新增文件夹。
   *   POST /api/v1/kbdoc/add?kbId=
   *   body: { name, type: 1, parentId }
   * type=1 表示文件夹（2 是文件）。
   */
  async function addFolder(options = {}) {
    const kbId = String(options.kbId || options.knowledgeBaseId || '').trim()
    if (!kbId) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const name = String(options.name || '').trim()
    if (!name) throw new UcapKbError('文件夹名称不能为空', 'invalid')
    const parentId = options.parentId === undefined || options.parentId === null
      ? '0'
      : String(options.parentId)
    const result = await call(config.doc.folderAdd.url + qs({ kbId }), {
      method: 'POST',
      body: JSON.stringify({ name, type: 1, parentId }),
    })
    return result ? normalizeDoc(result) : null
  }

  async function listKnowledgeBaseDocs(params = {}) {
    const kbId = params.kbId || params.knowledgeBaseId
    if (!kbId) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const pageNo = params.pageNo || 1
    const listCfg = config.doc.list
    const pageSize = Math.min(Math.max(params.pageSize || listCfg.pageSize, 1), listCfg.maxPageSize)
    const result = await call(listCfg.url + qs({
      kbId,
      parentId: params.parentId === undefined || params.parentId === null ? '0' : String(params.parentId),
      pageNo, pageSize,
      column: params.column || 'id',
      order: params.order || 'desc',
      // 这里必须补 * 通配符，否则平台按精确匹配处理，永远 0 条（详见 wildcardName）
      name: wildcardName(params.name),
      status: params.status === undefined ? '' : params.status,
    }))
    const records = (result && result.records) || []
    return {
      total: (result && result.total) || records.length,
      pageNo, pageSize,
      items: records.map(normalizeDoc),
    }
  }

  function normalizeDoc(doc) {
    const isFolder = String(doc.type) === '1'
    // fileSize 是字节；number/string 都见过，统一成 number，再给一份 KB/MB 文案
    const size = isFolder ? null : toBytes(doc.fileSize !== undefined && doc.fileSize !== null ? doc.fileSize : doc.size)
    return {
      id: String(doc.id),
      name: doc.name || '(未命名)',
      isFolder,
      parentId: doc.parentId === undefined ? null : String(doc.parentId),
      fileType: doc.fileType || '',
      // 0 未处理 / 1 处理中 / 2 已处理 / -3 处理失败
      status: doc.status,
      progress: doc.progress,
      size,
      sizeText: formatBytes(size),
      createBy: doc.createBy || '',
      createTime: doc.createTime || '',
      updateTime: doc.updateTime || '',
      downloadLink: doc.downloadLink || '',
    }
  }

  /**
   * 批量查文件处理进度。
   *   GET /api/v1/kbdoc/getStatusByCorpus?ids=<kbdoc id,逗号分隔>
   * 返回 [{ id, status, progress, name, fileType, mpCorpusId }]，progress 0-100。
   * 只对「未处理(0) / 处理中(1)」的文件调用；已入库的不用重复查。
   */
  async function listDocStatus(ids) {
    const list = (Array.isArray(ids) ? ids : String(ids || '').split(','))
      .map((x) => String(x || '').trim()).filter(Boolean)
    if (!list.length) return []

    const out = []
    const statusCfg = config.doc.status
    const BATCH = Math.max(Number(statusCfg.batchSize) || 50, 1)
    for (let i = 0; i < list.length; i += BATCH) {
      const result = await call(statusCfg.url + qs({ ids: list.slice(i, i + BATCH).join(',') }))
      const rows = Array.isArray(result) ? result : ((result && result.records) || [])
      for (const x of rows) {
        const p = Number(x.progress)
        out.push({
          id: String(x.id),
          status: x.status,
          progress: Number.isFinite(p) ? p : null,
          name: x.name || '',
          fileType: x.fileType || '',
        })
      }
    }
    return out
  }

  async function deleteDoc(id) {
    if (!id) throw new UcapKbError('缺少文件 ID', 'invalid')
    return call(config.doc.delete.url + qs({ id }), { method: 'DELETE' })
  }

  /**
   * 移动文件：POST /api/v1/kbdoc/move，body { ids: ["<文件 id>"], targetParentId }
   *
   * 上游的 DTO（KbDocMoveDto）只有 ids + targetParentId 两个字段，且：
   *   · ids 必须是**字符串数组**，传数字会报「部分语料不存在」；
   *   · targetParentId 是 String，"0" 表示根目录；
   *   · 只支持文件，传文件夹 id 会报「仅支持移动文件，文件夹不可移动」。
   * 传成 { id, parentId } 的话两个字段都绑不上，ids 为空，服务端会抛
   * 「权限校验不通过，拒绝访问!」——文案有误导性，实际原因是没给 id。
   */
  async function moveDoc(options = {}) {
    const ids = (Array.isArray(options.ids) ? options.ids : [options.id])
      .map((x) => String(x === undefined || x === null ? '' : x).trim())
      .filter(Boolean)
    if (!ids.length) throw new UcapKbError('缺少文件 ID', 'invalid')
    const body = {
      ids,
      targetParentId: options.parentId === undefined || options.parentId === null ? '0' : String(options.parentId),
    }
    return call(config.doc.move.url, { method: 'POST', body: JSON.stringify(body) })
  }

  /**
   * 重命名文件夹：PUT /api/v1/kbdoc/rename，body { id, name }
   *
   * 实测（2026-11-27）：只传 id + name 就够，成功返回「重命名成功」；
   * id 不存在时报「语料不存在」；**空名字服务端照样接受**（会把名字清空），
   * 所以这里必须自己挡住空名字。
   */
  async function renameDoc(options = {}) {
    const id = String(options.id || '').trim()
    const name = String(options.name === undefined || options.name === null ? '' : options.name).trim()
    if (!id) throw new UcapKbError('缺少文件 ID', 'invalid')
    if (!name) throw new UcapKbError('名称不能为空', 'invalid')
    return call(config.doc.rename.url, { method: 'PUT', body: JSON.stringify({ id, name }) })
  }

  /** 文件夹树（移动时的目标选择）：GET /api/v1/kbdoc/folderTree?kbId= */
  async function listFolderTree(kbId) {
    const id = String(kbId || '').trim()
    if (!id) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const result = await call(config.doc.folderTree.url + qs({ kbId: id }))
    return Array.isArray(result) ? result : []
  }

  /**
   * 打开文件下载流。
   *   GET /api/v1/kbdoc/download?id=
   * 成功时返回 { statusCode, headers, stream }，调用方负责 pipe / destroy。
   * Range 会原样转发，PDF 预览和断点续传都能用。
   */
  async function openDocFile(id, options = {}) {
    const docId = String(id || '').trim()
    if (!docId) throw new UcapKbError('缺少文件 ID', 'invalid')
    const token = await getToken()
    if (!token) throw new UcapKbError('尚未配置 x-api-key', 'no_token')

    const headers = {}
    if (options.range) headers.Range = String(options.range)
    if (options.ifRange) headers['If-Range'] = String(options.ifRange)

    const downloadCfg = config.doc.download || {}
    return requestStream(baseUrl, (downloadCfg.url || '/api/v1/kbdoc/download') + qs({ id: docId }), {
      headers,
      token,
      tokenHeader,
      timeoutMs: options.timeoutMs || downloadCfg.timeoutMs || config.http.defaultTimeoutMs,
    })
  }

  /**
   * 下载文件并落盘到本机。
   *   GET /api/v1/kbdoc/download?id=  →  流式写入 destPath（调用方负责确保父目录存在）
   * 返回 { statusCode, size, sizeText, contentType }。
   * 不走 downloadLink 静态直链（那需要网关凭证，curl 会失败）。
   */
  async function saveDocFile(id, destPath, options = {}) {
    const dest = String(destPath || '').trim()
    if (!dest) throw new UcapKbError('缺少保存路径', 'invalid')
    const upstream = await openDocFile(id, options)
    const size = await streamToFile(upstream.stream, dest)
    return {
      statusCode: upstream.statusCode,
      size,
      sizeText: formatBytes(size),
      contentType: upstream.headers['content-type'] || '',
    }
  }

  /**
   * 第一步：把文件本体传到文件服务。
   *   POST /sys/common/uploadCorpus   （multipart/form-data：file + biz）
   *   实测返回：{ fileName, cacheKey, fileSize: "46", url }
   * 注意字段是 `url`（不是 downloadLink），fileSize 还是字符串。
   */
  async function uploadCorpus(options = {}) {
    const fileName = String(options.fileName || options.name || '').trim()
    if (!fileName) throw new UcapKbError('缺少文件名', 'invalid')
    const data = Buffer.isBuffer(options.data)
      ? options.data
      : Buffer.from(options.data === undefined || options.data === null ? '' : options.data)
    if (!data.length) throw new UcapKbError('文件内容为空：' + fileName, 'invalid')

    const uploadCfg = config.doc.upload
    const mp = buildMultipart([
      { name: 'file', filename: fileName, contentType: options.contentType || guessContentType(fileName), data },
      { name: 'biz', value: options.biz || todayBiz(options.bizPrefix || uploadCfg.bizPrefix) },
    ])

    const result = await call(uploadCfg.url, {
      method: 'POST',
      headers: { 'Content-Type': mp.contentType },
      body: mp.body,
      timeoutMs: options.timeoutMs || uploadCfg.timeoutMs,
    })

    const r = result || {}
    const size = toBytes(r.fileSize)
    return {
      fileName: r.fileName || fileName,
      // 服务端落盘地址，第二步 addBatch 要原样回传
      downloadLink: r.url || r.downloadLink || '',
      cacheKey: r.cacheKey || '',
      size,
      sizeText: formatBytes(size),
    }
  }

  /**
   * 第二步：把已上传的文件登记成知识库语料。
   *   POST /api/v1/kbdoc/addBatch?kbId=<kbId>
   *   body: [{ name, downloadLink, type: 2, parentId: "0" }]
   * 返回新建的语料记录（带 id），此时 fileSize 往往还是空的——
   * 要等后台解析入库完成后，kbdoc/list 才会带上 fileSize。
   */
  async function addDocsBatch(options = {}) {
    const kbId = options.kbId || options.knowledgeBaseId
    if (!kbId) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const raw = Array.isArray(options.docs) ? options.docs : (options.doc ? [options.doc] : [])
    const docs = raw.filter(Boolean).map((d) => ({
      name: d.name,
      downloadLink: d.downloadLink,
      type: d.type === undefined || d.type === null ? 2 : d.type,
      parentId: d.parentId === undefined || d.parentId === null ? '0' : String(d.parentId),
    }))
    if (!docs.length) throw new UcapKbError('缺少要保存的文件', 'invalid')
    for (const d of docs) {
      if (!d.name) throw new UcapKbError('缺少文件名', 'invalid')
      if (!d.downloadLink) throw new UcapKbError('缺少 downloadLink（第一步 uploadCorpus 没返回 url）', 'invalid')
    }

    const result = await call(config.doc.addBatch.url + qs({ kbId }), {
      method: 'POST',
      body: JSON.stringify(docs),
      timeoutMs: options.timeoutMs || config.doc.addBatch.timeoutMs,
    })
    const rows = Array.isArray(result) ? result : ((result && result.records) || [])
    return { items: rows.map(normalizeDoc), count: rows.length }
  }

  /**
   * 删除「已上传到文件服务、但没登记进知识库」的临时文件。
   *   POST /sys/common/deleteUploadFile   body: { fileUrl, cacheKey }
   *
   * 存在的意义：uploadCorpus 成功后文件已经落到文件服务并占用配额，
   * 若第二步 addBatch 失败（最常见就是「文件数量已达上限」被拦截器拒），
   * 不调这个接口清理就会一直留垃圾。补偿删除失败不抛错，避免盖住原始错误。
   */
  async function deleteUploadedFile(options = {}) {
    const cacheKey = String(options.cacheKey || '').trim()
    const fileUrl = String(options.fileUrl || options.downloadLink || options.url || '').trim()
    if (!cacheKey || !fileUrl) {
      return { ok: false, skipped: true, reason: 'missing_params' }
    }
    // 实测：deleteUploadFile 只认浏览器登录态（X-Access-Token），API Key 调用返回 403。
    // 证实无权限后本进程内不再重试，避免每次 addBatch 失败都多打一次无效请求。
    if (deleteUploadFileDisabled) return { ok: false, skipped: true, reason: 'no_permission' }
    const delCfg = (config.doc && config.doc.deleteUploadFile) || {}
    try {
      await call(delCfg.url || '/sys/common/deleteUploadFile', {
        method: 'POST',
        body: JSON.stringify({ fileUrl, cacheKey }),
        timeoutMs: delCfg.timeoutMs || config.http.defaultTimeoutMs,
      })
      return { ok: true }
    } catch (e) {
      if (e && (e.code === 'forbidden' || /不允许通过\s*API\s*Key/.test(e.message || ''))) {
        deleteUploadFileDisabled = true
      }
      return { ok: false, error: e && e.code, message: e && e.message }
    }
  }

  /**
   * 上传一个文件到知识库（两步合一）。
   *
   * 刚 addBatch 完的记录在 list 里没有 fileSize，要解析完才有；
   * 而第一步的 uploadCorpus 已经知道字节数，所以这里把上传时的大小带回给调用方，
   * 前端可以立刻显示大小，不用等入库。
   */
  /**
   * 补偿删除：把「已经落到文件服务、但没能登记进知识库」的临时文件删掉。
   *
   * 只要 addBatch 没成功，这个文件就不属于任何知识库，留着只会占存储、且没有任何入口能再管它，
   * 所以无论失败原因是什么（配额拦截、接口报错、返回值异常……）都要走这里。
   * 删除结果挂到 error 上，调用方能确认到底删干净了没有；删除本身失败不覆盖原始错误。
   */
  async function cleanupUploaded(up, e) {
    const cleanup = await deleteUploadedFile({ cacheKey: up.cacheKey, fileUrl: up.downloadLink })
    if (!cleanup || !cleanup.ok) {
      console.warn('[dsh-ucap-kb] 临时文件清理失败，可能残留：'
        + (up.cacheKey || up.downloadLink || '(无标识)')
        + ' → ' + ((cleanup && (cleanup.message || cleanup.reason || cleanup.error)) || 'unknown'))
    }
    if (e && typeof e === 'object') {
      e.cleanup = cleanup
      e.uploadedCacheKey = up.cacheKey || null
      // 标记「整库级拒绝」，上层据此让客户端停止后续文件，别再一个个白传再删
      if (!e.quotaFull) {
        e.quotaFull = /数量已达上限|容量已达上限|已达上限|超出上限|上限（最多/.test(e.message || '')
      }
    }
    return cleanup
  }

  async function uploadDocument(options = {}) {
    const kbId = options.kbId || options.knowledgeBaseId
    if (!kbId) throw new UcapKbError('缺少知识库 ID', 'invalid')
    const fileName = String(options.fileName || options.name || '').trim()
    const parentId = options.parentId === undefined || options.parentId === null ? '0' : String(options.parentId)

    // 第一步：落盘。这一步失败说明文件根本没上去，没有需要清理的东西。
    const up = await uploadCorpus(Object.assign({}, options, { fileName }))

    // 从这里开始，文件已经在文件服务里了（占空间、占容量）。
    // committed 是唯一的分界线：只有 addBatch 真正返回成功，才算「保存进知识库」；
    // 在那之前抛出的任何异常——缺 url、配额拦截、接口报错、返回值解析失败——都必须补偿删除。
    let committed = false
    try {
      if (!up.downloadLink) {
        throw new UcapKbError('上传成功但服务端没有返回文件地址（url），无法登记语料', 'bad_payload')
      }

      const added = await addDocsBatch({
        kbId,
        docs: [{ name: up.fileName || fileName, downloadLink: up.downloadLink, type: 2, parentId }],
      })
      // 登记成功，文件已属于知识库，之后哪怕构造返回值出错也不能删
      committed = true

      const doc = (added && added.items && added.items[0]) || null
      const size = up.size !== null ? up.size : (doc ? doc.size : null)
      return {
        fileName: up.fileName || fileName,
        parentId,
        doc: doc ? Object.assign({}, doc, { size, sizeText: formatBytes(size) }) : null,
        downloadLink: up.downloadLink,
        cacheKey: up.cacheKey,
        size,
        sizeText: formatBytes(size),
      }
    } catch (e) {
      if (!committed) await cleanupUploaded(up, e)
      throw e
    }
  }

  /**
   * 套餐配额：知识库数 / 文件数 / 已用总容量。
   *   GET /api/v1/quota
   *   → { kbCount, kbMaxCount, fileCount, fileMaxCount, fileTotalSize, fileMaxTotalSize, state }
   * state === 'LIMITED' 表示已到上限。后台拦截器在超限时会直接拒 addBatch，
   * 但那时文件已经传到文件服务了，所以上传前先查这个接口能省掉一整批白传。
   */
  async function getQuota() {
    const quotaCfg = config.quota || {}
    const r = await call(quotaCfg.url || '/api/v1/quota', { method: 'GET' })
    const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0)
    const kbCount = num(r && r.kbCount)
    const kbMaxCount = num(r && r.kbMaxCount)
    const fileCount = num(r && r.fileCount)
    const fileMaxCount = num(r && r.fileMaxCount)
    const fileTotalSize = num(r && r.fileTotalSize)
    const fileMaxTotalSize = num(r && r.fileMaxTotalSize)
    // 有效期：后端可能下发 expireTime（ISO 时间）或 remainDays（剩余天数），
    // 也可能直接给 expireDays / totalDays。前端都兼容，拿不到就不展示有效期项。
    const remainDaysRaw = num(r && (r.remainDays !== undefined ? r.remainDays : r.expireDays))
    const totalDaysRaw = num(r && r.totalDays)
    const expireTimeRaw = (r && (r.expireTime || r.expireAt)) || ''
    /**
     * state 是账号的配额类型，不只是「有没有超」：
     *   UNLIMITED 无配额限制 / LIMITED 有配额限制 / EXPIRED 已过期
     */
    const state = String((r && r.state) || '').trim().toUpperCase()
    const noMax = (m) => !(m > 0)
    const unlimited = state === 'UNLIMITED'
      || (noMax(kbMaxCount) && noMax(fileMaxCount) && noMax(fileMaxTotalSize))
    const limited = (m) => !unlimited && m > 0
    return {
      kbCount,
      kbMaxCount,
      fileCount,
      fileMaxCount,
      fileTotalSize,
      fileMaxTotalSize,
      state,
      // 无配额限制：上层据此跳过所有「满额」判断，直接放行
      unlimited,
      expired: state === 'EXPIRED',
      // 有效期字段（后端补了才有值）
      remainDays: remainDaysRaw,
      totalDays: totalDaysRaw,
      expireTime: expireTimeRaw,
      // 知识库数量是否已满；kbMaxCount <= 0 一律视为「不限」
      kbFull: limited(kbMaxCount) && kbCount >= kbMaxCount,
      kbRemain: limited(kbMaxCount) ? Math.max(0, kbMaxCount - kbCount) : null,
      // 文件数是否已满；fileMaxCount <= 0 一律视为「不限」，不做判断
      fileFull: limited(fileMaxCount) && fileCount >= fileMaxCount,
      fileRemain: limited(fileMaxCount) ? Math.max(0, fileMaxCount - fileCount) : null,
      // 容量是否已满
      sizeFull: limited(fileMaxTotalSize) && fileTotalSize >= fileMaxTotalSize,
    }
  }

  /**
   * 跑一次检索：POST /api/v1/model/chatForSearch（普通 JSON）。
   *
   * 选中知识库时传 vars.knowledges（助手知识库 ID 字符串数组）：
   *   {
   *     moduleType: '3', query, promptCode: 'pmt_point_000003',
   *     templateCode: 'tpl_point_000003',
   *     vars: { knowledges: ['助手ID1', '助手ID2'] }
   *   }
   * 检索全部知识库时**不传 vars**，由服务端自行解析当前用户的全部可见知识库。
   *
   * 接口失败（含 success=false / 「检索结果为空」）一律原样抛出，由上层展示失败信息。
   */
  async function runPointSearch(kbs, query, params = {}) {
    const searchCfg = config.search
    const body = {
      moduleType: params.moduleType || searchCfg.param.moduleType,
      query,
      promptCode: params.promptCode || searchCfg.param.promptCode,
      templateCode: params.templateCode || searchCfg.param.templateCode,
    }
    const ids = (Array.isArray(kbs) ? kbs : [])
      .map((k) => String(k && typeof k === 'object' ? k.id : k || '').trim())
      .filter(Boolean)
    if (ids.length) body.vars = { knowledges: ids }

    const result = await call(searchCfg.url, {
      method: 'POST',
      body: JSON.stringify(body),
      timeoutMs: params.timeoutMs || searchCfg.timeoutMs,
    })

    // 服务端返回的 result 可能是 JSON 对象/数组，也可能是 JSON 字符串或纯文本
    const parsed = parseContent(result)
    return { chunks: parsed.chunks, buckets: parsed.buckets || [], text: parsed.text, raw: result }
  }

  /**
   * 知识库检索。
   *
   * 返回的是检索接口的「分片（point）」：每片带 fileName + 原文 content，
   * 不是模型生成的答案。
   *
   * 不传 knowledgeBaseId(s) 时检索当前账号下「全部知识库」：不传 vars.knowledges，
   * 由服务端自行解析当前用户的全部可见知识库。
   *
   * 显式传库时一次整批传；个别库不存在/不可用会被跳过，记在 skippedKnowledgeBaseIds。
   */
  async function searchKnowledge(params = {}) {
    const query = String(params.query || '').trim()
    if (!query) throw new UcapKbError('缺少检索问题 query', 'invalid')

    let skipped = []
    let kbs = Array.isArray(params.knowledgeBases) ? params.knowledgeBases.slice() : []
    let scope = kbs.length ? 'selected' : 'all'
    if (!kbs.length) {
      const ids = []
      if (Array.isArray(params.knowledgeBaseIds)) ids.push(...params.knowledgeBaseIds)
      if (params.knowledgeBaseId) ids.push(params.knowledgeBaseId)
      if (ids.length) {
        scope = 'selected'
        // 宽松解析：个别库不存在/不可用就跳过，别让整次检索失败
        kbs = await resolveKbs(ids, { lenient: true })
        const got = new Set(kbs.map((k) => String(k.id)))
        skipped = ids.map(String).filter((id) => !got.has(id))
      }
    }
    // 去重：同一个库传两遍没有意义
    kbs = dedupeKbs(kbs)
    if (scope === 'selected' && !kbs.length) {
      throw new UcapKbError('指定的知识库都不存在或不可用', 'not_found')
    }

    // 全部知识库检索：kbs 传空数组，runPointSearch 不会带 vars
    const r = await runPointSearch(scope === 'all' ? [] : kbs, query, params)

    // 分片自带 projectId / projectName（见 normalizeChunk）。
    // ⚠ projectId 是**中台** ID，不能当助手侧 kbId 用：
    //   助手侧（kb/list、kbdoc/*）认的是助手 ID，把中台 ID 传过去会「权限校验不通过」。
    // 兜底：万一某个版本按库分组返回（{ <key>: [...] }）而分片里又没带库标识，
    // 就把分组键补成 kbId —— 分片自己已经带了的不覆盖。
    let raw = r.chunks
    if (r.buckets && r.buckets.length && kbs.length) {
      const wanted = new Set(kbs.map((k) => String(k.id)))
      const tagged = []
      let hit = false
      for (const b of r.buckets) {
        if (!wanted.has(String(b.key))) continue
        hit = true
        for (const c of b.chunks) tagged.push(c.kbId ? c : { ...c, kbId: String(b.key) })
      }
      if (hit) raw = tagged
    }

    // 同一批里不同库可能命中同一分片，按 pointId 去重
    const seen = new Set()
    const chunks = []
    // 分片只带了 projectId、没带名字时，用已解析的库列表补上（不额外发请求）
    const nameById = new Map(kbs.map((k) => [String(k.id), k.name || '']))
    for (const c of raw) {
      const key = chunkKey(c)
      if (seen.has(key)) continue
      seen.add(key)
      const known = c.kbId && nameById.get(String(c.kbId))
      chunks.push(!c.kbName && known ? { ...c, kbName: known } : c)
    }

    if (kbs.length === 1) {
      const only = kbs[0]
      for (const c of chunks) {
        if (!c.kbId) c.kbId = String(only.id)
        if (!c.kbName) c.kbName = only.name || ''
      }
    } else {
      for (const c of chunks) {
        if (!c.kbName && c.projectName) c.kbName = c.projectName
      }
    }

    return {
      query,
      scope,
      knowledgeBases: kbs.map((k) => ({ id: k.id, name: k.name })),
      ...(skipped.length ? { skippedKnowledgeBaseIds: skipped } : {}),
      chunks,
      text: r.text,
      raw: r.raw,
    }
  }

  /** 按 id 补全知识库信息（用于展示库名、识别不存在的库）
   *  lenient: 遇到不存在的库跳过而不是抛错（检索时用——个别坏库不该让整次检索失败）
   */
  async function resolveKbs(ids, options = {}) {
    const now = Date.now()
    if (!kbCache.list || now - kbCache.at > KB_TTL) {
      const all = await listKnowledgeBases({ pageNo: 1, pageSize: config.knowledgeBase.list.maxPageSize })
      kbCache.list = all.knowledgeBases
      kbCache.at = now
    }
    const byId = new Map(kbCache.list.map((kb) => [kb.id, kb]))
    const out = []
    for (const id of ids) {
      const hit = byId.get(String(id))
      if (hit) { out.push(hit); continue }
      let kb = null
      try {
        kb = await getKnowledgeBase(String(id))
      } catch (e) {
        if (isAuthError(e)) throw e
        kb = null
      }
      if (kb) { out.push(kb); continue }
      if (options.lenient) continue
      throw new UcapKbError('知识库不存在：' + id, 'not_found')
    }
    return out
  }

  function invalidateKbCache() {
    kbCache.at = 0
    kbCache.list = null
  }

  return {
    baseUrl,
    config,
    listKnowledgeBases,
    getKnowledgeBase,
    addKnowledgeBase,
    editKnowledgeBase,
    deleteKnowledgeBase,
    listKnowledgeBaseDocs,
    listDocStatus,
    deleteDoc,
    moveDoc,
    renameDoc,
    listFolderTree,
    openDocFile,
    saveDocFile,
    addFolder,
    uploadCorpus,
    addDocsBatch,
    uploadDocument,
    deleteUploadedFile,
    getQuota,
    searchKnowledge,
    resolveKbs,
    invalidateKbCache,
  }
}

module.exports = {
  createClient,
  normalizeBaseUrl,
  wildcardName,
  AUTH_REBIND_HINT,
  UcapKbError,
  isAuthError,
  parseContent,
  toBytes,
  formatBytes,
  checkUploadFile,
  guessContentType,
  buildMultipart,
  rawRequest,
}