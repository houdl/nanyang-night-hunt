import test from 'node:test'
import assert from 'node:assert/strict'
import {createBattle,createDuoBattle,stepBattle,stepDuoBattle} from '../src/game/combat.ts'
import {queueBossPlan} from '../src/game/bossTactics.ts'

const tick=(s,input={})=>stepBattle(s,{x:0,z:0,...input},1/60)
const blocked=s=>s.events.some(e=>e.type==='block')

test('剑客从破阵打到守势，挡刀后预警一次。反击能闪避，收招后继续 AI 计划',()=>{
  const s=createBattle({opening:true}),{boss:b,player:p}=s
  queueBossPlan(s,b,2)
  for(let i=0;i<480 && b.action!=='guard';i++) {
    tick(s,{dash:!i,attack:true,counter:b.action==='windup' && b.progress>.78})
  }
  assert.equal(b.action,'guard')
  assert.equal(b.attacks,2)
  assert.equal(b.duration,1)
  const facing=b.yaw,guardedAt=s.time
  for(let i=0;i<60 && !blocked(s);i++)tick(s,{attack:true})
  assert.ok(blocked(s))
  assert.ok(s.time-guardedAt>=.4)
  assert.equal(b.toyol.response,'riposte')
  assert.equal(b.action,'windup')
  assert.equal(b.skill,'claws')
  assert.ok(b.duration>=.85)
  assert.equal(b.plan.step,0)
  for(const dodge of [false,true]) {
    const copy=structuredClone(s),enemy=copy.boss
    let casts=0
    for(let i=0;i<180 && enemy.action!=='recover';i++) {
      tick(copy,{dodge:dodge && enemy.action==='windup' && enemy.progress>.82})
      assert.equal(enemy.yaw,facing)
      casts+=copy.events.filter(e=>e.type==='cast' && e.skill==='claws').length
    }
    assert.equal(casts,1)
    assert.equal(copy.player.hp,p.hp-(dodge?0:17))
    assert.equal(enemy.plan.step,0)
  }
  for(let i=0;i<180 && !b.plan.step;i++)tick(s)
  assert.equal(b.plan.step,1)
  assert.equal(b.toyol.response,undefined)
})

function guarding(phase=.5,angle=0) {
  const s=createBattle()
  Object.assign(s.boss,{action:'guard',attacks:2,progress:phase,x:0,z:0,yaw:0})
  Object.assign(s.player,{x:1.4*Math.sin(angle),z:1.4*Math.cos(angle),petReadyAt:10})
  return s
}

test('抬臂时仍能受伤。有效期内挡住正面连斩和踏影，不回能、不叠失衡，侧后剑击破防',()=>{
  for(const dash of [false,true])for(const [phase,angle,block] of [
    [0,0,false],[.5,0,true],[.5,59,true],[.5,-59,true],[.5,61,false],[.5,-61,false],[.5,180,false],
  ]) {
    const s=guarding(phase,angle*Math.PI/180),{boss:b,player:p}=s
    for(let i=0;i<20 && !p.struck;i++)tick(s,{attack:!dash,dash})
    assert.equal(blocked(s),block)
    assert.equal(b.hp,b.maxHp-(block?0:dash?24:10))
    assert.equal(b.stagger,block?0:dash?38:4)
    assert.equal(p.energy,dash?40:block?70:76)
    assert.equal(b.action,block?'windup':phase?'recover':'guard')
  }
})

test('停手可骗出 0.7 秒破绽，近战命中间隔太长或格挡仍在冷却时不架势',()=>{
  const s=guarding(0),b=s.boss
  for(let i=0;i<60;i++)tick(s)
  assert.equal(b.action,'recover')
  assert.equal(b.duration,.7)
  for(const cooling of [false,true]){
    const trial=structuredClone(s),enemy=trial.boss
    enemy.toyol={misses:0,retreats:0,intercepts:0,melee:{hits:3,seat:0,until:cooling?2:1.2},
      guardReadyAt:cooling?7:0}
    for(let i=0;i<43;i++)tick(trial)
    assert.equal(enemy.skill,'slam')
  }
})

test('双人同帧夹击时，正面一刀被挡，背后一刀破防。结果与房主席位无关',()=>{
  for(const rear of [0,1]) {
    const s=createDuoBattle()
    s.shades=[]
    Object.assign(s.boss,guarding().boss)
    Object.assign(s.twin,{x:8,action:'recover',duration:2})
    for(const [i,p] of [s.player,s.partner].entries())Object.assign(p,{x:0,z:rear===i?-1.4:1.4})
    const attack={x:0,z:0,attack:true}
    for(let i=0;i<20 && s.boss.action==='guard';i++)stepDuoBattle(s,[attack,attack],1/60)
    assert.equal(s.boss.action,'recover')
    assert.equal(s.boss.hp,s.boss.maxHp-10)
    assert.equal(s.events.find(e=>e.type==='block').seat,1-rear)
    assert.equal(s.events.find(e=>e.type==='hit').seat,rear)
    assert.equal(s.boss.toyol.response,undefined)
  }
})
