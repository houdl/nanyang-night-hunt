import test from 'node:test'
import assert from 'node:assert/strict'
import { createAlleyBattle, createLakeBattle, createPursuitBattle, createStiltBattle, stepDuoBattle } from '../src/game/combat.ts'
import { updateAid } from '../src/game/aid.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { jointName, updatePursuit } from '../src/game/pursuit.ts'
import { aidNotice, jointNotice } from '../src/ui/aidHud.ts'
import { pursuitStrategy } from '../src/ui/pursuitHud.ts'

test('三关均区分协同提案和实际选招，撤离后收起，末关不展示',()=>{
  for(const s of [createPursuitBattle(),createAlleyBattle(),createStiltBattle()]) {
    const stage=s.aid?.stage??1
    const run=s.aid??s.pursuit
    const tick=()=>s.aid?updateAid(s):updatePursuit(s,()=>createAlleyBattle().boss)
    s.time=21
    s.shades=[]
    tick()
    assert.equal(jointNotice(s),undefined)
    Object.assign(run.question,{answer:true,plan:'relay',source:'model'})
    tick()
    assert.deepEqual(jointNotice(s),{name:jointName(stage,'relay'),source:'提案'})
    Object.assign(run.question,{answer:true,plan:'cutoff',source:['local','model','cache'][stage-1]})
    tick()
    const source=['本地','模型','缓存'][stage-1]
    assert.deepEqual(jointNotice(s),{name:jointName(stage,'cutoff'),source})
    if(!s.aid)assert.match(pursuitStrategy(s,s.boss).note,/油鬼仔负伤/)
    s.time=run.guest?.until??run.assistUntil
    assert.equal(jointNotice(s),undefined)
  }
  assert.equal(jointNotice(createLakeBattle()),undefined)
})

test('协同封路按实际预警区提示两席，保留瞄准对象、倒计时和反噬',()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    s.time=24
    s.aid.wounds=19
    s.aid.guest={x:0,z:-5,yaw:0,start:23,until:33,casts:1,joint:{plan:'cutoff',source:'缓存'},
      cast:{seat:0,x:0,z:0,at:23.3,hitAt:24.41}}
    Object.assign(s.player,{x:5,z:0})
    Object.assign(s.partner,{x:0,z:0})
    const other=fromMySeat(structuredClone(s),1)
    assert.deepEqual(jointNotice(s),jointNotice(other))
    assert.match(aidNotice(s).name,/瞄准你/)
    assert.equal(aidNotice(s).danger,false)
    assert.match(aidNotice(other).name,/瞄准队友/)
    assert.equal(aidNotice(other).danger,true)
    assert.match(aidNotice(other).tip,s.alley?/血咒 0.5 秒.*离开圆圈/:/潮息 0.5 秒.*横移/)
    s.time=s.aid.guest.cast.hitAt
    updateAid(s,()=>{})
    assert.match(aidNotice(s).name,/已化解/)
    assert.match(aidNotice(s).tip,/反噬 19/)
    s.status='won'
    assert.equal(jointNotice(s),undefined)
  }
})

test('两发之后提示玩家用机关防追击，追击锁定后切换到躲避倒计时',()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    s.time=27
    const g=s.aid.guest={x:0,z:-5,yaw:0,start:20,until:30,casts:2,joint:{plan:'relay',source:'模型'}}
    assert.equal(aidNotice(s).name,s.alley?'拉绳防追击':'点灯防追击')
    if(s.alley)s.alley.sand=3
    else s.stilts.light=1
    assert.doesNotMatch(aidNotice(s).name,/防追击/)
    g.casts=3
    g.cast={...s.player,seat:0,at:s.time,hitAt:s.time+1,follow:true}
    assert.match(aidNotice(s).tip,/追击 1.0 秒/)
  }
})

test('预警最后一帧拉绳或点灯可替队友打断追加攻击，常规攻击仍会结算',()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()])for(const follow of [true,false]) {
    const state=structuredClone(s)
    const {player,partner,boss,stilts,aid}=state
    state.time=27
    Object.assign(player,{x:0,z:3})
    Object.assign(partner,stilts?stilts.lamp:{x:-2.6,z:4})
    if(stilts)Object.assign(boss,{x:4,z:4})
    const g=aid.guest={x:0,z:-6,yaw:0,start:20,until:30,casts:follow?3:2,joint:{plan:'relay',source:'模型'},
      cast:{x:0,z:3,seat:0,at:26,hitAt:27+1/60,follow}}
    stepDuoBattle(state,[{x:0,z:0},{x:0,z:0,interact:true}],1/60)
    const last=aid.log.at(-1)
    if(!follow) {
      assert.ok(last.damage[0]>0)
      continue
    }
    assert.equal(player.hp,100)
    assert.equal(g.cast,undefined)
    assert.equal(last.result,'追击中断')
    assert.match(aidNotice(state).name,/追击中断/)
    assert.match(aidNotice(fromMySeat(structuredClone(state),1)).name,/追击中断/)
    state.time=28
    updateAid(state,assert.fail)
    assert.equal(g.cast,undefined)
  }
})
