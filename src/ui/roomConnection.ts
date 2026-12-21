const reconnectWindow = 30_000
const handshakeTimeout = 8_000
const probeInterval = 2_000
const replyTimeout = 7_000

type Handler<T> = {
  open: () => WebSocket
  handshake: () => object
  hasTicket: () => boolean
  packet: (message: T) => void
  disconnected: () => void
  failed: (reason: string) => void
}

// 一个房间只保留一个有效连接。弱网下旧连接可能很久才触发 close。
export function roomConnection<T extends { type: string }>(handler: Handler<T>) {
  let current: WebSocket | undefined
  let timer: ReturnType<typeof setTimeout>
  let deadline = 0, attempts = 0
  let joined = false

  function detach() {
    clearTimeout(timer)
    const old = current
    current = undefined
    joined = false
    old?.close()
  }
  function stop() {
    deadline = attempts = 0
    detach()
  }
  function fail(reason: string) {
    stop()
    handler.failed(reason)
  }
  function retry() {
    detach()
    if (!handler.hasTicket()) return fail('无法连接房间服务，请检查网络后重试。')
    deadline ||= Date.now() + reconnectWindow
    const remaining = deadline - Date.now()
    if (remaining <= 0) return fail('重连超时，请重新组队。')
    handler.disconnected()
    const delay = Math.min(500 * 2 ** attempts++, 4000, remaining)
    timer = setTimeout(connect, delay)
  }
  function send(message: object) {
    if (!joined || current?.readyState !== 1) return false
    // 丢弃积压的旧输入，重新获取服务器快照。
    if (current.bufferedAmount > 16 * 1024) {
      retry()
      return false
    }
    current.send(JSON.stringify(message))
    return true
  }
  // 浏览器无法主动发送原生 WebSocket ping。即使旧快照仍在抵达，也要等到对应的回执。
  function probe() {
    timer = setTimeout(() => {
      if (send({ type: 'ping' })) timer = setTimeout(retry, replyTimeout)
      else if (current) retry()
    }, probeInterval)
  }
  function connect() {
    clearTimeout(timer)
    if (deadline && Date.now() >= deadline) return fail('重连超时，请重新组队。')
    const socket = current = handler.open()
    let seated = false
    timer = setTimeout(retry, deadline ? Math.min(handshakeTimeout, deadline - Date.now()) : handshakeTimeout)
    socket.onopen = () => {
      if (current === socket) socket.send(JSON.stringify(handler.handshake()))
    }
    socket.onmessage = event => {
      if (current !== socket) return
      const msg = JSON.parse(event.data)
      if (msg.type === 'pong') {
        if (joined) {
          clearTimeout(timer)
          probe()
        }
        return
      }
      if (msg.type === 'error' && msg.retryable && handler.hasTicket()) return retry()
      if (msg.type === 'seat') seated = true
      if (msg.type === 'room' && seated && !joined) {
        joined = true
        deadline = attempts = 0
        clearTimeout(timer)
        probe()
      }
      handler.packet(msg)
    }
    socket.onclose = () => { if (current === socket) retry() }
  }
  return {
    send,
    stop,
    start() {
      stop()
      if (handler.hasTicket()) deadline = Date.now() + reconnectWindow
      connect()
    },
    offline() { if (current && handler.hasTicket()) retry() },
    online() { if (!current && deadline) connect() },
  }
}
