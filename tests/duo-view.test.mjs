import test from 'node:test'
import assert from 'node:assert/strict'
import { createDuoBattle } from '../src/game/combat.ts'
import { fromMySeat, tweenBattle } from '../src/game/duo.ts'

test('两端以自身为主角显示受击、锁定与能量球，看到相同的 Boss 和全队结果', () => {
  const state = createDuoBattle()
  state.partner.hp = 62
  state.boss.targetSeat = 1
  state.boss.stolenSeat = 0
  state.orb = { seat:0, x:1, z:2, amount:20, readyAt:2 }
  state.twin.targetSeat = 0
  state.twin.stolenSeat = 1
  state.twinOrb = { seat:1, x:3, z:1, amount:35, readyAt:3 }
  state.events = [
    {type:'hit',target:'player',seat:1,amount:15},
    {type:'guard',target:'player',seat:0,bossId:1},
    {type:'won',target:'boss'},
  ]
  const host = fromMySeat(structuredClone(state),0)
  const guest = fromMySeat(structuredClone(state),1)
  assert.deepEqual(host, state)
  assert.equal(guest.player.hp,62)
  assert.deepEqual(guest.partner,host.player)
  assert.equal(guest.boss.hp,host.boss.hp)
  assert.equal(guest.boss.targetSeat,0)
  assert.equal(guest.boss.stolenSeat,1)
  assert.equal(guest.orb.seat,1)
  assert.equal(guest.twin.targetSeat,1)
  assert.equal(guest.twin.stolenSeat,0)
  assert.equal(guest.twinOrb.seat,0)
  assert.equal(guest.events[1].bossId,1)
  assert.equal(guest.player.targetBoss,host.partner.targetBoss)
  assert.equal(guest.twin.x,host.twin.x)
  assert.deepEqual(guest.events.map(e=>e.seat),[0,1,undefined])
})

test('插值沿最短方向旋转，已破幻影不重现，数值只取新快照', () => {
  const before = createDuoBattle()
  before.player.yaw=Math.PI-.1
  const after=structuredClone(before)
  after.player.yaw=-Math.PI+.1
  after.partner.x+=4
  after.boss.hp-=40
  after.twin.z+=2
  after.twin.hp-=30
  after.shades.shift()
  after.shades[0].x+=2
  const mid=tweenBattle(before,after,.5)
  assert.equal(mid.partner.x,before.partner.x+2)
  assert.ok(Math.abs(mid.player.yaw-Math.PI)<1e-8)
  assert.equal(mid.boss.hp,after.boss.hp)
  assert.equal(mid.twin.z,before.twin.z+1)
  assert.equal(mid.twin.hp,after.twin.hp)
  assert.equal(mid.shades.length,2)
  assert.equal(mid.shades[0].x,before.shades[1].x+1)
  assert.equal(tweenBattle(before,after,2),after)
})
