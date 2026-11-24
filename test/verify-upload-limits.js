/**
 * 上传类型白名单与分类型大小上限（离线）：
 *   PDF / DOC / DOCX          150 MB
 *   Markdown / TXT / XLS / XLSX 10 MB
 *   其它类型一律拒绝
 *
 * 用法：node test/verify-upload-limits.js
 */

// 回归用例打的是真实客户端链路：显式关掉本地模拟后端（见 lib/mock.js）
process.env.UCAP_KB_MOCK = '0'

const ucapKb = require('../lib/ucap-kb-api')

let pass = 0
let fail = 0
function check(ok, label, extra) {
  if (ok) { pass++; console.log('  PASS ' + label + (extra === undefined ? '' : ' — ' + extra)) }
  else { fail++; console.log('  FAIL ' + label + (extra === undefined ? '' : ' — ' + extra)) }
}

const MB = 1024 * 1024
const LIMIT_150 = 150 * MB
const LIMIT_10 = 10 * MB

function run(name, size) {
  return ucapKb.checkUploadFile(name, size)
}

console.log('=== 1) 允许的类型与上限 ===')
for (const ext of ['pdf', 'doc', 'docx']) {
  const r = run('a.' + ext, LIMIT_150)
  check(r.ok === true && r.limit === LIMIT_150, ext + ' 150MB 允许', JSON.stringify(r))
}
for (const ext of ['md', 'txt', 'xls', 'xlsx']) {
  const r = run('a.' + ext, LIMIT_10)
  check(r.ok === true && r.limit === LIMIT_10, ext + ' 10MB 允许', JSON.stringify(r))
}

console.log('\n=== 2) 超过上限要拒绝 ===')
const over150 = run('a.pdf', LIMIT_150 + 1)
check(over150.ok === false && over150.code === 'too_large', 'pdf 超过 150MB → too_large', JSON.stringify(over150))
const over10 = run('a.xlsx', LIMIT_10 + 1)
check(over10.ok === false && over10.code === 'too_large', 'xlsx 超过 10MB → too_large', JSON.stringify(over10))
check(/150 MB/.test(over150.message || ''), '错误文案带 150 MB', over150.message)
check(/10(\.0)? MB/.test(over10.message || ''), '错误文案带 10 MB', over10.message)

console.log('\n=== 3) 不在白名单的类型一律拒绝 ===')
for (const name of ['a.zip', 'a.ppt', 'a.pptx', 'a.png', 'a.jpg', 'a.csv', 'a.svg', 'a.mp4', 'a.bin', 'noext', 'a.']) {
  const r = run(name, 1)
  check(r.ok === false && r.code === 'unsupported_type', name + ' → unsupported_type', JSON.stringify(r))
}

console.log('\n=== 4) 扩展名大小写不敏感 ===')
for (const name of ['A.PDF', 'B.DocX', 'C.MD', 'D.TXT', 'E.XlSx']) {
  const r = run(name, 1)
  check(r.ok === true, name + ' 识别为允许类型', JSON.stringify(r))
}

console.log('\n=== 5) 大小未知时只校验类型 ===')
const unknownSize = run('a.pdf', null)
check(unknownSize.ok === true, 'size 为 null 时按类型放行', JSON.stringify(unknownSize))

console.log('\n=== 6) 配置键写成大写也要兼容 ===')
const upperCfg = {
  allowedExtensions: ['PDF', 'TXT'],
  sizeLimits: { PDF: 100, TXT: 10 },
}
const upperOk = ucapKb.checkUploadFile('a.TXT', 10, upperCfg)
check(upperOk.ok === true, '大写配置下 .TXT 允许', JSON.stringify(upperOk))
const upperBig = ucapKb.checkUploadFile('a.PDF', 101, upperCfg)
check(upperBig.ok === false && upperBig.code === 'too_large', '大写 PDF 限额键仍然生效', JSON.stringify(upperBig))

console.log('\n结果：' + pass + ' PASS / ' + fail + ' FAIL')
if (fail) process.exitCode = 1