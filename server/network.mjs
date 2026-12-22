import { networkInterfaces } from 'node:os'
import { WebSocket, WebSocketServer } from 'ws'
import { allowedOrigin } from './origin.mjs'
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
export function attachCoop(http, funnelHost, planner, origins, { enabled = false } = {}) {
  // 营地只开放独行和本地 AI 队友。生产、开发、预览均拒绝旧链接与重连，
  // 不创建房间、心跳或模拟时钟，保留底层协议供独立回归测试。
  if (!enabled) {
    function rejectRoom(request, socket) {
      if (request.url === '/coop') socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
    }
    http.on('upgrade', rejectRoom)
    return () => http.off('upgrade', rejectRoom)
  }
  const rooms = createRooms({planner, encode:JSON.stringify})
  const sockets = new WebSocketServer({
    noServer:true, maxPayload:2048,
    // 连续战斗快照高度相似。服务器复用压缩字典，客户端的小消息无需保留上下文。
    perMessageDeflate:{ clientNoContextTakeover:true, zlibDeflateOptions:{ level:1 } },
  })
  function upgrade(request, socket, head) {
    if (request.url !== '/coop') return
    const { origin } = request.headers
    if (!allowedOrigin(request, funnelHost, origins) || sockets.clients.size >= 220) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n')
      return
    }
    sockets.handleUpgrade(request, socket, head, ws => {
      const peer = {
        send(message, encoded) {
          if (ws.readyState !== WebSocket.OPEN) return
          // 严重积压时让客户端重连获取最新状态。正常传输按序保留每一帧的一次性事件。
          if (ws.bufferedAmount > 64*1024) return ws.terminate()
          // 房间广播只生成一次文本。每条连接仍由 ws 分别按协商结果压缩并有序发送。
          ws.send(encoded ?? JSON.stringify(message), { compress:message.type==='frame' })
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
        // 浏览器脚本看不到 WebSocket 协议层的 ping/pong。
        if (msg?.type==='ping') return peer.send({ type:'pong' })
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
