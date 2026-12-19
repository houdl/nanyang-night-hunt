import assert from 'node:assert/strict'
import test from 'node:test'
import { ARENA_RADIUS, RULES, createBattle, createDuoBattle, stepDuoBattle } from '../src/game/combat.ts'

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

test('双方各有位置、动作、冷却和能量，只推进一份战斗时间', () => {
  const s = createDuoBattle()
  const { player: p, partner: q } = s
  assert.ok(p.x < 0 && q.x > 0)
  assert.ok(s.boss.hp > createBattle().boss.hp)
  assert.equal(s.boss.hp, RULES.duoBossHp)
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

test('任一人可踏影清场，同帧双踏影只破阵一次，双方各回能一次并叠加伤害和失衡', () => {
  for (const attackers of [[0], [1], [0, 1]]) {
    const s = createDuoBattle()
    tick(s, { dash: attackers.includes(0) }, { dash: attackers.includes(1) })
    until(s, () => event(s, 'break'))
    const seats = type => s.events.filter(e => e.type === type).map(e => e.seat)
    assert.deepEqual(seats('hit'), attackers)
    assert.deepEqual(seats('break'), [attackers[0]])
    assert.deepEqual(seats('shatter'), Array(3).fill(attackers[0]))
    assert.equal(s.shades.length, 0)
    assert.equal(s.boss.maxHp - s.boss.hp, 24 * attackers.length)
    assert.equal(s.boss.stagger, 38 * attackers.length)
    for (const [seat, p] of [s.player, s.partner].entries()) {
      assert.equal(p.energy, 70 - (attackers.includes(seat) ? RULES.dashCost : 0) + RULES.shadeReward)
    }
    tick(s)
    assert.ok(!event(s, 'break'))
    if (attackers.length === 1) assert.equal(s.boss.targetSeat, attackers[0])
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
  assert.deepEqual(event(s, 'hit'), { type: 'hit', seat: 1, target: 'boss', amount: 33 })
  assert.deepEqual([p.hp, q.hp], [90, 95])
})

test('小鬼轮换目标，失主与追击者分开记录，队友可代捡且只返还一次', () => {
  const s = createDuoBattle()
  const { player: p, partner: q, boss: b } = s
  q.energy = 19
  until(s, () => b.action === 'windup')
  assert.equal(b.targetSeat, 0)
  until(s, () => event(s, 'steal'))
  assert.equal(b.targetSeat, 1)
  assert.equal(event(s, 'steal').seat, 1)
  assert.equal(b.stolenSeat, 1)
  assert.equal(q.energy, 0)
  until(s, () => event(s, 'drop'), { dash: true })
  assert.equal(event(s, 'drop').seat, 0)
  assert.equal(s.orb.seat, 1)
  assert.equal(s.orb.amount, 19)
  const orb = s.orb
  const before = p.energy
  until(s, () => event(s, 'pickup'), idle, { x: 1 })
  assert.ok(gap(p, orb) < 1.5 && gap(q, orb) > 1.5)
  assert.equal(event(s, 'pickup').seat, 1)
  assert.equal(q.energy, 19)
  assert.equal(p.energy, before)
  assert.equal(s.orb, null)
  tick(s)
  assert.ok(!event(s, 'pickup'))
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
    const { partner: q, boss: b } = s
    const distance = gap(q, b)
    const controls = {
      ...(distance > 1.4 ? toward(q, b) : idle),
      attack: true, counter: b.action === 'windup' && b.progress > .8, dash: distance > 3,
    }
    const invalid = { x: -1, attack: true, dash: true }
    tick(s, invalid, controls)
    tick(replay, invalid, controls)
    assert.deepEqual(replay, s)
    if (b.action === 'windup') assert.equal(b.targetSeat, 1)
  }
  assert.deepEqual(s.player, down)
  assert.equal(s.status, 'won')
  assert.equal(event(s, 'won').seat, 1)
  assert.equal(s.boss.hp, 0)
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
