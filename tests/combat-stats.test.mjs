import test from 'node:test'
import assert from 'node:assert/strict'
import {
  bosses, createAlleyBattle, createBattle, createDuoBattle, createLakeBattle, createPursuitAlley,
  createPursuitBattle, createStiltBattle, stepBattle, stepDuoBattle,
} from '../src/game/combat.ts'
import { bossRemaining, combatStats } from '../src/game/combatStats.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { startTourStage, trackTour } from '../src/game/tour.ts'

const idle={x:0,z:0}
function tick(s,a=idle,b=idle) {
  if(!s.tour)startTourStage(s)
  if(s.partner)stepDuoBattle(s,[a,b],1/60)
  else stepBattle(s,a,1/60)
  trackTour(s)
}
function wind(b,skill) {
  Object.assign(b,{skill,action:'windup',progress:.999,duration:1,x:0,z:0,yaw:0})
}

test('灵宠补刀只记剩余生命，胜利后读档与再战不重复计伤',()=>{
  const s=createBattle()
  Object.assign(s.boss,{action:'recover',duration:10,z:2,hp:12})
  tick(s,{...idle,attack:true})
  for(let i=0;i<100;i++)tick(s)
  assert.equal(s.status,'won')
  const report=combatStats(s,0)
  assert.equal(report.damage,10)
  assert.equal(report.pet,2)
  assert.deepEqual(combatStats(JSON.parse(JSON.stringify(s)),0),report)
  const retry=createBattle()
  startTourStage(retry,s)
  assert.deepEqual(combatStats(retry,0),combatStats(createBattle(),0))
})

test('四关客席出击，猎人与灵宠的贡献之和等于首领实际损血，房主不沾分',()=>{
  for(const create of [createDuoBattle,createAlleyBattle,createStiltBattle,createLakeBattle]) {
    const s=create('pendekar','healer')
    s.shades=[]
    for(const b of bosses(s))Object.assign(b,{action:'recover',duration:5,z:2})
    for(let i=0;i<180;i++)tick(s,idle,{...idle,attack:true})
    const guest=fromMySeat(JSON.parse(JSON.stringify(s)),1)
    const {damage,pet}=combatStats(guest,1)
    assert.ok(damage>0 && pet>0)
    assert.equal(damage+pet,bosses(s).reduce((total,b)=>total+b.maxHp-b.hp,0))
    assert.equal(combatStats(s,0).damage,0)
    assert.equal(combatStats(s,0).pet,0)
  }
})

test('双人各按服务器席位统计有效防御与实际掉血，护盾和空按不算',()=>{
  const s=createDuoBattle()
  s.shades=[]
  s.twin.action='recover'
  wind(s.boss,'curse')
  tick(s,{...idle,counter:true},{...idle,dodge:true})
  assert.equal(combatStats(s,0).guards,1)
  assert.equal(combatStats(s,1).evades,1)
  for(const p of [s.player,s.partner])Object.assign(p,{action:'idle',shield:p===s.player?20:5,shieldTime:2})
  wind(s.boss,'curse')
  tick(s)
  const guest=fromMySeat(structuredClone(s),1)
  assert.equal(combatStats(guest,0).hits,0)
  assert.equal(combatStats(guest,1).hits,1)
  assert.equal(combatStats(guest,1).taken,7)
  assert.equal(combatStats(guest,1).guards,0)
  assert.equal(combatStats(guest,1).frequent.move,'噬灵环')
  const blank=createAlleyBattle()
  tick(blank,{...idle,dodge:true},{...idle,counter:true})
  assert.equal(combatStats(blank,0).evades,0)
  assert.equal(combatStats(blank,1).guards,0)
})

test('高频招和致命招独立统计，最后一下按剩余生命截断',()=>{
  const s=createBattle()
  s.player.hp=27
  for(const move of ['curse','curse','claws']) {
    wind(s.boss,move)
    tick(s)
  }
  assert.equal(s.status,'lost')
  const r=combatStats(s,0)
  assert.equal(r.hits,3)
  assert.equal(r.taken,27)
  assert.equal(r.frequent.move,'噬灵环')
  assert.equal(r.frequent.hits,2)
  assert.equal(r.lethal.move,'裂月爪')
  assert.match(r.lethal.tip,/背后/)
  const retry=createBattle()
  startTourStage(retry,s)
  assert.equal(combatStats(retry,0).lethal,undefined)
  assert.equal(combatStats(retry,0).hits,0)
})

test('夜市援军滑行的击杀归油鬼仔，双鬼换位和追入雨巷的剩余比例按关卡目标计算',()=>{
  for(const solo of [true,false]) {
    const s=createPursuitBattle('pendekar',solo?undefined:'healer')
    s.shades=[]
    s.player.hp=5
    if(s.partner)s.partner.hp=0
    s.boss.hp/=2
    s.boss.action='recover'
    const oil=createAlleyBattle().boss
    s.twin=Object.assign(oil,{kind:'minyak',action:'pounce',x:s.player.x,z:3.1,duration:1,targetX:s.player.x,targetZ:8})
    s.pursuit.assistUntil=8
    if(!solo)[s.boss,s.twin]=[s.twin,s.boss]
    assert.equal(bossRemaining(s),solo ? .5 : .25)
    tick(s)
    assert.equal(s.status,'lost')
    assert.equal(combatStats(s,0).lethal.boss,'油鬼仔')
    assert.match(combatStats(s,0).lethal.move,/滑行/)
    assert.equal(bossRemaining(s),solo ? .5 : .25)
  }
  const first=createPursuitBattle()
  first.status='escaped'
  first.boss.hp=66
  const alley=createPursuitAlley(first)
  alley.boss.hp=0
  assert.equal(bossRemaining(alley),66/(alley.boss.maxHp+first.boss.maxHp))
  alley.twin.hp=0
  assert.equal(bossRemaining(alley),0)
})

test('雨巷和高脚屋援军打出最后一击，离场后仍能识别攻击来源',()=>{
  for(const [make,boss,move] of [[createAlleyBattle,'飞头降','血咒'],[createStiltBattle,'珍尼湖巨龙','潮息']]) {
    const s=make()
    s.partner.hp=0
    s.player.hp=1
    s.aid.guest={start:0,until:10,x:4,z:0,casts:1,cast:{x:s.player.x,z:s.player.z,seat:0,at:0,hitAt:0}}
    tick(s)
    assert.equal(s.status,'lost')
    assert.equal(s.aid.guest,undefined)
    assert.equal(bossRemaining(s),1)
    assert.equal(combatStats(s,0).lethal.boss,boss)
    assert.equal(combatStats(s,0).lethal.move,move)
  }
})

test('百鬼夜行的每次伤害独立判定，倒地时清理施法不丢失招名',()=>{
  const s=createStiltBattle()
  s.player.hp=s.partner.hp=3
  s.stilts.cast={move:'night',target:0,hits:0,goal:0,origin:{x:0,z:0}}
  Object.assign(s.boss,{action:'pounce',progress:.25,duration:3.1})
  tick(s,{...idle,dodge:true})
  assert.equal(combatStats(s,0).evades,1)
  assert.equal(combatStats(s,1).lethal.move,'百鬼夜行')
  for(let i=0;i<60;i++)tick(s)
  assert.equal(s.status,'lost')
  assert.equal(s.stilts.cast,undefined)
  assert.equal(combatStats(s,0).lethal.move,'百鬼夜行')
  assert.equal(combatStats(s,0).hits,1)
})

test('珍尼湖双人同帧倒地分别归因于淹水、灭世，合击按实际扣血分摊',()=>{
  const s=createLakeBattle()
  s.player.hp=s.partner.hp=7
  Object.assign(s.player,{z:8,floodedAt:-1})
  Object.assign(s.lake,{radius:7,move:'doom',meter:0,goal:120,contributed:[false,false]})
  Object.assign(s.boss,{action:'windup',progress:.999,duration:5})
  tick(s)
  assert.equal(s.status,'lost')
  assert.equal(s.lake.move,undefined)
  assert.equal(combatStats(s,0).lethal.move,'淹水')
  assert.equal(combatStats(s,1).lethal.move,'龙王灭世')
  const retry=createLakeBattle()
  startTourStage(retry,s)
  retry.lake.phase='finish'
  retry.boss.hp=15
  tick(retry,{...idle,interact:true},{...idle,interact:true})
  assert.equal(retry.status,'won')
  assert.equal(combatStats(retry,0).damage,8)
  assert.equal(combatStats(retry,1).damage,7)
})
