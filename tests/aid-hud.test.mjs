import test from 'node:test'
import assert from 'node:assert/strict'
import { AID, aidCap, aidName, carryAidWounds, reflectAid, updateAid } from '../src/game/aid.ts'
import { createAlleyBattle, createStiltBattle, createLakeBattle, createPursuitAlley, createPursuitBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { combatCues } from '../src/audio/cues.ts'
import { aidBrief, aidButtonY, aidNotice, aidResult } from '../src/ui/aidHud.ts'

function summon(s) {
  s.time=AID.callAt
  updateAid(s)
  assert.match(aidNotice(s).tip,/求援/)
  for(const kind of ['call','answer']) {
    assert.equal(s.aid.question.kind,kind)
    Object.assign(s.aid.question,{answer:true,source:'model'})
    s.time+=.1
    updateAid(s)
  }
}

test('两关地图说明和战斗提示一致，援军预警以实际站位为准，命中后恢复反噬进度',()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    const {stage}=s.aid
    assert.equal(aidNotice(s),undefined)
    assert.ok(aidBrief(stage).includes(aidName(stage)))
    assert.match(aidBrief(stage),stage===2?/20 秒.*50%.*12 秒.*血咒圈/:/20 秒.*灯架 2 米.*潮息/)
    summon(s)
    assert.equal(aidNotice(s).status,'10 秒')
    assert.match(aidNotice(s).name,/助战/)
    reflectAid(s,111)
    assert.ok(aidNotice(s).tip.includes('55/'+aidCap(stage)))
    s.time+=.7
    updateAid(s)
    const c=s.aid.guest.cast
    const target=c.seat?s.partner:s.player,other=c.seat?s.player:s.partner
    const read=seat=>aidNotice(fromMySeat(structuredClone(s),seat))
    assert.match(read(c.seat).name,/瞄准你/)
    assert.match(read(1-c.seat).name,/瞄准队友/)
    assert.match(read(c.seat).tip,stage===2?/离开圆圈/:/横移/)
    Object.assign(other,{x:c.x,z:c.z})
    assert.equal(read(1-c.seat).danger,true)
    Object.assign(target,{x:9,z:0})
    assert.equal(read(c.seat).danger,false)
    s.time=c.hitAt
    updateAid(s,()=>{})
    assert.match(aidNotice(s).tip,/反噬/)
    s.time=s.aid.guest.until
    updateAid(s)
    if(stage===2) {
      assert.equal(aidNotice(s).status,'撤离')
      s.time+=2
    }
    assert.equal(aidNotice(s),undefined)
    assert.equal(aidResult(s),'')
    s.status='won'
    assert.match(aidResult(s),/55 点生命/)
  }
})

test('雨巷战报合并夜市决定和本关援军记录，援军伤害不计入油鬼仔的滑行',()=>{
  const first=createPursuitBattle()
  first.time=42
  first.status='won'
  first.pursuit.log.push({stage:1,time:25,name:'小鬼',result:'请求支援',detail:'夜市'})
  const s=createPursuitAlley(first),log=battleLog()
  summon(s)
  s.time+=.7
  updateAid(s)
  s.boss.action='windup'
  s.time=s.aid.guest.cast.hitAt
  updateAid(s,(_s,p,amount)=>{
    p.hp-=amount
    s.events.push({type:'hit',target:'player',seat:p===s.player?0:1,aid:true,amount})
  })
  log.observe(s)
  assert.equal(log.boss.at(-1).time,25)
  assert.equal(log.boss.find(e=>e.name==='血咒').time,42+s.time)
  assert.equal(log.boss.find(e=>e.name==='滑行').result,'起手')
  const before=log.revision
  log.observe(structuredClone(s))
  assert.equal(log.revision,before)
  assert.equal(log.boss.filter(e=>e.result==='请求支援').length,2)
})

test('高脚屋和珍尼湖带伤开场只记一次，超时隐藏提示，巨龙没有求援提示',()=>{
  for(const [s,next] of [[createAlleyBattle(),createStiltBattle()],[createStiltBattle(),createLakeBattle()]]) {
    s.status='won'
    s.aid.wounds=99
    carryAidWounds(next,s,true)
    const log=battleLog()
    for(let i=0;i<2;i++)log.observe(structuredClone(next))
    assert.equal(log.boss.filter(row=>row.result==='−99' && row.time===0).length,1)
    assert.equal(aidNotice(next).name,aidName(s.aid.stage))
    assert.equal(aidNotice(next).status,'−99')
    next.time=3.5
    assert.equal(aidNotice(next),undefined)
    if(next.lake)assert.equal(next.aid,undefined)
  }
})

test('同一份房间快照不重复播放助战、预警和释放音效',()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    const audio=[],cue=combatCues(id=>audio.push(id))
    const play=()=>{cue(s,0);cue(structuredClone(s),0)}
    summon(s)
    play()
    s.time+=.7
    updateAid(s)
    play()
    s.time=s.aid.guest.cast.at+.4
    play()
    s.time=s.aid.guest.cast.hitAt
    updateAid(s,()=>{})
    play()
    assert.deepEqual(audio,s.alley?['summon','warning','wisps','burst']:['summon','warning','splash'])
  }
})

test('血咒剩余时间只算到落地。走出圈、格挡与拒绝求援有不同反馈',()=>{
  for(const walk of [true,false]) {
    const s=createAlleyBattle()
    summon(s)
    s.time+=.4
    updateAid(s)
    const c=s.aid.guest.cast
    s.time=c.hitAt-.36
    assert.match(aidNotice(s).tip,/血咒 0.4 秒/)
    const p=c.seat?s.partner:s.player
    if(walk)p.z+=4
    else p.action='guard'
    s.time=c.hitAt
    updateAid(s,()=>{})
    assert.equal(aidNotice(s).name,walk?'血咒落空':'血咒已化解')
    s.time+=1.7
    assert.equal(aidNotice(s).name,'飞头降助战')
  }
  const s=createAlleyBattle()
  s.time=AID.callAt
  updateAid(s)
  s.aid.question.answer=true
  updateAid(s)
  s.aid.question.answer=false
  updateAid(s)
  assert.equal(aidNotice(s).status,'拒绝支援')
  s.time+=2
  assert.equal(aidNotice(s),undefined)
})

test('两端区分援军原先瞄准的人和实际受伤的人，重连后仍按本机席位展示',()=>{
  for(const make of [createAlleyBattle,createStiltBattle]) {
    const s=make()
    summon(s)
    s.time+=.7
    updateAid(s)
    const c=s.aid.guest.cast
    const target=c.seat?s.partner:s.player
    const mate=c.seat?s.player:s.partner
    Object.assign(mate,{x:c.x,z:c.z})
    Object.assign(target,{x:9,z:0})
    s.time=c.hitAt
    updateAid(s,(_,p,n)=>{p.hp-=n})
    const loss=100-mate.hp
    assert.ok(loss>0)
    assert.equal(target.hp,100)
    delete s.aid.guest
    const read=seat=>{
      const log=battleLog()
      log.observe(fromMySeat(structuredClone(s),seat))
      return log.boss.find(e=>e.name===(s.alley?'血咒':'潮息')).result
    }
    assert.equal(read(c.seat),'队友 −'+loss)
    assert.equal(read(1-c.seat),'你 −'+loss)
  }
})

test('血咒和潮息预警期间，机关提示避开猎人头顶准星，出招后复位',()=>{
  const view={project:()=>[720,481]}
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    summon(s)
    s.time+=.7
    updateAid(s)
    assert.ok(aidButtonY(s,view,725,480,688)<424)
    assert.equal(aidButtonY(s,view,400,480,688),480)
    s.aid.guest.cast.resolved=true
    assert.equal(aidButtonY(s,view,725,480,688),480)
  }
})
