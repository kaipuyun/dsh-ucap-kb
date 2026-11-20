/**
 * dsh-ucap-kb 配置加载。
 *
 * 默认值来自 config/default.json（随包发布），插件加载时与 DSH 传入的
 * config（包内 cordis.patch.yml + 用户 profile patch 合成后的结果）深合并。
 *
 * DSH 的 patch 语义是「config 整体替换，不深合并」，所以用户 patch 只写
 * 差异字段时，其余字段由这里的默认值兜底。
 *
 * 兼容旧的扁平写法：config.baseUrl → config.server.baseUrl。
 */

const DEFAULTS = require('../config/default.json')

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

function clone(value) {
  if (Array.isArray(value)) return value.map(clone)
  if (isPlainObject(value)) {
    const out = {}
    for (const [key, item] of Object.entries(value)) out[key] = clone(item)
    return out
  }
  return value
}

/** 深合并：对象递归；数组与标量整体替换；undefined 不覆盖默认值。 */
function deepMerge(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override === undefined ? clone(base) : clone(override)
  }
  const out = {}
  for (const [key, value] of Object.entries(base)) out[key] = clone(value)
  for (const [key, value] of Object.entries(override)) {
    if (value === undefined) continue
    out[key] = isPlainObject(value) && isPlainObject(out[key])
      ? deepMerge(out[key], value)
      : clone(value)
  }
  return out
}

function normalize(overrides) {
  if (!isPlainObject(overrides)) return {}
  const out = clone(overrides)
  if (out.baseUrl !== undefined) {
    if (out.server === undefined) out.server = {}
    if (isPlainObject(out.server) && out.server.baseUrl === undefined) {
      out.server.baseUrl = out.baseUrl
    }
    delete out.baseUrl
  }
  return out
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value)
    for (const item of Object.values(value)) deepFreeze(item)
  }
  return value
}

/** 合并默认值与运行时覆盖，返回冻结的完整配置。 */
function loadConfig(overrides) {
  return deepFreeze(deepMerge(DEFAULTS, normalize(overrides)))
}

module.exports = { loadConfig, deepMerge, DEFAULTS }