import assert from 'node:assert/strict'
import { test } from 'node:test'
import { roomConnection } from '../src/ui/roomConnection.ts'

function client(t, token) {
  t.mock.timers.enable({ apis:['Date','setTimeout'], now:1000 })
  const sockets = [], failures = [], packets = []
  const connection = roomConnection({
    open() {
      const socket = {
        readyState:1, bufferedAmount:0, sent:[],
        send(data) { this.sent.push(JSON.parse(data)) },
        // 模拟旧连接卡在 CLOSING，浏览器迟迟不触发 onclose。
        close() { this.readyState = 2 },
        message(type, fields) { this.onmessage({data:JSON.stringify({type,...fields})}) },
        seat(token) { this.message('seat',{token}); this.message('room') },
      }
      sockets.push(socket)
      return socket
    },
    hasTicket: () => !!token,
    handshake: () => token ? {type:'resume',token} : {type:'create'},
    packet(msg) {
      packets.push(msg.type)
      if (msg.type==='seat') token = msg.token
    },
    disconnected: () => packets.push('offline'),
    failed: reason => failures.push(reason),
  })
  connection.start()
  t.after(connection.stop)
  return {connection, sockets, packets, failures, tick: ms => t.mock.timers.tick(ms)}
}

test('RTT 只取当前连接已发心跳的往返时间，多余 pong 与战斗快照不改变采样节奏', t => {
  const {connection,sockets,packets,tick} = client(t)
  let now = 0
  t.mock.method(performance,'now',()=>now)
  const [socket] = sockets
  socket.seat('first')
  tick(1000)
  socket.message('pong')
  assert.equal(connection.rttMs,undefined)
  tick(1000)
  assert.deepEqual(socket.sent,[{type:'ping'}])
  now = 42.6
  socket.message('frame')
  assert.equal(connection.rttMs,undefined)
  socket.message('pong')
  assert.equal(connection.rttMs,43)
  tick(1500)
  now += 1500
  socket.message('pong')
  assert.equal(connection.rttMs,43)
  tick(500)
  assert.deepEqual(socket.sent,[{type:'ping'},{type:'ping'}])
  now += 125
  socket.message('pong')
  assert.equal(connection.rttMs,125)
  assert.deepEqual(packets,['seat','room','frame'])
  connection.stop()
  assert.equal(connection.rttMs,undefined)
})

test('RTT 在重连和后台停顿后失效，旧连接不能冒充新连接的心跳回执', t => {
  const {connection,sockets,tick} = client(t)
  let now = 0
  t.mock.method(performance,'now',()=>now)
  const [old] = sockets
  old.seat('first')
  tick(2000)
  now += 80
  old.message('pong')
  assert.equal(connection.rttMs,80)
  connection.offline()
  assert.equal(connection.rttMs,undefined)
  connection.online()
  const next = sockets[1]
  next.seat('second')
  tick(2000)
  now += 20
  old.message('pong')
  assert.equal(connection.rttMs,undefined)
  now += 10
  next.message('pong')
  assert.equal(connection.rttMs,30)
  tick(2000)
  // 模拟页面冻结，恢复时网络消息先于计时器执行。
  now += 12000
  assert.equal(connection.rttMs,undefined)
  next.message('pong')
  assert.equal(connection.rttMs,undefined)
  assert.equal(next.readyState,2)
  tick(500)
  assert.equal(sockets.length,3)
})

test('旧快照仍在抵达但心跳无响应时重连，过期连接不能抢回控制或覆盖新凭证', t => {
  const {connection,sockets,packets,tick} = client(t)
  const [old] = sockets
  old.onopen()
  old.seat('first')
  tick(2000)
  assert.deepEqual(old.sent,[{type:'create'},{type:'ping'}])
  old.message('pong')
  tick(2000)
  tick(6999)
  old.message('frame')
  assert.equal(packets.at(-1),'frame')
  tick(1)
  assert.equal(packets.at(-1),'offline')
  assert.equal(connection.send({type:'input'}),false)
  tick(500)
  const next = sockets[1]
  next.onopen()
  assert.deepEqual(next.sent,[{type:'resume',token:'first'}])
  next.seat('second')
  old.onclose()
  old.message('seat',{token:'stale'})
  old.message('closed')
  assert.equal(packets.at(-1),'room')
  assert.equal(connection.send({type:'ready'}),true)
  connection.offline()
  connection.online()
  sockets[2].onopen()
  assert.deepEqual(sockets[2].sent,[{type:'resume',token:'second'}])
  connection.stop()
  tick(60000)
  connection.online()
  assert.equal(sockets.length,3)
})

test('刷新时原席位尚未释放，按退避间隔重试。网络恢复立即重连且不重复拨号', t => {
  const {connection,sockets,tick} = client(t,'saved')
  sockets[0].message('error',{retryable:true})
  tick(499)
  assert.equal(sockets.length,1)
  tick(1)
  sockets[1].onclose()
  tick(999)
  assert.equal(sockets.length,2)
  connection.online()
  connection.online()
  tick(1)
  sockets[2].seat('new')
  sockets[2].bufferedAmount = 20 * 1024
  assert.equal(connection.send({type:'input'}),false)
  tick(500)
  assert.equal(sockets.length,4)
  sockets[3].onopen()
  assert.deepEqual(sockets[3].sent,[{type:'resume',token:'new'}])
})

test('握手卡住不会无限重试，首次建房未取得席位不重复创建', t => {
  const {sockets,tick,failures} = client(t)
  tick(8000)
  tick(60000)
  assert.equal(sockets.length,1)
  assert.match(failures[0],/无法连接/)
})

test('连续握手超时仍受同一个 30 秒重连窗口限制', t => {
  const {sockets,tick,failures} = client(t,'saved')
  for (let i=0;i<299;i++) tick(100)
  assert.ok(sockets.length>1)
  assert.deepEqual(failures,[])
  tick(100)
  assert.match(failures[0],/重连超时/)
  const count = sockets.length
  tick(60000)
  assert.equal(sockets.length,count)
})
