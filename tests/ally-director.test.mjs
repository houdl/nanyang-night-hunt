import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { agentUsage, metered, usageSummary } from '../src/game/agentUsage.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { createAlleyBattle, createDuoBattle, allyInput, stepDuoBattle } from '../src/game/combat.ts'

test('共享真人攻守与引滑次数，首次观察两秒，常态每八秒可再问，超过三次仍可决策且缓存不重复计费',async()=>{
  const s=createAlleyBattle('ranger','bomoh')
  const meter=agentUsage()
  const calls=[]
  const brain=allyDirector(1,metered(()=>meter.ally,async(data,signal,report)=>{
    calls.push(data)
    report(calls.length===1?{source:'model',total:14,input:10,output:4}:{source:'cache'})
    return 1
  }))
  brain.input(s)
  s.events=[
    {type:'hit',target:'boss',seat:0},{type:'hit',target:'boss',seat:1},
    {type:'hit',target:'player',seat:0},{type:'hit',target:'boss',seat:0,petMove:'dive'},
    {type:'slip',target:'boss',seat:1},
  ]
  Object.assign(s.boss,{action:'stunned',targetSeat:1})
  s.player.hp=58
  s.time=1.9
  brain.input(s)
  assert.equal(calls.length,0)
  s.time=2
  s.events=[]
  brain.input(s)
  assert.equal(meter.ally.pending,1)
  await flush()
  assert.deepEqual(calls[0],{stage:2,job:'bomoh',mate:'ranger',hp:100,allyHp:58,gap:7,mateGap:2,
    ropeCd:0,hits:1,hurt:1,slips:1,sand:false,weak:true,rage:false,targeted:true,move:'idle'})
  assert.equal(s.partner.allyTactic.source,'model')
  for(const time of [9.99,10,17.99,18,26,34,42,50]) {
    s.time=time
    brain.input(s)
    await flush()
    assert.equal(calls.length,1+Math.floor((time-2)/8))
  }
  assert.equal(s.partner.allyTactic.source,'cache')
  assert.equal(calls[1].hits,0)
  assert.equal(usageSummary(meter).total,'14')
  assert.equal(usageSummary(meter).cache,6)
  assert.equal(usageSummary(meter).calls,1)
})

test('任一方生命不超过 35% 或首领狂暴时缩短至五秒，恢复后按当前战况重算间隔',async()=>{
  const s=createAlleyBattle()
  const times=[]
  const brain=allyDirector(1,async()=>{ times.push(s.time);return 1 })
  async function at(time) {
    s.time=time
    brain.input(s)
    await flush()
  }
  await at(0)
  await at(2)
  s.player.hp=35
  await at(6.99)
  await at(7)
  s.player.hp=36
  await at(12)
  await at(15)
  s.partner.maxHp=200
  s.partner.hp=69
  await at(20)
  s.partner.hp=100
  await at(25)
  s.boss.enraged=true
  await at(26)
  await at(30.99)
  await at(31)
  assert.deepEqual(times,[2,7,15,20,26,31])
})

test('慢回复不并发补发，超时的旧建议不会覆盖本地行动',async()=>{
  const s=createAlleyBattle()
  s.boss.enraged=true
  const pending=Promise.withResolvers()
  const calls=[]
  const brain=allyDirector(0,async()=>{
    calls.push(s.time)
    return calls.length===1 ? pending.promise : 2
  })
  for(const time of [0,2,7,12,17]) {
    s.time=time
    brain.input(s)
  }
  assert.deepEqual(calls,[2])
  pending.resolve(0)
  await flush()
  assert.equal(s.player.allyTactic.source,'local')
  brain.input(s)
  await flush()
  assert.deepEqual(calls,[2,17])
  assert.equal(s.player.allyTactic.choice,2)
})

test('模型三选一确实改变普通按键，紧急闪避优先，不能直接改血量和技能冷却',async()=>{
  for(const choice of [0,1,2]) {
    const s=createAlleyBattle('ranger',choice===2?'healer':'pendekar')
    const brain=allyDirector(1,async()=>choice)
    brain.input(s)
    s.time=2
    brain.input(s)
    await flush()
    Object.assign(s.partner,{x:1,z:1})
    s.boss.hp-=1
    s.player.hp=60
    s.alley.cooldown=choice===2?0:3
    if(choice===1)Object.assign(s.boss,{action:'recover',z:-3})
    const keys=brain.input(s)
    const out=s.partner.allyTactic
    assert.equal(out.choice,choice)
    assert.equal(out.active,true)
    assert.notDeepEqual(keys,allyInput(s,1))
    if(choice===0)assert.ok(keys.z>0)
    if(choice===1)assert.equal(keys.dash,true)
    if(choice===2)assert.equal(keys.counter,true)
    assert.equal(s.player.hp,60)
    assert.equal(s.partner.counterCd,0)
    Object.assign(s.boss,{x:0,z:0,action:'windup',skill:'spin',duration:1,progress:.92})
    const escape=brain.input(s)
    assert.equal(escape.dodge,true)
    assert.equal(s.partner.allyTactic.active,false)
    stepDuoBattle(s,[{x:0,z:0},escape],1/60)
    assert.equal(s.partner.action,'dodge')
  }
})

test('无模型、非法选项、超时、目标已死、跨局和真人接管都不会写入队友战术',async()=>{
  for(const mode of ['off','invalid','fail','late','bossDead','reset','suspend']) {
    const pending=Promise.withResolvers()
    let signal
    const d=allyDirector(1,mode==='off'?undefined:async(o,abort)=>{
      signal=abort
      if(mode==='fail')throw Error('offline')
      return pending.promise
    })
    const s=createAlleyBattle()
    d.input(s)
    s.time=2
    assert.deepEqual(d.input(s),allyInput(s,1))
    if(mode==='late')s.time=18
    if(mode==='bossDead')s.boss.hp=0
    if(mode==='reset')d.reset()
    if(mode==='suspend')d.suspend()
    pending.resolve(mode==='invalid'?4:0)
    await flush()
    if(['suspend','reset'].includes(mode)) {
      assert.ok(signal.aborted)
      assert.equal(s.partner.allyTactic,undefined)
    } else assert.equal(s.partner.allyTactic.source,'local')
    const first=createDuoBattle()
    d.input(first)
    assert.equal(first.partner.allyTactic,undefined)
  }
})
