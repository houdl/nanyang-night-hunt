import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { duplexPair } from 'node:stream'
import { buffer } from 'node:stream/consumers'
import { brotliDecompressSync } from 'node:zlib'
import { test } from 'node:test'
import { runInNewContext } from 'node:vm'
import { WebSocket } from 'ws'
import { createProductionServer } from '../server/production.mjs'

const host = 'hunt.example.com'
const origin = 'https://' + host
const html = `<title>夜狩</title>
<link rel="icon" href="/emblem.svg">
<script type="module" crossorigin src="/assets/index-abc123.js"></script>
<link rel="stylesheet" crossorigin href="/assets/index-D9k_lsC2.css">`

function service(t, env, page = html) {
  const root = mkdtempSync(join(tmpdir(), 'night-hunt-web-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dist = join(root, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(root, 'private.js'), 'private')
  writeFileSync(join(dist, 'index.html'), page)
  writeFileSync(join(dist, 'emblem.svg'), '<svg/>')
  writeFileSync(join(dist, 'assets/index-abc123.js'), 'start()')
  writeFileSync(join(dist, 'assets/index-D9k_lsC2.css'), 'body{}')
  writeFileSync(join(dist, 'assets/preview-fgH123.js'), 'import("./hunt-fed654.js")')
  writeFileSync(join(dist, 'assets/hunt-fed654.js'), 'play()')
  writeFileSync(join(dist, 'assets/hunt-123abc.css'), 'main{}')
  writeFileSync(join(dist, 'assets/three.core-Ez5T809e.js'), 'core()')
  writeFileSync(join(dist, 'assets/three.module-BlUxQPxL.js'), 'renderer()')
  writeFileSync(join(dist, 'assets/three.module.js'), 'unversioned()')
  writeFileSync(join(dist, 'assets/debug.js'), 'debug()')
  const server = createProductionServer({ env, dist })
  t.after(() => server.shutdown())

  // 模拟代理在另一个容器中终止 TLS，后端收到普通 HTTP 连接。
  function createConnection() {
    const [client, socket] = duplexPair()
    socket.remoteAddress = '172.18.0.2'
    server.emit('connection', socket)
    return client
  }
  async function send(path, headers = { host }, body, method = body ? 'POST' : 'GET') {
    const req = request({ path, headers, method, createConnection })
    req.end(body)
    const [res] = await once(req, 'response')
    const bytes = await buffer(res)
    return { status: res.statusCode, headers: res.headers, bytes, body: bytes.toString() }
  }
  return {
    get: send,
    head: (path, headers) => send(path, headers, undefined, 'HEAD'),
    post: headers => send('/api/pet', { ...headers, 'content-type': 'application/json' },
      JSON.stringify({ stage: 1, job: 'ranger', situation: 'ward' })),
    async connect(headers) {
      const ws = new WebSocket('ws://' + headers.host + '/coop', { headers, createConnection })
      const [message] = await once(ws, 'message')
      ws.close()
      await once(ws, 'close')
      return JSON.parse(message)
    },
  }
}

test('容器健康检查、邀请链接和带哈希的构建文件可访问，源码和越界路径不可访问', async t => {
  const { get } = service(t, { COOLIFY_URL: origin })
  assert.equal((await get('/healthz', { host: '127.0.0.1:3000' })).status, 200)
  const page = await get('/?room=123456')
  assert.equal(page.status, 200)
  assert.equal(page.headers['cache-control'], 'no-cache')
  assert.equal(page.body, html)
  const script = await get('/assets/index-abc123.js')
  assert.match(script.headers['content-type'], /javascript/)
  assert.match(script.headers['cache-control'], /immutable/)
  assert.equal(script.body, 'start()')
  assert.match((await get('/emblem.svg')).headers['content-type'], /image\/svg\+xml/)
  for (const path of ['/.env', '/server/pet.mjs', '/../private.js', '/assets/%2e%2e/%2e%2e/private.js']) {
    assert.equal((await get(path)).status, 404, path)
  }
})

test('Brotli 响应与原始构建文件一致，按浏览器编码能力区分缓存', async t => {
  const {get} = service(t, {})
  const path = '/assets/index-abc123.js'
  const plain = await get(path, { host, 'accept-encoding':'gzip, br;q=0' })
  const br = await get(path, { host, 'accept-encoding':'gzip, br, zstd' })
  assert.equal(plain.headers.vary, 'Accept-Encoding')
  assert.equal(br.headers.vary, 'Accept-Encoding')
  assert.equal(plain.headers['content-encoding'], undefined)
  assert.equal(br.headers['content-encoding'], 'br')
  assert.equal(Number(br.headers['content-length']), br.bytes.length)
  assert.deepEqual(brotliDecompressSync(br.bytes), plain.bytes)
})

test('带点号的 Three.js 分包也有一年缓存，预加载和动态导入均启用 CDN 校验', async t => {
  const core = '/assets/three.core-Ez5T809e.js'
  const renderer = '/assets/three.module-BlUxQPxL.js'
  const page = html + `<link rel="modulepreload" crossorigin href="${core}">`
  const { get } = service(t, { NIGHT_HUNT_ASSET_ORIGIN: 'https://cdn.example.com' }, page)
  const worker = await get('/night-assets.js')
  for (const path of [core, renderer]) {
    const { headers } = await get(path)
    assert.equal(headers['cache-control'], 'public, max-age=31536000, immutable')
    assert.equal(headers['access-control-allow-origin'], '*')
    assert.ok(worker.body.includes(`"${path}":"sha384-`))
  }
  const home = await get('/')
  assert.ok(home.body.includes(`"path":"${core}"`))
  assert.ok(!home.body.includes(renderer))
  const plain = await get('/assets/three.module.js')
  assert.equal(plain.headers['cache-control'], 'no-cache')
  assert.equal(plain.headers['access-control-allow-origin'], undefined)
  assert.ok(!worker.body.includes('/assets/three.module.js'))
})

test('只给带哈希的静态资源开放跨域，CDN 域名不能调用战术接口或建房', async t => {
  const cdn = 'https://cdn.example.com'
  const { get, post, connect } = service(t, { COOLIFY_URL: origin, NIGHT_HUNT_ASSET_ORIGIN: cdn + '/' })
  for (const path of ['/assets/index-abc123.js', '/assets/index-D9k_lsC2.css']) {
    const { headers } = await get(path)
    assert.equal(headers['access-control-allow-origin'], '*')
    assert.match(headers['cache-control'], /immutable/)
  }
  for (const path of ['/', '/healthz', '/emblem.svg', '/assets/debug.js', '/assets/missing.js']) {
    assert.equal((await get(path)).headers['access-control-allow-origin'], undefined)
  }
  assert.equal((await post({ host, origin: cdn })).status, 403)
  await assert.rejects(connect({ host, origin: cdn }), /403/)
  for (const value of ['http://cdn.example.com', cdn + '/game', 'https://user@cdn.example.com', cdn + '?x', cdn + '"']) {
    assert.throws(() => service(t, { NIGHT_HUNT_ASSET_ORIGIN: value }), /NIGHT_HUNT_ASSET_ORIGIN/)
  }
})

test('首页在注入 CDN 后压缩，禁用时保持原样并提供旧 worker 的撤销脚本', async t => {
  for (const cdn of [undefined, 'https://cdn.example.com']) {
    const { get } = service(t, { NIGHT_HUNT_ASSET_ORIGIN: cdn })
    const plain = await get('/index.html', { host, 'accept-encoding': 'br;q=0' })
    const br = await get('/?room=123456', { host, 'accept-encoding': 'gzip, br;q=1' })
    assert.equal(br.headers['cache-control'], 'no-cache')
    assert.equal(plain.headers['content-encoding'], undefined)
    assert.equal(br.headers['content-encoding'], 'br')
    assert.equal(br.headers.vary, 'Accept-Encoding')
    assert.deepEqual(brotliDecompressSync(br.bytes), plain.bytes)
    const worker = await get('/night-assets.js?v=old')
    assert.equal(worker.headers['cache-control'], 'no-store')
    assert.equal(worker.headers['access-control-allow-origin'], undefined)
    if (cdn) {
      assert.ok(plain.body.includes(cdn))
      assert.ok(worker.body.includes(cdn))
    } else {
      assert.equal(plain.body, html)
      assert.match(worker.body, /unregister/)
    }
  }
})

test('首页使用最终 HTML 的弱 ETag，重复访问可跨编码返回 304，更新版本或 CDN 后重新下载', async t => {
  const { get, head } = service(t, {})
  const page = await get('/?room=123456', { host, 'accept-encoding': 'br' })
  const tag = page.headers.etag
  assert.match(tag, /^W\/"[\w-]+"$/)
  assert.equal((await get('/index.html')).headers.etag, tag)
  for (const [send, path, match] of [
    [get, '/', tag], [get, '/index.html', '"old", ' + tag.slice(2)], [head, '/?room=123456', '*'],
  ]) {
    const response = await send(path, { host, 'if-none-match': match })
    assert.equal(response.status, 304)
    assert.equal(response.headers.etag, tag)
    assert.equal(response.headers.vary, 'Accept-Encoding')
    assert.equal(response.headers['cache-control'], 'no-cache')
    assert.equal(response.headers['content-length'], undefined)
    assert.equal(response.bytes.length, 0)
  }
  for (const updated of [
    service(t, {}, html.replace('夜狩', '夜狩新版')),
    service(t, { NIGHT_HUNT_ASSET_ORIGIN: 'https://cdn.example.com' }),
  ]) {
    const fresh = await updated.get('/', { host, 'if-none-match': tag })
    assert.equal(fresh.status, 200)
    assert.notEqual(fresh.headers.etag, tag)
    assert.notEqual(fresh.body, html)
  }
  for (const path of ['/assets/index-abc123.js', '/healthz', '/night-assets.js', '/emblem.svg']) {
    const response = await get(path, { host, 'if-none-match': '*' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.etag, undefined)
  }
})

test('CDN 启用、注册失败或超时后迟到时均只启动一次，预加载保留同源路径且不提前加载战斗', async t => {
  const page = html + '<link rel="modulepreload" crossorigin href="/assets/preview-fgH123.js">'
  const { get } = service(t, { NIGHT_HUNT_ASSET_ORIGIN: 'https://cdn.example.com' }, page)
  const { body } = await get('/?room=123456')
  assert.ok(body.includes('href="/emblem.svg"'))
  assert.ok(!body.includes('<script type="module"'))
  assert.ok(!body.includes('hunt-fed654.js'))
  for (const mode of ['ok', 'error', 'timeout', 'unsupported']) {
    const nodes = [], events = {}, delayed = Promise.withResolvers()
    let timer
    const document = {
      createElement: tag => ({ tag }),
      head: { append: node => nodes.push(node) },
      addEventListener: (event, callback) => { events[event] = callback },
    }
    const sw = {
      addEventListener: document.addEventListener,
      async register(path) {
        if (mode === 'error') throw new Error()
        if (mode === 'timeout') await delayed.promise
        this.controller = { scriptURL: origin + path }
      },
    }
    runInNewContext(body.match(/<script>([\s\S]*?)<\/script>/)[1], {
      document, navigator: mode === 'unsupported' ? {} : { serviceWorker: sw },
      URL, location: { href: origin }, setTimeout(fn) { timer = fn },
    })
    const started = events.DOMContentLoaded()
    if (mode === 'timeout') timer()
    await new Promise(setImmediate)
    const [css, entry, preview] = nodes
    assert.equal(entry.rel, 'modulepreload')
    assert.equal(entry.href, '/assets/index-abc123.js')
    assert.equal(preview.href, '/assets/preview-fgH123.js')
    assert.equal(css.href, '/assets/index-D9k_lsC2.css')
    css.onload()
    await started
    delayed.resolve()
    await new Promise(setImmediate)
    assert.equal(nodes.length, 4)
    assert.equal(nodes[3].src, entry.href)
    for (const node of nodes) {
      assert.equal(node.crossOrigin, 'anonymous')
      assert.match(node.integrity, /^sha384-/)
    }
  }
})

test('每个懒加载模块与样式均校验完整性，失败、被改写和超时分别回源，旧页面直连', async t => {
  const cdn = 'https://cdn.example.com'
  const { get } = service(t, { NIGHT_HUNT_ASSET_ORIGIN: cdn })
  const worker = await get('/night-assets.js')
  const page = await get('/')
  const events = {}, requests = []
  let mode, now = 0
  const self = {
    location: { origin },
    addEventListener(event, handler) { events[event] = handler },
    clients: { get: async id => ({
      postMessage(version, [port]) {
        assert.ok(page.body.includes(version))
        port.postMessage(id === 'current')
        port.close()
      },
    }) },
  }
  runInNewContext(worker.body, {
    self, URL, Response, AbortController, MessageChannel, clearTimeout, Date: { now: () => now },
    setTimeout(fn, delay) { return setTimeout(fn, delay === 5000 && mode === 'timeout' ? 0 : delay) },
    async fetch(target, options = {}) {
      const url = new URL(target.url ?? target)
      requests.push({ url: url.href, options })
      if (url.origin === cdn) {
        if (mode === 'timeout') return new Promise((_, reject) => options.signal.addEventListener('abort', reject))
        if (mode === 'error') return new Response('', { status: 503 })
        if (mode === 'tamper') return fetch('data:text/javascript,modified', { integrity: options.integrity })
      }
      // 用本地字节触发原生 Fetch 的 SRI 校验，不连接外部服务。
      const asset = await get(url.pathname)
      return fetch('data:' + asset.headers['content-type'] + ';base64,' + asset.bytes.toString('base64'),
        { integrity: options.integrity })
    },
  })
  function load(path, clientId = 'current', overrides = {}) {
    let result
    const request = { url: origin + path, destination: path.endsWith('.css') ? 'style' : 'script',
      method: 'GET', headers: new Headers(), integrity: '', ...overrides }
    events.fetch({ request, clientId, respondWith(value) { result = value } })
    return result
  }
  const path = '/assets/hunt-fed654.js'
  for (const skip of ['/', '/api/review', '/coop', '/assets/debug.js', path + '?room=123456']) {
    assert.equal(load(skip), undefined)
  }
  for (const change of [{method:'POST'}, {destination:'document'}, {url:cdn+path}]) {
    assert.equal(load(path, 'current', change), undefined)
  }
  assert.equal(requests.length, 0)
  for (mode of ['ok', 'error', 'tamper', 'timeout']) {
    requests.length = 0
    const response = await load(path)
    assert.equal(await response.text(), 'play()')
    const expected = mode === 'ok' ? [cdn + path] : [cdn + path, origin + path]
    assert.deepEqual(requests.map(r => r.url), expected)
    assert.equal(requests[0].options.credentials, 'omit')
    assert.equal(requests[0].options.redirect, 'error')
    for (const call of requests) assert.match(call.options.integrity, /^sha384-/)
    if (mode === 'ok') assert.equal(response.url, '')
  }
  mode = 'ok'
  requests.length = 0
  assert.equal(await (await load('/assets/preview-fgH123.js')).text(), 'import("./hunt-fed654.js")')
  assert.deepEqual(requests.map(r => r.url), [origin + '/assets/preview-fgH123.js'])
  assert.match(requests[0].options.integrity, /^sha384-/)
  now = 30000
  const css = await load('/assets/hunt-123abc.css')
  assert.equal(requests.at(-1).url, cdn + '/assets/hunt-123abc.css')
  assert.equal(css.headers.get('content-type'), 'text/css')
  assert.equal(await css.text(), 'main{}')
  requests.length = 0
  await load(path, 'stale')
  assert.deepEqual(requests.map(r => r.url), [origin + path])
})

test('Coolify 代理下 HTTP 和 WebSocket 都只允许配置的同源请求，邀请保留 HTTPS', async t => {
  const { post, connect } = service(t, { COOLIFY_URL: origin })
  const headers = { host, origin, 'x-forwarded-proto': 'https', 'x-forwarded-host': host }
  assert.equal((await post(headers)).status, 204)
  assert.deepEqual(await connect(headers), { type: 'host', origin })
  for (const change of [
    { origin: 'https://other.example.com' },
    { host: 'other.example.com' },
    { host: 'other.example.com', origin: 'https://other.example.com' },
    { origin: 'http://' + host },
  ]) {
    const invalid = { ...headers, ...change }
    assert.equal((await post(invalid)).status, 403)
    await assert.rejects(connect(invalid), /403/)
  }
})

test('指定公网来源时覆盖 Coolify 默认域名', async t => {
  const { post } = service(t, { COOLIFY_URL: 'https://old.example.com', NIGHT_HUNT_PUBLIC_ORIGIN: origin })
  assert.equal((await post({ host, origin })).status, 204)
  assert.equal((await post({ host: 'old.example.com', origin: 'https://old.example.com' })).status, 403)
})

test('多个域名要逐个匹配来源，拒绝带路径或通配符的配置', async t => {
  const { post } = service(t, { COOLIFY_URL: 'https://old.example.com, ' + origin + '/' })
  assert.equal((await post({ host, origin })).status, 204)
  assert.equal((await post({ host, origin: 'https://old.example.com' })).status, 403)
  for (const url of [origin + '/game', 'https://*.example.com']) {
    assert.throws(() => service(t, { COOLIFY_URL: url }), /COOLIFY_URL/)
  }
})
