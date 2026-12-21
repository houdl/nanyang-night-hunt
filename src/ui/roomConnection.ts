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
  let sentAt: number | undefined
  let sample: { at: number, ms: number } | undefined

  function detach() {
    clearTimeout(timer)
    const old = current
    current = undefined
    joined = false
    sentAt = sample = undefined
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
  // 服务器的 pong 没有编号。每条连接只允许一个待确认的 ping，超时后换连接。
  function probe() {
    timer = setTimeout(() => {
      if (send({ type: 'ping' })) {
        sentAt = performance.now()
        timer = setTimeout(retry, replyTimeout)
      } else if (current) retry()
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
        if (!joined || sentAt === undefined) return
        const at = performance.now()
        const elapsed = at - sentAt
        if (elapsed >= replyTimeout) return retry()
        sentAt = undefined
        sample = { at, ms: Math.round(elapsed) }
        clearTimeout(timer)
        probe()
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
    get rttMs() {
      // 后台标签页可能长时间不执行定时器，不把旧延迟当成当前值。
      if (current?.readyState === 1 && sample && performance.now() - sample.at < probeInterval + replyTimeout) {
        return sample.ms
      }
    },
    start() {
      stop()
      if (handler.hasTicket()) deadline = Date.now() + reconnectWindow
      connect()
    },
    offline() { if (current && handler.hasTicket()) retry() },
    online() { if (!current && deadline) connect() },
  }
}
