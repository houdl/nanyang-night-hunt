// 离线包不能从 file:// 请求分块。独立打包到内存，不覆盖线上按需加载的文件。
import { readFile, writeFile } from 'node:fs/promises'
import { build } from 'vite'

const result=await build({
  configFile:false,logLevel:'error',
  build:{write:false,cssCodeSplit:false,rolldownOptions:{output:{codeSplitting:false}}},
})
const {output}=Array.isArray(result)?result[0]:result
const page=output.find(file=>file.fileName==='index.html').source
const scripts=output.filter(file=>file.type==='chunk')
if(scripts.length!==1)throw new Error('离线包必须只有一个脚本')
const js=scripts[0].code.replaceAll('</script','<\\/script')
const css=output.find(file=>file.fileName.endsWith('.css')).source
const svg=await readFile(new URL('../public/emblem.svg',import.meta.url),'base64')
const html=page.replaceAll('/emblem.svg','data:image/svg+xml;base64,'+svg)
  .replace(/<link rel="stylesheet" [^>]*>/,()=>'<style>'+css+'</style>')
  .replace(/<script [^>]*src="[^"]+"[^>]*><\/script>/,()=>'<script type="module">'+js+'</script>')
await writeFile(new URL('../dist/standalone.html',import.meta.url),html)
