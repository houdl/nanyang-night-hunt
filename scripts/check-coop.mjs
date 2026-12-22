// 保留旧部署命令。从玩家所在网络核对当前模式，不开房、不调用模型。
import { WebSocket } from 'ws'

async function check(url) {
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('请提供游戏根网址，例如 node scripts/check-coop.mjs http://127.0.0.1:3000')
  }
  async function read(path, expected) {
    const response = await fetch(new URL(path, url), {
      headers: { origin: url.origin }, redirect: 'manual', signal: AbortSignal.timeout(7000),
    })
    if (response.status !== expected) throw new Error(path + ' 返回 HTTP ' + response.status + '，预期 ' + expected)
    return response.text()
  }
  if ((await read('/healthz', 200)).trim() !== 'ok') throw new Error('/healthz 未返回 ok')
  if (!(await read('/', 200)).includes('南洋夜狩')) throw new Error('未找到游戏首页')
  // 同源 GET 被接口按方法拒绝，既能检查路由与来源配置，又不会消耗 token。
  await read('/api/ally/order', 405)
  console.log('健康检查、游戏首页和 AI 队友接口路由通过')

  const endpoint = new URL('/coop', url)
  endpoint.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  await new Promise((resolve, reject) => {
    const ws = new WebSocket(endpoint, { origin: url.origin, followRedirects: false, handshakeTimeout: 7000 })
    ws.on('error', reject)
    ws.once('open', () => {
      ws.terminate()
      reject(new Error('真人联机仍然开启，请核对部署版本'))
    })
    ws.once('unexpected-response', (_, response) => {
      response.resume()
      if (response.statusCode === 403) resolve()
      else reject(new Error('/coop 返回 HTTP ' + response.statusCode + '，预期 403'))
    })
  })
  console.log('真人联机已关闭')
}

try {
  await check(URL.parse(process.argv[2]))
} catch (error) {
  console.error('游戏检查失败，' + (error instanceof TypeError || error.name === 'TimeoutError'
    ? '请检查网址、端口、证书与网络' : error.message))
  process.exitCode = 1
}
