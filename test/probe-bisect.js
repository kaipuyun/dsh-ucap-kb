/**
 * 探针：把每个库分别混进「基线 N 库」里，看分片数量怎么变。
 * 现在平台不会因为个别库坏掉就让整批返回空，这个脚本用来确认这一点 / 定位异动。
 *
 * 用法：UCAP_KB_TOKEN=xxx node test/probe-bisect.js
 */
const ucapKb = require('../lib/ucap-kb-api')

const BASE = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
const TOKEN = process.env.UCAP_KB_TOKEN || ''

const CORE12 = [
  '2122167041704177666', '2122167007403159553', '2122166989606727682',
  '2122166972024205314', '2122166951711191041', '2122166934950752258',
  '2122166914394468353', '2122166888029073409', '2122166866390659073',
  '2122152631468142593', '1859203113333944321', '1859193360205606913',
]
const EXTRA = [
  ['新冠知识库', '2085265288010518530'],
  ['123', '2019218618395500546'],
  ['集智未来', '1924665024678313986'],
]

async function probe(client, label, ids) {
  const t0 = Date.now()
  try {
    const r = await client.searchKnowledge({ knowledgeBaseIds: ids, query: '冠盛需求有哪些' })
    const files = [...new Set(r.chunks.map((c) => c.fileName))]
    console.log(`${label} (库数=${r.knowledgeBases.length}) → 分片=${r.chunks.length} 文件=${files.length} 用时=${Date.now() - t0}ms`)
  } catch (e) {
    console.log(`${label} → 失败 ${e.code}: ${e.message}`)
  }
}

async function main() {
  if (!TOKEN) { console.error('需要 UCAP_KB_TOKEN'); process.exit(1) }
  const client = ucapKb.createClient({ baseUrl: BASE, token: TOKEN })

  await probe(client, '基线 12 库        ', CORE12)
  for (const [name, id] of EXTRA) {
    await probe(client, `12 + ${name.padEnd(8)}`, [...CORE12, id])
  }
  console.log('--- 单独查每个额外库 ---')
  for (const [name, id] of EXTRA) {
    await probe(client, `单独 ${name.padEnd(8)}`, [id])
  }
  console.log('--- 全量 ---')
  const all = CORE12.concat(EXTRA.map(([, id]) => id))
  await probe(client, '全部 15 库       ', all)
  await probe(client, '全量 + 1 个不存在的库', [...all, '999999999999999999'])
}

main().then(() => process.exit(0)).catch((e) => { console.error('探针失败:', e); process.exit(1) })