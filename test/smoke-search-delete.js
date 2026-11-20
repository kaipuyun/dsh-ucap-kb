const { createClient, rawRequest } = require('../lib/ucap-kb-api')

const token = process.env.UCAP_KB_TOKEN
const base = process.env.UCAP_KB_BASE || 'https://ai.ucap.com.cn/ai-app-assistant/api'
const client = createClient({ baseUrl: base, getToken: () => token })

async function main() {
  // 1) 检索：用已建好向量索引的知识库
  const kbs = await client.listKnowledgeBases({ pageNo: 1, pageSize: 200 })
  const indexed = kbs.knowledgeBases.find((k) => k.name === '新冠知识库')
  console.log('=== 检索', indexed.name, indexed.id)
  const s = await client.searchKnowledge({ knowledgeBaseId: indexed.id, query: '新冠肺炎有哪些症状？' })
  console.log('chunks=', s.chunks.length, 'textLen=', s.text.length)
  for (const c of s.chunks.slice(0, 3)) {
    console.log(' -', c.fileName, '|', c.text.slice(0, 70).replace(/\s+/g, ' '))
  }

  // 2) 删除：先建一个临时文件夹，再删掉（自清理，不碰用户数据）
  const kb = kbs.knowledgeBases.find((k) => k.name === '多库测试-10')
  console.log('\n=== 删除往返测试 in', kb.name)
  const created = await rawRequest(base, '/api/v1/kbdoc/add?kbId=' + kb.id, {
    method: 'POST',
    headers: { 'x-api-key': token },
    body: JSON.stringify({ name: 'dsh-ucap-kb-selftest', type: 1, parentId: '0' }),
  })
  const addRes = JSON.parse(created.text)
  console.log('add =>', addRes.success, addRes.message)

  const docs = await client.listKnowledgeBaseDocs({ kbId: kb.id, pageNo: 1, pageSize: 200 })
  const folder = docs.items.find((d) => d.name === 'dsh-ucap-kb-selftest')
  console.log('created folder found:', !!folder, folder && folder.id)
  if (!folder) throw new Error('临时文件夹没建出来，跳过删除测试')

  const del = await client.deleteDoc(folder.id)
  console.log('delete =>', JSON.stringify(del).slice(0, 200))

  const after = await client.listKnowledgeBaseDocs({ kbId: kb.id, pageNo: 1, pageSize: 200 })
  console.log('still there:', after.items.some((d) => d.id === folder.id))
}

main().catch((e) => { console.error('FAILED:', e.code, e.message); process.exitCode = 1 })