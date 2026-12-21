import { createHash } from 'node:crypto'

// 这段代码内联到生产首页。先预加载模块，再选一个地址执行，避免超时后两份游戏同时启动。
function boot(entry, style) {
  function load(asset, rel) {
    return new Promise(resolve => {
      const link = document.createElement('link')
      if (rel === 'modulepreload' && !link.relList.supports(rel)) return resolve(asset.path)
      if (rel === 'stylesheet') link.setAttribute('blocking', 'render')
      link.rel = rel
      link.crossOrigin = 'anonymous'
      link.integrity = asset.integrity
      link.href = asset.url
      const timer = setTimeout(fallback, 5000)
      function fallback() {
        clearTimeout(timer)
        if (rel === 'stylesheet') {
          link.onerror = () => resolve(asset.path)
          link.href = asset.path
        } else {
          link.onerror = null
          link.remove()
          resolve(asset.path)
        }
      }
      link.onerror = fallback
      link.onload = () => {
        clearTimeout(timer)
        resolve(link.href)
      }
      document.head.append(link)
    })
  }
  const assets = Promise.all([load(entry, 'modulepreload'), load(style, 'stylesheet')])
  document.addEventListener('DOMContentLoaded', async () => {
    const [src] = await assets
    const script = document.createElement('script')
    script.type = 'module'
    script.crossOrigin = 'anonymous'
    script.integrity = entry.integrity
    script.src = src
    document.head.append(script)
  }, { once: true })
}

export function useAssetOrigin(files, value) {
  const origin = value?.trim()
  if (!origin) return
  const url = URL.parse(origin)
  if (!url || !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d+)?\/?$/i.test(origin)) {
    throw new Error('NIGHT_HUNT_ASSET_ORIGIN 必须是 HTTPS CDN 根地址，例如 https://cdn.example.com')
  }
  const page = files.get('/index.html')
  const html = page.body.toString()
  const script = html.match(/<script type="module"[^>]* src="(\/assets\/[\w-]+\.js)"[^>]*><\/script>/)
  const style = html.match(/<link rel="stylesheet"[^>]* href="(\/assets\/[\w-]+\.css)"[^>]*>/)
  if (!files.get(script?.[1])?.hashed || !files.get(style?.[1])?.hashed) return
  function asset(path) {
    const integrity = 'sha384-' + createHash('sha384').update(files.get(path).body).digest('base64')
    return { path, url: url.origin + path, integrity }
  }
  const args = [script[1], style[1]].map(path => JSON.stringify(asset(path)))
  page.body = Buffer.from(html.replace(style[0], '').replace(script[0], `<script>(${boot})(${args.join(',')})</script>`))
}
