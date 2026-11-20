/**
 * x-api-key 的持久化。
 *
 * 优先用框架的凭证服务（ctx.credentials）存成一条记录：
 *   key: <host.credentials.key>      默认 'dsh-ucap-kb/api-key'
 *   record: { kind: 'grant', payload: { token, savedAt } }
 * 这样密钥不会出现在 cordis.patch.yml / 配置界面 / schema 里。
 *
 * 凭证服务不可用时（极简组合）退回 <homedir>/<host.credentials.file>，权限 600。
 *
 * 服务地址（baseUrl）不再写入凭证，统一由配置（config/default.json +
 * cordis.patch.yml 覆盖）决定；旧记录里的 baseUrl 会被忽略。
 */

const fs = require('fs')
const os = require('os')
const path = require('path')
const { loadConfig } = require('./config')

const DEFAULT_CREDENTIALS = loadConfig().host.credentials

/** 默认凭证键（保持旧导出兼容）。 */
const CRED_KEY = DEFAULT_CREDENTIALS.key

function normalizeCredentials(options) {
  if (options && typeof options === 'object' && (options.key || options.file)) {
    return {
      key: options.key || DEFAULT_CREDENTIALS.key,
      file: options.file || DEFAULT_CREDENTIALS.file,
    }
  }
  return DEFAULT_CREDENTIALS
}

/** 把配置里的相对路径展开到 homedir 下。 */
function filePath(options) {
  const file = typeof options === 'string'
    ? options
    : (options && options.file) || DEFAULT_CREDENTIALS.file
  return path.isAbsolute(file) ? file : path.join(os.homedir(), file)
}

function readFileStore(options) {
  try {
    const raw = fs.readFileSync(filePath(options), 'utf8')
    const data = JSON.parse(raw)
    if (data && typeof data.token === 'string' && data.token) {
      return { token: data.token, source: 'file' }
    }
  } catch { /* 没有就是没配置 */ }
  return null
}

function writeFileStore(auth, options) {
  const p = filePath(options)
  fs.mkdirSync(path.dirname(p), { recursive: true })
  fs.writeFileSync(p, JSON.stringify({ token: auth.token, savedAt: new Date().toISOString() }, null, 2), { mode: 0o600 })
  try { fs.chmodSync(p, 0o600) } catch { /* Windows 上不支持就算了 */ }
}

function clearFileStore(options) {
  try { fs.unlinkSync(filePath(options)); return true } catch { return false }
}

function maskToken(token) {
  const s = String(token || '')
  if (!s) return ''
  if (s.length <= 12) return s.slice(0, 3) + '****'
  return s.slice(0, 6) + '****' + s.slice(-4)
}

/**
 * 绑定一个 ctx，返回读写凭证的方法。
 * options 可传 host.credentials 配置；不传则使用默认配置。
 * 每次读都实时读，用户换 token 后立即生效（不重启插件）。
 */
function createStore(ctx, options) {
  const credentials = normalizeCredentials(options)
  const credentialsService = () => {
    try { return ctx.get('credentials') } catch { return undefined }
  }

  async function read() {
    const svc = credentialsService()
    if (svc && typeof svc.readRecord === 'function') {
      try {
        const rec = await svc.readRecord(credentials.key)
        const payload = rec && rec.kind === 'grant' ? rec.payload : null
        if (payload && typeof payload.token === 'string' && payload.token) {
          return { token: payload.token, source: 'credentials' }
        }
      } catch { /* 落到文件方案 */ }
    }
    return readFileStore(credentials)
  }

  async function save(auth) {
    const svc = credentialsService()
    if (svc && typeof svc.modifyRecord === 'function') {
      await svc.modifyRecord(credentials.key, async () => ({
        kind: 'grant',
        payload: { token: auth.token, savedAt: new Date().toISOString() },
      }))
      // 凭证服务写成功就把文件副本清掉，避免两个来源打架
      clearFileStore(credentials)
      return { source: 'credentials' }
    }
    writeFileStore(auth, credentials)
    return { source: 'file' }
  }

  async function clear() {
    const svc = credentialsService()
    let removed = false
    if (svc && typeof svc.deleteRecord === 'function') {
      try { await svc.deleteRecord(credentials.key); removed = true } catch { /* 继续清文件 */ }
    }
    if (clearFileStore(credentials)) removed = true
    return removed
  }

  async function describe() {
    const auth = await read()
    return {
      configured: !!auth,
      tokenHint: auth ? maskToken(auth.token) : '',
      source: auth ? auth.source : '',
      storePath: filePath(credentials),
    }
  }

  return { read, save, clear, describe }
}

module.exports = { createStore, maskToken, CRED_KEY, filePath }