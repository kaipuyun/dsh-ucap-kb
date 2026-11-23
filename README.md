# 开普云知识库

把开普云（Kaipu Cloud）的知识库接进 DeepSeek Harness：浏览与管理知识库/文件夹、上传文件、删除文件、在知识库里做语义检索。

## 认证

只用一个请求头：`x-api-key`。

这个密钥需要你手动取一次：登录开普云助手网页版，按 F12 打开开发者工具，在任意一个接口请求的请求头里复制 `x-api-key` 的值。面板里**只填这一个密钥**，点「连接并保存」即可。

- 服务地址由 `lib/schema.js` 提供默认值（生产地址 `https://ai.ucap.com.cn/ai-app-assistant/api`，配置界面隐藏）。
- 如需指向其它环境，在个人 profile 的 `cordis.patch.yml` 里按 `id: dsh-ucap-kb` 覆盖 `config.baseUrl`。
- 密钥保存在 DSH 的凭证服务里（键来自 `host.credentials.key`，默认 `dsh-ucap-kb/api-key`），不写进配置文件、界面或 schema；凭证服务不可用时退回 `~/.dsh-ucap-kb/credentials.json`（权限 600）。

保存时会先用它拉一次知识库列表做验证，验证不通过就不会落盘。密钥失效后重新粘贴一次即可，不用重启 DSH。

### 密钥过期 / 失效

服务端对失效密钥返回 HTTP 401，body 一般是 `{"success":true,"code":401,"message":"Token失效，请重新登录!"}`（填错则是 `token非法无效!`）。插件把它归成两类：`auth_expired`（过期/失效）和 `auth_invalid`（非法），两者都算鉴权错误，处理方式一致：

- **打开面板时**：`/api/ucap-kb/status` 会顺手校验一次密钥，失效就直接进「重新绑定开普云账号」页，不会先给你一个点不动的主界面。
- **使用过程中失效**：主界面顶部出现常驻横幅「x-api-key 已过期，请重新绑定开普云账号。」+「重新绑定」按钮，点开同样到绑定页；头部徽标同时变成「需重新绑定」。重新保存成功后横幅自动消失、数据自动重载。
- **agent 工具**：返回 `ok:false, error:"auth_expired", needToken:true, needBind:true, expired:true, hint:"…请重新绑定开普云账号…"`，模型会据此提醒用户去面板重新绑定。
- 网络/服务不可达**不会**被误判成密钥失效（`tokenValid: null`），只有真正 401 才引导重新绑定。

## 能力

| 能力 | 面板位置 | agent 工具 |
|---|---|---|
| 知识库列表 | 左侧列表 | `ucap_kb_list_knowledge_bases` |
| 新建知识库 | 左侧列表顶部「+」 | `ucap_kb_create_knowledge_base` |
| 删除知识库 | 左侧列表每行的「×」 | `ucap_kb_delete_knowledge_base` |
| 文件列表（含子文件夹、名称/状态筛选） | 「文件」页 | `ucap_kb_list_kb_files` |
| 上传文件 | 「文件」页的「上传文件」 | `ucap_kb_upload_kb_file` |
| 新建文件夹 | 「文件」页的「新建文件夹」 | `ucap_kb_create_folder` |
| 删除文件 / 文件夹 | 「文件」页每行的「删除」 | `ucap_kb_delete_kb_file` |
| 文件夹面包屑导航 | 「文件」页顶部 `全部文件 / 文件夹…` | — |
| 文件下载 | 「文件」页每行的「下载」 | — |
| 文件预览 | 「文件」页每行的「预览」 | — |
| 知识库语义检索 | 「检索」页 | `ucap_kb_search_knowledge` |

删除是破坏性的：面板里要再点一次「确认删除」；agent 侧必须显式传 `confirm: true`，否则只返回一句「请先向用户确认」。

## 新增 / 删除知识库与文件夹

| 能力 | 上游接口 |
|---|---|
| 新增知识库 | `POST /api/v1/kb/add`，body：`{ name, description, graphFlag: "0", dataType: "1", moduleType: "5" }` |
| 删除知识库 | `DELETE /api/v1/kb/delete?id=` |
| 新增文件夹 | `POST /api/v1/kbdoc/add?kbId=`，body：`{ name, type: 1, parentId }` |
| 删除文件夹/文件 | `DELETE /api/v1/kbdoc/delete?id=`（与删除文件共用） |

`moduleType=5` 表示知识库，`dataType=1` 表示普通库，`graphFlag=0` 表示不启用知识图谱；`type=1` 表示文件夹（`2` 是文件）。删除知识库不可恢复，会连同库内所有文件一起删除。

## 检索是怎么工作的

检索调用 `POST /api/v1/model/chatForSearch`（**普通 JSON，非流式**）。报文分两种情况。

**选中知识库**（`vars.knowledges` 是助手知识库 ID 字符串数组）：

```json
{
  "moduleType": "3",
  "query": "新冠",
  "promptCode": "pmt_point_000003",
  "templateCode": "tpl_point_000003",
  "vars": {
    "knowledges": ["助手ID1", "助手ID2"]
  }
}
```

**检索全部知识库**（不传 `vars`，由服务端自行解析当前用户的全部可见知识库）：

```json
{
  "moduleType": "3",
  "query": "新冠",
  "promptCode": "pmt_point_000003",
  "templateCode": "tpl_point_000003"
}
```

返回外层是 `{ success, code, message, result, timestamp }`。`result` 可能是 JSON 对象/数组，也可能是 JSON 字符串或纯文本，插件统一用 `parseContent` 兼容三种分片形态：

| 形态 | 例子 |
|---|---|
| 分片数组 | `[ {...}, {...} ]` |
| shards 包装 | `{ "shards": [ {...} ], "content": "整篇文档正文" }` |
| 按 pointId 分组 | `{ "<pointId>": [ {...} ], "<pointId2>": [ {...} ] }` |

每片带 `fileName` + 原文 `content` + `pointId`（分片级唯一，用它去重）。包装里的 `content` 是整篇文档正文，不是模型答案，不能当答案拼进去。

**接口失败原样透传**：`success=false`（包括「检索结果为空」）会直接把服务端 `message` 返回给面板和 agent，不吞成空结果。

不选库时返回 `scope: "all"`，只查指定库时返回 `scope: "selected"`；显式选库时，个别库不存在/不可用会被跳过并记在 `skippedKnowledgeBaseIds`，其余库照常检索。

### 文件列表按名称过滤

`kbdoc/list` 的 `name` 不是裸词模糊匹配，而是平台自己的通配符语法，**必须写成 `*关键词*`**。插件在 `listKnowledgeBaseDocs` 里自动补 `*`（`wildcardName`），所以面板输入框和 `ucap_kb_list_kb_files` 的 `name` 都直接传裸关键词即可；已经带 `*` 的不会重复包装。

`kb/list` 恰好相反——它是裸词模糊匹配，传 `*多库*` 会 0 条，所以只有文件列表补通配符，知识库列表保持原样。

### 文件状态与入库进度

文件列表的状态列是「彩色圆点 + 文案」：

| 状态值 | 文案 | 圆点 |
|---|---|---|
| `0` | 未处理 | 灰色 `#9ca3af` |
| `1` | 处理中 | 蓝色 `#2563eb`（带呼吸动画） |
| `2` | 处理完成 | 绿色 `#16a34a` |
| `-3` | 处理失败 | 红色 `#dc2626` |

「进度」列显示百分比 + 迷你进度条，颜色跟随状态。

**进度是轮询来的**：只要列表里还有「未处理 / 处理中」的文件，面板就会按 `client.poll.docProgressMs`（默认 4 秒）调一次：

```
GET /api/v1/kbdoc/getStatusByCorpus?ids=<文件 id,逗号分隔>
→ result: [{ id, status, progress, name, fileType, mpCorpusId }]   // progress 0-100
```

把进度合并回列表；没有待处理文件时轮询自动停止。已入库（`status=2`）的文件不重复查。`ucap_kb_list_kb_files` 工具也会返回 `statusCode` 和 `progress`。

## 上传是怎么工作的

开普云的上传是**两步**，插件按同样顺序走（`lib/ucap-kb-api.js` 的 `uploadDocument`）：

1. **传文件本体** —— `POST /sys/common/uploadCorpus`，`multipart/form-data`，两个字段：

   | 字段 | 值 |
   |---|---|
   | `file` | 文件字节 + 文件名 + 对应 Content-Type |
   | `biz` | 落盘目录，约定 `/app-admin/corpus/YYYYMMDD`（插件按当天日期自动生成） |

   返回 `result: { fileName, cacheKey, fileSize, url }`。字段叫 `url` 不是 `downloadLink`；`fileSize` 是**字符串**（`"46"`），而 `kbdoc/list` 里的 `fileSize` 是 number。

2. **登记成语料** —— `POST /api/v1/kbdoc/addBatch?kbId=<kbId>`，body 是数组：

   ```json
   [{ "name": "文件名.xlsx", "downloadLink": "<第一步的 url>", "type": 2, "parentId": "0" }]
   ```

面板里「上传文件」支持多选，串行一个个传；浏览器把文件字节直接 POST 给宿主半的 `/api/ucap-kb/upload`，文件名走 `x-file-name` 头（URL 编码），不套 multipart。agent 侧 `ucap_kb_upload_kb_file` 直接读本机路径。

**上传白名单与单文件上限**（`config/default.json → doc.upload`，浏览器与宿主共用同一份）：

| 类型 | 上限 |
|---|---|
| PDF、DOC、DOCX | 150 MB |
| Markdown、TXT、XLS、XLSX | 10 MB |
| 其它类型（PPT、图片、ZIP、CSV、SVG、音视频等） | 拒绝上传 |

浏览器选中文件后先整批预检，超限/不支持直接提示并中止；宿主侧再按 `x-file-name` 和真实字节数校验一次。

上传链路是 **uploadCorpus → addBatch → 刷新列表**，列表里会多出新文件（状态「未处理」，随后轮询进度）。因为 host 半是 DSH 启动时加载的，**新增/修改 `/api/ucap-kb/*` 路由后必须重启 DSH**；如果面板提示「上传接口不存在」，就是还没重启。

### 文件大小（fileSize）

大小**不是**上传后立刻就能读到的：

| 时机 | 有没有 fileSize |
|---|---|
| 第一步 `uploadCorpus` 返回 | 有（字符串字节数） |
| 刚 `addBatch` 完，`kbdoc/list` | **没有**（`status=0`，还没解析） |
| 解析入库完成（`status=2`）后 | 有（number 字节数） |
| `getStatusByCorpus`（进度轮询） | **不带** fileSize |

所以列表里「大小」列的处理是：

- 宿主侧 `normalizeDoc` 把 `fileSize` 统一成 number（兼容 string），并附一份 `sizeText`（`15.7 KB` / `6.8 MB` / `1.2 GB`）；
- 刚上传的文件用**上传接口返回的字节数**先顶上，不会空着；
- 面板发现「进度轮询结束」时会再拉一次列表，用服务端真实的 `fileSize` 覆盖掉兜底值。

## 下载与预览

上游下载接口是 `GET /api/v1/kbdoc/download?id=`，和其它接口一样用 `x-api-key` 鉴权。浏览器不能直接带这个头，所以由宿主代理：

| 路由 | 作用 |
|---|---|
| `GET /api/ucap-kb/file?id=&name=&mode=attachment` | 下载原文件（`Content-Disposition: attachment`） |
| `GET /api/ucap-kb/file?id=&name=&mode=inline` | 内联给预览用，转发 `Range`（支持 206） |
| `GET /api/ucap-kb/preview?id=&name=` | 预览页（iframe 挂载） |
| `GET /api/ucap-kb/viewer.js` | 预打包的预览引擎（按需加载，长缓存） |

- token 只在宿主侧使用，浏览器拿到的只是同源 `/api/ucap-kb/*` 地址。
- 上游把文件标成 `application/octet-stream` 时，按扩展名补正确的 `Content-Type`，PDF 才能直接在浏览器里看。
- HTML 即使出现在上游，也强制按 `text/plain` 返回，避免同源 XSS。
- 预览能力：PDF 用浏览器原生；DOC/DOCX、XLS/XLSX、MD/TXT 用 [open-file-viewer](https://github.com/xushanpei/open-file-viewer) 纯前端渲染。老式 `.doc` 由内置的 msdoc 渲染器处理，复杂排版/图表可能与原文件不完全一致，渲染失败时会提示下载。
- 选择纯前端而不是 kkfileview 的原因：kkfileview 由服务器主动拉文件，而 DSH 跑在用户本机（localhost），kkfileview 回连不到；并且下载接口要求 `x-api-key` 请求头，kkfileview 无法携带，只能暴露无鉴权地址，风险更大。

预览引擎是构建产物（`lib/viewer.bundle.js`，随包发布）。需要重新构建时：

```bash
pnpm install
node build/build-viewer.mjs
```

## 面板

- 侧边栏多一个图标，点开是主区面板。
- 左侧勾选知识库（决定检索范围），点击库名进入文件列表；「+」新建知识库，每行「×」删除知识库。
- 「文件」页可上传文件、新建文件夹、删除文件/文件夹，支持名称和状态筛选。
- 顶部面包屑 `全部文件 / 文件夹1 / 文件夹2` 可直接点任意一级跳转；文件行可「预览」「下载」。
- 首次使用、或者密钥已失效时，一进面板就是绑定页：**只填 x-api-key**，不用填服务地址。
- 使用中密钥过期会在顶部弹横幅，点「重新绑定」回到绑定页。
- 「断开」会删掉保存的凭证。

## 配置

配置分三层：

| 层 | 位置 | 归属 | 升级插件 |
|---|---|---|---|
| baseUrl 默认值 | `lib/schema.js`（配置界面隐藏） | 插件包 | 会被还原 |
| 其余默认值 | `config/default.json` | 插件包 | 会被还原 |
| 用户覆盖 | `profiles/web/cordis.patch.yml` 按 `id: dsh-ucap-kb` 写的 `config` | 用户 | 保留 |

用户在 profile patch 里**只写差异字段**即可，未写的字段由默认值兜底：

```yaml
- id: dsh-ucap-kb
  config:
    baseUrl: https://ai.ucap.com.cn/ai-app-assistant/api
```

改超时或分页：

```yaml
- id: dsh-ucap-kb
  config:
    search:
      timeoutMs: 120000
    doc:
      list:
        pageSize: 50
```

主要配置分组（完整字段见 `config/default.json`）：

| 分组 | 内容 |
|---|---|
| `server` | `tokenHeader`（固定 `x-api-key`） |
| `knowledgeBase` / `doc` | 各上游接口 `url`（含 `download`）、分页、缓存、上传目录与白名单/限额、超时 |
| `preview` | `enabled`、`viewerVersion` |
| `search` | `url`、`param`（moduleType/promptCode/templateCode）、`timeoutMs`、`result`（工具/面板返回条数与片段长度） |
| `http` | 默认超时、JSON 请求体上限 |
| `host` | 路由前缀与动作、系统提示、工具名、状态文案、凭证键 |
| `client` | 轮询间隔、分页、状态颜色 |

浏览器半不直接读取这些文件：宿主通过 `GET /api/ucap-kb/config` 下发客户端需要的路径与参数，`lib/client.js` 里只保留这一个引导路径常量。

## 回归验证

```
node test/verify-config.js          # 配置契约（URL / 参数 / 路由 / 工具名）
node test/verify-kb-folder.js       # 新增/删除知识库、新增/删除文件夹、失败透传（mock）
node test/verify-v2-search-auth.js  # 检索 JSON 报文 + 分片三种形态 + 鉴权错误（mock）
node test/verify-upload.js          # 上传：大小格式化 + multipart（离线）
node test/verify-upload-limits.js   # 上传白名单 + 分类型大小上限（离线）
node test/verify-download.js        # 下载流式接口：Range / 206 / 401（mock）
node test/verify-file-routes.js     # file / preview / viewer.js / config / 上传拦截（mock）
node test/smoke-client-ui.js        # 面板交互（纯 mock）
```

需要真实环境的脚本使用 `UCAP_KB_TOKEN=<x-api-key>` 环境变量。

## 目录

```
config/default.json 默认配置（接口路径 / 超时 / 分页 / 上限 / 工具名 / 客户端参数）
lib/schema.js       DSH 配置 schema（baseUrl 默认值 + hidden）
lib/config.js       默认值加载 + 深合并 + 扁平 baseUrl 兼容
lib/index.js        Host：agent 工具 + /api/ucap-kb/* 路由 + 系统提示注入
lib/ucap-kb-api.js      开普云 HTTP 客户端（只依赖 Node 内置模块）
lib/store.js        密钥的存取（凭证服务，退化到文件）
lib/client.js       浏览器半：侧边栏入口 + 主区面板
lib/viewer.bundle.js 预览引擎构建产物（open-file-viewer）
build/viewer.src.js  预览引擎入口（重新构建用）
build/build-viewer.mjs 预览引擎构建脚本
```