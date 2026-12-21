import {test} from 'node:test'
import assert from 'node:assert/strict'
import {
  ARENA_RADIUS, STILTS, allyInput, createAlleyBattle, createLakeBattle, createStiltBattle,
  createPursuitAlley, createPursuitBattle, stepDuoBattle,
} from '../src/game/combat.ts'
import { AID, aidCap, aidEnd, inAidArea, reflectAid, updateAid } from '../src/game/aid.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { startTourStage } from '../src/game/tour.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
const step=(s,a=idle,b=idle)=>stepDuoBattle(s,[a,b],1/60)
function summon(s) {
  s.time=AID.callAt
  updateAid(s,assert.fail)
  for(const kind of ['call','answer']) {
    const q=s.aid.question
    assert.equal(q.kind,kind)
    q.answer=true
    q.source='model'
    updateAid(s,assert.fail)
  }
  assert.equal(s.aid.log.length,2)
  assert.equal(s.aid.guest.until,s.time+10)
  return s.aid.guest
}

test('普通雨巷和高脚屋满 20 秒开放一次求援，只有半血油鬼仔可在 12 秒提前呼叫',()=>{
  for(const make of [createAlleyBattle,createStiltBattle]) {
    const s=make()
    s.time=20-2/60
    step(s)
    assert.equal(s.aid.question,undefined)
    step(s)
    assert.equal(s.aid.question.kind,'call')
    s.aid.question.answer=false
    step(s)
    s.time=60
    step(s)
    assert.equal(s.aid.question,undefined)
    assert.equal(s.aid.guest,undefined)
    assert.equal(s.aid.log[0].result,'独自迎战')
    const early=make()
    early.boss.hp=early.boss.maxHp/2
    early.time=12-2/60
    step(early)
    assert.equal(early.aid.question,undefined)
    step(early)
    assert.equal(early.aid.question?.kind,early.alley?'call':undefined)
  }
})

test('逃进雨巷的小鬼在场时不叠加飞头降，援军拒绝后不会重试',()=>{
  const first=createPursuitBattle()
  first.status='escaped'
  first.boss.hp=50
  const s=createPursuitAlley(first)
  s.time=23
  step(s)
  assert.ok(s.twin.hp)
  assert.equal(s.aid.question,undefined)
  s.twin.hp=0
  step(s)
  s.aid.question.answer=true
  step(s)
  assert.equal(s.aid.question.kind,'answer')
  s.aid.question.answer=false
  step(s)
  s.time=55
  step(s)
  assert.equal(s.aid.question,undefined)
  assert.equal(s.aid.guest,undefined)
  assert.equal(s.aid.log.at(-1).result,'拒绝支援')
  assert.equal(s.pursuit.question,undefined)
})

test('飞头降入场后 0.3 秒开始瞄准，第二发轮换到另一名活着的猎人',()=>{
  for(const down of [false,true]) {
    const s=createAlleyBattle(),g=summon(s)
    s.time=g.start+.3-1/60
    updateAid(s,assert.fail)
    assert.equal(g.cast,undefined)
    s.time=g.start+.3
    updateAid(s,assert.fail)
    const first=g.cast
    assert.equal(first.seat,1)
    assert.ok(Math.abs(first.hitAt-g.start-1.4)<1e-7)
    s.time=first.hitAt
    updateAid(s,()=>{})
    s.time+=.6
    updateAid(s,assert.fail)
    s.boss.targetSeat=1
    if(down)s.player.hp=0
    s.time=g.start+4
    updateAid(s,assert.fail)
    assert.equal(g.cast.seat,down?1:0)
    assert.equal(g.casts,2)
  }
})

test('飞头降与油鬼仔的伤害错开，撤退后未落地的血咒不会伤人',()=>{
  const s=createAlleyBattle(),g=summon(s)
  s.time=g.start+.4
  Object.assign(s.boss,{action:'windup',duration:1.1,progress:0})
  updateAid(s,assert.fail)
  assert.equal(g.cast,undefined)
  s.time+=.7
  s.boss.progress=.7/1.1
  updateAid(s,assert.fail)
  const c=g.cast
  reflectAid(s,450)
  s.time=c.hitAt
  updateAid(s,assert.fail)
  assert.equal(s.aid.guest,undefined)
  assert.match(s.aid.log.at(-1).detail,/血咒中断/)
})

test('血咒锁定原地，双方看到相同圆心和各自的目标席位，闪避、格挡和护盾有效',()=>{
  for(const action of ['idle','dodge','guard','shield','walk']) {
    const s=createAlleyBattle()
    const g=summon(s)
    s.time+=.65
    updateAid(s,assert.fail)
    const c=g.cast
    const back=fromMySeat(structuredClone(s),1)
    assert.deepEqual(back.aid.guest.cast,{...c,seat:1-c.seat})
    assert.equal(back.aid.guest.firstSeat,1-c.seat)
    const p=c.seat?s.partner:s.player
    const hp=p.hp
    assert.ok(inAidArea(s,p))
    assert.equal(inAidArea(s,{x:c.x+2.04,z:c.z}),true)
    assert.equal(inAidArea(s,{x:c.x+2.06,z:c.z}),false)
    s.time=c.hitAt-1/60
    assert.equal(allyInput(s,c.seat).dodge,true)
    if(action==='walk')p.z-=3
    if(action==='shield')Object.assign(p,{shield:4,shieldTime:1})
    const keys={...idle,dodge:action==='dodge',counter:action==='guard'}
    step(s,c.seat?idle:keys,c.seat?keys:idle)
    const loss=action==='idle'?10:action==='shield'?6:0
    assert.equal(hp-p.hp,loss,action)
    assert.equal(s.events.filter(e=>e.type==='hit' && e.aid).length,loss?1:0)
    step(s)
    assert.equal(hp-p.hp,loss)
    assert.equal(g.cast.resolved,true)
  }
})

test('潮息从龙影沿预警直达场边，灯架与点灯庇护有效，终关没有再求援',()=>{
  for(const light of [0,1]) {
    const s=createStiltBattle()
    const g=summon(s)
    Object.assign(g,{x:-6,z:-2})
    Object.assign(s.player,{x:2.6,z:-2})
    Object.assign(s.partner,{x:6,z:-2})
    s.stilts.light=light
    s.time+=.7
    updateAid(s,assert.fail)
    const c=g.cast
    const end=aidEnd(g,c)
    assert.ok(Math.abs(Math.hypot(end.x,end.z)-ARENA_RADIUS)<1e-6)
    assert.ok(inAidArea(s,s.player) && inAidArea(s,s.partner))
    assert.equal(inAidArea(s,{x:-7,z:-2}),false)
    assert.equal(inAidArea(s,{x:0,z:-.8}),false)
    s.time=c.hitAt-1/60
    step(s)
    assert.deepEqual([s.player.hp,s.partner.hp],[97,light?97:88])
  }
  const lake=createLakeBattle()
  lake.time=40
  step(lake)
  assert.equal(lake.aid,undefined)
  assert.equal(lake.pursuit,undefined)
})

test('没有追击条件时援军只出两招、十秒离场，过期回执不覆盖本地决策',()=>{
  for(const make of [createAlleyBattle,createStiltBattle]) {
    const s=make()
    s.time=20
    updateAid(s,assert.fail)
    for(let i=0;i<2;i++) {
      s.aid.question.answer=false
      s.time=s.aid.question.until+.1
      updateAid(s,assert.fail)
    }
    assert.ok(s.aid.log.every(l=>l.detail.includes('本地')))
    const g=s.aid.guest
    for(let i=1;i<=600;i++) {
      s.time=g.start+i/60
      updateAid(s,()=>{})
    }
    assert.equal(g.casts,2)
    assert.equal(s.aid.guest,undefined)
    assert.equal(s.aid.log.at(-1).result,'撤离')
  }
})

test('反噬按累计实伤折半，达到 15% 上限撤退。跨关、再战和直接开局分别处理',()=>{
  for(const [make,next,cap] of [[createAlleyBattle,createStiltBattle,225],[createStiltBattle,createLakeBattle,351]]) {
    const s=make()
    summon(s)
    assert.equal(aidCap(s.aid.stage),cap)
    reflectAid(s,9)
    reflectAid(s,3)
    assert.equal(s.aid.wounds,6)
    reflectAid(s,900)
    assert.equal(s.aid.wounds,cap)
    assert.equal(s.aid.guest,undefined)
    const result=next()
    s.status='won'
    startTourStage(result,s,true)
    assert.equal(result.boss.hp,result.boss.maxHp-cap)
    if(result.stilts)assert.equal(result.stilts.hpFloor,result.boss.hp-STILTS.huntLimit)
    result.boss.hp=1
    result.status='lost'
    const retry=next()
    startTourStage(retry,result,false)
    assert.equal(retry.boss.hp,retry.boss.maxHp-cap)
    assert.equal(retry.entryWounds,cap)
    const fresh=next()
    startTourStage(fresh)
    assert.equal(fresh.boss.hp,fresh.boss.maxHp)
    assert.equal(fresh.entryWounds,undefined)
  }
})

test('援军在场时按主将真实扣血计伤，主将死亡即撤退且不阻碍过关',()=>{
  const s=createAlleyBattle()
  summon(s)
  Object.assign(s.boss,{x:0,z:3,hp:5,action:'stunned',duration:4})
  for(let i=0;i<40 && s.status==='playing';i++)step(s,{...idle,attack:true})
  assert.equal(s.status,'won')
  assert.equal(s.aid.wounds,2)
  assert.equal(s.aid.guest,undefined)
  assert.equal(s.aid.question,undefined)
})

test('潮息命中不算飞头降本轮妖术命中',()=>{
  const s=createStiltBattle()
  const calls=[]
  const brain=bossDirector(async o=>{calls.push(o);return 0})
  s.stilts.tactic=0
  let struck=false
  for(let i=0;i<480 && !calls.length;i++) {
    step(s)
    // 保留妖术施放和收招，只让援军打中玩家。
    s.events=s.events.filter(e=>e.type!=='hit' || e.target!=='player')
    if(!struck && s.stilts.executing===0) {
      s.events.push({type:'hit',target:'player',seat:0,amount:12,aid:true})
      struck=true
    }
    brain.observe(s)
  }
  assert.equal(struck,true)
  assert.deepEqual(calls[0].history.slice(0,2),[1,0])
  brain.reset()
})

test('主将与猎人在同一预警内时，援军只打猎人，格挡也不能把反击转给主将',()=>{
  for(const make of [createAlleyBattle,createStiltBattle])for(const guard of [false,true]) {
    const s=make(),g=summon(s)
    Object.assign(s.player,{x:0,z:0})
    Object.assign(s.partner,{x:6,z:6})
    Object.assign(s.boss,{x:0,z:-1.4,action:'recover',duration:3,progress:0})
    if(s.stilts)s.stilts.phase='exposed'
    Object.assign(g,{x:0,z:-6,casts:1,cast:{x:0,z:0,seat:0,at:s.time-1,hitAt:s.time+1/60}})
    assert.ok(inAidArea(s,s.boss))
    step(s,{...idle,counter:guard})
    assert.ok(s.events.some(e=>e.aid && e.seat===0 && e.type===(guard?'guard':'hit')))
    for(let i=0;i<32;i++)step(s)
    assert.equal(s.boss.hp,s.boss.maxHp)
    assert.equal(s.aid.wounds,0)
    assert.equal(s.player.hp,guard?100:s.alley?90:88)
    assert.equal(s.partner.hp,100)
  }
})
