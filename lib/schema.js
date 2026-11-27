/**
 * DSH 插件配置 schema。
 *
 * 只声明两个「环境值」，都带生产默认值且对配置界面隐藏：
 *   · baseUrl              接口基址（所有请求的前缀）
 *   · auth.authorizeUrl    去开悟助手申请 API Key 的页面地址
 *
 * 它们不是用户偏好，而是构建决策——对外发布的包开箱即用连生产，终端用户不需要配。
 *
 * 本地联调 dev / test 时，在个人 profile 的 `cordis.patch.yml` 里按
 * `id: dsh-ucap-kb` 成对覆盖：
 *
 *   config:
 *     baseUrl: http://<接口主机>:<端口>
 *     auth:
 *       authorizeUrl: http://<页面主机>/<页面路径>/#/secretkey?source=dsh
 *
 * 密钥（x-api-key）不在这里声明，统一走 ctx.credentials。
 */

const fs = require('fs')
const os = require('os')
const path = require('path')

// 生产环境。内网 dev / test 地址不随包发布，开发者在自己的 profile 里
// 同时覆盖 baseUrl 与 auth.authorizeUrl，见文件头注释。
const DEFAULT_BASE_URL = 'https://ai.ucap.com.cn/ai-app-assistant/api'
const DEFAULT_AUTHORIZE_URL = 'https://ai.ucap.com.cn/ai-app-assistant/#/secretkey?source=dsh'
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
      auth: Schema.object({
        authorizeUrl: Schema.string().default(DEFAULT_AUTHORIZE_URL).hidden(),
      }).hidden(),
    })
  } catch {
    return null
  }
}

module.exports = {
  DEFAULT_BASE_URL,
  DEFAULT_AUTHORIZE_URL,
  Config: createConfigSchema(),
  createConfigSchema,
}
