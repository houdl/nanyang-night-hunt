import test from 'node:test'
import assert from 'node:assert/strict'
import { createAlleyBattle, createBattle, createDuoBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { petRoster, petVitals } from '../src/ui/petLifeHud.ts'

test('开场满血与主人的生命无关。单人只显示自己的灵宠，AI 搭档也有独立的灵宠',()=>{
  const s=createBattle({job:'ranger'})
  s.player.hp=3
  assert.deepEqual(petRoster(s),{mine:'ranger',ally:undefined})
  const {hp,maxHp,status}=petVitals(s.player,0)
  assert.deepEqual({hp,maxHp,status},{hp:60,maxHp:60,status:'随行'})
  assert.equal(s.player.petLife,undefined)
  const duo=createAlleyBattle('ranger','healer')
  assert.deepEqual(petRoster(duo),{mine:'ranger',ally:'healer'})
  duo.partner.petLife={hp:17,maxHp:60,action:'retreat'}
  assert.equal(petVitals(duo.partner,1).status,'撤退')
  assert.equal(petVitals(duo.player,1).hp,60)
})

test('同职业联机按原始席位显示名字，客机交换视角后血量与名字仍然对应',()=>{
  const s=createDuoBattle('pendekar','pendekar')
  s.player.petLife={hp:45,maxHp:60,action:'evade'}
  s.partner.petLife={hp:20,maxHp:60,action:'retreat'}
  assert.deepEqual(petRoster(s,0),{mine:'pendekar',ally:'ranger'})
  const guest=fromMySeat(structuredClone(s),1)
  assert.deepEqual(petRoster(guest,1),{mine:'ranger',ally:'pendekar'})
  assert.equal(petVitals(guest.player,2).hp,20)
  assert.equal(petVitals(guest.partner,2).hp,45)
  assert.equal(petVitals(guest.partner,2).status,'闪避')
})

test('倒计时只读战斗时间，等待战斗快照确认归队，主人倒地时休战',()=>{
  const {player}=createBattle()
  const life=player.petLife={hp:0,maxHp:60,action:'down',reviveAt:18.1}
  const read=time=>petVitals(player,time).status
  assert.equal(read(10.1),'8秒归队')
  assert.equal(petVitals(player,10.1).headline,'休养中')
  assert.equal(read(11.1),'7秒归队')
  assert.equal(read(18),'1秒归队')
  assert.equal(read(18.1),'休养')
  assert.equal(life.hp,0)
  player.hp=0
  assert.equal(read(16),'休战')
  assert.equal(petVitals(player,16).headline,'已休战')
  player.hp=100
  player.petLife={hp:30,maxHp:60,action:'follow',revivedAt:18.1}
  assert.equal(read(18.1),'归队')
  assert.equal(petVitals(player,18.1).headline,undefined)
  assert.equal(read(20),'随行')
})

test('按最近一次受伤、治疗或同伴援助更新状态，撤退期间不提示出击',()=>{
  const {player}=createBattle()
  const life=player.petLife={hp:32,maxHp:60,action:'follow',hitAt:0}
  assert.equal(petVitals(player,0).status,'受伤')
  life.healAt=.1
  assert.equal(petVitals(player,.1).status,'回血')
  Object.assign(life,{action:'retreat',aidAt:1,healAt:1})
  assert.equal(petVitals(player,1).status,'受援')
  assert.equal(petVitals(player,2).status,'撤退')
  assert.equal(petVitals(player,2).headline,'撤退中')
  assert.match(petVitals(player,2).note,/疗伤/)
})
