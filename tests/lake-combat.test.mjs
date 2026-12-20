import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ARENA_RADIUS, LAKE, allyInput, canLakeInteract, createLakeBattle,
  dragonHidden, lakeDanger, lakeUnsafe, stepDuoBattle,
} from '../src/game/combat.ts'
import { dragonSeat, lakeSector, dragonAttacks, waveZ, coilRadius } from '../src/game/lake.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { dragonChoices } from '../src/game/bossTactics.ts'

const idle={x:0,z:0,attack:false,counter:false,dodge:false,dash:false}
const press={...idle,interact:true}
const attack={...idle,attack:true}
const tick=(s,a=idle,b=idle)=>stepDuoBattle(s,[a,b],1/60)
const has=(s,type)=>s.events.some(e=>e.type===type)
const jobs=['pendekar','healer','ranger','bomoh']
const drive=(s,done,seconds,play=tick)=>{
  for(let i=0;i<seconds*60 && !done(s);i++)play(s)
  assert.ok(done(s),JSON.stringify([s.time,s.status,s.boss.hp,s.player.hp,s.partner.hp,s.lake]))
}
const moveTo=(p,x,z)=>Object.assign(p,{x,z})
const auto=s=>tick(s,allyInput(s,0),allyInput(s,1))

function wind(move,job='pendekar',mate='pendekar') {
  const s=createLakeBattle(job,mate)
  if(move==='doom')Object.assign(s.lake,{phase:'rage',cycle:3})
  else if(move==='mirror'||move==='coil')Object.assign(s.lake,{phase:'dive',cycle:2,sequence:move==='mirror'?1:0})
  else if(move!=='wave') Object.assign(s.lake,{sequence:1,tactic:dragonChoices.indexOf(move)})
  drive(s,()=>s.boss.action==='windup',1)
  assert.equal(s.lake.move,move)
  assert.ok(has(s,'dragonCast'))
  return s
}

test('巨浪沿湖面推进，缺口和穿浪闪避无伤；留在墙内每人只受伤一次',()=>{
  const s=wind('wave')
  const {boss:b,lake:h,player:p,partner:q}=s
  moveTo(p,h.gapX,3)
  moveTo(q,-h.gapX,3)
  assert.equal(b.ward,0)
  assert.ok(!lakeDanger(s,p) && lakeDanger(s,q))
  assert.equal(lakeDanger(s,{x:h.gapX+LAKE.gapHalf-.01,z:0}),false)
  drive(s,()=>b.action==='pounce',2)
  assert.equal(waveZ(b),-12.5)
  assert.ok(!lakeDanger(s,q))
  drive(s,()=>waveZ(b)>=1.6,2)
  assert.equal(q.hp,q.maxHp)
  const copy=structuredClone(s)
  tick(copy,idle,{...idle,z:-1,dodge:true})
  drive(copy,()=>copy.boss.action==='recover',2)
  assert.equal(copy.partner.hp,q.maxHp)
  drive(s,()=>b.action==='recover',2)
  assert.equal(p.hp,p.maxHp)
  assert.equal(q.hp,q.maxHp-dragonAttacks.wave.damage)
  assert.equal(h.gapX,undefined)
  assert.equal(h.nextHit,undefined)
})

test('焚湖龙息逐帧扫过扇形，命中方向和扫角一致，游侠藤网在火线接触时截停',()=>{
  const s=wind('breath','ranger','healer')
  const {boss:b,player:p,partner:q,lake:h}=s
  const at=(a,d=4)=>({x:b.x+Math.sin(a)*d,z:b.z+Math.cos(a)*d})
  const angle=b.yaw
  Object.assign(p,at(angle+h.sweep*.5))
  Object.assign(q,at(angle-Math.sign(h.sweep)))
  assert.ok(lakeDanger(s,at(angle+LAKE.breathHalf-.01)))
  assert.ok(!lakeDanger(s,at(angle+LAKE.breathHalf+.01)))
  drive(s,()=>b.action==='pounce',2)
  const copy=structuredClone(s)
  copy.fields.push({id:1,kind:'net',seat:0,remaining:4,duration:4,radius:1,pulse:0,...at(angle+h.sweep*.3)})
  drive(copy,()=>has(copy,'snare'),1.3)
  assert.equal(copy.fields.length,0)
  assert.equal(copy.player.hp,p.maxHp)
  assert.equal(copy.boss.action,'recover')
  drive(s,()=>b.progress>=.5-1e-9,2)
  assert.ok(Math.abs(b.yaw-angle-h.sweep*.5)<1e-6)
  assert.ok(Math.abs(Math.hypot(b.targetX,b.targetZ)-ARENA_RADIUS)<1e-6)
  assert.equal(p.hp,p.maxHp-dragonAttacks.breath.damage)
  drive(s,()=>b.action==='recover',2)
  assert.equal(q.hp,q.maxHp)
})

test('漩涡持续牵引玩家与灵宠，核心按间隔结算，逆流跑动可脱离',()=>{
  const s=wind('vortex')
  const {boss:b,player:p,partner:q}=s
  moveTo(p,b.targetX,b.targetZ)
  moveTo(q,b.targetX+4,b.targetZ)
  drive(s,()=>b.action==='pounce',2)
  const pet=q.petLife,dist=v=>Math.hypot(v.x-b.targetX,v.z-b.targetZ)
  const from=dist(q),before=dist(pet)
  const copy=structuredClone(s)
  for(let i=0;i<35;i++) {
    tick(s)
    tick(copy,idle,{...idle,x:1})
  }
  assert.ok(dist(pet)<before && dist(q)<from && dist(copy.partner)>from)
  assert.equal(p.hp,p.maxHp-dragonAttacks.vortex.damage)
  for(let i=0;i<10;i++)tick(s)
  assert.equal(p.hp,p.maxHp-2*dragonAttacks.vortex.damage)
  drive(s,()=>b.action==='recover',3)
  assert.equal(p.hp,p.maxHp-5*dragonAttacks.vortex.damage)
})

test('雷链两人拉开七米就断，靠在一起直到倒数结束会同时受击。独自生还时不再选雷链',()=>{
  const s=wind('storm')
  const copy=structuredClone(s)
  moveTo(copy.player,-3.5,4)
  moveTo(copy.partner,3.5,4)
  tick(copy)
  assert.ok(copy.lake.success && has(copy,'dragonBreak'))
  assert.equal(copy.player.hp,100)
  const lostMate=structuredClone(s)
  lostMate.partner.hp=0
  tick(lostMate)
  assert.ok(lostMate.lake.success)
  assert.equal(lostMate.player.hp,100)
  const lethal=structuredClone(s)
  lethal.player.hp=1
  drive(lethal,()=>lethal.boss.action==='pounce',3)
  assert.equal(lethal.player.hp,0)
  assert.equal(lethal.partner.hp,100-dragonAttacks.storm.damage)
  drive(s,()=>s.boss.action==='pounce',3)
  assert.equal(s.lake.success,false)
  for(const p of [s.player,s.partner])assert.equal(p.hp,100-dragonAttacks.storm.damage)
  for(const pending of [true,false]) {
    const solo=createLakeBattle()
    solo.partner.hp=0
    Object.assign(solo.lake,pending?{sequence:2,follow:'storm'}:{sequence:1,tactic:1})
    drive(solo,()=>solo.boss.action==='windup',1)
    assert.notEqual(solo.lake.move,'storm')
    assert.notEqual(solo.lake.follow,'storm')
  }
})

test('盘龙半径与发光鳞片同步收紧，击破后免伤，未击破伤害仅落在外圈。重连不重复碎岸',()=>{
  const s=wind('coil')
  const {lake:h,boss:b}=s
  const sector=h.cracking
  assert.equal(coilRadius(s),9)
  moveTo(s.player,1,0)
  moveTo(s.partner,-5,0)
  drive(s,()=>b.progress>.5,3)
  assert.ok(coilRadius(s)<6 && Math.abs(coilRadius(s)-Math.hypot(b.x,b.z))<1e-8)
  const copy=JSON.parse(JSON.stringify(s))
  drive(s,()=>b.action==='pounce',3,()=>{tick(s);tick(copy)})
  assert.deepEqual(copy,s)
  assert.deepEqual(h.broken,[sector])
  assert.equal(h.success,false)
  assert.equal(s.player.hp,100)
  assert.equal(s.partner.hp,100-dragonAttacks.coil.damage)
  assert.equal(lakeSector(s.events.find(e=>e.type==='collapse')),sector)
  const strike=wind('coil')
  drive(strike,()=>strike.boss.action==='pounce',5,auto)
  assert.ok(strike.lake.success && has(strike,'dragonBreak'))
  assert.equal(strike.lake.broken.length,1)
  assert.ok(strike.lake.meter>=strike.lake.goal)
})

test('龙魂分身只接受近身辨认后的直接命中，假影、远射、灵宠和旧毒均不能破幻',()=>{
  const s=wind('mirror','ranger','pendekar')
  const {player:p,boss:b,lake:h}=s
  assert.equal(h.shades.length,2)
  assert.ok(dragonHidden(s))
  const decoy=h.shades[0]
  moveTo(p,decoy.x,decoy.z+1.6)
  b.poison=2
  b.poisonTick=.1
  b.poisonSeat=0
  p.petAttack={id:1,move:'gale',source:'local',bossId:0,x:b.x,z:b.z,originX:p.x,originZ:p.z,progress:.55,duration:1}
  drive(s,()=>has(s,'block'),1,()=>tick(s,attack))
  assert.equal(p.petAttack,undefined)
  moveTo(p,b.x,b.z+3.7)
  for(let i=0;i<68;i++)tick(s,attack)
  assert.equal(b.hp,b.maxHp)
  assert.equal(h.meter,0)
  const failed=structuredClone(s)
  drive(failed,()=>failed.boss.action==='pounce',5)
  assert.equal(failed.player.hp,100-dragonAttacks.mirror.damage)
  moveTo(p,b.x,b.z+2)
  drive(s,()=>has(s,'dragonBreak'),1,()=>tick(s,attack))
  assert.ok(!dragonHidden(s) && h.success)
  assert.ok(b.hp<b.maxHp)
  drive(s,()=>b.action==='recover',1)
  assert.equal(h.shades,undefined)
})

test('灭世必须两人都出手。单方打满、队友倒地、两人接力和断线恢复分别结算',()=>{
  const s=wind('doom','pendekar','pendekar')
  const {boss:b,player:p,partner:q,lake:h}=s
  moveTo(p,b.x-1.7,b.z)
  moveTo(q,b.x+1.7,b.z)
  drive(s,()=>h.meter===h.goal,5,()=>tick(s,attack))
  assert.deepEqual(h.contributed,[true,false])
  const resumed=JSON.parse(JSON.stringify(s)),solo=structuredClone(s)
  solo.partner.hp=0
  tick(solo)
  assert.equal(solo.lake.goal,55)
  assert.equal(solo.lake.success,true)
  const failed=structuredClone(s)
  drive(failed,()=>failed.boss.action==='pounce',5)
  for(const v of [failed.player,failed.partner])assert.equal(v.hp,100-dragonAttacks.doom.damage)
  assert.equal(failed.lake.broken.length,1)
  drive(s,()=>b.action==='pounce',1,()=>{tick(s,idle,attack);tick(resumed,idle,attack)})
  assert.deepEqual(s,resumed)
  assert.deepEqual(h.contributed,[true,true])
  assert.equal(h.success,true)
  assert.equal(h.broken.length,0)
  assert.equal(h.cracking,undefined)
  assert.ok(has(s,'dragonBreak'))
})

test('外缘扇区固定，离开积水立即重置计时，狂暴安全圈只缩到最小半径',()=>{
  const s=createLakeBattle(),{lake:h,player:p}=s
  const point=(index,r)=>{
    const a=(index+.5)*2*Math.PI/LAKE.sectors
    return {x:r*Math.cos(a),z:r*Math.sin(a)}
  }
  const edge=LAKE.innerRadius
  h.broken=[0,3,6]
  for(let i=0;i<LAKE.sectors;i++) {
    assert.equal(lakeSector(point(i,9)),i)
    assert.equal(lakeUnsafe(s,point(i,edge-.01)),false)
    assert.equal(lakeUnsafe(s,point(i,edge+.01)),h.broken.includes(i))
  }
  Object.assign(p,point(3,9))
  s.boss.duration=50
  for(let i=0;i<45;i++)tick(s)
  assert.equal(p.hp,p.maxHp)
  moveTo(p,0,0)
  tick(s)
  assert.equal(p.floodedAt,undefined)
  Object.assign(p,point(3,9))
  for(let i=0;i<61;i++)tick(s)
  assert.equal(p.hp,p.maxHp-LAKE.floodDamage)
  assert.equal(s.events.find(e=>e.type==='hit').flood,true)
  p.shield=3
  p.shieldTime=3
  for(let i=0;i<60;i++)tick(s)
  assert.deepEqual(s.events.filter(e=>e.flood).map(e=>[e.type,e.amount]),[['absorb',3],['hit',LAKE.floodDamage-3]])
  h.phase='rage'
  moveTo(p,1,-1)
  moveTo(s.partner,2,2)
  for(let i=0;i<60*(LAKE.shrinkTime+1);i++)tick(s)
  assert.equal(h.radius,LAKE.minRadius)
  assert.equal(lakeUnsafe(s,point(2,h.radius+.05)),true)
  assert.equal(lakeUnsafe(s,point(2,h.radius-.05)),false)
  assert.deepEqual(createLakeBattle().lake.broken,[])
})

test('巨龙优先追击治疗和远程目标，三个模型起手会接不同追击，连招结束后清掉标记',()=>{
  const s=createLakeBattle('ranger','healer')
  moveTo(s.player,1,1)
  moveTo(s.partner,0,5)
  assert.equal(dragonSeat(s),1)
  moveTo(s.partner,-2,1)
  assert.equal(dragonSeat(s),0)
  s.partner.counterCd=9
  assert.equal(dragonSeat(s),1)
  for(const [id,move] of dragonChoices.entries()) {
    const trial=wind(move)
    const {lake:h,boss:b}=trial
    assert.equal(h.executing,id)
    assert.equal(h.combo,1)
    const follow=h.follow
    assert.ok(follow && follow!==move)
    drive(trial,()=>b.action==='recover',6)
    assert.equal(h.executing,id)
    drive(trial,()=>b.action==='windup',2)
    assert.equal(h.move,follow)
    assert.equal(h.combo,2)
    drive(trial,()=>b.action==='recover',6)
    assert.equal(h.executing,undefined)
    assert.equal(h.combo,undefined)
  }
})

test('雷链期间跨过阶段血线，必须完成断链判定和反馈，无需补刀即可转阶段',()=>{
  const s=wind('storm')
  const {boss:b,lake:h,player:p,partner:q}=s
  b.hp=b.maxHp*LAKE.diveRatio+1
  moveTo(p,b.x,b.z+1.8)
  moveTo(q,b.x+1,b.z+1.8)
  drive(s,()=>b.hp<=b.maxHp*LAKE.diveRatio,1,()=>tick(s,attack))
  assert.equal(h.move,'storm')
  assert.equal(h.phase,'hunt')
  moveTo(p,-4,2)
  moveTo(q,4,2)
  tick(s)
  assert.ok(h.success && has(s,'dragonBreak'))
  drive(s,()=>h.phase==='dive',1)
  assert.ok(has(s,'dragonPhase'))
  assert.equal(h.move,undefined)
  drive(s,()=>b.action==='windup',1)
  assert.equal(h.move,'coil')
})

test('开场先出巨浪，模型不能挤掉首招、安排连续重复或在切阶段后使用旧建议',()=>{
  const s=createLakeBattle()
  const {lake:h,boss:b}=s
  h.tactic=0
  h.intel={gap:3.5,pairGap:3,heals:0,petHits:1}
  drive(s,()=>b.action==='windup',1)
  assert.equal(h.move,'wave')
  assert.equal(h.tactic,0)
  drive(s,()=>h.move==='breath',7)
  assert.equal(h.executing,0)
  assert.equal(h.intel.petHits,1)
  b.hp=b.maxHp*LAKE.diveRatio+1
  moveTo(s.player,b.x,b.z+1.85)
  drive(s,()=>h.phase==='dive',1,()=>tick(s,attack))
  assert.equal(h.tactic,undefined)
  assert.equal(h.intel,undefined)
  assert.equal(h.nextHit,undefined)
  assert.equal(h.follow,undefined)
  assert.ok(has(s,'dragonPhase'))
  drive(s,()=>b.action==='windup',1)
  assert.equal(h.move,'coil')
  const repeat=createLakeBattle()
  Object.assign(repeat.lake,{tactic:0,seen:['wave','breath'],sequence:2})
  drive(repeat,()=>has(repeat,'dragonCast'),1)
  assert.notEqual(repeat.lake.move,'breath')
  assert.notEqual(repeat.lake.move,'wave')
  assert.equal(repeat.lake.executing,undefined)
})

test('10% 继续扣血、缩圈和出招，先发起者仍能进攻，合击只平分实际余血',()=>{
  const s=createLakeBattle()
  const {lake:h,boss:b,player:p}=s
  const threshold=LAKE.bossHp*LAKE.finishRatio
  Object.assign(h,{phase:'rage',cycle:3})
  b.hp=threshold+1
  moveTo(p,0,b.z+1.8)
  drive(s,()=>h.phase==='finish',1,()=>tick(s,attack))
  assert.equal(h.cycle,4)
  const start=b.hp
  assert.ok(start<threshold)
  assert.ok(has(s,'finalRage'))
  assert.ok(b.enraged)
  assert.notEqual(b.action,'stunned')
  tick(s,press)
  assert.equal(s.events.find(e=>e.type==='resonate').seat,0)
  for(let i=0;i<90;i++) {
    tick(s,{...attack,interact:true})
    assert.ok(!has(s,'resonate'))
  }
  assert.equal(s.status,'playing')
  assert.ok(h.radius<ARENA_RADIUS)
  assert.ok(h.move)
  const left=b.hp
  assert.ok(left<start)
  assert.deepEqual(h.ready,[true,false])
  tick(s,idle,press)
  assert.equal(s.events.find(e=>e.type==='resonate').seat,1)
  assert.equal(s.status,'won')
  assert.equal(b.hp,0)
  assert.equal(b.action,'dead')
  assert.equal(s.events.find(e=>e.type==='finish').amount,left)
  assert.ok(h.combined)
  assert.deepEqual(s.events.filter(e=>e.type==='hit').map(e=>e.amount),[Math.ceil(left/2),Math.floor(left/2)])
  assert.ok(has(s,'won'))
  tick(s,press,press)
  assert.equal(s.events.length,0)
})

test('灭世蓄力时过 10% 保留招式与毒伤，一人发起合击后仍能直接击杀',()=>{
  const s=wind('doom')
  const {boss:b,lake:h}=s
  Object.assign(b,{hp:LAKE.bossHp*LAKE.finishRatio+1,poisonSeat:0,poison:2,poisonTick:0})
  const old=b.progress
  tick(s,press,press)
  assert.ok(has(s,'finalRage'))
  assert.equal(h.phase,'finish')
  assert.deepEqual(h.ready,[false,false])
  assert.equal(h.move,'doom')
  assert.equal(b.action,'windup')
  assert.ok(b.progress>old && b.poison>0)
  assert.equal(h.meter,0)
  b.hp=2
  tick(s,idle,press)
  assert.equal(s.status,'playing')
  assert.deepEqual(h.ready,[false,true])
  drive(s,()=>s.status==='won',1.1)
  assert.equal(b.hp,0)
  assert.equal(h.move,undefined)
  assert.equal(s.events.find(e=>e.ability==='poison').amount,2)
  assert.ok(has(s,'won') && !has(s,'finish') && !h.combined)
})

test('AI 不会主动发起，玩家按下时立即配合，在飞行中弹体或毒伤之前完成合击',()=>{
  const s=wind('storm')
  Object.assign(s.lake,{phase:'finish',cycle:4})
  Object.assign(s.boss,{hp:1,poisonSeat:0,poison:2,poisonTick:0})
  const mate=allyDirector(1)
  assert.ok(!mate.input(s,idle).interact)
  tick(s,press,mate.input(s,press))
  assert.equal(s.status,'won')
  assert.equal(s.lake.combined,true)
  assert.deepEqual(s.lake.ready,[true,true])
  assert.equal(s.events.filter(e=>e.type==='finish').length,1)
  assert.equal(s.events.filter(e=>e.type==='hit').length,1)
  assert.equal(s.events.find(e=>e.type==='hit').amount,1)
  mate.reset()
})

test('等待期间雷链仍会伤人，先确认者生还可完成合击，团灭时仍算失败',()=>{
  for(const survive of [true,false]) {
    const s=wind('storm')
    Object.assign(s.lake,{phase:'finish',cycle:4})
    Object.assign(s.boss,{enraged:true,hp:200,progress:.99})
    s.player.hp=survive?50:1
    s.partner.hp=1
    tick(s,press)
    drive(s,()=>s.status!=='playing',.2)
    assert.equal(s.partner.hp,0)
    assert.equal(s.status,survive?'won':'lost')
    assert.equal(has(s,'finish'),survive)
    assert.equal(!!s.lake.combined,survive)
  }
})

test('幸存搭档可继续打到合击，双方都不行动则失败',()=>{
  for(const seat of [0,1]) {
    const s=createLakeBattle()
    const fallen=seat===0?s.partner:s.player
    fallen.hp=0
    fallen.action='dead'
    drive(s,()=>s.lake.phase==='finish',150,auto)
    tick(s,press,press)
    assert.equal(s.status,'won')
    assert.deepEqual(s.lake.ready,[seat===0,seat===1])
    assert.equal(s.events.find(e=>e.type==='resonate').seat,seat)
  }
  const s=createLakeBattle()
  drive(s,()=>s.status!=='playing',55)
  assert.equal(s.status,'lost')
  assert.equal(s.boss.hp,s.boss.maxHp)
})

test('AI 根据建议游走、支援和集火，遇险会优先离开危险地形',()=>{
  const s=createLakeBattle('pendekar','healer')
  const {partner:q,lake:h}=s
  const plan=choice=>({choice,source:'model',until:20,active:false})
  moveTo(q,0,1)
  moveTo(s.player,2,0)
  s.player.hp=90
  const attack=plan(1),support=plan(2),roam=plan(0)
  assert.equal(allyInput(s,1,attack).attack,true)
  assert.equal(attack.active,true)
  assert.equal(allyInput(s,1,support).counter,true)
  assert.equal(support.active,true)
  assert.notEqual(allyInput(s,1,roam).x,0)
  assert.equal(roam.active,true)
  h.radius=LAKE.minRadius
  moveTo(q,7,0)
  const flee=allyInput(s,1,attack)
  assert.ok(flee.x<0 && !flee.attack)
})

test('16 组职业无需合击通关，均遇见七招、无连续重复，阶段只切换一次，整场伤害与首领生命一致',()=>{
  for(const job of jobs)for(const partner of jobs) {
    const s=createLakeBattle(job,partner)
    let damage=0,previousMove
    const moves=new Set(),stages=new Set(),broken=new Set()
    drive(s,()=>s.status!=='playing',105,()=>{
      const inputs=[allyInput(s,0),allyInput(s,1)]
      stages.add(s.lake.phase)
      assert.ok(inputs.every(k=>!k.interact))
      tick(s,...inputs)
      assert.equal(s.lake.cycle,stages.size+(stages.has(s.lake.phase)?0:1))
      for(const e of s.events) {
        if(e.type==='hit' && e.target==='boss')damage+=e.amount
        if(e.type==='dragonCast'){
          assert.notEqual(previousMove,e.dragonMove)
          previousMove=e.dragonMove
          moves.add(e.dragonMove)
        }
        if(e.type==='collapse') {
          assert.ok(!broken.has(lakeSector(e)))
          broken.add(lakeSector(e))
        }
      }
    })
    assert.equal(s.status,'won')
    assert.equal(damage,LAKE.bossHp)
    assert.deepEqual(s.lake.ready,[false,false])
    assert.ok(!s.lake.combined && !has(s,'finish') && has(s,'won'))
    assert.equal(s.boss.action,'dead')
    assert.deepEqual([...stages],['hunt','dive','rage','finish'])
    assert.ok(broken.size>=1)
    for(const move of Object.keys(dragonAttacks))assert.ok(moves.has(move))
  }
})

test('模型始终建议同一个起手，仍会错开最近两招，队友完成雷链、分身与打断',async()=>{
  const {bossDirector}=await import('../src/game/bossDirector.ts')
  for(const [choice,spell] of dragonChoices.entries()){
    const s=createLakeBattle('pendekar','healer')
    const brain=bossDirector(async()=>choice),ally=allyDirector(1,async()=>choice)
    const casts=[],broken=new Set()
    let applied=0
    for(let i=0;i<60*100 && s.status==='playing';i++) {
      tick(s,allyInput(s,0),ally.input(s))
      brain.observe(s)
      if(i%6===0)await Promise.resolve()
      for(const e of s.events){
        if(e.type==='dragonBreak')broken.add(e.dragonMove)
        if(e.type!=='dragonCast')continue
        const move=e.dragonMove
        assert.ok(!casts.slice(-2).includes(move))
        if(s.lake.executing!==undefined && s.lake.combo===1) {
          assert.equal(move,spell)
          applied++
        }
        casts.push(move)
      }
    }
    brain.reset()
    ally.reset()
    assert.ok(applied>0)
    assert.equal(s.status,'won')
    assert.equal(new Set(casts).size,7)
    for(const skill of ['storm','mirror','doom'])assert.ok(broken.has(skill),spell+' '+skill)
  }
})
