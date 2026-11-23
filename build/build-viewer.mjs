/**
 * 构建预览引擎：把 build/viewer.src.js 打成单文件 IIFE → lib/viewer.bundle.js
 *
 * 用法：
 *   pnpm install                 # 安装 devDependencies（esbuild + @open-file-viewer/core）
 *   node build/build-viewer.mjs
 *
 * 如果依赖装在别处，可用 OFV_NODE_MODULES 指向其 node_modules：
 *   OFV_NODE_MODULES=/path/to/node_modules node build/build-viewer.mjs
 *
 * 产物随包发布（lib/viewer.bundle.js），普通用户不需要构建。
 */
import { build } from 'esbuild'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
const entryPoint = process.env.OFV_ENTRY || path.join(here, 'viewer.src.js')
const outFile = process.env.OFV_OUT || path.join(root, 'lib', 'viewer.bundle.js')
const nodePaths = process.env.OFV_NODE_MODULES ? [process.env.OFV_NODE_MODULES] : undefined

/**
 * 把 Node 内置模块替换成空桩。
 * 部分渲染库里的 Node 分支浏览器用不到，给个空对象即可。
 */
function nodeBuiltinStub() {
  const BUILTINS = new Set([
    'fs', 'path', 'os', 'util', 'stream', 'buffer', 'url', 'http', 'https',
    'zlib', 'crypto', 'events', 'assert', 'querystring', 'child_process',
    'node:fs', 'node:path', 'node:os', 'node:util', 'node:stream',
    'node:buffer', 'node:url', 'node:http', 'node:https', 'node:zlib',
    'node:crypto', 'node:events', 'node:assert',
  ])
  const NATIVE_STUBS = /^(@napi-rs\/canvas|canvas|sharp|skia-canvas)/
  return {
    name: 'node-builtin-stub',
    setup(b) {
      const filter = /^(node:)?(fs|path|os|util|stream|buffer|url|http|https|zlib|crypto|events|assert|querystring|child_process)$/
      b.onResolve({ filter }, (args) => {
        if (BUILTINS.has(args.path)) return { path: args.path, namespace: 'node-stub' }
        return null
      })
      b.onResolve({ filter: NATIVE_STUBS }, (args) => ({ path: args.path, namespace: 'node-stub' }))
      b.onResolve({ filter: /\.node$/ }, (args) => ({ path: args.path, namespace: 'node-stub' }))
      b.onLoad({ filter: /.*/, namespace: 'node-stub' }, () => ({
        contents: 'export default {}; export const promises = {}; export const createCanvas = () => null;',
        loader: 'js',
      }))
    },
  }
}

/** pdfPlugin 的 peer 依赖不打包（我们不用 pdfPlugin） */
function optionalExternal() {
  return {
    name: 'optional-external',
    setup(b) {
      b.onResolve({ filter: /^(pdfjs-dist)(\/.*)?$/ }, (args) => ({ path: args.path, external: true }))
      b.onResolve({ filter: /^@napi-rs\/canvas$/ }, (args) => ({ path: args.path, external: true }))
    },
  }
}

console.log('[build-viewer] 打包预览引擎…')

const result = await build({
  entryPoints: [entryPoint],
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: ['chrome100', 'firefox100', 'safari15'],
  minify: true,
  write: false,
  legalComments: 'none',
  loader: { '.css': 'text' },
  define: { 'process.env.NODE_ENV': '"production"' },
  nodePaths,
  plugins: [nodeBuiltinStub(), optionalExternal()],
  logLevel: 'warning',
})

const jsFiles = result.outputFiles.filter((f) => !f.path.endsWith('.css'))
const code = jsFiles.sort((a, b) => b.text.length - a.text.length).map((f) => f.text).join('\n')
if (!code) throw new Error('构建失败：没有产出 JS')

const banner = '/* 自动生成，请勿直接编辑。源码：build/viewer.src.js；重新构建：node build/build-viewer.mjs */\n'
fs.writeFileSync(outFile, banner + code)
console.log('[build-viewer] 产出 ' + outFile + ' (' + (code.length / 1024).toFixed(0) + ' KB)')