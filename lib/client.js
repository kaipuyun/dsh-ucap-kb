/**
 * dsh-ucap-kb — 浏览器半：侧边栏入口 + 主区面板。
 *
 * 面板做四件事：
 *   · 输入 / 更换 X-API-Key
 *   · 浏览知识库 → 文件列表
 *   · 删除文件（二次确认）
 *   · 选库做语义检索
 *
 * 接口路径不写死：启动时先请求固定的引导路径 /api/ucap-kb/config，
 * 其余路由与参数（轮询间隔、分页、状态颜色）由宿主下发。
 * 所有数据走同源路由，浏览器不直连开普云，免掉 CORS 和自签证书的问题。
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
      title: '开普云知识库',
      subtitle: '知识库与文件夹管理 / 上传删除 / 语义检索',
      setupTitle: '先接入开普云',
      rebindTitle: '重新绑定开普云账号',
      rebindIntro: '当前 X-API-Key 已失效，需要重新绑定开普云账号。',
      setupIntro: '填入 X-API-Key 即可使用。获取方式：登录开普云助手网页版，按 F12 打开开发者工具，'
        + '在任意接口请求的请求头里复制 X-API-Key 的值。',
      tokenLabel: 'X-API-Key',
      tokenPlaceholder: '粘贴 x-api-key',
      connect: '连接并保存',
      connecting: '连接中…',
      test: '测试连接',
      logout: '断开',
      connected: '已连接',
      notConnected: '未连接',
      refresh: '刷新',
      settings: '设置',
      back: '返回知识库列表',
      knowledgeBases: '知识库',
      files: '文件',
      search: '检索',
      emptyKb: '还没有知识库',
      emptyFiles: '这个知识库里没有文件',
      emptySearch: '输入一个问题即可检索；不勾选知识库时检索全部知识库',
      searchPlaceholder: '例如：这份文件里对补贴标准是怎么规定的？',
      searching: '检索中…',
      query: '检索',
      delete: '删除',
      deleteConfirm: '确认删除',
      cancel: '取消',
      deleting: '删除中…',
      deleteHint: '删除后不可恢复',
      total: '共',
      items: '项',
      matched: '命中',
      chunks: '条片段',
      source: '来源',
      noMatch: '没有命中片段。可能是文件还没解析建索引，或问题与该库内容无关。',
      loadFailed: '加载失败',
      retry: '重试',
      tokenSaved: '已保存并验证通过',
      folder: '文件夹',
      root: '根目录',
      allFiles: '全部文件',
      download: '下载',
      preview: '预览',
      backToList: '返回列表',
      unsupportedType: '不支持的文件类型',
      tooLarge: '文件太大',
      limitLabel: '上限',
      selected: '已选',
      clearSelection: '清空选择',
      searchScope: '检索范围',
      name: '名称',
      status: '状态',
      progressCol: '进度',
      statusPending: '未处理',
      statusProcessing: '处理中',
      statusDone: '处理完成',
      statusFailed: '处理失败',
      statusUnknown: '未知',
      size: '大小',
      createdAt: '创建时间',
      upload: '上传文件',
      uploading: '上传中…',
      uploaded: '已上传',
      uploadFailed: '上传失败',
      uploadHint: 'PDF/DOC/DOCX ≤150MB，MD/TXT/XLS/XLSX ≤10MB；可多选，上传后后台解析入库',
      uploadNeedsRestart: '上传接口不存在：插件更新过，需要重启 DSH（dsh web）后重试。',
      newKb: '新建知识库',
      kbName: '知识库名称',
      kbDesc: '描述（可空）',
      create: '创建',
      creating: '创建中…',
      deleteKb: '删除知识库',
      deleteKbConfirm: '确认删除知识库',
      deleteKbHint: '知识库及库内文件将全部删除，不可恢复',
      newFolder: '新建文件夹',
      folderName: '文件夹名称',
      createFolder: '创建文件夹',
      allStatus: '全部状态',
      statusFilter: '状态筛选',
      actions: '操作',
      allKbs: '全部知识库',
      allKbsHint: '不勾选即检索全部知识库',
      rebind: '重新绑定',
      needRebindBadge: '需重新绑定',
      authBannerExpired: 'X-API-Key 已过期，请重新绑定开普云账号。',
      authBannerInvalid: 'X-API-Key 无效，请重新绑定开普云账号。',
      authSetupNotice: 'Token 已失效，请重新登录开普云助手网页版（F12 → 任意接口请求头里复制新的 X-API-Key），粘贴到下面保存。',
      loading: '加载中…',
    }
    const EN = {
      title: 'Kaipu knowledge base',
      subtitle: 'Manage libraries and folders, upload/delete files, search knowledge',
      setupTitle: 'Connect Kaipu Cloud',
      rebindTitle: 'Re-bind Kaipu account',
      rebindIntro: 'The X-API-Key is no longer valid. Please re-bind your Kaipu account.',
      setupIntro: 'Paste an X-API-Key to start. To get one: sign in to the Kaipu web console, '
        + 'open DevTools (F12), and copy the X-API-Key header from any API request.',
      tokenLabel: 'X-API-Key',
      tokenPlaceholder: 'Paste the x-api-key',
      connect: 'Connect and save',
      connecting: 'Connecting…',
      test: 'Test connection',
      logout: 'Disconnect',
      connected: 'Connected',
      notConnected: 'Not connected',
      refresh: 'Refresh',
      settings: 'Settings',
      back: 'Back to libraries',
      knowledgeBases: 'Libraries',
      files: 'Files',
      search: 'Search',
      emptyKb: 'No libraries yet',
      emptyFiles: 'This library has no files',
      emptySearch: 'Ask a question to search; with no library selected, all libraries are searched',
      searchPlaceholder: 'e.g. What does this document say about the subsidy standard?',
      searching: 'Searching…',
      query: 'Search',
      delete: 'Delete',
      deleteConfirm: 'Confirm delete',
      cancel: 'Cancel',
      deleting: 'Deleting…',
      deleteHint: 'This cannot be undone',
      total: 'Total',
      items: 'items',
      matched: 'Matched',
      chunks: 'chunks',
      source: 'Source',
      noMatch: 'No matching chunks. The files may not be indexed yet, or the question does not match this library.',
      loadFailed: 'Failed to load',
      retry: 'Retry',
      tokenSaved: 'Saved and verified',
      folder: 'Folder',
      root: 'Root',
      allFiles: 'All files',
      download: 'Download',
      preview: 'Preview',
      backToList: 'Back to list',
      unsupportedType: 'Unsupported file type',
      tooLarge: 'File too large',
      limitLabel: 'limit',
      selected: 'selected',
      clearSelection: 'Clear',
      searchScope: 'Search scope',
      name: 'Name',
      status: 'Status',
      progressCol: 'Progress',
      statusPending: 'Pending',
      statusProcessing: 'Processing',
      statusDone: 'Completed',
      statusFailed: 'Failed',
      statusUnknown: 'Unknown',
      size: 'Size',
      createdAt: 'Created',
      upload: 'Upload',
      uploading: 'Uploading…',
      uploaded: 'Uploaded',
      uploadFailed: 'Upload failed',
      uploadHint: 'PDF/DOC/DOCX up to 150MB, MD/TXT/XLS/XLSX up to 10MB; multiple files allowed',
      uploadNeedsRestart: 'Upload endpoint is missing: the plugin was updated, restart DSH (dsh web) and retry.',
      newKb: 'New library',
      kbName: 'Library name',
      kbDesc: 'Description (optional)',
      create: 'Create',
      creating: 'Creating…',
      deleteKb: 'Delete library',
      deleteKbConfirm: 'Confirm delete library',
      deleteKbHint: 'The library and all its files will be deleted. This cannot be undone.',
      newFolder: 'New folder',
      folderName: 'Folder name',
      createFolder: 'Create folder',
      allStatus: 'All statuses',
      statusFilter: 'Status',
      actions: 'Actions',
      allKbs: 'All libraries',
      allKbsHint: 'No selection searches all libraries',
      rebind: 'Re-bind',
      needRebindBadge: 'Re-bind needed',
      authBannerExpired: 'X-API-Key has expired. Please re-bind your Kaipu account.',
      authBannerInvalid: 'X-API-Key is invalid. Please re-bind your Kaipu account.',
      authSetupNotice: 'The token is no longer valid. Sign in to the Kaipu web console again, copy a fresh X-API-Key from any request header (F12), and paste it below.',
      loading: 'Loading…',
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
      ok: 'var(--dsw-alias-state-success-primary, #1a7f37)',
    }

    const btn = {
      display: 'inline-flex', alignItems: 'center', gap: 6, justifyContent: 'center',
      height: 30, padding: '0 12px', borderRadius: 8, cursor: 'pointer',
      border: '1px solid ' + C.border2, background: C.layer1, color: C.text,
      fontSize: 13, fontFamily: 'inherit', whiteSpace: 'nowrap',
    }
    const btnPrimary = {
      ...btn, border: '1px solid transparent', background: C.brand, color: '#fff', fontWeight: 500,
    }
    const btnDanger = {
      ...btn, border: '1px solid transparent', background: C.error, color: '#fff',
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
        const err = new Error(data.message || 'X-API-Key 已失效')
        err.needBind = true
        err.expired = !!data.expired
        err.payload = data
        throw err
      }
      return data
    }

    // 字节 → KB/MB/GB。服务端 fileSize 都是字节，可能是 number 也可能是 string。
    function formatSize(n) {
      const v = Number(n)
      if (!Number.isFinite(v) || v < 0) return ''
      const fixed = (x) => (x >= 100 ? String(Math.round(x)) : x.toFixed(1))
      if (v < 1024) return v + ' B'
      if (v < 1024 * 1024) return fixed(v / 1024) + ' KB'
      if (v < 1024 * 1024 * 1024) return fixed(v / 1024 / 1024) + ' MB'
      return fixed(v / 1024 / 1024 / 1024) + ' GB'
    }

    // 列表里显示大小：优先用宿主算好的 sizeText，退化到本地格式化
    function docSizeText(doc) {
      if (!doc || doc.isFolder) return '—'
      const text = doc.sizeText || formatSize(doc.size)
      return text || '—'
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

    function shortTime(s) {
      if (!s) return '—'
      return String(s).replace('T', ' ').slice(0, 16)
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
    function SidebarIcon(props) {
      const size = (props && props.size) || 20
      const active = !!(props && props.active)
      return h('svg', {
        width: size, height: size, viewBox: '0 0 24 24', fill: 'none',
        'aria-hidden': true, style: { display: 'block', color: active ? C.brand : 'currentColor' },
      },
        // 一摞文档
        h('path', {
          d: 'M5 3.5h9.5L19 8v12.5H5z',
          stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round',
        }),
        h('path', { d: 'M14 3.5V8h4.5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinejoin: 'round' }),
        h('path', { d: 'M8.5 12.5h7M8.5 16h4.5', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
        // 检索放大镜
        h('circle', { cx: 16.6, cy: 17.2, r: 3.1, stroke: 'currentColor', strokeWidth: 1.6, fill: 'var(--dsw-alias-bg-base, #fff)' }),
        h('path', { d: 'M18.9 19.5l2 2', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round' }),
      )
    }

    // ── 小控件 ──────────────────────────────────────────────
    function IconButton(props) {
      return h('button', {
        type: 'button',
        title: props.title,
        'aria-label': props.title,
        onClick: props.onClick,
        disabled: props.disabled,
        style: {
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          width: 30, height: 30, borderRadius: 8, border: '1px solid ' + C.border,
          background: 'transparent', color: C.dim, cursor: props.disabled ? 'default' : 'pointer',
          opacity: props.disabled ? 0.45 : 1, fontSize: 13, fontFamily: 'inherit',
        },
      }, props.children)
    }

    function Spinner() {
      return h('span', {
        style: {
          display: 'inline-block', width: 12, height: 12, borderRadius: '50%',
          border: '2px solid ' + C.border2, borderTopColor: C.brand,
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

    // ── 接入表单（只填 token，服务地址沿用配置） ─────────────
    function SetupForm(props) {
      const t = props.t
      const [token, setToken] = useState('')
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [notice, setNotice] = useState('')
      const rebind = !!props.rebind

      const submit = useCallback(async (event) => {
        if (event && event.preventDefault) event.preventDefault()
        if (!token.trim()) { setError(t('tokenLabel') + ' 不能为空'); return }
        setBusy('auth'); setError(''); setNotice('')
        try {
          // 只提交 token：服务地址用已保存的 / cordis.patch.yml 里的
          const r = await api('auth', { method: 'POST', body: JSON.stringify({ token: token.trim() }) })
          if (!r.ok) { setError((r.message || '连接失败') + (r.hint ? '\n' + r.hint : '')); return }
          setNotice(t('tokenSaved') + '（' + t('knowledgeBases') + '：' + r.knowledgeBaseTotal + '）')
          setToken('')
          if (props.onConnected) props.onConnected()
        } catch (e) {
          setError(e.message)
        } finally { setBusy('') }
      }, [token, t, props])

      const test = useCallback(async () => {
        if (!token.trim()) { setError(t('tokenLabel') + ' 不能为空'); return }
        setBusy('test'); setError(''); setNotice('')
        try {
          const r = await api('test', { method: 'POST', body: JSON.stringify({ token: token.trim() }) })
          if (!r.ok) { setError(r.message || '连接失败'); return }
          setNotice('连接成功，可访问 ' + r.knowledgeBaseTotal + ' 个知识库')
        } catch (e) { setError(e.message) } finally { setBusy('') }
      }, [token, t])

      return h('div', { style: { maxWidth: 520, padding: '36px 24px', margin: '0 auto' } },
        h('h1', { style: { margin: '0 0 6px', fontSize: 18, fontWeight: 600, color: C.text } },
          rebind ? t('rebindTitle') : t('setupTitle')),
        h('p', { style: { margin: '0 0 20px', fontSize: 13, lineHeight: 1.7, color: C.dim } },
          rebind ? t('rebindIntro') : t('setupIntro')),

        // 从「使用中过期」跳过来时，带上服务端原话
        props.notice
          ? h('div', {
            style: {
              marginBottom: 16, padding: '9px 11px', borderRadius: 8, fontSize: 12.5, lineHeight: 1.6,
              background: 'color-mix(in srgb, #b45309 12%, transparent)',
              border: '1px solid color-mix(in srgb, #b45309 40%, transparent)',
              color: '#92400e', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
            },
          }, props.notice)
          : null,

        h('form', { onSubmit: submit },
          h('div', { style: { marginBottom: 16 } },
            h('label', { style: label, htmlFor: 'ucap-kb-token' }, t('tokenLabel')),
            h('input', {
              id: 'ucap-kb-token', style: { ...input, ...mono, fontSize: 12 }, value: token, spellCheck: false,
              onChange: (e) => setToken(e.target.value), placeholder: t('tokenPlaceholder'),
              autoComplete: 'off',
            }),
          ),
          h('div', { style: { display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('button', { type: 'submit', style: btnPrimary, disabled: !!busy },
              busy === 'auth' ? h(Spinner) : null,
              busy === 'auth' ? t('connecting') : (rebind ? t('rebind') : t('connect'))),
            h('button', { type: 'button', style: btn, onClick: test, disabled: !!busy },
              busy === 'test' ? t('connecting') : t('test')),
          ),
        ),
        h(ErrorBox, { message: error }),
        notice ? h('div', { style: { marginTop: 10, fontSize: 12.5, color: C.ok } }, notice) : null,
      )
    }

    // ── 知识库列表 ──────────────────────────────────────────
    function KbList(props) {
      const t = props.t
      const [query, setQuery] = useState('')
      const [creating, setCreating] = useState(false)
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [busy, setBusy] = useState('')
      const [error, setError] = useState('')
      const [pendingDelete, setPendingDelete] = useState(null)
      const kbs = props.knowledgeBases
      const filtered = useMemo(() => {
        const q = query.trim().toLowerCase()
        if (!q) return kbs
        return kbs.filter((kb) => (kb.name || '').toLowerCase().includes(q))
      }, [kbs, query])
      const pendingKb = pendingDelete ? kbs.find((kb) => kb.id === pendingDelete) : null

      const submitCreate = useCallback(async () => {
        const n = name.trim()
        if (!n) { setError(t('kbName') + ' 不能为空'); return }
        setBusy('create'); setError('')
        try {
          await props.onCreate({ name: n, description: description.trim() })
          setName(''); setDescription(''); setCreating(false)
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) { setCreating(false); return }
          setError(e.message || String(e))
        } finally { setBusy('') }
      }, [name, description, props, t])

      const doDelete = useCallback(async (kb) => {
        setBusy('delete'); setError('')
        try {
          await props.onDelete(kb)
          setPendingDelete(null)
        } catch (e) {
          if (props.onAuthIssue && props.onAuthIssue(e)) { setPendingDelete(null); return }
          setError(e.message || String(e))
        } finally { setBusy('') }
      }, [props])

      return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
        h('div', { style: { padding: '10px 10px 8px', display: 'flex', gap: 6 } },
          h('input', {
            style: { ...input, height: 30, fontSize: 12.5 }, value: query,
            onChange: (e) => setQuery(e.target.value), placeholder: t('knowledgeBases') + '…',
          }),
          h('button', {
            type: 'button', title: t('newKb'),
            style: { ...btn, height: 30, padding: '0 9px', fontSize: 14 },
            onClick: () => { setCreating((v) => !v); setError('') },
          }, '+'),
        ),
        creating
          ? h('div', { style: { padding: '0 10px 8px', display: 'flex', flexDirection: 'column', gap: 6 } },
            h('input', {
              style: { ...input, height: 28, fontSize: 12.5 }, value: name,
              onChange: (e) => setName(e.target.value), placeholder: t('kbName'),
            }),
            h('input', {
              style: { ...input, height: 28, fontSize: 12.5 }, value: description,
              onChange: (e) => setDescription(e.target.value), placeholder: t('kbDesc'),
            }),
            h('div', { style: { display: 'flex', gap: 6 } },
              h('button', {
                type: 'button', style: { ...btnPrimary, height: 26, padding: '0 10px', fontSize: 12 }, disabled: !!busy,
                onClick: () => { void submitCreate() },
              }, busy === 'create' ? t('creating') : t('create')),
              h('button', {
                type: 'button', style: { ...btn, height: 26, padding: '0 10px', fontSize: 12 }, disabled: !!busy,
                onClick: () => { setCreating(false); setName(''); setDescription(''); setError('') },
              }, t('cancel')),
            ),
          )
          : null,
        pendingKb
          ? h('div', {
            style: {
              margin: '0 10px 8px', padding: '8px 10px', borderRadius: 8,
              border: '1px solid color-mix(in srgb, ' + C.error + ' 35%, transparent)',
              background: 'color-mix(in srgb, ' + C.error + ' 8%, transparent)',
            },
          },
            h('div', { style: { fontSize: 11.5, color: C.error, marginBottom: 6, wordBreak: 'break-word' } },
              t('deleteKbHint') + '：' + pendingKb.name),
            h('div', { style: { display: 'flex', gap: 6 } },
              h('button', {
                type: 'button', style: { ...btnDanger, height: 24, padding: '0 8px', fontSize: 12 }, disabled: !!busy,
                onClick: () => { void doDelete(pendingKb) },
              }, busy === 'delete' ? t('deleting') : t('deleteKbConfirm')),
              h('button', {
                type: 'button', style: { ...btn, height: 24, padding: '0 8px', fontSize: 12 }, disabled: !!busy,
                onClick: () => { setPendingDelete(null); setError('') },
              }, t('cancel')),
            ),
          )
          : null,
        h(ErrorBox, { message: error }),
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '0 6px 10px' } },
          props.loading
            ? h('div', { style: { padding: 16, fontSize: 12.5, color: C.dim, display: 'flex', gap: 8, alignItems: 'center' } }, h(Spinner), t('loading'))
            : filtered.length === 0
              ? h('div', { style: { padding: 16, fontSize: 12.5, color: C.dim } }, t('emptyKb'))
              : filtered.map((kb) => {
                const selected = props.selectedIds.includes(kb.id)
                const active = props.activeId === kb.id
                return h('div', {
                  key: kb.id,
                  style: {
                    display: 'flex', alignItems: 'flex-start', gap: 8, padding: '8px 8px',
                    borderRadius: 8, cursor: 'pointer', marginBottom: 2,
                    background: active ? C.layer2 : 'transparent',
                    border: '1px solid ' + (active ? C.border : 'transparent'),
                  },
                  onClick: () => props.onOpen(kb),
                  title: kb.name,
                },
                  h('input', {
                    type: 'checkbox', checked: selected, style: { marginTop: 2, cursor: 'pointer', accentColor: C.brand },
                    onClick: (e) => e.stopPropagation(),
                    onChange: () => props.onToggle(kb.id),
                    'aria-label': t('searchScope') + ': ' + kb.name,
                  }),
                  h('div', { style: { minWidth: 0, flex: 1 } },
                    h('div', {
                      style: {
                        fontSize: 13, color: C.text, lineHeight: 1.4,
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                        fontWeight: active ? 600 : 400,
                      },
                    }, kb.name),
                    h('div', { style: { fontSize: 11, color: C.dim, marginTop: 2 } },
                      shortTime(kb.createTime) || '—'),
                  ),
                  h('button', {
                    type: 'button', title: t('deleteKb'), 'aria-label': t('deleteKb'),
                    onClick: (e) => { e.stopPropagation(); setPendingDelete(kb.id); setError('') },
                    style: {
                      border: '1px solid transparent', background: 'transparent', color: C.dim,
                      borderRadius: 6, width: 24, height: 24, padding: 0, fontSize: 14,
                      cursor: 'pointer', fontFamily: 'inherit', flexShrink: 0,
                    },
                  }, '×'),
                )
              }),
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
      const fileInputRef = useRef(null)

      useEffect(() => {
        setPendingDelete(null); setError('')
        setUploadNote(''); setUploadError('')
        setCreatingFolder(false); setFolderName(''); setFolderError(''); setFolderBusy(false)
        setPreviewDoc(null)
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

      // 上传：浏览器把文件原始字节直接 POST 给宿主半，宿主再按开普云的两步流程入库。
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
      const actionStyle = {
        border: '1px solid ' + C.border, background: 'transparent', color: C.dim,
        borderRadius: 6, height: 24, padding: '0 8px', fontSize: 12,
        cursor: 'pointer', fontFamily: 'inherit', textDecoration: 'none',
        display: 'inline-flex', alignItems: 'center',
      }
      const allowedExts = Array.isArray(uploadCfg().allowedExtensions) ? uploadCfg().allowedExtensions : []
      const acceptAttr = allowedExts.map((e) => '.' + e).join(',')

      // 预览占满右侧区域；返回后列表状态还在
      if (previewDoc) {
        return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
          h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
              borderBottom: '1px solid ' + C.border,
            },
          },
            h('button', { type: 'button', style: { ...btn, height: 26, padding: '0 8px' }, onClick: () => setPreviewDoc(null) },
              '← ' + t('backToList')),
            h('span', {
              style: { flex: 1, minWidth: 0, fontSize: 12.5, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              title: previewDoc.name,
            }, previewDoc.name),
            h('a', { href: docFileHref(previewDoc, 'attachment'), download: previewDoc.name, style: { ...btn, height: 26, padding: '0 8px', fontSize: 12, textDecoration: 'none' } },
              t('download')),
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
        style: { border: 'none', background: 'none', padding: '0 2px', cursor: 'pointer', color: C.brand, fontSize: 12.5, fontFamily: 'inherit' },
        onClick: () => props.onNavigate && props.onNavigate(-1),
      }, t('allFiles'))]
      bcPath.forEach((f, i) => {
        crumbs.push(h('span', { key: 'sep' + i, style: { color: C.dim } }, '/'))
        const last = i === bcPath.length - 1
        crumbs.push(last
          ? h('span', { key: 'f' + i, style: { color: C.text, fontWeight: 600, fontSize: 12.5, maxWidth: 180, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, f.name)
          : h('button', {
            key: 'f' + i,
            type: 'button',
            style: { border: 'none', background: 'none', padding: '0 2px', cursor: 'pointer', color: C.brand, fontSize: 12.5, fontFamily: 'inherit' },
            onClick: () => props.onNavigate && props.onNavigate(i),
          }, f.name))
      })

      return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px',
            borderBottom: '1px solid ' + C.border, flexWrap: 'wrap',
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, maxWidth: 360, overflow: 'hidden' } }, ...crumbs),
          h('span', { style: { fontSize: 12.5, color: C.dim } }, t('total') + ' ' + (props.total || 0) + ' ' + t('items')),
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
            style: { ...btn, height: 28, padding: '0 10px', fontSize: 12.5 },
            disabled: folderBusy,
            onClick: () => { setCreatingFolder((v) => !v); setFolderError('') },
          }, '+ ' + t('newFolder')),
          h('button', {
            type: 'button',
            title: t('uploadHint'),
            style: { ...btnPrimary, height: 28, padding: '0 10px', fontSize: 12.5 },
            disabled: uploading,
            onClick: () => { if (fileInputRef.current) fileInputRef.current.click() },
          }, uploading ? h(Spinner) : null, uploading ? t('uploading') : t('upload')),
          // 状态筛选：'' = 全部；0 未处理 / 1 处理中 / 2 处理完成 / -3 处理失败
          h('select', {
            value: props.status || '',
            title: t('statusFilter'),
            'aria-label': t('statusFilter'),
            onChange: (e) => props.onStatus && props.onStatus(e.target.value),
            style: { ...input, height: 28, width: 104, fontSize: 12.5, padding: '0 6px', cursor: 'pointer' },
          },
            h('option', { value: '' }, t('allStatus')),
            ...[['0', t('statusPending')], ['1', t('statusProcessing')], ['2', t('statusDone')], ['-3', t('statusFailed')]]
              .map(([value, text]) => h('option', { key: value, value }, text)),
          ),
          h('input', {
            style: { ...input, height: 28, width: 180, fontSize: 12.5 }, value: props.filter || '',
            onChange: (e) => props.onFilter && props.onFilter(e.target.value), placeholder: t('name') + '…',
          }),
          h(IconButton, { title: t('refresh'), onClick: props.onRefresh, disabled: props.loading }, '⟳'),
        ),
        creatingFolder
          ? h('div', { style: { padding: '8px 12px', borderBottom: '1px solid ' + C.border, display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' } },
            h('input', {
              style: { ...input, height: 28, width: 220, fontSize: 12.5 }, value: folderName,
              onChange: (e) => setFolderName(e.target.value), placeholder: t('folderName'),
              onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void doCreateFolder() } },
            }),
            h('button', {
              type: 'button', style: { ...btnPrimary, height: 26, padding: '0 10px', fontSize: 12 }, disabled: folderBusy,
              onClick: () => { void doCreateFolder() },
            }, folderBusy ? h(Spinner) : null, folderBusy ? t('creating') : t('createFolder')),
            h('button', {
              type: 'button', style: { ...btn, height: 26, padding: '0 10px', fontSize: 12 }, disabled: folderBusy,
              onClick: () => { setCreatingFolder(false); setFolderName(''); setFolderError('') },
            }, t('cancel')),
          )
          : null,
        folderError
          ? h('div', { style: { padding: '5px 12px', fontSize: 11.5, color: C.error } }, folderError)
          : null,
        uploadMessage
          ? h('div', {
            style: {
              padding: '5px 12px', fontSize: 11.5,
              color: uploadError ? C.error : C.dim,
            },
          }, uploadMessage)
          : null,
        h(ErrorBox, { message: error || props.loadError }),
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto' } },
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
                      [t('size'), 'right'],
                      [t('createdAt'), 'right'],
                      ['', 'right'],
                    ].map(([head, align], i) =>
                      h('th', {
                        key: i,
                        style: {
                          textAlign: align,
                          padding: '7px 12px', fontWeight: 500, color: C.dim, fontSize: 11.5,
                          borderBottom: '1px solid ' + C.border, position: 'sticky', top: 0,
                          background: C.layer1, whiteSpace: 'nowrap',
                        },
                      }, head)),
                  ),
                ),
                h('tbody', null,
                  items.map((doc) => {
                    const confirming = pendingDelete === doc.id
                    return h('tr', {
                      key: doc.id,
                      style: { borderBottom: '1px solid ' + C.border },
                      onMouseEnter: (e) => { e.currentTarget.style.background = C.layer2 },
                      onMouseLeave: (e) => { e.currentTarget.style.background = 'transparent' },
                    },
                      h('td', { style: { padding: '7px 12px', color: C.text, maxWidth: 420 } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 6 } },
                          h('span', { style: { opacity: 0.55, ...mono, fontSize: 11 } }, doc.isFolder ? '▸' : '▤'),
                          doc.isFolder
                            ? h('button', {
                              type: 'button',
                              onClick: () => props.onOpenFolder && props.onOpenFolder(doc),
                              style: {
                                border: 'none', background: 'none', padding: 0, cursor: 'pointer',
                                color: C.brand, fontSize: 12.5, fontFamily: 'inherit',
                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 380,
                              },
                            }, doc.name)
                            : h('span', {
                              style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 380 },
                              title: doc.name,
                            }, doc.name),
                        ),
                      ),
                      h('td', { style: { padding: '7px 12px', color: C.dim, whiteSpace: 'nowrap' } },
                        (() => {
                          if (doc.isFolder) return '—'
                          const meta = statusMeta(doc.status)
                          const label = statusText(t, doc.status)
                          if (!meta) return label || '—'
                          return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                            h('span', {
                              title: label,
                              style: {
                                width: 7, height: 7, borderRadius: '50%', flexShrink: 0,
                                background: meta.color,
                                animation: String(doc.status) === '1' ? 'dsh-ucap-kb-pulse 1.2s ease-in-out infinite' : 'none',
                              },
                            }),
                            label)
                        })(),
                      ),
                      h('td', { style: { padding: '7px 12px', color: C.dim, whiteSpace: 'nowrap' } },
                        (() => {
                          if (doc.isFolder) return '—'
                          const p = typeof doc.progress === 'number' && Number.isFinite(doc.progress)
                            ? Math.max(0, Math.min(100, Math.round(doc.progress)))
                            : null
                          if (p === null) return '—'
                          const color = statusColor(doc.status)
                          return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6 } },
                            h('span', {
                              style: { width: 56, height: 4, borderRadius: 2, background: C.border, overflow: 'hidden', flexShrink: 0 },
                            }, h('span', {
                              style: { display: 'block', width: p + '%', height: '100%', background: color },
                            })),
                            h('span', { style: { fontSize: 11.5, fontVariantNumeric: 'tabular-nums', minWidth: 30 } }, p + '%'))
                        })(),
                      ),
                      h('td', { style: { padding: '7px 12px', color: C.dim, textAlign: 'right', whiteSpace: 'nowrap' } }, docSizeText(doc)),
                      h('td', { style: { padding: '7px 12px', color: C.dim, whiteSpace: 'nowrap' } }, shortTime(doc.createTime)),
                      h('td', { style: { padding: '7px 12px', textAlign: 'right', whiteSpace: 'nowrap' } },
                        confirming
                          ? h('span', { style: { display: 'inline-flex', gap: 6, alignItems: 'center' } },
                            h('span', { style: { fontSize: 11.5, color: C.error } }, t('deleteHint')),
                            h('button', {
                              type: 'button', style: { ...btnDanger, height: 24, padding: '0 8px', fontSize: 12 },
                              onClick: () => doDelete(doc), disabled: deleting,
                            }, deleting ? t('deleting') : t('deleteConfirm')),
                            h('button', {
                              type: 'button', style: { ...btn, height: 24, padding: '0 8px', fontSize: 12 },
                              onClick: () => setPendingDelete(null), disabled: deleting,
                            }, t('cancel')),
                          )
                          : h('span', { style: { display: 'inline-flex', gap: 6, alignItems: 'center', justifyContent: 'flex-end' } },
                            !doc.isFolder && canPreviewName(doc.name)
                              ? h('button', {
                                type: 'button', title: t('preview'),
                                onClick: () => setPreviewDoc(doc),
                                style: actionStyle,
                              }, t('preview'))
                              : null,
                            !doc.isFolder
                              ? h('a', {
                                href: docFileHref(doc, 'attachment'),
                                download: doc.name,
                                title: t('download'),
                                style: actionStyle,
                              }, t('download'))
                              : null,
                            h('button', {
                              type: 'button',
                              title: t('delete'),
                              onClick: () => setPendingDelete(doc.id),
                              style: actionStyle,
                            }, t('delete')),
                          ),
                      ),
                    )
                  }),
                ),
              ),
        ),
      )
    }

    // ── 检索结果 ────────────────────────────────────────────
    function SearchView(props) {
      const t = props.t
      const [query, setQuery] = useState('')
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [result, setResult] = useState(null)
      const kbIds = props.selectedIds
      const kbCount = result && Array.isArray(result.knowledgeBases) ? result.knowledgeBases.length : 0

      const run = useCallback(async () => {
        const q = query.trim()
        if (!q) return
        // 不勾选知识库时不传 kbIds：由宿主/后端按当前用户全部知识库检索
        setBusy(true); setError(''); setResult(null)
        const body = { query: q }
        if (kbIds.length) body.kbIds = kbIds
        try {
          const r = await api('search', { method: 'POST', body: JSON.stringify(body) })
          if (!r.ok) { setError(r.message || '检索失败'); return }
          setResult(r)
        } catch (e) {
          // token 过期：面板顶部横幅负责提示重新绑定
          if (props.onAuthIssue && props.onAuthIssue(e)) return
          setError(e.message)
        } finally { setBusy(false) }
      }, [query, kbIds, props])

      return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
        h('div', { style: { padding: '10px 12px', borderBottom: '1px solid ' + C.border, display: 'flex', gap: 8, alignItems: 'center' } },
          h('input', {
            style: { ...input, height: 32 }, value: query,
            onChange: (e) => setQuery(e.target.value),
            onKeyDown: (e) => { if (e.key === 'Enter') { e.preventDefault(); void run() } },
            placeholder: t('searchPlaceholder'),
          }),
          h('button', { type: 'button', style: btnPrimary, onClick: run, disabled: busy },
            busy ? h(Spinner) : null, busy ? t('searching') : t('query')),
        ),
        h('div', {
            style: { padding: '6px 12px', fontSize: 11.5, color: C.dim, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' },
          },
            h('span', null, t('searchScope') + '：' + (kbIds.length
              ? kbIds.length + ' ' + t('selected')
              : t('allKbs') + (kbCount ? '（' + kbCount + ' ' + t('items') + '）' : ''))),
            !kbIds.length && !result ? h('span', { style: { opacity: 0.8 } }, '· ' + t('allKbsHint')) : null,
            kbIds.length ? h('button', {
              type: 'button', onClick: props.onClearSelection,
              style: { border: 'none', background: 'none', color: C.brand, cursor: 'pointer', fontSize: 11.5, padding: 0, fontFamily: 'inherit' },
            }, t('clearSelection')) : null,
            result ? h('span', null, '· ' + t('matched') + ' ' + result.matched + ' ' + t('chunks')) : null,
        ),
        h(ErrorBox, { message: error }),
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '0 12px 16px' } },
          !result && !busy ? h('div', { style: { padding: 20, fontSize: 12.5, color: C.dim } }, t('emptySearch')) : null,
          result && result.chunks.length === 0
            ? h('div', { style: { padding: 16, fontSize: 12.5, color: C.dim } }, t('noMatch'))
            : (result ? result.chunks : []).map((c) =>
              h('div', {
                key: c.index,
                style: {
                  border: '1px solid ' + C.border, borderRadius: 10, background: C.layer1,
                  padding: '10px 12px', marginTop: 10,
                },
              },
                h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 } },
                  h('span', {
                    style: {
                      fontSize: 10.5, color: C.brand, background: 'color-mix(in srgb, ' + C.brand + ' 12%, transparent)',
                      borderRadius: 5, padding: '1px 6px', fontWeight: 600,
                    },
                  }, '#' + c.index),
                  h('span', {
                    style: { fontSize: 12, color: C.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                    title: c.fileName || '',
                  }, c.fileName ? t('source') + '：' + c.fileName : t('source')),
                ),
                h('div', {
                  style: { fontSize: 12.5, color: C.text, lineHeight: 1.65, whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
                }, c.snippet),
              )),
        ),
      )
    }

    // ── 主面板 ──────────────────────────────────────────────
    function Panel() {
      const t = T
      const [ready, setReady] = useState(false)
      const [status, setStatus] = useState(null)
      const [showSetup, setShowSetup] = useState(false)
      // token 过期/无效时挂在这里；非空就显示「重新绑定开普云账号」横幅
      const [authIssue, setAuthIssue] = useState(null)   // { expired, message }

      const [kbs, setKbs] = useState([])
      const [kbsLoading, setKbsLoading] = useState(false)
      const [kbsError, setKbsError] = useState('')
      const [selectedIds, setSelectedIds] = useState([])
      const [activeKb, setActiveKb] = useState(null)

      // 文件
      const [folderStack, setFolderStack] = useState([])   // [{id,name}]
      const [docs, setDocs] = useState({ total: 0, items: [] })
      const [docsLoading, setDocsLoading] = useState(false)
      const [docsError, setDocsError] = useState('')
      const [docFilter, setDocFilter] = useState('')
      // 状态筛选：'' = 全部；0 未处理 / 1 处理中 / 2 处理完成 / -3 处理失败
      const [statusFilter, setStatusFilter] = useState('')
      // 刚上传的文件在服务端还没解析完，kbdoc/list 里 fileSize 是空的；
      // 但上传接口已经告诉我们字节数了，先记在这里，列表渲染时补上。
      const uploadSizesRef = useRef({})

      const [tab, setTab] = useState('files')
      const folderId = folderStack.length ? folderStack[folderStack.length - 1].id : '0'

      const loadStatus = useCallback(async () => {
        try {
          const r = await api('status')
          setStatus(r)
          return r
        } catch (e) {
          setStatus({ ok: false, configured: false, message: e.message })
          return null
        } finally { setReady(true) }
      }, [])

      // 统一处理「token 失效」：返回 true 表示这次失败是鉴权问题，调用方不用再报别的错
      const noteAuth = useCallback((e) => {
        if (!e || !e.needBind) return false
        setAuthIssue({ expired: !!e.expired, message: e.message || '' })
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
          // 返回的是完整列表时，剔除当前账号已不存在的选中项（换号或库被删后
          // 不能让旧 ID 继续参与检索）；分页未取全时不过滤，避免误删有效选中。
          if (Number(r.total) <= list.length) {
            const existing = new Set(list.map((kb) => String(kb.id)))
            setSelectedIds((prev) => {
              const next = prev.filter((id) => existing.has(String(id)))
              return next.length === prev.length ? prev : next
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
          const known = uploadSizesRef.current
          const items = (r.items || []).map((it) => {
            const hasSize = it.size !== null && it.size !== undefined
            if (hasSize) {
              // 服务端已经有真实大小了，清掉本地兜底值
              if (known[it.id]) delete known[it.id]
              return it
            }
            const k = known[it.id]
            return k ? { ...it, size: k.size, sizeText: k.sizeText || '' } : it
          })
          setDocs({ total: r.total || 0, items })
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
        if (!pendingKey || !CLIENT_CONFIG) return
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
            // token 过期就让面板横幅接管；其它错误静默，下次轮询再试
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
          // 先把客户端配置（路由 / 限额 / 预览）拿到，后面渲染和上传校验都依赖它
          try { await loadClientConfig() } catch { /* 配置拉不到时由后续请求报错 */ }
          const s = await loadStatus()
          if (!s || !s.configured) return
          // 打开面板先把 token 校验掉：失效就直接进绑定页（和 ima 一样），
          // 不要求用户先点开文件列表/检索才看到 401。
          if (s.tokenValid === false) {
            setAuthIssue({ expired: !!s.expired, message: s.authMessage || '' })
            setShowSetup(true)
            return
          }
          await loadKbs()
        })()
      }, [loadStatus, loadKbs])

      const openKb = useCallback((kb) => {
        setActiveKb(kb)
        setFolderStack([])
        setTab('files')
        setDocFilter('')
        setStatusFilter('')
        void loadDocs(kb.id, '0', '', '')
        setSelectedIds((prev) => prev.includes(kb.id) ? prev : prev.concat(kb.id))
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

      // 上传成功后：记住上传时的大小（服务端入库前列表里没有），再刷一次列表把新文件带出来
      const onUploaded = useCallback((results) => {
        const known = uploadSizesRef.current
        for (const r of results || []) {
          if (r && r.id && r.size !== null && r.size !== undefined) {
            known[r.id] = { size: r.size, sizeText: r.sizeText || '' }
          }
        }
        reload()
      }, [reload])

      // 新建知识库；失败时抛出，让左栏表单直接展示服务端信息
      const createKb = useCallback(async ({ name, description }) => {
        const r = await api('kbAdd', { method: 'POST', body: JSON.stringify({ name, description }) })
        if (!r.ok) throw new Error(r.message || '创建知识库失败')
        await loadKbs()
        return r.knowledgeBase
      }, [loadKbs])

      // 删除知识库（不可恢复）；删掉当前打开的库时回到空状态
      const deleteKb = useCallback(async (kb) => {
        const r = await api('kbDelete', { method: 'POST', body: JSON.stringify({ id: kb.id }) })
        if (!r.ok) throw new Error(r.message || '删除知识库失败')
        setSelectedIds((prev) => prev.filter((id) => id !== kb.id))
        if (activeKb && activeKb.id === kb.id) {
          setActiveKb(null)
          setFolderStack([])
          setDocs({ total: 0, items: [] })
        }
        await loadKbs()
      }, [activeKb, loadKbs])

      // 切换账号（重绑 token / 退出）后，旧账号的知识库 ID 与当前打开的库全部作废，
      // 否则检索会继续带上旧 ID、文件页也会拿旧 kbId 去请求。
      const resetAccountState = useCallback(() => {
        setKbs([])
        setSelectedIds([])
        setActiveKb(null)
        setFolderStack([])
        setDocs({ total: 0, items: [] })
        setDocsError('')
      }, [])

      const logout = useCallback(async () => {
        try { await api('logout', { method: 'POST', body: '{}' }) } catch { /* 忽略 */ }
        resetAccountState()
        setShowSetup(false)
        await loadStatus()
      }, [resetAccountState, loadStatus])

      if (!ready) {
        return h('div', { style: { height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: C.dim, fontSize: 13, background: C.bg } },
          h(Spinner), t('loading'))
      }

      const configured = !!(status && status.configured)

      if (!configured || showSetup) {
        return h('div', { style: { height: '100%', overflow: 'auto', background: C.bg, color: C.text } },
          h('style', null, '@keyframes dsh-ucap-kb-spin{to{transform:rotate(360deg)}}'
            + '@keyframes dsh-ucap-kb-pulse{0%,100%{opacity:1}50%{opacity:.3}}'),
          // token 失效能「返回」到哪去？没意义，所以只在手动进设置时给返回键
          showSetup && configured && !authIssue
            ? h('div', { style: { padding: '14px 16px' } },
              h('button', { type: 'button', style: btn, onClick: () => setShowSetup(false) }, '← ' + t('back')))
            : null,
          h(SetupForm, {
            t,
            rebind: !!authIssue,
            notice: authIssue ? t('authSetupNotice') : '',
            onConnected: () => {
              setAuthIssue(null)
              setShowSetup(false)
              // 换号/重绑后不保留上一个账号的选中库与当前打开的库
              resetAccountState()
              void loadStatus().then(() => loadKbs())
            },
          }),
        )
      }

      return h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, minHeight: 0 } },
        h('style', null, '@keyframes dsh-ucap-kb-spin{to{transform:rotate(360deg)}}'
            + '@keyframes dsh-ucap-kb-pulse{0%,100%{opacity:1}50%{opacity:.3}}'),

        // 头部
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
            borderBottom: '1px solid ' + C.border, flexWrap: 'wrap',
          },
        },
          h('div', { style: { minWidth: 0 } },
            h('div', { style: { fontSize: 14, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 8 } },
              t('title'),
              h('span', {
                style: {
                  fontSize: 10.5, fontWeight: 500, color: authIssue ? '#b45309' : C.dim,
                  border: '1px solid ' + (authIssue ? 'color-mix(in srgb, #b45309 45%, transparent)' : C.border),
                  borderRadius: 999, padding: '1px 7px',
                },
              }, authIssue ? t('needRebindBadge') : t('connected')),
            ),
            h('div', { style: { fontSize: 11.5, color: C.dim, marginTop: 2 } },
              t('subtitle')),
          ),
          h('span', { style: { flex: 1 } }),
          h('button', { type: 'button', style: btn, onClick: () => { void loadKbs(); reload() } },
            '⟳ ' + t('refresh')),
          h('button', { type: 'button', style: btn, onClick: () => setShowSetup(true) }, t('settings')),
          h('button', { type: 'button', style: { ...btn, color: C.error }, onClick: logout }, t('logout')),
        ),

        // token 过期 / 无效：常驻横幅，一键去重新绑定
        authIssue
          ? h('div', {
            style: {
              display: 'flex', alignItems: 'center', gap: 10, padding: '8px 14px', flexWrap: 'wrap',
              background: 'color-mix(in srgb, #b45309 12%, transparent)',
              borderBottom: '1px solid color-mix(in srgb, #b45309 35%, transparent)',
              color: '#92400e', fontSize: 12.5,
            },
          },
            h('span', { style: { flex: 1, minWidth: 220 } },
              authIssue.expired ? t('authBannerExpired') : t('authBannerInvalid')),
            h('button', {
              type: 'button',
              style: { ...btnPrimary, height: 26, padding: '0 10px', fontSize: 12 },
              onClick: () => setShowSetup(true),
            }, t('rebind')),
          )
          : null,

        // 主体
        h('div', { style: { flex: 1, display: 'flex', minHeight: 0 } },
          // 左：知识库
          h('div', {
            style: {
              width: 260, flexShrink: 0, borderRight: '1px solid ' + C.border,
              display: 'flex', flexDirection: 'column', minHeight: 0, background: C.layer1,
            },
          },
            h('div', {
              style: {
                padding: '8px 10px', fontSize: 11.5, color: C.dim, borderBottom: '1px solid ' + C.border,
                display: 'flex', alignItems: 'center', gap: 6,
              },
            },
              h('span', { style: { fontWeight: 600, color: C.text, fontSize: 12 } }, t('knowledgeBases')),
              h('span', null, kbs.length),
              h('span', { style: { flex: 1 } }),
              selectedIds.length ? h('span', null, selectedIds.length + ' ' + t('selected')) : null,
            ),
            h(ErrorBox, { message: kbsError }),
            h(KbList, {
              t, knowledgeBases: kbs, loading: kbsLoading,
              selectedIds, activeId: activeKb && activeKb.id,
              onToggle: (id) => setSelectedIds((prev) => prev.includes(id) ? prev.filter((x) => x !== id) : prev.concat(id)),
              onOpen: openKb,
              onCreate: createKb,
              onDelete: deleteKb,
              onAuthIssue: noteAuth,
            }),
          ),

          // 右：文件 / 检索
          h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0, minHeight: 0 } },
            h('div', {
              style: {
                display: 'flex', alignItems: 'center', gap: 4, padding: '8px 10px',
                borderBottom: '1px solid ' + C.border, background: C.layer1,
              },
            },
              ...[['files', t('files')], ['search', t('search')]].map(([key, text]) =>
                h('button', {
                  key,
                  type: 'button',
                  onClick: () => setTab(key),
                  style: {
                    height: 28, padding: '0 12px', borderRadius: 8, cursor: 'pointer',
                    border: '1px solid ' + (tab === key ? C.border2 : 'transparent'),
                    background: tab === key ? C.layer2 : 'transparent',
                    color: tab === key ? C.text : C.dim,
                    fontSize: 12.5, fontFamily: 'inherit', fontWeight: tab === key ? 600 : 400,
                  },
                }, text)),
              h('span', { style: { flex: 1 } }),
              activeKb ? h('span', {
                style: { fontSize: 11.5, color: C.dim, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 },
                title: activeKb.name,
              }, activeKb.name + (folderStack.length ? ' / ' + folderStack.map((f) => f.name).join(' / ') : '')) : null,
            ),

            tab === 'files'
              ? (activeKb
                ? h(FileList, {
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
                  onAuthIssue: noteAuth,
                })
                : h('div', { style: { flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: C.dim, fontSize: 13, padding: 24, textAlign: 'center' } },
                  t('emptyKb') + ' — ' + t('knowledgeBases')))
              : h(SearchView, {
                t, selectedIds,
                onClearSelection: () => setSelectedIds([]),
                onAuthIssue: noteAuth,
              }),
          ),
        ),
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