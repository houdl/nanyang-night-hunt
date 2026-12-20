import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {createAlleyBattle,createBattle,createDuoBattle,stepBattle,stepDuoBattle} from '../src/game/combat.ts'
import {fromMySeat,tweenBattle} from '../src/game/duo.ts'
import {createPetGuide} from '../src/game/pet.ts'
import {petMemory} from '../src/game/petMemory.ts'
import {petFor,petNames,petSpecies,tactics} from '../src/game/petPlans.ts'

test('所有职业组合都有两种不同物种，同职业搭档按房间席位区分，重连不变',()=>{
  for (const a of Object.keys(petNames)) for (const b of Object.keys(petNames)) {
    const host=petFor(a,b,0),guest=petFor(b,a,1)
    assert.equal(host,a)
    assert.notEqual(petSpecies[host],petSpecies[guest])
    assert.equal(petFor(b,a,1),guest)
    if(a!==b) assert.equal(guest,b)
  }
})

const idle={x:0,z:0}
function testStore(){
  const data=new Map()
  return ()=>({getItem:key=>data.get(key)??null,setItem:(key,value)=>data.set(key,value)})
}
function advance(s,frames){
  const events=[]
  for(let i=0;i<frames;i++){
    if(s.partner) stepDuoBattle(s,[idle,idle],1/60)
    else stepBattle(s,idle,1/60)
    events.push(...s.events)
  }
  return events
}
const ball=(p,seat=0)=>({x:p.x,z:p.z-3.2,readyAt:0,seat,amount:19})

test('灵宠不追超过3.2米的球，不提前回能，33帧后只结算一次',()=>{
  const s=createBattle()
  s.orb=ball(s.player)
  s.orb.z-=.01
  advance(s,5)
  assert.equal(s.player.petTarget,undefined)
  s.orb=ball(s.player)
  s.orb.readyAt=.25
  advance(s,9)
  assert.equal(s.player.petTarget,undefined)
  advance(s,33)
  assert.equal(s.player.energy,70)
  assert.ok(s.player.petTarget.progress>.9)
  const pickup=advance(s,2).filter(e=>e.type==='pickup')
  assert.equal(pickup.length,1)
  assert.equal(s.player.energy,89)
  assert.equal(s.player.petTarget,undefined)
  assert.equal(s.orb,null)
})

test('队友先捡球会撤销俯冲，倒地灵宠不代捡，重试无遗留',()=>{
  const s=createDuoBattle('ranger','bomoh')
  s.shades=[]
  s.orb=ball(s.player)
  advance(s,8)
  assert.ok(s.player.petTarget)
  Object.assign(s.partner,{x:s.orb.x,z:s.orb.z})
  const pickups=advance(s,40).filter(e=>e.type==='pickup')
  assert.deepEqual(pickups.map(e=>[e.seat,e.amount]),[[0,19]])
  assert.equal(s.player.petTarget,undefined)
  s.partner.z=4
  s.orb=ball(s.player)
  advance(s,2)
  s.player.hp=0
  advance(s,40)
  assert.equal(s.player.petTarget,undefined)
  assert.ok(s.orb)
  assert.equal(createDuoBattle().player.petTarget,undefined)
})

test('双人分别拾球，镜头交换时保留目标并平滑飞行，不改变模拟快照',()=>{
  const s=createDuoBattle('healer','ranger')
  s.shades=[]
  s.player.energy=94
  s.orb=ball(s.player)
  s.twinOrb=ball(s.partner,1)
  s.twin.poisonSeat=1
  s.twin.poison=3
  s.twin.poisonTick=1
  advance(s,3)
  const a=fromMySeat(structuredClone(s),1)
  advance(s,3)
  const b=fromMySeat(structuredClone(s),1)
  const middle=tweenBattle(a,b,.5)
  assert.equal(middle.player.petTarget.key,'twinOrb')
  assert.equal(middle.twin.poisonSeat,0)
  assert.equal(s.twin.poisonSeat,1)
  assert.ok(middle.player.petTarget.progress>a.player.petTarget.progress)
  assert.ok(middle.player.petTarget.progress<b.player.petTarget.progress)
  assert.equal(advance(s,28).filter(e=>e.type==='pickup').length,2)
  assert.deepEqual([s.player.energy,s.partner.energy],[100,89])
})

test('每位角色有独立名字，模型仅按职业和战况选择，紧急预警先于建议',async()=>{
  assert.equal(new Set(Object.values(petNames)).size,4)
  const calls=[]
  const guide=createPetGuide({request:async context=>{calls.push(context);return 1},book:petMemory(testStore())})
  const s=createBattle({job:'ranger'})
  guide.prepare(s)
  await flush()
  s.time=1
  assert.deepEqual(guide.read(s,false),{online:true,text:tactics(calls[0])[1]})
  assert.deepEqual(calls,[{stage:1,job:'ranger',situation:'engage'}])
  s.time+=.2
  Object.assign(s.boss,{action:'windup',skill:'blink'})
  assert.match(guide.read(s,false).text,/眼纹圈/)
  s.boss.skill=undefined
  s.boss.predicted=true
  s.time+=.2
  assert.match(guide.read(s,true).text,/变向/)
  guide.dispose()
})

test('格挡时灵宠按剑客方位即时提示，切入反击时改为提醒躲避',()=>{
  const guide=createPetGuide({request:async()=>0,book:petMemory(testStore())})
  const s=createBattle()
  Object.assign(s.boss,{action:'guard',z:2,yaw:0})
  const read=()=>{s.time+=.2;return guide.read(s,false).text}
  assert.match(read(),/停手/)
  s.player.z=0
  assert.match(read(),/出刀/)
  s.player.z=4
  Object.assign(s.boss,{action:'windup',skill:'claws',toyol:{response:'riposte'}})
  assert.match(read(),/躲开反击/)
  guide.dispose()
})

test('巷道灵宠按本机位置即时预警，回冲、连击和油污变化不等下一次模型回复',async()=>{
  const s=createAlleyBattle()
  let calls=0
  const guide=createPetGuide({request:async()=>{calls++;return 1},book:petMemory(testStore())})
  guide.prepare(s)
  await flush()
  s.time=1
  s.alley.pools=[{x:s.partner.x,z:s.partner.z,until:s.time+.05}]
  const read=()=>guide.read(fromMySeat(structuredClone(s),1),true)
  assert.match(read().text,/油污/)
  assert.equal(guide.read(s,true).online,true)
  Object.assign(s.boss,{action:'windup',skill:'rush',targetSeat:1,feint:{x:2,z:1,targetX:1,targetZ:0}})
  assert.match(read().text,/蓝影无伤.*红线/)
  delete s.boss.feint
  s.boss.skill='return'
  assert.match(read().text,/回冲已锁线/)
  assert.match(guide.read(s,true).text,/队友/)
  Object.assign(s.boss,{action:'recover',frenzy:1})
  assert.match(read().text,/旋刃/)
  s.boss.frenzy=2
  assert.match(read().text,/油浪/)
  delete s.boss.frenzy
  s.time+=.05
  assert.equal(read().online,true)
  assert.equal(calls,1)
  guide.dispose()
})

test('站桩反制下，灵宠区分站桩者和队友，移入油浪间隙当帧撤掉避险提示',()=>{
  const s=createAlleyBattle()
  const guide=createPetGuide({request:async()=>0,book:petMemory(testStore())})
  s.time=4
  Object.assign(s.boss,{x:0,z:0,yaw:0,targetSeat:1,action:'windup',skill:'jets',oilCounter:true})
  Object.assign(s.partner,{x:0,z:4})
  Object.assign(s.player,{x:0,z:2})
  const guest=()=>guide.read(fromMySeat(structuredClone(s),1),true).text
  assert.match(guest(),/站桩.*横移/)
  assert.match(guide.read(s,true).text,/油浪之间/)
  s.partner.x=1.5
  assert.match(guest(),/边走边打/)
  s.boss.action='recover'
  assert.doesNotMatch(guest(),/站桩|横移|边走边打/)
  guide.dispose()
})

test('慢回复不能覆盖新战况或下一局，离场取消进行中的请求',async()=>{
  const pending=[]
  const request=(context,signal)=>new Promise(resolve=>pending.push({context,signal,resolve}))
  const guide=createPetGuide({request,book:petMemory(testStore())})
  const s=createBattle({job:'bomoh'})
  s.time=1
  assert.equal(guide.read(s,false).online,false)
  s.boss.ward=1
  s.time=5.1
  const before=guide.read(s,false)
  pending[0].resolve(1)
  await flush()
  s.time+=.3
  assert.deepEqual(guide.read(s,false),before)
  guide.reset()
  assert.equal(pending[1].signal.aborted,true)
  pending[1].resolve(0)
  await flush()
  assert.equal(guide.read(s,false).online,false)
  guide.dispose()
  assert.equal(pending.at(-1).signal.aborted,true)
  pending.at(-1).resolve(1)
})

test('断网时本地提示继续工作，每局限制三次请求且至少相隔四秒',async()=>{
  const times=[]
  const s=createBattle({job:'healer'})
  const guide=createPetGuide({request:async()=>{times.push(s.time);throw Error('offline')},book:petMemory(testStore())})
  for(let i=1;i<=60*26;i++){
    s.time=i/60
    s.player.hp=s.time>11 && s.time<16 ? 25 : 90
    s.boss.enraged=s.time>16
    s.boss.ward=s.time>5 && s.time<7 ? 1 : 0
    assert.equal(guide.read(s,true).online,false)
  }
  await flush()
  assert.equal(times.length,3)
  assert.ok(times.every((t,i)=>!i||t-times[i-1]>=4))
  assert.deepEqual(guide.learned,[])
  guide.dispose()
})

test('接战建议只领悟一次，刷新后立即复用，独立记录同职协战灵宠及所属职业',async()=>{
  const storage=testStore()
  const updates=[]
  const guide=createPetGuide({request:async()=>1,pet:'pendekar',book:petMemory(storage),
    onLearn:()=>updates.push(...guide.learned)})
  const state=createBattle({job:'ranger'})
  guide.prepare(state)
  await flush()
  assert.deepEqual(guide.learned,['接敌 · 留藤网截住突进'])
  assert.deepEqual(updates,guide.learned)
  guide.dispose()
  const book=petMemory(storage)
  const count=(kind,job)=>book.list(kind,job).filter(row=>row.text).length
  assert.equal(count('pendekar','ranger'),1)
  assert.equal(count('pendekar','pendekar'),0)
  assert.equal(count('ranger','ranger'),0)
  let calls=0
  const next=createPetGuide({request:async()=>{calls++;return 2},pet:'pendekar',book})
  next.prepare(state)
  state.time=1
  assert.deepEqual(next.read(state,false),{text:'留藤网截住突进',remembered:true,online:false})
  assert.equal(calls,0)
  assert.deepEqual(next.learned,[])
  next.dispose()
})

test('战术册每职业按四关分为 4 + 3 + 3 + 3 项，剑客扑击训练和远程挡盾均可单人触发',async()=>{
  for(const job of Object.keys(petNames)) {
    const book=petMemory(testStore())
    const rows=book.list(job,job)
    assert.deepEqual(rows.map(item=>item.stage),[1,1,1,1,2,2,2,3,3,3,4,4,4])
    const suggestions=rows.flatMap(tactics)
    assert.equal(new Set(suggestions).size,39)
    const special=job==='pendekar'?'parry':'ward'
    assert.equal(rows[1].situation,special)
    const state=createBattle({job})
    state.time=5
    if(job==='pendekar') state.boss.action='windup'
    else state.boss.ward=1
    const guide=createPetGuide({request:async()=>0,pet:job,book})
    guide.read(state,false)
    await flush()
    assert.equal(book.list(job,job)[1].text,tactics(rows[1])[0])
    for(const row of rows) assert.equal(book.learn(job,row,2),row.situation!==special)
    assert.equal(book.list(job,job).filter(item=>item.text).length,13)
    guide.dispose()
  }
})

test('结算时冻结本局领悟，迟到的回复不记入战术册',async()=>{
  const book=petMemory(testStore())
  let pending
  const guide=createPetGuide({request:(e,signal)=>new Promise(resolve=>{pending={resolve,signal}}),pet:'ranger',book})
  const state=createBattle({job:'ranger'})
  guide.prepare(state)
  pending.resolve(1)
  await flush()
  state.time=6
  state.boss.ward=1
  guide.read(state,false)
  guide.cancel()
  assert.ok(pending.signal.aborted)
  pending.resolve(2)
  await flush()
  assert.deepEqual(guide.learned,['接敌 · 留藤网截住突进'])
  assert.equal(book.list('ranger','ranger')[1].text,undefined)
  guide.dispose()
})

test('忽略损坏存档和无效建议，禁止持久存储时仍可在页面内学习',async()=>{
  const e={job:'healer',stage:2,situation:'hurt'}
  const invalid=petMemory(()=>({getItem:()=>'99',setItem:()=>{}}))
  assert.equal(invalid.recall('healer',e),undefined)
  const book=petMemory(()=>{throw Error('blocked')})
  for(const choice of [undefined,-1,1.7,3,'0',null]) {
    assert.equal(book.learn('healer',e,choice),false)
    const guide=createPetGuide({request:async()=>choice,pet:'healer',book})
    guide.prepare(createBattle({job:'healer'}))
    await flush()
    assert.deepEqual(guide.learned,[])
    guide.dispose()
  }
  assert.equal(book.learn('healer',e,0),true)
  assert.equal(book.recall('healer',e),'离开滑道再放回春雾')
  assert.equal(book.learn('healer',e,1),false)
  assert.equal(book.recall('healer',{...e,stage:1}),undefined)
})
