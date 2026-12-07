/**
 * 浏览器半的渲染冒烟测试：用真实的 React + SSR 把注册到 slot 的组件渲染一遍。
 * 首屏只走「加载中」分支（effect 在 SSR 里不跑），主要用来抓 render 期的崩溃。
 */

const path = require('path')

// React 不随插件发布：优先 DSH_DEPS_DIR，其次仓库自己的 node_modules（与 smoke-client-saas 一致）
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

const React = require(resolveDep('react'))
const ReactDOMServer = require(resolveDep('react-dom/server'))

let captured = null
global.window = { __ModuleLoader__: { load: (def) => { captured = def } } }

require('../lib/client.js')
if (!captured) throw new Error('client.js 没有调用 ModuleLoader.load')
console.log('module id =', captured.id)

const mod = captured.factory((id) => {
  if (id === 'react') return React
  throw new Error('未预期的 require：' + id)
})
console.log('factory 返回：', Object.keys(mod).join(', '), '| inject =', JSON.stringify(mod.inject))

const registered = []
const fakeCtx = {
  get: () => undefined,
  effect: (fn) => { fn(); return () => {} },
  // 可选依赖注入：client.js 会 ctx.inject(['pluginNavigation'], cb)，旧宿主没有该服务时传 undefined
  inject: (names, cb) => cb({ pluginNavigation: undefined, effect: (fn) => { fn(); return () => {} } }),
  slots: {
    inject: (key, cb) => { cb(); return () => {} },
    register: (opts, comp) => { registered.push({ opts, comp }); return () => {} },
  },
}
mod.apply(fakeCtx)
console.log('注册的 slot：', registered.map((r) => r.opts.name + '（' + (r.opts.id || r.opts.key) + '）').join(', '))

for (const r of registered) {
  const props = r.opts.name === 'sidebar.panellist' ? { size: 20, active: false } : {}
  const el = React.createElement(r.comp, props)
  const html = ReactDOMServer.renderToStaticMarkup(el)
  console.log('\n=== ' + r.opts.name + ' 渲染 ' + html.length + ' 字符')
  console.log(html.slice(0, 260))
  if (!html) throw new Error(r.opts.name + ' 渲染出空内容')
}
console.log('\n全部组件渲染通过')