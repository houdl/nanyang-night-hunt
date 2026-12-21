import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { duplexPair } from 'node:stream'
import { text } from 'node:stream/consumers'
import { test } from 'node:test'
import { WebSocket } from 'ws'
import { createProductionServer } from '../server/production.mjs'

const host = 'hunt.example.com'
const origin = 'https://' + host

function service(t, env) {
  const root = mkdtempSync(join(tmpdir(), 'night-hunt-web-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const dist = join(root, 'dist')
  mkdirSync(join(dist, 'assets'), { recursive: true })
  writeFileSync(join(root, 'private.js'), 'private')
  writeFileSync(join(dist, 'index.html'), '<title>夜狩</title>')
  writeFileSync(join(dist, 'emblem.svg'), '<svg/>')
  writeFileSync(join(dist, 'assets/index-abc123.js'), 'start()')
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
    return { status: res.statusCode, headers: res.headers, body: await text(res) }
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
  assert.equal(page.body, '<title>夜狩</title>')
  const script = await get('/assets/index-abc123.js')
  assert.match(script.headers['content-type'], /javascript/)
  assert.match(script.headers['cache-control'], /immutable/)
  assert.equal(script.body, 'start()')
  assert.match((await get('/emblem.svg')).headers['content-type'], /image\/svg\+xml/)
  for (const path of ['/.env', '/server/pet.mjs', '/../private.js', '/assets/%2e%2e/%2e%2e/private.js']) {
    assert.equal((await get(path)).status, 404, path)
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
