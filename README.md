# 开悟知识库

把开悟（Kaiwu）的知识库接进 DeepSeek Harness：在开悟 AI 助手申请一个 API Key 完成授权，然后在面板里浏览与管理知识库/文件夹、上传删除文件，并用「语义搜索测试」检验检索召回效果。

面板是 SaaS 版：授权走「开悟 AI 助手 → API 密钥页面 → 粘贴回 DSH」，文件管理与检索能力沿用企业版，样式也保持企业版不变。

## 授权

只用一个请求头：`x-api-key`，值就是开悟助手里申请到的 API Key。

面板是四屏状态机，未绑定的时候**只显示授权流程、不显示 tab**：

| 屏幕 | 内容 | 出图 |
|---|---|---|
| 未绑定 | 图标 + 「尚未绑定开悟知识库」+「获取授权」按钮；头部右侧只有「未绑定」徽标 | kb2 |
| 粘贴 API Key | 跳转卡片（去开悟助手申请）+ API Key 输入框 + 「验证并完成绑定」；右上「取消」 | kb3 |
| 授权完成 | 绿勾 + 「授权完成」+ 「开悟知识库已成功接入 DeepSeek Harness。」+ 状态/脱敏 Key + 「完成」 | kb4 |
| 主界面 | 头部（图标 + 标题 + 「解除绑定」+「已绑定」徽标）+ 两个 tab | kb1 |

- 点「获取授权」会**直接新开**开悟助手的「API 密钥」页，同时面板切到粘贴页；粘贴页里那张卡片也可以再点一次。
- 因为各环境的页面前缀不同，**授权地址按环境整包切换**：`lib/schema.js` 里给生产默认值，
  内网联调时由部署方在 profile 里成对覆盖 `baseUrl` + `auth.authorizeUrl`（见下）。
  只配一半时卡片会置灰并提示「未配置授权地址，请联系管理员」，不会点了没反应。
- 「验证并完成绑定」会先拿这把 Key 打一次 `GET /api/v1/kb/list?pageSize=1`：验证不通过就不落盘，所以不会存进一把错 Key。
- 绑定成功后**只在这一次**展示「授权完成」页，点「完成」进主界面；之后再打开面板直接进主界面。
- 「解除绑定」要二次确认，确认后清凭证并回到「尚未绑定」。
- 使用中 Key 失效（401）：直接回到粘贴页，顶部出现常驻横幅，头部徽标变成「需重新绑定」。
- 校验失败时除了服务端原话，还会附一句兜底提示：
  「如果确认 API Key 没贴错，可能是当前环境还没有开放 API Key 申请，请联系管理员。」——
  `/secretkey` 的接口还没上线时，用户不至于以为是自己贴错了。

密钥存在 DSH 的凭证服务里（键来自 `host.credentials.key`，默认 `dsh-ucap-kb/api-key`），不写进配置文件、界面或 schema；凭证服务不可用时退回 `~/.dsh-ucap-kb/credentials.json`（权限 600）。界面上只显示脱敏值：**前 6 位 + `****` + 后 4 位**。

### 环境地址

包里只带**生产**这一套值，都在 `lib/schema.js` 且对配置界面隐藏：

| 配置项 | 含义 | 生产默认值 |
|---|---|---|
| `baseUrl` | 接口基址（所有请求的前缀） | `https://ai.ucap.com.cn/ai-app-assistant/api` |
| `auth.authorizeUrl` | 去开悟助手申请 API Key 的页面 | `https://ai.ucap.com.cn/ai-app-assistant/#/secretkey?source=dsh` |

终端用户零配置，开箱即连生产。

内网 dev / test 的地址**不随包发布**，需要时向维护者索取，在自己的 profile 里**成对**覆盖（见「配置」章节）。两项必须一起给：接口地址和页面地址不保证同源同前缀（内网接口不经过 nginx，端口和路径都对不上），推导不出来。

只配一半时，宿主判定为「接口和授权页不在同一个环境」：**不下发**授权页地址，面板把按钮置灰并提示「未配置授权地址」，启动日志里还会打出这两项的实际值。两个方向都会拦：

| 配错的方式 | 不拦的后果 |
|---|---|
| 只改 `baseUrl`（授权页还是生产） | 在 dev 里点「获取授权」，打开的却是生产页面 |
| 只改授权页（接口还在生产） | 从内网页面拿到 key，却拿去做生产校验，界面只说「API Key 无效」，完全误导 |

## 能力

面板有两个 tab：**知识库** 和 **语义搜索测试**。

### 知识库 tab

知识库是**卡片网格**（图标 + 名称 / 简介 / 「创建于 …」+ 编辑、删除，「新建知识库」虚线卡片，右上搜索框，超过 10 个出分页），点卡片进库详情；详情页是「‹ 返回知识库」+ 库名（可编辑）+ 创建于 + 搜索 / 状态筛选 / 新建文件夹 / 添加文件 + 面包屑 + 文件表格：

| 能力 | 面板位置 | agent 工具 |
|---|---|---|
| 知识库列表 | 卡片网格 | `ucap_kb_list_knowledge_bases` |
| 新建知识库 | 网格末尾的「+ 新建知识库」卡片（弹窗） | `ucap_kb_create_knowledge_base` |
| 编辑知识库 | 卡片右下角铅笔 / 详情页库名旁的铅笔 | — |
| 删除知识库 | 卡片右下角垃圾桶（二次确认） | `ucap_kb_delete_knowledge_base` |
| 文件列表（含子文件夹、名称/状态筛选） | 点卡片进入的文件表格 | `ucap_kb_list_kb_files` |
| 添加文件 | 表格右上「+ 添加文件」 | `ucap_kb_upload_kb_file` |
| 新建文件夹 | 表格右上「新建文件夹」 | `ucap_kb_create_folder` |
| 移动文件 / 文件夹 | 文件行「移动」（选目标文件夹） | — |
| 删除文件 / 文件夹 | 文件行垃圾桶（二次确认） | `ucap_kb_delete_kb_file` |
| 文件夹面包屑导航 | 表格上方 `全部文件 / 文件夹…` | — |
| 文件下载 | 文件行下载图标 | — |
| 文件预览 | 文件行眼睛图标 | — |

企业版的「检索」子页已经去掉：检索能力统一挪到「语义搜索测试」tab，避免两个入口、两套选库。

删除是破坏性的：面板里要再点一次「确认删除」；agent 侧必须显式传 `confirm: true`，否则只返回一句「请先向用户确认」。

**权限（跟助手版知识库一致）**：知识库列表的每条记录带 `isOwner` / `editable` / `accessCorpusType`，面板据此决定能不能进、能不能改：

| 字段 | 行为 |
|---|---|
| `isOwner === false` 或 `editable === false` | 卡片右下角**不显示**编辑 / 删除图标 |
| `editable === false` | 卡片点不开（光标 `not-allowed`），提示「该知识库暂无权限查看详情。」 |
| `accessCorpusType === 2`（接入实时语料） | 卡片能看见但点不开，提示「该知识库接入实时语料，无法查看」 |

详情页库名旁的编辑铅笔同样受 `isOwner` / `editable` 控制。分页 8 条/页，和助手版一致。

### 语义搜索测试 tab

输入一个问题 → 点「测试」→ 看知识库能召回哪些原文片段，用来验证解析/切片质量。

- 输入框内部右侧有一个设置图标，点开是「选择知识库」弹窗：搜索、全选（含半选态）、每项显示库名、底栏显示已选数量，`取消/确定`。
- **不选任何库 = 全部知识库**（此时服务端自己解析范围，结果里没有来源库名）。
- 选了库 = 只测这些库，结果每条片段都会带一个灰色的「· 知识库名」。
- 选择范围存在 `localStorage['dsh-ucap-kb/test-scope']`，切 tab、关面板、重启 DSH 都还在。
- 点「测试」是阻塞加载（按钮变「测试中…」），**有多少显示多少、不分页**。
- 结果卡片沿用现有检索结果列表的样式（`#序号` + `来源：文件名` + 片段），空结果给「没有命中片段」，接口报错原样透传服务端的 `message`。

## 新增 / 删除知识库与文件夹

| 能力 | 上游接口 |
|---|---|
| 新增知识库 | `POST /api/v1/kb/add`，body：`{ name, description, graphFlag: "0", dataType: "1", moduleType: "5" }` |
| 删除知识库 | `DELETE /api/v1/kb/delete?id=` |
| 修改知识库 | `PUT /api/v1/kb/edit`，body：`{ id, name, description }` |
| 新增文件夹 | `POST /api/v1/kbdoc/add?kbId=`，body：`{ name, type: 1, parentId }` |
| 移动文件 / 文件夹 | `POST /api/v1/kbdoc/move`，body：`{ id, parentId }` |
| 文件夹树（移动目标） | `GET /api/v1/kbdoc/folderTree?kbId=` |
| 删除文件夹/文件 | `DELETE /api/v1/kbdoc/delete?id=`（与删除文件共用） |

`moduleType=5` 表示知识库，`dataType=1` 表示普通库，`graphFlag=0` 表示不启用知识图谱；`type=1` 表示文件夹（`2` 是文件）。删除知识库不可恢复，会连同库内所有文件一起删除。

## 语义搜索测试是怎么工作的

调 `POST /api/ucap-kb/search-test`（宿主侧），底层是同一个检索接口
`POST /api/v1/model/chatForSearch`（**普通 JSON，非流式**）。

**没选库**（全部知识库）：只发一次请求，不传 `vars`，由服务端自行解析当前用户的全部可见知识库：

```json
{ "moduleType": "3", "query": "新冠", "promptCode": "pmt_point_000003", "templateCode": "tpl_point_000003" }
```

**选了库**：`chatForSearch` 返回的分片里没有库标识，只有逐库查一次才知道片段来自哪个库，所以宿主对选中的每个库各发一次：

```json
{ "moduleType": "3", "query": "新冠", "promptCode": "pmt_point_000003", "templateCode": "tpl_point_000003",
  "vars": { "knowledges": ["助手ID1"] } }
```

然后把结果合并、按 `pointId` 去重，每条片段补上 `kbId` / `kbName`。
个别库不存在会被跳过（记在 `skippedKnowledgeBaseIds`），个别库检索失败只跳过它（记在 `failedKnowledgeBases`），都不拖垮整次测试；鉴权错误照常上抛，面板回粘贴页。

返回外层是 `{ success, code, message, result, timestamp }`。`result` 可能是 JSON 对象/数组，也可能是 JSON 字符串或纯文本，插件统一用 `parseContent` 兼容三种分片形态：

| 形态 | 例子 |
|---|---|
| 分片数组 | `[ {...}, {...} ]` |
| shards 包装 | `{ "shards": [ {...} ], "content": "整篇文档正文" }` |
| 按 pointId 分组 | `{ "<pointId>": [ {...} ], "<pointId2>": [ {...} ] }` |

每片带 `fileName` + 原文 `content` + `pointId`（分片级唯一，用它去重）。包装里的 `content` 是整篇文档正文，不是模型答案，不能当答案拼进去。

**接口失败原样透传**：`success=false`（包括「检索结果为空」）会直接把服务端 `message` 返回给面板和 agent，不吞成空结果。

不选库时返回 `scope: "all"`，只查指定库时返回 `scope: "selected"`。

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

开悟的上传是**两步**，插件按同样顺序走（`lib/ucap-kb-api.js` 的 `uploadDocument`）：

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

> ⚠️ **已知接口限制（2026-11-26 实测）**：dev 上 `POST /sys/common/uploadCorpus` 对 **API Key** 返回
> `403 该接口不允许通过 API Key 访问`（同一个 key 调 `kb/list`、`kbdoc/list` 都正常；助手产品上传用的是 SSO 会话）。
> 也就是说**上传功能需要后端放开 API Key 权限**才能用，插件侧无法绕过。
> 面板遇到这种 403 时只在文件列表里显示原因，不会再把用户踢去重新绑定（403 ≠ key 失效）。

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

- 侧边栏多一个「开悟知识库」图标，点开是主区面板。
- 首次使用是「尚未绑定」页：点「获取授权」→ 去开悟助手申请 API Key → 回来粘贴 → 「授权完成」→ 进主界面。
- 主界面头部：图标 + 标题；已绑定时右侧是「解除绑定」（红描边，二次确认）+「已绑定」（绿点徽标），失效时徽标变「需重新绑定」。
- **知识库** tab：卡片网格（图标 / 名称 / 简介 / 创建于 / 编辑 / 删除），点卡片进详情：左上「‹ 返回知识库」，库名可编辑，表格支持搜索、状态筛选、新建文件夹、添加文件、移动、预览、下载、删除。
- **语义搜索测试** tab：输入问题 → 「测试」；输入框内右侧图标开「选择知识库」弹窗（可多选，不选=全部）。

## 配置

配置分三层：

| 层 | 位置 | 归属 | 升级插件 |
|---|---|---|---|
| 环境值默认值：`baseUrl` + `auth.authorizeUrl`（生产，配置界面隐藏） | `lib/schema.js` | 插件包 | 会被还原 |
| 其余默认值（接口路径、超时、分页…） | `config/default.json` | 插件包 | 会被还原 |
| 用户覆盖 | `profiles/web/cordis.patch.yml` 按 `id: dsh-ucap-kb` 写的 `config` | 用户 | 保留 |

`config/default.json` 里**不存任何环境地址**——它只放接口路径这类与部署无关的数据。

**本地联调 dev / test** 时不改代码，在自己的 profile 里把两项**成对**覆盖：

```yaml
- id: dsh-ucap-kb
  config:
    baseUrl: http://<接口主机>:<端口>
    auth:
      authorizeUrl: http://<页面主机>/<页面路径>/#/secretkey?source=dsh
```

- `authorizeUrl` 在 **`auth` 下面**，不是和 `baseUrl` 平级。写错层级不会报错，只会被忽略（表现为按钮置灰）；
- 接口地址和页面地址不同源，推导不出来，两项都得给；内网地址向维护者索取，不进这个包；
- **只配一半时按钮会置灰**：接口在生产、授权页在内网（或反过来）都算配错。这是故意的——否则你从内网页面拿到 key，粘贴后却去打生产接口，界面只会说「API Key 无效」，很难想到是地址不对。

切环境时把这两行整体换掉即可。`auth.authorizeUrls`（映射表）已废弃：老 profile 里还留着的话，插件启动时会打一条 warn，说明它被忽略。

用户在 profile patch 里**只写差异字段**即可，未写的字段由默认值兜底。比如只调超时和分页：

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
| `auth` | `authorizeUrl`（去开悟助手申请 API Key 的页面地址，默认生产；dev / test 在 profile 里和 `baseUrl` 成对覆盖） |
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
node test/verify-config.js          # 配置契约（URL / 参数 / 路由 / 工具名 / auth）
node test/verify-kb-folder.js       # 新增/删除知识库、新增/删除文件夹、失败透传（本地假上游）
node test/verify-v2-search-auth.js  # 检索 JSON 报文 + 分片三种形态 + 鉴权错误（本地假上游）
node test/verify-search-test.js      # 语义搜索测试：逐库检索、来源标注、跳过不可用库（本地假上游）
node test/verify-upload.js          # 上传：大小格式化 + multipart（离线）
node test/verify-upload-limits.js   # 上传白名单 + 分类型大小上限（离线）
node test/verify-download.js        # 下载流式接口：Range / 206 / 401（本地假上游）
node test/verify-file-routes.js     # file / preview / viewer.js / config / 上传拦截（本地假上游）
node test/smoke-client-saas.js      # 面板交互：四屏状态机 + 选库弹窗 + 结果列表（jsdom + 真 React）
```

`smoke-client-saas.js` 需要 `react` / `react-dom` / `jsdom`（插件自己不依赖它们，测试时才用）：
默认按 `node_modules` → `/Users/zfy/venus/zd/ai-kaiwu-dsh-plugins/node_modules` 的顺序找，
也可以用 `DSH_DEPS_DIR=<装了它们的 node_modules>` 指定。

需要真实环境的脚本（`smoke-api.js` 等）使用 `UCAP_KB_TOKEN=<api-key>` 环境变量。

## 目录

```
config/default.json 默认配置（接口路径 / 超时 / 分页 / 上限 / 工具名 / 客户端参数）
lib/schema.js       DSH 配置 schema（baseUrl 默认值 + hidden）
lib/config.js       默认值加载 + 深合并 + 扁平 baseUrl 兼容
lib/index.js        Host：agent 工具 + /api/ucap-kb/* 路由 + 系统提示注入
lib/ucap-kb-api.js  开悟 HTTP 客户端（只依赖 Node 内置模块）
lib/store.js        密钥的存取（凭证服务，退化到文件）
lib/client.js       浏览器半：侧边栏入口 + 主区面板
lib/viewer.bundle.js 预览引擎构建产物（open-file-viewer）
build/viewer.src.js  预览引擎入口（重新构建用）
build/build-viewer.mjs 预览引擎构建脚本
```