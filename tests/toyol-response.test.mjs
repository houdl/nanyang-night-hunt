import assert from 'node:assert/strict'
import test from 'node:test'
import {createBattle,createDuoBattle,stepBattle,stepDuoBattle,timeToImpact} from '../src/game/combat.ts'
import {queueBossPlan,toyolPressing} from '../src/game/bossTactics.ts'

const idle={x:0,z:0}
const tick=(s,keys=idle)=>stepBattle(s,keys,1/60)
const memory=()=>({misses:0,retreats:0,intercepts:0})
const near=(n,expected)=>assert.ok(Math.abs(n-expected)<1e-6,n+' ≠ '+expected)

test('小鬼首扑后加速追击，之后常态、六成强化和三成狂暴分开计算',()=>{
  for(const [attacks,hp,speed] of [[0,520,3.25],[1,520,4.6],[1,300,4.6],[2,313,4.8],[2,312,5.4],[5,156,6.3]]) {
    const s=createBattle(),b=s.boss
    Object.assign(b,{attacks,hp,z:-7,enraged:hp<=156})
    tick(s)
    near((b.z+7)*60,speed)
  }
})

test('连续后撤两次触发闪现封路。预警出现后侧移可躲，继续后撤会被截住',()=>{
  const s=createBattle({opening:true}),{boss:b,player:p}=s
  queueBossPlan(s,b,2)
  for(let i=0;i<600 && !b.toyol?.ambush;i++) {
    const gap=b.z-p.z
    const back=b.action==='pounce' || b.action==='windup' && b.progress*b.duration>=.25
    tick(s,{x:0,z:!i?0:back?-Math.sign(gap):Math.abs(gap)>1.5?Math.sign(gap):0,dash:!i})
  }
  assert.equal(s.shattered,3)
  assert.equal(b.skill,'blink')
  assert.equal(b.attacks,2)
  assert.deepEqual(b.toyol.ambush,{reason:'retreat',step:1})
  assert.equal(b.toyol.retreats,2)
  assert.equal(b.toyol.intercepts,1)
  assert.equal(b.plan.step,0)
  const side=structuredClone(s),at=[b.targetX,b.targetZ]
  assert.ok(b.targetZ>p.z+2.5)
  for(let i=0;i<60 && b.action==='windup';i++) {
    tick(s,{x:0,z:1})
    tick(side,{x:1,z:0})
    assert.deepEqual([side.boss.targetX,side.boss.targetZ],at)
  }
  assert.equal(p.hp,78)
  assert.equal(b.toyol.retreats,0)
  assert.equal(side.player.hp,100)
  assert.equal(side.boss.toyol.retreats,0)
  assert.equal(side.boss.toyol.misses,3)
})

test('强化后连续命中两次才贴身闪现。成功格挡或闪避立即恢复完整反击窗口',()=>{
  const s=createBattle(),b=s.boss
  Object.assign(b,{attacks:2,z:2,hp:260,toyol:memory()})
  for(let i=0;i<420 && b.skill!=='blink';i++) {
    tick(s)
    if(b.toyol.hits===1)assert.equal(toyolPressing(b),false)
  }
  assert.equal(b.skill,'blink')
  assert.equal(b.toyol.hits,2)
  near(b.duration,.95*.9*.9)
  for(const key of ['counter','dodge','none']) {
    const trial=structuredClone(s),boss=trial.boss
    for(let i=0;i<120 && boss.action!=='recover';i++){
      tick(trial,{...idle,[key]:boss.action==='windup' && timeToImpact(boss)<.18})
    }
    assert.equal(boss.action,'recover')
    const hit=key==='none'
    assert.equal(trial.player.hp,s.player.hp-(hit?22:0))
    assert.equal(toyolPressing(boss),hit)
    assert.equal(boss.toyol.misses,0)
    near(boss.duration,hit ? .75-.32 : .92)
  }
})

test('两只小鬼分别封路，闪现错开，切换目标取消封路，重放结果一致',()=>{
  const s=createDuoBattle(),{boss:b,twin}=s
  s.shades=[]
  for(const enemy of [b,twin]){
    Object.assign(enemy,{attacks:2,z:2,hp:220,toyol:{...memory(),misses:2}})
  }
  stepDuoBattle(s,[idle,idle],1/60)
  assert.equal(b.skill,'blink')
  assert.equal(twin.skill,'blink')
  assert.ok(timeToImpact(twin)-timeToImpact(b)>=.719)
  assert.notEqual(b.toyol,twin.toyol)
  const replay=JSON.parse(JSON.stringify(s))
  for(const trial of [s,replay]) {
    trial.player.hp=0
    for(let i=0;i<200 && trial.boss.targetSeat===0;i++)stepDuoBattle(trial,[idle,idle],1/60)
  }
  assert.deepEqual(s,replay)
  assert.equal(b.targetSeat,1)
  assert.equal(b.toyol.ambush,undefined)
  assert.equal(b.toyol.intercepts,1)
  assert.equal(twin.toyol.intercepts,1)
})

test('队友倒下后，接手仇恨的玩家不会继承加速连击',()=>{
  const s=createDuoBattle(),b=s.boss
  s.shades=[]
  s.player.hp=0
  Object.assign(b,{attacks:2,x:s.partner.x,z:2,hp:220,toyol:{...memory(),hits:2}})
  assert.equal(toyolPressing(b),true)
  stepDuoBattle(s,[idle,idle],1/60)
  assert.equal(b.targetSeat,1)
  assert.equal(toyolPressing(b),false)
  assert.notEqual(b.skill,'blink')
})

test('贴着场地边缘绕圈不会让小鬼卡在噬灵环之后',()=>{
  const s=createBattle({opening:true}),{boss:b,player:p}=s
  let predicted=false,continued=false
  for(let i=0;i<60*45 && s.status==='playing';i++) {
    const r=Math.hypot(p.x,p.z)
    tick(s,{x:(p.z+.1*p.x)/r,z:(-p.x+.1*p.z)/r,dash:!i})
    if(b.skill==='blink' && b.toyol.predictedOrbit)predicted=true
    if(b.toyol?.ambush?.step>=3)continued=true
  }
  assert.equal(predicted,true)
  assert.equal(continued,true)
  assert.ok(p.hp<100)
})
