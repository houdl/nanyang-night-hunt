import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { createBattle, createAlleyBattle, createStiltBattle, createLakeBattle,
  createPursuitBattle, createPursuitAlley, stepBattle, stepDuoBattle } from '../src/game/combat.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { pursuitDirector } from '../src/game/pursuitDirector.ts'
import { PURSUIT, updatePursuit } from '../src/game/pursuit.ts'
import { AID, updateAid } from '../src/game/aid.ts'
import { bossDecisions } from '../src/game/bossDecisions.ts'

const oil=()=>createAlleyBattle().boss
function settle(s,...directors) {
  assert.equal(s.bossReview,undefined)
  s.status='won'
  for(const d of directors)d.observe(s)
  return bossDecisions(JSON.parse(JSON.stringify(s)))
}

test('四关按真实连招和妖术起手确认执行，只在结算快照下发决策',async()=>{
  const idle={x:0,z:0}
  for(const [s,boss,choice] of [
    [createBattle(),'小鬼','坠影追猎'],[createAlleyBattle(),'油鬼仔','油浪折返'],
    [createStiltBattle(),'飞头降','血丝缠绕'],[createLakeBattle(),'珍尼湖巨龙','深渊漩涡'],
  ]) {
    const d=bossDirector(async data=>data.stage===4?2:data.stage===2?1:0)
    const hits=[]
    let firstPlan
    for(let frame=0;frame<60*18;frame++) {
      if(s.partner)stepDuoBattle(s,[idle,idle],1/60)
      else stepBattle(s,idle,1/60)
      firstPlan??=s.boss.plan
      for(const e of s.events)if(e.type==='hit' && e.target==='player')hits.push({...e,at:s.time,plan:s.boss.plan})
      d.observe(s)
      if(frame%6===0)await Promise.resolve()
    }
    assert.equal(s.status,'playing')
    const rows=settle(s,d)
    assert.equal(rows[0].boss,boss)
    assert.equal(rows[0].source,'model')
    assert.equal(rows[0].choice,choice)
    assert.equal(rows[0].executed,true)
    assert.equal(rows[0].status,s.lake || s.stilts?'已起手':'起手 2/2')
    assert.ok(rows[0].time>0 && rows[0].time<3)
    assert.ok(rows[0].observation.length>0)
    assert.ok(rows.every(row=>row.regular && (row.executed || row.status.startsWith('未执行 · ') && row.damage===undefined)))
    // 第二次回复可以早于第一套收招。按实际连招对象区分前后两套。
    const first=hits.filter(e=>!e.plan || e.plan===firstPlan)
    // 前两关都有开场教学招式。血丝在结束帧扣血，漩涡对两席持续扣血但追击龙息不算。
    const actual=first.filter(e=>s.lake?e.cause==='vortex':s.stilts?e.cause==='thread':
      s.alley?['jets','rush','return'].includes(e.cause):['slam','steal'].includes(e.cause) && e.at>=first.find(h=>h.cause==='slam').at)
    assert.ok(actual.length && actual.length<first.length)
    assert.equal(rows[0].damage,actual.reduce((n,e)=>n+e.amount,0))
    if(s.alley)assert.ok(actual.some(e=>e.cause==='return'))
    if(s.lake)assert.equal(new Set(actual.map(e=>e.seat)).size,2)
  }
})

test('同名双鬼连招只归属本席的真实扣血，排除本地同招、援军、幻影、格挡和重复观察',async()=>{
  const s=createPursuitBattle('ranger','healer')
  const d=bossDirector(async()=>0)
  s.shades=[]
  d.observe(s)
  const ghosts=[s.boss,s.twin]
  s.time=2.5
  for(const b of ghosts)b.attacks++
  d.observe(s)
  await flush()
  s.time=3
  for(const b of ghosts) {
    b.action='windup'
    b.plan.step=1
    b.skill='slam'
  }
  d.observe(s)
  const hit={type:'hit',target:'player',cause:'slam',seat:0,bossId:0,amount:8}
  s.time=4
  s.events=[hit,{...hit,seat:1,amount:6},{...hit,bossId:1,amount:4},
    {...hit,aid:true},{...hit,flood:true},{...hit,cause:'shade'},{...hit,cause:'claws'},
    {...hit,target:'boss'},{...hit,type:'absorb'},{...hit,type:'guard'},{...hit,cause:undefined}]
  for(const b of ghosts)b.action='recover'
  d.observe(s)
  d.observe(s)
  // 金瞳本地重砸同名，紫瞳在致命一帧完成 AI 选定的第二招。
  s.time=5
  s.events=[]
  for(const b of ghosts)b.action='windup'
  s.twin.plan.step=2
  delete s.twin.skill
  d.observe(s)
  s.time=6
  s.events=[hit,{...hit,bossId:1,cause:'steal',amount:2}]
  s.status='lost'
  d.observe(s)
  assert.deepEqual(bossDecisions(s).map(r=>[r.boss,r.damage]),[['金瞳',14],['紫瞳',6]])
})

test('双鬼分席保留原观察和缓存来源，客串替换倒地者不改名或冒领连招',async()=>{
  for(const slot of [0,1]) {
    const s=createPursuitBattle('ranger','healer')
    s.shades=[]
    const d=bossDirector(async (data,_,receipt)=>{
      receipt({source:data.team.self?'cache':'model'})
      return data.team.self
    })
    const q=pursuitDirector(async o=>o.decision==='call'?1:2)
    d.observe(s)
    const ghosts=[s.boss,s.twin]
    s.time=2.5
    s.player.x=-2
    s.partner.x=2
    for(const b of ghosts)b.attacks++
    d.observe(s)
    await flush()
    s.player.x=1
    ghosts[slot].hp=0
    ghosts[1-slot].plan.step=1
    s.time=PURSUIT.duoAt
    for(let i=0;i<3;i++) {
      updatePursuit(s,oil)
      q.observe(s)
      d.observe(s)
      await flush()
    }
    assert.equal([s.boss,s.twin][slot].kind,'minyak')
    const rows=settle(s,q,d)
    assert.deepEqual(rows.slice(0,2).map(r=>[r.boss,r.time,r.source,r.executed]),[
      ['金瞳',2.5,'model',slot!==0],['紫瞳',2.5,'cache',slot!==1],
    ])
    assert.match(rows[0].observation,/相距约 4 米/)
    assert.equal(rows[1-slot].status,'起手 1/2')
    assert.equal(rows[slot].status,'未执行 · 首领倒地')
    assert.equal(rows[2].boss,rows[1-slot].boss)
    assert.match(rows[2].choice,/提议窃能追击/)
    assert.equal(rows[3].boss,'油鬼仔')
    assert.match(rows[3].choice,/选择滑行封路/)
    assert.equal(rows[3].status,'已到场')
    assert.deepEqual(bossDecisions(createPursuitAlley(s)),[])
  }
})

test('雨巷和高脚屋援军可拒绝，超时选用规则时只记录最终生效的判断',async()=>{
  for(const s of [createAlleyBattle(),createStiltBattle()]) {
    const q=pursuitDirector(async(o,_,receipt)=>{
      receipt({source:'cache'})
      return o.decision==='answer'?1:2
    })
    s.time=AID.callAt
    updateAid(s)
    q.observe(s)
    await flush()
    updateAid(s)
    q.observe(s)
    await flush()
    s.time=s.aid.question.until+.1
    s.player.hp=s.partner.hp=15
    updateAid(s)
    const rows=settle(s,q)
    assert.equal(rows.length,2)
    assert.equal(rows[0].source,'cache')
    assert.match(rows[0].observation,/目标生命 100%/)
    assert.equal(rows[1].boss,s.stilts?'珍尼湖巨龙':'飞头降')
    assert.equal(rows[1].source,'local')
    assert.match(rows[1].observation,/15%/)
    assert.equal(rows[1].choice,'拒绝支援')
    assert.equal(s.aid.guest,undefined)
  }
})

test('建议逃跑时仍受失衡限制，解除失衡真正开始逃跑才计执行',()=>{
  for(const allowed of [true,false]) {
    const s=createPursuitBattle()
    const q=pursuitDirector()
    s.shades=[]
    s.boss.hp=10
    s.boss.action='stunned'
    updatePursuit(s,oil)
    q.observe(s)
    updatePursuit(s,oil)
    if(allowed) {
      s.boss.action='chase'
      updatePursuit(s,oil)
    }
    const [row]=settle(s,q)
    assert.equal(row.choice,'逃往雨巷')
    assert.equal(row.source,'local')
    assert.equal(row.executed,allowed)
  }
})
