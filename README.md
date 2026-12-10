# 开悟知识库（dsh-ucap-kb）

[开普云开悟知识库](https://ai.ucap.com.cn/ai-app-assistant/)（dsh-ucap-kb）是一个开箱即用的开源插件，把开悟知识库完整接入 DeepSeek Harness（DSH）。

安装后，DSH 侧边栏会多一个「开悟知识库」入口：你可以在面板里浏览和管理知识库、上传与删除文件、做语义搜索测试；同时在对话里，agent 也能通过一组工具直接读写知识库。**让 DSH 既能「看」知识库，也能「用」知识库**。

## 这个插件能做什么

- **知识库管理**：新建 / 编辑 / 删除知识库，进入详情后可管理文件夹与文件（上传、移动、下载、预览、删除）。
- **语义搜索测试**：输入问题直接看检索召回了哪些原文片段，用来验证文档解析、切片质量、检索召回与上下文扩展效果；支持按知识库筛选检索范围；不选则默认检索全部知识库。
- **Agent 工具**：知识库列表、新建 / 删除、文件列表、上传、建文件夹、删文件等能力同时暴露给 agent，对话中可直接调用（删除类操作强制二次确认）。
- **预览与下载**：PDF 用浏览器原生渲染，DOC/DOCX、XLS/XLSX、MD/TXT 走纯前端渲染。

## 安装

前置要求：Node.js >= 18，且已安装 DeepSeek Harness（DSH）。

在目标 profile 里安装插件（`web` 是 DSH 自带的 web profile，按需替换成你的 profile 名）：

```bash
dsh plugin --profile web add dsh-ucap-kb
```

本地开发可直接装 tgz 或目录：

```bash
dsh plugin --profile web add ./dsh-ucap-kb-1.0.0.tgz
```

安装完成后重启 DSH（`dsh web`），侧边栏就会出现「开悟知识库」入口。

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

## 能力详解

面板有两个 tab：**知识库** 和 **语义搜索测试**。

### 知识库 tab

| 能力 | 面板位置 | agent 工具 |
|---|---|---|
| 知识库列表 | 知识库卡片 | `ucap_kb_list_knowledge_bases` |
| 语义检索（返回原文片段） | 语义搜索测试 tab | `ucap_kb_search_knowledge` |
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
| 文件下载 | 文件行下载按钮 | `ucap_kb_download_kb_file` |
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

## 免费空间容量

当前免费版本相关配额为：

| 项目     | 限制    |
|--------|-------|
| 知识库数量  | 10 个  |
| 文件数量   | 200 个 |
| 文件容量   | 2 GB  |
| 知识库有效期 | 180 天 |

**单个文件大小上限**：

| 类型 | 上限 |
|---|---|
| PDF、DOC、DOCX | 150 MB |
| Markdown、TXT、XLS、XLSX | 10 MB |

> 注：数量/容量/有效期限制来自开悟 SaaS 侧，插件不额外放宽；超出时以服务端返回的错误为准。

## 项目结构

```
dsh-ucap-kb/
├── config/
│   └── default.json        默认配置：接口路径 / 超时 / 分页 / 上限 / 工具名 / 客户端参数
├── lib/
│   ├── index.js            宿主半：agent 工具 + /api/ucap-kb/* 路由 + 系统提示注入
│   ├── client.js           浏览器半：侧边栏入口 + 主区面板
│   ├── ucap-kb-api.js      开悟 HTTP 客户端（只依赖 Node 内置模块）
│   ├── config.js           默认值加载 + 深合并 + 扁平 baseUrl 兼容
│   ├── schema.js           DSH 配置 schema（接口与授权页默认值，界面隐藏）
│   ├── store.js            密钥存取（凭证服务，退化到文件）
│   └── viewer.bundle.js    预览引擎构建产物（open-file-viewer）
├── build/
│   ├── viewer.src.js       预览引擎入口（重新构建用）
│   └── build-viewer.mjs    预览引擎构建脚本（esbuild）
├── test/                   单元 / 冒烟测试（verify-* 与 smoke-*）
├── docs/                   README 配图
├── locale/                 中英文文案（zh.json / en.json）
├── cordis.patch.yml        bundle patch
├── icon.svg                插件图标
├── package.json
└── README.md
```

## 致谢

- [open-file-viewer](https://github.com/xushanpei/open-file-viewer) —— 提供纯前端文档预览能力（MIT）
- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) —— 插件宿主

## License

[MIT](./LICENSE) © 2026 ucap
