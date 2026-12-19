import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRooms } from '../server/rooms.mjs'
import { RULES } from '../src/game/combat.ts'

const idle = { x: 0, z: 0, attack: false, dodge: false, counter: false, dash: false }

// 只模拟收发边界和时钟，每个客户端保留发送当时的快照。
function session() {
  let time = 0
  const rooms = createRooms({ now: () => time })
  function peer() {
    const packets = []
    const p = {
      send: msg => packets.push(structuredClone(msg)),
      packets,
      last: type => packets.findLast(m => m.type === type),
      get state() { return p.last('frame')?.state },
      get room() { return p.last('room') },
      get seat() { return p.last('seat') },
      command: (type, args) => rooms.receive(p, { type, ...args }),
      input: (seq, keys) => p.command('input', { seq, input: { ...idle, ...keys } }),
      disconnect: () => rooms.disconnect(p),
    }
    return p
  }
  const a = peer(), b = peer()
  return {
    a, b, peer,
    ready() {
      a.command('create')
      b.command('join', { code: a.seat.code })
      a.command('start')
      a.command('ready')
      b.command('ready')
    },
    advance(ms) { time += ms },
    tick(n) {
      for (let i=0;i<n;i++) {
        time += 1000/60
        rooms.tick()
      }
    },
  }
}

test('六位房间码、席位隔离与角色校验，只有房主能在满员后开战', () => {
  const { a, b, peer } = session()
  a.command('create', { character: { profession: 'bomoh', cloth: 2, skin: -1, weapon: '1', hp: 300 } })
  const { code } = a.seat
  assert.match(code, /^\d{6}$/)
  assert.equal(a.seat.seat, 0)
  assert.deepEqual(a.room.connected, [true, false])
  assert.deepEqual(a.room.characters, [{ profession: 'pendekar', cloth: 2, skin: 2, weapon: 0 }, null])
  a.command('start')
  assert.match(a.last('error').message, /等待/)
  a.command('join', { code })
  assert.equal(a.room.phase, 'lobby')
  b.command('join', { code: '000000' })
  assert.match(b.last('error').message, /不存在/)
  b.command('join', { code, character: { skin: 4, weapon: 1 } })
  assert.equal(b.seat.seat, 1)
  assert.notEqual(b.seat.token, a.seat.token)
  assert.ok(!JSON.stringify(a.packets).includes(b.seat.token))
  assert.deepEqual(a.room, b.room)
  assert.equal(a.room.characters[1].skin, 4)
  const c = peer()
  c.command('join', { code })
  assert.match(c.last('error').message, /已满/)
  b.command('start')
  assert.match(b.last('error').message, /房主/)
  a.command('start')
  assert.equal(a.room.phase, 'intro')
  assert.equal(a.room.round, 1)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.player.hp, 100)
  c.command('join', { code })
  assert.match(c.last('error').message, /已开战/)
  a.command('leave')
  assert.equal(a.packets.at(-1).type, 'closed')
  assert.equal(b.packets.at(-1).type, 'closed')
  c.command('join', { code })
  assert.match(c.last('error').message, /不存在/)
})

test('双端准备后等待首个有效操作，丢弃伪造、异常、过期帧并每三步同步一次', () => {
  const { a, b, tick } = session()
  a.command('create')
  b.command('join', { code: a.seat.code })
  a.command('start')
  a.command('ready')
  a.command('ready')
  a.input(0, { dash: true })
  tick(60)
  assert.equal(a.room.phase, 'intro')
  b.command('ready')
  b.input(1, {})
  b.input(1, { attack: true })
  b.input(0, { counter: true })
  b.input(2, { attack: 'true' })
  b.input(2, { x: Infinity })
  b.input(2, { z: NaN })
  b.input(2, { z: 100 })
  b.input(2.5, { dash: true })
  b.input(2, { hp: 999, x: 0 })
  tick(60)
  assert.equal(a.room.phase, 'ready')
  assert.equal(a.state.time, 0)
  const spawnA = a.state.player, spawnB = a.state.partner
  b.input(3, { x: 1, z: 1, seat: 0, hp: 999 })
  assert.equal(a.room.phase, 'active')
  const count = a.packets.length
  tick(2)
  assert.equal(a.packets.length, count)
  tick(1)
  assert.equal(a.packets.length, count+1)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.player.x, spawnA.x)
  assert.equal(a.state.partner.hp, spawnB.hp)
  assert.ok(Math.abs(Math.hypot(a.state.partner.x-spawnB.x, a.state.partner.z-spawnB.z)-RULES.speed*.05)<1e-8)
  tick(33)
  const x = b.state.partner.x
  tick(15)
  assert.equal(b.state.partner.x, x)
  assert.equal(b.state.partner.action, 'idle')
  assert.equal(a.packets.length-count, 17)
})

test('技能短按不丢失，服务端统一破阵慢动作、踏影收势后连斩及事件', () => {
  const { a, b, ready, tick } = session()
  ready()
  a.input(0, { dash: true })
  a.input(1, {})
  b.input(0, { dash: true })
  tick(6)
  assert.equal(a.state.player.action, 'dash')
  a.input(2, { attack: true })
  a.input(3, {})
  for (let i=4;i<22;i++) {
    tick(3)
    a.input(i, {})
    b.input(i, {})
  }
  const frames = a.packets.filter(m => m.type === 'frame')
  const events = frames.flatMap(m => m.state.events)
  assert.deepEqual(frames, b.packets.filter(m => m.type === 'frame'))
  assert.equal(events.filter(e => e.type === 'break').length, 1)
  assert.equal(events.filter(e => e.type === 'shatter').length, 3)
  assert.ok(a.state.time > .55 && a.state.time < .7)
  assert.equal(a.state.player.action, 'attack')
  assert.notEqual(a.state.partner.action, 'attack')
  assert.ok(events.some(e => e.type === 'hit' && e.target === 'boss'))
})

test('掉线时冻结所有人，以私有令牌恢复，拒绝在线抢位、重复令牌和离线期间的指令', () => {
  const { a, b, ready, peer, tick, advance } = session()
  ready()
  a.input(7, { x: -1 })
  b.input(8, { x: 1 })
  tick(5)
  const { code, token } = b.seat
  const c = peer()
  c.command('resume', { code, token })
  assert.equal(c.last('error').type, 'error')
  b.disconnect()
  const paused = a.state
  assert.deepEqual(a.room.connected, [true, false])
  a.input(9, { attack: true })
  tick(60)
  advance(18_000)
  c.command('resume', { code, token: 'bad' })
  assert.equal(c.seat, undefined)
  c.command('resume', { code, token })
  assert.deepEqual(c.packets.slice(-3).map(m => m.type), ['seat','room','frame'])
  assert.equal(c.seat.seat, 1)
  assert.notEqual(c.seat.token, token)
  assert.deepEqual(c.state, paused)
  assert.deepEqual(a.room.connected, [true, true])
  b.disconnect()
  tick(3)
  assert.equal(c.state.player.action, 'idle')
  assert.equal(c.state.partner.x, paused.partner.x)
  c.input(0, { x: 1 })
  tick(3)
  assert.ok(c.state.partner.x > paused.partner.x)
  c.disconnect()
  const d = peer()
  d.command('resume', { code, token })
  assert.match(d.last('error').message, /重连/)
  advance(30_000)
  d.command('resume', { code, token: c.seat.token })
  assert.equal(d.seat, undefined)
  assert.equal(a.packets.at(-1).type, 'closed')
})

test('战败及时结算，只在双方同意后开启独立新一轮并跳过开场', () => {
  const { a, b, ready, tick } = session()
  ready()
  a.input(1, { x: -1 })
  tick(60*130)
  assert.equal(a.room.phase, 'settled')
  assert.equal(a.state.status, 'lost')
  assert.equal(a.state.player.hp, 0)
  assert.equal(a.state.partner.hp, 0)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.events.filter(e=>e.type==='lost').length, 1)
  const count = a.packets.length
  tick(120)
  assert.equal(a.packets.length, count)
  b.command('retry')
  b.command('retry')
  assert.deepEqual(a.room.retry, [false,true])
  assert.equal(a.room.round, 1)
  a.command('retry')
  assert.equal(a.room.round, 2)
  assert.equal(a.room.phase, 'ready')
  assert.deepEqual(a.room.retry,[false,false])
  assert.equal(a.state.time, 0)
  assert.equal(a.state.boss.hp, a.state.boss.maxHp)
  assert.deepEqual(a.state.events, [])
  b.input(0, { dodge: true })
  tick(3)
  assert.equal(b.state.partner.action,'dodge')
})

test('同服房间数量受限、房间号不重复，回收超时房间和连接绑定', () => {
  const { peer, advance, tick } = session()
  const peers = Array.from({ length:100 }, () => peer())
  for (const p of peers) p.command('create')
  assert.equal(new Set(peers.map(p => p.seat.code)).size, 100)
  const last = peer()
  last.command('create')
  assert.equal(last.packets.at(-1).type, 'error')
  advance(10*60_000)
  tick(1)
  assert.ok(peers.every(p=>p.packets.at(-1).type==='closed'))
  peers[0].command('create')
  last.command('join', { code: peers[0].seat.code })
  assert.deepEqual(last.room.connected, [true,true])
})
