import test from 'node:test'
import assert from 'node:assert/strict'
import { allyDirector } from '../src/game/allyDirector.ts'
import { allyInput, createAlleyBattle, createDuoBattle, createLakeBattle, createStiltBattle,
  stepDuoBattle } from '../src/game/combat.ts'
import { focusOpening, supportInput } from '../src/game/teamSupport.ts'

const idle={x:0,z:0,attack:false,dash:false,counter:false,dodge:false}
const plan=choice=>({choice,source:'cache',active:false,until:12})

test('两席药师都能从守绳改为靠近残血搭档，进入射程后先上盾再治疗，按正常时机扣费',()=>{
  for(const seat of [0,1]) {
    const s=createAlleyBattle('healer','healer')
    const p=seat?s.partner:s.player,mate=seat?s.player:s.partner
    Object.assign(s.boss,{action:'recover',duration:4})
    Object.assign(p,{x:8,z:2})
    Object.assign(mate,{x:-2,z:2,hp:70,maxHp:200})
    const order=plan(0)
    const before=structuredClone(s)
    assert.deepEqual(allyInput(s,seat,order),{...idle,x:-1})
    assert.deepEqual(s,before)
    const casts=[]
    for(let i=0;i<150 && mate.hp===70;i++) {
      const keys=allyInput(s,seat,order)
      assert.ok(Math.hypot(keys.x,keys.z)<=1)
      stepDuoBattle(s,seat?[idle,keys]:[keys,idle],1/60)
      for(const e of s.events)if(e.type==='ability')casts.push(e.ability)
    }
    assert.deepEqual(casts,['shield','mist'])
    assert.deepEqual([mate.hp,mate.shield,p.energy],[76,28,15])
    assert.ok(p.counterCd && p.dashCd)
    assert.equal(order.active,false)
  }
})

test('按搭档生命比例及真实范围、能量、冷却决定是否支援，队友倒地后不再追随',()=>{
  const s=createLakeBattle('ranger','healer')
  Object.assign(s.partner,{x:0,z:0})
  Object.assign(s.player,{x:4.6,z:0,hp:36})
  assert.equal(supportInput(s,1),undefined)
  s.player.hp=35
  const order=plan(2)
  assert.deepEqual(supportInput(s,1,order),{...idle,counter:true})
  assert.ok(order.active)
  s.partner.counterCd=3
  s.player.x=7.5
  assert.deepEqual(supportInput(s,1),{...idle,dash:true})
  s.partner.energy=29
  assert.equal(supportInput(s,1),undefined)
  s.partner.counterCd=0
  assert.deepEqual(supportInput(s,1),{...idle,x:1})
  s.lake.radius=7
  assert.equal(supportInput(s,1),undefined)
  s.lake.radius=10
  s.partner.action='hurt'
  assert.equal(supportInput(s,1),undefined)
  s.partner.action='idle'
  s.player.hp=0
  assert.equal(supportInput(s,1),undefined)
})

test('雨巷守绳空档才用缚阵或藤网掩护被追的队友，剑客先站到来路上，不提前格挡',()=>{
  for(const job of ['bomoh','ranger','pendekar']) {
    const s=createAlleyBattle('healer',job)
    Object.assign(s.player,{hp:20,x:0})
    Object.assign(s.partner,{x:0,z:2})
    assert.equal(supportInput(s,1),undefined)
    s.alley.cooldown=4
    if(job==='pendekar') {
      s.partner.x=2
      assert.deepEqual(allyInput(s,1),{...idle,x:-1})
    } else {
      assert.deepEqual(allyInput(s,1),{...idle,counter:true})
      s.partner.counterCd=1
      assert.equal(supportInput(s,1),undefined)
    }
    s.boss.targetSeat=1
    s.partner.counterCd=0
    assert.equal(supportInput(s,1),undefined)
  }
})

test('支援让位于解缚、血祭、点灯、紧急闪避、离开险地和合击',()=>{
  const s=createStiltBattle('pendekar','healer')
  Object.assign(s.partner,s.stilts.lamp)
  Object.assign(s.player,{...s.stilts.body,hp:20})
  s.boss.z=4
  assert.equal(allyInput(s,1).interact,true)
  s.stilts.light=1
  for(const move of ['thread','ritual']) {
    s.stilts.cast={move,target:0}
    s.boss.action='pounce'
    assert.equal(allyInput(s,1).attack,true)
  }
  delete s.stilts.cast
  s.boss.action='recover'
  s.aid.guest={x:0,z:0,cast:{...s.partner,hitAt:.1}}
  assert.equal(allyInput(s,1).dodge,true)
  const lake=createLakeBattle('pendekar','healer')
  Object.assign(lake.player,{x:5,z:0,hp:15})
  Object.assign(lake.partner,{x:7,z:0})
  lake.lake.radius=6.4
  assert.deepEqual(allyInput(lake,1),{...idle,x:-1})
  lake.partner.x=4
  Object.assign(lake.boss,{action:'windup',duration:2.6,progress:.65})
  lake.lake.move='storm'
  assert.equal(allyInput(lake,1).dodge,true)
  lake.lake.phase='finish'
  lake.lake.ready[0]=true
  assert.equal(allyInput(lake,1).interact,true)
  const alley=createAlleyBattle('pendekar','healer')
  alley.player.hp=25
  alley.boss.hp-=10
  Object.assign(alley.boss,{action:'windup',duration:1,progress:.95,skill:'spin',z:4})
  assert.equal(allyInput(alley,1).dodge,true)
})

test('搭档在射程内进攻才短暂跟进失衡，不把旧的支援建议记为执行',()=>{
  for(const seat of [0,1]) {
    const s=createAlleyBattle()
    const p=seat?s.partner:s.player,mate=seat?s.player:s.partner
    Object.assign(p,{x:6,z:1.5,allyTactic:plan(2)})
    Object.assign(mate,{x:0,z:1.5,action:'attack',combo:1})
    Object.assign(s.boss,{x:0,z:0,action:'stunned',duration:3})
    const brain=allyDirector(seat)
    assert.equal(brain.input(s).dash,true)
    assert.deepEqual(p.allyTactic,plan(2))
    s.boss.progress=.6
    assert.equal(brain.input(s).dash,false)
    assert.ok(p.allyTactic.active)
    s.boss.progress=0
    mate.z=6
    assert.equal(focusOpening(s,seat),false)
    mate.z=1.5
    mate.action='idle'
    assert.equal(focusOpening(s,seat),false)
  }
})

test('高脚屋只跟进暴露的躯体，巨龙只跟进破招后的长收招，首关不改变分工',()=>{
  const [stilts,lake,duo]=[createStiltBattle(),createLakeBattle(),createDuoBattle()]
  for(const s of [stilts,lake,duo]) {
    Object.assign(s.player,{action:'attack',x:s.boss.x,z:s.boss.z+2})
    Object.assign(s.boss,{action:'stunned',duration:2})
    assert.equal(focusOpening(s,1),false)
  }
  stilts.stilts.phase='exposed'
  assert.equal(focusOpening(stilts,1),true)
  Object.assign(lake.boss,{action:'recover',duration:.7})
  assert.equal(focusOpening(lake,1),false)
  lake.boss.duration=1.2
  assert.equal(focusOpening(lake,1),true)
})
