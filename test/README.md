# 测试说明

本目录是插件开发期的回归测试，**不随 npm 包发布**（`package.json` 的 `files` 不含 `test/`），也**不需要 `UCAP_KB_TOKEN`**：所有用例都走本地假上游或纯离线逻辑，不会访问真实的开悟环境。

## 前置条件

- Node.js >= 18
- 在仓库根目录先安装依赖（面板测试需要 `react` / `react-dom` / `jsdom`，已列入 `devDependencies`）：

```bash
pnpm install
```

> 面板测试默认从仓库的 `node_modules` 解析 React/jsdom。若想复用本机 DSH 安装里的版本，可设置
> `DSH_DEPS_DIR` 指向一个同时装有 `react`、`react-dom`、`jsdom` 的 `node_modules`。

## 运行

在仓库根目录逐条执行：

```bash
# 宿主 / 配置 / 接口（离线）
node test/verify-config.js          # 配置契约：默认值、深合并、URL/参数/路由/工具名、凭证格式
node test/verify-kb-folder.js       # 新增/删除知识库、新增/删除文件夹、失败透传（本地假上游）
node test/verify-v2-search-auth.js  # 检索 JSON 报文 + 分片三种形态 + 鉴权错误（本地假上游）
node test/verify-search.js          # 语义检索：一次整批、来源标注、跳过不可用库、工具截断（本地假上游）
node test/verify-upload.js          # 上传：大小格式化、multipart、403/401 区分、工具/路由注册（离线）
node test/verify-upload-limits.js   # 上传白名单 + 分类型大小上限（离线）
node test/verify-download.js        # 下载流式接口：Range / 206 / 401（本地假上游）
node test/verify-file-routes.js     # file / preview / viewer.js / config / 上传拦截（本地假上游）

# 浏览器半（jsdom + 真 React）
node test/smoke-client-render.js    # 面板 SSR：把各 slot 组件渲染一遍，抓 render 期崩溃
node test/smoke-client-saas.js      # 面板交互：四屏状态机 + 知识库/文件 + 选库弹窗 + 结果列表
node test/file-pagination.js        # 文件列表服务端翻页：页码、每页条数、单页不显示页码
```

一次跑全部（等价于 `pnpm test`）：

```bash
pnpm test
```

## 覆盖范围

| 脚本 | 关注点 | 依赖 |
|---|---|---|
| `verify-config.js` | `config/default.json` 默认值与深合并、扁平 `baseUrl` 兼容、`/config` 下发、凭证键 | 无 |
| `verify-kb-folder.js` | `kb/add`、`kb/delete`、`kbdoc/add`、`kbdoc/delete` 报文与宿主路由、删除二次确认 | 无 |
| `verify-v2-search-auth.js` | `chatForSearch` 报文、三种分片形态、`x-api-key`、401 归类、进度接口 | 无 |
| `verify-search.js` | 0/1/多库都只发一次检索、来源库名/文件名、跳过不存在的库、`toolLimit` 截断 | 无 |
| `verify-upload.js` | `formatBytes`/`toBytes`、multipart、上传 403≠401、上传工具 schema | 无 |
| `verify-upload-limits.js` | PDF/DOC/DOCX 150MB、其余 10MB、白名单、大写扩展名兼容 | 无 |
| `verify-download.js` | Range 透传、206/Content-Range、401 归类、下载路径来自配置 | 无 |
| `verify-file-routes.js` | `file`/`preview`/`viewer.js`/`config`、HTML 降级纯文本、上传前置拦截 | 无 |
| `smoke-client-render.js` | 浏览器半 SSR，slot 组件渲染不崩溃 | react、react-dom |
| `smoke-client-saas.js` | 未绑定→授权→主界面、知识库/文件操作、语义搜索与选库、解绑、失效重绑、旧宿主兼容 | react、react-dom、jsdom |
| `file-pagination.js` | 文件列表服务端翻页与 Pager 显示规则 | react、react-dom、jsdom |

## 约定

- 测试通过 `require('../lib/...')` 直接加载插件代码，不需要先构建。
- 所有网络请求都被本地 `http` 服务或 `global.fetch` 拦截；若某个用例访问到真实域名，说明该用例已失效，应修复而不是放行。
- 面板测试用 `process.exit()` 结束进程，因为面板内部有配额刷新定时器。
