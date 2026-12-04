# 开悟知识库（dsh-ucap-kb）

开悟知识库（dsh-ucap-kb）是一个开箱即用的开源插件，把开悟知识库完整接入 DeepSeek Harness（DSH）。

安装后，DSH 侧边栏会多一个「开悟知识库」入口：你可以在面板里浏览和管理知识库、上传与删除文件、做语义搜索测试；同时在对话里，agent 也能通过一组工具直接读写知识库。**让 DSH 既能「看」知识库，也能「用」知识库**。

## 这个插件能做什么

- **知识库管理**：新建 / 编辑 / 删除知识库，进入详情后可管理文件夹与文件（上传、移动、下载、预览、删除）。
- **语义搜索测试**：输入问题直接看检索召回了哪些原文片段，用来验证文档解析、切片质量、检索召回与上下文扩展效果；支持按知识库筛选检索范围；不选则默认检索全部知识库。
- **Agent 工具**：知识库列表、新建 / 删除、文件列表、上传、建文件夹、删文件等能力同时暴露给 agent，对话中可直接调用（删除类操作强制二次确认）。
- **预览与下载**：PDF 用浏览器原生渲染，DOC/DOCX、XLS/XLSX、MD/TXT 走纯前端渲染。

## 快速开始

首次打开「开悟知识库」面板时，会看到「尚未绑定」引导页，按照页面的「授权流程说明」操作即可：

1. 点击「获取授权」，页面会自动跳转到开悟 AI 助手。
2. 登录/注册，完成后自动跳转到「API 密钥」页面。
3. 创建并复制密钥。
4. 回到 DSH 面板，把 API Key 粘贴进输入框，点「验证并完成绑定」。
5. 看到「授权完成」后点「完成」，进入主界面。

![尚未绑定引导页](docs/05-unbound.png)

![粘贴 API Key](docs/04-bind-apikey.png)

![授权完成](docs/06-authorized.png)

> 注：使用中 API Key 失效会提示「需重新绑定」。

## 授权与凭证

未绑定时，面板仅展示授权流程；需先完成鉴权，才能进入主界面使用功能。

| 屏幕 | 内容 |
|---|---|
| 未绑定 | 图标 + 「尚未绑定开悟知识库」+「获取授权」按钮；头部右侧只有「未绑定」徽标 |
| 粘贴 API Key | 跳转卡片（去开悟助手申请）+ API Key 输入框 + 「验证并完成绑定」；右上「取消」 |
| 授权完成 | 绿勾 + 「授权完成」+ 「开悟知识库已成功接入 DeepSeek Harness。」+ 状态/脱敏 Key + 「完成」 |
| 主界面 | 头部（图标 + 标题 + 用量 +「解除绑定」+「已绑定」徽标 +「了解更多」）+ 两个 tab |

- 绑定成功后展示「授权完成」页，点「完成」进主界面；之后再打开面板直接进主界面。
- 「解除绑定」要二次确认，确认后清凭证并回到「尚未绑定」。
- 使用中 Key 失效：顶部出现常驻横幅，头部徽标变成「需重新绑定」。

## 能力详解

面板有两个 tab：**知识库** 和 **语义搜索测试**。

### 知识库 tab

| 能力 | 面板位置 | agent 工具 |
|---|---|---|
| 知识库列表 | 知识库卡片 | `ucap_kb_list_knowledge_bases` |
| 新建知识库 | 「+ 新建知识库」卡片（弹窗） | `ucap_kb_create_knowledge_base` |
| 编辑知识库 | 卡片右下角编辑按钮 / 详情页库名旁的编辑按钮 | — |
| 删除知识库 | 卡片右下角删除按钮（需二次确认） | `ucap_kb_delete_knowledge_base` |
| 文件列表（含子文件夹、名称/状态筛选） | 点卡片进入的文件列表 | `ucap_kb_list_kb_files` |
| 添加文件 | 表格右上「+ 添加文件」 | `ucap_kb_upload_kb_file` |
| 新建文件夹 | 表格右上「新建文件夹」 | `ucap_kb_create_folder` |
| 移动文件 | 文件行「移动」（选目标文件夹，选中项高亮） | — |
| 重命名文件夹 | 文件夹行的编辑按钮（弹窗输入新名称） | — |
| 删除文件 / 文件夹 | 文件行的删除按钮（需二次确认） | `ucap_kb_delete_kb_file` |
| 文件夹面包屑导航 | 表格上方 `全部文件 / 文件夹…` | — |
| 文件下载 | 文件行下载按钮 | — |
| 文件预览 | 文件行预览按钮 | — |

![知识库列表](docs/01-kb-list.png)

![知识库文件管理](docs/02-kb-files.png)

### 语义搜索测试 tab

输入一个问题 → 点「测试」→ 看知识库能召回哪些原文片段，用来验证文档解析、智能语义切片、多路混合召回、检索增强与重排的效果。

- 输入框右侧有设置图标，点开是「选择知识库」弹窗，支持搜索、全选及按需勾选知识库，底栏显示已选数量，并提供「取消/确定」。
- 不选任何知识库时，默认检索全部知识库。
- 选了部分知识库时，只在已选知识库内检索，结果里会标出来源知识库。
- 每条结果是一张卡片：左上角为序号，右侧依次是「来源知识库 › 来源文件」两个标签，下方为命中的原文片段；片段超过 5 行默认折叠，点「展开全部」查看全文。

![语义搜索测试](docs/07-semantic-search.png)

## 使用限制

当前为试用版本，以下为开悟知识库相关使用限制：

| 项目 | 限制 |
|---|---|
| 知识库数量 | 10 个 |
| 单库文件数量 | 200 个 |
| 单库容量 | 1 GB |
| 知识库有效期 | 180 天 |

![用量详情](docs/03-quota-detail.png)

**单个文件大小上限**：

| 类型 | 上限 |
|---|---|
| PDF、DOC、DOCX | 150 MB |
| Markdown、TXT、XLS、XLSX | 10 MB |

> 注：数量/容量/有效期限制来自开悟 SaaS 侧，插件不额外放宽；超出时以服务端返回的错误为准。

## 回归验证

下面这些不碰真实环境（本地假上游或纯离线），可以直接跑：

```
node test/verify-config.js          # 配置契约（URL / 参数 / 路由 / 工具名 / auth）
node test/verify-kb-folder.js       # 新增/删除知识库、新增/删除文件夹、失败透传（本地假上游）
node test/verify-v2-search-auth.js  # 检索 JSON 报文 + 分片三种形态 + 鉴权错误（本地假上游）
node test/verify-search.js          # 语义检索：一次整批检索、来源标注、跳过不可用库（本地假上游）
node test/verify-upload.js          # 上传：大小格式化 + multipart（离线）
node test/verify-upload-limits.js   # 上传白名单 + 分类型大小上限（离线）
node test/verify-download.js        # 下载流式接口：Range / 206 / 401（本地假上游）
node test/verify-file-routes.js     # file / preview / viewer.js / config / 上传拦截（本地假上游）
node test/smoke-client-render.js    # 面板 SSR：真实 React 把各 slot 组件渲染一遍（抓 render 期崩溃）
node test/smoke-client-saas.js      # 面板交互：四屏状态机 + 选库弹窗 + 结果列表（jsdom + 真 React）
node test/smoke-api.js              # HTTP 客户端直连：知识库列表 / 文件列表 / 详情 / 检索
node test/smoke-host.js             # Host 接线：工具注册 + 全部 /api/ucap-kb/* 路由
node test/smoke-search-delete.js    # 检索 + 建临时文件夹再删掉（自清理）
node test/verify-multikb.js         # 多库批量检索：1 / 10 / 15 个库、混入不存在的库
node test/verify-name-and-all.js    # 文件名过滤 + 不选库即查全部
node test/verify-host-multibk.js    # 经真实注册的 ucap_kb_search_knowledge 做多库检索
```

## 目录

```
config/default.json 默认配置（接口路径 / 超时 / 分页 / 上限 / 工具名 / 客户端参数）
lib/schema.js       DSH 配置 schema（接口与授权页默认值，界面隐藏）
lib/config.js       默认值加载 + 深合并 + 扁平 baseUrl 兼容
lib/index.js        Host：agent 工具 + /api/ucap-kb/* 路由 + 系统提示注入
lib/ucap-kb-api.js  开悟 HTTP 客户端（只依赖 Node 内置模块）
lib/store.js        密钥的存取（凭证服务，退化到文件）
lib/client.js       浏览器半：侧边栏入口 + 主区面板
lib/viewer.bundle.js 预览引擎构建产物（open-file-viewer）
build/viewer.src.js  预览引擎入口（重新构建用）
build/build-viewer.mjs 预览引擎构建脚本
```
