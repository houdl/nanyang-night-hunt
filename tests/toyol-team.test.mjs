import assert from 'node:assert/strict'
import test from 'node:test'
import {createBattle,createDuoBattle,stepBattle,stepDuoBattle,timeToImpact} from '../src/game/combat.ts'
import {queueBossPlan} from '../src/game/bossTactics.ts'
import {toyolIntent} from '../src/ui/enemies.ts'

const idle={x:0,z:0}
const tick=(s,first=idle,second=idle)=>s.partner ?
  stepDuoBattle(s,[first,second],1/60) : stepBattle(s,first,1/60)

function pair() {
  const s=createDuoBattle()
  s.shades=[]
  for(const b of [s.boss,s.twin]) {
    Object.assign(b,{attacks:2,hp:300,z:0,toyol:{misses:0,retreats:0,intercepts:0}})
  }
  return s
}

test('金瞳和紫瞳都能发起合击，闪袭与追砸错峰，随后各自执行已排好的 AI 第一招',()=>{
  for(const leader of [0,1]) {
    const s=pair(),{boss,twin}=s
    if(leader===1)Object.assign(boss,{action:'recover',duration:.3})
    queueBossPlan(s,boss,2)
    queueBossPlan(s,twin,1)
    const casts=[]
    for(let i=0;i<300 && casts.length<2;i++) {
      tick(s)
      for(const e of s.events)if(e.type==='cast')casts.push({id:e.bossId,skill:e.skill,time:s.time})
    }
    assert.deepEqual(casts.map(c=>[c.id,c.skill]),[[leader,'blink'],[1-leader,'slam']])
    assert.ok(casts[1].time-casts[0].time>=.95-1e-8)
    assert.deepEqual([boss.plan.step,twin.plan.step],[0,0])
    for(let i=0;i<150 && (!boss.plan.step || !twin.plan.step);i++)tick(s)
    assert.deepEqual([boss.skill,twin.skill],['claws','curse'])
    assert.deepEqual([boss.plan.step,twin.plan.step],[1,1])
  }
})

test('分开站位不触发合击，看到两圈再分头跑也能躲掉两次伤害',()=>{
  const s=pair(),apart=structuredClone(s)
  apart.player.x=-3
  apart.partner.x=3
  tick(apart)
  assert.deepEqual([apart.boss.skill,apart.twin.skill],['slam','curse'])
  tick(s)
  assert.match(toyolIntent(s.boss,true,0),/^合击闪袭/)
  assert.match(toyolIntent(s.twin,true,0),/^合击追砸/)
  const positions=()=>[s.boss.targetX,s.boss.targetZ,s.twin.targetX,s.twin.targetZ]
  const locked=positions()
  for(let i=0;i<150 && s.twin.action!=='recover';i++){
    tick(s,{x:-1,z:0},{x:1,z:0})
    assert.deepEqual(positions(),locked)
  }
  assert.equal(s.twin.action,'recover')
  assert.deepEqual([s.player.hp,s.partner.hp],[100,100])
})

test('同伴收招期间玩家已经分开，小鬼不再接合击，继续自己的连招',()=>{
  const s=pair()
  Object.assign(s.boss,{action:'recover',duration:.3})
  queueBossPlan(s,s.boss,2)
  tick(s)
  assert.match(toyolIntent(s.twin,true,0),/^合击闪袭/)
  for(let i=0;i<20;i++)tick(s,{x:-1,z:0},{x:1,z:0})
  for(let i=0;i<45 && s.boss.action!=='windup';i++)tick(s)
  assert.equal(s.boss.skill,'claws')
  assert.equal(s.boss.plan.step,1)
})

// 首扑格挡后翻滚退回出生点，争取回锋冷却时间，再挡住更快的第二扑。
function defendTwice(key) {
  const s=createBattle({opening:true}),b=s.boss
  const spawn=s.player.z
  let guards=0
  for(let i=0;i<600 && !b.skill;i++) {
    const react=b.action==='windup' && timeToImpact(b)<(key==='counter' ? .62 : .28)
    const back=guards===1 && s.player.z<spawn
    tick(s,back ? {x:0,z:1,dodge:true} : {...idle,dash:i===0,[key]:react})
    if(s.events.some(e=>e.type==='guard'))guards++
  }
  assert.equal(guards,key==='counter' ? 2 : 0)
  assert.equal(s.player.hp,100)
  assert.equal(b.skill,'slam')
  return s
}

test('连续格挡后遇到延迟重砸，起跳时就格挡会受伤，落地前格挡仍可反击',()=>{
  const s=defendTwice('counter')
  assert.match(toyolIntent(s.boss,false,0),/^延迟重砸/)
  for(const early of [true,false]) {
    const trial=structuredClone(s),b=trial.boss
    for(let i=0;i<150 && b.action!=='recover';i++){
      const counter=b.action==='pounce' && (early || timeToImpact(b)<.25)
      tick(trial,{...idle,counter})
    }
    assert.equal(trial.player.action,early?'hurt':'counter')
  }
})

test('连续侧闪后小鬼预判原方向，改向可避开截步重砸',()=>{
  const s=defendTwice('dodge'),{boss:b,player:p}=s
  assert.match(toyolIntent(b,false,0),/^截步重砸/)
  const side=Math.atan2(b.x-p.x,b.z-p.z)+Math.PI/2
  for(const direction of [1,-1]) {
    const trial=structuredClone(s)
    tick(trial,{dodge:true,x:direction*Math.sin(side),z:direction*Math.cos(side)})
    for(let i=0;i<150 && trial.boss.action!=='recover';i++)tick(trial)
    assert.equal(trial.boss.action,'recover')
    assert.equal(trial.player.hp<100,direction===1)
  }
})
