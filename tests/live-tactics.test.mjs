import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { createRooms } from '../server/rooms.mjs'
import { createBattle, createDuoBattle, stepBattle } from '../src/game/combat.ts'
import { liveTactics } from '../src/game/liveTactics.ts'
import { petDirector } from '../src/game/petDirector.ts'
import { petLedger } from '../src/game/petExperience.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { tacticText, relay, twinStrike, responseTime, orderRate } from '../src/ui/tacticHud.ts'

test('双人房仅在战术变化时附带摘要，客机保留小鬼世界编号，断线重连首帧补齐',async()=>{
  let now=0
  const choose=async(o,signal,report)=>{
    report({source:'model',input:18,output:1})
    return o.team?.self??1
  }
  const rooms=createRooms({now:()=>now,planner:Object.assign(choose,{boss:choose,order:choose})})
  function peer() {
    return {
      frames:0,changes:[],
      send(packet) {
        if(packet.type==='seat')this.ticket=packet
        if(packet.type!=='frame')return
        this.frames++
        this.state=structuredClone(packet.state)
        if(packet.tactics)this.changes.push(structuredClone(packet.tactics))
      },
      post(type,data) {rooms.receive(this,{type,...data})},
    }
  }
  const a=peer(),b=peer(),rejoined=peer()
  a.post('create',{character:{profession:'ranger'}})
  b.post('join',{code:a.ticket.code,character:{profession:'bomoh'}})
  a.post('start')
  for(const p of [a,b])p.post('ready')
  assert.equal(a.changes.length,0)
  let seq=0
  async function simulate(ticks) {
    for(let tick=0;tick<ticks;tick++) {
      const input={x:0,z:0,attack:true,dodge:false,counter:false,dash:false}
      for(const p of [a,b])p.post('input',{seq:seq++,input})
      for(let i=0;i<3;i++) {
        now+=1000/60
        rooms.tick()
      }
      await flush()
    }
  }
  await simulate(230)
  assert.deepEqual(a.changes,b.changes)
  assert.ok(a.changes.length>2 && a.changes.length<a.frames/3)
  const current=a.changes.at(-1)
  assert.equal(a.state.bossReview,undefined)
  assert.equal(a.state.tactics,undefined)
  assert.deepEqual(current.bosses.map(x=>x.boss),['金瞳','紫瞳'])
  assert.ok(current.orders.total>=2)
  assert.equal(fromMySeat(b.state,1).player.job,'bomoh')
  assert.match(current.pets[1].choice,/弦月刃|流萤粉|月蚀爆/)
  assert.match(current.pets[0].choice,/破空啄|三羽连射|季风旋/)
  const calls=a.state.agentUsage.boss.calls
  rooms.disconnect(b)
  rejoined.post('resume',{code:b.ticket.code,token:b.ticket.token})
  assert.equal(rejoined.ticket.seat,1)
  assert.deepEqual(rejoined.changes,[current])
  assert.equal(rejoined.state.agentUsage.boss.calls,calls)
  for(let tick=0;tick<60*120 && rejoined.state.status==='playing';tick++) {
    now+=1000/60
    rooms.tick()
    if(tick%30===0)await flush()
  }
  assert.notEqual(rejoined.state.status,'playing')
  const count=rejoined.changes.length
  a.post('retry')
  rejoined.post('retry')
  assert.equal(rejoined.state.time,0)
  assert.equal(rejoined.changes.length,count)
  assert.equal(rejoined.state.agentUsage.boss.calls,0)
})

test('单机同一招式后续伤害不回写旧画面，空闲帧复用摘要，再战不继承',()=>{
  const s=createBattle()
  const brain=petDirector(0,petLedger('pendekar','pendekar'))
  Object.assign(s.boss,{x:s.player.x,z:s.player.z-1.5,action:'recover',duration:5})
  const tick=()=>{
    stepBattle(s,{x:0,z:0,attack:true},1/60)
    brain.observe(s)
  }
  for(let i=0;i<60 && !s.player.petAttack;i++)tick()
  const snapshot=liveTactics(s)
  assert.equal(snapshot.pets[0].source,'local')
  assert.equal(liveTactics(s,snapshot),snapshot)
  for(let i=0;i<60;i++)tick()
  const hit=liveTactics(s,snapshot)
  assert.notEqual(hit,snapshot)
  assert.equal(snapshot.pets[0].damage,undefined)
  assert.ok(hit.pets[0].damage>0)
  assert.equal(liveTactics(createBattle()),undefined)
})

test('两侧战术按真实来源、决策时刻和实际结果显示，候选与行动不混算',()=>{
  const d={time:3.8,choice:'双生雷链',observation:'两人相距约 3 米',source:'cache',status:'待起手',executed:false}
  const pending=tacticText(d,56.3)
  assert.equal(pending.time,'01:00')
  assert.equal(pending.source,'缓存')
  assert.equal(pending.result,'待起手')
  assert.match(pending.effect,/7 米/)
  assert.equal(tacticText({...d,status:'雷链已断',executed:true}).result,'雷链已断')
  assert.equal(tacticText({...d,choice:'油浪折返'}).effect,'三重油浪 → 折返滑行')
  assert.equal(tacticText({...d,choice:'猛虎扑袭',source:'memory',status:'命中',damage:8}).result,'命中 · 伤害 8')
  assert.equal(orderRate({used:0,total:0}),'—')
  assert.equal(orderRate({used:2,total:3}),'67%')
  assert.deepEqual([undefined,0,1512].map(responseTime),['—','0 ms','1.51 秒'])
})

test('双宠接力和双鬼合击只在实际协作后亮起，离线战报沿用起手时的观察',()=>{
  const s=createDuoBattle('pendekar','healer')
  const log=battleLog()
  assert.equal(relay(s),undefined)
  assert.equal(twinStrike(s),undefined)
  s.player.petAttack={move:'roar',follow:'ram'}
  assert.match(relay(s),/藤甲冲撞 → 震山吼/)
  delete s.player.petAttack
  Object.assign(s.boss,{toyol:{response:'ambushPair'},action:'windup'})
  assert.equal(twinStrike(s),undefined)
  Object.assign(s.twin,{toyol:{response:'slamPair'},action:'windup'})
  assert.deepEqual(twinStrike(s),{name:'金瞳闪袭 → 紫瞳追砸',source:'本地'})
  log.observe(s)
  const local=log.localBoss(1)
  const observation=local.observation
  s.time=1
  s.partner.z+=3
  s.twin.action='recover'
  log.observe(s)
  assert.equal(local.line.result,'落空')
  assert.equal(log.localBoss(1).observation,observation)
  assert.equal(twinStrike(s),undefined)
  log.reset()
  assert.equal(log.localBoss(1),undefined)
})
