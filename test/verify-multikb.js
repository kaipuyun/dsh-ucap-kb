/**
 * 验证多库检索：一次整批传，个别库不存在/有问题不影响其他库返回。
 *
 * 覆盖：
 *   1. 1 / 10 / 15 库都能拿到分片
 *   2. 「2 个正常库 + 1 个不存在的库」仍返回分片（不存在的被跳过并记录）
 *   3. 分片按 pointId 去重
 *   4. 返回值里不再有 degraded / isolation / warnings 这些降级字段
 *
 * 用法：UCAP_KB_TOKEN=xxx node test/verify-multikb.js
 */
const { createClient } = require('../lib/ucap-kb-api')

const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
const TOKEN = process.env.UCAP_KB_TOKEN || ''

const IDS15 = [
  '2122167041704177666', '2122167007403159553', '2122166989606727682',
  '2122166972024205314', '2122166951711191041', '2122166934950752258',
  '2122166914394468353', '2122166888029073409', '2122166866390659073',
  '2122152631468142593', '1859203113333944321', '1859193360205606913',
  '2085265288010518530', '2019218618395500546', '1924665024678313986',
]

let failures = 0
function check(label, cond, detail) {
  console.log((cond ? '  PASS ' : '  FAIL ') + label + (detail ? ' — ' + detail : ''))
  if (!cond) failures++
}

async function main() {
  if (!TOKEN) throw new Error('需要 UCAP_KB_TOKEN 环境变量')
  const client = createClient({ baseUrl: BASE, getToken: () => TOKEN })

  try {
    await client.listKnowledgeBases({ pageNo: 1, pageSize: 1 })
  } catch (e) {
    if (e && (e.code === 'auth_expired' || e.code === 'auth_invalid' || e.code === 'auth')) {
      console.log('\n跳过：UCAP_KB_TOKEN 已失效（' + String(e.message).slice(0, 60) + '…）')
      console.log('请重新登录开普云助手，更新 UCAP_KB_TOKEN 后重跑。')
      process.exit(0)
    }
    throw e
  }

  for (const n of [1, 10, 15]) {
    const t0 = Date.now()
    const r = await client.searchKnowledge({ knowledgeBaseIds: IDS15.slice(0, n), query: '冠盛需求有哪些' })
    const files = [...new Set(r.chunks.map((c) => c.fileName))]
    check(n + ' 库能拿到分片', r.chunks.length > 0,
      '分片=' + r.chunks.length + ' 库数=' + r.knowledgeBases.length + ' 文件=' + files.length + ' 用时=' + (Date.now() - t0) + 'ms')
    const ids = r.chunks.map((c) => c.pointId).filter(Boolean)
    check(n + ' 库 pointId 无重复', new Set(ids).size === ids.length, ids.length + '/' + new Set(ids).size)
    if (n === 15) {
      check('没有降级字段', !('degraded' in r) && !('isolation' in r) && !('warnings' in r),
        Object.keys(r).join(','))
    }
  }

  console.log('')
  const good = await client.searchKnowledge({ knowledgeBaseIds: [IDS15[0], IDS15[1]], query: '冠盛需求有哪些' })
  const bad = await client.searchKnowledge({
    knowledgeBaseIds: [IDS15[0], '999999999999999999', IDS15[1]],
    query: '冠盛需求有哪些',
  })
  check('1 个坏库不影响其他库', bad.chunks.length > 0,
    '2好=' + good.chunks.length + ' 片 / 2好+1坏=' + bad.chunks.length + ' 片')
  check('坏库 id 被跳过并记录', Array.isArray(bad.skippedKnowledgeBaseIds)
    && bad.skippedKnowledgeBaseIds.includes('999999999999999999'),
    JSON.stringify(bad.skippedKnowledgeBaseIds))

  console.log('\n结果：' + (failures === 0 ? '全部 PASS' : failures + ' 项 FAIL'))
  process.exit(failures === 0 ? 0 : 1)
}

main().catch((e) => { console.error('FAILED:', e); process.exit(1) })