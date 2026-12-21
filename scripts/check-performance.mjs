import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'

const dist = process.argv[2] ?? fileURLToPath(new URL('../dist/', import.meta.url))
const read = file => readFileSync(join(dist, file))
const budgets = { JS: 24, CSS: 10 }

// 只统计 HTML 首次请求的资源。跳过内联脚本中的模板字符串，避免把运行时生成的标签算进首屏。
function resources(file) {
  const html = read(file).toString()
  const assets = { JS: new Set(), CSS: new Set() }
  if (file === 'standalone.html') {
    // 仅内联入口仍可能遗漏 Vite 分包后的静态或动态导入。
    const chunk = html.match(/(?:\bimport\s*(?:\(\s*)?|\bfrom\s*|@import\s*(?:url\(\s*)?)["'`]([^"'`\s]+\.(?:m?js|css)(?:\?[^"'`\s]*)?)["'`]/)
    if (chunk) throw new Error(file + ' 仍依赖 ' + chunk[1])
  }
  const tags = /<!--[\s\S]*?-->|<script\b([^>]*)>[\s\S]*?<\/script\s*>|<link\b([^>]*)>/gi
  for (const [, script, link] of html.matchAll(tags)) {
    if (script === undefined && link === undefined) continue
    const attrs = {}
    for (const [, key, double, single, bare] of (script ?? link).matchAll(/\s([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))
      attrs[key.toLowerCase()] = double ?? single ?? bare
    const rel = attrs.rel?.toLowerCase().split(/\s+/) ?? []
    const preload = rel.includes('preload') && attrs.as?.toLowerCase()
    const js = script !== undefined || rel.includes('modulepreload') || preload === 'script'
    if (!js && !rel.includes('stylesheet') && preload !== 'style') continue
    const ref = script !== undefined ? attrs.src : attrs.href
    if (!ref || ref.startsWith('data:')) continue
    const url = new URL(ref, 'https://build.invalid/')
    if (url.origin !== 'https://build.invalid') throw new Error(file + ' 含外部资源 ' + ref)
    assets[js ? 'JS' : 'CSS'].add(url.pathname.slice(1))
  }
  return assets
}

try {
  const page = resources('index.html')
  const offline = resources('standalone.html')
  for (const [kind, limit] of Object.entries(budgets)) {
    const files = page[kind]
    if (!files.size) throw new Error('index.html 缺少 ' + kind + ' 资源')
    // 与 server/production.mjs 一致，每个响应独立进行质量 10 的 Brotli 压缩。
    let bytes = 0
    for (const file of files)
      bytes += brotliCompressSync(read(file), { params: { [constants.BROTLI_PARAM_QUALITY]: 10 } }).length
    const over = bytes > limit * 1024
    console.log(`首屏 ${kind}  ${files.size} 个文件  Brotli ${bytes} B / ${limit} KiB` + (over ? '  超出预算' : ''))
    if (over) process.exitCode = 1
  }
  const external = [...offline.JS, ...offline.CSS]
  if (external.length) throw new Error('standalone.html 仍依赖 ' + external.join('、'))
  console.log('standalone.html  无外链脚本或样式')
} catch (error) {
  console.error(error.code === 'ENOENT' ? '缺少构建产物 ' + error.path + '，请先运行 npm run build' : error.message)
  process.exitCode = 1
}
