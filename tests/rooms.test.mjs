import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRooms } from '../server/rooms.mjs'
import { ALLEY, RULES } from '../src/game/combat.ts'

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

function alleySession() {
  const room = session()
  const { a, b } = room
  a.command('create', { stage: 2, character: { cloth: 2 } })
  b.command('join', { code: a.seat.code, stage: 1, character: { cloth: 4 } })
  a.command('start')
  return room
}

const framesOf = peer => peer.packets.filter(m => m.type === 'frame')
const eventsOf = peer => framesOf(peer).flatMap(m => m.state.events)

test('房主可直接开第二关，F 仅在双方就绪后开战，短按铺沙与滑倒只同步一次', () => {
  const { a, b, tick } = alleySession()
  assert.equal(a.room.stage, 2)
  assert.equal(a.room.phase, 'intro')
  assert.deepEqual(a.room, b.room)
  assert.deepEqual(b.room.characters.map(c => c.cloth), [2,4])
  assert.equal(b.state.boss.maxHp, ALLEY.bossHp)
  assert.deepEqual(b.state.shades, [])
  a.command('ready')
  a.input(0, { interact: true })
  b.command('ready')
  b.input(0, { interact: 'true' })
  tick(30)
  assert.equal(a.room.phase, 'ready')
  assert.equal(b.state.time, 0)
  assert.equal(b.state.alley.sand, 0)
  b.input(1, { interact: true })
  b.input(2, { interact: false })
  assert.equal(a.room.phase, 'active')
  tick(3)
  assert.equal(a.state.alley.ropeX, ALLEY.ropeX)
  assert.ok(a.state.alley.sand > 0 && a.state.alley.cooldown > 0)
  tick(60*3)
  assert.equal(a.state.boss.action, 'stunned')
  assert.equal(a.state.alley.sand, 0)
  assert.equal(a.state.player.hp, 100)
  tick(60*6)
  assert.deepEqual(framesOf(a), framesOf(b))
  const effects = eventsOf(a).filter(e => e.type === 'sand' || e.type === 'slip')
  assert.deepEqual(effects.map(e => [e.type, e.seat]), [['sand',1],['slip',0]])
  assert.equal(effects[0].x, ALLEY.ropeX)
  assert.ok(Math.abs(Math.hypot(effects[1].x, effects[1].z) - ALLEY.sandRadius) < 1e-6)
})

test('第二关开场任一席位断线后等真人开战，AI 代拉绳，重连后只接受新连接的输入', () => {
  for (const index of [0,1]) {
    const { a, b, tick, peer, advance } = alleySession()
    const bot = [a,b][index], human = [b,a][index]
    const actor = index ? 'partner' : 'player'
    const { code, token } = bot.seat
    const replacement = peer()
    replacement.command('resume', { code, token })
    assert.equal(replacement.seat, undefined)
    human.command('ready')
    bot.disconnect()
    const offlineCount = bot.packets.length
    tick(15)
    assert.equal(human.room.phase, 'ready')
    assert.equal(human.state.time, 0)
    assert.equal(human.room.connected[index], false)
    human.input(0, { attack: true })
    tick(90)
    assert.equal(bot.packets.length, offlineCount)
    assert.equal(human.room.phase, 'active')
    assert.ok(human.state.time > 1)
    assert.equal(eventsOf(human).find(e => e.type === 'sand').seat, index)
    const before = human.state
    advance(20_000)
    replacement.command('resume', { code, token })
    assert.equal(replacement.seat.seat, index)
    assert.notEqual(replacement.seat.token, token)
    assert.deepEqual(replacement.room.connected, [true,true])
    assert.deepEqual(replacement.state, before)
    assert.deepEqual(replacement.state, human.state)
    bot.input(100, { x: -1 })
    assert.equal(bot.last('error').type, 'error')
    replacement.input(0, { x: 1 })
    tick(6)
    const dx = human.state[actor].x - before[actor].x
    assert.ok(Math.abs(dx - .1*RULES.speed) < 1e-8)
    assert.deepEqual(replacement.state, human.state)
    replacement.disconnect()
    const stranger = peer()
    stranger.command('resume', { code, token })
    assert.equal(stranger.seat, undefined)
    stranger.command('join', { code })
    assert.match(stranger.last('error').message, /开战/)
  }
})

test('第二关 30 秒到期后不能凭旧令牌取代 AI，留在房间的玩家仍可继续战斗', () => {
  const { a, b, peer, advance, tick } = alleySession()
  const { code, token } = b.seat
  a.command('ready')
  b.command('ready')
  a.input(0, { attack: true })
  tick(6)
  b.disconnect()
  const before = a.state.time
  advance(30_000)
  const c = peer()
  for (const expired of [token, null]) {
    c.command('resume', { code, token: expired })
    assert.match(c.last('error').message, /重连/)
    assert.equal(c.seat, undefined)
  }
  tick(180)
  assert.equal(a.last('closed'), undefined)
  assert.ok(a.state.time > before)
  assert.deepEqual(a.room.connected, [true,false])
  assert.ok(eventsOf(a).some(e => e.type === 'hit' && e.seat === 1 && e.target === 'boss'))
})

test('第二关托管席位已过期时，最后一名真人仍有自己的 30 秒重连期，无人在线时战斗冻结', () => {
  const { a, b, peer, advance, tick } = alleySession()
  const { code, token } = a.seat
  a.command('ready')
  b.command('ready')
  a.input(0, { interact: true })
  tick(6)
  b.disconnect()
  advance(30_000)
  tick(3)
  const current = a.state
  a.disconnect()
  tick(60)
  advance(28_999)
  const c = peer()
  c.command('resume', { code, token })
  assert.equal(c.seat.seat, 0)
  assert.deepEqual(c.room.connected, [true,false])
  assert.deepEqual(c.state, current)
  tick(3)
  assert.ok(c.state.time > current.time)
  c.disconnect()
  advance(30_000)
  tick(1)
  const d = peer()
  d.command('resume', { code, token:c.seat.token })
  assert.equal(d.seat, undefined)
  assert.match(d.last('error').message, /不存在|已结束/)
})

test('第一关获胜后双方可改票，只有一致选择 next 才保留原队进入第二关开场', () => {
  const { a, b, ready, tick } = session()
  ready()
  const members = a.room.characters
  const seats = [a.seat, b.seat]
  a.command('next')
  b.command('next')
  assert.equal(a.room.stage, 1)
  // 只根据服务器快照移动、踏影和连斩，走完一次真实的首关结算。
  for (let seq=0; seq<900 && a.room.phase !== 'settled'; seq++) {
    const { player, partner, boss } = a.state
    for (const [client, p] of [[a,player],[b,partner]]) {
      const dx = boss.x-p.x, dz = boss.z-p.z, d = Math.hypot(dx,dz)
      client.input(seq, { x: d>1.4 ? dx/d : 0, z: d>1.4 ? dz/d : 0, attack: true, dash: seq===0 })
    }
    tick(3)
  }
  assert.equal(a.state.status, 'won')
  assert.equal(a.room.phase, 'settled')
  a.command('next')
  a.command('next')
  b.command('retry')
  assert.deepEqual(b.room.next, [true,false])
  assert.deepEqual(b.room.retry, [false,true])
  assert.equal(b.room.round, 1)
  b.command('next')
  assert.equal(b.room.round, 2)
  assert.equal(b.room.stage, 2)
  assert.equal(b.room.phase, 'intro')
  assert.deepEqual(a.room, b.room)
  assert.deepEqual(a.room.characters, members)
  assert.deepEqual([a.seat, b.seat], seats)
  assert.deepEqual(a.room.next, [false,false])
  assert.deepEqual(a.room.retry, [false,false])
  assert.equal(a.state.boss.hp, ALLEY.bossHp)
  assert.equal(a.state.time, 0)
  assert.deepEqual(a.state.events, [])
  a.command('ready')
  b.command('ready')
  tick(60)
  assert.equal(a.room.phase, 'ready')
  a.input(0, { interact: true })
  tick(3)
  assert.equal(a.state.events[0].type, 'sand')
  assert.deepEqual(a.state, b.state)
})

test('第一关战败不能跳关，第二关双方在线时重试须双确认，离线席位由 AI 补位再战', () => {
  const first = session()
  first.ready()
  first.a.input(0, { interact: true })
  first.tick(6)
  assert.equal(first.a.room.phase, 'ready')
  assert.equal(first.a.state.time, 0)
  first.a.input(1, { attack: true })
  first.tick(60*100)
  assert.equal(first.a.state.status, 'lost')
  first.a.command('next')
  first.b.command('next')
  assert.equal(first.a.room.stage, 1)
  assert.equal(first.a.room.phase, 'settled')
  assert.deepEqual(first.a.room.next, [false,false])

  const { a, b, tick } = alleySession()
  a.command('ready')
  b.command('ready')
  const initial = a.state
  for (const round of [1,2]) {
    a.input(0, { interact: true })
    a.command('retry')
    b.command('retry')
    assert.equal(a.room.phase, 'active')
    tick(60*60)
    assert.equal(a.room.phase, 'settled')
    assert.equal(a.state.status, 'lost')
    a.command('next')
    b.command('next')
    assert.deepEqual(a.room.next, [false,false])
    a.command('retry')
    assert.deepEqual(a.room.retry, [true,false])
    assert.equal(a.room.round, round)
    if (round === 1) b.command('retry')
    else b.disconnect()
    assert.equal(a.room.round, round+1)
    assert.equal(a.room.phase, 'ready')
    assert.equal(a.room.stage, 2)
    assert.deepEqual(a.room.retry, [false,false])
    assert.deepEqual(a.state, initial)
  }
  a.input(0, { attack: true })
  tick(120)
  assert.equal(a.room.phase, 'active')
  assert.equal(a.state.alley.ropeX, ALLEY.ropeX)
})
