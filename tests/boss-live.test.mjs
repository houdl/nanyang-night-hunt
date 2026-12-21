import test from 'node:test'
import assert from 'node:assert/strict'
import { createAlleyBattle, createPursuitBattle, createPursuitAlley, createStiltBattle,
  createLakeBattle, stepDuoBattle } from '../src/game/combat.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { bossDecisions, liveBossDecision, liveBossOrders } from '../src/game/bossDecisions.ts'
import { pursuitDirector } from '../src/game/pursuitDirector.ts'
import { PURSUIT, updatePursuit } from '../src/game/pursuit.ts'
import { AID, updateAid } from '../src/game/aid.ts'

const idle={x:0,z:0}
const oil=()=>createAlleyBattle().boss

test('双鬼各自保留选招，油鬼仔替换任一席不继承旧指令，跨关清空',async()=>{
  for(const dead of [0,1]) {
    const s=createPursuitBattle('ranger','healer')
    s.shades=[]
    const brain=bossDirector(async(data,signal,receipt)=>{
      receipt({source:data.team.self?'cache':'model'})
      return data.team.self
    })
    brain.observe(s)
    s.boss.attacks=s.twin.attacks=2
    s.time=2.5
    brain.observe(s)
    await Promise.resolve()
    const slots=[0,1].map(id=>liveBossDecision(s,id))
    assert.deepEqual(slots.map(d=>[d.boss,d.source,d.choice]),[
      ['金瞳','model','坠影追猎'],['紫瞳','cache','环刃封路'],
    ])
    assert.deepEqual(liveBossOrders(s),{total:1,used:0})
    assert.equal(s.bossReview,undefined)
    assert.equal(liveBossDecision(structuredClone(s),0),undefined)
    const host=1-dead
    const fallen=dead?s.twin:s.boss
    fallen.hp=0
    s.time=PURSUIT.duoAt
    const aid=pursuitDirector()
    for(let i=0;i<3;i++) {
      updatePursuit(s,oil)
      aid.observe(s)
      brain.observe(s)
    }
    const caller=liveBossDecision(s,host),guest=liveBossDecision(s,dead)
    assert.equal(caller.boss,slots[host].boss)
    assert.equal(caller.source,'local')
    assert.equal(caller.status,'援军已到场')
    assert.equal(guest.boss,'油鬼仔')
    assert.equal(guest.status,'已到场')
    assert.deepEqual(liveBossOrders(s),{total:1,used:0})
    s.status='won'
    brain.observe(s)
    const next=createPursuitAlley(s)
    assert.equal(liveBossDecision(next,0),undefined)
    assert.deepEqual(liveBossOrders(next),{total:0,used:0})
  }
})

test('折返滑行未收招时即使后续建议到达，仍展示当轮两段真实伤害',async()=>{
  const s=createAlleyBattle()
  let calls=0
  const brain=bossDirector(async()=>++calls===1?1:2)
  let queued=false,active=false,damage=0
  for(let i=0;i<60*12;i++) {
    stepDuoBattle(s,[idle,idle],1/60)
    brain.observe(s)
    await Promise.resolve()
    const d=liveBossDecision(s,0)
    for(const e of s.events) {
      if(e.target!=='player' || e.type!=='hit' || !['jets','rush','return'].includes(e.cause))continue
      damage+=e.amount
      if(e.cause!=='return')continue
      assert.equal(calls,2)
      assert.equal(d.choice,'油浪折返')
      assert.equal(d.damage,damage)
      assert.equal(d.status,'起手 2/2')
      assert.deepEqual(liveBossOrders(s),{total:2,used:1})
      active=true
    }
    if(d?.choice==='旋浪封巷') {
      assert.equal(d.status,'待起手')
      assert.equal(d.damage,undefined)
      queued=true
      break
    }
  }
  assert.ok(active && queued)
})

test('跨关拒绝支援只在主将的实时求援条目反馈，结算保留应答双方的来源',async()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    const aid=pursuitDirector(async o=>o.decision==='call'?1:0)
    s.time=AID.callAt
    for(let i=0;i<3;i++) {
      updateAid(s)
      aid.observe(s)
      await Promise.resolve()
    }
    assert.equal(liveBossDecision(s,0).status,'援军拒绝')
    assert.equal(liveBossDecision(s,1),undefined)
    assert.deepEqual(liveBossOrders(s),{total:0,used:0})
    s.status='lost'
    aid.observe(s)
    assert.deepEqual(bossDecisions(s).map(d=>d.status),['已发出','已执行'])
  }
})

test('点灯换轮撤销未起手建议，雷链按战斗断链事件更新，结算口径保持一致',async()=>{
  const s=createStiltBattle(),stilt=bossDirector(async()=>0)
  for(const time of [0,.1,.7]){s.time=time;stilt.observe(s)}
  await Promise.resolve()
  assert.equal(liveBossDecision(s,0).status,'待起手')
  s.stilts.cycle++
  stilt.observe(s)
  assert.equal(liveBossDecision(s,0).status,'未执行 · 点灯换轮')
  assert.deepEqual(liveBossOrders(s),{total:1,used:0})

  const lake=createLakeBattle(),dragon=bossDirector(async()=>1)
  for(let i=0;i<60*8;i++) {
    if(lake.lake.move==='storm')lake.partner.x=lake.player.x+8
    stepDuoBattle(lake,[idle,idle],1/60)
    dragon.observe(lake)
    await Promise.resolve()
    if(lake.events.some(e=>e.type==='dragonBreak'))break
  }
  const d=liveBossDecision(lake,0)
  assert.equal(d.choice,'双生雷链')
  assert.equal(d.status,'雷链已断')
  assert.equal(d.damage,undefined)
  assert.deepEqual(liveBossOrders(lake),{total:1,used:1})
  lake.status='won'
  dragon.observe(lake)
  assert.equal(liveBossDecision(lake,0),undefined)
  assert.equal(bossDecisions(lake)[0].status,'已起手')
  assert.deepEqual(liveBossOrders(lake),{total:1,used:1})
})
