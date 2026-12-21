import { createHash } from 'node:crypto'

const workerPath = '/night-assets.js'

// 与 HTML 一同发布。首次访问最多等待 1.2 秒，浏览器不支持或注册失败时直接加载同源文件。
function boot(worker, version, entry, style, preloads) {
  async function enable() {
    const sw = navigator.serviceWorker
    if (!sw) return
    sw.addEventListener('message', event => {
      if (event.data === version) event.ports[0]?.postMessage(true)
    })
    sw.startMessages?.()
    const url = new URL(worker, location.href).href
    if (sw.controller?.scriptURL === url) return
    await sw.register(worker, { updateViaCache: 'none' })
    if (sw.controller?.scriptURL !== url) {
      await new Promise(resolve => sw.addEventListener('controllerchange', resolve, { once: true }))
    }
  }
  function link(rel, asset) {
    const node = document.createElement('link')
    node.rel = rel
    node.crossOrigin = 'anonymous'
    node.integrity = asset.integrity
    node.href = asset.path
    return node
  }
  const ready = Promise.race([
    enable().catch(() => {}),
    new Promise(resolve => setTimeout(resolve, 1200)),
  ])
  const loaded = ready.then(() => new Promise(resolve => {
    const css = link('stylesheet', style)
    css.onload = css.onerror = resolve
    document.head.append(css)
    for (const asset of [entry, ...preloads]) document.head.append(link('modulepreload', asset))
  }))
  document.addEventListener('DOMContentLoaded', async () => {
    await loaded
    const script = document.createElement('script')
    script.type = 'module'
    script.crossOrigin = 'anonymous'
    script.integrity = entry.integrity
    script.src = entry.path
    document.head.append(script)
  }, { once: true })
}

// 独立的同源 Service Worker。只代理本次构建的脚本和样式，不缓存 HTML、房间或 API。
function accelerate(origin, version, manifest) {
  self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
  self.addEventListener('activate', event => event.waitUntil(self.clients.claim()))

  // 每个页面首次请求时确认版本。已停用 CDN 的页面即使暂时仍由旧 worker 控制，也只会直连。
  const pages = new Map()
  async function enabled(id) {
    const page = await self.clients.get(id)
    if (!page) return false
    return new Promise(resolve => {
      const { port1, port2 } = new MessageChannel()
      const timer = setTimeout(() => finish(false), 250)
      function finish(value) {
        clearTimeout(timer)
        port1.close()
        resolve(value)
      }
      port1.onmessage = event => finish(event.data === true)
      page.postMessage(version, [port2])
    })
  }

  let retryAt = 0
  async function load(request, path, allowed) {
    if (!await allowed) return fetch(request)
    const integrity = manifest[path]
    if (Date.now() < retryAt) return fetch(request, { integrity })
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 5000)
    try {
      const response = await fetch(origin + path, {
        signal: controller.signal, mode: 'cors', credentials: 'omit',
        referrerPolicy: 'no-referrer', redirect: 'error', integrity,
      })
      if (!response.ok) throw new Error()
      // 不沿用 CDN 的 Response.url，保证 Vite 的后续相对 import 继续通过同源白名单。
      const body = await response.arrayBuffer()
      return new Response(body, { headers: {
        'Content-Type': path.endsWith('.js') ? 'text/javascript' : 'text/css',
        'X-Content-Type-Options': 'nosniff',
      } })
    } catch {
      // 多层动态依赖按需加载。CDN 超时后暂时直连，避免每一层都重新等待五秒。
      if (controller.signal.aborted) retryAt = Date.now() + 30000
      return fetch(request, { integrity })
    } finally {
      clearTimeout(timer)
    }
  }

  self.addEventListener('fetch', event => {
    const { request, clientId } = event
    if (!clientId || request.method !== 'GET' || !['script', 'style'].includes(request.destination) ||
        !('integrity' in request) || request.headers.has('Range')) return
    const url = new URL(request.url)
    if (url.origin !== self.location.origin || url.search || !Object.hasOwn(manifest, url.pathname)) return
    if (!pages.has(clientId)) {
      if (pages.size >= 64) pages.delete(pages.keys().next().value)
      pages.set(clientId, enabled(clientId).catch(() => false))
    }
    event.respondWith(load(request, url.pathname, pages.get(clientId)))
  })
}

// 移除配置或回滚到不符合构建约定的版本时，让浏览器更新检查撤销已有注册。
function disable() {
  self.addEventListener('install', event => event.waitUntil(self.skipWaiting()))
  self.addEventListener('activate', event => event.waitUntil(self.registration.unregister()))
}

export function useAssetOrigin(files, value) {
  const worker = { type: 'text/javascript; charset=utf-8', cache: 'no-store', body: Buffer.from('(' + disable + ')()') }
  files.set(workerPath, worker)
  const origin = value?.trim()
  if (!origin) return
  const url = URL.parse(origin)
  if (!url || !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*(?::\d+)?\/?$/i.test(origin)) {
    throw new Error('NIGHT_HUNT_ASSET_ORIGIN 必须是 HTTPS CDN 根地址，例如 https://cdn.example.com')
  }
  const page = files.get('/index.html')
  let html = page.body.toString()
  const script = html.match(/<script type="module"[^>]* src="(\/assets\/[\w.-]+\.js)"[^>]*><\/script>/)
  const style = html.match(/<link rel="stylesheet"[^>]* href="(\/assets\/[\w.-]+\.css)"[^>]*>/)
  const preloads = [...html.matchAll(/<link rel="modulepreload"[^>]* href="(\/assets\/[\w.-]+\.js)"[^>]*>/g)]
  if (![script, style, ...preloads].every(match => files.get(match?.[1])?.hashed)) return
  const manifest = {}
  for (const [path, file] of files) {
    if (file.hashed) manifest[path] = 'sha384-' + createHash('sha384').update(file.body).digest('base64')
  }
  const data = JSON.stringify(manifest, Object.keys(manifest).sort())
  const version = createHash('sha256').update(String(accelerate)).update(url.origin).update(data).digest('hex').slice(0, 20)
  worker.body = Buffer.from(`(${accelerate})(${JSON.stringify(url.origin)},"${version}",${data})`)
  const asset = ([,path]) => ({ path, integrity: manifest[path] })
  const args = [workerPath + '?v=' + version, version, asset(script), asset(style), preloads.map(asset)]
  for (const [tag] of preloads) html = html.replace(tag, '')
  const connect = `<link rel="preconnect" crossorigin href="${url.origin}">`
  const start = `<script>(${boot})(...${JSON.stringify(args)})</script>`
  page.body = Buffer.from(html.replace(style[0], '').replace(script[0], connect + start))
}
