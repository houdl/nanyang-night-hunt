import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  KITS, STILTS, allyInput, canLightLamp, companionFor, createStiltBattle, lampUnlocked, stepDuoBattle,
} from '../src/game/combat.ts'

const idle={x:0,z:0,attack:false,counter:false,dodge:false,dash:false,interact:false}
const light={...idle,interact:true}
const tick=(s,a=idle,b=idle)=>stepDuoBattle(s,[a,b],1/60)
const gap=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const event=(s,type)=>s.events.find(e=>e.type===type)
const jobs=['pendekar','healer','ranger','bomoh']
function until(s,condition,seconds=10,run=tick) {
  for(let i=0;i<60*seconds;i++) {
    run(s)
    if(condition())return
  }
  assert.fail('未进入预期阶段 '+JSON.stringify({status:s.status,time:s.time,stilts:s.stilts,boss:s.boss.action}))
}

test('月印者不能替搭档点灯，飞头越过引离半径后才可在灯架旁单击',()=>{
  const s=createStiltBattle()
  const {stilts:h,boss:b,player:p,partner:q}=s
  assert.equal(s.shades.length,0)
  assert.equal(b.kind,'penanggal')
  assert.equal(h.marked,0)
  assert.equal(b.targetSeat,0)
  assert.equal(b.hp,STILTS.bossHp)
  assert.equal(gap(b,h.body),0)
  Object.assign(q,h.lamp)
  tick(s,light,light)
  assert.equal(h.light,0)
  assert.equal(lampUnlocked(s),false)
  until(s,()=>lampUnlocked(s))
  assert.ok(gap(b,h.body)>=STILTS.lure)
  Object.assign(p,h.lamp)
  p.x-=1.5
  q.x+=STILTS.reach+.1
  assert.equal(canLightLamp(s,p),false)
  assert.equal(canLightLamp(s,q),false)
  Object.assign(q,h.lamp)
  assert.equal(canLightLamp(s,q),true)
  tick(s,light,light)
  assert.deepEqual(event(s,'lamp'),{type:'lamp',target:'player',seat:1,...h.lamp})
  assert.ok(h.light>0 && h.light<1)
  assert.equal(canLightLamp(s,q),false)
  for(let i=1;i<60*STILTS.lightTime;i++) {
    tick(s,light,light)
    assert.equal(event(s,'lamp'),undefined)
  }
  assert.equal(h.phase,'return')
  assert.equal(h.light,1)
  assert.equal(b.skill,undefined)
  const replay=JSON.parse(JSON.stringify(s))
  until(s,()=>h.phase==='exposed',3,()=>{tick(s);tick(replay)})
  assert.deepEqual(replay,s)
  assert.equal(gap(b,h.body),0)
  assert.equal(b.action,'stunned')
  assert.equal(b.duration,STILTS.exposeTime)
  assert.ok(event(s,'stun'))
  until(s,()=>h.phase==='hunt')
  assert.equal(h.cycle,2)
  assert.equal(h.light,0)
  assert.equal(h.marked,1)
  assert.equal(b.targetSeat,1)
  assert.equal(b.stagger,0)
})

test('离体伤害有上限，远射、毒伤、灵宠和高失衡攻击都不能跳过点灯',()=>{
  const s=createStiltBattle('ranger','bomoh')
  const hit={...idle,attack:true}
  const cast={...hit,dash:true}
  let pet=false,poison=false
  for(let i=0;i<60*18;i++) {
    tick(s,hit,i%180===0 ? cast : hit)
    for(const e of s.events) {
      if(e.type==='hit' && e.petMove)pet=true
      if(e.type==='hit' && e.ability==='poison')poison=true
    }
    assert.equal(s.boss.stagger,0)
    assert.equal(s.boss.ward,0)
    assert.equal(s.stilts.cycle,1)
    assert.equal(s.boss.toyol,undefined)
  }
  assert.ok(pet && poison)
  assert.equal(s.boss.hp,STILTS.bossHp-STILTS.huntLimit)
  until(s,()=>s.status==='lost',50)
  assert.equal(s.boss.action==='stunned',false)
})

test('三个战术请求实际进入对应预警，命中一次后解除执行标记',()=>{
  for(const [choice,skill] of ['slam','curse','claws'].entries()) {
    const s=createStiltBattle()
    const {stilts:h,boss:b}=s
    h.tactic=choice
    if(skill==='curse')s.player.z=6
    until(s,()=>b.action==='windup')
    assert.equal(b.skill,skill)
    assert.equal(h.executing,choice)
    assert.equal(h.tactic,undefined)
    assert.equal(s.player.hp,100)
    until(s,()=>!!event(s,'cast'))
    assert.equal(event(s,'cast').skill,skill)
    assert.ok(s.player.hp<100)
    const hp=s.player.hp
    until(s,()=>h.executing===undefined)
    assert.equal(s.player.hp,hp)
  }
  const s=createStiltBattle()
  s.stilts.tactic=2
  s.player.z=9
  until(s,()=>s.boss.action==='windup')
  assert.notEqual(s.boss.skill,'claws')
  assert.equal(s.stilts.executing,undefined)
})

test('游侠藤网可以截停追击，但不会代替点灯或提前触发失衡',()=>{
  const s=createStiltBattle('ranger','healer')
  tick(s,{...idle,counter:true})
  until(s,()=>!!event(s,'snare'))
  assert.equal(s.fields.some(f=>f.kind==='net'),false)
  assert.equal(s.boss.action,'recover')
  assert.equal(s.boss.stagger,0)
  assert.equal(s.stilts.phase,'hunt')
  assert.equal(s.stilts.light,0)
  until(s,()=>s.boss.action==='windup')
})

test('及时点灯打断未命中的战术，回返后清理预警和执行标记',()=>{
  const s=createStiltBattle()
  const {stilts:h,boss:b}=s
  Object.assign(s.partner,h.lamp)
  s.player.z=8
  b.z=3
  b.progress=.99
  h.tactic=0
  tick(s)
  assert.equal(h.executing,0)
  tick(s,idle,light)
  until(s,()=>h.phase==='exposed')
  assert.equal(h.executing,undefined)
  assert.equal(b.skill,undefined)
  assert.equal(s.player.hp,s.player.maxHp)
})

test('仅剩一人时也要引离一次，返回灯架可以独自点灯，本轮结束重新上锁',()=>{
  for(const seat of [0,1]) {
    const s=createStiltBattle()
    const {stilts:h,boss:b}=s
    const survivor=seat ? s.partner : s.player
    const dead=seat ? s.player : s.partner
    Object.assign(dead,{hp:0,action:'dead'})
    Object.assign(survivor,h.lamp)
    tick(s,light,light)
    assert.equal(h.light,0)
    assert.equal(h.marked,seat)
    assert.equal(b.targetSeat,seat)
    survivor.z=7
    until(s,()=>h.soloUnlocked)
    Object.assign(survivor,h.lamp)
    Object.assign(b,h.body)
    until(s,()=>canLightLamp(s,survivor))
    tick(s,light,light)
    assert.equal(event(s,'lamp').seat,seat)
    until(s,()=>h.cycle===2)
    assert.equal(h.marked,seat)
    assert.equal(h.soloUnlocked,undefined)
    assert.equal(lampUnlocked(s),false)
  }
})

test('AI 引魂、集火、支援分别改变走位、攻击和施法，灯可点时优先点灯',()=>{
  const s=createStiltBattle('pendekar','bomoh')
  const p=s.partner
  const ask=(seat,choice)=>{
    const order={choice,active:false,source:'model',until:s.time+5}
    const keys=allyInput(s,seat,order)
    assert.equal(order.active,true)
    return keys
  }
  const pull=ask(0,0)
  assert.notEqual(pull.x,allyInput(s,0).x)
  assert.equal(ask(1,0).attack,false)
  Object.assign(s.boss,{z:0})
  assert.equal(ask(1,1).attack,true)
  assert.equal(ask(1,2).counter,true)
  Object.assign(p,s.stilts.lamp)
  s.boss.z=4
  for(const choice of [0,1,2])assert.equal(allyInput(s,1,{choice}).interact,true)
})

test('四个职业均能与默认搭档通过普通输入轮换引头、点灯和集火',()=>{
  for(const job of jobs) {
    const s=createStiltBattle(job,companionFor(job))
    const lights=[],hits=[0,0]
    until(s,()=>s.status!=='playing',65,()=>{
      tick(s,allyInput(s,0),allyInput(s,1))
      for(const e of s.events) {
        if(e.type==='lamp')lights.push(e.seat)
        if(e.type==='hit' && e.target==='boss')hits[e.seat]+=e.amount
      }
    })
    assert.equal(s.status,'won',job)
    assert.ok(hits.every(n=>n>0))
    assert.equal(hits[0]+hits[1],STILTS.bossHp)
    assert.ok(lights.length>=2)
    lights.forEach((seat,i)=>assert.equal(seat,(i+1)%2))
    assert.equal(s.boss.action,'dead')
    assert.equal(s.stilts.phase,'exposed')
    assert.equal(event(s,'won').target,'boss')
  }
})

test('两人只按提示移动、点灯和普攻即可通关，且能完整看到三招',()=>{
  for(const job of jobs) {
    const s=createStiltBattle(job,companionFor(job))
    const moves=new Set()
    const play=(p,seat)=>{
      const h=s.stilts
      const attack=h.phase!=='hunt' || h.light>0
      const target=attack ? h.body : h.marked===seat ? {x:-4,z:6} : h.lamp
      const range=attack ? KITS[p.job].range*.72 : .7
      const d=gap(target,p)
      const direction=d>range ? {x:(target.x-p.x)/d,z:(target.z-p.z)/d} : {}
      const interact=canLightLamp(s,p) && Math.floor(s.time*60)%26===0
      return {...idle,...direction,attack,interact}
    }
    until(s,()=>s.status!=='playing',75,()=>{
      tick(s,play(s.player,0),play(s.partner,1))
      for(const e of s.events)if(e.type==='cast')moves.add(e.skill)
    })
    assert.equal(s.status,'won',job)
    assert.deepEqual(moves,new Set(['slam','curse','claws']))
  }
})
