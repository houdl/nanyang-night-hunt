import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {allyInput,createBattle,createDuoBattle,createAlleyBattle,inSkillArea,stepDuoBattle} from '../src/game/combat.ts'
import {fromMySeat,tweenBattle} from '../src/game/duo.ts'
import {battleLog} from '../src/game/battleLog.ts'
import {petLedger} from '../src/game/petExperience.ts'
import {petDirector} from '../src/game/petDirector.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
const attack={...idle,attack:true}
function step(s,frames=1,keys=idle,observe=()=>{}) {
  const events=[]
  for(let i=0;i<frames;i++) {
    stepDuoBattle(s,[keys,idle],1/60)
    observe(s)
    events.push(...s.events)
  }
  return events
}
function freeze(b) {
  Object.assign(b,{action:'recover',skill:undefined,progress:0,duration:120,maxStagger:10000})
}
function setup(s=createBattle()) {
  s.shades=[]
  freeze(s.boss)
  if(s.twin)freeze(s.twin)
  step(s)
  return s
}
function wind(b,skill,props={}) {
  Object.assign(b,{skill,action:'windup',duration:1,progress:.999,x:0,z:0,yaw:0,...props})
}

test('闪避实际离开重砸落点，主人仍吃满伤害，接下来的冷却内不会再闪',()=>{
  const s=setup(),p=s.player,life=p.petLife
  wind(s.boss,'slam',{progress:.65,targetX:p.x,targetZ:p.z})
  assert.ok(inSkillArea(s.boss,life))
  const events=step(s,60)
  assert.equal(events.filter(e=>e.type==='petDodge').length,1)
  assert.deepEqual([p.hp,life.hp,life.action],[79,60,'follow'])
  wind(s.boss,'curse')
  assert.equal(step(s).some(e=>e.type==='petDodge'),false)
  assert.deepEqual([p.hp,life.hp],[67,48])
})

test('油浪按灵宠脚下的通道结算，主人站在间隙时不会被连带扣血、扣盾或击退',()=>{
  const s=setup(createAlleyBattle()),p=s.player,life=p.petLife
  p.shield=16;p.shieldTime=5
  life.dodgeReadyAt=100
  wind(s.boss,'jets',{x:life.x})
  assert.equal(inSkillArea(s.boss,p),false)
  const events=step(s)
  assert.deepEqual([p.hp,p.shield,p.action,life.hp],[100,16,'idle',40])
  assert.deepEqual(events.filter(e=>e.target==='pet').map(e=>[e.type,e.seat,e.amount]),[['petHurt',0,20]])
})

test('濒危时停止战斗和拾取，回到身边逐秒恢复，治疗达到 36 重新出击',()=>{
  const s=setup(),p=s.player,life=p.petLife
  life.hp=30
  life.dodgeReadyAt=100
  p.petOrder={move:'pounce',source:'agent',until:5}
  s.orb={x:2,z:4,amount:20,readyAt:0}
  p.petTarget={x:2,z:4,progress:.99,key:'orb'}
  wind(s.boss,'curse')
  step(s)
  assert.deepEqual([life.action,life.hp,p.petOrder,p.petTarget],['retreat',18,undefined,undefined])
  freeze(s.boss)
  s.boss.z=2
  assert.ok(!step(s,179,attack).some(e=>e.type==='pickup'||e.type==='petCast'))
  assert.equal(life.hp,30)
  assert.ok(s.orb)
  step(s)
  assert.deepEqual([life.action,life.hp],['follow',36])
  const events=step(s,100,attack)
  assert.equal(events.filter(e=>e.type==='pickup').length,1)
  assert.ok(events.some(e=>e.type==='petCast'))
})

test('归零打断攻击，按战斗时钟休养整整 8 秒，半血归队且保护期内不受伤',()=>{
  const s=setup(),p=s.player,life=p.petLife,log=battleLog()
  s.boss.z=2
  step(s,14,attack,log.observe)
  assert.ok(p.petAttack)
  life.hp=8
  wind(s.boss,'claws',{z:1})
  step(s,1,idle,log.observe)
  assert.deepEqual([life.hp,life.action,p.petAttack,s.status],[0,'down',undefined,'playing'])
  assert.equal(life.reviveAt,s.time+8)
  assert.equal(log.pet[0].name,'灵宠休养')
  log.observe(s)
  assert.equal(log.pet.filter(e=>e.name==='灵宠休养').length,1)
  freeze(s.boss)
  s.boss.z=2;s.boss.hp=s.boss.maxHp=5000
  s.orb={x:2,z:4,amount:10,readyAt:0}
  assert.ok(!step(s,479,attack,log.observe).some(e=>e.petMove || e.type==='pickup' || e.type==='petRevive'))
  assert.equal(life.hp,0)
  assert.equal(step(s,1,idle,log.observe).filter(e=>e.type==='petRevive').length,1)
  assert.deepEqual([life.hp,life.action,life.reviveAt],[30,'follow',undefined])
  assert.equal(log.pet[0].name,'灵宠归队')
  wind(s.boss,'curse')
  step(s)
  assert.equal(life.hp,30)
  freeze(s.boss);step(s,92)
  wind(s.boss,'curse')
  step(s)
  assert.equal(life.hp,18)
  const fresh=setup().player.petLife
  assert.deepEqual([fresh.hp,fresh.action,fresh.revivedAt],[60,'follow',undefined])
})

test('同职业双宠各有生命，救援受距离、冷却、主人存活限制，客席显示正确受助方',()=>{
  const s=setup(createDuoBattle()),p=s.player,q=s.partner
  const helper=p.petLife,life=q.petLife
  assert.notEqual(helper,life)
  Object.assign(life,{action:'retreat',hp:12,regenAt:60})
  step(s)
  assert.equal(life.hp,12) // 初始两端相距 5.06 米
  p.x+=.6
  step(s)
  assert.deepEqual([helper.hp,life.hp,life.aidAt],[60,24,s.time])
  const guest=fromMySeat(structuredClone(s),1)
  assert.deepEqual([guest.events[0].type,guest.events[0].seat,guest.player.petLife.hp],['petAid',0,24])
  life.hp=8
  step(s)
  assert.equal(life.hp,8)
  helper.aidReadyAt=0
  p.hp=0
  step(s)
  assert.equal(life.hp,8)
})

test('AI 药师在两人都满血时也会照顾范围内的低血灵宠，阵外和休养中不触发',()=>{
  const s=setup(createAlleyBattle('ranger','healer')),life=s.player.petLife
  s.boss.hp--
  life.hp=18;life.action='retreat'
  assert.equal(allyInput(s,1).counter,true)
  life.z=-6
  assert.equal(allyInput(s,1).counter,false)
  life.z=4;life.hp=0;life.action='down'
  assert.equal(allyInput(s,1).counter,false)
})

test('联机插值只平滑位置，归队不穿场，倒地不延后，可序列化快照能复演相同结果',()=>{
  const s=setup(createDuoBattle()),a=structuredClone(s)
  const life=s.player.petLife
  life.x+=1
  life.hp=30
  const mid=tweenBattle(a,s,.5).player.petLife
  assert.deepEqual([mid.x,mid.hp],[life.x-.5,30])
  life.action='down';life.hp=0;life.reviveAt=s.time+1
  assert.deepEqual(tweenBattle(a,s,.3).player.petLife,life)
  const b=JSON.parse(JSON.stringify(s))
  step(s,60);step(b,60)
  assert.deepEqual(JSON.parse(JSON.stringify(s)),b)
  assert.equal(s.player.petLife.hp,30)
  assert.deepEqual(tweenBattle(a,s,.2).player.petLife,s.player.petLife)
})

test('休养中撤销在途模型选招，晚到回复无效，归队不刷新本局两次预算',async()=>{
  const s=setup(),p=s.player,calls=[]
  s.boss.z=2;s.boss.hp=s.boss.maxHp=10000
  const director=petDirector(0,petLedger('pendekar','pendekar'),(_,signal)=>
    new Promise(resolve=>calls.push({signal,resolve})))
  const play=n=>step(s,n,attack,director.observe)
  play(160)
  assert.equal(calls.length,1)
  Object.assign(p.petLife,{hp:0,action:'down',reviveAt:s.time+8})
  play(479)
  assert.ok(calls[0].signal.aborted)
  calls[0].resolve(1)
  await flush()
  assert.equal(p.petOrder,undefined)
  assert.equal(calls.length,1)
  play(300)
  assert.equal(calls.length,2)
  calls[1].resolve(2)
  await flush()
  play(960)
  assert.equal(calls.length,2)
  director.reset()
})
