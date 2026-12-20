import { networkInterfaces } from 'node:os'
import { WebSocket, WebSocketServer } from 'ws'
import { createRooms } from './rooms.mjs'

// 仅在主机自己访问回环地址时，才需要替换成可转发给同事的局域网地址。
export function inviteOrigin(origin, binding, interfaces = networkInterfaces) {
  const url = new URL(origin)
  if (!['localhost','127.0.0.1','[::1]'].includes(url.hostname)) return origin
  if (!['0.0.0.0','::'].includes(binding)) return null
  const available = interfaces()
  const hosts = Object.keys(available).sort().flatMap(key => available[key] ?? [])
  const lan = hosts.find(info => !info.internal && info.family === 'IPv4' &&
    /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(info.address))
  if (!lan) return null
  url.hostname = lan.address
  return url.origin
}

// 同一 HTTP 端口提供网页与游戏连接。其他 upgrade 事件由 Vite 热更新等服务处理。
export function attachCoop(http, funnelHost, orderPet) {
  const rooms = createRooms({orderPet})
  const sockets = new WebSocketServer({ noServer:true, maxPayload:2048, perMessageDeflate:false })
  function upgrade(request, socket, head) {
    if (request.url !== '/coop') return
    const { origin, host } = request.headers
    const expected = (request.socket.encrypted ? 'https://' : 'http://') + host
    // Funnel 在本机终止 TLS。只给回环连接且 Host 与 HTTPS 来源都匹配的代理放行。
    const viaFunnel = funnelHost && host === funnelHost && origin === 'https://' + funnelHost &&
      ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(socket.remoteAddress)
    if (!host || (origin !== expected && !viaFunnel) || sockets.clients.size >= 220) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, ws => {
      const peer = {
        send(message) {
          if (ws.readyState !== WebSocket.OPEN) return
          if (ws.bufferedAmount > 256*1024) return ws.terminate()
          ws.send(JSON.stringify(message))
        },
      }
      ws.alive = true
      ws.on('pong', () => { ws.alive = true })
      ws.on('error', () => ws.terminate())
      ws.on('close', () => rooms.disconnect(peer))
      let count = 0, start = Date.now()
      ws.on('message', (data, binary) => {
        if (Date.now()-start >= 1000) { start = Date.now(); count = 0 }
        if (binary || ++count > 90) return ws.close(1008)
        let msg
        try { msg = JSON.parse(data.toString()) }
        catch { return ws.close(1007) }
        rooms.receive(peer, msg)
      })
      peer.send({ type:'host', origin:inviteOrigin(origin, http.address()?.address) })
    })
  }
  http.on('upgrade',upgrade)
  let last = performance.now()
  const clock = setInterval(() => {
    const now = performance.now()
    last = Math.max(last, now - 100)
    while (now - last >= 1000/60) {
      rooms.tick()
      last += 1000/60
    }
  }, 1000/60).unref()
  const heartbeat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!ws.alive) ws.terminate()
      else { ws.alive = false; ws.ping() }
    }
  }, 5000).unref()
  function dispose() {
    clearInterval(clock)
    clearInterval(heartbeat)
    http.off('upgrade',upgrade)
    http.off('close',dispose)
    for (const ws of sockets.clients) ws.terminate()
    sockets.close()
  }
  http.once('close',dispose)
  return dispose
}
