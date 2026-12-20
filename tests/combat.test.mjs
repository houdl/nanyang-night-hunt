import assert from 'node:assert/strict'
import test from 'node:test'
import { ARENA_RADIUS, RULES, createBattle, stepBattle } from '../src/game/combat.ts'

const idle = { x: 0, z: 0, attack: false, counter: false, dash: false, dodge: false }
const tick = (s, keys) => stepBattle(s, { ...idle, ...keys }, 1 / 60)
const seen = (s, type) => s.events.some(event => event.type === type)

function until(s, done, keys) {
  for (let i = 0; i < 60 * 10; i++) {
    tick(s, keys)
    if (done(s)) return
  }
  assert.fail('10 秒内没有进入预期状态，当前动作为 ' + s.player.action + ' / ' + s.boss.action)
}

test('移动按方向归一化，位移与场地半径均有限制', () => {
  const s = createBattle()
  const p = s.player
  tick(s, { x: 1, z: 1 })
  assert.equal(RULES.speed, 5.8)
  assert.ok(Math.abs(Math.hypot(p.x, p.z - 4) - RULES.speed / 60) < 1e-9)
  for (let i = 0; i < 120; i++) tick(s, { x: 1, z: 1 })
  assert.ok(Math.abs(Math.hypot(p.x, p.z) - ARENA_RADIUS) < 1e-9)
  tick(s, { dodge: true, x: 1, z: 1 })
  assert.ok(Math.hypot(p.x, p.z) <= ARENA_RADIUS + 1e-9)
})

test('蓄力开始后不再跟踪玩家，侧移使小鬼扑空并露出破绽', () => {
  const s = createBattle()
  const b = s.boss
  until(s, () => b.action === 'windup')
  assert.equal(b.attacks, 1)
  assert.equal(b.stealing, false)
  const target = [b.targetX, b.targetZ]
  until(s, () => seen(s, 'miss'), { x: 1 })
  assert.deepEqual([b.x, b.z], target)
  assert.equal(b.action, 'recover')
  assert.equal(s.player.hp, s.player.maxHp)
  const missedAt = s.time
  until(s, () => b.action !== 'recover')
  assert.equal(b.action, 'chase')
  assert.ok(Math.abs(s.time - missedAt - 1) < 1e-9)
})

test('零能量时技能不可用，仍能沿扑击路线无伤翻滚，冷却中不可连闪', () => {
  const s = createBattle()
  const p = s.player
  p.energy = 0
  tick(s, { dash: true })
  assert.ok(seen(s, 'energy'))
  assert.equal(p.dashCd, 0)
  tick(s, { counter: true })
  assert.ok(seen(s, 'energy'))
  assert.equal(p.counterCd, 0)
  until(s, () => s.boss.action === 'pounce')
  tick(s, { z: -1, dodge: true })
  assert.equal(p.dodgeCd, RULES.dodgeCd)
  until(s, () => seen(s, 'evade'))
  assert.equal(p.hp, p.maxHp)
  until(s, () => p.action === 'idle')
  assert.ok(Math.abs(p.z - (4 - RULES.dodgeDistance)) < 1e-9)
  tick(s, { dodge: true })
  assert.equal(p.action, 'idle')
  assert.ok(p.dodgeCd > 0)
})

test('回锋在扑击命中时反击一次，过早使用则只消耗能量', () => {
  for (const early of [false, true]) {
    const s = createBattle()
    const { player: p, boss: b } = s
    const energy = p.energy
    until(s, () => b.action === (early ? 'windup' : 'pounce'))
    tick(s, { counter: true })
    assert.equal(p.counterCd, RULES.counterCd)
    assert.equal(p.energy, energy - RULES.counterCost)
    until(s, () => seen(s, 'hit'))
    assert.equal(p.hp < p.maxHp, early)
    assert.equal(b.hp < b.maxHp, !early)
    const hp = b.hp
    until(s, () => p.action === 'idle')
    assert.equal(b.hp, hp)
  }
})

test('第二扑只窃取现有能量，追击使小鬼掉球，靠近后仅返还一次', () => {
  const s = createBattle()
  const { player: p, boss: b } = s
  p.energy = 16
  until(s, () => seen(s, 'hit'))
  assert.equal(p.energy, 16)
  until(s, () => seen(s, 'steal'))
  assert.equal(b.attacks, 2)
  assert.equal(b.action, 'flee')
  assert.equal(p.energy, 0)
  until(s, () => seen(s, 'drop'), { z: -1, attack: true })
  assert.equal(s.orb.amount, 16)
  assert.equal(p.energy, RULES.attackEnergy)
  assert.equal(b.stealing, false)
  until(s, () => seen(s, 'pickup'), { z: -1 })
  assert.equal(s.orb, null)
  assert.equal(p.energy, 16 + RULES.attackEnergy)
  tick(s)
  assert.equal(s.events.length, 0)
})

test('踏影接三连斩，技能在冷却中只能命中一次，连击回能不超过上限', () => {
  const s = createBattle()
  const { player: p, boss: b } = s
  const start = p.energy
  tick(s, { dash: true })
  assert.equal(p.dashCd, RULES.dashCd)
  assert.equal(p.energy, start - RULES.dashCost)
  until(s, () => seen(s, 'hit'))
  const hp = b.hp
  assert.ok(p.z < 0 && hp < b.maxHp && b.stagger > 0)
  until(s, () => p.action === 'idle', { dash: true })
  assert.equal(b.hp, hp)
  p.energy = p.maxEnergy - 1
  for (const index of [1, 2, 3]) {
    until(s, () => s.events.some(e=>e.type==='hit' && !e.petMove && e.target==='boss'), { attack: true })
    assert.equal(p.combo, index)
    assert.equal(p.energy, p.maxEnergy)
    assert.equal(s.events[0].target, 'boss')
  }
})

test('失衡打断蓄力、放大伤害，狂暴只触发一次且缩短后续蓄力', () => {
  const s = createBattle()
  const b = s.boss
  b.z = 2
  b.stagger = b.maxStagger - 1
  b.hp = Math.floor(b.maxHp * RULES.rageThreshold) + 1
  tick(s, { attack: true })
  assert.equal(b.action, 'windup')
  assert.equal(b.duration, 1.45)
  until(s, () => seen(s, 'stun'))
  assert.ok(seen(s, 'rage') && b.enraged)
  assert.equal(b.action, 'stunned')
  const first = s.events.find(event => event.type === 'hit').amount
  until(s, () => s.time > 1.1)
  until(s, () => seen(s, 'hit'), { attack: true })
  assert.equal(s.events[0].amount, Math.round(first * RULES.weaknessBonus))
  assert.ok(!seen(s, 'rage'))
  until(s, () => b.action === 'windup')
  assert.equal(b.duration, .72)
  assert.equal(b.stagger, 0)
})

test('从开局模拟到胜负，结算只触发一次，重试还原初始状态', () => {
  for (const result of ['won', 'lost']) {
    const s = createBattle()
    const { player: p, boss: b } = s
    for (let i = 0; i < 60 * 60 && s.status === 'playing'; i++) {
      const gap = Math.hypot(b.x - p.x, b.z - p.z)
      // 主动追击并在预警末段格挡可过关。原地只按住普攻会战败。
      const chase = result === 'won' && gap > 1.45
      tick(s, {
        x: chase ? (b.x - p.x) / gap : 0, z: chase ? (b.z - p.z) / gap : 0,
        attack: true, counter: result === 'won' && b.action === 'windup' && b.progress > .8 && !p.counterCd,
      })
    }
    assert.equal(s.status, result)
    assert.equal((result === 'won' ? b : p).action, 'dead')
    assert.ok(seen(s, result))
    const endTime = s.time
    tick(s, { attack: true, dash: true })
    assert.equal(s.time, endTime)
    assert.equal(s.events.length, 0)
    const retry = createBattle()
    assert.equal(retry.status, 'playing')
    assert.equal(retry.player.hp, retry.player.maxHp)
    assert.equal(retry.boss.hp, retry.boss.maxHp)
    assert.equal(retry.player.dashCd, 0)
    assert.equal(retry.orb, null)
  }
})

test('开场可选，幻影同步蓄力，位置锁定后侧移可全避，本体等待至幻影消失', () => {
  assert.deepEqual(createBattle().shades, [])
  const s = createBattle({ opening: true })
  assert.deepEqual(s.shades.map(a => [a.id, a.x, a.z, a.action]), [
    [0, 0, .1, 'idle'], [1, -2.2, -1.35, 'idle'], [2, 2.2, -1.35, 'idle'],
  ])
  for (let i = 1; i < 60 * RULES.shadeWindup; i++) {
    tick(s, { x: 1 })
    for (const shade of s.shades) {
      assert.equal(shade.action, 'windup')
      assert.equal(shade.progress, s.shades[0].progress)
      assert.deepEqual([shade.targetX, shade.targetZ], [0, 4])
    }
  }
  tick(s)
  assert.ok(s.shades.every(a => a.action === 'pounce'))
  until(s, () => s.shades.length === 0)
  assert.ok(Math.abs(s.time - RULES.shadeWindup - RULES.shadePounce) < 1 / 60)
  assert.equal(s.shattered, 0)
  assert.equal(s.player.hp, s.player.maxHp)
  assert.deepEqual([s.boss.x, s.boss.z, s.boss.attacks], [0, -3, 0])
  tick(s)
  assert.notEqual(s.boss.x, 0)
})

test('踏影一招破阵，三只各触发一次击散，回能一次并命中本体，重试重建三只', () => {
  const s = createBattle({ opening: true })
  const formation = s.shades.map(({ id, x, z }) => ({ type: 'shatter', target: 'boss', shadeId: id, x, z }))
  const initial = s.player.energy
  tick(s, { dash: true })
  assert.equal(s.player.energy, initial - RULES.dashCost)
  until(s, () => seen(s, 'break'))
  assert.ok(s.time <= RULES.dashTime)
  assert.deepEqual(s.events.filter(e => e.type === 'shatter'), formation)
  assert.equal(s.events.filter(e => e.type === 'break').length, 1)
  assert.deepEqual(s.shades, [])
  assert.equal(s.player.energy, initial - RULES.dashCost + RULES.shadeReward)
  assert.ok(s.boss.hp < s.boss.maxHp)
  tick(s)
  assert.ok(!seen(s, 'break') && !seen(s, 'shatter'))
  assert.equal(s.boss.attacks, 1)
  assert.equal(s.boss.stealing, false)
  const retry = createBattle({ opening: true })
  assert.equal(retry.shattered, 0)
  assert.equal(retry.shades.length, 3)
  assert.equal(retry.time, 0)
})

test('走近连斩、适时回锋或空能翻滚均可无伤击散全部幻影', () => {
  for (const mode of ['attack', 'counter', 'dodge']) {
    const s = createBattle({ opening: true })
    if (mode === 'dodge') s.player.energy = 0
    const ids = []
    let rewards = 0
    for (let i = 0; i < 150 && s.shades.length; i++) {
      const pounce = s.shades[0].action === 'pounce'
      tick(s, mode === 'attack' ? { attack: true, z: -1 } : { [mode]: pounce })
      for (const e of s.events) {
        if (e.type === 'shatter') ids.push(e.shadeId)
        if (e.type === 'break') rewards++
      }
    }
    assert.deepEqual(ids.sort(), [0, 1, 2], mode)
    assert.equal(rewards, 1, mode)
    assert.equal(s.player.hp, s.player.maxHp, mode)
    assert.ok(s.player.energy <= s.player.maxEnergy)
  }
})

test('未破阵每只只扣 5 点，被命中或漏掉部分幻影不发破阵奖励', () => {
  for (const partial of [false, true]) {
    const s = createBattle({ opening: true })
    let damage = 0
    for (let i = 0; i < 150 && s.shades.length; i++) {
      tick(s, partial ? { z: i < 21 ? -1 : 0, attack: i === 21 } : idle)
      for (const e of s.events) {
        assert.notEqual(e.type, 'break')
        if (e.type === 'hit' && e.target === 'player') damage += e.amount
      }
    }
    assert.equal(s.shades.length, 0)
    assert.equal(s.shattered, partial ? 1 : 0)
    assert.equal(damage, partial ? 10 : 15)
    assert.equal(s.player.hp, s.player.maxHp - damage)
    assert.equal(s.boss.attacks, 0)
    until(s, () => s.boss.attacks === 1)
    assert.equal(s.boss.stealing, false)
  }
})

test('幻影阶段若提前结算，双方死亡路径都不残留幻影或重复发奖', () => {
  for (const result of ['won', 'lost']) {
    const s = createBattle({ opening: true })
    if (result === 'won') {
      s.boss.hp = 1
      tick(s, { dash: true })
    } else s.player.hp = 1
    until(s, () => s.status !== 'playing')
    assert.equal(s.status, result)
    assert.deepEqual(s.shades, [])
    tick(s)
    assert.equal(s.events.length, 0)
  }
})
