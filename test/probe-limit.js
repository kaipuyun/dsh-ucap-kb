/**
 * 边界探针：多库检索在 1..N 个库时的分片数量与耗时。
 * 用法：UCAP_KB_TOKEN=xxx node test/probe-limit.js
 */
const ucapKb = require('../lib/ucap-kb-api')

const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
const TOKEN = process.env.UCAP_KB_TOKEN || ''

const IDS = [
  '2122167041704177666', '2122167007403159553', '2122166989606727682',
  '2122166972024205314', '2122166951711191041', '2122166934950752258',
  '2122166914394468353', '2122166888029073409', '2122166866390659073',
  '2122152631468142593', '1859203113333944321', '1859193360205606913',
  '2085265288010518530', '2019218618395500546', '1924665024678313986',
]

async function main() {
  if (!TOKEN) { console.error('需要 UCAP_KB_TOKEN'); process.exit(1) }
  const client = ucapKb.createClient({ baseUrl: BASE, token: TOKEN })

  const counts = [1, 2, 3, 5, 8, 10, 11, 12, 13, 14, 15].filter((n) => n <= IDS.length)
  for (const n of counts) {
    const t0 = Date.now()
    try {
      const r = await client.searchKnowledge({ knowledgeBaseIds: IDS.slice(0, n), query: '冠盛需求有哪些' })
      console.log(`库=${n} → 分片=${r.chunks.length} 库数=${r.knowledgeBases.length} 用时=${Date.now() - t0}ms`)
    } catch (e) {
      console.log(`库=${n} → 失败 ${e.code}: ${e.message}`)
    }
  }
}

main().then(() => process.exit(0)).catch((e) => { console.error('探针失败:', e); process.exit(1) })