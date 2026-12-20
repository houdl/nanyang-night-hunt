import assert from 'node:assert/strict'
import test from 'node:test'
import {ARENA_RADIUS,createBattle,createDuoBattle,stepBattle,stepDuoBattle,timeToImpact} from '../src/game/combat.ts'
import {queueBossPlan} from '../src/game/bossTactics.ts'
import {battleLog} from '../src/game/battleLog.ts'
import {bossStrategy,toyolIntent} from '../src/ui/enemies.ts'

const idle={x:0,z:0},back={x:0,z:1},side={x:1,z:0}
const tick=(s,input=idle,other=idle)=>s.partner ?
  stepDuoBattle(s,[input,other],1/60) : stepBattle(s,input,1/60)

test('首扑后持续后撤就能被封路。横移或折返能躲，单次封路不消耗第二扑和 AI 计划',()=>{
  const s=createBattle({opening:true}),b=s.boss,log=battleLog()
  queueBossPlan(s,b,2)
  for(let i=0;i<240 && !b.skill;i++) {
    tick(s,i===0 ? {...idle,dash:true} : s.player.hp<100 ? back : idle)
    log.observe(s)
  }
  assert.equal(s.shattered,3)
  assert.equal(b.attacks,1)
  assert.equal(b.toyol.misses,0)
  assert.equal(b.toyol.response,'retreat')
  assert.equal(b.toyol.ambush,undefined)
  assert.equal(b.toyol.intercepts,1)
  assert.equal(b.blinkCd,6.5)
  assert.equal(b.duration,.95)
  assert.equal(b.skill,'blink')
  assert.ok(b.targetZ>s.player.z+5)
  assert.match(toyolIntent(b,false,0),/^闪现封路/)
  assert.match(bossStrategy(b,false,0,false).note,/识别后撤/)
  assert.equal(log.boss[0].name,'闪现封路')
  assert.match(log.boss[0].detail,/本地反制.*后撤/)
  assert.equal(log.executingAI(0),false)
  for(const input of [back,side,{x:0,z:-1}]) {
    const trial=structuredClone(s),enemy=trial.boss
    let casts=0
    for(let i=0;i<57;i++) {
      // 留 0.25 秒给玩家看预警后再改变方向。
      tick(trial,i<15 ? back : input)
      assert.deepEqual([enemy.targetX,enemy.targetZ],[b.targetX,b.targetZ])
      casts+=trial.events.filter(e=>e.type==='cast' && e.skill==='blink').length
    }
    assert.equal(casts,1)
    assert.equal(trial.player.hp,s.player.hp-(input===back ? 22 : 0))
    for(let i=0;i<240 && enemy.attacks<2;i++)tick(trial)
    assert.equal(enemy.attacks,2)
    assert.equal(enemy.stealing,true)
    assert.equal(enemy.plan.step,0)
    assert.equal(enemy.toyol.response,undefined)
  }
})

function chase() {
  const s=createBattle({job:'ranger'})
  s.boss.attacks=1
  s.boss.z=-8
  s.player.z=-1
  return s
}

test('连续向外走满半秒才提前封路。停步、横移、翻滚和顶墙不能累计，冷却期间不能再闪现',()=>{
  const s=chase()
  for(let i=0;i<30;i++)tick(s,back)
  assert.equal(s.boss.action,'chase')
  for(const key of [idle,side,{...back,dodge:true}]) {
    const copy=structuredClone(s)
    tick(copy,key)
    for(let i=0;i<24;i++)tick(copy,back)
    assert.equal(copy.boss.action,'chase')
  }
  tick(s,back)
  assert.equal(s.boss.toyol.response,'retreat')
  for(const setup of ['cooldown','wall','side','opening']) {
    const trial=chase()
    if(setup==='cooldown')trial.boss.blinkCd=2
    if(setup==='wall')trial.player.z=ARENA_RADIUS
    if(setup==='opening')trial.boss.attacks=0
    for(let i=0;i<45;i++)tick(trial,setup==='side'?side:back)
    assert.notEqual(trial.boss.skill,'blink',setup)
  }
})

test('首扑后向场边绕圈，即使与小鬼的距离拉开也不算直线后撤',()=>{
  const s=createBattle({job:'ranger',opening:true}),{player:p,boss:b}=s
  for(let i=0;i<600 && !b.skill;i++){
    const r=Math.hypot(p.x,p.z)
    tick(s,{x:(p.z+.2*p.x)/r,z:(-p.x+.2*p.z)/r})
  }
  assert.equal(b.skill,'blink')
  assert.equal(b.toyol.orbit,.5)
  assert.notEqual(b.toyol.response,'retreat')
})

test('双鬼各自追踪后撤、落点不越界、闪现错峰。重放保持一致，换目标清空后撤记录',()=>{
  const s=createDuoBattle()
  s.shades=[]
  for(const b of [s.boss,s.twin])Object.assign(b,{attacks:1,z:-4})
  for(let i=0;i<28;i++)tick(s,back,back)
  const replay=JSON.parse(JSON.stringify(s)),swap=structuredClone(s)
  swap.player.hp=0
  for(let i=0;i<4;i++){
    tick(s,back,back)
    tick(replay,back,back)
    tick(swap,idle,back)
  }
  assert.deepEqual(s,replay)
  for(const b of [s.boss,s.twin]) {
    assert.equal(b.toyol.response,'retreat')
    assert.ok(Math.hypot(b.targetX,b.targetZ)<=ARENA_RADIUS+1e-9)
  }
  assert.ok(timeToImpact(s.twin)-timeToImpact(s.boss)>=.72-1e-9)
  assert.equal(swap.boss.targetSeat,1)
  assert.equal(swap.boss.action,'chase')
  assert.equal(swap.twin.toyol.response,'retreat')
})
