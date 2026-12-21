import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { bosses, createAlleyBattle, createBattle, createDuoBattle, createLakeBattle,
  createStiltBattle, stepBattle, stepDuoBattle } from '../src/game/combat.ts'
import { livePetDecision, petDirector } from '../src/game/petDirector.ts'
import { petLedger } from '../src/game/petExperience.ts'

const attack={x:0,z:0,attack:true},idle={x:0,z:0}
function setup(s,...plans) {
  s.shades=[]
  for(const b of bosses(s))Object.assign(b,{z:2,action:'recover',duration:60,hp:1800,maxHp:1800,maxStagger:999})
  const agents=plans.map((plan,seat)=>{
    const job=(seat?s.partner:s.player).job
    return petDirector(seat,petLedger(job,job),plan)
  })
  return (frames,keys=attack,partner=idle)=>{
    for(let i=0;i<frames;i++) {
      if(s.partner)stepDuoBattle(s,[keys,partner],1/60)
      else stepBattle(s,keys,1/60)
      for(const agent of agents)agent.observe(s)
    }
  }
}

test('从自主出击到缓存选招，流萤粉只累加这次出击对双鬼造成的实际伤害',async()=>{
  const s=createDuoBattle('bomoh','ranger')
  s.boss.x=-1
  s.twin.x=1
  const run=setup(s,async(_,signal,report)=>{report({source:'cache'});return 1})
  run(166)
  assert.equal(livePetDecision(s,0).source,'local')
  await flush()
  const read=()=>livePetDecision(s,0)
  assert.deepEqual([read().source,read().choice,read().executed],['cache','流萤粉',false])
  assert.equal(read().damage,undefined)
  run(150)
  assert.equal(read().executed,true)
  assert.equal(read().damage,undefined)
  run(80)
  assert.equal(read().damage,12)
  assert.equal(s.player.petReviews[0].damage,undefined)
  assert.equal(livePetDecision(structuredClone(s),0),undefined)
  assert.equal(livePetDecision(s,1),undefined)
})

test('两只灵宠分别取发问时的搭档招式，过渡出击不能抢占待执行的决策',async()=>{
  const s=createAlleyBattle('pendekar','healer')
  const run=setup(s,async()=>0,async()=>2)
  run(166,attack,attack)
  assert.match(livePetDecision(s,1).observation,/接力.*焰爪连撕/)
  await flush()
  run(180,attack,attack)
  const host=livePetDecision(s,0),guest=livePetDecision(s,1)
  assert.match(host.observation,/花露的藤甲冲撞/)
  assert.match(guest.observation,/赤焰的猛虎扑袭/)
  assert.deepEqual([guest.source,guest.choice,guest.damage],['model','双生棘',6])
  assert.equal(s.player.petStats.casts,2)
  assert.deepEqual([host.source,host.choice,host.executed,host.damage],['model','焰爪连撕',false,undefined])
  run(250,attack,attack)
  assert.equal(livePetDecision(s,0).damage,6)
})

test('第三关的点灯分工和第四关的巨龙分身采用发问时的战况',async()=>{
  for(const s of [createStiltBattle(),createLakeBattle()]) {
    const brain=petDirector(0,petLedger(s.player.job,s.player.job),async()=>2)
    s.time=.5
    brain.observe(s)
    if(s.stilts)s.stilts.marked=1
    if(s.lake)s.lake.move='mirror'
    s.boss.action='windup'
    s.time=3.25
    s.events=[{type:'hit',target:'boss',amount:6}]
    brain.observe(s)
    if(s.stilts)s.stilts.marked=0
    s.boss.action='recover'
    await flush()
    assert.equal(livePetDecision(s,0).observation,s.lake?'巨龙分身中':'主人负责点灯')
  }
})

test('已取消或过期的选招不算出击，也不推断为落空',async()=>{
  for(const cancel of [true,false]) {
    const s=createBattle()
    const run=setup(s,async()=>1)
    run(166)
    await flush()
    if(cancel)delete s.player.petOrder
    else s.time=s.player.petOrder.until+1
    run(1,idle)
    const line=livePetDecision(s,0)
    assert.equal(line.status,cancel?'已取消':'已过期')
    assert.equal(line.executed,false)
    assert.equal(line.damage,undefined)
  }
})

test('记忆选招的远射被护盾拦截，结果不算伤害或模型指令',()=>{
  const s=createBattle({job:'ranger'})
  const run=setup(s,undefined)
  s.boss.z=0
  s.player.petOrder={move:'feathers',source:'memory',until:6}
  run(1)
  run(22,idle)
  s.boss.ward=1.6
  run(80,idle)
  const line=livePetDecision(s,0)
  assert.deepEqual([line.source,line.status,line.damage],['memory','被格挡',undefined])
  assert.equal(s.player.petReviews,undefined)
})
