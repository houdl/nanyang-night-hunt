// 单文件预览可以在没有本地 HTTP 服务的电脑上打开。
import { readFile, writeFile } from 'node:fs/promises'

const file = path => readFile(new URL('../dist/' + path, import.meta.url), 'utf8')
const page = await file('index.html')
const [script, jsPath] = page.match(/<script [^>]*src="\/([^"]+)"[^>]*><\/script>/)
const [style, cssPath] = page.match(/<link rel="stylesheet" [^>]*href="\/([^"]+)"[^>]*>/)
const js = (await file(jsPath)).replaceAll('</script', '<\\/script')
const css = await file(cssPath)
const svg = Buffer.from(await file('emblem.svg')).toString('base64')
const html = page.replaceAll('/emblem.svg', 'data:image/svg+xml;base64,' + svg)
  .replace(style, () => '<style>' + css + '</style>')
  .replace(script, () => '<script type="module">' + js + '</script>')
await writeFile(new URL('../dist/standalone.html', import.meta.url), html)
