const { createClient } = require('../lib/ucap-kb-api')

const token = process.env.UCAP_KB_TOKEN
const client = createClient({
  baseUrl: process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api',
  getToken: () => token,
})

async function main() {
  const kbs = await client.listKnowledgeBases({ pageNo: 1, pageSize: 5 })
  console.log('KB total:', kbs.total)
  for (const kb of kbs.knowledgeBases) console.log(' ', kb.id, kb.name)

  const target = kbs.knowledgeBases.find((k) => k.name === '新冠知识库') || kbs.knowledgeBases[0]
  const docs = await client.listKnowledgeBaseDocs({ kbId: target.id, pageNo: 1, pageSize: 3 })
  console.log('\nDocs of', target.name, 'total=', docs.total)
  for (const d of docs.items) console.log(' ', d.id, d.name, 'folder=', d.isFolder, 'status=', d.status)

  const one = await client.getKnowledgeBase(target.id)
  console.log('\nqueryById =>', one && one.id, one && one.name)

  const s = await client.searchKnowledge({
    knowledgeBaseId: target.id,
    query: '知识库里讲了什么？',
  })
  console.log('\nsearch chunks=', s.chunks.length, 'textLen=', s.text.length)
  for (const c of s.chunks.slice(0, 2)) console.log(' -', c.fileName, '|', c.text.slice(0, 80).replace(/\s+/g, ' '))
}

main().catch((e) => {
  console.error('FAILED:', e.code, e.message)
  process.exitCode = 1
})