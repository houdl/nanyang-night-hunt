import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { createRooms } from '../server/rooms.mjs'
import { allyDirector } from '../src/game/allyDirector.ts'
import { allyInput, bosses, createDuoBattle, createAlleyBattle, createStiltBattle,
  createLakeBattle, stepDuoBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { petDirector } from '../src/game/petDirector.ts'
import { petLedger } from '../src/game/petExperience.ts'
import { teamReview } from '../src/game/teamReview.ts'

test('灵宠缓存建议只计一次，三段范围攻击按两只小鬼实际损血累加',async()=>{
  const s=createDuoBattle('bomoh','ranger')
  s.shades=[]
  for(const b of bosses(s))Object.assign(b,{z:2,action:'recover',duration:60,hp:1800,maxHp:1800,maxStagger:999})
  s.boss.x=-1
  s.twin.x=1
  const brain=petDirector(0,petLedger('bomoh','bomoh'),async(_,signal,report)=>{
    report({source:'cache'})
    return 1
  })
  for(let i=0;i<380;i++) {
    stepDuoBattle(s,[{x:0,z:0,attack:true},{x:0,z:0}],1/60)
    brain.observe(s)
    if(i===165)await flush()
  }
  assert.equal(s.player.petReviews[0].time,undefined)
  assert.equal(s.player.petReviews[0].damage,undefined)
  s.player.hp=0
  s.events=[]
  brain.observe(s)
  s.status='won'
  brain.observe(s)
  const {pet,ally,timeline}=teamReview(structuredClone(s),0,true)
  assert.equal(ally.total,0)
  assert.equal(timeline.length,1)
  assert.equal(pet.total,1)
  assert.equal(pet.used,1)
  assert.equal(pet.latest.source,'cache')
  assert.equal(pet.latest.tactic,'流萤粉')
  assert.match(pet.latest.observation,/命中 [1-9]/)
  assert.match(pet.latest.result,/12 点伤害/)
})

test('同职业的两席只统计各自灵宠，按原始席位区分名字，全队记录按时间倒序',()=>{
  const s=createDuoBattle('ranger','ranger')
  const common={walk:3,chase:2,strikes:2,threats:1}
  s.player.petReviews=[{...common,time:6,move:'dive',used:true,damage:6}]
  s.partner.petReviews=[{...common,time:3,move:'claw',used:false}]
  const {pet,timeline}=teamReview(fromMySeat(s,1),1,true)
  assert.equal(pet.total,1)
  assert.equal(pet.used,0)
  assert.equal(pet.latest.name,'你的赤焰')
  assert.equal(pet.latest.result,'未执行')
  assert.deepEqual(timeline.map(d=>[d.own,d.name,d.time]),[[false,'队友的翠哨',6],[true,'你的赤焰',3]])
})

test('各关战术名称和战况来自发问快照，仅实际交给模拟的战术输入计为执行',async()=>{
  for(const [make,tactic] of [[createAlleyBattle,'守绳'],[createStiltBattle,'引魂'],[createLakeBattle,'游走']]) {
    const s=make('ranger','pendekar')
    const brain=allyDirector(1,async()=>0)
    brain.input(s)
    s.player.hp=73
    s.time=2
    brain.input(s)
    s.player.hp=51
    await flush()
    Object.assign(s.partner,{x:1,z:1})
    s.boss.hp--
    if(s.alley)s.alley.cooldown=3
    for(let i=0;i<5;i++)brain.input(s)
    assert.equal(s.partner.allyReviews,undefined)
    // 反复接管不丢失已执行的建议，结算才同步给双方。
    brain.suspend()
    s.status='lost'
    brain.suspend()
    const {ally}=teamReview(s)
    assert.equal(ally.total,1)
    assert.equal(ally.used,s.lake?0:1)
    assert.equal(ally.latest.tactic,tactic)
    assert.equal(ally.latest.source,'model')
    assert.match(ally.latest.observation,/搭档 73%/)
    assert.equal(ally.latest.used,!s.lake)
    assert.match(ally.latest.result,s.lake?/未执行/:/移动/)
    const retry=make()
    brain.input(retry)
    retry.status='lost'
    brain.suspend()
    assert.equal(teamReview(retry).timeline.length,0)
  }
})

test('长局只同步最新 60 条队友战术，执行率仍按全部有效指令计算',async()=>{
  const s=createAlleyBattle('ranger','pendekar')
  const brain=allyDirector(1,async()=>0)
  brain.input(s)
  Object.assign(s.partner,{x:1,z:1})
  s.boss.hp--
  s.alley.cooldown=3
  for(let i=0;i<65;i++) {
    s.time=2+8*i
    brain.input(s)
    await flush()
    brain.input(s)
  }
  s.status='lost'
  brain.suspend()
  const {timeline,ally}=teamReview(s)
  assert.equal(timeline.length,60)
  assert.equal(timeline.at(-1).time,42)
  assert.equal(ally.total,65)
  assert.equal(ally.used,65)
})

test('二关托管只将真实有效的决策写进结算帧，客机和房主看到同一条托管记录',async()=>{
  let time=0
  const rooms=createRooms({now:()=>time,planner:{
    async ally(data,signal,report) {report({source:'cache'});return 1},
  }})
  const peer=()=>({
    send(m) {
      if(m.type==='seat')this.seat=m
      if(m.type==='frame')this.state=structuredClone(m.state)
    },
    cmd(type,args) {rooms.receive(this,{type,...args})},
  })
  const a=peer(),b=peer()
  a.cmd('create',{stage:2})
  b.cmd('join',{code:a.seat.code})
  a.cmd('start')
  a.cmd('ready')
  b.cmd('ready')
  rooms.disconnect(a)
  for(let n=0;n<2000 && b.state.status==='playing';n++) {
    assert.equal(b.state.player.allyReviews,undefined)
    b.cmd('input',{seq:n,input:allyInput(b.state,1)})
    for(let i=0;i<3;i++){time+=1000/60; rooms.tick()}
    if(n%10===0)await flush()
  }
  assert.notEqual(b.state.status,'playing')
  const host=teamReview(b.state,0,true)
  const guest=teamReview(fromMySeat(b.state,1),1,true)
  assert.match(host.ally.latest.name,/托管自己/)
  assert.match(guest.ally.latest.name,/托管队友/)
  assert.equal(guest.ally.total,b.state.agentUsage.ally.cache)
  assert.equal(guest.ally.used,host.ally.used)
  assert.ok(guest.ally.used>0)
  assert.ok(guest.timeline.every(d=>d.source==='cache' && d.tactic==='集火'))
})
