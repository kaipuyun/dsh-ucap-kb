/**
 * dsh-ucap-kb — 浏览器半：侧边栏入口 + 主区面板（SaaS 版）。
 *
 * 面板是「四屏状态机 + 两个 tab」：
 *   · 未绑定   → 「获取授权」→ 粘贴 API Key → 授权完成 → 主界面
 *   · 知识库   tab：左栏知识库、右栏文件列表（上传/文件夹/预览/下载/删除）
 *   · 语义搜索测试 tab：输入问题、可选知识库范围、看命中片段
 *
 * 接口路径不写死：启动时先请求固定的引导路径 /api/ucap-kb/config，
 * 其余路由与参数（轮询间隔、分页、状态颜色、授权跳转地址）由宿主下发。
 * 所有数据走同源路由，浏览器不直连开悟服务，免掉 CORS 和自签证书的问题。
 */

window.__ModuleLoader__.load({
  id: 'dsh-ucap-kb',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useState, useEffect, useCallback, useMemo, useRef } = React

    const NS = 'dsh-ucap-kb'
    const PANEL_ID = 'dsh-ucap-kb'

    // ── 文案 ────────────────────────────────────────────────
    const ZH = {
      title: '开悟知识库',

      // 头部
      badgeBound: '已绑定',
      badgeUnbound: '未绑定',
      badgeNeedRebind: '需重新绑定',
      unbind: '解除绑定',
      unbindHint: '解除绑定后需要重新粘贴 API Key 才能继续使用。',
      unbindConfirm: '确认解除',

      // 授权流程
      unboundTitle: '尚未绑定开悟知识库',
      getAuth: '获取授权',
      pasteTitle: '粘贴 API Key',
      jumpTitle: '点击跳转开悟 AI 助手',
      jumpDesc: '登录 / 注册并创建 API Key 都在开悟页面完成，复制后回到这里粘贴。',
      jumpMissing: '未配置授权地址，请联系管理员。',
      apiKeyLabel: 'API Key',
      apiKeyPlaceholder: '粘贴开悟创建的 API Key',
      verifyBind: '验证并完成绑定',
      verifying: '验证中…',
      authExpiredNotice: 'API Key 已失效，请重新到开悟 AI 助手申请后粘贴。',
      authNotReady: '如果确认 API Key 没贴错，可能是当前环境还没有开放 API Key 申请，请联系管理员。',
      doneTitle: '授权完成',
      doneDesc: '开悟知识库已成功接入 DeepSeek Harness。',
      doneStatus: '状态',
      doneStatusValue: '已授权',
      done: '完成',

      // tab
      tabKb: '知识库',
      tabTest: '语义搜索测试',

      // 知识库 / 文件
      noDescription: '暂无描述信息',
      searchKbName: '搜索知识库名称',
      searchFiles: '搜索文件或文件夹',
      totalCount: '共 {n} 条',
      jumpTo: '跳至',
      pageUnit: '页',
      createdAtPrefix: '创建于',
      editKb: '编辑知识库',
      backToKb: '返回知识库',
      save: '保存',
      saving: '保存中…',
      move: '移动',
      moveTo: '移动到文件夹',
      moveConfirm: '移动',
      moving: '移动中…',
      moveFailed: '移动失败',
      moveTarget: '移动到',
      renameFolder: '重命名文件夹',
      renameFailed: '重命名失败',
      renameHint: '输入新的文件夹名称',
      nameRequired: '名称不能为空',
      type: '类型',
      actions: '操作',
      loadFailed: '加载失败',
      retry: '重试',
      statusRefreshFailed: '处理状态刷新失败',
      emptyFiles: '这个知识库里没有文件',
      loading: '加载中…',
      cancel: '取消',
      delete: '删除',
      deleteConfirm: '确认删除',
      deleting: '删除中…',
      deleteHint: '删除后不可恢复',
      items: '项',
      name: '名称',
      status: '状态',
      progressCol: '进度',
      createdAt: '创建时间',
      statusPending: '未处理',
      statusProcessing: '处理中',
      statusDone: '处理完成',
      statusFailed: '处理失败',
      statusUnknown: '未知',
      allStatus: '全部状态',
      statusFilter: '状态筛选',
      allFiles: '全部文件',
      download: '下载',
      preview: '预览',
      backToList: '返回文件列表',
      unsupportedType: '不支持的文件类型',
      tooLarge: '文件太大',
      limitLabel: '上限',
      addFile: '添加文件',
      uploading: '上传中…',
      uploaded: '已上传',
      uploadFailed: '上传失败',
      uploadHint: 'PDF/DOC/DOCX ≤150MB，MD/TXT/XLS/XLSX ≤10MB；可多选，上传后后台解析入库',
      uploadNeedsRestart: '上传接口不存在：插件更新过，需要重启 DSH（dsh web）后重试。',
      newKb: '新建知识库',
      kbName: '知识库名称',
      kbDesc: '描述（可空）',
      authStepsTitle: '授权流程说明',
      authStepGroup1: '登录与跳转',
      authStepGroup2: '创建 API Key',
      authStepGroup3: '回填绑定',
      authStep1: '点击「获取授权」',
      authStep2: '跳转开悟 AI 助手',
      authStep3: '未登录则注册 / 登录',
      authStep4: '进入 API Key 创建页面',
      authStep5: '创建 API Key',
      authStep6: '复制 API Key',
      authStep7: '返回 DeepSeek Harness',
      authStep8: '粘贴 API Key',
      authStep9: '验证并完成绑定',
      unboundDesc: '绑定后即可浏览你的知识库，并在对话中检索、引用其中的内容。',
      kbRealtimeBlocked: '该知识库接入实时语料，无法查看',
      kbNoPermission: '该知识库暂无权限查看详情。',
      create: '创建',
      creating: '创建中…',
      deleteKb: '删除知识库',
      deleteKbConfirm: '确认删除知识库',
      deleteKbHint: '知识库及库内文件将全部删除，不可恢复',
      newFolder: '新建文件夹',
      folderName: '文件夹名称',
      createFolder: '创建文件夹',

      // 语义搜索测试
      testPlaceholder: '输入要测试的问题，例如：补贴标准是怎么规定的？',
      test: '测试',
      testing: '测试中…',
      testHint: '点输入框右侧的图标可以指定知识库',
      scopeAll: '全部知识库',
      scopePicked: '已选 {n} 个知识库',
      clearScope: '清空',
      pickKb: '选择知识库',
      pickSearch: '搜索知识库',
      selectAll: '全选',
      pickEmpty: '没有匹配的知识库',
      pickConfirm: '确定',
      selectedCount: '已选 {n} 个',
      testMeta: '命中 {n} 条片段',
      noChunks: '没有命中片段。可能是文件还没解析建索引，或问题与该库内容无关。',
      testFailed: '测试失败',
      testErrorHint: '这是检索接口返回的错误原文。如果库里确实有已解析完成的文件，请把这条信息发给后端排查。',
      testErrorNoAgent: '检索接口回了「未找到对应智能体」：多半是当前环境的 chatForSearch 还没给 API Key 打通（智能体/参数配置），需要后端确认。',
      testErrorNoApiKey: '该检索接口不允许通过 API Key 访问：需要后端放开 API Key 权限，或提供一个 API Key 可用的检索接口。',
      skippedCount: '跳过 {n} 个不可用的库',
      source: '来源',
      kbChipTitle: '来源知识库',
      fileChipTitle: '来源文件',
      expand: '展开全部',
      collapse: '收起',
    }
    const EN = {
      title: 'Kaiwu knowledge base',

      badgeBound: 'Bound',
      badgeUnbound: 'Not bound',
      badgeNeedRebind: 'Re-bind needed',
      unbind: 'Unbind',
      unbindHint: 'After unbinding you must paste an API Key again to keep using this panel.',
      unbindConfirm: 'Unbind',

      unboundTitle: 'Kaiwu knowledge base is not bound yet',
      getAuth: 'Authorize',
      pasteTitle: 'Paste API Key',
      jumpTitle: 'Open Kaiwu AI Assistant',
      jumpDesc: 'Sign in / sign up and create an API Key on the Kaiwu page, then paste it back here.',
      jumpMissing: 'No authorization URL configured. Please contact your administrator.',
      apiKeyLabel: 'API Key',
      apiKeyPlaceholder: 'Paste the API Key created in Kaiwu',
      verifyBind: 'Verify and bind',
      verifying: 'Verifying…',
      authExpiredNotice: 'The API Key is no longer valid. Create a new one in Kaiwu and paste it here.',
      authNotReady: 'If the key is correct, this environment may not have opened API Key creation yet. Please contact your administrator.',
      doneTitle: 'Authorization complete',
      doneDesc: 'The Kaiwu knowledge base is now connected to DeepSeek Harness.',
      doneStatus: 'Status',
      doneStatusValue: 'Authorized',
      done: 'Done',

      tabKb: 'Knowledge bases',
      tabTest: 'Semantic search test',

      noDescription: 'No description',
      searchKbName: 'Search libraries',
      searchFiles: 'Search files or folders',
      totalCount: '{n} in total',
      jumpTo: 'Go to',
      pageUnit: 'page',
      createdAtPrefix: 'Created',
      editKb: 'Edit library',
      backToKb: 'Back to libraries',
      save: 'Save',
      saving: 'Saving…',
      move: 'Move',
      moveTo: 'Move to folder',
      moveConfirm: 'Move',
      moving: 'Moving…',
      moveFailed: 'Move failed',
      moveTarget: 'Destination',
      renameFolder: 'Rename folder',
      renameFailed: 'Rename failed',
      renameHint: 'Enter a new folder name',
      nameRequired: 'Name cannot be empty',
      type: 'Type',
      actions: 'Actions',
      loadFailed: 'Failed to load',
      retry: 'Retry',
      statusRefreshFailed: 'Failed to refresh processing status',
      emptyFiles: 'This library has no files',
      loading: 'Loading…',
      cancel: 'Cancel',
      delete: 'Delete',
      deleteConfirm: 'Confirm delete',
      deleting: 'Deleting…',
      deleteHint: 'This cannot be undone',
      items: 'items',
      name: 'Name',
      status: 'Status',
      progressCol: 'Progress',
      createdAt: 'Created',
      statusPending: 'Pending',
      statusProcessing: 'Processing',
      statusDone: 'Completed',
      statusFailed: 'Failed',
      statusUnknown: 'Unknown',
      allStatus: 'All statuses',
      statusFilter: 'Status',
      allFiles: 'All files',
      download: 'Download',
      preview: 'Preview',
      backToList: 'Back to file list',
      unsupportedType: 'Unsupported file type',
      tooLarge: 'File too large',
      limitLabel: 'limit',
      addFile: 'Add file',
      uploading: 'Uploading…',
      uploaded: 'Uploaded',
      uploadFailed: 'Upload failed',
      uploadHint: 'PDF/DOC/DOCX up to 150MB, MD/TXT/XLS/XLSX up to 10MB; multiple files allowed',
      uploadNeedsRestart: 'Upload endpoint is missing: the plugin was updated, restart DSH (dsh web) and retry.',
      newKb: 'New library',
      kbName: 'Library name',
      kbDesc: 'Description (optional)',
      authStepsTitle: 'How authorization works',
      authStepGroup1: 'Sign in and jump',
      authStepGroup2: 'Create an API Key',
      authStepGroup3: 'Paste it back',
      authStep1: 'Click "Authorize"',
      authStep2: 'Open the Kaiwu AI Assistant',
      authStep3: 'Sign up / sign in if needed',
      authStep4: 'Open the API Key page',
      authStep5: 'Create an API Key',
      authStep6: 'Copy the API Key',
      authStep7: 'Return to DeepSeek Harness',
      authStep8: 'Paste the API Key',
      authStep9: 'Verify and finish binding',
      unboundDesc: 'Once bound, you can browse your libraries and search or cite their contents in the conversation.',
      kbRealtimeBlocked: 'This library is backed by a real-time corpus and cannot be opened.',
      kbNoPermission: 'You have no permission to view this library.',
      create: 'Create',
      creating: 'Creating…',
      deleteKb: 'Delete library',
      deleteKbConfirm: 'Confirm delete library',
      deleteKbHint: 'The library and all its files will be deleted. This cannot be undone.',
      newFolder: 'New folder',
      folderName: 'Folder name',
      createFolder: 'Create folder',

      testPlaceholder: 'Ask a question, e.g. what does the document say about the subsidy standard?',
      test: 'Test',
      testing: 'Testing…',
      testHint: 'Use the icon inside the input to pick libraries',
      scopeAll: 'All libraries',
      scopePicked: '{n} libraries selected',
      clearScope: 'Clear',
      pickKb: 'Select libraries',
      pickSearch: 'Search libraries',
      selectAll: 'Select all',
      pickEmpty: 'No matching libraries',
      pickConfirm: 'OK',
      selectedCount: '{n} selected',
      testMeta: '{n} chunks matched',
      noChunks: 'No matching chunks. The files may not be indexed yet, or the question does not match these libraries.',
      testFailed: 'Test failed',
      testErrorHint: 'This is the error returned by the search API. If the library does contain parsed files, forward this message to the backend team.',
      testErrorNoAgent: 'The search API answered "agent not found": the current environment has not wired chatForSearch for API Keys yet (agent/parameter configuration). The backend needs to confirm.',
      testErrorNoApiKey: 'This search API does not allow API Key access: the backend must grant API Key permission or provide an API-Key-capable search endpoint.',
      skippedCount: '{n} unavailable libraries skipped',
      source: 'Source',
      kbChipTitle: 'Source library',
      fileChipTitle: 'Source file',
      expand: 'Show full text',
      collapse: 'Collapse',
    }

    function makeT(ctx) {
      try {
        const locale = (ctx && ctx.locale) || (ctx && ctx.get && ctx.get('locale'))
        if (locale && typeof locale.register === 'function' && typeof locale.bind === 'function') {
          // 自定义命名空间用 (ns, locale, dict) 逐个注册
          try { locale.register(NS, 'zh', ZH) } catch { /* 忽略重复注册 */ }
          try { locale.register(NS, 'en', EN) } catch { /* 忽略重复注册 */ }
          const tr = locale.bind(NS)
          return (key) => {
            try {
              const v = tr(key)
              if (typeof v === 'string' && v && v !== key) return v
            } catch { /* 回退中文 */ }
            return ZH[key] || key
          }
        }
      } catch { /* 回退中文 */ }
      return (key) => ZH[key] || key
    }

    // ── 样式（只用主题 token） ───────────────────────────────
    const C = {
      bg: 'var(--dsw-alias-bg-base, Canvas)',
      layer1: 'var(--dsw-alias-bg-layer-1, #fff)',
      layer2: 'var(--dsw-alias-bg-layer-2, #f5f5f5)',
      border: 'var(--dsw-alias-border-l1, #e5e5e5)',
      border2: 'var(--dsw-alias-border-l2, #d4d4d4)',
      text: 'var(--dsw-alias-label-primary, #1a1a1a)',
      dim: 'var(--dsw-alias-label-secondary, #666)',
      brand: 'var(--dsw-alias-brand-primary, #247bbf)',
      error: 'var(--dsw-alias-state-error-primary, #d33)',
    }

    // 强调色（蓝）与危险色（红）不走主题变量。
    // 教训：--dsw-alias-brand-primary 在某些主题下接近黑/深灰，拿它当「蓝色」用，
    // 渲染出来就是一排灰按钮，看着像禁用态。操作按钮、选中高亮、结果卡片的强调
    // 都固定用这两个色值，浅色和深色底上都够辨识。
    const ACCENT = '#1f6fbf'
    const DANGER = '#d92d20'
    const FLOW_ARROW = '#b0b0b0'

    const btn = {
      display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center',
      height: 30, padding: '0 12px', borderRadius: 8, cursor: 'pointer',
      border: '1px solid ' + C.border2, background: C.layer1, color: C.text,
      fontSize: 13, fontFamily: 'inherit', whiteSpace: 'nowrap',
    }
    // 主按钮：底色用 brand，文字用页面背景色——深色主题下 brand 是浅色，
    // 定死 #fff 会变成「白底白字」；浅色主题下 brand 是蓝色、背景是白色，正好也是白字。
    const btnPrimary = {
      ...btn, border: '1px solid transparent', background: C.brand, color: C.bg, fontWeight: 500,
    }
    const btnDanger = {
      ...btn, border: '1px solid transparent', background: C.error, color: '#fff',
    }
    // 主操作按钮：和 DSH 自身的主按钮一致——深色主题下是「浅底深字」，
    // 浅色主题下反过来。用前景/背景互换实现，两种主题都不违和。
    const btnContrast = {
      ...btn, border: '1px solid transparent', background: C.text, color: C.bg, fontWeight: 600,
    }
    const input = {
      width: '100%', boxSizing: 'border-box', height: 34, padding: '0 10px',
      borderRadius: 8, border: '1px solid ' + C.border2, background: C.layer1,
      color: C.text, fontSize: 13, fontFamily: 'inherit', outline: 'none',
    }
    const label = { display: 'block', fontSize: 12, color: C.dim, marginBottom: 6 }
    const mono = { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' }

    // 浏览器半只硬编码这一个引导路径；其余接口路径由宿主 /config 下发。
    const BOOT_CONFIG_PATH = '/api/ucap-kb/config'
    let CLIENT_CONFIG = null
    let configPromise = null

    /** 拉取宿主下发的客户端配置（只发一次）。 */
    function loadClientConfig() {
      if (configPromise) return configPromise
      configPromise = fetch(BOOT_CONFIG_PATH, {
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
      }).then(async (res) => {
        let data = null
        try { data = await res.json() } catch { /* 非 JSON */ }
        if (!res.ok || !data || data.ok === false || !data.client) {
          throw new Error((data && data.message) || ('加载插件配置失败（HTTP ' + res.status + '）'))
        }
        CLIENT_CONFIG = data.client
        return CLIENT_CONFIG
      }).catch((e) => {
        configPromise = null
        throw e
      })
      return configPromise
    }

    function buildQuery(query) {
      if (!query) return ''
      const s = typeof query === 'string' ? query : new URLSearchParams(query).toString()
      if (!s) return ''
      return s.charAt(0) === '?' ? s : '?' + s
    }

    /** action 是配置里的动作名（status/docs/...），不再是完整路径。 */
    async function api(action, init) {
      const cfg = CLIENT_CONFIG || await loadClientConfig()
      const path = (cfg.routes && cfg.routes[action]) || action
      const { query, ...options } = init || {}
      const res = await fetch(path + buildQuery(query), {
        credentials: 'same-origin',
        ...options,
        headers: { 'content-type': 'application/json', ...(options.headers) },
      })
      let data = null
      try { data = await res.json() } catch { /* 非 JSON */ }
      if (!res.ok) {
        const err = new Error((data && data.message) || ('HTTP ' + res.status))
        // 宿主半在 token 过期/无效时会带 needBind，面板据此提示「重新绑定」
        err.needBind = !!(data && (data.needBind || data.needToken))
        err.expired = !!(data && data.expired)
        err.payload = data
        throw err
      }
      // 业务失败也可能带 needBind（HTTP 200）
      if (data && data.ok === false && (data.needBind || data.needToken)) {
        const err = new Error(data.message || 'API Key 已失效')
        err.needBind = true
        err.expired = !!data.expired
        err.payload = data
        throw err
      }
      return data
    }

    // 字节 → KB/MB/GB。服务端 fileSize 都是字节，可能是 number 也可能是 string。
    function formatSize(n) {
      // null / 空串 / undefined 是「还不知道大小」，不能当成 0 B
      if (n === null || n === undefined || n === '') return ''
      const v = Number(n)
      if (!Number.isFinite(v) || v < 0) return ''
      const fixed = (x) => (x >= 100 ? String(Math.round(x)) : x.toFixed(1))
      if (v < 1024) return v + ' B'
      if (v < 1024 * 1024) return fixed(v / 1024) + ' KB'
      if (v < 1024 * 1024 * 1024) return fixed(v / 1024 / 1024) + ' MB'
      return fixed(v / 1024 / 1024 / 1024) + ' GB'
    }

    // 文件处理状态：圆点颜色 + 文案 key，来自宿主配置 client.docStatusMeta
    function statusMeta(status) {
      const map = CLIENT_CONFIG && CLIENT_CONFIG.docStatusMeta
      return (map && map[String(status)]) || null
    }
    function statusText(t, status) {
      if (status === undefined || status === null || status === '') return ''
      const meta = statusMeta(status)
      return meta ? t(meta.key) : t('statusUnknown')
    }
    function statusColor(status) {
      const meta = statusMeta(status)
      return meta ? meta.color : '#9ca3af'
    }

    /** 创建时间统一精确到秒（"2026-11-18 10:20:00"）；上游可能给 ISO 串（带 T）。 */
    function fullTime(s) {
      if (!s) return '—'
      return String(s).replace('T', ' ').slice(0, 19)
    }

    // ── 上传限额 / 下载地址（配置由宿主 /config 下发） ─────────
    function fileExt(name) {
      const s = String(name || '').trim()
      const i = s.lastIndexOf('.')
      if (i <= 0 || i === s.length - 1) return ''
      return s.slice(i + 1).toLowerCase()
    }

    function uploadCfg() {
      return (CLIENT_CONFIG && CLIENT_CONFIG.upload) || {}
    }

    /**
     * 浏览器侧预检：和宿主用同一份白名单/限额，先拦下明显不合规的文件。
     * 兼容三种情况：
     *   · 配置缺失（旧宿主未重启）：不做类型拦截，交给宿主/上游判断；
     *   · 扩展名/限额键大小写混写：统一转小写比较；
     *   · 文件名扩展名大写（.TXT / .PDF）：统一转小写识别。
     */
    function checkUploadFileClient(file, t) {
      const cfg = uploadCfg()
      const ext = fileExt(file && file.name)

      const rawAllowed = Array.isArray(cfg.allowedExtensions) ? cfg.allowedExtensions : null
      const allowed = rawAllowed && rawAllowed.length
        ? new Set(rawAllowed.map((x) => String(x).toLowerCase()))
        : null
      if (allowed && (!ext || !allowed.has(ext))) {
        return { ok: false, message: t('unsupportedType') + '：' + ((file && file.name) || '') }
      }

      const limits = {}
      for (const [key, value] of Object.entries(cfg.sizeLimits || {})) {
        limits[String(key).toLowerCase()] = Number(value)
      }
      const limit = limits[ext]
      const size = Number(file && file.size)
      if (Number.isFinite(limit) && limit > 0 && Number.isFinite(size) && size > limit) {
        return {
          ok: false,
          message: t('tooLarge') + '：' + file.name + '（' + t('limitLabel') + ' ' + formatSize(limit) + '）',
        }
      }
      return { ok: true }
    }

    function canPreviewName(name) {
      const cfg = (CLIENT_CONFIG && CLIENT_CONFIG.preview) || {}
      if (cfg.enabled === false) return false
      const list = Array.isArray(cfg.extensions) ? cfg.extensions : []
      const ext = fileExt(name)
      return !!ext && list.some((x) => String(x).toLowerCase() === ext)
    }

    function routePath(action, fallback) {
      const routes = (CLIENT_CONFIG && CLIENT_CONFIG.routes) || {}
      return routes[action] || fallback
    }

    function docFileHref(doc, mode) {
      return routePath('file', '/api/ucap-kb/file') + '?' + new URLSearchParams({
        id: doc.id, name: doc.name || '', mode: mode || 'attachment',
      }).toString()
    }

    function docPreviewHref(doc) {
      return routePath('preview', '/api/ucap-kb/preview') + '?' + new URLSearchParams({
        id: doc.id, name: doc.name || '',
      }).toString()
    }

    // ── 侧边栏图标 ──────────────────────────────────────────
    /**
     * 侧边栏入口图标（DSH 左侧菜单里的插件图标，只有 20px）。
     * 纯图形，不带底板：先试过「方块底 + 图形」和「20px 方块 + 1px 描边」两种，
     * 在菜单里都会多出一个小白框（layer2 底比菜单底更亮），而且边框 + 留白
     * 把图形挤到 12px 多，看着像个小点。现在只画三竖条 + 一颗星，图形铺到 24 的
     * viewBox 边距 1 的位置，20px 下也够饱满。
     * 颜色跟父级走（currentColor），不自己判断 active——菜单选中时别的图标
     * 只是跟着文字色变，这里再自己铺块蓝就不一致了。
     */
    const SIDEBAR_BARS = [
      { x: 2.3, opacity: 0.95 },
      { x: 9.2, opacity: 0.7 },
      { x: 16.1, opacity: 0.45 },
    ]
    function SidebarIcon(props) {
      const size = (props && props.size) || 20
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, style: { display: 'block', flexShrink: 0 },
      },
        ...SIDEBAR_BARS.map((b, i) => h('rect', {
          key: i, x: b.x, y: 5.9, width: 5.6, height: 15.8,
          fill: 'currentColor', opacity: b.opacity,
        })),
        // 四角星压在最右一根条的上方（和品牌图形里那颗星同一个位置关系）
        h('path', {
          d: 'M18.7 1.1l1 2 2 1-2 1-1 2-1-2-2-1 2-1z',
          fill: 'currentColor',
        }),
      )
    }

    // ── 小控件 ──────────────────────────────────────────────
    function Spinner() {
      return h('span', {
        style: {
          display: 'inline-block', width: 12, height: 12, borderRadius: '50%',
          border: '2px solid ' + C.border2, borderTopColor: ACCENT,
          animation: 'dsh-ucap-kb-spin 0.8s linear infinite',
        },
      })
    }

    function ErrorBox(props) {
      if (!props.message) return null
      return h('div', {
        style: {
          marginTop: 10, padding: '8px 10px', borderRadius: 8,
          background: 'color-mix(in srgb, ' + C.error + ' 10%, transparent)',
          border: '1px solid color-mix(in srgb, ' + C.error + ' 35%, transparent)',
          color: C.error, fontSize: 12.5, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word',
        },
      }, props.message)
    }

    /** 下拉筛选：自己画箭头，位置贴近文字（原生箭头会顶在框最右边） */
    function SelectBox(props) {
      return h('div', { style: { position: 'relative', display: 'inline-flex', alignItems: 'center' } },
        h('select', {
          value: props.value,
          onChange: (e) => props.onChange(e.target.value),
          title: props.title,
          'aria-label': props.title || props.label,
          style: {
            ...input,
            height: props.height || 34,
            width: 'auto',
            minWidth: props.minWidth || 92,
            padding: '0 30px 0 10px',
            cursor: 'pointer',
            appearance: 'none',
            WebkitAppearance: 'none',
            MozAppearance: 'none',
          },
        },
          h('option', { value: '' }, props.allLabel),
          ...(props.options || []).map(([value, label]) => h('option', { key: value, value }, label)),
        ),
        h('span', {
          'aria-hidden': true,
          style: {
            position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)',
            pointerEvents: 'none', color: C.dim, display: 'flex',
          },
        }, iconSvg([{ d: 'M6 9.5l6 6 6-6' }], 13)),
      )
    }

    // ── 通用小件（图标按钮 / 搜索框 / 弹窗外壳） ─────────────
    function iconSvg(paths, size) {
      return h('svg', {
        width: size || 15, height: size || 15, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, style: { display: 'block' },
      }, ...paths.map((p, i) => h('path', {
        key: i,
        d: p.d,
        stroke: 'currentColor',
        strokeWidth: p.w || 1.7,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
        fill: p.fill || 'none',
      })))
    }
    const iconPencil = () => iconSvg([{ d: 'M4 20h4L19.5 8.5a2.1 2.1 0 0 0-3-3L5 17v3z' }, { d: 'M14.5 6.5l3 3' }])
    const iconTrash = () => iconSvg([{ d: 'M4 7h16' }, { d: 'M9 7V5h6v2' }, { d: 'M6.5 7l.8 12.2A1.8 1.8 0 0 0 9 21h6a1.8 1.8 0 0 0 1.8-1.8L17.5 7' }])
    const iconDownload = () => iconSvg([{ d: 'M12 4v11' }, { d: 'M7.5 11L12 15.5 16.5 11' }, { d: 'M5 19.5h14' }])
    const iconEye = () => iconSvg([{ d: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z' }, { d: 'M12 14.6a2.6 2.6 0 1 0 0-5.2 2.6 2.6 0 0 0 0 5.2z' }])
    const iconFolder = (size) => iconSvg([{ d: 'M3 7.5A1.5 1.5 0 0 1 4.5 6h4l2 2.5h9A1.5 1.5 0 0 1 21 10v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18V7.5z' }], size)
    const iconFile = (size) => iconSvg([{ d: 'M6.5 3.5h7L18 8v12.5H6.5z' }, { d: 'M13.5 3.5V8H18' }], size)

    /**
     * 网格列数：按容器「实际」宽度算，最多 max 列。
     *
     * 不能只看 window 宽度——面板宽度由 DSH 布局决定（侧边栏、tab、分屏都在变），
     * 所以用 ResizeObserver 盯容器，窗口不变但面板变宽时也能重排。
     */
    function useGridColumns(ref, opts) {
      const min = (opts && opts.min) || 215
      const gap = (opts && opts.gap) || 14
      const max = (opts && opts.max) || 4
      const [cols, setCols] = useState(max)
      useEffect(() => {
        const el = ref.current
        if (!el || typeof ResizeObserver === 'undefined') return undefined
        const calc = (w) => (w > 0 ? Math.max(1, Math.min(max, Math.floor((w + gap) / (min + gap)))) : max)
        const ro = new ResizeObserver((entries) => {
          const w = entries[0] && entries[0].contentRect ? entries[0].contentRect.width : 0
          setCols(calc(w))
        })
        ro.observe(el)
        return () => ro.disconnect()
      }, [ref, min, gap, max])
      return cols
    }

    function IconBtn(props) {
      const [hover, setHover] = useState(false)
      const color = props.danger && hover ? C.error : (hover ? C.text : C.dim)
      return h('button', {
        type: 'button',
        title: props.title,
        'aria-label': props.title,
        disabled: props.disabled,
        onClick: props.onClick,
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        style: {
          width: 26, height: 26, padding: 0, borderRadius: 6, cursor: props.disabled ? 'default' : 'pointer',
          border: '1px solid transparent', background: hover ? C.layer2 : 'transparent',
          color, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          opacity: props.disabled ? 0.45 : 1, fontFamily: 'inherit',
        },
      }, props.children)
    }

    /** 把品牌色/错误色按百分比混进透明底：浅色、深色主题下都成立，不写死颜色 */
    function tint(color, percent) {
      return 'color-mix(in srgb, ' + color + ' ' + percent + '%, transparent)'
    }

    /**
     * 行内操作按钮（图标或短文字）。
     * 常态就是「彩色字 + 同色淡底 + 同色细框」三件套：蓝=常规操作、红=删除。
     * 只用彩色字不够——透明底 + 细字很容易被读成禁用态；有底色才像按钮。
     * hover 再加一档浓度。
     */
    function RowAction(props) {
      const [hover, setHover] = useState(false)
      const tone = props.tone === 'danger' ? DANGER : ACCENT
      const style = {
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 5,
        height: 26, minWidth: props.label ? 0 : 26, padding: props.label ? '0 10px' : 0,
        borderRadius: 7, fontFamily: 'inherit', fontSize: 12, textDecoration: 'none',
        fontWeight: props.label ? 500 : 400,
        color: tone,
        border: '1px solid ' + tint(tone, hover ? 45 : 22),
        background: tint(tone, hover ? 18 : 9),
        cursor: props.disabled ? 'default' : 'pointer',
        opacity: props.disabled ? 0.5 : 1,
        transition: 'background .12s ease, border-color .12s ease',
      }
      const hoverEvents = {
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
      }
      if (props.href) {
        return h('a', {
          ...hoverEvents,
          href: props.href,
          download: props.download,
          title: props.title,
          style,
        }, props.children)
      }
      return h('button', {
        ...hoverEvents,
        type: 'button',
        title: props.title,
        'aria-label': props.title,
        disabled: props.disabled,
        onClick: props.onClick,
        style,
      }, props.label || props.children)
    }

    function SearchBox(props) {
      return h('div', {
        style: {
          position: 'relative', width: props.width || 320, maxWidth: '100%', flexShrink: 0,
        },
      },
        h('span', {
          'aria-hidden': true,
          style: {
            position: 'absolute', left: 11, top: '50%', transform: 'translateY(-50%)',
            color: C.dim, display: 'flex',
          },
        }, iconSvg([{ d: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z' }, { d: 'M20 20l-4-4' }], 14)),
        h('input', {
          style: { ...input, height: props.height || 36, paddingLeft: 32, borderRadius: 9 },
          value: props.value,
          placeholder: props.placeholder,
          'aria-label': props.placeholder,
          onChange: (e) => props.onChange(e.target.value),
        }),
      )
    }

    /** 弹窗外壳：遮罩 + 标题 + 关闭，正文与底部由调用方给 */
    function ModalShell(props) {
      useEffect(() => {
        const onKey = (e) => { if (e && e.key === 'Escape') props.onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [props])

      return h('div', {
        style: {
          position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        },
        onMouseDown: (e) => { if (e.target === e.currentTarget) props.onClose() },
      },
        h('div', {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': props.title,
          style: {
            width: '100%', maxWidth: props.width || 460, background: C.bg,
            border: '1px solid ' + C.border2, borderRadius: 12,
            boxShadow: '0 24px 64px rgba(0,0,0,.45)', padding: '15px 18px 14px',
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 } },
            h('div', { style: { flex: 1, fontSize: 14, fontWeight: 600, color: C.text } }, props.title),
            h('button', {
              type: 'button', title: '关闭', 'aria-label': '关闭', onClick: props.onClose,
              style: {
                border: '1px solid transparent', background: 'transparent', color: C.dim,
                width: 24, height: 24, borderRadius: 6, cursor: 'pointer', fontSize: 15, fontFamily: 'inherit',
              },
            }, '×'),
          ),
          props.children,
        ),
      )
    }

    // ── 头部小件 ────────────────────────────────────────────
    /**
     * 品牌图形本体：三根渐弱的竖条 + 右上角一颗星。
     * 单独抽出来是因为要复用两处——带底框的方块（BrandTile）和侧边栏入口（SidebarIcon），
     * 后者没有外框，只能靠这个图形自己撑住 20px 的小尺寸。
     */
    function brandGlyph(size, ratio) {
      const box = Math.round(size * (ratio || 0.55))
      return h('svg', {
        width: box, height: box, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, style: { display: 'block' },
      },
        h('path', { d: 'M4 5.5h5.5V19H4z', fill: 'currentColor', opacity: 0.85 }),
        h('path', { d: 'M9.5 5.5H15V19H9.5z', fill: 'currentColor', opacity: 0.6 }),
        h('path', { d: 'M15 5.5h5V19h-5z', fill: 'currentColor', opacity: 0.4 }),
        h('path', { d: 'M18 2.2l.9 2.1 2.1.9-2.1.9-.9 2.1-.9-2.1-2.1-.9 2.1-.9z', fill: 'currentColor' }),
      )
    }

    /** 品牌方块图标：浅底圆角方块 + 品牌图形（授权页、知识库卡片、面板头部共用） */
    function BrandTile(props) {
      const size = props && props.size ? props.size : 34
      const radius = props && props.radius !== undefined ? props.radius : 10
      return h('div', {
        'aria-hidden': true,
        style: {
          width: size, height: size, borderRadius: radius, flexShrink: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          // 卡在 layer2 底上时（粘贴页提示卡）方块自己也用 layer2 就看不见了，允许调用方换底色
          background: (props && props.bg) || C.layer2,
          border: '1px solid ' + C.border,
          color: C.text,
        },
      }, brandGlyph(size))
    }

    /** 圆点 + 文案的状态徽标（已绑定 / 未绑定 / 需重新绑定） */
    function StatusBadge(props) {
      const tone = props.tone || 'muted'
      const warnFg = C.error
      const color = tone === 'ok' ? '#16a34a' : tone === 'warn' ? warnFg : C.dim
      const borderColor = tone === 'ok'
        ? 'color-mix(in srgb, #16a34a 45%, transparent)'
        : tone === 'warn'
          ? 'color-mix(in srgb, ' + warnFg + ' 55%, transparent)'
          : C.border
      return h('span', {
        title: props.title || undefined,
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px',
          borderRadius: 999, border: '1px solid ' + borderColor,
          background: tone === 'warn' ? 'color-mix(in srgb, ' + warnFg + ' 12%, transparent)' : C.layer1,
          color: tone === 'ok' ? C.text : (tone === 'warn' ? warnFg : C.dim),
          fontSize: 12.5, fontWeight: 500, whiteSpace: 'nowrap',
        },
      },
        h('span', {
          style: { width: 7, height: 7, borderRadius: '50%', background: color, flexShrink: 0 },
        }),
        props.children,
      )
    }

    /** 授权流程说明：三步一组、编号 1~9 全局连续（未绑定页和粘贴页共用） */
    function AuthFlow(props) {
      const t = props.t
      const groups = [
        { title: t('authStepGroup1'), steps: [1, 2, 3] },
        { title: t('authStepGroup2'), steps: [4, 5, 6] },
        { title: t('authStepGroup3'), steps: [7, 8, 9] },
      ]
      return h('div', { style: { width: '100%' } },
        h('div', { style: { fontSize: 14.5, fontWeight: 600, color: C.text, marginBottom: 12 } }, t('authStepsTitle')),
        // 三张流程卡用 flex 并排，卡片之间夹一条浅灰虚线 + 右向箭头，表示流程走向。
        // flex-basis 214 保持和原先 minmax(214px,1fr) 一致的换行阈值，窄屏会自动掉行。
        h('div', { style: { display: 'flex', flexWrap: 'wrap', alignItems: 'stretch' } },
          groups.flatMap((g, gi) => {
            const card = h('div', {
              key: 'g' + gi,
              style: {
                flex: '1 1 214px',
                border: '1px solid ' + C.border, borderRadius: 14, background: C.layer1,
                padding: '16px 18px 18px',
                boxShadow: '0 6px 20px color-mix(in srgb, ' + C.text + ' 8%, transparent), 0 1px 4px color-mix(in srgb, ' + C.text + ' 5%, transparent)',
              },
            },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 } },
                h('span', {
                  style: {
                    width: 26, height: 26, borderRadius: '50%', flexShrink: 0,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    background: C.text, color: C.bg, fontSize: 13, fontWeight: 700,
                  },
                }, String(gi + 1)),
                h('span', { style: { fontSize: 14, fontWeight: 600, color: C.text } }, g.title),
              ),
              h('ol', { style: { margin: 0, padding: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 8 } },
                g.steps.map((n) => h('li', {
                  key: n,
                  style: { fontSize: 12.5, lineHeight: 1.6, display: 'flex', gap: 6 },
                },
                  h('span', { style: { color: C.dim, fontVariantNumeric: 'tabular-nums' } }, n + '.'),
                  h('span', { style: { color: C.text } }, t('authStep' + n)),
                )),
              ),
            )
            if (gi === groups.length - 1) return [card]
            return [card, h('div', {
              key: 'a' + gi, 'aria-hidden': true,
              style: { flex: '0 0 64px', alignSelf: 'center', display: 'flex', alignItems: 'center' },
            },
              h('div', { style: { flex: 1, borderTop: '1.5px dashed ' + FLOW_ARROW } }),
              h('div', {
                style: {
                  width: 0, height: 0, marginLeft: -1, flexShrink: 0,
                  borderTop: '4.5px solid transparent', borderBottom: '4.5px solid transparent',
                  borderLeft: '7px solid ' + FLOW_ARROW,
                },
              }),
            )]
          }),
        ),
      )
    }

    /**
     * 授权三屏共用的内容区。
     * 黑白配色：卡片靠描边 + 极淡投影分层，主按钮用「前景色作底」的对比按钮。
     */
    function AuthShell(props) {
      return h('div', {
        style: {
          flex: 1, minHeight: 0, overflow: 'auto',
          padding: '18px 24px 16px',
          display: 'flex', flexDirection: 'column',
        },
      },
        h('div', { style: { width: '100%', display: 'flex', flexDirection: 'column', gap: 22 } },
          h('div', {
            style: {
              border: '1px solid ' + C.border, borderRadius: 16, background: C.layer1, flexShrink: 0,
              boxShadow: '0 8px 30px color-mix(in srgb, ' + C.text + ' 10%, transparent), 0 2px 8px color-mix(in srgb, ' + C.text + ' 6%, transparent)',
              padding: props.padding || '32px 32px 32px',
            },
          }, props.children),
          props.footer || null,
        ),
      )
    }

    /** 打开外部链接（授权页在浏览器新标签里开） */
    function openExternal(url) {
      if (!url) return false
      try {
        const win = window.open(url, '_blank', 'noopener')
        if (win) win.opener = null
        return true
      } catch { return false }
    }

    // ── 授权：未绑定（图 2） ─────────────────────────────────
    function UnboundView(props) {
      const t = props.t
      return h(AuthShell, { padding: '32px', footer: h(AuthFlow, { t }) },
        h('div', {
          style: {
            display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center',
            justifyContent: 'center', minHeight: 360,
          },
        },
          h(BrandTile, { size: 84, radius: 20 }),
          h('div', { style: { fontSize: 22, fontWeight: 700, color: C.text, marginTop: 22, lineHeight: 1.35 } }, t('unboundTitle')),
          h('div', { style: { fontSize: 13.5, color: C.dim, lineHeight: 1.7, marginTop: 9, maxWidth: 520 } }, t('unboundDesc')),
          h('button', {
            type: 'button',
            style: { ...btnContrast, height: 44, padding: '0 30px', fontSize: 14.5, borderRadius: 12, marginTop: 28 },
            // 一次点击同时做两件事：把申请页开出来 + 进粘贴页（用户复制完 key 回来就能贴）
            onClick: () => {
              if (props.authorizeUrl) openExternal(props.authorizeUrl)
              props.onStart()
            },
          }, t('getAuth')),
        ),
      )
    }

    // ── 授权：粘贴 API Key（图 3） ───────────────────────────
    function PasteView(props) {
      const t = props.t
      const [token, setToken] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [fallback, setFallback] = useState(false)

      const submit = useCallback(async (event) => {
        if (event && event.preventDefault) event.preventDefault()
        const value = token.trim()
        if (!value) { setError(t('apiKeyLabel') + ' 不能为空'); return }
        setBusy(true); setError(''); setFallback(false)
        try {
          // 只提交 key：服务地址沿用已保存的 / cordis.patch.yml 里的
          const r = await api('auth', { method: 'POST', body: JSON.stringify({ token: value }) })
          if (!r.ok) {
            setError((r.message || '绑定失败') + (r.hint ? '\n' + r.hint : ''))
            setFallback(!!r.notReady)
            return
          }
          setToken('')
          if (props.onBound) props.onBound(r)
        } catch (e) {
          setError(e.message)
          setFallback(!!(e && e.needBind))
        } finally { setBusy(false) }
      }, [token, t, props])

      // 没有地址时不要伪装成可点：置灰 + 说明，避免「点了没反应」
      const jump = props.authorizeUrl
      const canJump = !!jump

      return h(AuthShell, { padding: '28px 32px 32px', footer: h(AuthFlow, { t }) },
        // 卡片头：标题 + 右上角「取消」
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 12, marginBottom: 22 } },
          h('div', { style: { fontSize: 19, fontWeight: 700, color: C.text, minWidth: 0 } }, t('pasteTitle')),
          h('span', { style: { flex: 1 } }),
          h('button', {
            type: 'button',
            style: { ...btn, height: 32, padding: '0 14px', fontSize: 13, borderRadius: 10 },
            onClick: props.onCancel,
          }, t('cancel')),
        ),

        // 提示卡：登录/注册/建 key 都在开悟页面完成（灰色底，不用品牌色）
        h('div', {
          role: canJump ? 'button' : undefined,
          tabIndex: canJump ? 0 : undefined,
          title: jump || '',
          onClick: canJump ? () => { openExternal(jump) } : undefined,
          onKeyDown: canJump
            ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openExternal(jump) } }
            : undefined,
          style: {
            display: 'flex', alignItems: 'flex-start', gap: 14, padding: '18px 18px 18px 16px',
            borderRadius: 14, border: '1px solid ' + (canJump ? C.border : C.border),
            background: canJump ? C.layer2 : 'transparent',
            cursor: canJump ? 'pointer' : 'default', marginBottom: 24,
            opacity: canJump ? 1 : 0.75,
          },
        },
          h(BrandTile, { size: 38, radius: 10, bg: C.layer1 }),
          h('div', { style: { minWidth: 0 } },
            h('div', {
              style: {
                display: 'inline-flex', alignItems: 'center', gap: 6,
                fontSize: 14, fontWeight: 600, color: canJump ? C.text : C.dim, marginBottom: 5,
                textDecoration: canJump ? 'underline' : 'none', textUnderlineOffset: 3,
              },
            }, t('jumpTitle'), canJump ? iconSvg([{ d: 'M7 17L17 7' }, { d: 'M9 7h8v8' }], 13) : null),
            h('div', { style: { fontSize: 12.5, color: C.dim, lineHeight: 1.65 } },
              canJump ? t('jumpDesc') : t('jumpMissing')),
          ),
        ),

        h('div', { style: { marginBottom: 20 } },
          h('label', { style: { ...label, fontSize: 12.5, marginBottom: 8 }, htmlFor: 'ucap-kb-apikey' }, t('apiKeyLabel')),
          h('input', {
            id: 'ucap-kb-apikey',
            style: { ...input, ...mono, height: 42, fontSize: 13, borderRadius: 10, padding: '0 14px' },
            value: token, spellCheck: false,
            onChange: (e) => setToken(e.target.value), placeholder: t('apiKeyPlaceholder'),
            autoComplete: 'off',
            onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void submit() } },
          }),
        ),
        h('button', {
          type: 'button',
          style: { ...btnContrast, height: 44, padding: '0 26px', fontSize: 14.5, borderRadius: 12 },
          disabled: busy,
          onClick: () => { void submit() },
        }, busy ? h(Spinner) : null, busy ? t('verifying') : t('verifyBind')),
        h(ErrorBox, { message: error }),
        fallback ? h('div', { style: { marginTop: 10, fontSize: 12, color: C.dim, lineHeight: 1.65 } }, t('authNotReady')) : null,
      )
    }

    // ── 授权：完成（图 4） ───────────────────────────────────
    function DoneView(props) {
      const t = props.t
      return h(AuthShell, { padding: '40px 32px 36px' },
        h('div', { style: { display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' } },
          h('div', {
            'aria-hidden': true,
            style: {
              width: 68, height: 68, borderRadius: 20, flexShrink: 0,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: C.layer2, border: '1px solid ' + C.border, color: C.text,
            },
          },
            h('svg', { width: 30, height: 30, viewBox: '0 0 24 24', fill: 'none' },
              h('path', { d: 'M4.5 12.5l5 5 10-11', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round', strokeLinejoin: 'round' }),
            ),
          ),
          h('div', { style: { fontSize: 21, fontWeight: 700, color: C.text, marginTop: 20 } }, t('doneTitle')),
          h('div', { style: { fontSize: 13.5, color: C.dim, lineHeight: 1.7, marginTop: 9, maxWidth: 400 } }, t('doneDesc')),
        ),
        h('div', { style: { height: 1, background: C.border, margin: '26px 0 20px' } }),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: 14 } },
          h('div', { style: { display: 'flex', gap: 24, alignItems: 'baseline' } },
            h('span', { style: { width: 84, flexShrink: 0, fontSize: 12.5, color: C.dim } }, t('doneStatus')),
            h('span', { style: { fontSize: 13, color: C.text } }, t('doneStatusValue')),
          ),
          h('div', { style: { display: 'flex', gap: 24, alignItems: 'baseline' } },
            h('span', { style: { width: 84, flexShrink: 0, fontSize: 12.5, color: C.dim } }, t('apiKeyLabel')),
            h('span', { style: { fontSize: 13, color: C.text, ...mono, wordBreak: 'break-all' } }, props.tokenHint || '—'),
          ),
        ),
        h('div', { style: { marginTop: 26 } },
          h('button', {
            type: 'button',
            style: { ...btnContrast, height: 42, padding: '0 24px', fontSize: 14, borderRadius: 12 },
            onClick: props.onDone,
          }, t('done')),
        ),
      )
    }

    // ── 文件类型 ────────────────────────────────────────────
    // 和列表里的视觉一致：类型图标按扩展名上色，类型列显示扩展名本身。
    const TYPE_COLORS = {
      pdf: '#e5484d',
      doc: '#2b6cb0',
      docx: '#2b6cb0',
      xls: '#1a7f37',
      xlsx: '#1a7f37',
      ppt: '#c2410c',
      pptx: '#c2410c',
      md: '#6b7280',
      txt: '#6b7280',
      zip: '#92400e',
    }

    function fileTypeOf(doc) {
      const fromApi = String((doc && doc.fileType) || '').toLowerCase()
      if (fromApi) return fromApi
      const s = String((doc && doc.name) || '')
      const i = s.lastIndexOf('.')
      return i > 0 ? s.slice(i + 1).toLowerCase() : ''
    }

    function TypeIcon(props) {
      const ext = String(props.ext || '').toLowerCase()
      const color = TYPE_COLORS[ext] || C.dim
      return h('span', {
        'aria-hidden': true,
        style: {
          width: 20, height: 20, borderRadius: 5, flexShrink: 0,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: 'color-mix(in srgb, ' + color + ' 18%, transparent)',
          color, fontSize: 9, fontWeight: 700, letterSpacing: -0.3,
          textTransform: 'uppercase',
        },
      }, props.isFolder ? '▸' : (ext ? ext.slice(0, 3) : '·'))
    }

    // ── 知识库卡片 ──────────────────────────────────────────
    function Pager(props) {
      const t = props.t
      const pages = Math.max(1, Math.ceil(props.total / props.pageSize))
      const page = Math.min(Math.max(1, props.page), pages)
      const nums = []
      const start = Math.max(1, Math.min(page - 2, pages - 4))
      for (let n = start; n <= Math.min(pages, start + 4); n++) nums.push(n)
      const [jump, setJump] = useState('')
      const go = (n) => props.onChange(Math.min(Math.max(1, n), pages))
      const btn = (label, onClick, disabled, active) => h('button', {
        type: 'button',
        disabled,
        onClick,
        style: {
          minWidth: 30, height: 30, padding: '0 8px', borderRadius: 7, cursor: disabled ? 'default' : 'pointer',
          border: '1px solid ' + (active ? C.border2 : 'transparent'),
          background: active ? C.layer2 : 'transparent',
          color: active ? C.text : (disabled ? C.border2 : C.dim),
          fontSize: 12.5, fontFamily: 'inherit', opacity: disabled ? 0.5 : 1,
        },
      }, label)

      return h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: C.dim } },
        h('span', { style: { marginRight: 4 } }, t('totalCount').replace('{n}', String(props.total))),
        btn('‹', () => go(page - 1), page <= 1),
        ...nums.map((n) => btn(String(n), () => go(n), false, n === page)),
        btn('›', () => go(page + 1), page >= pages),
        h('span', { style: { margin: '0 4px 0 8px' } }, t('jumpTo')),
        h('input', {
          style: { ...input, width: 46, height: 30, padding: '0 6px', textAlign: 'center', fontSize: 12.5 },
          value: jump,
          onChange: (e) => setJump(e.target.value.replace(/[^\d]/g, '')),
          onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); go(Number(jump) || page); setJump('') } },
          'aria-label': t('jumpTo'),
        }),
        h('span', null, t('pageUnit')),
      )
    }

    function KbCards(props) {
      const t = props.t
      const [query, setQuery] = useState('')
      const [page, setPage] = useState(1)
      const [pendingDelete, setPendingDelete] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      // 点不开的库给一句提示（顶部提示条 + 自动消失）
      const [notice, setNotice] = useState('')
      const noticeTimer = useRef(null)
      // 卡片网格：最多 4 列，列数按容器实际宽度算
      const gridRef = useRef(null)
      const cols = useGridColumns(gridRef, { min: 215, gap: 14, max: 4 })
      // 一页 11 个：加上末尾的「新建知识库」卡片正好 12 个，4 列时铺满 3 行
      const PAGE_SIZE = 11

      const flash = useCallback((message) => {
        setNotice(message)
        if (noticeTimer.current) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(''), 4000)
      }, [])

      useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current) }, [])

      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        if (!q) return props.knowledgeBases
        return props.knowledgeBases.filter((kb) => String(kb.name || '').toLowerCase().includes(q))
      }, [props.knowledgeBases, query])
      const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
      const current = Math.min(page, totalPages)
      const pageItems = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE)

      useEffect(() => { setPage(1) }, [query])

      const doDelete = useCallback(async (kb) => {
        setBusy(true); setError('')
        try {
          await props.onDelete(kb)
          setPendingDelete(null)
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) { setPendingDelete(null); return }
          setError(e.message || String(e))
        } finally { setBusy(false) }
      }, [props])

      const card = (kb) => {
        const confirming = pendingDelete === kb.id
        const active = props.activeId === kb.id
        // 权限规则（与后端一致）：
        //   · isOwner === false 或 editable === false → 不显示编辑/删除
        //   · accessCorpusType === 2 → 实时语料库，点不开
        //   · editable === false → 点不开，且光标是 not-allowed
        const canManage = kb.isOwner !== false && kb.editable !== false
        const blocked = kb.accessCorpusType === 2 || kb.editable === false
        const openCard = () => {
          if (confirming) return
          if (kb.accessCorpusType === 2) { flash(t('kbRealtimeBlocked')); return }
          if (kb.editable === false) { flash(t('kbNoPermission')); return }
          props.onOpen(kb)
        }
        return h('div', {
          key: kb.id,
          onClick: openCard,
          title: kb.name,
          style: {
            display: 'flex', flexDirection: 'column', gap: 6, minHeight: 132,
            padding: '14px 16px 12px', borderRadius: 10,
            border: '1.5px solid ' + (confirming ? C.error : (active ? ACCENT : C.border)),
            background: active ? C.layer2 : C.layer1,
            cursor: confirming ? 'default' : (kb.editable === false ? 'not-allowed' : 'pointer'),
            opacity: blocked ? 0.92 : 1,
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 } },
            h(BrandTile, { size: 28, radius: 7 }),
            h('div', {
              style: {
                flex: 1, minWidth: 0, fontSize: 15, fontWeight: 600, color: C.text,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              },
            }, kb.name),
          ),
          h('div', {
            style: {
              fontSize: 13, color: C.dim, lineHeight: 1.6,
              display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              minHeight: 21,
            },
          }, kb.description || t('noDescription')),
          h('span', { style: { flex: 1 } }),
          confirming
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 6 } },
              h('div', { style: { fontSize: 11.5, color: C.error, lineHeight: 1.5 } }, t('deleteKbHint')),
              h('div', { style: { display: 'flex', gap: 6 } },
                h('button', {
                  type: 'button', style: { ...btnDanger, height: 24, padding: '0 8px', fontSize: 12 }, disabled: busy,
                  onClick: (e) => { e.stopPropagation(); void doDelete(kb) },
                }, busy ? t('deleting') : t('deleteKbConfirm')),
                h('button', {
                  type: 'button', style: { ...btn, height: 24, padding: '0 8px', fontSize: 12 }, disabled: busy,
                  onClick: (e) => { e.stopPropagation(); setPendingDelete(null); setError('') },
                }, t('cancel')),
              ),
            )
            : h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
              // 时间单独占一行：带「创建于」前缀再精确到秒后，卡片最窄时一行放不下会被截断
              h('div', { style: { fontSize: 12, color: C.dim, whiteSpace: 'nowrap' } },
                kb.createTime ? t('createdAtPrefix') + ' ' + fullTime(kb.createTime) : '—'),
              // 固定行高：没有编辑/删除权限的卡片也占住这一行，免得时间基线比别的卡片低
              h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 2, minHeight: 26 } },
                canManage
                  ? h(IconBtn, {
                    title: t('editKb'),
                    onClick: (e) => { e.stopPropagation(); props.onEdit(kb) },
                    children: iconPencil(),
                  })
                  : null,
                canManage
                  ? h(IconBtn, {
                    title: t('deleteKb'),
                    danger: true,
                    onClick: (e) => { e.stopPropagation(); setPendingDelete(kb.id); setError('') },
                    children: iconTrash(),
                  })
                  : null,
              ),
            ),
        )
      }

      const addTile = h('button', {
        key: '__new',
        type: 'button',
        onClick: () => props.onCreate(),
        style: {
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10,
          minHeight: 132, borderRadius: 10, border: '1.5px solid ' + C.border, background: C.layer1,
          color: C.dim, cursor: 'pointer', fontSize: 13, fontFamily: 'inherit',
        },
      },
        h('span', {
          style: {
            width: 40, height: 32, borderRadius: 8,
            border: '1px solid ' + C.border, background: C.layer2,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 19, color: C.text, lineHeight: 1,
          },
        }, '+'),
        t('newKb'),
      )

      return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'center', padding: '18px 24px 0' } },
          h('span', { style: { flex: 1 } }),
          h(SearchBox, {
            value: query,
            onChange: setQuery,
            placeholder: t('searchKbName'),
            width: 360,
          }),
        ),
        notice
          ? h('div', {
            style: {
              margin: '12px 24px 0', padding: '9px 12px', borderRadius: 8,
              border: '1px solid color-mix(in srgb, #f59e0b 55%, transparent)',
              background: 'color-mix(in srgb, #f59e0b 18%, transparent)',
              color: '#f59e0b', fontSize: 12.5, fontWeight: 500,
            },
          }, notice)
          : null,
        h('div', { ref: gridRef, style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '18px 24px 8px' } },
          h(ErrorBox, { message: error || props.error }),
          props.loading
            ? h('div', { style: { padding: 16, fontSize: 12.5, color: C.dim, display: 'flex', gap: 8, alignItems: 'center' } }, h(Spinner), t('loading'))
            : h('div', { style: { display: 'grid', gap: 14, gridTemplateColumns: 'repeat(' + cols + ', minmax(0, 1fr))' } },
              pageItems.map(card),
              addTile,
            ),
        ),
        filtered.length > PAGE_SIZE
          ? h('div', { style: { padding: '4px 24px 18px', display: 'flex', justifyContent: 'flex-end' } },
            h(Pager, { t, total: filtered.length, page: current, pageSize: PAGE_SIZE, onChange: setPage }))
          : null,
      )
    }

    // ── 知识库新建 / 编辑弹窗 ───────────────────────────────
    function KbFormModal(props) {
      const t = props.t
      const initial = props.knowledgeBase || {}
      const [name, setName] = useState(initial.name || '')
      const [description, setDescription] = useState(initial.description || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const editing = !!props.knowledgeBase

      const submit = useCallback(async () => {
        const n = name.trim()
        if (!n) { setError(t('kbName') + ' 不能为空'); return }
        setBusy(true); setError('')
        try {
          await props.onConfirm({ name: n, description: description.trim() })
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) return
          setError(e.message || String(e))
        } finally { setBusy(false) }
      }, [name, description, props, t])

      useEffect(() => {
        const onKey = (e) => { if (e && e.key === 'Escape') props.onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [props])

      return h(ModalShell, { title: editing ? t('editKb') : t('newKb'), onClose: props.onCancel, width: 460 },
        h('div', { style: { marginBottom: 12 } },
          h('label', { style: label, htmlFor: 'ucap-kb-form-name' }, t('kbName')),
          h('input', {
            id: 'ucap-kb-form-name', style: { ...input, height: 32 }, value: name,
            onChange: (e) => setName(e.target.value), placeholder: t('kbName'),
          }),
        ),
        h('div', { style: { marginBottom: 4 } },
          h('label', { style: label, htmlFor: 'ucap-kb-form-desc' }, t('kbDesc')),
          h('input', {
            id: 'ucap-kb-form-desc', style: { ...input, height: 32 }, value: description,
            onChange: (e) => setDescription(e.target.value), placeholder: t('kbDesc'),
            onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void submit() } },
          }),
        ),
        h(ErrorBox, { message: error }),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 } },
          h('button', { type: 'button', style: { ...btn, height: 30, padding: '0 12px' }, disabled: busy, onClick: props.onCancel }, t('cancel')),
          h('button', {
            type: 'button', style: { ...btnContrast, height: 30, padding: '0 14px' }, disabled: busy,
            onClick: () => { void submit() },
          }, busy ? (editing ? t('saving') : t('creating')) : (editing ? t('save') : t('create'))),
        ),
      )
    }

    // ── 移动文件 / 文件夹 ───────────────────────────────────
    function MoveDocModal(props) {
      const t = props.t
      const [tree, setTree] = useState(null)
      const [loading, setLoading] = useState(true)
      const [error, setError] = useState('')
      const [target, setTarget] = useState('0')
      const [busy, setBusy] = useState(false)

      useEffect(() => {
        let stopped = false
        void (async () => {
          try {
            const r = await api('folderTree', { query: { kbId: props.kbId } })
            if (stopped) return
            if (!r.ok) { setError(r.message || t('loadFailed')); setTree([]); return }
            setTree(Array.isArray(r.tree) ? r.tree : [])
          } catch (e) {
            if (stopped) return
            if (props.onAuthIssue && props.onAuthIssue(e)) return
            setError(e.message)
            setTree([])
          } finally { if (!stopped) setLoading(false) }
        })()
        return () => { stopped = true }
      }, [props.kbId])

      useEffect(() => {
        const onKey = (e) => { if (e && e.key === 'Escape') props.onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [props])

      // 树拍平成带缩进的行；排除自己（不能移到自己下面）
      const rows = useMemo(() => {
        const out = []
        const walk = (nodes, depth) => {
          for (const n of nodes || []) {
            if (String(n.id) === String(props.doc.id)) continue
            out.push({ id: String(n.id), name: n.name, depth })
            walk(n.children, depth + 1)
          }
        }
        walk(tree || [], 0)
        return out
      }, [tree, props.doc])

      const confirm = useCallback(async () => {
        setBusy(true); setError('')
        try {
          await props.onConfirm(target)
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) return
          setError(e.message || String(e))
        } finally { setBusy(false) }
      }, [target, props])

      // 选中行要高亮得足够明显：底色 + 品牌色描边 + 加粗 + 右侧勾选，
      // 只靠 layer2 底色在浅色主题下几乎看不出来（之前就是这个毛病）。
      const rowStyle = (selected) => ({
        display: 'flex', alignItems: 'center', gap: 8, padding: '7px 8px', borderRadius: 7,
        cursor: 'pointer', fontSize: 12.5,
        background: selected ? 'color-mix(in srgb, ' + ACCENT + ' 14%, transparent)' : 'transparent',
        boxShadow: selected ? 'inset 0 0 0 1px ' + ACCENT : 'none',
        color: selected ? C.text : C.dim,
        fontWeight: selected ? 600 : 400,
      })
      const tick = (selected) => (selected
        ? h('span', { 'aria-hidden': true, style: { marginLeft: 'auto', color: ACCENT, fontSize: 13, lineHeight: 1 } }, '✓')
        : null)

      return h(ModalShell, { title: t('moveTo'), onClose: props.onCancel, width: 460 },
        h('div', { style: { fontSize: 12, color: C.dim, marginBottom: 8 } }, props.doc.name),
        h('div', { style: { maxHeight: 300, overflow: 'auto', border: '1px solid ' + C.border, borderRadius: 8, padding: 6 } },
          loading
            ? h('div', { style: { padding: 14, fontSize: 12.5, color: C.dim } }, t('loading'))
            : h('div', null,
              h('div', {
                style: rowStyle(target === '0'),
                onClick: () => setTarget('0'),
                role: 'button', tabIndex: 0,
                'aria-pressed': target === '0',
              },
                h(TypeIcon, { isFolder: true }), t('allFiles'), tick(target === '0')),
              rows.map((r) => h('div', {
                key: r.id,
                style: { ...rowStyle(target === r.id), paddingLeft: 8 + r.depth * 16 },
                onClick: () => setTarget(r.id),
                title: r.name,
                role: 'button', tabIndex: 0,
                'aria-pressed': target === r.id,
              },
                h(TypeIcon, { isFolder: true }),
                h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, r.name),
                tick(target === r.id),
              )),
            ),
        ),
        // 明确告诉用户当前选中的是哪个目录，避免只有颜色、看不清
        h('div', { style: { marginTop: 8, fontSize: 12, color: C.dim } },
          t('moveTarget') + '：' + (target === '0'
            ? t('allFiles')
            : (rows.find((r) => r.id === target) || {}).name || target)),
        h(ErrorBox, { message: error }),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 } },
          h('button', { type: 'button', style: { ...btn, height: 30, padding: '0 12px' }, disabled: busy, onClick: props.onCancel }, t('cancel')),
          h('button', {
            type: 'button', style: { ...btnContrast, height: 30, padding: '0 14px' }, disabled: busy || loading,
            onClick: () => { void confirm() },
          }, busy ? t('moving') : t('moveConfirm')),
        ),
      )
    }

    // ── 重命名文件夹 ────────────────────────────────────────
    function RenameFolderModal(props) {
      const t = props.t
      const [name, setName] = useState(props.doc.name || '')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const inputRef = useRef(null)

      // 打开时全选，用户直接打字就能覆盖原名
      useEffect(() => {
        const el = inputRef.current
        if (el && typeof el.select === 'function') { el.focus(); el.select() }
      }, [])

      const submit = useCallback(async () => {
        const n = name.trim()
        if (!n) { setError(t('nameRequired')); return }
        // 没改就直接关，省一次没意义的请求
        if (n === (props.doc.name || '')) { props.onCancel(); return }
        setBusy(true); setError('')
        try {
          await props.onConfirm(n)
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) return
          setError(e.message || String(e))
        } finally { setBusy(false) }
      }, [name, props, t])

      return h(ModalShell, { title: t('renameFolder'), onClose: props.onCancel, width: 420 },
        h('div', { style: { marginBottom: 4 } },
          h('label', { style: label, htmlFor: 'ucap-kb-rename-name' }, t('name')),
          h('input', {
            id: 'ucap-kb-rename-name', ref: inputRef,
            style: { ...input, height: 32 }, value: name,
            placeholder: t('renameHint'),
            onChange: (e) => setName(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void submit() } },
          }),
        ),
        h(ErrorBox, { message: error }),
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 14 } },
          h('button', { type: 'button', style: { ...btn, height: 30, padding: '0 12px' }, disabled: busy, onClick: props.onCancel }, t('cancel')),
          h('button', {
            type: 'button', style: { ...btnContrast, height: 30, padding: '0 14px' }, disabled: busy,
            onClick: () => { void submit() },
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    // ── 文件列表 ────────────────────────────────────────────
    function FileList(props) {
      const t = props.t
      const [pendingDelete, setPendingDelete] = useState(null)
      const [deleting, setDeleting] = useState(false)
      const [error, setError] = useState('')
      const [uploading, setUploading] = useState(false)
      const [uploadNote, setUploadNote] = useState('')
      const [uploadError, setUploadError] = useState('')
      const [creatingFolder, setCreatingFolder] = useState(false)
      const [folderName, setFolderName] = useState('')
      const [folderBusy, setFolderBusy] = useState(false)
      const [folderError, setFolderError] = useState('')
      const [previewDoc, setPreviewDoc] = useState(null)
      const [movingDoc, setMovingDoc] = useState(null)
      const [renamingDoc, setRenamingDoc] = useState(null)
      const fileInputRef = useRef(null)

      useEffect(() => {
        setPendingDelete(null); setError('')
        setUploadNote(''); setUploadError('')
        setCreatingFolder(false); setFolderName(''); setFolderError(''); setFolderBusy(false)
        setPreviewDoc(null)
        setMovingDoc(null)
        setRenamingDoc(null)
      }, [props.kbId, props.folderId])

      // Esc 关闭预览
      useEffect(() => {
        if (!previewDoc) return undefined
        const onKey = (e) => { if (e && e.key === 'Escape') setPreviewDoc(null) }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [previewDoc])

      // 在当前知识库/当前目录下新建文件夹（kbdoc/add，type=1）
      const doCreateFolder = useCallback(async () => {
        const name = folderName.trim()
        if (!name) { setFolderError(t('folderName') + ' 不能为空'); return }
        setFolderBusy(true); setFolderError('')
        try {
          const r = await api('folderAdd', {
            method: 'POST',
            body: JSON.stringify({ kbId: props.kbId, name, parentId: props.folderId || '0' }),
          })
          if (!r.ok) { setFolderError(r.message || t('folderName')); return }
          setFolderName(''); setCreatingFolder(false)
          if (props.onFolderCreated) props.onFolderCreated()
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) { setCreatingFolder(false); return }
          setFolderError(e.message || String(e))
        } finally { setFolderBusy(false) }
      }, [folderName, props, t])

      // 上传：浏览器把文件原始字节直接 POST 给宿主半，宿主再按开悟的两步流程入库。
      // 多个文件就一个个传，串行更好定位是哪个失败了。
      const doUpload = useCallback(async (fileList) => {
        const list = Array.from(fileList || [])
        if (!list.length) return
        // 先做整批预检：有不合规的直接中止，不传半截
        const bad = []
        for (const f of list) {
          const v = checkUploadFileClient(f, t)
          if (!v.ok) bad.push(v.message)
        }
        if (bad.length) {
          setUploadNote(''); setUploadError(bad.join('\n'))
          if (fileInputRef.current) fileInputRef.current.value = ''
          return
        }
        setUploading(true); setUploadError(''); setUploadNote('')
        const done = []
        // 失败时把「上传中…」清掉，否则那行文案会一直挂着，看着像卡死
        const failWith = (msg) => { setUploadNote(''); setUploadError(msg) }
        try {
          for (let i = 0; i < list.length; i++) {
            const f = list[i]
            setUploadNote(t('uploading') + ' ' + (i + 1) + '/' + list.length + ' · ' + f.name)
            const r = await api('upload', {
              method: 'POST',
              body: f,
              query: { kbId: props.kbId, parentId: props.folderId || '0' },
              headers: {
                'content-type': f.type || 'application/octet-stream',
                // 文件名走 header，必须编码，否则中文/空格会被 header 规则弄坏
                'x-file-name': encodeURIComponent(f.name),
              },
            })
            if (!r.ok) { failWith((r.message || t('uploadFailed')) + '：' + f.name); break }
            done.push(r)
          }
          if (done.length) {
            setUploadNote(t('uploaded') + ' ' + done.length + ' ' + t('items'))
            if (props.onUploaded) props.onUploaded(done)
          }
        } catch (e) {
          // token 过期交给面板横幅，不算「上传失败」——但「上传中…」也得清掉
          if (props.onAuthIssue && props.onAuthIssue(e)) { setUploadNote(''); return }
          const missingRoute = e && e.payload && (e.payload.error === 'unknown_action'
            || /接口不存在/.test(e.message || ''))
          failWith(missingRoute
            ? t('uploadNeedsRestart')
            : (t('uploadFailed') + '：' + (e.message || String(e))))
        } finally {
          setUploading(false)
          if (fileInputRef.current) fileInputRef.current.value = ''
        }
      }, [props, t])

      const doDelete = useCallback(async (doc) => {
        setDeleting(true); setError('')
        try {
          const r = await api('delete', { method: 'POST', body: JSON.stringify({ id: doc.id }) })
          if (!r.ok) { setError(r.message || '删除失败'); return }
          setPendingDelete(null)
          if (props.onDeleted) props.onDeleted(doc)
        } catch (e) {
          // token 过期不算「删除失败」，交给面板弹重新绑定
          if (props.onAuthIssue && props.onAuthIssue(e)) { setPendingDelete(null); return }
          setError(e.message)
        } finally { setDeleting(false) }
      }, [props])

      const items = props.items || []
      // 出错时必须有优先权：之前是 uploadNote || uploadError，失败后仍停在
      // 「上传中…」文案上，真实报错被盖住，看起来像卡死。
      const uploadMessage = uploadError || uploadNote
      const allowedExts = Array.isArray(uploadCfg().allowedExtensions) ? uploadCfg().allowedExtensions : []
      const acceptAttr = allowedExts.map((e) => '.' + e).join(',')

      // 预览占满内容区；返回后列表状态还在
      if (previewDoc) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
          h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 8, padding: '10px 24px',
              borderBottom: '1px solid ' + C.border,
            },
          },
            h('button', { type: 'button', style: { ...btn, height: 28, padding: '0 10px', fontSize: 12.5 }, onClick: () => setPreviewDoc(null) },
              '← ' + t('backToList')),
            h('span', {
              style: { flex: 1, minWidth: 0, fontSize: 12.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              title: previewDoc.name,
            }, previewDoc.name),
            // 不再放「下载」：预览引擎自带下载，重复一个按钮反而更容易点错
          ),
          h('iframe', {
            src: docPreviewHref(previewDoc),
            title: previewDoc.name,
            style: { flex: 1, minHeight: 0, width: '100%', border: 0, background: C.layer1 },
          }),
        )
      }

      const bcPath = props.path || []
      const crumbs = [h('button', {
        key: 'root',
        type: 'button',
        style: { border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: C.dim, fontSize: 12.5, fontFamily: 'inherit' },
        onClick: () => props.onNavigate && props.onNavigate(-1),
      }, t('allFiles'))]
      bcPath.forEach((f, i) => {
        crumbs.push(h('span', { key: 'sep' + i, style: { color: C.dim } }, '/'))
        const last = i === bcPath.length - 1
        crumbs.push(last
          ? h('span', { key: 'f' + i, style: { color: C.text, fontSize: 12.5, maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, f.name)
          : h('button', {
            key: 'f' + i,
            type: 'button',
            style: { border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: C.dim, fontSize: 12.5, fontFamily: 'inherit' },
            onClick: () => props.onNavigate && props.onNavigate(i),
          }, f.name))
      })

      const statusCell = (doc) => {
        if (doc.isFolder) return '—'
        const label = statusText(props.t, doc.status) || '—'
        const color = statusColor(doc.status)
        return h('span', {
          style: {
            display: 'inline-flex', alignItems: 'center', gap: 6, height: 24, padding: '0 8px',
            borderRadius: 6, border: '1px solid ' + C.border, fontSize: 12, color: C.text, whiteSpace: 'nowrap',
          },
        },
          h('span', {
            title: label,
            style: {
              width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: color,
              animation: String(doc.status) === '1' ? 'dsh-ucap-kb-pulse 1.2s ease-in-out infinite' : 'none',
            },
          }),
          label)
      }

      const progressCell = (doc) => {
        if (doc.isFolder) return '—'
        const p = typeof doc.progress === 'number' && Number.isFinite(doc.progress)
          ? Math.max(0, Math.min(100, Math.round(doc.progress)))
          : null
        const color = statusColor(doc.status)
        return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 8 } },
          h('span', {
            style: { width: 120, height: 6, borderRadius: 3, background: C.layer2, overflow: 'hidden', flexShrink: 0 },
          }, h('span', { style: { display: 'block', width: (p === null ? 0 : p) + '%', height: '100%', background: color } })),
          h('span', { style: { fontSize: 12, color: C.dim, fontVariantNumeric: 'tabular-nums' } }, p === null ? '—' : p + '%'))
      }

      return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
        // 工具栏：搜索 / 状态筛选 / 新建文件夹 / 添加文件
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, padding: '14px 24px 0', flexWrap: 'wrap' } },
          h(SearchBox, {
            value: props.filter || '',
            onChange: (v) => props.onFilter && props.onFilter(v),
            placeholder: t('searchFiles'),
            width: 320,
            height: 34,
          }),
          h(SelectBox, {
            value: props.status || '',
            title: t('statusFilter'),
            allLabel: t('allStatus'),
            options: [['0', t('statusPending')], ['1', t('statusProcessing')], ['2', t('statusDone')], ['-3', t('statusFailed')]],
            onChange: (v) => props.onStatus && props.onStatus(v),
          }),
          h('span', { style: { flex: 1 } }),
          h('input', {
            ref: fileInputRef,
            type: 'file',
            multiple: true,
            accept: acceptAttr || undefined,
            style: { display: 'none' },
            onChange: (e) => { void doUpload(e.target.files) },
          }),
          h('button', {
            type: 'button',
            title: t('newFolder'),
            style: { ...btn, height: 34, padding: '0 12px', fontSize: 12.5 },
            disabled: folderBusy,
            onClick: () => { setCreatingFolder((v) => !v); setFolderError('') },
          }, t('newFolder')),
          h('button', {
            type: 'button',
            title: t('uploadHint'),
            style: { ...btnPrimary, height: 34, padding: '0 14px', fontSize: 12.5 },
            disabled: uploading,
            onClick: () => { if (fileInputRef.current) fileInputRef.current.click() },
          }, uploading ? h(Spinner) : null, uploading ? t('uploading') : '+ ' + t('addFile')),
        ),

        // 面包屑
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6, padding: '12px 24px 0', minWidth: 0 } }, ...crumbs),

        creatingFolder
          ? h('div', { style: { margin: '10px 24px 0', display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('input', {
              style: { ...input, height: 32, width: 240 }, value: folderName,
              onChange: (e) => setFolderName(e.target.value), placeholder: t('folderName'),
              onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void doCreateFolder() } },
            }),
            h('button', {
              type: 'button', style: { ...btnContrast, height: 32, padding: '0 12px', fontSize: 12.5 }, disabled: folderBusy,
              onClick: () => { void doCreateFolder() },
            }, folderBusy ? h(Spinner) : null, folderBusy ? t('creating') : t('createFolder')),
            h('button', {
              type: 'button', style: { ...btn, height: 32, padding: '0 12px', fontSize: 12.5 }, disabled: folderBusy,
              onClick: () => { setCreatingFolder(false); setFolderName(''); setFolderError('') },
            }, t('cancel')),
          )
          : null,
        folderError
          ? h('div', { style: { padding: '6px 24px 0', fontSize: 11.5, color: C.error } }, folderError)
          : null,
        uploadMessage
          ? h('div', { style: { padding: '6px 24px 0', fontSize: 11.5, color: uploadError ? C.error : C.dim } },
            uploadMessage,
            // 403「接口不允许通过 API Key 访问」不是 key 的问题，别让人去重新绑定
            uploadError && /不允许通过\s*API\s*Key/.test(uploadMessage)
              ? h('div', { style: { marginTop: 2, color: C.dim } }, t('uploadForbidden'))
              : null,
          )
          : null,

        // 加载失败：横幅 + 重试
        props.loadError
          ? h('div', {
            style: {
              margin: '10px 24px 0', padding: '9px 12px', borderRadius: 8,
              border: '1px solid color-mix(in srgb, ' + C.error + ' 35%, transparent)',
              background: 'color-mix(in srgb, ' + C.error + ' 8%, transparent)',
              display: 'flex', alignItems: 'center', gap: 10,
            },
          },
            h('span', { style: { flex: 1, color: C.error, fontSize: 12.5, wordBreak: 'break-word' } }, t('statusRefreshFailed')),
            h('button', { type: 'button', style: { ...btn, height: 26, padding: '0 10px', fontSize: 12 }, onClick: props.onRefresh }, t('retry')),
          )
          : h(ErrorBox, { message: error }),

        // 表格
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '10px 24px 0' } },
          props.loading
            ? h('div', { style: { padding: 20, fontSize: 12.5, color: C.dim, display: 'flex', gap: 8, alignItems: 'center' } }, h(Spinner), t('loading'))
            : items.length === 0
              ? h('div', { style: { padding: 20, fontSize: 12.5, color: C.dim } }, t('emptyFiles'))
              : h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12.5 } },
                h('thead', null,
                  h('tr', null,
                    ...[
                      [t('name'), 'left'],
                      [t('status'), 'left'],
                      [t('progressCol'), 'left'],
                      [t('type'), 'left'],
                      [t('createdAt'), 'left'],
                      [t('actions'), 'right'],
                    ].map(([head, align], i) =>
                      h('th', {
                        key: i,
                        style: {
                          textAlign: align,
                          padding: '8px 0 8px 12px', fontWeight: 500, color: C.dim, fontSize: 12,
                          borderBottom: '1px solid ' + C.border, position: 'sticky', top: 0,
                          background: C.bg, whiteSpace: 'nowrap',
                        },
                      }, head)),
                  ),
                ),
                h('tbody', null,
                  items.map((doc) => {
                    const confirming = pendingDelete === doc.id
                    const ext = fileTypeOf(doc)
                    return h('tr', {
                      key: doc.id,
                      style: { borderBottom: '1px solid ' + C.border },
                    },
                      h('td', { style: { padding: '13px 0 13px 12px', color: C.text, fontSize: 13, maxWidth: 420 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, minWidth: 0 } },
                          h(TypeIcon, { ext, isFolder: doc.isFolder }),
                          doc.isFolder
                            ? h('button', {
                              type: 'button',
                              onClick: () => props.onOpenFolder && props.onOpenFolder(doc),
                              style: {
                                border: 'none', background: 'none', padding: 0, cursor: 'pointer',
                                color: C.text, fontSize: 12.5, fontFamily: 'inherit',
                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 380,
                              },
                            }, doc.name)
                            : h('span', {
                              style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 380 },
                              title: doc.name,
                            }, doc.name),
                        ),
                      ),
                      h('td', { style: { padding: '13px 0 13px 12px' } }, statusCell(doc)),
                      h('td', { style: { padding: '13px 0 13px 12px' } }, progressCell(doc)),
                      h('td', { style: { padding: '13px 0 13px 12px', color: C.dim } }, doc.isFolder ? '—' : (ext || '—')),
                      h('td', { style: { padding: '13px 0 13px 12px', color: C.dim, whiteSpace: 'nowrap' } },
                        fullTime(doc.createTime)),
                      h('td', { style: { padding: '13px 0 13px 12px', textAlign: 'right', whiteSpace: 'nowrap' } },
                        confirming
                          ? h('span', { style: { display: 'inline-flex', gap: 6, alignItems: 'center' } },
                            h('span', { style: { fontSize: 11.5, color: C.error } }, t('deleteHint')),
                            h('button', {
                              type: 'button', style: { ...btnDanger, height: 26, padding: '0 9px', fontSize: 12 },
                              onClick: () => doDelete(doc), disabled: deleting,
                            }, deleting ? t('deleting') : t('deleteConfirm')),
                            h('button', {
                              type: 'button', style: { ...btn, height: 26, padding: '0 9px', fontSize: 12 },
                              onClick: () => setPendingDelete(null), disabled: deleting,
                            }, t('cancel')),
                          )
                          : h('span', { style: { display: 'inline-flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' } },
                            // 上游只支持移动文件（文件夹会报「仅支持移动文件，文件夹不可移动」），
                            // 所以文件夹行不显示移动按钮，换成重命名；文件行没有重命名。
                            !doc.isFolder
                              ? h(RowAction, {
                                title: t('moveTo'),
                                label: t('move'),
                                onClick: () => setMovingDoc(doc),
                              })
                              : h(RowAction, { title: t('renameFolder'), onClick: () => setRenamingDoc(doc) }, iconPencil()),
                            !doc.isFolder && canPreviewName(doc.name)
                              ? h(RowAction, { title: t('preview'), onClick: () => setPreviewDoc(doc) }, iconEye())
                              : null,
                            !doc.isFolder
                              ? h(RowAction, {
                                href: docFileHref(doc, 'attachment'),
                                download: doc.name,
                                title: t('download'),
                              }, iconDownload())
                              : null,
                            h(RowAction, {
                              title: t('delete'),
                              tone: 'danger',
                              onClick: () => setPendingDelete(doc.id),
                            }, iconTrash()),
                          ),
                      ),
                    )
                  }),
                ),
              ),
        ),
        // 底部计数
        h('div', { style: { padding: '10px 24px 16px', display: 'flex', justifyContent: 'flex-end', fontSize: 12.5, color: C.dim } },
          t('totalCount').replace('{n}', String(props.total || 0))),

        movingDoc
          ? h(MoveDocModal, {
            t,
            kbId: props.kbId,
            doc: movingDoc,
            onCancel: () => setMovingDoc(null),
            onAuthIssue: props.onAuthIssue,
            onConfirm: async (parentId) => {
              const r = await api('docMove', {
                method: 'POST',
                body: JSON.stringify({ id: movingDoc.id, parentId }),
              })
              if (!r.ok) throw new Error(r.message || t('moveFailed'))
              setMovingDoc(null)
              if (props.onMoved) props.onMoved()
            },
          })
          : null,

        renamingDoc
          ? h(RenameFolderModal, {
            t,
            doc: renamingDoc,
            onCancel: () => setRenamingDoc(null),
            onAuthIssue: props.onAuthIssue,
            onConfirm: async (name) => {
              const r = await api('docRename', {
                method: 'POST',
                body: JSON.stringify({ id: renamingDoc.id, name }),
              })
              if (!r.ok) throw new Error(r.message || t('renameFailed'))
              setRenamingDoc(null)
              if (props.onMoved) props.onMoved()
            },
          })
          : null,
      )
    }

    // ── 测试范围（本地记忆） ────────────────────────────────
    const SCOPE_KEY = 'dsh-ucap-kb/test-scope'

    function readScope() {
      try {
        if (typeof localStorage === 'undefined') return []
        const raw = localStorage.getItem(SCOPE_KEY)
        if (!raw) return []
        const parsed = JSON.parse(raw)
        return Array.isArray(parsed) ? parsed.map(String).filter(Boolean) : []
      } catch { return [] }
    }

    function writeScope(ids) {
      try {
        if (typeof localStorage === 'undefined') return
        localStorage.setItem(SCOPE_KEY, JSON.stringify((ids || []).map(String)))
      } catch { /* 存不了就只在本会话生效 */ }
    }

    // ── 选库弹窗（多选） ────────────────────────────────────
    function KbPickerModal(props) {
      const t = props.t
      const kbs = props.knowledgeBases || []
      const [draft, setDraft] = useState((props.selected || []).map(String))
      const [query, setQuery] = useState('')
      const allRef = useRef(null)

      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        if (!q) return kbs
        return kbs.filter((kb) => String(kb.name || '').toLowerCase().includes(q))
      }, [kbs, query])

      const draftSet = useMemo(() => new Set(draft), [draft])
      const allChecked = filtered.length > 0 && filtered.every((kb) => draftSet.has(String(kb.id)))
      const someChecked = filtered.some((kb) => draftSet.has(String(kb.id)))

      // indeterminate 只能设在 DOM 上，React 没有对应属性
      useEffect(() => {
        if (allRef.current) allRef.current.indeterminate = !allChecked && someChecked
      }, [allChecked, someChecked])

      useEffect(() => {
        const onKey = (e) => { if (e && e.key === 'Escape') props.onCancel() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
      }, [props])

      const toggle = (id) => setDraft((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : prev.concat([id])))
      // 全选只作用于「当前搜索出来的这些」，已选但被过滤掉的不动
      const toggleAll = () => setDraft((prev) => {
        const ids = filtered.map((kb) => String(kb.id))
        if (allChecked) return prev.filter((id) => !ids.includes(id))
        const set = new Set(prev)
        for (const id of ids) set.add(id)
        return Array.from(set)
      })

      return h('div', {
        style: {
          position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(0,0,0,.45)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        },
        onMouseDown: (e) => { if (e.target === e.currentTarget) props.onCancel() },
      },
        h('div', {
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': t('pickKb'),
          style: {
            width: '100%', maxWidth: 520, maxHeight: '78vh', display: 'flex', flexDirection: 'column',
            background: C.bg, border: '1px solid ' + C.border2, borderRadius: 12,
            boxShadow: '0 24px 64px rgba(0,0,0,.45)', overflow: 'hidden',
          },
        },
          // 标题栏
          h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 8, padding: '12px 14px',
              borderBottom: '1px solid ' + C.border,
            },
          },
            h('div', { style: { fontSize: 14, fontWeight: 600, color: C.text } }, t('pickKb')),
            h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button', title: t('cancel'), 'aria-label': t('cancel'),
              onClick: props.onCancel,
              style: {
                border: '1px solid transparent', background: 'transparent', color: C.dim,
                width: 26, height: 26, borderRadius: 6, cursor: 'pointer', fontSize: 15, fontFamily: 'inherit',
              },
            }, '×'),
          ),
          // 搜索 + 全选
          h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
              borderBottom: '1px solid ' + C.border,
            },
          },
            h('input', {
              style: { ...input, height: 30, fontSize: 12.5, flex: 1 }, value: query,
              onChange: (e) => setQuery(e.target.value), placeholder: t('pickSearch'),
            }),
            h('label', {
              style: { display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, color: C.dim, cursor: 'pointer', whiteSpace: 'nowrap' },
            },
              h('input', {
                ref: allRef, type: 'checkbox', checked: allChecked, onChange: toggleAll,
                style: { cursor: 'pointer', accentColor: ACCENT }, 'aria-label': t('selectAll'),
              }),
              t('selectAll'),
            ),
          ),
          // 列表
          h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '6px 8px' } },
            props.loading
              ? h('div', { style: { padding: 16, fontSize: 12.5, color: C.dim, display: 'flex', gap: 8, alignItems: 'center' } }, h(Spinner), t('loading'))
              : filtered.length === 0
                ? h('div', { style: { padding: 16, fontSize: 12.5, color: C.dim } }, t('pickEmpty'))
                : filtered.map((kb) => {
                  const id = String(kb.id)
                  const checked = draftSet.has(id)
                  return h('label', {
                    key: id,
                    style: {
                      display: 'flex', alignItems: 'center', gap: 9, padding: '8px 8px',
                      borderRadius: 8, cursor: 'pointer',
                      background: checked ? C.layer2 : 'transparent',
                    },
                  },
                    h('input', {
                      type: 'checkbox', checked, onChange: () => toggle(id),
                      style: { cursor: 'pointer', accentColor: ACCENT, flexShrink: 0 },
                    }),
                    h('span', {
                      style: {
                        flex: 1, minWidth: 0, fontSize: 13, color: C.text,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      },
                      title: kb.name,
                    }, kb.name),
                  )
                }),
          ),
          // 底栏
          h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px',
              borderTop: '1px solid ' + C.border,
            },
          },
            h('span', { style: { fontSize: 12, color: C.dim } },
              t('selectedCount').replace('{n}', String(draft.length))),
            h('span', { style: { flex: 1 } }),
            h('button', {
              type: 'button', style: { ...btn, height: 30, padding: '0 12px' }, onClick: props.onCancel,
            }, t('cancel')),
            h('button', {
              type: 'button',
              style: { ...btnContrast, height: 30, padding: '0 14px' },
              onClick: () => props.onConfirm(draft),
            }, t('pickConfirm')),
          ),
        ),
      )
    }

    /** 已知的两种后端状态，翻成能看懂的话（其它错误用通用提示） */
    function testErrorHintKey(message) {
      const m = String(message || '')
      if (m.includes('未找到对应智能体')) return 'testErrorNoAgent'
      if (m.includes('不允许通过 API Key')) return 'testErrorNoApiKey'
      return 'testErrorHint'
    }

    /**
     * 检索结果卡片：序号 + 来源（知识库 / 文件名）+ 片段正文。
     *
     * 来源用两个 chip 分别表示「哪个库」和「哪个文件」，中间夹一个 › 箭头，
     * 一眼能看出层级；库名用品牌色底，文件名用正文色，主次分得开。
     */
    function ResultCard(props) {
      const t = props.t
      const c = props.chunk
      const [hover, setHover] = useState(false)
      const [open, setOpen] = useState(false)
      const [clipped, setClipped] = useState(false)
      const bodyRef = useRef(null)
      const snippet = String(c.snippet || '')
      const kbName = c.kbName ? String(c.kbName) : ''
      const fileName = c.fileName ? String(c.fileName) : ''

      // 要不要给「展开」按钮：看渲染后到底有没有被截掉，而不是数字数。
      // 同样是 260 字，面板宽的时候只占三四行（没截），窄的时候七八行（截了）；
      // 按字数猜就会出现「明明没截却给了按钮」「截了却没按钮」两种怪状。
      // 收起态一律加 5 行 clamp（短文本本来也超不过 5 行，不会有视觉差异），
      // 量出 scrollHeight 明显大于 clientHeight 才认为是真被截。
      useEffect(() => {
        const el = bodyRef.current
        if (!el) return undefined
        // 展开态没有 clamp，量不出溢出；沿用收起时的结论，按钮才好点回去
        if (open) return undefined
        const measure = () => setClipped(el.scrollHeight - el.clientHeight > 1)
        measure()
        if (typeof ResizeObserver === 'undefined') return undefined
        // 面板宽度会随侧栏/分屏变化，跟着重算
        const ro = new ResizeObserver(measure)
        ro.observe(el)
        return () => ro.disconnect()
      }, [open, snippet])

      const chip = (opts) => h('span', {
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 5, minWidth: 0, maxWidth: '100%',
          height: 23, padding: '0 8px', borderRadius: 6, fontSize: 12, lineHeight: 1,
          border: '1px solid ' + opts.border, background: opts.bg, color: opts.color,
          fontWeight: opts.strong ? 600 : 400,
        },
        title: opts.title,
      },
        h('span', { style: { display: 'flex', flexShrink: 0, opacity: 0.85 } }, opts.icon),
        h('span', { style: { minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, opts.text),
      )

      return h('div', {
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        style: {
          position: 'relative', marginTop: 12, borderRadius: 10, padding: '12px 14px 13px',
          border: '1px solid ' + (hover ? 'color-mix(in srgb, ' + ACCENT + ' 55%, ' + C.border2 + ')' : C.border2),
          borderLeft: '3px solid ' + (hover ? ACCENT : 'color-mix(in srgb, ' + ACCENT + ' 62%, ' + C.border2 + ')'),
          background: C.layer1,
          boxShadow: hover ? '0 2px 10px color-mix(in srgb, ' + C.text + ' 9%, transparent)' : 'none',
          transition: 'border-color .15s ease, box-shadow .15s ease',
        },
      },
        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 9 } },
          h('span', {
            style: {
              flexShrink: 0, height: 22, minWidth: 26, padding: '0 6px', borderRadius: 6,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              background: 'color-mix(in srgb, ' + ACCENT + ' 14%, transparent)',
              color: ACCENT, fontSize: 11.5, fontWeight: 700, fontVariantNumeric: 'tabular-nums',
            },
          }, '#' + c.index),
          kbName
            ? chip({
              icon: iconFolder(12), text: kbName, title: t('kbChipTitle') + '：' + kbName,
              border: 'color-mix(in srgb, ' + ACCENT + ' 32%, transparent)',
              bg: 'color-mix(in srgb, ' + ACCENT + ' 12%, transparent)',
              color: ACCENT,
            })
            : null,
          kbName
            ? h('span', { 'aria-hidden': true, style: { flexShrink: 0, color: C.dim, opacity: 0.65, fontSize: 13 } }, '›')
            : null,
          chip({
            icon: iconFile(12), text: fileName || t('source'), strong: true,
            title: fileName ? t('fileChipTitle') + '：' + fileName : t('fileChipTitle'),
            border: C.border, bg: C.layer2, color: C.text,
          }),
        ),
        h('div', {
          ref: bodyRef,
          style: {
            fontSize: 13, lineHeight: 1.75, color: C.text,
            whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            ...(!open
              ? { display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }
              : null),
          },
        }, snippet),
        clipped
          ? h('button', {
            type: 'button',
            onClick: () => setOpen(!open),
            style: {
              marginTop: 6, padding: 0, border: 'none', background: 'none', cursor: 'pointer',
              color: ACCENT, fontSize: 11.5, fontFamily: 'inherit',
            },
          }, open ? t('collapse') : t('expand'))
          : null,
      )
    }

    // ── 语义搜索测试 ────────────────────────────────────────
    function TestView(props) {
      const t = props.t
      const [query, setQuery] = useState('')
      const [busy, setBusy] = useState(false)
      const [result, setResult] = useState(null)
      const [error, setError] = useState('')
      const [picking, setPicking] = useState(false)

      const scope = props.scope || []
      const kbs = props.knowledgeBases || []
      const pickedNames = kbs.filter((kb) => scope.includes(String(kb.id))).map((kb) => kb.name)

      const run = useCallback(async () => {
        const q = query.trim()
        if (!q || busy) return
        setBusy(true); setError(''); setResult(null)
        // 不选库时不传 kbIds：由宿主/后端按当前用户全部知识库测试（和检索接口一致）
        const body = { query: q }
        if (scope.length) body.kbIds = scope
        try {
          const r = await api('search', {
            method: 'POST',
            body: JSON.stringify(body),
          })
          if (r && r.ok === false) { setError(r.message || t('testFailed')); return }
          setResult(r)
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) return
          setError(e.message)
        } finally { setBusy(false) }
      }, [query, busy, scope, props, t])

      const scopeText = scope.length
        ? t('scopePicked').replace('{n}', String(scope.length))
        : t('scopeAll')

      return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
        // 输入区
        h('div', { style: { padding: '16px 20px 10px' } },
          h('div', { style: { display: 'flex', gap: 10, alignItems: 'center' } },
            h('div', { style: { position: 'relative', flex: 1, minWidth: 0 } },
              h('input', {
                style: { ...input, height: 40, paddingRight: 42 },
                value: query,
                onChange: (e) => setQuery(e.target.value),
                onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void run() } },
                placeholder: t('testPlaceholder'),
                'aria-label': t('testPlaceholder'),
              }),
              // 输入框内部右侧：知识库范围设置
              h('button', {
                type: 'button',
                title: t('pickKb'),
                'aria-label': t('pickKb'),
                onClick: () => setPicking(true),
                style: {
                  position: 'absolute', right: 6, top: '50%', transform: 'translateY(-50%)',
                  width: 28, height: 28, borderRadius: 7, border: '1px solid transparent',
                  background: 'transparent', color: scope.length ? ACCENT : C.dim,
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontFamily: 'inherit',
                },
              },
                h('svg', { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', 'aria-hidden': true },
                  h('circle', { cx: 12, cy: 12, r: 3, stroke: 'currentColor', strokeWidth: 1.7 }),
                  h('path', {
                    d: 'M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9v.09a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51.91z',
                    stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round',
                  }),
                ),
              ),
            ),
            h('button', {
              type: 'button',
              style: { ...btnContrast, height: 40, padding: '0 18px', fontSize: 13.5 },
              disabled: busy || !query.trim(),
              onClick: () => { void run() },
            }, busy ? h(Spinner) : null, busy ? t('testing') : t('test')),
          ),
          // 范围提示
          h('div', {
            style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 9, fontSize: 11.5, color: C.dim, flexWrap: 'wrap' },
          },
            h('span', { style: { color: scope.length ? C.text : C.dim, fontWeight: scope.length ? 600 : 400 } }, scopeText),
            pickedNames.length
              ? h('span', {
                style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 460 },
                title: pickedNames.join(' / '),
              }, '· ' + pickedNames.join(' / '))
              : h('span', null, '· ' + t('testHint')),
            scope.length
              ? h('button', {
                type: 'button',
                onClick: () => props.onScopeChange([]),
                style: {
                  border: 'none', background: 'none', padding: 0, cursor: 'pointer',
                  color: ACCENT, fontSize: 11.5, fontFamily: 'inherit',
                },
              }, t('clearScope'))
              : null,
          ),
        ),
        // 结果区
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '4px 20px 20px' } },
          h(ErrorBox, { message: error }),
          error
            ? h('div', { style: { padding: '6px 0', fontSize: 11.5, color: C.dim, lineHeight: 1.6 } }, t(testErrorHintKey(error)))
            : null,
          result
            ? h('div', {
              style: {
                display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
                marginTop: 6, padding: '9px 0 7px', borderTop: '1px solid ' + C.border,
                fontSize: 12, color: C.dim,
              },
            },
              h('span', { style: { color: C.text, fontWeight: 600 } }, t('testMeta').replace('{n}', String(result.matched || 0))),
              h('span', null, '·'),
              h('span', null, result.scope === 'all' ? t('scopeAll') : scopeText),
              result.skippedKnowledgeBaseIds && result.skippedKnowledgeBaseIds.length
                ? h('span', null, '· ' + t('skippedCount').replace('{n}', String(result.skippedKnowledgeBaseIds.length)))
                : null,
            )
            : null,
          result && (!result.chunks || result.chunks.length === 0)
            ? h('div', { style: { padding: '10px 0', fontSize: 12.5, color: C.dim } }, result.note || t('noChunks'))
            : null,
          (result && result.chunks ? result.chunks : []).map((c) =>
            // key 不能只给序号：换一次检索后 #3 还是 #3，React 会复用旧组件，
            // 上一次点开的「已展开」就串到新结果里，看起来像自己展开了。
            // 带上文件名 + 正文前 32 字，内容一变就是新组件，回到收起态。
            h(ResultCard, {
              key: [c.index, c.kbName || '', c.fileName || '', String(c.snippet || '').slice(0, 32)].join('|'),
              t,
              chunk: c,
            })),
        ),

        picking
          ? h(KbPickerModal, {
            t,
            knowledgeBases: kbs,
            loading: props.loadingKbs,
            selected: scope,
            onCancel: () => setPicking(false),
            onConfirm: (ids) => { props.onScopeChange(ids); setPicking(false) },
          })
          : null,
      )
    }

// ── 主面板 ──────────────────────────────────────────────
    //
    // 四个界面（一个 state 决定，不做路由）：
    //   unbound 未绑定（图 2）→ paste 粘贴 API Key（图 3）→ done 授权完成（图 4）→ main 主界面
    //   main 里两个 tab：知识库 / 语义搜索测试
    function Panel() {
      const t = T
      const [ready, setReady] = useState(false)
      const [status, setStatus] = useState(null)
      const [screen, setScreen] = useState('unbound')
      // API Key 失效（401）时挂在这里；非空就提示「重新绑定」并停在粘贴页
      const [authIssue, setAuthIssue] = useState(null)   // { expired, message }
      const [tokenHint, setTokenHint] = useState('')
      const [confirmUnbind, setConfirmUnbind] = useState(false)
      const [unbinding, setUnbinding] = useState(false)
      const [tab, setTab] = useState('kb')

      const [kbs, setKbs] = useState([])
      const [kbsLoading, setKbsLoading] = useState(false)
      const [kbsError, setKbsError] = useState('')
      const [activeKb, setActiveKb] = useState(null)
      const [creatingKb, setCreatingKb] = useState(false)
      const [editingKb, setEditingKb] = useState(null)
      // 语义搜索测试的选库范围；空数组 = 全部知识库
      const [testScope, setTestScope] = useState(() => readScope())

      // 文件
      const [folderStack, setFolderStack] = useState([])   // [{id,name}]
      const [docs, setDocs] = useState({ total: 0, items: [] })
      const [docsLoading, setDocsLoading] = useState(false)
      const [docsError, setDocsError] = useState('')
      const [docFilter, setDocFilter] = useState('')
      // 状态筛选：'' = 全部；0 未处理 / 1 处理中 / 2 处理完成 / -3 处理失败
      const [statusFilter, setStatusFilter] = useState('')

      const folderId = folderStack.length ? folderStack[folderStack.length - 1].id : '0'
      const configured = !!(status && status.configured)
      const authorizeUrl = (CLIENT_CONFIG && CLIENT_CONFIG.auth && CLIENT_CONFIG.auth.authorizeUrl) || ''

      const loadStatus = useCallback(async () => {
        try {
          const r = await api('status')
          setStatus(r)
          setTokenHint(r.tokenHint || '')
          return r
        } catch (e) {
          setStatus({ ok: false, configured: false, message: e.message })
          return null
        } finally { setReady(true) }
      }, [])

      // 统一处理「API Key 失效」：返回 true 表示这次失败是鉴权问题，调用方不用再报别的错
      const noteAuth = useCallback((e) => {
        if (!e || !e.needBind) return false
        setAuthIssue({ expired: !!e.expired, message: e.message || '' })
        setScreen('paste')
        return true
      }, [])

      const loadKbs = useCallback(async () => {
        setKbsLoading(true); setKbsError('')
        try {
          const cfg = CLIENT_CONFIG || await loadClientConfig()
          const r = await api('kbs', { query: { pageNo: 1, pageSize: cfg.paging.kbPageSize } })
          if (!r.ok) { setKbsError(r.message || '加载失败'); setKbs([]); return }
          const list = r.knowledgeBases || []
          setKbs(list)
          // 返回的是完整列表时，剔除已经不存在于当前账号的选库项（换号或库被删后，
          // 旧 ID 不能继续参与「语义搜索测试」）；分页没取全时不过滤，避免误删有效选择。
          if (Number(r.total) <= list.length) {
            const existing = new Set(list.map((kb) => String(kb.id)))
            setTestScope((prev) => {
              const next = prev.filter((id) => existing.has(String(id)))
              if (next.length === prev.length) return prev
              writeScope(next)
              return next
            })
          }
          setAuthIssue(null)
        } catch (e) {
          setKbsError(e.message)
          noteAuth(e)
        } finally { setKbsLoading(false) }
      }, [noteAuth])

      const loadDocs = useCallback(async (kbId, parentId, name, statusValue) => {
        if (!kbId) return
        setDocsLoading(true); setDocsError('')
        try {
          const cfg = CLIENT_CONFIG || await loadClientConfig()
          const query = {
            kbId,
            parentId: parentId || '0',
            pageNo: 1,
            pageSize: cfg.paging.docPageSize,
          }
          if (name) query.name = name
          // status 只在选了具体状态时才传；'' 表示全部（服务端也认空值 = 不过滤）
          if (statusValue !== undefined && statusValue !== null && statusValue !== '') {
            query.status = String(statusValue)
          }
          const r = await api('docs', { query })
          if (!r.ok) { setDocsError(r.message || '加载失败'); setDocs({ total: 0, items: [] }); return }
          setDocs({ total: r.total || 0, items: r.items || [] })
        } catch (e) {
          setDocsError(e.message)
          noteAuth(e)
        } finally { setDocsLoading(false) }
      }, [noteAuth])

      // 用当前库/目录/名称/状态重新拉一次列表（上传后、删除后、入库完成后、点刷新都用它）
      const reload = useCallback(() => {
        if (!activeKb) return
        void loadDocs(activeKb.id, folderId, docFilter, statusFilter)
      }, [activeKb, folderId, docFilter, statusFilter, loadDocs])

      // 入库进度轮询：只盯「未处理(0) / 处理中(1)」的文件，已入库的不再查。
      // 文件入库可能要几分钟，所以按固定间隔拉 /api/v1/kbdoc/getStatusByCorpus，直到没有待处理项。
      const pendingKey = useMemo(() => (docs.items || [])
        .filter((d) => !d.isFolder && (d.status === 0 || d.status === 1))
        .map((d) => String(d.id))
        .join(','), [docs.items])

      useEffect(() => {
        if (!pendingKey || !CLIENT_CONFIG) return undefined
        let stopped = false
        const tick = async () => {
          try {
            const r = await api('progress', { query: { ids: pendingKey } })
            if (stopped || !r || !Array.isArray(r.items) || !r.items.length) return
            setDocs((prev) => {
              const by = new Map(r.items.map((x) => [String(x.id), x]))
              let changed = false
              const items = prev.items.map((d) => {
                const hit = by.get(String(d.id))
                if (!hit) return d
                if (hit.status === d.status && hit.progress === d.progress) return d
                changed = true
                return {
                  ...d,
                  status: hit.status,
                  progress: hit.progress,
                  statusLabel: hit.statusLabel || d.statusLabel,
                }
              })
              return changed ? { ...prev, items } : prev
            })
          } catch (e) {
            // API Key 失效就让面板接管；其它错误静默，下次轮询再试
            noteAuth(e)
          }
        }
        const timer = setInterval(tick, CLIENT_CONFIG.poll.docProgressMs)
        void tick()
        return () => { stopped = true; clearInterval(timer) }
      }, [pendingKey, noteAuth])

      // 入库全部结束后再刷一次列表：fileSize 是解析完才写回 list 的，
      // 不刷的话刚上传的文件大小会一直空着（进度轮询接口不带 fileSize）。
      const prevPendingRef = useRef('')
      useEffect(() => {
        const had = prevPendingRef.current
        prevPendingRef.current = pendingKey
        if (had && !pendingKey) reload()
      }, [pendingKey, reload])

      useEffect(() => {
        void (async () => {
          // 先把客户端配置（路由 / 限额 / 预览 / 授权地址）拿到，后面渲染和上传校验都依赖它
          try { await loadClientConfig() } catch { /* 配置拉不到时由后续请求报错 */ }
          const s = await loadStatus()
          if (!s) return
          if (!s.configured) { setScreen('unbound'); return }
          // 打开面板先把 key 校验掉：失效就直接进粘贴页，不要求用户先点进文件列表才看到 401。
          if (s.tokenValid === false) {
            setAuthIssue({ expired: !!s.expired, message: s.authMessage || '' })
            setScreen('paste')
            return
          }
          setScreen('main')
          await loadKbs()
        })()
      }, [loadStatus, loadKbs])

      const openKb = useCallback((kb) => {
        setActiveKb(kb)
        setFolderStack([])
        setDocFilter('')
        setStatusFilter('')
        void loadDocs(kb.id, '0', '', '')
      }, [loadDocs])

      const openFolder = useCallback((doc) => {
        if (!activeKb) return
        setFolderStack((prev) => prev.concat([{ id: doc.id, name: doc.name }]))
        void loadDocs(activeKb.id, doc.id, '', statusFilter)
      }, [activeKb, statusFilter, loadDocs])

      // 面包屑跳转：-1 = 全部文件（根目录）；i = 进入第 i 级文件夹
      const navigateTo = useCallback((index) => {
        if (!activeKb) return
        const next = index < 0 ? [] : folderStack.slice(0, index + 1)
        setFolderStack(next)
        void loadDocs(activeKb.id, next.length ? next[next.length - 1].id : '0', '', statusFilter)
      }, [activeKb, folderStack, statusFilter, loadDocs])

      const onDeleted = reload

      // 上传成功后刷一次列表，把新文件带出来
      const onUploaded = useCallback(() => {
        reload()
      }, [reload])

      // 新建知识库；失败时抛出，让左栏表单直接展示服务端信息
      const createKb = useCallback(async ({ name, description }) => {
        const r = await api('kbAdd', { method: 'POST', body: JSON.stringify({ name, description }) })
        if (!r.ok) throw new Error(r.message || '创建知识库失败')
        await loadKbs()
        return r.knowledgeBase
      }, [loadKbs])

      // 编辑知识库（名称 / 描述）
      const editKb = useCallback(async (kb, payload) => {
        const r = await api('kbEdit', {
          method: 'POST',
          body: JSON.stringify({ id: kb.id, name: payload.name, description: payload.description }),
        })
        if (!r.ok) throw new Error(r.message || t('save') + '失败')
        setActiveKb((prev) => (prev && prev.id === kb.id ? { ...prev, ...payload } : prev))
        await loadKbs()
        return r.result
      }, [loadKbs, t])

      // 删除知识库（不可恢复）；删掉当前打开的库时回到空状态
      const deleteKb = useCallback(async (kb) => {
        const r = await api('kbDelete', { method: 'POST', body: JSON.stringify({ id: kb.id }) })
        if (!r.ok) throw new Error(r.message || '删除知识库失败')
        setTestScope((prev) => {
          const next = prev.filter((id) => id !== kb.id)
          writeScope(next)
          return next
        })
        if (activeKb && activeKb.id === kb.id) {
          setActiveKb(null)
          setFolderStack([])
          setDocs({ total: 0, items: [] })
        }
        await loadKbs()
      }, [activeKb, loadKbs])

      // 切换账号（重新绑定 / 解除绑定）后，旧账号的知识库、当前打开的库、文件列表、
      // 以及「语义搜索测试」的选库范围全部作废——否则检索会继续带上旧账号的库 ID。
      const resetAccountState = useCallback(() => {
        setKbs([])
        setKbsError('')
        setActiveKb(null)
        setFolderStack([])
        setDocs({ total: 0, items: [] })
        setDocsError('')
        setTestScope([])
        writeScope([])
      }, [])

      // 解除绑定：清凭证 + 回到「尚未绑定」
      const unbind = useCallback(async () => {
        setUnbinding(true)
        try { await api('logout', { method: 'POST', body: '{}' }) } catch { /* 清不掉也继续把界面复位 */ }
        resetAccountState()
        setConfirmUnbind(false)
        setAuthIssue(null)
        setTokenHint('')
        setUnbinding(false)
        const s = await loadStatus()
        setScreen(s && s.configured ? 'main' : 'unbound')
      }, [loadStatus, resetAccountState])

      const changeScope = useCallback((ids) => {
        setTestScope(ids)
        writeScope(ids)
      }, [])

      if (!ready) {
        return h('div', { style: { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: C.dim, fontSize: 13, background: C.bg } },
          h(Spinner), t('loading'))
      }

      const badgeTone = authIssue ? 'warn' : configured ? 'ok' : 'muted'
      const badgeText = authIssue ? t('badgeNeedRebind') : configured ? t('badgeBound') : t('badgeUnbound')
      const unbindBtn = {
        ...btn, height: 30, padding: '0 12px', background: 'transparent',
        border: '1px solid color-mix(in srgb, ' + C.error + ' 50%, transparent)', color: C.error,
      }

      return h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, minHeight: 0 } },
        h('style', null, '@keyframes dsh-ucap-kb-spin{to{transform:rotate(360deg)}}'
            + '@keyframes dsh-ucap-kb-pulse{0%,100%{opacity:1}50%{opacity:.3}}'),

        // 头部：图标 + 标题 + 右侧「解除绑定」/ 状态徽标
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 12, padding: '16px 22px',
            borderBottom: '1px solid ' + C.border, flexWrap: 'wrap',
          },
        },
          h(BrandTile, { size: 34, radius: 10 }),
          h('div', { style: { fontSize: 21, fontWeight: 600, color: C.text, minWidth: 0 } }, t('title')),
          h('span', { style: { flex: 1 } }),
          configured && !confirmUnbind
            ? h('button', { type: 'button', style: unbindBtn, onClick: () => setConfirmUnbind(true) }, t('unbind'))
            : null,
          h(StatusBadge, { tone: badgeTone, title: authIssue ? (authIssue.message || '') : undefined }, badgeText),
        ),

        // 解除绑定的二次确认（不可逆，防误点）
        confirmUnbind
          ? h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, padding: '8px 20px', flexWrap: 'wrap',
              background: 'color-mix(in srgb, ' + C.error + ' 8%, transparent)',
              borderBottom: '1px solid color-mix(in srgb, ' + C.error + ' 35%, transparent)',
              color: C.error, fontSize: 12.5,
            },
          },
            h('span', { style: { flex: 1, minWidth: 220 } }, t('unbindHint')),
            h('button', {
              type: 'button',
              style: { ...btnDanger, height: 26, padding: '0 10px', fontSize: 12 },
              disabled: unbinding,
              onClick: () => { void unbind() },
            }, unbinding ? t('deleting') : t('unbindConfirm')),
            h('button', {
              type: 'button',
              style: { ...btn, height: 26, padding: '0 10px', fontSize: 12 },
              disabled: unbinding,
              onClick: () => setConfirmUnbind(false),
            }, t('cancel')),
          )
          : null,

        // API Key 失效：常驻横幅，和粘贴页同时出现
        authIssue
          ? h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 20px', flexWrap: 'wrap',
              background: 'color-mix(in srgb, ' + C.error + ' 16%, transparent)',
              borderBottom: '1px solid color-mix(in srgb, ' + C.error + ' 55%, transparent)',
              color: C.error, fontSize: 13, fontWeight: 500,
            },
          },
            h('span', { style: { display: 'flex', flexShrink: 0, color: C.error } },
              iconSvg([{ d: 'M12 8v5' }, { d: 'M12 16.5v.5' }, { d: 'M12 3.5l8.5 15h-17z' }], 15)),
            h('span', { style: { flex: 1, minWidth: 220 } }, t('authExpiredNotice')),
            screen !== 'paste'
              ? h('button', {
                type: 'button',
                style: { ...btnContrast, height: 26, padding: '0 10px', fontSize: 12 },
                onClick: () => setScreen('paste'),
              }, t('badgeNeedRebind'))
              : null,
          )
          : null,

        // 主体
        screen === 'unbound'
          ? h(UnboundView, {
            t,
            authorizeUrl,
            onStart: () => setScreen('paste'),
          })
          : screen === 'paste'
            ? h(PasteView, {
              t,
              authorizeUrl,
              onCancel: () => setScreen(configured ? 'main' : 'unbound'),
              onBound: (r) => {
                setAuthIssue(null)
                if (r && r.tokenHint) setTokenHint(r.tokenHint)
                // 换号/重绑后不保留上一个账号的知识库与选库范围
                resetAccountState()
                setScreen('done')
                void loadStatus()
              },
            })
            : screen === 'done'
              ? h(DoneView, {
                t,
                tokenHint,
                onDone: () => { setScreen('main'); void loadKbs() },
              })
              : h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
                // tab：知识库 / 语义搜索测试
                h('div', {
                  style: {
                    display: 'flex', alignItems: 'center', gap: 6, padding: '10px 20px',
                    borderBottom: '1px solid ' + C.border, flexWrap: 'wrap',
                  },
                },
                  ...[['kb', t('tabKb')], ['test', t('tabTest')]].map(([key, text]) =>
                    h('button', {
                      key,
                      type: 'button',
                      onClick: () => setTab(key),
                      style: {
                        height: 30, padding: '0 14px', borderRadius: 8, cursor: 'pointer',
                        border: '1px solid ' + (tab === key ? C.border2 : 'transparent'),
                        background: tab === key ? C.layer2 : 'transparent',
                        color: tab === key ? C.text : C.dim,
                        fontSize: 13, fontFamily: 'inherit', fontWeight: tab === key ? 600 : 400,
                      },
                    }, text)),
                  h('span', { style: { flex: 1 } }),
                ),

                tab === 'kb'
                  ? (activeKb
                    ? h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
                      // 库详情：返回 → 库名（可编辑）→ 创建于，下面是文件表格
                      h('div', { style: { padding: '18px 24px 0' } },
                        h('button', {
                          type: 'button',
                          style: { ...btn, height: 30, padding: '0 12px', fontSize: 12.5, borderRadius: 8 },
                          onClick: () => { setActiveKb(null); setFolderStack([]) },
                        }, '‹ ' + t('backToKb')),
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 14, flexWrap: 'wrap' } },
                          h('div', {
                            style: {
                              fontSize: 20, fontWeight: 600, color: C.text, minWidth: 0,
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            },
                            title: activeKb.name,
                          }, activeKb.name),
                          activeKb.isOwner !== false && activeKb.editable !== false
                            ? h(IconBtn, { title: t('editKb'), onClick: () => setEditingKb(activeKb), children: iconPencil() })
                            : null,
                          h('span', { style: { flex: 1 } }),
                          activeKb.createTime
                            ? h('span', { style: { fontSize: 12, color: C.dim } },
                              t('createdAtPrefix') + ' ' + fullTime(activeKb.createTime))
                            : null,
                        ),
                      ),
                      h(FileList, {
                        t, kbId: activeKb.id, folderId,
                        items: docs.items, total: docs.total, loading: docsLoading,
                        loadError: docsError,
                        filter: docFilter,
                        onFilter: (v) => { setDocFilter(v); void loadDocs(activeKb.id, folderId, v, statusFilter) },
                        onStatus: (v) => { setStatusFilter(v); void loadDocs(activeKb.id, folderId, docFilter, v) },
                        status: statusFilter,
                        onRefresh: reload,
                        path: folderStack,
                        onNavigate: navigateTo,
                        onOpenFolder: openFolder,
                        onDeleted,
                        onUploaded,
                        onFolderCreated: reload,
                        onMoved: reload,
                        onAuthIssue: noteAuth,
                      }),
                    )
                    : h(KbCards, {
                      t,
                      knowledgeBases: kbs,
                      loading: kbsLoading,
                      error: kbsError,
                      onOpen: openKb,
                      onCreate: () => setCreatingKb(true),
                      onEdit: (kb) => setEditingKb(kb),
                      onDelete: deleteKb,
                      onAuthIssue: noteAuth,
                    }))
                  : h(TestView, {
                    t,
                    knowledgeBases: kbs,
                    loadingKbs: kbsLoading,
                    scope: testScope,
                    onScopeChange: changeScope,
                    onAuthIssue: noteAuth,
                  }),
              ),

        // 新建 / 编辑知识库弹窗
        creatingKb
          ? h(KbFormModal, {
            t,
            onCancel: () => setCreatingKb(false),
            onAuthIssue: noteAuth,
            onConfirm: async (payload) => {
              await createKb(payload)
              setCreatingKb(false)
            },
          })
          : null,
        editingKb
          ? h(KbFormModal, {
            t,
            knowledgeBase: editingKb,
            onCancel: () => setEditingKb(null),
            onAuthIssue: noteAuth,
            onConfirm: async (payload) => {
              await editKb(editingKb, payload)
              setEditingKb(null)
            },
          })
          : null,
      )
    }

    // ── 注册 ────────────────────────────────────────────────
    let CTX = null
    // 只注册一次字典，之后所有组件共用同一个 t（重复 register 会撞车）
    let T = (key) => ZH[key] || key

    return {
      inject: ['slots'],
      apply(ctx) {
        CTX = ctx
        T = makeT(ctx)
        ctx.effect(() => ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 20,
          label: () => T('title'),
        }, SidebarIcon)), 'dsh-ucap-kb: sidebar entry')

        ctx.effect(() => ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
        }, Panel)), 'dsh-ucap-kb: main panel')

        console.log('[dsh-ucap-kb] 面板已注册（侧边栏 + 主区）')
      },
    }
  },
})