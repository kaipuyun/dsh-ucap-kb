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
      unbindHint: '解除绑定后，功能将无法使用，需重新绑定方可继续使用功能。',
      unbindConfirm: '确认解除',
      unbindTitle: '解除绑定？',
      unbinding: '解除中…',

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
      fileEmpty: '文件内容为空',
      limitLabel: '上限',
      addFile: '添加文件',
      uploading: '上传中…',
      uploaded: '已上传',
      uploadFailed: '上传失败',
      uploadHint: 'PDF/DOC/DOCX ≤150MB，MD/TXT/XLS/XLSX ≤10MB；可多选，上传后后台解析入库',
      uploadNeedsRestart: '上传接口不存在：插件更新过，需要重启 DSH（dsh web）后重试。',
      quotaFileFull: '知识库文件数已达上限（{used}/{max}），请先删除部分文件再上传。',
      quotaSizeFull: '知识库容量已达上限（{used}/{max}），请先删除部分文件再上传。',
      quotaSkipped: '另有 {n} 个文件因超出上限未上传。',
      quotaLabel: '文件',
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
      // 危险操作确认弹窗：标题用问句，正文说清「删什么、能不能恢复」
      delKbTitle: '删除知识库？',
      delKbDesc: '“{name}”及库内的全部文件将被永久删除，此操作不可撤销。',
      delFileTitle: '删除文件？',
      delFileDesc: '“{name}”将从知识库中移除，且无法恢复。',
      delFolderTitle: '删除文件夹？',
      delFolderDesc: '“{name}”及文件夹中的内容将被删除，且无法恢复。',
      newFolder: '新建文件夹',
      folderName: '文件夹名称',
      createFolder: '创建文件夹',

      // 文件列表页头 / 配额 / 上传结果
      kbRoot: '知识库',
      sortByName: '按名称',
      sortByTime: '按创建时间',
      sortLabel: '排序方式',
      viewList: '列表视图',
      viewGrid: '网格视图',
      quotaKbLabel: '知识库',
      quotaFileLabel: '文件',
      quotaSizeLabel: '容量',
      quotaExpireLabel: '有效期',
      quotaExpireShort: '天',
      quotaFullBadge: '已满',
      quotaExpired: '已到期',
      quotaExpireSoon: '不足1天',
      quotaRemainHours: '剩余 {n} 小时',
      quotaRemainDays: '剩余 {n} 天',
      quotaExpireAt: '{date} 到期 · 共 {total} 天',
      quotaDetailTitle: '点击查看用量明细',
      quotaKbFullHint: '已达上限 {used}/{max}，删除后可新建',
      // 套餐已过期：此时没有可用额度，用量条没有意义，但整块也不能凭空消失
      planExpiredBadge: '套餐已过期',
      planBadgeTitle: '点击查看套餐状态',
      planStatusLabel: '套餐状态',
      planExpiredDesc: '套餐过期后无法上传新文件，但仍可检索已有的知识内容。',
      // 头部「了解更多」：直接展示 README 正文，说明文档只有 README 一个来源
      learnMore: '了解更多',
      readmeTitle: '使用说明',
      readmeLoading: '正在加载说明…',
      readmeFailed: '说明文档加载失败',
      planExpireAtOnly: '{date} 到期',
      uploadForbidden: '该接口尚未对 API Key 开放，需要服务端放开后才能上传。',
      uploadFailTitle: '{n} 个文件未上传',
      uploadSuccessBadge: '成功 {n} 个',
      uploadOkTitle: '已上传 {n} 个文件',
      uploadFailExpand: '展开',
      uploadFailCollapse: '收起',
      uploadFailClose: '关闭提示',
      emptyKbTitle: '这个知识库里还没有文件',
      emptyKbDesc: '上传后自动解析入库，可用于语义检索',
      chooseFiles: '选择文件上传',
      // 有筛选条件时的空结果：只说「暂无数据」，不描述条件——关键词/状态/目录
      // 可以任意叠加，逐一列举既写不准也会越来越长
      emptyNoResult: '暂无数据',
      clearFilter: '清空筛选',
      catTooLarge: '文件过大',
      catEmpty: '文件内容为空',
      catQuota: '超出知识库限额',
      catPlan: '套餐受限',
      catType: '类型不支持',
      catOther: '其他原因',
      // 收起态的摘要用短标签，避免和「收起」挤在一行
      catShortTooLarge: '过大',
      catShortEmpty: '内容为空',
      catShortQuota: '超限',
      catShortPlan: '套餐',
      catShortType: '类型',
      catShortOther: '其他',
      // 额度组的说明：不逐行列文件名，一句话说清为什么没传、怎么办
      quotaGroupFileDesc: '文件数已满 {used} / {max}，这 {n} 个文件未上传。删除部分文件后可继续上传。',
      quotaGroupSizeDesc: '容量已满 {used} / {max}，这 {n} 个文件未上传。删除部分文件后可继续上传。',
      quotaGroupGeneric: '这 {n} 个文件因超出上限未上传。',
      planGroupDesc: '当前套餐不可用，这 {n} 个文件未上传。',
      planExpiredHint: '当前套餐已过期，暂时无法上传新文件。',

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
      unbindHint: 'After unbinding, the features will no longer be available. Rebind to continue using them.',
      unbindConfirm: 'Unbind',
      unbindTitle: 'Unbind?',
      unbinding: 'Unbinding…',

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
      fileEmpty: 'File is empty',
      limitLabel: 'limit',
      addFile: 'Add file',
      uploading: 'Uploading…',
      uploaded: 'Uploaded',
      uploadFailed: 'Upload failed',
      uploadHint: 'PDF/DOC/DOCX up to 150MB, MD/TXT/XLS/XLSX up to 10MB; multiple files allowed',
      uploadNeedsRestart: 'Upload endpoint is missing: the plugin was updated, restart DSH (dsh web) and retry.',
      quotaFileFull: 'File limit reached ({used}/{max}). Delete some files before uploading.',
      quotaSizeFull: 'Storage limit reached ({used}/{max}). Delete some files before uploading.',
      quotaSkipped: '{n} more file(s) were skipped because the limit was exceeded.',
      quotaLabel: 'Files',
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
      delKbTitle: 'Delete this knowledge base?',
      delKbDesc: '"{name}" and all of its files will be permanently deleted. This cannot be undone.',
      delFileTitle: 'Delete this file?',
      delFileDesc: '"{name}" will be removed from the knowledge base. This cannot be undone.',
      delFolderTitle: 'Delete this folder?',
      delFolderDesc: '"{name}" and everything inside it will be deleted. This cannot be undone.',
      newFolder: 'New folder',
      folderName: 'Folder name',
      createFolder: 'Create folder',

      kbRoot: 'Knowledge bases',
      sortByName: 'By name',
      sortByTime: 'By created time',
      sortLabel: 'Sort by',
      viewList: 'List view',
      viewGrid: 'Grid view',
      quotaKbLabel: 'Knowledge bases',
      quotaFileLabel: 'Files',
      quotaSizeLabel: 'Storage',
      quotaExpireLabel: 'Validity',
      quotaExpireShort: 'd',
      quotaFullBadge: 'Full',
      quotaExpired: 'Expired',
      quotaExpireSoon: 'Less than 1 day',
      quotaRemainHours: '{n} h left',
      quotaRemainDays: '{n} days left',
      quotaExpireAt: 'Expires {date} · {total} days total',
      quotaDetailTitle: 'Click to view usage',
      quotaKbFullHint: 'Limit reached {used}/{max} · delete one to add',
      planExpiredBadge: 'Plan expired',
      planBadgeTitle: 'Click to view plan status',
      planStatusLabel: 'Plan status',
      planExpiredDesc: 'Uploads are blocked while the plan is expired, but existing knowledge stays searchable.',
      learnMore: 'Learn more',
      readmeTitle: 'About this plugin',
      readmeLoading: 'Loading…',
      readmeFailed: 'Could not load the document',
      planExpireAtOnly: 'Expired {date}',
      uploadForbidden: 'This endpoint is not open to API keys yet. The server side must allow it before uploading.',
      uploadFailTitle: '{n} file(s) not uploaded',
      uploadSuccessBadge: '{n} succeeded',
      uploadOkTitle: '{n} file(s) uploaded',
      uploadFailExpand: 'Show',
      uploadFailCollapse: 'Hide',
      emptyKbTitle: 'No files in this knowledge base yet',
      emptyKbDesc: 'Files are parsed and indexed automatically after upload, ready for semantic search',
      chooseFiles: 'Choose files',
      emptyNoResult: 'No data',
      clearFilter: 'Clear filters',
      catTooLarge: 'File too large',
      catEmpty: 'Empty file',
      catQuota: 'Over knowledge base limit',
      catPlan: 'Plan unavailable',
      catType: 'Unsupported type',
      catOther: 'Other',
      catShortTooLarge: 'too large',
      catShortEmpty: 'empty',
      catShortQuota: 'over limit',
      catShortPlan: 'plan',
      catShortType: 'type',
      catShortOther: 'other',
      quotaGroupFileDesc: 'File count is full at {used} / {max}. These {n} file(s) were not uploaded. Delete some files to continue.',
      quotaGroupSizeDesc: 'Storage is full at {used} / {max}. These {n} file(s) were not uploaded. Delete some files to continue.',
      quotaGroupGeneric: 'These {n} file(s) were not uploaded because the limit was reached.',
      planGroupDesc: 'Your plan is unavailable. These {n} file(s) were not uploaded.',
      planExpiredHint: 'Your plan has expired, so uploads are not possible right now.',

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
    // 路径高亮、进度条仍用这个蓝紫，和设计稿一致。
    const PRIMARY = '#5b5bf7'
    const FLOW_ARROW = '#b0b0b0'
    // 临期/警示用琥珀，区别于满额的红色
    const WARN = '#b45309'
    // 配额「余量充足」用绿：绿=还能放心用、琥珀=快满了、红=已满。
    const OK = '#3b6d11'
    // 页头用量/有效期的自动刷新间隔。面板经常一开就是半天，
    // 只靠换 tab 触发会让百分比和「有效期 N 天」长期停在打开时的数字。
    const QUOTA_REFRESH_MS = 60000
    // 同一时刻 visibilitychange 和 focus 可能一起触发，2 秒内只放行一次
    const QUOTA_REFRESH_DEDUPE_MS = 2000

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
    // 轻量主操作：浅蓝底 + 蓝字 + 淡蓝描边，和「添加文件」同一套。
    // 用在页面顶部的行内主操作（测试、上传），比深色块轻，不会把视线全吸走。
    const btnSoft = {
      ...btn, background: tint(ACCENT, 9), color: ACCENT, fontWeight: 500,
      border: '1px solid ' + tint(ACCENT, 22),
    }
    // 轻量主操作的禁用态：同一个按钮只降不透明度，不换配色。
    // 不加这个的话，浅蓝底在禁用时看起来和可点状态一模一样。
    const btnSoftOff = { opacity: 0.45, cursor: 'default' }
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
      if (Number.isFinite(size) && size === 0) {
        return { ok: false, message: t('fileEmpty') + '：' + file.name }
      }
      if (Number.isFinite(limit) && limit > 0 && Number.isFinite(size) && size > limit) {
        return {
          ok: false,
          message: t('tooLarge') + '：' + file.name + '（' + t('limitLabel') + ' ' + formatSize(limit) + '）',
        }
      }
      return { ok: true }
    }

    /**
     * 「文件数量已达上限（最多 200 个）」这类是整库/整批级别的拒绝，跟具体哪个文件无关：
     * 提示时不该逐个拼文件名（200 个文件会拼出 200 行），也不该重复 N 遍。
     */
    // 套餐类错误：到期/过期/未订购/未开通。
    // 这类报错跟文件本身无关，是所有上传都会失败，所以要单独归类，也要按批次级处理，
    // 否则「套餐已到期」会被下面的「不支持」规则抓走，显示成误导人的「类型不支持」。
    // 注意：产品不带任何付费能力，文案只说明「现在传不了、已有内容仍可检索」，
    // 不承诺过期后会恢复上传，也不要把用户往付费流程上引。
    function isPlanError(msg) {
      return /套餐|到期|过期|未订购|未开通|已失效|expired|subscription/i.test(String(msg || ''))
    }

    function isBatchLevelError(msg) {
      return isPlanError(msg)
        || /数量已达上限|数量超限|超出上限|已达上限|已满|容量不足|上限[（(]最多/.test(String(msg || ''))
    }

    // 把失败原因归到几类，上传结果面板按类聚合（文件过大 1 · 内容为空 2 …）。
    // 只用于展示分组，判断错也不影响功能，所以用宽松的文案匹配即可。
    function uploadFailCategory(msg) {
      const s = String(msg || '')
      // 顺序有讲究：套餐判断必须排在类型判断之前。
      // 「套餐已到期，暂不支持新建」里带「不支持」，先判类型就会归成「类型不支持」。
      if (isPlanError(s)) return 'plan'
      if (/太大|超出.{0,4}大小|超过.{0,4}大小|too large/i.test(s)) return 'tooLarge'
      if (/内容为空|为空|empty/i.test(s)) return 'empty'
      if (isBatchLevelError(s) || /超出限额|超出.{0,4}额度/.test(s)) return 'quota'
      if (/不支持|类型|type/i.test(s)) return 'type'
      return 'other'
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
    // 漏斗：表示「空是因为筛选」，和「库本来就是空的」（文件夹）区分开
    const iconFunnel = (size) => iconSvg([{ d: 'M3.5 5.5h17l-6.5 7.6v5.6l-4 2.3v-7.9z' }], size)
    // 单页图标：文件类型、「了解更多」（README）这类「一个文档」的入口共用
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

    /**
     * 上传报告卡右上角的关闭按钮。
     * 和 IconBtn 的区别：常态就带实底 + 描边，不能只在 hover 时显形。
     * 这张卡的底是淡红色（tint(error, 7)），透明底的灰叉会和背景糊在一起，
     * 用户根本找不到；有底色才像一个可点的按钮。
     */
    function ReportCloseBtn(props) {
      const [hover, setHover] = useState(false)
      return h('button', {
        type: 'button',
        title: props.title,
        'aria-label': props.title,
        onClick: props.onClick,
        onMouseEnter: () => setHover(true),
        onMouseLeave: () => setHover(false),
        style: {
          width: 22, height: 22, padding: 0, borderRadius: 6, flexShrink: 0,
          cursor: 'pointer', fontFamily: 'inherit',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          border: '1px solid ' + tint(C.error, hover ? 60 : 26),
          background: hover ? tint(C.error, 16) : C.layer1,
          color: hover ? C.error : C.dim,
          transition: 'background .12s ease, border-color .12s ease, color .12s ease',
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
            border: '1px solid ' + C.border2, borderRadius: props.radius || 12,
            boxShadow: '0 24px 64px rgba(0,0,0,.45)',
            padding: props.padding || '15px 18px 14px',
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, marginBottom: props.titleGap !== undefined ? props.titleGap : 14 } },
            h('div', { style: { flex: 1, fontSize: props.titleSize || 14, fontWeight: 600, color: C.text } }, props.title),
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

    // ── 危险操作确认弹窗 ────────────────────────────────────
    // 删除知识库 / 文件 / 文件夹统一走这里，不再用「行内冒出一行红字」的确认方式：
    // 那种做法在窄面板里会把操作列挤变形，也很容易被当成普通提示忽略掉。
    // 结构照 DSH 自己的确认框：标题 + 一句说明 + 可选的对象列表 + 右对齐两个按钮，
    // 危险按钮是「白底红边红字」，不用实心红（避免误读成唯一可点的按钮）。
    function ConfirmDialog(props) {
      const t = props.t
      if (!props.open) return null
      const busy = !!props.busy
      const close = () => { if (!busy) props.onCancel() }
      return h(ModalShell, {
        title: props.title,
        onClose: close,
        width: props.width || 424,
        radius: 16,
        padding: '22px 24px 18px',
        titleSize: 15,
        titleGap: 10,
      },
        props.message
          ? h('div', {
            style: { fontSize: 13, color: C.dim, lineHeight: 1.75, whiteSpace: 'pre-line' },
          }, props.message)
          : null,
        props.items && props.items.length
          ? h('ul', {
            style: {
              margin: '12px 0 0', paddingLeft: 18, maxHeight: 168, overflowY: 'auto',
              display: 'flex', flexDirection: 'column', gap: 4,
            },
          }, ...props.items.map((line, i) => h('li', {
            key: i,
            style: { fontSize: 12.5, color: C.text, lineHeight: 1.6, wordBreak: 'break-all' },
          }, line)))
          : null,
        props.error
          ? h('div', {
            style: { marginTop: 14, fontSize: 12, color: C.error, lineHeight: 1.6 },
          }, props.error)
          : null,
        h('div', { style: { display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 22 } },
          h('button', {
            type: 'button',
            style: {
              ...btn, height: 34, padding: '0 16px', borderRadius: 9, fontSize: 13,
              opacity: busy ? 0.6 : 1,
            },
            disabled: busy,
            onClick: close,
          }, props.cancelText || t('cancel')),
          h('button', {
            type: 'button',
            style: {
              ...btn, height: 34, padding: '0 16px', borderRadius: 9, fontSize: 13, fontWeight: 500,
              border: '1px solid ' + tint(C.error, 50),
              background: C.layer1,
              color: C.error,
              opacity: busy ? 0.6 : 1,
              cursor: busy ? 'default' : 'pointer',
            },
            disabled: busy,
            onClick: () => { if (!busy) props.onConfirm() },
          }, busy ? (props.busyText || props.confirmText) : props.confirmText),
        ),
      )
    }

    // ── README 渲染（只服务「了解更多」） ──────────────────
    /**
     * 极简 Markdown：只覆盖 README 实际用到的语法。
     * 客户端是手写 vdom、不打包、也不引第三方解析器，所以这里自己走一遍块级扫描，
     * 行内只认 **粗体** / `代码` / [链接](url)。全程产出 React 元素，不做 HTML 透传。
     */
    function mdInline(text, keyPrefix) {
      const src = String(text == null ? '' : text)
      const re = /(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\([^)]+\))/g
      const out = []
      let last = 0
      let hit
      let n = 0
      while ((hit = re.exec(src)) !== null) {
        if (hit.index > last) out.push(src.slice(last, hit.index))
        const token = hit[0]
        const k = keyPrefix + '-' + (n++)
        if (token.slice(0, 2) === '**') {
          out.push(h('strong', { key: k, style: { fontWeight: 600, color: C.text } }, token.slice(2, -2)))
        } else if (token.charAt(0) === '`') {
          out.push(h('code', {
            key: k,
            style: {
              fontFamily: mono.fontFamily, fontSize: '0.92em',
              background: tint(C.text, 7), borderRadius: 4, padding: '1px 5px',
            },
          }, token.slice(1, -1)))
        } else {
          const m = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(token)
          out.push(h('a', {
            key: k,
            href: m ? m[2] : '#',
            target: '_blank',
            rel: 'noreferrer',
            style: { color: ACCENT, textDecoration: 'none' },
          }, m ? m[1] : token))
        }
        last = hit.index + token.length
      }
      if (last < src.length) out.push(src.slice(last))
      return out
    }

    function renderMarkdown(source) {
      const lines = String(source || '').replace(/\r\n/g, '\n').split('\n')
      const blocks = []
      let key = 0
      let i = 0
      let para = []
      const flushPara = () => {
        if (!para.length) return
        const k = 'p' + (key++)
        blocks.push(h('p', {
          key: k, style: { margin: '0 0 12px', fontSize: 13, lineHeight: 1.85, color: C.text },
        }, ...mdInline(para.join(' '), k)))
        para = []
      }
      const list = (ordered) => {
        const items = []
        const re = ordered ? /^\d+\.\s+/ : /^[-*]\s+/
        while (i < lines.length && re.test(lines[i])) {
          items.push(lines[i].replace(re, ''))
          i++
        }
        const k = 'l' + (key++)
        return h(ordered ? 'ol' : 'ul', {
          key: k,
          style: {
            margin: '0 0 12px', paddingLeft: 20,
            display: 'flex', flexDirection: 'column', gap: 5,
          },
        }, ...items.map((it, n) => h('li', {
          key: n, style: { fontSize: 13, lineHeight: 1.8, color: C.text },
        }, ...mdInline(it, k + '-' + n))))
      }

      while (i < lines.length) {
        const raw = lines[i]
        const line = raw.trim()
        // 独立图片行：![alt](url)，README 配图专用
        const img = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(line)
        if (img) {
          flushPara()
          const k = 'img' + (key++)
          blocks.push(h('img', {
            key: k,
            src: img[2],
            alt: img[1] || '',
            style: {
              display: 'block', maxWidth: '100%', height: 'auto',
              margin: '6px 0 14px', borderRadius: 8,
              border: '1px solid ' + C.border,
            },
          }))
          i++
          continue
        }
        if (line.slice(0, 3) === '```') {
          flushPara()
          i++
          const buf = []
          while (i < lines.length && lines[i].trim().slice(0, 3) !== '```') {
            buf.push(lines[i])
            i++
          }
          i++
          blocks.push(h('pre', {
            key: 'c' + (key++),
            style: {
              margin: '0 0 14px', padding: '10px 12px', borderRadius: 8,
              background: C.layer2, border: '1px solid ' + C.border,
              overflowX: 'auto', fontSize: 12, lineHeight: 1.7,
              fontFamily: mono.fontFamily, color: C.text,
            },
          }, h('code', null, buf.join('\n'))))
          continue
        }
        if (!line) { flushPara(); i++; continue }
        const heading = /^(#{1,6})\s+(.*)$/.exec(line)
        if (heading) {
          flushPara()
          const lv = heading[1].length
          const size = lv === 1 ? 19 : lv === 2 ? 15.5 : 13.5
          const k = 'h' + (key++)
          blocks.push(h('div', {
            key: k,
            style: {
              margin: lv === 1 ? '0 0 12px' : '20px 0 8px',
              fontSize: size, fontWeight: 600, color: C.text, lineHeight: 1.5,
            },
          }, ...mdInline(heading[2], k)))
          i++
          continue
        }
        if (/^---+$/.test(line)) {
          flushPara()
          blocks.push(h('div', {
            key: 'hr' + (key++),
            style: { height: 1, background: C.border, margin: '16px 0' },
          }))
          i++
          continue
        }
        if (/^>\s?/.test(line)) {
          flushPara()
          const buf = []
          while (i < lines.length && /^>\s?/.test(lines[i])) {
            buf.push(lines[i].replace(/^>\s?/, ''))
            i++
          }
          const k = 'q' + (key++)
          blocks.push(h('div', {
            key: k,
            style: {
              margin: '0 0 14px', padding: '9px 12px', borderRadius: '0 8px 8px 0',
              borderLeft: '3px solid ' + tint(ACCENT, 45), background: tint(ACCENT, 7),
              fontSize: 12.5, lineHeight: 1.8, color: C.dim,
            },
          }, ...mdInline(buf.join(' '), k)))
          continue
        }
        if (/^[-*]\s+/.test(line)) { flushPara(); blocks.push(list(false)); continue }
        if (/^\d+\.\s+/.test(line)) { flushPara(); blocks.push(list(true)); continue }
        if (line.charAt(0) === '|') {
          flushPara()
          const rows = []
          while (i < lines.length && lines[i].trim().charAt(0) === '|') {
            rows.push(lines[i].trim())
            i++
          }
          const cells = rows.map((r) => r.replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()))
          const sepAt = cells.findIndex((r) => r.length && r.every((c) => /^:?-{2,}:?$/.test(c)))
          const head = sepAt > 0 ? cells[sepAt - 1] : null
          const body = cells.filter((r, idx) => idx !== sepAt && !(head && idx === sepAt - 1))
          const headRow = head
            ? h('thead', null, h('tr', null, ...head.map((c, n) => h('th', {
              key: n,
              style: {
                textAlign: 'left', padding: '8px 10px', whiteSpace: 'nowrap',
                background: C.layer2, color: C.text, fontWeight: 600,
                borderBottom: '1px solid ' + C.border,
              },
            }, ...mdInline(c, 'th' + n)))))
            : null
          const bodyRows = body.map((r, ri) => h('tr', { key: ri }, ...r.map((c, ci) => h('td', {
            key: ci,
            style: {
              padding: '8px 10px', color: C.dim, lineHeight: 1.75, verticalAlign: 'top',
              borderTop: ri ? '1px solid ' + C.border : 'none',
            },
          }, ...mdInline(c, 'td' + ri + '-' + ci)))))
          blocks.push(h('div', {
            key: 't' + (key++),
            style: {
              margin: '0 0 14px', overflowX: 'auto',
              border: '1px solid ' + C.border, borderRadius: 10,
            },
          }, h('table', { style: { borderCollapse: 'collapse', width: '100%', fontSize: 12.5 } },
            headRow,
            h('tbody', null, ...bodyRows))))
          continue
        }
        para.push(line)
        i++
      }
      flushPara()
      return blocks
    }

    /**
     * 「了解更多」弹窗：按需拉一次 README（宿主路由 /readme 读包内 README.md），
     * 不在客户端另存一份说明，避免两处文案越改越不像。
     */
    function ReadmeDialog(props) {
      const t = props.t
      const [markdown, setMarkdown] = useState('')
      const [error, setError] = useState('')
      const [loading, setLoading] = useState(false)

      useEffect(() => {
        if (!props.open) return undefined
        let alive = true
        setLoading(true)
        setError('')
        api('readme', { method: 'GET' })
          .then((r) => {
            if (!alive) return
            if (r && r.ok === false) throw new Error(r.message || '')
            setMarkdown(String((r && r.markdown) || ''))
          })
          .catch((e) => { if (alive) setError((e && e.message) || '') })
          .finally(() => { if (alive) setLoading(false) })
        return () => { alive = false }
      }, [props.open])

      if (!props.open) return null

      return h(ModalShell, {
        title: t('readmeTitle'),
        onClose: props.onClose,
        width: 900,
        radius: 16,
        padding: '22px 28px 20px',
        titleSize: 16,
        titleGap: 14,
      },
        h('div', {
          style: { maxHeight: '78vh', overflowY: 'auto', paddingRight: 6, marginRight: -6 },
        },
          loading && !markdown
            ? h('div', { style: { fontSize: 13, color: C.dim, padding: '10px 0' } }, t('readmeLoading'))
            : error && !markdown
              ? h('div', { style: { fontSize: 12.5, color: C.error, lineHeight: 1.7, padding: '10px 0' } },
                t('readmeFailed') + (error ? '：' + error : ''))
              : renderMarkdown(markdown)),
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

    /**
     * 圆点 + 文案的状态徽标（已绑定 / 未绑定 / 需重新绑定）。
     *
     * 只读元素：浅色底圆角胶囊 + 状态色圆点，文字用同色系的深色，不描边、不 hover。
     * 之前是「描边胶囊」，和右侧的「解除绑定」「了解更多」长得一模一样——
     * 一行三个描边按钮并列，用户会以为「已绑定」也能点。状态和操作必须长得不一样。
     */
    function StatusBadge(props) {
      const tone = props.tone || 'muted'
      // 绿=已绑定、灰=未绑定、红=需重新绑定（异常）
      // 文字色用一个「和主题文字混一点」的同色系深色：浅色主题下偏深、深色主题下自动提亮，
      // 直接写死 #3b6d11 这种深绿，在深色底上会糊成一片看不出字。
      const base = tone === 'ok' ? '#16a34a' : (tone === 'warn' || tone === 'danger') ? DANGER : C.dim
      const fg = 'color-mix(in srgb, ' + base + ' 82%, ' + C.text + ')'
      const dot = tone === 'ok' ? '#16a34a' : (tone === 'warn' || tone === 'danger') ? DANGER : C.dim
      return h('span', {
        title: props.title || undefined,
        // 纯展示，别让指针变成手型去暗示「可以点」
        style: {
          display: 'inline-flex', alignItems: 'center', gap: 6, height: 26, padding: '0 10px',
          borderRadius: 999, borderStyle: 'none', background: tint(fg, 12),
          color: fg, fontSize: 12.5, fontWeight: 500, whiteSpace: 'nowrap',
          cursor: 'default', flexShrink: 0,
        },
      },
        h('span', {
          style: { width: 6, height: 6, borderRadius: '50%', background: dot, flexShrink: 0 },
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
      // 存整个知识库对象（不只是 id）：确认弹窗要显示库名，才说得清删的是哪一个
      const [pendingDelete, setPendingDelete] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      // 点不开的库给一句提示（顶部提示条 + 自动消失）
      const [notice, setNotice] = useState('')
      const noticeTimer = useRef(null)
      // 卡片网格：最多 4 列，列数按容器实际宽度算
      const gridRef = useRef(null)
      const cols = useGridColumns(gridRef, { min: 215, gap: 14, max: 4 })
      // 服务端分页：当前页数据由父级 loadKbs 拉取，这里只负责渲染与翻页回调
      const kbItems = props.knowledgeBases || []
      const total = Number(props.total) || 0
      const pageSize = props.pageSize || 11

      const flash = useCallback((message) => {
        setNotice(message)
        if (noticeTimer.current) clearTimeout(noticeTimer.current)
        noticeTimer.current = setTimeout(() => setNotice(''), 4000)
      }, [])

      useEffect(() => () => { if (noticeTimer.current) clearTimeout(noticeTimer.current) }, [])

      // 删除后当前页可能变空：总数>0 且页码越界时回退到最后一个有效页
      useEffect(() => {
        if (props.loading || kbItems.length > 0) return
        const page = Number(props.page) || 1
        if (total <= 0 || page <= 1) return
        const lastPage = Math.max(1, Math.ceil(total / pageSize))
        if (lastPage < page && props.onPageChange) props.onPageChange(lastPage)
      }, [props.loading, props.page, props.pageSize, props.onPageChange, kbItems.length, total, pageSize])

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
        const active = props.activeId === kb.id
        // 权限规则（与后端一致）：
        //   · isOwner === false 或 editable === false → 不显示编辑/删除
        //   · accessCorpusType === 2 → 实时语料库，点不开
        //   · editable === false → 点不开，且光标是 not-allowed
        const canManage = kb.isOwner !== false && kb.editable !== false
        const blocked = kb.accessCorpusType === 2 || kb.editable === false
        const openCard = () => {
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
            border: '1.5px solid ' + (active ? ACCENT : C.border),
            background: active ? C.layer2 : C.layer1,
            cursor: kb.editable === false ? 'not-allowed' : 'pointer',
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
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 } },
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
                    onClick: (e) => { e.stopPropagation(); setPendingDelete(kb); setError('') },
                    children: iconTrash(),
                  })
                  : null,
              ),
            ),
        )
      }

      // 知识库数量到顶时，「新建」这块不能再点：置灰 + 直接说明原因，
      // 而不是让人点进去再吃一个「数量已达上限」的报错
      const q0 = props.quota || {}
      // 老版本宿主还没下发 kbFull 时自己算一遍，避免必须重启宿主才生效
      const kbFull = q0.kbFull !== undefined
        ? !!q0.kbFull
        : (Number(q0.kbMaxCount) > 0 && Number(q0.kbCount) >= Number(q0.kbMaxCount))
      const kbFullHint = t('quotaKbFullHint')
        .replace('{used}', String(q0.kbCount || 0))
        .replace('{max}', String(q0.kbMaxCount || 0))
      const addTile = h('button', {
        key: '__new',
        type: 'button',
        disabled: kbFull,
        title: kbFull ? kbFullHint : t('newKb'),
        onClick: () => { if (!kbFull) props.onCreate() },
        style: {
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 8,
          minHeight: 132, borderRadius: 10, border: '1.5px solid ' + C.border, background: C.layer1,
          color: C.dim, cursor: kbFull ? 'not-allowed' : 'pointer', fontSize: 13, fontFamily: 'inherit',
          opacity: kbFull ? 0.8 : 1, padding: '14px 12px',
        },
      },
        h('span', {
          style: {
            width: 40, height: 32, borderRadius: 8,
            border: '1px solid ' + C.border, background: C.layer2,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 19, color: kbFull ? C.dim : C.text, lineHeight: 1,
          },
        }, '+'),
        // 到顶时只保留「新建知识库」这行字：磁贴已经置灰、hover 有原因说明，
        // 再压一行红字会把磁贴撑高，也让整片网格显得很吵
        t('newKb'),
      )

      return h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
        h('div', { style: { display: 'flex', alignItems: 'center', padding: '18px 24px 0' } },
          h('span', { style: { flex: 1 } }),
          h(SearchBox, {
            value: props.query || '',
            onChange: (v) => props.onQueryChange && props.onQueryChange(v),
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
              kbItems.map(card),
              addTile,
            ),
          // 翻页器紧贴在卡片下方、右对齐，不再钉在面板最底部。
          // 与文件列表一致：超过一页用 Pager（自带总数），只有一页时显示「共 N 条」。
          total > pageSize
            ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', padding: '12px 2px 2px' } },
              h(Pager, { t, total, page: props.page || 1, pageSize, onChange: props.onPageChange }))
            : (total > 0
                ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', padding: '12px 2px 2px', fontSize: 12.5, color: C.dim } },
                  t('totalCount').replace('{n}', String(total)))
                : null),
        ),

        // 删除知识库：弹窗二次确认，删的是整个库和库内文件，不可逆
        h(ConfirmDialog, {
          t,
          open: !!pendingDelete,
          title: t('delKbTitle'),
          message: pendingDelete ? t('delKbDesc').replace('{name}', pendingDelete.name) : '',
          confirmText: t('deleteKb'),
          busyText: t('deleting'),
          busy,
          error,
          onCancel: () => { setPendingDelete(null); setError('') },
          onConfirm: () => { if (pendingDelete) void doDelete(pendingDelete) },
        }),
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
      // 上传结果：failed 是逐个文件的失败明细，notices 是批次级说明（超限跳过、网络错误等）
      const [uploadReport, setUploadReport] = useState(null)
      // 默认收起：只占一行摘要，展开才看明细，不挤占列表空间
      const [reportOpen, setReportOpen] = useState(false)
      const fileInputRef = useRef(null)

      useEffect(() => {
        setPendingDelete(null); setError('')
        setUploadNote(''); setUploadError('')
        setUploadReport(null); setReportOpen(false)
        setCreatingFolder(false); setFolderName(''); setFolderError(''); setFolderBusy(false)
        setPreviewDoc(null)
        setMovingDoc(null)
        setRenamingDoc(null)
      }, [props.kbId, props.folderId])

      // 用量展示已经上移到顶部 tab 行（账号级），这里只在上传/删除后通知父级刷新
      const refreshQuota = useCallback(() => {
        if (props.onQuotaRefresh) props.onQuotaRefresh()
      }, [props])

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
        // 结果分两层：failed 逐个文件（渲染成明细行），notices 批次级说明（超限跳过、网络错误）
        // 这样面板能按原因聚合（文件过大 1 · 内容为空 2），而不是把一坨红字堆在一起
        const failed = []
        const notices = []
        // 因额度/异常没轮到的文件：和 failed 一样计入「未上传总数」，
        // 但失败原因是同一个，不逐个列文件名，只给一条汇总说明。
        // cat 决定它归到哪个分组（额度问题 → 超出限额，其他 → 其他原因）
        const skipped = { count: 0, cat: 'quota', kind: '', used: '', max: '', reason: '' }
        const pushFail = (name, reason) => {
          const raw = String(reason || t('uploadFailed'))
          // 原因文案里常带文件名（「文件内容为空：xxx.txt」），明细行已单列文件名，
          // 这里把名字剔掉，免得同一行里出现两遍
          let clean = raw
          if (name) {
            clean = clean.split('：' + name).join('').split(': ' + name).join('').trim()
            if (clean === raw.trim()) clean = clean.split(name).join('').trim()
          }
          if (!clean) clean = raw
          failed.push({ name: name || '', reason: clean, category: uploadFailCategory(clean) })
        }
        const finish = (success) => {
          setUploadNote(''); setUploadError('')
          setUploadReport({ failed, notices, success, skipped: skipped.count > 0 ? { ...skipped } : null })
          // 默认收起，靠标题和分类摘要看结果。
          // 但如果只有「额度」这一种原因（没有任何逐文件明细），
          // 收起后看不出为什么没传，所以这种情况直接展开。
          setReportOpen(failed.length === 0 && skipped.count > 0)
        }
        const good = []
        for (const f of list) {
          const v = checkUploadFileClient(f, t)
          if (!v.ok) pushFail(f.name, v.message)
          else good.push(f)
        }
        if (!good.length) {
          finish(0)
          if (fileInputRef.current) fileInputRef.current.value = ''
          return
        }

        // 上传前先查套餐配额。后台拦截器在超限时会直接拒 addBatch，但那时文件已经传到
        // 文件服务了（白传 + 占空间），所以这里提前拦，能省掉一整批无效上传。
        // 配额接口不可用（旧版服务端 / 网络抖动）时不阻断，仍按原流程走、由服务端兜底。
        let quota = null
        try {
          const q = await api('quota')
          if (q && q.ok) quota = q
        } catch { /* 查不到配额就照常上传 */ }
        const unlimited = !!quota && (quota.unlimited === true
          || String(quota.state || '').toUpperCase() === 'UNLIMITED'
          || (Number(quota.kbMaxCount) <= 0 && Number(quota.fileMaxCount) <= 0 && Number(quota.fileMaxTotalSize) <= 0))
        // 套餐到期：所有上传都会被后台拒绝，一个都不发。
        // 之前没有这道检查，每个文件都要白传一次再失败，用户看到的还是一句
        // 「类型不支持」——最误导的地方在于它暗示文件格式有问题。
        const planExpired = !!quota && (quota.expired === true
          || String(quota.state || '').toUpperCase() === 'EXPIRED')
        if (planExpired) {
          skipped.count = good.length
          skipped.cat = 'plan'
          skipped.kind = null
          skipped.reason = t('planExpiredHint')
          finish(0)
          if (fileInputRef.current) fileInputRef.current.value = ''
          return
        }
        if (quota && !unlimited && (quota.fileFull || quota.sizeFull)) {
          const fileFull = quota.fileFull
          // 这一批全都进不去，整批算「未上传」，并记下是卡在数量还是容量
          skipped.count = good.length
          skipped.cat = 'quota'
          skipped.kind = fileFull ? 'file' : 'size'
          skipped.used = String(fileFull ? quota.fileCount : (quota.fileTotalSizeText || ''))
          skipped.max = String(fileFull ? quota.fileMaxCount : (quota.fileMaxTotalSizeText || ''))
          finish(0)
          if (fileInputRef.current) fileInputRef.current.value = ''
          return
        }

        const capped = !!quota && !unlimited
          && Number(quota.fileMaxCount) > 0
          && quota.fileRemain !== null && quota.fileRemain !== undefined
        const remain = capped ? quota.fileRemain : null
        const sendList = remain !== null ? good.slice(0, Math.max(0, remain)) : good
        const overLimit = good.length - sendList.length
        // 额度外的那部分不传，但也要算进「未上传」，否则总数会少一截
        if (overLimit > 0) {
          skipped.count += overLimit
          skipped.cat = 'quota'
          skipped.kind = 'file'
          skipped.used = String(quota.fileCount)
          skipped.max = String(quota.fileMaxCount)
        }
        if (!sendList.length) {
          finish(0)
          if (fileInputRef.current) fileInputRef.current.value = ''
          return
        }

        setUploading(true); setUploadError(''); setUploadNote('')
        const done = []
        let stoppedEarly = 0
        // 已经发起过请求的个数，异常中断时用来算「还剩几个没轮到」
        let attempted = 0
        try {
          for (let i = 0; i < sendList.length; i++) {
            const f = sendList[i]
            attempted = i + 1
            setUploadNote(t('uploading') + ' ' + (i + 1) + '/' + sendList.length + ' · ' + f.name)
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
            if (!r.ok) {
              // 「数量已达上限」这类批次级错误与具体文件无关，归到 notice，不占明细行
              const msg = r.message || t('uploadFailed')
              const batch = r.error === 'quota_full' || isBatchLevelError(msg)
              if (batch) {
                // 整库级拒绝：当前这个 + 后面没轮到的都算未上传。
                // 后面每个文件都会白传一次到文件服务，直接停，别再浪费。
                stoppedEarly = sendList.length - (i + 1)
                skipped.count += 1 + stoppedEarly
                if (isPlanError(msg)) {
                  // 套餐问题跟「文件数/容量」无关，不挂额度数字，只把原因说清楚
                  skipped.cat = 'plan'
                  skipped.kind = null
                } else {
                  skipped.cat = 'quota'
                  if (/容量|空间|总大小|size/i.test(msg)) skipped.kind = 'size'
                  else if (!skipped.kind) skipped.kind = 'file'
                  if (quota) {
                    const isSize = skipped.kind === 'size'
                    skipped.used = String(isSize ? (quota.fileTotalSizeText || '') : quota.fileCount)
                    skipped.max = String(isSize ? (quota.fileMaxTotalSizeText || '') : quota.fileMaxCount)
                  }
                }
                if (!skipped.reason) skipped.reason = msg
                break
              }
              pushFail(f.name, msg)
              continue // 单个文件被拒不影响后面的，继续传
            }
            done.push(r)
          }
          if (props.onUploaded && done.length) props.onUploaded(done)
          // 上传/删除后用量会变，让顶部那条用量重新拉一次
          if (done.length) refreshQuota()
          if (failed.length || skipped.count || notices.length) {
            finish(done.length)
          } else if (done.length) {
            setUploadNote(t('uploaded') + ' ' + done.length + ' ' + t('items'))
          }
        } catch (e) {
          // token 过期交给面板横幅，不算「上传失败」——但「上传中…」也得清掉
          if (props.onAuthIssue && props.onAuthIssue(e)) { setUploadNote(''); return }
          const missingRoute = e && e.payload && (e.payload.error === 'unknown_action'
            || /接口不存在/.test(e.message || ''))
          // 异常中断后没轮到的文件也算「未上传」，否则总数会偏少。
          // 正在传的那一个也已经失败了（它没进 failed），所以还要 +1
          const left = sendList.length - attempted + (attempted > 0 ? 1 : 0)
          if (left > 0) {
            skipped.count += left
            skipped.cat = 'other'
            if (!skipped.reason) {
              skipped.reason = missingRoute ? t('uploadNeedsRestart') : (e.message || String(e))
            }
          }
          if (props.onUploaded && done.length) props.onUploaded(done)
          finish(done.length)
        } finally {
          setUploading(false)
          if (fileInputRef.current) fileInputRef.current.value = ''
        }
      }, [props, t, refreshQuota])

      const doDelete = useCallback(async (doc) => {
        setDeleting(true); setError('')
        try {
          const r = await api('delete', { method: 'POST', body: JSON.stringify({ id: doc.id }) })
          if (!r.ok) { setError(r.message || '删除失败'); return }
          setPendingDelete(null)
          if (props.onDeleted) props.onDeleted(doc)
          refreshQuota()
        } catch (e) {
          // token 过期不算「删除失败」，交给面板弹重新绑定
          if (props.onAuthIssue && props.onAuthIssue(e)) { setPendingDelete(null); return }
          setError(e.message)
        } finally { setDeleting(false) }
      }, [props, refreshQuota])

      const items = props.items || []
      // 出错时必须有优先权：之前是 uploadNote || uploadError，失败后仍停在
      // 「上传中…」文案上，真实报错被盖住，看起来像卡死。
      const uploadMessage = uploadError || uploadNote
      const allowedExts = Array.isArray(uploadCfg().allowedExtensions) ? uploadCfg().allowedExtensions : []
      const acceptAttr = allowedExts.map((e) => '.' + e).join(',')

      const bcPath = props.path || []
      // 路径行：根目录只有「全部文件」，进文件夹后是「全部文件 / 子文件夹」。
      // 当前层级用主色文字，上级是可点的灰字。
      const crumbs = [h('button', {
        key: 'root',
        type: 'button',
        style: {
          border: 'none', background: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit',
          fontSize: 13, fontWeight: bcPath.length ? 400 : 500,
          color: bcPath.length ? C.dim : PRIMARY,
        },
        onClick: () => props.onNavigate && props.onNavigate(-1),
      }, t('allFiles'))]
      bcPath.forEach((f, i) => {
        crumbs.push(h('span', { key: 'sep' + i, style: { color: C.dim, fontSize: 12 } }, '/'))
        const last = i === bcPath.length - 1
        crumbs.push(last
          ? h('span', {
            key: 'f' + i,
            style: {
              color: PRIMARY, fontSize: 13, fontWeight: 500, maxWidth: 260,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            },
          }, f.name)
          : h('button', {
            key: 'f' + i,
            type: 'button',
            style: { border: 'none', background: 'none', padding: 0, cursor: 'pointer', color: C.dim, fontSize: 13, fontFamily: 'inherit' },
            onClick: () => props.onNavigate && props.onNavigate(i),
          }, f.name))
      })

      // 状态胶囊：同色淡底 + 同色字，比「圆点 + 描边」更容易一眼扫出颜色差异
      const statusCell = (doc) => {
        if (doc.isFolder) return h('span', { style: { color: C.dim, fontSize: 12 } }, '—')
        const label = statusText(props.t, doc.status) || '—'
        const color = statusColor(doc.status)
        return h('span', {
          style: {
            display: 'inline-flex', alignItems: 'center', height: 20, padding: '0 6px',
            borderRadius: 3, background: tint(color, 13), color,
            fontSize: 11, fontWeight: 500, whiteSpace: 'nowrap',
          },
        }, label)
      }

      // 解析进度：3px 细条 + 百分比，失败行整条标红，比原来 6px 的粗条更轻
      const progressCell = (doc) => {
        if (doc.isFolder) return h('span', { style: { color: C.dim, fontSize: 12 } }, '—')
        const p = typeof doc.progress === 'number' && Number.isFinite(doc.progress)
          ? Math.max(0, Math.min(100, Math.round(doc.progress)))
          : null
        const barColor = String(doc.status) === '-3' ? C.error : PRIMARY
        return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 } },
          h('span', {
            style: { width: 64, height: 3, borderRadius: 2, background: C.layer2, overflow: 'hidden', flexShrink: 0 },
          }, h('span', { style: { display: 'block', width: (p === null ? 0 : Math.max(p, 2)) + '%', height: '100%', background: barColor } })),
          h('span', { style: { fontSize: 11, color: C.dim, fontVariantNumeric: 'tabular-nums' } }, p === null ? '—' : p + '%'))
      }

      // ── 固定顺序（服务端已按当前页返回，这里只做页内排序）───
      // 不再提供排序切换：文件夹在前，同类按创建时间倒序。
      // 两级 sort 是稳定的，先按时间排好，再按「是否文件夹」分组即可。
      const orderedItems = useMemo(() => {
        const arr = items.slice()
        arr.sort((a, b) => String(b.createTime || '').localeCompare(String(a.createTime || '')))
        arr.sort((a, b) => (b.isFolder ? 1 : 0) - (a.isFolder ? 1 : 0))
        return arr
      }, [items])

      // 删除等操作可能把当前页删空：总数>0 但当前页越界时，回退到最后一个有效页
      useEffect(() => {
        if (props.loading || items.length > 0) return
        const total = Number(props.total) || 0
        const page = Number(props.page) || 1
        if (total <= 0 || page <= 1) return
        const pageSize = props.pageSize || 10
        const lastPage = Math.max(1, Math.ceil(total / pageSize))
        if (lastPage < page && props.onPageChange) props.onPageChange(lastPage)
      }, [props.loading, props.total, props.page, props.pageSize, props.onPageChange, items.length])

      // 预览占满内容区；返回后列表状态还在。
      // ⚠️ 这段分支必须待在本组件所有 hook 之后。提前 return 会让后续渲染少调用
      // 几个 hook（orderedItems useMemo / 越界回退 useEffect），React 会直接抛
      // #300「Rendered fewer hooks than expected」，整个面板塌成白屏。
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

      // ── 上传结果面板 ─────────────────────────────────────
      // 结果分「逐文件失败」和「整批没轮到」（额度满、中途异常）两类。
      // 两者都计入「未上传总数」，展开后按原因分组，每组带计数。
      const GREEN = '#15803d'
      const CAT_ORDER = ['tooLarge', 'empty', 'quota', 'plan', 'type', 'other']
      const catLabelOf = (key) => ({
        tooLarge: t('catTooLarge'), empty: t('catEmpty'),
        quota: t('catQuota'), plan: t('catPlan'), type: t('catType'), other: t('catOther'),
      }[key] || t('catOther'))
      // 收起态用短标签，否则和「收起」挤在一行
      const catShortOf = (key) => ({
        tooLarge: t('catShortTooLarge'), empty: t('catShortEmpty'),
        quota: t('catShortQuota'), plan: t('catShortPlan'), type: t('catShortType'), other: t('catShortOther'),
      }[key] || t('catShortOther'))
      // 组头已经说明了原因，行内只有「文件过大」这种带具体上限的才值得再写一遍
      const showRowReason = (key) => key !== 'empty' && key !== 'quota' && key !== 'plan'

      const reportCard = (() => {
        const r = uploadReport
        if (!r) return null
        const sk = r.skipped || null
        const skippedCount = sk ? sk.count : 0
        // 关键：超限跳过的也算未上传，否则会出现「3 个未上传」实际却有 10 个没传
        const failCount = r.failed.length + skippedCount
        if (!failCount && !r.notices.length) {
          // 全部成功：一行轻提示就够，不必占一张卡
          return r.success
            ? h('div', {
              style: { margin: '0 24px 10px', display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: C.dim },
            },
              h('span', { style: { color: GREEN, fontWeight: 500 } }, '✓'),
              h('span', null, t('uploadOkTitle').replace('{n}', String(r.success))))
            : null
        }

        // 按原因分组：文件过大 1 / 文件内容为空 2 / 超出知识库限额 7
        const groups = []
        const indexOf = {}
        const ensure = (key) => {
          if (indexOf[key] === undefined) {
            indexOf[key] = groups.length
            groups.push({ key, count: 0, rows: [], skipped: null })
          }
          return groups[indexOf[key]]
        }
        for (const f of r.failed) {
          const g = ensure(f.category || 'other')
          g.count++
          g.rows.push(f)
        }
        if (skippedCount > 0) {
          const g = ensure(sk.cat || 'quota')
          g.count += skippedCount
          g.skipped = sk
        }
        groups.sort((a, b) => CAT_ORDER.indexOf(a.key) - CAT_ORDER.indexOf(b.key))

        const summary = groups.map((g) => catShortOf(g.key) + ' ' + g.count).join(' · ')

        // 额度组的说明：不列 7 个文件名（原因完全一样），一句话说清卡在哪、怎么办
        const quotaNote = (s2) => {
          // 套餐组没有「x / y」这种数字可讲，直接用后台原话，比套模板准确
          if (s2.cat === 'plan') {
            return s2.reason || t('planGroupDesc').replace('{n}', String(s2.count))
          }
          // 上限必须是正数才配进模板。无配额时后台下发 -1，套进去就是
          // 「文件数已满 79 / -1」这种既不是数字也不是人话的句子。
          if (s2.used && Number(s2.max) > 0) {
            const tpl = s2.kind === 'size' ? t('quotaGroupSizeDesc') : t('quotaGroupFileDesc')
            return tpl.replace('{used}', s2.used).replace('{max}', s2.max).replace('{n}', String(s2.count))
          }
          return t('quotaGroupGeneric').replace('{n}', String(s2.count))
        }

        const groupNode = (g, gi) => h('div', {
          key: 'g' + g.key,
          style: {
            padding: '10px 16px 11px',
            borderTop: gi ? '1px solid ' + C.layer2 : 'none',
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 7 } },
            h('span', {
              style: { width: 5, height: 5, borderRadius: '50%', background: C.error, flexShrink: 0 },
            }),
            h('span', { style: { fontSize: 12, fontWeight: 500, color: C.text } }, catLabelOf(g.key)),
            h('span', {
              style: {
                fontSize: 10.5, color: C.dim, background: C.layer2, borderRadius: 3,
                padding: '0 5px', lineHeight: 1.6, fontVariantNumeric: 'tabular-nums',
              },
            }, String(g.count)),
          ),
          g.rows.map((f, i) => h('div', {
            key: 'r' + i,
            style: { display: 'flex', alignItems: 'center', gap: 10, padding: '5px 0 0 12px', fontSize: 12, minWidth: 0 },
          },
            h('span', {
              style: { minWidth: 0, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
              title: f.name,
            }, f.name || '—'),
            showRowReason(g.key)
              ? h('span', { style: { flex: 1, minWidth: 8 } })
              : null,
            showRowReason(g.key)
              ? h('span', {
                style: {
                  flexShrink: 0, fontSize: 11.5, color: C.dim, maxWidth: 230,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                },
                title: f.reason,
              }, f.reason)
              : null,
          )),
          g.skipped
            ? h('div', {
              style: { padding: '5px 0 0 12px', fontSize: 11.5, color: C.dim, lineHeight: 1.7, maxWidth: 480 },
            }, quotaNote(g.skipped))
            : null,
        )

        return h('div', {
          style: {
            margin: '0 24px 10px', borderRadius: 10, overflow: 'hidden',
            background: tint(C.error, 7), border: '1px solid ' + tint(C.error, 22),
          },
        },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px', minWidth: 0 } },
            h('span', {
              style: {
                width: 15, height: 15, borderRadius: '50%', flexShrink: 0,
                background: C.error, color: '#fff',
                fontSize: 10, fontWeight: 500, display: 'flex', alignItems: 'center', justifyContent: 'center',
              },
            }, '!'),
            h('span', {
              style: {
                fontSize: 12.5, fontWeight: 500, color: C.error, flexShrink: 0,
                fontVariantNumeric: 'tabular-nums',
              },
            }, t('uploadFailTitle').replace('{n}', String(failCount))),
            r.success
              ? h('span', {
                style: {
                  flexShrink: 0, fontSize: 10.5, fontWeight: 500, color: GREEN,
                  background: tint(GREEN, 12), borderRadius: 3, padding: '1px 6px', lineHeight: 1.5,
                },
              }, t('uploadSuccessBadge').replace('{n}', String(r.success)))
              : null,
            h('span', { style: { flex: 1, minWidth: 8 } }),
            summary
              ? h('span', {
                style: {
                  flexShrink: 1, minWidth: 0, fontSize: 11.5, color: C.dim,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  fontVariantNumeric: 'tabular-nums',
                },
                title: summary,
              }, summary)
              : null,
            h('button', {
              type: 'button',
              style: {
                border: 'none', background: 'none', padding: '2px 0', cursor: 'pointer',
                color: C.dim, fontSize: 12, fontFamily: 'inherit', flexShrink: 0,
                display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 10,
              },
              onClick: () => setReportOpen((v) => !v),
            },
              reportOpen ? t('uploadFailCollapse') : t('uploadFailExpand'),
              h('svg', {
                width: 9, height: 9, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
                strokeWidth: 2.4, strokeLinecap: 'round',
                style: { transform: reportOpen ? 'rotate(180deg)' : 'none' },
              }, h('path', { d: 'M6 9l6 6 6-6' })),
            ),
            h(ReportCloseBtn, {
              title: t('uploadFailClose'),
              onClick: () => { setUploadReport(null); setReportOpen(false) },
            },
              h('svg', {
                width: 11, height: 11, viewBox: '0 0 24 24', fill: 'none',
                stroke: 'currentColor', strokeWidth: 2.6, strokeLinecap: 'round',
              }, h('path', { d: 'M6 6l12 12M18 6L6 18' })),
            ),
          ),
          reportOpen
            ? h('div', {
              style: {
                background: C.layer1, borderTop: '1px solid ' + tint(C.error, 16),
                maxHeight: 260, overflowY: 'auto',
              },
            },
              ...groups.map(groupNode),
              r.notices.length
                ? h('div', {
                  style: {
                    padding: '8px 16px', fontSize: 11.5, color: C.dim,
                    borderTop: groups.length ? '1px solid ' + C.layer2 : 'none',
                  },
                }, r.notices.join(' · '))
                : null,
            )
            : null,
        )
      })()

      // ── 空状态 ───────────────────────────────────────────
      // 两种「空」必须分开：
      //   · 有条件（关键词 / 状态）→ 只是「没命中」，标题只写「暂无数据」，
      //     不描述条件——这几个条件可以任意叠加，逐一列举既写不准也会越来越长；
      //     出口给「清空筛选」，不要放上传按钮（用户是在找文件，不是要加文件）。
      //   · 没有任何条件 → 真的空库，才引导上传。
      const hasKeyword = !!String(props.filter || '').trim()
      const hasStatus = props.status !== '' && props.status !== undefined && props.status !== null
      const filtering = hasKeyword || hasStatus
      // 只清掉真正生效的条件：否则会多发一次无意义的列表请求
      const clearFilters = () => {
        if (hasKeyword && props.onFilter) props.onFilter('')
        if (hasStatus && props.onStatus) props.onStatus('')
      }

      const emptyCard = h('div', {
        style: {
          border: '1px solid ' + C.border, borderRadius: 10,
          background: C.layer1, padding: '24px', minHeight: 320, justifyContent: 'center',
          display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 9, textAlign: 'center',
        },
      },
        h('div', {
          style: {
            width: 44, height: 44, borderRadius: 12, background: C.layer2, color: C.dim,
            display: 'flex', alignItems: 'center', justifyContent: 'center', marginBottom: 2,
          },
        }, filtering ? iconFunnel(21) : iconFolder(21)),
        h('div', { style: { fontSize: 14, fontWeight: 600, color: C.text } },
          filtering ? t('emptyNoResult') : t('emptyKbTitle')),
        filtering ? null : h('div', { style: { fontSize: 12.5, color: C.dim, lineHeight: 1.6 } }, t('emptyKbDesc')),
        h('button', {
          type: 'button',
          style: { ...btn, height: 34, padding: '0 16px', fontSize: 12.5, marginTop: 6, borderRadius: 8 },
          disabled: filtering ? false : uploading,
          onClick: filtering ? clearFilters : () => { if (fileInputRef.current) fileInputRef.current.click() },
        }, filtering ? t('clearFilter') : t('chooseFiles')),
      )

      // 行内操作：列表和网格视图共用，避免两套按钮各写一遍导致行为不一致
      const actionButtons = (doc) => {
        return [
          // 上游只支持移动文件（文件夹会报「仅支持移动文件」），文件夹行换成重命名
          !doc.isFolder
            ? h(RowAction, { key: 'move', title: t('moveTo'), label: t('move'), onClick: () => setMovingDoc(doc) })
            : h(RowAction, { key: 'rename', title: t('renameFolder'), onClick: () => setRenamingDoc(doc) }, iconPencil()),
          !doc.isFolder && canPreviewName(doc.name)
            ? h(RowAction, { key: 'preview', title: t('preview'), onClick: () => setPreviewDoc(doc) }, iconEye())
            : null,
          !doc.isFolder
            ? h(RowAction, { key: 'download', href: docFileHref(doc, 'attachment'), download: doc.name, title: t('download') }, iconDownload())
            : null,
          h(RowAction, { key: 'del', title: t('delete'), tone: 'danger', onClick: () => setPendingDelete(doc) }, iconTrash()),
        ]
      }

      return h('div', { style: { display: 'flex', flexDirection: 'column', minHeight: 0, height: '100%' } },
        // 工具栏行：左边是路径，右边是筛选 / 搜索 / 新建文件夹 / 添加文件。
        // 返回按钮和库名已经在上一级页头，这里不再重复一遍。
        // 文件/文件夹计数不再放这里：右下角的总数已经覆盖，避免同一屏出现两处统计。
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 10, padding: '0 24px 10px',
            minWidth: 0, flexWrap: 'wrap',
          },
        },
          ...crumbs,
          h('span', { style: { flex: 1, minWidth: 8 } }),

          h(SelectBox, {
            value: props.status || '',
            title: t('statusFilter'),
            allLabel: t('allStatus'),
            options: [['0', t('statusPending')], ['1', t('statusProcessing')], ['2', t('statusDone')], ['-3', t('statusFailed')]],
            onChange: (v) => props.onStatus && props.onStatus(v),
            minWidth: 76,
          }),

          // 搜索：输入框 + 右侧主色按钮（设计稿的组合样式）
          h('div', { style: { display: 'flex', alignItems: 'center', flexShrink: 0 } },
            h('input', {
              style: {
                ...input, width: 150, height: 34, paddingLeft: 10,
                borderRadius: '8px 0 0 8px', border: '1px solid ' + C.border2, borderRight: 'none',
                background: C.layer1,
              },
              value: props.filter || '',
              placeholder: t('searchFiles'),
              'aria-label': t('searchFiles'),
              onChange: (e) => props.onFilter && props.onFilter(e.target.value),
            }),
            h('button', {
              type: 'button',
              title: t('searchFiles'),
              'aria-label': t('searchFiles'),
              style: {
                width: 34, height: 34, flexShrink: 0, border: 'none', borderRadius: '0 8px 8px 0',
                background: tint(ACCENT, 9), color: ACCENT, cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              },
            }, iconSvg([{ d: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z' }, { d: 'M20 20l-4-4' }], 14)),
          ),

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
            style: { ...btn, height: 34, padding: '0 12px', fontSize: 12.5, gap: 5 },
            disabled: folderBusy,
            onClick: () => { setCreatingFolder((v) => !v); setFolderError('') },
          }, iconFolder(14), t('newFolder')),
          h('button', {
            type: 'button',
            title: t('uploadHint'),
            style: {
              ...btnSoft, height: 34, padding: '0 14px', fontSize: 12.5, gap: 5,
              ...(uploading ? btnSoftOff : null),
            },
            disabled: uploading,
            onClick: () => { if (fileInputRef.current) fileInputRef.current.click() },
          },
            uploading ? h(Spinner) : iconSvg([{ d: 'M12 5v14' }, { d: 'M5 12h14' }], 14),
            uploading ? t('uploading') : t('addFile')),
        ),

        reportCard,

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
          ? h('div', {
            style: {
              padding: '6px 24px 0', fontSize: 11.5, color: uploadError ? C.error : C.dim,
              whiteSpace: 'pre-line',
              // 批量失败时可能有很多行，限高 + 可滚动，别把整个面板撑爆
              maxHeight: 132, overflowY: 'auto', overflowX: 'hidden',
            },
          },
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

        // 列表卡片：白底圆角容器。列宽固定（table-layout: fixed），长文件名中间省略，
        // 不会再把「状态/进度」两列挤变形。
        h('div', { style: { flex: 1, minHeight: 0, overflow: 'auto', padding: '0 24px 12px' } },
          props.loading
            ? h('div', { style: { padding: 20, fontSize: 12.5, color: C.dim, display: 'flex', gap: 8, alignItems: 'center' } }, h(Spinner), t('loading'))
            : items.length === 0
              ? emptyCard
              : h('div', {
                style: { border: '1px solid ' + C.border, borderRadius: 10, background: C.layer1, overflow: 'hidden' },
              },
                // 不锁 table-layout：面板宽度从 400 到 900 都可能，固定列宽在窄屏会把
                // 「操作」挤成一行叠字。列宽交给内容，长文件名自己省略。
                h('table', { style: { width: '100%', borderCollapse: 'collapse', fontSize: 12.5 } },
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
                            // 表头加粗 + 浅底 + 加深的下边框。只提字重不够——
                            // 行高一大，「粗一点」几乎看不出来，底色才让它成一条独立带。
                            padding: i === 0 ? '9px 12px 9px 16px' : (i === 5 ? '9px 16px 9px 8px' : '9px 8px'),
                            fontWeight: 600, color: C.text, fontSize: 12,
                            borderTop: '1px solid ' + C.border,
                            borderBottom: '1px solid ' + C.border2,
                            position: 'sticky', top: 0, zIndex: 1,
                            background: C.layer2, whiteSpace: 'nowrap',
                          },
                        }, head)),
                    ),
                  ),
                  h('tbody', null,
                    orderedItems.map((doc) => {
                      const ext = fileTypeOf(doc)
                      return h('tr', {
                        key: doc.id,
                        style: { borderBottom: '1px solid ' + C.border },
                      },
                        h('td', { style: { padding: '10px 12px 10px 16px', color: C.text, fontSize: 12.5 } },
                          h('div', { style: { display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 } },
                            h(TypeIcon, { ext, isFolder: doc.isFolder }),
                            doc.isFolder
                              ? h('button', {
                                type: 'button',
                                title: doc.name,
                                onClick: () => props.onOpenFolder && props.onOpenFolder(doc),
                                style: {
                                  border: 'none', background: 'none', padding: 0, cursor: 'pointer',
                                  color: C.text, fontSize: 12.5, fontFamily: 'inherit', textAlign: 'left',
                                  maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                },
                              }, doc.name)
                              : h('span', {
                                style: { maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
                                title: doc.name,
                              }, doc.name),
                          ),
                        ),
                        h('td', { style: { padding: '10px 8px' } }, statusCell(doc)),
                        h('td', { style: { padding: '10px 8px' } }, progressCell(doc)),
                        h('td', { style: { padding: '10px 8px', color: C.dim, fontSize: 12 } },
                          doc.isFolder ? '—' : (ext || '—')),
                        h('td', { style: { padding: '10px 8px', color: C.dim, fontSize: 12, whiteSpace: 'nowrap' } },
                          fullTime(doc.createTime)),
                        h('td', { style: { padding: '10px 16px 10px 8px', textAlign: 'right', whiteSpace: 'nowrap' } },
                          h('span', { style: { display: 'inline-flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' } },
                            ...actionButtons(doc))),
                      )
                    }),
                  ),
                ),
              ),
          // 翻页器紧贴在文件列表下方、右对齐，不再钉在面板最底部。
          // 超过一页用知识库列表同款 Pager（总数随它展示）；只有一页时保留「共 N 条」。
          items.length
            ? h('div', { style: { display: 'flex', justifyContent: 'flex-end', alignItems: 'center', padding: '10px 2px 2px', fontSize: 12.5, color: C.dim } },
              (props.total || 0) > (props.pageSize || 10)
                ? h(Pager, {
                  t,
                  total: props.total || 0,
                  page: props.page || 1,
                  pageSize: props.pageSize || 10,
                  onChange: props.onPageChange,
                })
                : t('totalCount').replace('{n}', String(props.total || 0)))
            : null,
        ),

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

        // 删除文件 / 文件夹：弹窗二次确认。不再在表格行里塞红字，
        // 那种做法会把操作列挤成两行，也容易被当成普通提示
        h(ConfirmDialog, {
          t,
          open: !!pendingDelete,
          title: pendingDelete && pendingDelete.isFolder ? t('delFolderTitle') : t('delFileTitle'),
          message: pendingDelete
            ? (pendingDelete.isFolder ? t('delFolderDesc') : t('delFileDesc'))
              .replace('{name}', pendingDelete.name)
            : '',
          confirmText: t('delete'),
          busyText: t('deleting'),
          busy: deleting,
          error,
          onCancel: () => { if (!deleting) { setPendingDelete(null); setError('') } },
          onConfirm: () => { if (pendingDelete && !deleting) void doDelete(pendingDelete) },
        }),
      )
    }

    // ── 账号用量（文字并排 + 点击展开） ─────────────────────
    // 知识库数量 / 文件数量 / 已用容量 / 有效期都是账号级的（所有知识库共用一个池子）。
    // 收起态是纯文字一行「知识库 80% · 文件 100% · 容量 12% · 有效期 18天 ▾」，
    // 满额的项单独标红；单击展开成浮层，里面每项一张小卡（标签 / 数字 / 进度条）。
    function QuotaMeter(props) {
      const t = props.t
      const q = props.quota || {}
      const [open, setOpen] = useState(false)
      const wrapRef = useRef(null)

      const pct = (used, max) => {
        const u = Number(used) || 0
        const m = Number(max) || 0
        if (m <= 0) return 0
        let raw = Math.max(0, (u / m) * 100)
        // 没用满就不给 100：19999/20000 四舍五入后是 100.00，进度条会顶格、圆点却还是琥珀色，
        // 看着像数据算错了。留 99.99 给它，文案层再收成「99.9%」
        if (u < m) raw = Math.min(raw, 99.99)
        // 留两位小数：只留一位的话 1/10000 会被抹成 0，界面上就成了「一点没用过」
        return Math.round(Math.min(100, raw) * 100) / 100
      }

      const items = []
      if (Number(q.kbMaxCount) > 0) {
        // 老版本宿主还没下发 kbFull 时自己比一遍，不必重启宿主
        const full = q.kbFull !== undefined
          ? !!q.kbFull
          : Number(q.kbCount) >= Number(q.kbMaxCount)
        items.push({
          key: 'kb', label: t('quotaKbLabel'),
          used: String(q.kbCount || 0), max: String(q.kbMaxCount),
          percent: pct(q.kbCount, q.kbMaxCount), full,
        })
      }
      if (Number(q.fileMaxCount) > 0) {
        items.push({
          key: 'file', label: t('quotaFileLabel'),
          used: String(q.fileCount || 0), max: String(q.fileMaxCount),
          percent: pct(q.fileCount, q.fileMaxCount), full: !!q.fileFull,
        })
      }
      if (Number(q.fileMaxTotalSize) > 0) {
        items.push({
          key: 'size', label: t('quotaSizeLabel'),
          used: q.fileTotalSizeText || '0 B', max: q.fileMaxTotalSizeText || '—',
          percent: pct(q.fileTotalSize, q.fileMaxTotalSize), full: !!q.sizeFull,
        })
      }
      // 有效期：后端补了 expireTime / remainDays 才展示；拿不到就不显示这一项
      if (Number(q.remainDays) > 0 || (q.expireTime && String(q.expireTime).trim())) {
        const expireTime = String(q.expireTime || '').trim()
        /**
         * 到期与否只认 expireTime 这个时间点，不认 remainDays。
         * 后端下发的是「整天数」，还剩 22 小时时算出来就是 0——按「0 就是过期」处理，
         * 会把明晚才到期的套餐提前标成「已到期」，页头整条飘红。
         * 所以有 expireTime 就以它为准；只有拿不到时间时才退回 remainDays。
         * 时间格式是 "2026-12-05 17:16:45"（空格分隔），换成 T 再交给 Date.parse。
         */
        const expireMs = (() => {
          if (!expireTime) return null
          const t = Date.parse(expireTime.replace(' ', 'T'))
          return Number.isFinite(t) ? t : null
        })()
        const msLeft = expireMs === null ? null : expireMs - Date.now()
        const expiredNow = msLeft === null ? !(Number(q.remainDays) > 0) : msLeft <= 0
        // 不足一天时按小时说，比「剩余 0 天」有意义；满一天后四舍五入到天，
        // 免得「三天后到期」因为差几毫秒被算成 2 天
        const daysLeft = msLeft === null
          ? Math.max(0, Number(q.remainDays) || 0)
          : (msLeft >= 86400000 ? Math.max(1, Math.round(msLeft / 86400000)) : 0)
        // 不足一天时按小时说，比「剩余 0 天」有意义
        const hoursLeft = msLeft === null || msLeft <= 0
          ? 0
          : Math.max(1, Math.ceil(msLeft / 3600000))
        items.push({
          key: 'expire', label: t('quotaExpireLabel'),
          remain: daysLeft, hours: hoursLeft, expired: expiredNow,
          total: Number(q.totalDays) || 0, expireTime,
          percent: 0, full: false, isExpire: true,
        })
      }

      // 无配额限制：后台在 state=UNLIMITED 时把三个上限都下发 -1。
      // 这不是「上限为 0」，而是「没有上限」，所以既不能算百分比，也不该显示三个 0% 的空条。
      // 老版本宿主还没下发 unlimited 字段时，用「三个上限都 <= 0」自己判一遍。
      const unlimited = q.unlimited === true
        || String(q.state || '').toUpperCase() === 'UNLIMITED'
        || (Number(q.kbMaxCount) <= 0 && Number(q.fileMaxCount) <= 0 && Number(q.fileMaxTotalSize) <= 0)

      /**
       * 套餐已过期（state=EXPIRED）。
       * 这种状态下后台可能把三个上限都下发 0/-1，如果只是按「无配额」处理，
       * 页头那块会整块消失——用户看到的是「套餐信息不见了」，却依然传不了文件，
       * 完全对不上因果。所以过期优先于「无配额」判断：只留一枚状态胶囊，
       * 点开说明为什么传不了，有额度的老套餐顺带把用量卡也列在下面。
       */
      const expired = q.expired === true || String(q.state || '').trim().toUpperCase() === 'EXPIRED'

      // 三色语义：绿=余量充足（<70%）、琥珀=接近上限（70–99%）、红=已满（100%）。
      // 用「余量」而不是「占用」分色：1% 就变黄会让整排长期是告警色，黄色也就失去了警示作用。
      const NEAR_FULL = 70
      const levelOf = (it) => {
        if (it.isExpire) {
          if (it.expired) return 'full'
          return it.remain <= 30 ? 'warn' : 'ok'
        }
        if (it.full) return 'full'
        return it.percent >= NEAR_FULL ? 'warn' : 'ok'
      }
      const toneOf = (it) => {
        const lv = levelOf(it)
        if (lv === 'full') return C.error
        return lv === 'warn' ? WARN : OK
      }
      const wrapStyle = { position: 'relative', display: 'inline-flex', alignItems: 'center', flexShrink: 0 }

      /**
       * 百分比文案。
       *
       * 不能直接用 Math.round(percent)：199/200 = 99.5%，四舍五入就成了「100%」，
       * 可进度条没满、圆点还是琥珀色、「已满」角标也没出来——用户看到的是自相矛盾的一行
       * 「文件 100%」配 199/200。同理 0.3% 会被抹成「0%」，看着像一点没用过。
       *
       * 规则：整数位会失真时（会变成 0 或 100）保留一位小数；真满了（full）才写 100%。
       */
      const percentText = (it) => {
        const p = it.percent
        if (it.full || p >= 100) return '100%'
        const r = Math.round(p)
        if (r >= 100) return Math.min(99.9, Math.round(p * 10) / 10) + '%'
        // 用了一点点但整数位是 0（1/10000）：写 0.1% 也比「0%」诚实
        if (r === 0 && p > 0) return Math.max(0.1, Math.round(p * 10) / 10) + '%'
        return r + '%'
      }

      // 单项指标：状态色圆点 + 次级灰标签 + 主文字色加粗数值，组内用细竖线分隔。
      // 数值不再逐项上彩色——四个数字各染一个颜色，整行就成了一条红绿灯，
      // 真该提醒的那一项反而被淹掉；颜色只留给圆点（绿/琥珀/红）。
      const segValueNode = (it) => {
        if (!it.isExpire) return percentText(it)
        // 有效期拆成「数值 + 单位」两段：数字加粗、单位轻一点，比「177天」贴在一起好读
        if (it.expired) return t('quotaExpired')
        if (!(it.remain > 0)) return t('quotaExpireSoon')
        return h('span', { style: { display: 'inline-flex', alignItems: 'baseline' } },
          it.remain,
          h('span', {
            style: { fontWeight: 400, color: C.dim, marginLeft: 3 },
          }, t('quotaExpireShort')))
      }

      const metric = (it) => h('span', {
        key: it.key,
        style: { display: 'inline-flex', alignItems: 'center', gap: 5 },
      },
        h('span', {
          style: { width: 6, height: 6, borderRadius: '50%', flexShrink: 0, background: toneOf(it) },
        }),
        h('span', { style: { color: C.dim } }, it.label),
        h('span', {
          style: {
            color: C.text, fontWeight: 600, fontVariantNumeric: 'tabular-nums',
          },
        }, segValueNode(it)),
      )

      // 指标之间的细竖线：一眼能看出「几个独立指标」，比靠间距猜更准
      const metricsInner = []
      items.forEach((it, i) => {
        if (i) {
          metricsInner.push(h('span', {
            key: 'sep-' + it.key,
            'aria-hidden': true,
            style: { width: 1, height: 11, background: C.border, flexShrink: 0 },
          }))
        }
        metricsInner.push(metric(it))
      })

      // 整组仍是「弱交互入口」：点开看明细浮层。但没有按钮描边、没有常驻的箭头，
      // 只有 hover 时箭头才淡入——默认态它是信息，不是控件。
      const trigger = h('button', {
        type: 'button',
        onClick: () => setOpen((v) => !v),
        title: t('quotaDetailTitle'),
        'aria-expanded': open ? 'true' : 'false',
        className: 'dsh-ucap-kb-metrics',
        style: {
          // 窄面板时指标组自己换行，不撑破页头（设计稿：窄屏自动换行，操作区仍靠右）
          display: 'inline-flex', alignItems: 'center', gap: 12, rowGap: 3, flexWrap: 'wrap',
          height: 'auto', minHeight: 30, padding: '5px 12px', maxWidth: '100%',
          borderStyle: 'none', borderRadius: 9, cursor: 'pointer',
          fontFamily: 'inherit', fontSize: 12.5, whiteSpace: 'nowrap', color: C.text,
        },
      },
        ...metricsInner,
        h('span', {
          className: 'dsh-ucap-kb-metrics-arrow',
          style: { display: 'inline-flex', flexShrink: 0, color: C.dim, marginRight: -2 },
        },
          h('svg', {
            width: 9, height: 9, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
            strokeWidth: 2.4, strokeLinecap: 'round',
            style: { transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' },
          }, h('path', { d: 'M6 9l6 6 6-6' }))),
      )

      // 展开浮层：每项一张小卡。卡片的边框/底色/文字/进度条统一走状态色，
      // 扫一眼就能分出「哪项还能用、哪项快满了、哪项已经满了」。
      const card = (it) => {
        const tone = toneOf(it)
        return h('div', {
          key: it.key,
          style: {
            padding: '10px 12px', borderRadius: 10,
            border: '1px solid ' + tint(tone, 35),
            background: tint(tone, 8),
          },
        },
          it.isExpire
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 3 } },
              h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 4 } },
                h('span', { style: { fontSize: 12.5, color: tone } }, it.label),
                h('span', {
                  style: {
                    fontSize: 12.5, fontWeight: 600, color: tone,
                    fontVariantNumeric: 'tabular-nums',
                  },
                }, it.expired
                  ? t('quotaExpired')
                  : it.remain > 0
                    ? t('quotaRemainDays').replace('{n}', String(it.remain))
                    : t('quotaRemainHours').replace('{n}', String(it.hours)))),
              it.expireTime || it.total
                ? h('div', { style: { fontSize: 12, color: C.dim, lineHeight: 1.6 } },
                  t('planExpireAtOnly').replace('{date}', it.expireTime || ''))
                : null)
            : h('div', null,
              h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 4 } },
                h('span', { style: { fontSize: 12.5, color: tone } }, it.label),
                it.full
                  ? h('span', {
                    style: {
                      flexShrink: 0, fontSize: 10, fontWeight: 500, color: C.error,
                      background: tint(C.error, 14), borderRadius: 3, padding: '1px 5px', lineHeight: 1.5,
                    },
                  }, t('quotaFullBadge'))
                  : h('span', {
                    style: { flexShrink: 0, fontSize: 10.5, color: tone, fontVariantNumeric: 'tabular-nums' },
                  }, percentText(it))),
              h('div', {
                style: {
                  marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                  fontVariantNumeric: 'tabular-nums',
                },
                title: it.used + ' / ' + it.max,
              },
                h('span', { style: { fontSize: 16, fontWeight: 600, color: tone } }, it.used),
                h('span', { style: { fontSize: 10.5, color: tint(tone, 70) } }, ' / ' + it.max)),
              h('div', {
                style: {
                  marginTop: 6, height: 4, borderRadius: 2, overflow: 'hidden',
                  background: tint(tone, 18),
                },
              }, h('div', {
                style: {
                  width: it.percent + '%', height: '100%', borderRadius: 2,
                  background: tone,
                },
              })),
            ),
        )
      }

      // 点外部 / Esc 收起
      useEffect(() => {
        if (!open) return undefined
        const onDown = (e) => {
          if (wrapRef.current && e.target && !wrapRef.current.contains(e.target)) setOpen(false)
        }
        const onKey = (e) => { if (e && e.key === 'Escape') setOpen(false) }
        document.addEventListener('mousedown', onDown)
        window.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDown)
          window.removeEventListener('keydown', onKey)
        }
      }, [open])

      // 所有 hook 必须无条件调用完，再做条件返回。
      // 之前这行放在 useEffect 之前：首屏 quota 为 null → items 为空 → 提前 return，
      // 只跑了 2 个 hook；等配额接口回来 items 变非空 → 这次跑 3 个 hook，
      // React 判定 "Rendered more hooks than during the previous render" 直接崩整页。

      const popoverStyle = {
        position: 'absolute', top: 'calc(100% + 8px)', right: 0, zIndex: 40,
        width: 300, padding: 10, borderRadius: 12,
        background: C.bg, border: '1px solid ' + C.border,
        boxShadow: '0 12px 32px rgba(20,26,40,.16), 0 2px 8px rgba(20,26,40,.08)',
        display: 'flex', flexDirection: 'column', gap: 8,
      }

      // 套餐已过期：胶囊常驻页头（原来这里是一片空白，看不出任何套餐信息）。
      // 红色只在「已过期」这种硬阻断上用；点开先给状态卡，再补可能还存在的用量卡。
      if (expired) {
        const tone = C.error
        const expireTime = String(q.expireTime || '').trim()
        return h('div', { ref: wrapRef, style: wrapStyle },
          h('button', {
            type: 'button',
            onClick: () => setOpen((v) => !v),
            title: t('planBadgeTitle'),
            'aria-expanded': open ? 'true' : 'false',
            style: {
              // 和「已绑定」徽标同一套视觉：浅底胶囊 + 状态色圆点，不描边
              display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px',
              borderRadius: 999, borderStyle: 'none',
              background: tint(tone, 12), color: tone, cursor: 'pointer',
              fontFamily: 'inherit', fontSize: 12.5, fontWeight: 500, whiteSpace: 'nowrap',
            },
          },
            h('span', {
              style: { width: 6, height: 6, borderRadius: '50%', background: tone, flexShrink: 0 },
            }),
            t('planExpiredBadge'),
            h('span', { style: { display: 'inline-flex', flexShrink: 0, color: tint(tone, 60), marginLeft: 1 } },
              h('svg', {
                width: 9, height: 9, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
                strokeWidth: 2.4, strokeLinecap: 'round',
                style: { transform: open ? 'rotate(180deg)' : 'none', transition: 'transform .15s' },
              }, h('path', { d: 'M6 9l6 6 6-6' })))),
          open
            ? h('div', { style: popoverStyle },
              h('div', {
                style: {
                  padding: '10px 12px', borderRadius: 10,
                  border: '1px solid ' + tint(tone, 35), background: tint(tone, 8),
                  display: 'flex', flexDirection: 'column', gap: 4,
                },
              },
                h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 } },
                  h('span', { style: { fontSize: 12.5, color: tone } }, t('planStatusLabel')),
                  h('span', { style: { fontSize: 12.5, fontWeight: 600, color: tone } }, t('quotaExpired'))),
                expireTime
                  ? h('div', {
                    style: { fontSize: 12, color: C.dim, fontVariantNumeric: 'tabular-nums' },
                  }, t('planExpireAtOnly').replace('{date}', expireTime))
                  : null,
                h('div', { style: { fontSize: 12.5, color: C.dim, lineHeight: 1.6 } }, t('planExpiredDesc'))),
              ...items.map(card))
            : null,
        )
      }

      // 无配额限制不占位：没有套餐就没有「用量」可讲，整块不渲染。
      // 有配额（state=LIMITED）时才显示三项百分比与明细浮层。
      if (unlimited) return null

      if (!items.length) return null

      return h('div', { ref: wrapRef, style: wrapStyle },
        trigger,
        open
          ? h('div', { style: popoverStyle }, ...items.map(card))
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
      // 问题为空时「测试」仍然可点：不置灰，而是把光标送进输入框。
      // 主操作一直是浅蓝实色，用户才不会把它读成「这个功能没开」。
      const queryRef = useRef(null)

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
                ref: queryRef,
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
              // 和「添加文件」同款浅蓝。只有「测试中」才降不透明度；
              // 问题为空时不置灰——那样按钮常年发白，等于告诉用户「这里不可用」。
              style: {
                ...btnSoft, height: 40, padding: '0 18px', fontSize: 13.5, gap: 6,
                ...(busy ? btnSoftOff : null),
              },
              disabled: busy,
              onClick: () => {
                if (busy) return
                // 空问题：不弹错误，直接把光标送进输入框，比红框提示更轻
                if (!query.trim()) { if (queryRef.current) queryRef.current.focus(); return }
                void run()
              },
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
      // 知识库列表：服务端分页 + 服务端按名称搜索（kbPageSize 条/页）
      const [kbsTotal, setKbsTotal] = useState(0)
      const [kbQuery, setKbQuery] = useState('')
      const [kbPage, setKbPage] = useState(1)
      // 测试页「选库弹窗」需要完整知识库列表（跨页多选），单独按需拉取一次
      const [kbsAll, setKbsAll] = useState(null)
      const [kbsAllLoading, setKbsAllLoading] = useState(false)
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
      // 文件列表当前页码（服务端分页，每页 docPageSize 条）
      const [docPage, setDocPage] = useState(1)
      // 套餐用量是账号级的（所有知识库共用一个池子），所以状态挂在面板上、
      // 展示在顶部 tab 行右侧，不下沉到某个知识库的文件列表里
      const [quota, setQuota] = useState(null)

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

      // 套餐用量（文件数 / 容量上限）。接口不可用就返回 null，界面上整块不渲染
      const loadQuota = useCallback(async () => {
        try {
          const q = await api('quota')
          if (q && q.ok) setQuota(q)
        } catch { /* 旧版服务端没有配额接口，忽略 */ }
      }, [])

      useEffect(() => { if (configured) void loadQuota() }, [configured, loadQuota])

      // 用量/有效期的自动刷新：60 秒一次，切回前台（可见性变化或窗口获得焦点）立刻补一发。
      // 后端 /quota 是实时查上游、没有缓存，所以这里只按「显示是否够新」定节奏，不用更密。
      // 页面隐藏时不发请求；回前台时的那一发最关键——隔夜回来「有效期 5 天」得当场纠正。
      useEffect(() => {
        if (!configured) return undefined
        let lastAt = 0
        let timer = null
        let cancelled = false
        // dedupe：只有「回前台」这类事件才需要去重（visibilitychange 和 focus 常常一起
        // 触发，不去重会连打两次）。定时器那一发不走去重，否则长间隔下也会被自己挡掉。
        const pull = (dedupe) => {
          if (document.visibilityState === 'hidden') return
          const now = Date.now()
          if (dedupe && now - lastAt < QUOTA_REFRESH_DEDUPE_MS) return
          lastAt = now
          void loadQuota()
        }
        const onVisible = () => { if (document.visibilityState === 'visible') pull(true) }
        document.addEventListener('visibilitychange', onVisible)
        window.addEventListener('focus', onVisible)
        // 间隔可由宿主配置 client.poll.quotaRefreshMs 覆盖；拿不到就用默认 60 秒。
        // 配置是异步拉的，等它到位再起定时器，否则首屏会是默认值。
        ;(async () => {
          let cfg = CLIENT_CONFIG
          if (!cfg) { try { cfg = await loadClientConfig() } catch { cfg = null } }
          if (cancelled) return
          const ms = Number(cfg && cfg.poll && cfg.poll.quotaRefreshMs)
          timer = setInterval(() => pull(false), ms > 0 ? ms : QUOTA_REFRESH_MS)
        })()
        return () => {
          cancelled = true
          if (timer) clearInterval(timer)
          document.removeEventListener('visibilitychange', onVisible)
          window.removeEventListener('focus', onVisible)
        }
      }, [configured, loadQuota])

      // 统一处理「API Key 失效」：返回 true 表示这次失败是鉴权问题，调用方不用再报别的错
      const noteAuth = useCallback((e) => {
        if (!e || !e.needBind) return false
        setAuthIssue({ expired: !!e.expired, message: e.message || '' })
        setScreen('paste')
        return true
      }, [])

      const loadKbs = useCallback(async (pageNo, name) => {
        setKbsLoading(true); setKbsError('')
        try {
          const cfg = CLIENT_CONFIG || await loadClientConfig()
          const query = {
            pageNo: pageNo || 1,
            pageSize: cfg.paging.kbPageSize,
          }
          if (name) query.name = name
          const r = await api('kbs', { query })
          if (!r.ok) { setKbsError(r.message || '加载失败'); setKbs([]); setKbsTotal(0); return }
          const list = r.knowledgeBases || []
          setKbs(list)
          setKbsTotal(Number(r.total) || list.length)
          // 只有「未搜索且这一页就包含全部」时才用它清理选库范围（换号或库被删后，
          // 旧 ID 不能继续参与「语义搜索测试」）；分页/搜索没取全时不过滤，避免误删有效选择。
          if (!name && Number(r.total) <= list.length) {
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

      // 拉全量知识库（跨页循环），仅供「语义搜索测试」的选库弹窗使用；
      // 卡片网格本身走上面的服务端分页，不受影响。
      const loadAllKbs = useCallback(async () => {
        setKbsAllLoading(true)
        try {
          const BATCH = 200
          const all = []
          for (let pageNo = 1; pageNo <= 50; pageNo++) {
            const r = await api('kbs', { query: { pageNo, pageSize: BATCH } })
            if (!r.ok) break
            const list = r.knowledgeBases || []
            all.push(...list)
            const total = Number(r.total) || all.length
            if (!list.length || all.length >= total) break
          }
          setKbsAll(all)
        } catch (e) {
          // 置空数组而不是保留 null，避免 effect 反复重试；失败时选库弹窗退化为空列表
          setKbsAll([])
          noteAuth(e)
        } finally { setKbsAllLoading(false) }
      }, [noteAuth])

      // 切到「语义搜索测试」时按需补全整份知识库列表（选库弹窗跨页多选要用）
      useEffect(() => {
        if (tab === 'test' && kbsAll === null && !kbsAllLoading) void loadAllKbs()
      }, [tab, kbsAll, kbsAllLoading, loadAllKbs])

      const loadDocs = useCallback(async (kbId, parentId, name, statusValue, pageNo) => {
        if (!kbId) return
        setDocsLoading(true); setDocsError('')
        try {
          const cfg = CLIENT_CONFIG || await loadClientConfig()
          const query = {
            kbId,
            parentId: parentId || '0',
            // 文件列表走服务端分页：pageNo 由底部翻页器驱动，pageSize 取配置（默认 10）
            pageNo: pageNo || 1,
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
        void loadDocs(activeKb.id, folderId, docFilter, statusFilter, docPage)
      }, [activeKb, folderId, docFilter, statusFilter, docPage, loadDocs])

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
          await loadKbs(1, '')
        })()
      }, [loadStatus, loadKbs])

      const openKb = useCallback((kb) => {
        setActiveKb(kb)
        setFolderStack([])
        setDocFilter('')
        setStatusFilter('')
        setDocPage(1)
        void loadDocs(kb.id, '0', '', '', 1)
      }, [loadDocs])

      const openFolder = useCallback((doc) => {
        if (!activeKb) return
        setFolderStack((prev) => prev.concat([{ id: doc.id, name: doc.name }]))
        setDocPage(1)
        void loadDocs(activeKb.id, doc.id, '', statusFilter, 1)
      }, [activeKb, statusFilter, loadDocs])

      // 面包屑跳转：-1 = 全部文件（根目录）；i = 进入第 i 级文件夹
      const navigateTo = useCallback((index) => {
        if (!activeKb) return
        const next = index < 0 ? [] : folderStack.slice(0, index + 1)
        setFolderStack(next)
        setDocPage(1)
        void loadDocs(activeKb.id, next.length ? next[next.length - 1].id : '0', '', statusFilter, 1)
      }, [activeKb, folderStack, statusFilter, loadDocs])

      // 底部翻页：切页后按当前库/目录/筛选条件重新拉对应页
      const onDocPageChange = useCallback((page) => {
        if (!activeKb) return
        setDocPage(page)
        void loadDocs(activeKb.id, folderId, docFilter, statusFilter, page)
      }, [activeKb, folderId, docFilter, statusFilter, loadDocs])

      const onDeleted = reload

      // 上传成功后回到第 1 页刷一次列表：新文件的 id 最新，会排在第一页，看得见
      const onUploaded = useCallback(() => {
        setDocPage(1)
        if (activeKb) void loadDocs(activeKb.id, folderId, docFilter, statusFilter, 1)
      }, [activeKb, folderId, docFilter, statusFilter, loadDocs])

      // 新建知识库；失败时抛出，让左栏表单直接展示服务端信息
      const createKb = useCallback(async ({ name, description }) => {
        const r = await api('kbAdd', { method: 'POST', body: JSON.stringify({ name, description }) })
        if (!r.ok) throw new Error(r.message || '创建知识库失败')
        // 新建的库 id 最新，会排在第一页；回到第 1 页并清空搜索，确保能立刻看到它
        setKbPage(1); setKbQuery('')
        setKbsAll(null)
        await loadKbs(1, '')
        void loadQuota()
        return r.knowledgeBase
      }, [loadKbs, loadQuota])

      // 编辑知识库（名称 / 描述）
      const editKb = useCallback(async (kb, payload) => {
        const r = await api('kbEdit', {
          method: 'POST',
          body: JSON.stringify({ id: kb.id, name: payload.name, description: payload.description }),
        })
        if (!r.ok) throw new Error(r.message || t('save') + '失败')
        setActiveKb((prev) => (prev && prev.id === kb.id ? { ...prev, ...payload } : prev))
        setKbsAll(null)
        await loadKbs(kbPage, kbQuery)
        return r.result
      }, [loadKbs, kbPage, kbQuery, t])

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
          setDocPage(1)
        }
        // 重拉当前页；若删空当前页，KbCards 的越界回退会把页码纠正到最后一个有效页
        setKbsAll(null)
        await loadKbs(kbPage, kbQuery)
        void loadQuota()
      }, [activeKb, kbPage, kbQuery, loadKbs, loadQuota])

      // 切换账号（重新绑定 / 解除绑定）后，旧账号的知识库、当前打开的库、文件列表、
      // 以及「语义搜索测试」的选库范围全部作废——否则检索会继续带上旧账号的库 ID。
      const resetAccountState = useCallback(() => {
        setKbs([])
        setKbsError('')
        setKbsTotal(0)
        setKbQuery('')
        setKbPage(1)
        setKbsAll(null)
        setKbsAllLoading(false)
        setActiveKb(null)
        setFolderStack([])
        setDocs({ total: 0, items: [] })
        setDocPage(1)
        setDocsError('')
        setTestScope([])
        writeScope([])
        setQuota(null)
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

      // 徽标三态：已绑定=绿（正常）、未绑定=灰（空闲，还没开始配）、需重新绑定=红（异常）
      // 「未绑定」不用红：红色是告警色，一打开面板就先看到一片红，等于天天喊狼来了
      const badgeTone = authIssue ? 'warn' : configured ? 'ok' : 'muted'
      const badgeText = authIssue ? t('badgeNeedRebind') : configured ? t('badgeBound') : t('badgeUnbound')

      return h('div', { style: { height: '100%', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, minHeight: 0 } },
        h('style', null, '@keyframes dsh-ucap-kb-spin{to{transform:rotate(360deg)}}'
            + '@keyframes dsh-ucap-kb-pulse{0%,100%{opacity:1}50%{opacity:.3}}'
            // 指标组：常态无描边的浅底块，hover 才微微加深——它是「弱交互入口」，
            // 不是按钮，所以不给描边、不给手型之外的按钮反馈。
            + '.dsh-ucap-kb-metrics{background:' + tint(C.text, 5) + ';transition:background .14s}'
            + '.dsh-ucap-kb-metrics:hover{background:' + tint(C.text, 8) + '}'
            + '.dsh-ucap-kb-metrics .dsh-ucap-kb-metrics-arrow{opacity:0;transition:opacity .14s}'
            + '.dsh-ucap-kb-metrics:hover .dsh-ucap-kb-metrics-arrow{opacity:.55}'
            + '.dsh-ucap-kb-metrics[aria-expanded="true"] .dsh-ucap-kb-metrics-arrow{opacity:.7}'),

        // 页头严格分三段，从左到右：① 标题 + 绑定状态（状态紧跟标题）
        // ② 只读指标（知识库/文件/容量/有效期）③ 操作（危险操作 + 次要导航）
        //
        // 改之前是「标题 … 指标 / 解除绑定 / 已绑定 / 了解更多」一路平铺：
        // 三个描边胶囊并列，视觉权重一样，用户看不出「已绑定」根本不能点，
        // 也分不清哪块是信息、哪块是操作。现在②③之间拉一条竖线隔开，语义边界一眼可见。
        h('div', {
          style: {
            display: 'flex', alignItems: 'center', gap: 12, padding: '13px 18px',
            borderBottom: '1px solid ' + C.border, flexWrap: 'wrap',
          },
        },
          h(BrandTile, { size: 32, radius: 9 }),
          // 标题 + 状态徽标贴在一起：徽标说明的是「这条记录当前处于什么状态」，
          // 挂到行尾会被当成又一个操作项
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 } },
            h('span', {
              style: { fontSize: 19, fontWeight: 600, color: C.text, whiteSpace: 'nowrap' },
            }, t('title')),
            h(StatusBadge, {
              tone: badgeTone,
              title: authIssue ? (authIssue.message || '') : undefined,
            }, badgeText),
          ),
          // 弹性空隙：把指标与操作整体推到右侧，窄屏换行时两者也仍然靠右
          h('span', { style: { flex: 1, minWidth: 8 } }),
          // 只读指标常驻页头，两个 tab 都可见，账号级数据
          configured ? h(QuotaMeter, { t, quota }) : null,
          // 操作区：竖线 + 危险操作 + 次要导航，永远固定在右端
          // marginLeft auto：窄屏换行后它单独占一行时也贴右，而不是掉到最左边
          h('div', { style: { display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, marginLeft: 'auto' } },
            // 未绑定时右侧只剩「了解更多」一个按钮，再画竖线就成了孤零零的一道杠
            configured
              ? h('span', {
                'aria-hidden': true,
                style: {
                  // 比分隔线深一档（border2 而不是 border）：这条线是「信息 / 操作」的分区边界，
                  // 和页头底部那条普通分隔线同一个灰度就会被当成装饰，扫一眼划不出边界
                  width: 1, height: 20, background: C.border2, flexShrink: 0,
                  marginLeft: 4, marginRight: 6,
                },
              })
              : null,
            // 危险操作：白底红字红边（二级危险按钮）。
            // 不用实心大红——破坏性动作不该在默认态就最抢眼，点到弹窗里再强调。
            configured
              ? h('button', {
                type: 'button',
                onClick: () => setConfirmUnbind(true),
                title: t('unbind'),
                onMouseEnter: (e) => {
                  e.currentTarget.style.background = tint(DANGER, 7)
                  e.currentTarget.style.borderColor = tint(DANGER, 45)
                },
                onMouseLeave: (e) => {
                  e.currentTarget.style.background = C.layer1
                  e.currentTarget.style.borderColor = tint(DANGER, 30)
                },
                style: {
                  display: 'inline-flex', alignItems: 'center', height: 30, padding: '0 13px',
                  borderRadius: 8, border: '1px solid ' + tint(DANGER, 30),
                  background: C.layer1, cursor: 'pointer',
                  color: DANGER, fontSize: 12.5, fontWeight: 500,
                  fontFamily: 'inherit', whiteSpace: 'nowrap',
                  transition: 'background .14s, border-color .14s',
                },
              }, t('unbind'))
              : null,
            // 「了解更多」：次要导航（ghost），永远在最右。
            // 直接打开插件管理页里本插件的详情页（那里本身就是 README 展示），
            // 不再在面板内弹窗。
            h('button', {
              type: 'button',
              onClick: () => {
                if (!PLUGIN_NAV) return
                // 优先打开本插件详情；宿主只提供 openList 时退回插件列表
                if (typeof PLUGIN_NAV.openBundle === 'function') PLUGIN_NAV.openBundle(NS)
                else if (typeof PLUGIN_NAV.openList === 'function') PLUGIN_NAV.openList()
              },
              title: t('learnMore'),
              onMouseEnter: (e) => { e.currentTarget.style.background = tint(ACCENT, 8) },
              onMouseLeave: (e) => { e.currentTarget.style.background = C.layer1 },
              style: {
                display: 'inline-flex', alignItems: 'center', gap: 6, height: 30, padding: '0 12px',
                borderRadius: 8, border: '1px solid ' + tint(ACCENT, 22),
                background: C.layer1, cursor: 'pointer',
                color: ACCENT, fontSize: 12.5, fontWeight: 500,
                fontFamily: 'inherit', whiteSpace: 'nowrap',
                transition: 'background .14s',
              },
            },
              h('span', { style: { display: 'inline-flex', flexShrink: 0 } }, iconFile(14)),
              t('learnMore')),
          ),
        ),

        // 解除绑定的二次确认：和「删除知识库」共用同一个弹窗。
        // 原来是在页头下面挤一条红底横幅，既会把下面的 tab 行整体推下去，
        // 又容易被当成一条普通提示扫过去——不可逆的操作不该长成提示条。
        h(ConfirmDialog, {
          open: confirmUnbind,
          t,
          title: t('unbindTitle'),
          message: t('unbindHint'),
          confirmText: t('unbindConfirm'),
          busyText: t('unbinding'),
          busy: unbinding,
          onCancel: () => setConfirmUnbind(false),
          onConfirm: () => { void unbind() },
        }),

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
                onDone: () => { setScreen('main'); void loadKbs(1, ''); void loadQuota() },
              })
              : h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
                // tab：知识库 / 语义搜索测试（通栏下划线）
                // 用「通栏细线 + 2.5px 下划线」，不用「白底描边块」：
                // 描边块在语义上是按钮，会把同组页签读成两个互不相干的控件。
                // 字号 17px 高于卡片标题（15px），才撑得起「板块标题」的分量；
                // 行高同步抬到 58px，否则文字会贴在下划线上。
                h('div', {
                  style: {
                    display: 'flex', alignItems: 'stretch', gap: 36, padding: '0 24px',
                    borderBottom: '1px solid ' + C.border, flexWrap: 'wrap',
                  },
                },
                  ...[['kb', t('tabKb')], ['test', t('tabTest')]].map(([key, text]) => {
                    const on = tab === key
                    return h('button', {
                      key,
                      type: 'button',
                      onClick: () => setTab(key),
                      style: {
                        // 按钮自带 UA 的 padding/border/背景，这里显式清掉，
                        // 只留下划线；marginBottom -1 让线压在通栏细线上
                        height: 58, marginBottom: -1, padding: 0, background: 'none',
                        border: 'none', borderBottom: '2.5px solid ' + (on ? C.text : 'transparent'),
                        cursor: 'pointer', fontFamily: 'inherit', whiteSpace: 'nowrap',
                        fontSize: 17, fontWeight: on ? 500 : 400, color: on ? C.text : C.dim,
                        letterSpacing: 0.2, transition: 'color .14s, border-color .14s',
                      },
                      // 未选中项悬停转为主色，给出「能点」的反馈
                      onMouseEnter: (e) => { if (!on) e.currentTarget.style.color = C.text },
                      onMouseLeave: (e) => { if (!on) e.currentTarget.style.color = C.dim },
                    }, text)
                  }),
                ),

                tab === 'kb'
                  ? (activeKb
                    ? h('div', { style: { flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 } },
                      // 库详情：圆形返回 + 库名（可编辑）+ 创建于，下面是文件表格。
                      // 返回不再是独立一行按钮——它和库名同一行，视觉上就是「回到上一层的库名」
                      h('div', { style: { padding: '16px 24px 8px' } },
                        h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, flexWrap: 'wrap' } },
                          h('button', {
                            type: 'button',
                            title: t('backToKb'),
                            'aria-label': t('backToKb'),
                            style: {
                              width: 30, height: 30, flexShrink: 0, borderRadius: '50%', cursor: 'pointer',
                              border: '1px solid ' + C.border, background: C.layer1, color: C.text,
                              fontFamily: 'inherit', display: 'inline-flex', alignItems: 'center',
                              justifyContent: 'center',
                              // 浅投影让它在白底上「浮」起来，和设计稿的圆形返回一致
                              boxShadow: '0 1px 3px rgba(20,26,40,0.08), 0 4px 10px rgba(20,26,40,0.06)',
                            },
                            onClick: () => { setActiveKb(null); setFolderStack([]) },
                          }, iconSvg([{ d: 'M14.5 6.5L9 12l5.5 5.5' }], 15)),
                          h('div', {
                            style: {
                              fontSize: 17, fontWeight: 500, color: C.text, minWidth: 0, maxWidth: 320,
                              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            },
                            title: activeKb.name,
                          }, activeKb.name),
                          activeKb.isOwner !== false && activeKb.editable !== false
                            ? h(IconBtn, { title: t('editKb'), onClick: () => setEditingKb(activeKb), children: iconPencil() })
                            : null,
                          h('span', { style: { flex: 1, minWidth: 8 } }),
                          activeKb.createTime
                            ? h('span', { style: { fontSize: 11.5, color: C.dim, whiteSpace: 'nowrap' } },
                              t('createdAtPrefix') + ' ' + fullTime(activeKb.createTime))
                            : null,
                        ),
                      ),
                      h(FileList, {
                        t, kbId: activeKb.id, folderId,
                        items: docs.items, total: docs.total, loading: docsLoading,
                        loadError: docsError,
                        filter: docFilter,
                        // 改筛选/状态后回到第 1 页，避免停在越界页码上
                        onFilter: (v) => { setDocFilter(v); setDocPage(1); void loadDocs(activeKb.id, folderId, v, statusFilter, 1) },
                        onStatus: (v) => { setStatusFilter(v); setDocPage(1); void loadDocs(activeKb.id, folderId, docFilter, v, 1) },
                        status: statusFilter,
                        // 服务端分页：page/pageSize 驱动底部 Pager，onPageChange 触发翻页请求
                        page: docPage,
                        pageSize: (CLIENT_CONFIG && CLIENT_CONFIG.paging && CLIENT_CONFIG.paging.docPageSize) || 10,
                        onPageChange: onDocPageChange,
                        onRefresh: reload,
                        path: folderStack,
                        onNavigate: navigateTo,
                        onOpenFolder: openFolder,
                        onDeleted,
                        onUploaded,
                        onQuotaRefresh: loadQuota,
                        onFolderCreated: reload,
                        onMoved: reload,
                        onAuthIssue: noteAuth,
                      }),
                    )
                    : h(KbCards, {
                      t,
                      quota,
                      knowledgeBases: kbs,
                      // 服务端分页：总数/页码/每页条数都由父级维护
                      total: kbsTotal,
                      page: kbPage,
                      pageSize: (CLIENT_CONFIG && CLIENT_CONFIG.paging && CLIENT_CONFIG.paging.kbPageSize) || 11,
                      query: kbQuery,
                      onQueryChange: (q) => { setKbQuery(q); setKbPage(1); void loadKbs(1, q) },
                      onPageChange: (p) => { setKbPage(p); void loadKbs(p, kbQuery) },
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
                    // 选库弹窗需要完整列表；加载完成前先用当前页兜底
                    knowledgeBases: kbsAll || kbs,
                    loadingKbs: kbsAllLoading,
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
    // 「了解更多」直达插件管理页的详情：由 plugin-manager 提供的跨插件导航服务。
    // 旧宿主没有该服务时为 null，按钮退化为无操作。
    let PLUGIN_NAV = null
    // 只注册一次字典，之后所有组件共用同一个 t（重复 register 会撞车）
    let T = (key) => ZH[key] || key

    return {
      inject: ['slots'],
      apply(ctx) {
        CTX = ctx
        T = makeT(ctx)
        // 可选依赖：拿到 pluginNavigation 后，「了解更多」直接打开本插件的详情页
        ctx.inject(['pluginNavigation'], (scope) => {
          PLUGIN_NAV = scope.pluginNavigation
          scope.effect(() => () => {
            if (PLUGIN_NAV === scope.pluginNavigation) PLUGIN_NAV = null
          })
        })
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