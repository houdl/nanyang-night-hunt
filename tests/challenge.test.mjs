import test from 'node:test'
import assert from 'node:assert/strict'
import { covering, leadTeam } from '../src/game/challenge.ts'
import { localBattle } from '../src/game/localBattle.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { createPursuitAlley, createRidgeBattle, stepDuoBattle } from '../src/game/combat.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false,interact:false}
function tick(s,input={},other=idle) {
  stepDuoBattle(s,[{...idle,...input},other],1/60)
}
function until(s,stop,input={},frames=180) {
  for(let i=0;i<frames && !stop();i++)tick(s,input)
  assert.ok(stop())
}

test('六秒按战斗时钟计算，角色停手会让 AI 自保，走位后的直接命中才恢复攻击',()=>{
  const s=localBattle('ranger','ai',6)
  s.time=5.95
  tick(s)
  tick(s)
  assert.equal(covering(s),false)
  tick(s)
  assert.ok(covering(s))
  // 在射程内只按普攻，伤害仍结算，但不延长协战。
  s.player.z=1
  until(s,()=>s.boss.hp<s.boss.maxHp,{attack:true})
  assert.ok(covering(s))
  const hp=s.boss.hp
  tick(s,{x:1})
  assert.ok(covering(s))
  until(s,()=>s.boss.hp<hp,{attack:true})
  assert.equal(covering(s),false)
})

test('药师治疗和护盾都能恢复协战，技能未成功施放和单独闪避都不能替代',()=>{
  for(const slot of ['counter','dash']) {
    const s=localBattle('healer','ai',6)
    s.time=7
    s.player.energy=0
    tick(s,{[slot]:true})
    assert.ok(covering(s))
    s.player.energy=100
    tick(s,{[slot]:true})
    assert.ok(!covering(s))
  }
  const s=localBattle('healer','ai',6)
  s.time=7
  tick(s,{dodge:true})
  assert.ok(covering(s))
  assert.equal(s.player.action,'dodge')
})

test('自保仍可应对机关，保留高脚屋点灯分工，玩家自己拉绳也可恢复协战',()=>{
  const s=localBattle('ranger','ai',3),brain=allyDirector(1)
  s.time=7
  Object.assign(s.partner,s.stilts.lamp)
  s.boss.z=4
  const keys=brain.input(s,idle)
  assert.ok(keys.interact && !keys.attack && !keys.dash && !keys.counter)
  tick(s,idle,keys)
  assert.ok(s.stilts.light>0)
  assert.ok(covering(s))
  const alley=localBattle('ranger','ai',2)
  alley.time=7
  tick(alley,{interact:true})
  assert.ok(alley.alley.sand)
  assert.ok(!covering(alley))
})

test('本地携 AI 时主角倒地立即结束，玩家仍可在 AI 倒地后继续，真人双人房不套用领队规则',()=>{
  for(const [s,playerDown,ends] of [
    [localBattle('pendekar','ai',6),true,true],
    [localBattle('pendekar','ai',6),false,false],
    [createRidgeBattle('pendekar','healer'),true,false],
  ]) {
    const victim=playerDown?s.player:s.partner
    victim.hp=1
    s.ridge.phase='pounce'
    Object.assign(s.boss,{action:'pounce',duration:.3,x:victim.x,z:victim.z-.5,targetX:victim.x,targetZ:victim.z+2})
    tick(s)
    assert.equal(victim.hp,0)
    assert.equal(s.status,ends?'lost':'playing')
    assert.equal(s.events.filter(e=>e.type==='lost').length,ends?1:0)
    if(ends) {
      const time=s.time
      tick(s)
      assert.equal(s.time,time)
    }
  }
})

test('夜市联战、雨巷转场及再战分别重置协战时间，不影响独行',()=>{
  const first=localBattle('ranger','ai',1,true)
  first.time=17
  assert.ok(covering(first))
  first.status='won'
  const next=createPursuitAlley(first)
  assert.ok(next.teamwork && !covering(next))
  const retry=localBattle('ranger','ai',2,next)
  next.time=8
  assert.ok(covering(next))
  assert.ok(!covering(retry))
  assert.notEqual(next.teamwork,retry.teamwork)
  assert.equal(localBattle('ranger','solo',1,true).teamwork,undefined)
})

test('队友和玩家的灵宠、持续伤害不能一直维持协战，队友收手时不请求新战术',()=>{
  const s=localBattle('ranger','ai',2), calls=[]
  const brain=allyDirector(1,async o=>{calls.push(o);return 1})
  s.events.push(
    {type:'hit',target:'boss',seat:0,amount:4,ability:'venom'},
    {type:'hit',target:'boss',seat:0,amount:10,petMove:'pounce'},
    {type:'hit',target:'boss',seat:1,amount:12,impact:'heavy'},
    {type:'stun',target:'boss',seat:0},
  )
  s.time=7
  leadTeam(s,true)
  assert.ok(covering(s))
  s.time=8
  for(let i=0;i<90;i++) {
    const keys=brain.input(s,idle)
    assert.ok(!keys.attack && !keys.dash && !keys.counter)
    tick(s,idle,keys)
  }
  assert.equal(calls.length,0)
  assert.ok(covering(s))
})

test('同一次幻影爆发足以击倒两人时，玩家倒地只产生一次失败结算',()=>{
  const s=localBattle('pendekar','ai',5)
  s.player.hp=s.partner.hp=1
  s.grove.phase='gather'
  s.boss.progress=1
  tick(s)
  assert.equal(s.status,'lost')
  assert.equal(s.events.filter(e=>e.type==='lost').length,1)
})

test('默认两关联战四职业均不能靠队友单独追入雨巷或通关',()=>{
  for(const job of ['pendekar','bomoh','ranger','healer']) {
    const s=localBattle(job,'ai',1,true),brain=allyDirector(1)
    for(let i=0;i<90*60 && s.status==='playing';i++) {
      const keys=i<60?{...idle,attack:true}:idle
      tick(s,keys,brain.input(s,keys))
    }
    assert.equal(s.status,'lost',job)
  }
})
