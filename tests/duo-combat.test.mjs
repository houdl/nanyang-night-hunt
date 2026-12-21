import assert from 'node:assert/strict'
import test from 'node:test'
import { ARENA_RADIUS, RULES, bosses, createAlleyBattle, createBattle, createDuoBattle, stepDuoBattle } from '../src/game/combat.ts'

const idle = { x: 0, z: 0, attack: false, counter: false, dash: false, dodge: false }
const tick = (s, a, b) => stepDuoBattle(s, [{ ...idle, ...a }, { ...idle, ...b }], 1 / 60)
const event = (s, type) => s.events.find(e => e.type === type)
const gap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z)
const toward = (a, b) => ({ x: b.x - a.x, z: b.z - a.z })

function until(s, done, first, second) {
  for (let i = 0; i < 60 * 10; i++) {
    tick(s, first, second)
    if (done()) return
  }
  assert.fail('10 秒内没有进入预期状态，当前小鬼动作 ' + s.boss.action)
}

test('只有首关双人有两只小鬼，双方各有位置、锁定、冷却和能量，只推进一份战斗时间', () => {
  for (const other of [createBattle(), createAlleyBattle()]) {
    assert.deepEqual(bosses(other), [other.boss])
    assert.equal(other.twinOrb, undefined)
    assert.equal(other.player.targetBoss, undefined)
  }
  const s = createDuoBattle()
  const { player: p, partner: q } = s
  assert.ok(p.x < 0 && q.x > 0)
  assert.deepEqual([p.targetBoss, q.targetBoss], [0, 1])
  assert.deepEqual(bosses(s).map(b => [b.x, b.z, b.hp, b.targetSeat]), [[-1.6, -3, 440, 0], [1.6, -3, 440, 1]])
  assert.equal(s.boss.hp + s.twin.hp, RULES.duoBossHp)
  assert.equal(s.twinOrb, null)
  q.energy = 0
  tick(s, { x: -1, dodge: true }, { z: -1, dash: true })
  assert.equal(s.time, 1 / 60)
  assert.equal(p.dodgeCd, RULES.dodgeCd)
  assert.equal(p.energy, 70)
  assert.equal(q.dodgeCd, 0)
  assert.equal(q.dashCd, 0)
  assert.equal(event(s, 'energy').seat, 1)
  assert.ok(p.x < -q.x && q.z < p.z)
  assert.equal(s.shades[0].progress, s.time / RULES.shadeWindup)
})

test('任一人可踏影清场，同帧双踏影只破阵一次，双方各回能一次并独立结算伤害与失衡', () => {
  for (const attackers of [[0], [1], [0, 1]]) {
    const s = createDuoBattle()
    tick(s, { dash: attackers.includes(0) }, { dash: attackers.includes(1) })
    until(s, () => event(s, 'break'))
    const seats = type => s.events.filter(e => e.type === type).map(e => e.seat)
    assert.deepEqual(seats('hit'), attackers)
    assert.deepEqual(s.events.filter(e => e.type === 'hit').map(e => e.bossId), attackers)
    assert.deepEqual(seats('break'), [attackers[0]])
    assert.deepEqual(seats('shatter'), Array(3).fill(attackers[0]))
    assert.equal(s.shades.length, 0)
    for (const [id, b] of bosses(s).entries()) {
      assert.equal(b.maxHp - b.hp, attackers.includes(id) ? 24 : 0)
      assert.equal(b.stagger, attackers.includes(id) ? 38 : 0)
    }
    for (const [seat, p] of [s.player, s.partner].entries()) {
      assert.equal(p.energy, 70 - (attackers.includes(seat) ? RULES.dashCost : 0) + RULES.shadeReward)
    }
    tick(s)
    assert.ok(!event(s, 'break'))
    assert.deepEqual(bosses(s).map(b => b.targetSeat), [0, 1])
  }
})

test('两人相向移动、翻滚及贴边挤压时均留有间距', () => {
  const s = createDuoBattle()
  const { player: p, partner: q } = s
  for (let i = 0; i < 130; i++) {
    tick(s, { x: 1, dodge: i === 8 }, { x: i < 25 ? -1 : 1, dodge: i === 8 })
    assert.ok(gap(p, q) >= RULES.playerSpacing - 1e-6)
    for (const a of [p, q]) assert.ok(Math.hypot(a.x, a.z) <= ARENA_RADIUS + 1e-9)
  }
  assert.ok(Math.hypot(q.x, q.z) > ARENA_RADIUS - .01)
})

test('三只幻影总伤害不翻倍，锁定后队友可赶到扑击路径上格挡并反击', () => {
  const s = createDuoBattle()
  const { player: p, partner: q, boss: b } = s
  until(s, () => b.action === 'windup')
  assert.deepEqual([p.hp, q.hp], [100 - 2 * RULES.shadeDamage, 100 - RULES.shadeDamage])
  assert.equal(b.targetSeat, 0)
  const line = [b.targetX, b.targetZ]
  const midpoint = { x: (p.x + b.x) / 2, z: (p.z + b.z) / 2 }
  for (let i = 0; i < 120 && b.action === 'windup'; i++) tick(s, idle, toward(q, midpoint))
  assert.equal(b.action, 'pounce')
  assert.deepEqual([b.targetX, b.targetZ], line)
  until(s, () => event(s, 'guard'), idle, { counter: true })
  assert.equal(event(s, 'guard').seat, 1)
  until(s, () => event(s, 'hit'))
  assert.deepEqual(event(s, 'hit'), { type: 'hit', seat: 1, bossId: 0, target: 'boss', amount: 33, impact:'heavy' })
  assert.deepEqual([p.hp, q.hp], [90, 95])
})

test('双鬼分头追击，错开首扑，分别窃能，队友可替失主追击并代捡一次', () => {
  const s = createDuoBattle()
  const { player: p, partner: q, boss: b, twin } = s
  q.energy = 19
  until(s, () => b.action === 'windup')
  assert.deepEqual([b.duration, twin.duration], [1.45, 1.45 + RULES.twinDelay])
  assert.deepEqual(bosses(s).map(b => b.targetSeat), [0, 1])
  until(s, () => b.action === 'pounce')
  const first = s.time
  until(s, () => twin.action === 'pounce')
  assert.ok(Math.abs(s.time - first - RULES.twinDelay) < 1e-6)
  until(s, () => twin.attacks === 2)
  assert.deepEqual([b.duration, twin.duration], [1.05, 1.05])
  until(s, () => event(s, 'steal'))
  assert.deepEqual(event(s, 'steal'), { type: 'steal', seat: 0, bossId: 0, target: 'player', amount: 35 })
  until(s, () => event(s, 'steal'))
  assert.deepEqual(event(s, 'steal'), { type: 'steal', seat: 1, bossId: 1, target: 'player', amount: 19 })
  assert.deepEqual(bosses(s).map(b => [b.stolenSeat, b.stolen]), [[0, 35], [1, 19]])
  assert.equal(q.energy, 0)
  until(s, () => event(s, 'drop'), { dash: true })
  assert.equal(event(s, 'drop').seat, 0)
  assert.equal(event(s, 'drop').bossId, 1)
  assert.equal(s.twinOrb.seat, 1)
  assert.equal(s.twinOrb.amount, 19)
  assert.equal(s.orb, null)
  assert.equal(b.stolen, 35)
  const orb = s.twinOrb
  const before = p.energy
  until(s, () => event(s, 'pickup'), idle, { x: 1 })
  assert.ok(gap(p, orb) < 1.5 && gap(q, orb) > 1.5)
  assert.equal(event(s, 'pickup').seat, 1)
  assert.equal(q.energy, 19)
  assert.equal(p.energy, before)
  assert.equal(s.twinOrb, null)
  tick(s)
  assert.ok(!event(s, 'pickup'))
})

test('回锋锁定来袭者直到反击结束，再次普攻自动选最近的存活目标', () => {
  const s = createDuoBattle()
  const { player: p, boss, twin } = s
  s.shades.length = 0
  Object.assign(boss, { action: 'recover', x: p.x, z: p.z + 1.2, duration: 2 })
  Object.assign(twin, { action: 'pounce', x: p.x, z: p.z - 1.4, targetX: p.x, targetZ: p.z, duration: .32 })
  until(s, () => event(s, 'guard'), { counter: true })
  assert.equal(event(s, 'guard').bossId, 1)
  assert.equal(p.targetBoss, 1)
  twin.z = p.z - 2
  assert.ok(gap(p, boss) < gap(p, twin))
  until(s, () => event(s, 'hit'))
  assert.deepEqual(event(s, 'hit'), { type: 'hit', target: 'boss', seat: 0, bossId: 1, amount: 33, impact:'heavy' })
  until(s, () => event(s, 'hit'), { attack: true })
  assert.equal(p.targetBoss, 0)
  assert.equal(event(s, 'hit').bossId, 0)
  assert.deepEqual([boss.stagger, twin.stagger], [4, 40])
})

test('换边后自动攻击最近的小鬼，只有血量跌过阈值的一只会狂暴', () => {
  const s = createDuoBattle()
  const { player: p, partner: q, boss, twin } = s
  s.shades.length = 0
  p.x = twin.x
  q.x = boss.x
  twin.hp = Math.floor(twin.maxHp * RULES.rageThreshold) + 1
  tick(s, { dash: true })
  assert.deepEqual([p.targetBoss, q.targetBoss], [1, 0])
  until(s, () => event(s, 'rage'))
  assert.deepEqual(event(s, 'rage'), { type: 'rage', seat: 0, bossId: 1, target: 'boss' })
  assert.deepEqual([boss.enraged, twin.enraged], [false, true])
  assert.equal(boss.hp, boss.maxHp)
})

test('两只同时被击落能量，各自掉球；首只阵亡后不再行动，存活者独立失衡并成为两人目标', () => {
  const s = createDuoBattle()
  s.shades.length = 0
  const { player: p, partner: q, boss, twin } = s
  for (const [seat, b] of bosses(s).entries()) {
    const member = [p, q][seat]
    Object.assign(b, {
      action: 'flee', x: member.x, z: member.z - 1.4, targetX: member.x, targetZ: -3, yaw: Math.PI,
      duration: 2.6, stealing: true, stolenSeat: seat, stolen: seat ? 19 : 35,
    })
    member.energy -= b.stolen
  }
  boss.stagger = 98
  twin.hp = 1
  const cut = { attack: true }
  until(s, () => event(s, 'defeat'), cut, cut)
  assert.deepEqual(s.events.filter(e => e.type === 'drop').map(e => e.bossId), [0, 1])
  assert.deepEqual([s.orb.amount, s.twinOrb.amount], [35, 19])
  assert.deepEqual([s.orb.seat, s.twinOrb.seat], [0, 1])
  assert.equal(event(s, 'stun').bossId, 0)
  assert.deepEqual(event(s, 'defeat'), { type: 'defeat', target: 'boss', seat: 1, bossId: 1 })
  assert.equal(event(s, 'won'), undefined)
  assert.equal(s.status, 'playing')
  assert.deepEqual([p.targetBoss, q.targetBoss], [0, 0])
  assert.deepEqual(bosses(s).map(b => b.action), ['stunned', 'dead'])
  const defeated = { ...twin }
  until(s, () => !s.orb && !s.twinOrb, { z: -1 }, { z: -1 })
  assert.deepEqual(s.events.filter(e => e.type === 'pickup').map(e => e.bossId), [0, 1])
  assert.deepEqual([p.energy, q.energy], [76, 76])
  until(s, () => boss.action === 'chase')
  assert.equal(boss.targetSeat, 1)
  assert.deepEqual(twin, defeated)
})

test('同帧双击杀只报一次首只阵亡和一次胜利，重试重建两只小鬼', () => {
  const s = createDuoBattle()
  s.boss.hp = s.twin.hp = 10
  tick(s, { dash: true }, { dash: true })
  until(s, () => s.status === 'won')
  const results = s.events.filter(e => e.type === 'defeat' || e.type === 'won')
  assert.deepEqual(results.map(e => [e.type, e.bossId]), [['defeat', 0], ['won', 1]])
  assert.deepEqual(bosses(s).map(b => b.action), ['dead', 'dead'])
  const end = s.time
  tick(s)
  assert.deepEqual(s.events, [])
  assert.equal(s.time, end)
  assert.deepEqual(bosses(createDuoBattle()).map(b => b.hp), [440, 440])
})

test('两鬼挤在一起会分开，倒地后不再阻挡活着的小鬼', () => {
  const s = createDuoBattle()
  const { boss, twin } = s
  boss.x = twin.x
  tick(s)
  assert.ok(gap(boss, twin) >= RULES.playerSpacing - 1e-6)
  Object.assign(twin, { x: boss.x, z: boss.z, hp: 0, action: 'dead' })
  tick(s)
  assert.equal(gap(boss, twin), 0)
})

test('一人倒地后输入失效，另一人可独立完成战斗，JSON 快照恢复后每步结果一致', () => {
  const s = createDuoBattle()
  s.player.hp = 1
  until(s, () => !s.player.hp)
  assert.equal(s.status, 'playing')
  assert.equal(s.player.action, 'dead')
  const down = { ...s.player }
  const replay = JSON.parse(JSON.stringify(s))
  for (let i = 0; i < 60 * 60 && s.status === 'playing'; i++) {
    const { partner: q } = s
    const b = bosses(s)[q.targetBoss]
    const distance = gap(q, b)
    const incoming = bosses(s).find(enemy => enemy.action === 'windup' && enemy.progress > .9)
    const dodge = !!incoming && (q.counterCd > 0 || q.energy < RULES.counterCost) && !q.dodgeCd
    const controls = {
      ...(dodge ? { x: Math.cos(incoming.yaw), z: -Math.sin(incoming.yaw) } : distance > 1.4 ? toward(q, b) : idle),
      attack: true, counter: !!incoming && !dodge, dodge, dash: distance > 3,
    }
    const invalid = { x: -1, attack: true, dash: true }
    tick(s, invalid, controls)
    tick(replay, invalid, controls)
    assert.deepEqual(replay, s)
    for (const enemy of bosses(s)) if (enemy.action === 'windup') assert.equal(enemy.targetSeat, 1)
  }
  assert.deepEqual(s.player, down)
  assert.equal(s.status, 'won')
  assert.equal(event(s, 'won').seat, 1)
  assert.deepEqual(bosses(s).map(b => b.hp), [0, 0])
  tick(s)
  assert.deepEqual(s.events, [])
})

test('本体击倒第一人后继续追击生还者，全倒才结算，重试重建双方和幻影', () => {
  const s = createDuoBattle()
  until(s, () => !s.shades.length)
  s.player.hp = s.partner.hp = 1
  until(s, () => !s.player.hp)
  assert.equal(s.status, 'playing')
  assert.equal(s.boss.action, 'recover')
  assert.ok(!event(s, 'lost'))
  until(s, () => s.status === 'lost')
  assert.equal(s.partner.action, 'dead')
  assert.equal(event(s, 'lost').seat, 1)
  assert.ok(!event(s, 'steal'))
  const end = s.time
  tick(s)
  assert.equal(s.time, end)
  assert.deepEqual(s.events, [])
  const retry = createDuoBattle()
  assert.deepEqual([retry.player.hp, retry.partner.hp, retry.shades.length], [100, 100, 3])
})
