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

function service(t, env) {
  const root = mkdtempSync(join(tmpdir(), 'night-hunt-web-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dist = join(root, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(root, 'private.js'), 'private')
  writeFileSync(join(dist, 'index.html'), html)
  writeFileSync(join(dist, 'emblem.svg'), '<svg/>')
  writeFileSync(join(dist, 'assets/index-abc123.js'), 'start()')
  writeFileSync(join(dist, 'assets/index-D9k_lsC2.css'), 'body{}')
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
  async function send(path, headers = { host }, body) {
    const req = request({ path, headers, method: body ? 'POST' : 'GET', createConnection })
    req.end(body)
    const [res] = await once(req, 'response')
    const bytes = await buffer(res)
    return { status: res.statusCode, headers: res.headers, bytes, body: bytes.toString() }
  }
  return {
    get: send,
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

test('CDN 成功、报错或超时后迟到时都只加载一份入口脚本', async t => {
  const cdn = 'https://cdn.example.com'
  const { get } = service(t, { NIGHT_HUNT_ASSET_ORIGIN: cdn })
  const { body } = await get('/?room=123456')
  assert.ok(body.includes('href="/emblem.svg"'))
  assert.ok(!body.includes('<script type="module"'))
  for (const mode of ['ok', 'error', 'timeout']) {
    const nodes = [], timers = new Set()
    let ready
    const document = {
      createElement: tag => ({ tag, relList: { supports: () => true }, remove() {}, setAttribute() {} }),
      head: { append: node => nodes.push(node) },
      addEventListener: (event, start) => { if (event === 'DOMContentLoaded') ready = start },
    }
    runInNewContext(body.match(/<script>([\s\S]*?)<\/script>/)[1], {
      document,
      setTimeout(fn) { timers.add(fn); return fn },
      clearTimeout(fn) { timers.delete(fn) },
    })
    const [module, css] = nodes
    assert.equal(module.rel, 'modulepreload')
    assert.equal(module.href, cdn + '/assets/index-abc123.js')
    assert.equal(css.href, cdn + '/assets/index-D9k_lsC2.css')
    const started = ready()
    if (mode === 'error') { module.onerror(); css.onerror() }
    if (mode === 'timeout') for (const fn of timers) fn()
    module.onload()
    css.onload()
    await started
    const prefix = mode === 'ok' ? cdn : ''
    assert.equal(nodes.length, 3)
    assert.equal(nodes[2].src, prefix + '/assets/index-abc123.js')
    assert.equal(css.href, prefix + '/assets/index-D9k_lsC2.css')
    for (const node of nodes) {
      assert.equal(node.crossOrigin, 'anonymous')
      assert.match(node.integrity, /^sha384-/)
    }
  }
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
