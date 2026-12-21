import test from 'node:test'
import assert from 'node:assert/strict'
import { createAlleyBattle, createStiltBattle, inOil, stepDuoBattle } from '../src/game/combat.ts'
import { AID, updateAid } from '../src/game/aid.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { jointName } from '../src/game/pursuit.ts'

const idle={x:0,z:0}
const step=(s,input=idle)=>stepDuoBattle(s,[input,idle],1/60)
function enlist(s,plan) {
  const a=s.aid
  s.time=20
  updateAid(s,assert.fail)
  const proposal=plan==='relay'?'cutoff':'relay'
  Object.assign(a.question,{answer:true,source:'model',plan:proposal})
  updateAid(s,assert.fail)
  assert.equal(a.question.proposal,proposal)
  Object.assign(a.question,{answer:true,source:'cache',plan})
  updateAid(s,assert.fail)
  assert.deepEqual(a.guest.joint,{plan,source:'缓存'})
  assert.ok(a.log[0].detail.includes(jointName(a.stage,proposal)))
  assert.ok(a.log[1].detail.includes(jointName(a.stage,plan)))
  return a.guest
}

test('油污血咒先铺油再追击，拉绳清油，第二发换人且不重复铺油',()=>{
  const s=createAlleyBattle(),g=enlist(s,'relay')
  Object.assign(s.player,{x:-2.6,z:4})
  s.time+=.3
  updateAid(s,assert.fail)
  assert.equal(g.cast.seat,s.boss.targetSeat)
  assert.ok(inOil(s,s.player))
  assert.equal(s.aid.log.at(-1).result,'铺油')
  step(s,{...idle,interact:true})
  assert.ok(s.alley.sand)
  assert.equal(inOil(s,s.player),false)
  s.alley.sand=0
  s.time=g.cast.hitAt+.4
  updateAid(s,()=>{})
  s.time=g.start+4
  updateAid(s,assert.fail)
  assert.equal(g.cast.seat,1)
  assert.equal(s.alley.pools,undefined)
})

test('封路先预判移动，锁定后即使转向或切换联机视角也不再改落点',()=>{
  for(const make of [createAlleyBattle,createStiltBattle]) {
    const s=make(),g=enlist(s,'cutoff')
    const p=s.partner
    Object.assign(p,{x:3,z:5,action:'run',yaw:Math.PI/2})
    s.time+=.6
    updateAid(s,assert.fail)
    const c=structuredClone(g.cast)
    assert.equal(c.seat,1)
    assert.ok(c.x>p.x && c.z===p.z)
    assert.equal(s.alley?.pools,undefined)
    p.x-=5
    p.yaw=-Math.PI/2
    s.time+=.6
    updateAid(s,assert.fail)
    assert.deepEqual(g.cast,c)
    const remote=fromMySeat(structuredClone(s),1).aid.guest
    assert.deepEqual(remote.cast,{...c,seat:0})
    assert.deepEqual(remote.joint,g.joint)
    s.time=c.hitAt
    updateAid(s,assert.fail)
    assert.equal(s.aid.log.at(-1).result,'落空')
  }
})

test('巨龙避开血丝束缚和石化者，救援者可以躲，直线穿过被捆者也不扣血',()=>{
  const s=createStiltBattle(),g=enlist(s,'relay')
  Object.assign(s.boss,{action:'pounce'})
  Object.assign(s.player,{x:0,z:-1})
  Object.assign(s.partner,{x:0,z:3,stoneUntil:21})
  Object.assign(g,{x:0,z:-6})
  s.stilts.cast={move:'thread',target:0}
  s.time+=.6
  updateAid(s,assert.fail)
  assert.equal(g.cast,undefined)
  delete s.partner.stoneUntil
  updateAid(s,assert.fail)
  assert.equal(g.cast.seat,1)
  s.time=g.cast.hitAt
  updateAid(s,(_,p,n)=>{p.hp-=n})
  assert.deepEqual(s.aid.log.at(-1).damage,[0,12])
})

test('第三发只在主将配合时起手一次，铺沙或点灯可阻止，撤退前必须读完预警',()=>{
  for(const make of [createAlleyBattle,createStiltBattle])for(const stop of ['none','mechanic','stun','late']) {
    const s=make(),g=enlist(s,'cutoff')
    if(s.alley)s.alley.pools=[{x:0,z:0,until:31}]
    else s.stilts.cast={move:'walker',target:0}
    if(stop==='mechanic'){
      if(s.alley)s.alley.sand=3
      else s.stilts.light=1
    }
    if(stop==='stun')s.boss.action='stunned'
    for(let i=1;i<=600;i++) {
      s.time=g.start+i/60
      if(stop==='late' && i>=420 && i<555)continue
      updateAid(s,()=>{})
      if(g.cast?.follow) {
        assert.ok(g.cast.at>=g.start+AID.followAt)
        assert.ok(g.cast.hitAt<g.until)
        assert.ok(Math.abs(g.cast.hitAt-g.cast.at-(s.alley?1.1:1.55))<1e-7)
      }
    }
    assert.equal(s.aid.guest,undefined)
    const casts=s.aid.log.filter(e=>e.damage)
    assert.equal(casts.length,stop==='none'?3:2)
    assert.equal(casts.filter(e=>e.detail.includes('追击')).length,stop==='none'?1:0)
  }
})

test('多段攻击与援军前后命中按猎人分别错峰，保护结束后仍可正常受伤',()=>{
  for(const aidFirst of [false,true])for(const delay of [.4,.6]) {
    const s=createAlleyBattle(),g=enlist(s,'relay')
    Object.assign(s.boss,{x:0,z:0,action:'windup',skill:'spin',duration:aidFirst?delay+1/60:1/60,progress:0})
    Object.assign(s.player,{x:-2,z:0})
    Object.assign(s.partner,{x:2,z:0})
    g.cast={x:-2,z:0,at:s.time-1,seat:0,hitAt:s.time+1/60+(aidFirst?0:delay)}
    g.casts=1
    const hits=[[],[]]
    for(let i=0;i<=Math.round(delay*60)+1;i++) {
      step(s)
      for(const e of s.events)if(e.type==='hit' && e.target==='player')hits[e.seat].push(e.aid?'血咒':'旋刃')
    }
    const expected=aidFirst?['血咒','旋刃']:['旋刃','血咒']
    assert.deepEqual(hits[0],expected.slice(0,delay<AID.hitGap?1:2))
    assert.deepEqual(hits[1],['旋刃'])
  }
})
