import assert from 'node:assert/strict'
import test from 'node:test'
import {
  bosses, createBattle, createDuoBattle, createAlleyBattle, createStiltBattle, stepBattle, stepDuoBattle,
} from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle={x:0,z:0,attack:false,dash:false,counter:false,dodge:false}
const attack={...idle,attack:true},special={...idle,dash:true}
function still(s) {
  s.shades=[]
  for(const b of bosses(s)) Object.assign(b,{action:'recover',duration:10,z:2})
  return s
}
function run(s,frames,first=idle,second=idle) {
  const events=[]
  for(let i=0;i<frames;i++) {
    if(s.partner) stepDuoBattle(s,[first,second],1/60)
    else stepBattle(s,first,1/60)
    events.push(...s.events)
  }
  return events
}
const hits=events=>events.filter(e=>e.type==='hit' && e.target==='boss' && !e.petMove)

test('连斩第三刀与踏影为重击，灵宠的追击不计入玩家连击',()=>{
  const s=still(createBattle())
  const events=run(s,80,attack)
  assert.deepEqual(hits(events).map(e=>[e.amount,e.impact]),[[10,'light'],[12,'light'],[17,'heavy']])
  assert.ok(events.some(e=>e.petMove && e.type==='hit'))
  assert.ok(events.every(e=>!e.petMove || !e.impact))
  assert.equal(hits(run(still(createBattle()),16,special))[0].impact,'heavy')
})

test('标记和失衡只在加成落实到伤害后提示暴击，残血上限与取整不会虚报',()=>{
  for(const [condition,amount,impact] of [
    [{mark:1},13,'critical'],
    [{action:'stunned'},16,'critical'],
    [{mark:1,action:'stunned'},20,'critical'],
    [{mark:1,hp:10},10,'light'],
    [{action:'stunned',hp:11},11,'critical'],
  ]) {
    const s=still(createBattle())
    Object.assign(s.boss,condition)
    const hp=s.boss.hp
    const [hit]=hits(run(s,12,attack))
    assert.deepEqual([hit.amount,hit.impact,hp-s.boss.hp],[amount,impact,amount])
  }
  // 离体减伤 75%，首刀 2.5 和标记后 3.125 均结算为 3 点。
  const s=createStiltBattle()
  Object.assign(s.boss,{x:s.player.x,z:2,mark:1})
  const [hit]=hits(run(s,12,attack))
  assert.deepEqual([hit.amount,hit.impact],[3,'light'])
})

test('双人同帧破防后才生效的额外伤害，只记到第二位命中者，客席保持结果',()=>{
  const s=still(createAlleyBattle())
  s.boss.stagger=s.boss.maxStagger-4
  for(const p of [s.player,s.partner]) p.z=3
  run(s,10,attack,attack)
  const read=state=>hits(state.events).map(e=>[e.seat,e.impact,e.amount])
  assert.deepEqual(read(s),[[0,'light',10],[1,'critical',16]])
  assert.deepEqual(read(fromMySeat(JSON.parse(JSON.stringify(s)),1)),[[1,'light',10],[0,'critical',16]])
})

test('火符用发射时的蓄力标记，对两只小鬼分别判断增伤，施法者换招也不影响',()=>{
  const s=still(createDuoBattle('healer','bomoh'))
  s.boss.x=-1
  s.twin.x=1
  s.boss.mark=4
  s.partner.combo=2
  s.partner.comboUntil=1
  run(s,29,idle,attack)
  assert.ok(s.shots[0].charged)
  Object.assign(s.partner,{action:'idle',combo:0,charged:false})
  const hit=hits(run(s,10))
  assert.deepEqual(hit.map(e=>[e.seat,e.bossId,e.amount,e.impact]),[[1,1,23,'heavy'],[1,0,29,'critical']])
})

test('追踪箭先命中再挂标记，雷阵重击，毒伤和缚阵不触发打击效果',()=>{
  const blocked=still(createBattle({job:'ranger'}))
  Object.assign(blocked.boss,{z:0,ward:1.6})
  const guarded=run(blocked,26,special)
  assert.ok(guarded.some(e=>e.type==='block'))
  assert.ok(!guarded.some(e=>e.impact))
  const ranger=still(createBattle({job:'ranger'}))
  const [arrow]=hits(run(ranger,26,special))
  assert.deepEqual([arrow.ability,arrow.amount,arrow.impact],['seeker',31,'heavy'])
  assert.equal(hits(run(ranger,36,attack))[0].impact,'critical')
  const [bolt]=hits(run(still(createBattle({job:'bomoh'})),60,special))
  assert.deepEqual([bolt.ability,bolt.impact],['thunder','heavy'])
  for(const [job,ability] of [['ranger','poison'],['healer','venom'],['bomoh','bind']]) {
    const s=still(createBattle({job}))
    const log=hits(run(s,175,ability==='bind'?{...idle,counter:true}:attack))
    assert.ok(log.some(e=>e.ability===ability))
    for(const e of log) assert.equal(e.impact,e.ability===ability?undefined:'light')
  }
})
