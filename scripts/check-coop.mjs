// 从玩家所在网络执行。只检查第一关入场，双方都不发送 ready 或战斗输入。
import { WebSocket } from 'ws'

async function check(url) {
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      url.pathname !== '/' || url.search || url.hash) {
    throw new Error('请提供游戏根网址，例如 node scripts/check-coop.mjs http://127.0.0.1:3000')
  }
  const response = await fetch(new URL('/healthz', url), {
    redirect: 'manual', signal: AbortSignal.timeout(7000),
  })
  if (response.status !== 200 || (await response.text()).trim() !== 'ok') {
    throw new Error(`/healthz 未返回 ok（HTTP ${response.status}），请检查实际游戏地址`)
  }
  console.log('健康检查通过')
  const endpoint = new URL('/coop', url)
  endpoint.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'

  const sockets = []
  let timer
  try {
    await new Promise((resolve, reject) => {
      let phase = '连接 /coop', sent, started = false
      const samples = [], frames = new Set()
      const fail = reason => reject(new Error(`「${phase}」未完成，${reason}`))
      timer = setTimeout(() => fail('等待超过 25 秒'), 25000)
      function send(seat, packet) {
        sockets[seat].send(JSON.stringify(packet))
      }
      function ping() {
        phase = 'WebSocket 测速'
        sent = performance.now()
        send(0, { type: 'ping' })
      }
      function connect(seat, onOpen) {
        const ws = new WebSocket(endpoint, { origin: url.origin, followRedirects: false, handshakeTimeout: 7000 })
        sockets.push(ws)
        ws.once('open', onOpen)
        ws.on('error', () => fail('请检查网址、Origin 与 WebSocket 转发'))
        ws.once('close', () => fail('连接提前关闭'))
        ws.on('message', data => {
          let msg
          try { msg = JSON.parse(data) } catch { return fail('响应格式无效') }
          if (!msg || msg.type === 'error' || msg.type === 'closed') return fail('服务器拒绝或关闭了测试房间')
          if (seat === 0 && msg.type === 'pong' && samples.length < 10) {
            samples.push(performance.now() - sent)
            if (samples.length < 10) return ping()
            samples.sort((a,b) => a-b)
            const median = (samples[4] + samples[5]) / 2
            console.log(`WebSocket 往返 10 次，中位 ${median.toFixed(1)} ms，最高 ${samples[9].toFixed(1)} ms`)
            phase = '创建房间'
            send(0, { type: 'create', stage: 1 })
          } else if (seat === 0 && msg.type === 'seat' && sockets.length === 1) {
            phase = '队友加入'
            connect(1, () => send(1, { type: 'join', code: msg.code }))
          } else if (seat === 0 && msg.type === 'room' && msg.phase === 'lobby' &&
              msg.connected?.[0] && msg.connected?.[1] && !started) {
            phase = '接收双方首帧'
            started = true
            send(0, { type: 'start' })
          } else if (started && msg.type === 'frame') {
            const state = msg.state
            if (state?.time !== 0 || !state.player || !state.partner || !state.boss) return fail('首帧不完整')
            frames.add(seat)
            if (frames.size === 2) resolve()
          }
        })
      }
      connect(0, ping)
    })
    console.log('双人建房、加入和双方首帧检查通过')
  } finally {
    clearTimeout(timer)
    if (sockets[0]?.readyState === WebSocket.OPEN) sockets[0].send('{"type":"leave"}')
    for (const ws of sockets) {
      ws.close()
      setTimeout(() => ws.terminate(), 1500).unref()
    }
  }
}

try {
  await check(URL.parse(process.argv[2]))
} catch (error) {
  console.error('联机检查失败，' + (error instanceof TypeError || error.name === 'TimeoutError'
    ? '无法访问 /healthz，请检查网址、端口、证书与网络' : error.message))
  process.exitCode = 1
}
