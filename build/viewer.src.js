/**
 * 预览引擎入口：把 @open-file-viewer/core 暴露到 window，供预览页使用。
 * 由 build/build-viewer.mjs 用 esbuild 打成 IIFE，产物是 lib/viewer.bundle.js。
 *
 * 插件取舍：
 *   · 不含 pdfPlugin：PDF 交给浏览器原生 iframe，避免 pdfjs-dist 拖入 Node 原生依赖；
 *   · 不含 image/audio/video/xmind/3d/gis/cad 等插件：上传白名单里没有这些类型；
 *   · officePlugin 自带 docx-preview / mammoth / xlsx / pptx-renderer，纯前端渲染。
 */
import {
  createViewer,
  officePlugin,
  textPlugin,
} from '@open-file-viewer/core'

// CSS 必须作为值取出来挂到 window；只 import 会被 text loader 当成未使用字符串剔除
import viewerCss from '@open-file-viewer/core/style.css'

window.__UCAP_KB_VIEWER__ = {
  createViewer,
  css: viewerCss,
  version: '1.0.0',
  // 专用插件在前，textPlugin 兜底
  makePlugins: () => [
    officePlugin(),
    textPlugin(),
  ],
}