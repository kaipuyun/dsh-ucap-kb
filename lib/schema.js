/**
 * DSH 插件配置 schema。
 *
 * baseUrl 是唯一需要暴露给 DSH 配置体系的字段：
 *   · 默认值为生产地址；
 *   · 对配置界面隐藏（hidden），用户如需覆盖，在个人 profile 的
 *     `cordis.patch.yml` 里按 `id: dsh-ucap-kb` 写 `config.baseUrl` 即可。
 *
 * 其余配置项仍由 config/default.json 提供，schemastery 的 object 校验
 * 会保留未声明的字段，所以这里只声明 baseUrl 不会丢配置。
 *
 * 密钥（x-api-key）不在这里声明，统一走 ctx.credentials。
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

// SaaS 版先接开发环境（开悟助手 dev：http://192.168.1.95:14017）。
// 生产地址 https://ai.ucap.com.cn/ai-app-assistant/api 等 /secretkey 上生产后
// 在 profile 的 cordis.patch.yml 里按 id: dsh-ucap-kb 覆盖 config.baseUrl 即可。
const DEFAULT_BASE_URL = 'http://192.168.1.95:14017'
const SCHEMA_PACKAGE = '@deepseek-ai/schemastery'

/** 本地 link 安装时，插件不在 profile 的 node_modules 下，需要额外搜索 DSH 的模块目录。 */
function resolvePaths() {
  const paths = [process.cwd()]
  try {
    if (require.main && require.main.filename) paths.push(path.dirname(require.main.filename))
  } catch { /* 忽略 */ }
  const profilesRoot = path.join(os.homedir(), '.dsh', 'profiles')
  try {
    for (const name of fs.readdirSync(profilesRoot)) {
      paths.push(path.join(profilesRoot, name, 'node_modules'))
      paths.push(path.join(profilesRoot, name))
    }
  } catch { /* 没有 profile 目录就跳过 */ }
  return paths
}

function asSchemaObject(mod) {
  const Schema = mod && (typeof mod === 'function' ? mod : mod.default)
  return Schema && typeof Schema.object === 'function' ? Schema : null
}

/** 优先按插件自身依赖解析；本地 link 安装时再从 DSH 运行目录解析。 */
function loadSchemaLib() {
  try {
    const direct = asSchemaObject(require(SCHEMA_PACKAGE))
    if (direct) return direct
  } catch { /* 走下面的路径搜索 */ }
  for (const searchPath of resolvePaths()) {
    try {
      return asSchemaObject(require(require.resolve(SCHEMA_PACKAGE, { paths: [searchPath] })))
    } catch { /* 换下一个目录 */ }
  }
  return null
}

function createConfigSchema() {
  const Schema = loadSchemaLib()
  if (!Schema) return null
  try {
    return Schema.object({
      baseUrl: Schema.string().default(DEFAULT_BASE_URL).hidden(),
    })
  } catch {
    return null
  }
}

module.exports = { DEFAULT_BASE_URL, Config: createConfigSchema(), createConfigSchema }