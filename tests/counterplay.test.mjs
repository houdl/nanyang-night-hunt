import assert from 'node:assert/strict'
import test from 'node:test'
import { createBattle, createDuoBattle, inSkillArea, KITS, stepBattle, stepDuoBattle } from '../src/game/combat.ts'

const idle = { x:0, z:0, attack:false, dodge:false, counter:false, dash:false }
const attack = { attack:true }
const near = (actual,expected) => assert.ok(Math.abs(actual-expected)<1e-8,actual+' ≠ '+expected)
const hits = (events,kind) => events.filter(e=>e.type==='hit' && e.ability===kind)

// 连续输入到指定帧或事件，保留每一步的反馈，防止遗漏提前命中或重复结算。
function run(s,frames,keys={},until) {
  const input = { ...idle,...keys }
  const events = []
  for (let i=0;i<frames;i++) {
    if (s.partner) stepDuoBattle(s,[input,idle],1/60)
    else stepBattle(s,input,1/60)
    events.push(...s.events)
    if (until?.()) return events
  }
  if (until) assert.fail('等待战斗状态超时，当前动作 '+s.boss.action)
  return events
}

// 用收招阶段隔离射程与命中判定，避免追击改动距离或失衡带来易伤。
function duel(job,distance=4) {
  const s=createBattle({job})
  Object.assign(s.boss,{action:'recover',duration:30,z:s.player.z-distance})
  return s
}

test('首扑后拉开距离约 1.4 秒才触发闪现，预判落点在反向走位后仍然锁定',()=>{
  const s=createBattle({job:'ranger'})
  const b=s.boss
  b.z=-7
  const first=structuredClone(s)
  b.attacks=1
  run(first,90)
  assert.equal(first.boss.action,'chase')
  run(s,83)
  assert.equal(b.action,'chase')
  run(s,2,{x:1},()=>b.skill==='blink')
  assert.equal(b.action,'windup')
  assert.equal(b.duration,.95)
  assert.equal(b.blinkCd,6.5)
  const {x,z,targetX,targetZ}=b
  assert.ok(targetX>s.player.x+5)
  assert.equal(inSkillArea(b,{x:targetX,z:targetZ+2.5}),true)
  assert.equal(inSkillArea(b,{x:targetX,z:targetZ+2.51}),false)
  const before=run(s,56,{x:-1})
  assert.ok(!before.some(e=>e.type==='cast'))
  assert.deepEqual([b.x,b.z,b.targetX,b.targetZ],[x,z,targetX,targetZ])
  const casts=run(s,1).filter(e=>e.type==='cast')
  assert.deepEqual(casts.map(e=>[e.skill,e.x,e.z]),[['blink',targetX,targetZ]])
  assert.deepEqual([b.x,b.z,s.player.hp],[targetX,targetZ,100])
})

test('闪现只在瞬移那一步造成 22 点伤害，仍在落点圈内的闪避也能免伤',()=>{
  const s=createBattle({job:'healer'})
  Object.assign(s.boss,{attacks:1,z:-7})
  run(s,90,{},()=>s.boss.skill==='blink')
  run(s,56)
  assert.equal(s.player.hp,100)
  const dodge=structuredClone(s)
  const events=run(s,30)
  assert.equal(events.filter(e=>e.type==='cast').length,1)
  assert.equal(s.player.hp,78)
  const evaded=run(dodge,1,{dodge:true})
  assert.ok(inSkillArea(dodge.boss,dodge.player))
  assert.ok(evaded.some(e=>e.type==='evade'))
  run(dodge,29)
  assert.equal(dodge.player.hp,100)
})

test('普通首扑瞄准当前位置，第二扑瞄准行进方向，亮线后不再转向',()=>{
  for (const attacks of [0,1]) {
    const s=createBattle()
    const b=s.boss
    Object.assign(b,{attacks,z:0})
    run(s,1,{x:1})
    assert.equal(b.action,'windup')
    assert.equal(!!b.predicted,attacks===1)
    if (attacks) assert.ok(b.targetX>s.player.x+5)
    else assert.ok(Math.abs(b.targetX-s.player.x)<.1)
    const line=[b.targetX,b.targetZ,b.yaw]
    run(s,100,{x:-1},()=>b.action==='pounce')
    assert.deepEqual([b.targetX,b.targetZ,b.yaw],line)
    run(s,24,{},()=>b.action==='recover')
    near(b.x,line[0])
    near(b.z,line[1])
    assert.equal(s.player.hp,100)
  }
})

test('远射把小鬼生命压至 30% 时追击速度从 3.25 提升为 6.3',()=>{
  const s=createBattle({job:'ranger'})
  const b=s.boss
  b.hp=b.maxHp*.3+6
  const start=b.z
  run(s,1,attack)
  near((b.z-start)*60,3.25)
  run(s,30,{},()=>b.enraged)
  assert.equal(b.hp,b.maxHp*.3)
  const at=b.z
  run(s,1)
  assert.equal(b.action,'chase')
  near((b.z-at)*60,6.3)
})

test('暗影盾只统计 3.5 米外的远射，满 2 秒清零，第四次命中后拦截 1.6 秒',()=>{
  const close=duel('ranger',3.5)
  assert.ok(hits(run(close,90,attack),'dart').length>=4)
  assert.equal(close.boss.ward,0)
  assert.equal(close.boss.rangedHits,0)
  const s=duel('bomoh')
  s.player.petReadyAt=30 // 只检查火符弹体，月蛾的地面鳞粉能穿盾
  run(s,40,attack,()=>s.boss.rangedHits===1)
  run(s,119)
  assert.equal(s.boss.rangedHits,1)
  run(s,1)
  assert.equal(s.boss.rangedHits,0)
  s.player.energy=0
  const before=run(s,160,attack,()=>s.boss.ward>0)
  assert.equal(hits(before,'fire').length,4)
  assert.deepEqual([s.boss.ward,s.boss.wardCd,s.player.energy],[1.6,7,24])
  const hp=s.boss.hp
  const protectedHits=run(s,95,attack)
  assert.ok(protectedHits.some(e=>e.type==='block'))
  assert.ok(s.boss.ward>0)
  assert.deepEqual([s.boss.hp,s.player.energy],[hp,24])
  run(s,1)
  assert.equal(s.boss.ward,0)
  near(s.boss.wardCd,5.4)
  assert.ok(hits(run(s,160,attack),'fire').length>=4)
  assert.equal(s.boss.ward,0)
  assert.ok(s.boss.wardCd>0)
})

test('暗影盾按发射点判定穿透。挡下追踪箭不附加标记，缚阵仍能打出失衡并撤盾',()=>{
  for (const distance of [2.45,2.46]) {
    const s=duel('ranger',distance)
    s.boss.ward=1.6
    run(s,20,{dash:true},()=>s.shots.length>0)
    s.player.z=s.boss.z+(distance===2.45 ? 4 : 2)
    const events=run(s,24)
    assert.equal(events.some(e=>e.type==='block'),distance>2.45)
    assert.equal(s.boss.mark>0,distance<=2.45)
    assert.equal(hits(events,'seeker').length,distance<=2.45 ? 1 : 0)
  }
  const s=duel('bomoh')
  Object.assign(s.boss,{ward:1.6,stagger:99})
  assert.equal(hits(run(s,20,{counter:true}),'bind').length,1)
  assert.equal(s.boss.action,'stunned')
  assert.equal(s.boss.ward,0)
})

test('普攻弹体以离手处为射程起点，目标出界后不会追到界外补伤或回能',()=>{
  for (const [job,range] of [['bomoh',6],['ranger',7],['healer',5]]) {
    assert.equal(KITS[job].range,range)
    const s=duel(job,range)
    run(s,16,attack,()=>s.shots.length===1)
    const energy=s.player.energy
    s.boss.z-=.01
    s.player.z-=1
    const events=run(s,25)
    assert.ok(!events.some(e=>e.type==='hit'))
    assert.deepEqual([s.shots.length,s.boss.hp,s.player.energy],[0,s.boss.maxHp,energy])
  }
})

test('缚阵、引雷与追踪箭起手超出 7.5 米时不扣能量、不启动冷却，边界上可立即重试',()=>{
  for (const [job,key] of [['bomoh','counter'],['bomoh','dash'],['ranger','dash']]) {
    const s=duel(job,7.51)
    const input={[key]:true}
    const p=s.player
    const events=run(s,1,input)
    assert.deepEqual(events.map(e=>[e.type,e.amount]),[['range',7.5]])
    assert.deepEqual([p.energy,p.counterCd,p.dashCd,p.action],[70,0,0,'idle'])
    s.boss.z=p.z-7.5
    run(s,1,input)
    const skill=key==='counter'?'q':'e'
    assert.equal(p.energy,70-KITS[job][skill+'Cost'])
    assert.equal(p[key+'Cd'],KITS[job][skill+'Cd'])
  }
})

test('咒师第三击在 0.72 秒动作的 66% 时发射，爆炸只溅射 2.65 米内未开盾的另一只',()=>{
  const s=createDuoBattle('bomoh')
  s.shades=[]
  for (const b of [s.boss,s.twin]) Object.assign(b,{action:'recover',duration:20,z:0})
  s.boss.x=0
  s.twin.x=2.65
  const setup=run(s,70,attack,()=>s.player.combo===3)
  assert.equal(hits(setup,'fire').length,2)
  assert.equal(s.player.charged,true)
  assert.equal(s.player.duration,.72)
  run(s,27)
  assert.ok(s.player.progress<.66)
  assert.equal(s.shots.length,0)
  run(s,1)
  assert.ok(s.player.progress>=.66)
  assert.equal(s.shots[0].charged,true)
  for (const [gap,ward,targets] of [[2.65,0,[0,1]],[2.66,0,[0]],[2.65,1,[0]]]) {
    const copy=structuredClone(s)
    Object.assign(copy.twin,{x:gap,ward})
    const events=run(copy,24)
    assert.deepEqual(hits(events,'fire').map(e=>e.bossId),targets)
    assert.equal(events.filter(e=>e.type==='burst').length,1)
    assert.equal(events.some(e=>e.type==='block' && e.bossId===1),!!ward)
  }
})

test('游侠第三箭的毒每秒结算一次，下一发毒箭同帧命中只刷新时长',()=>{
  const s=duel('ranger',3)
  run(s,70,attack,()=>s.boss.poison>0)
  assert.equal(s.boss.poison,3)
  const refresh=run(s,60,attack)
  assert.deepEqual(s.events.filter(e=>e.type==='hit').map(e=>e.ability),['poison','dart'])
  assert.equal(hits(refresh,'dart').length,3)
  assert.deepEqual(hits(refresh,'poison').map(e=>e.amount),[3])
  assert.equal(s.boss.poison,3)
  for (let i=0;i<3;i++) {
    assert.equal(hits(run(s,59),'poison').length,0)
    assert.deepEqual(hits(run(s,1),'poison').map(e=>e.amount),[3])
  }
  assert.equal(s.boss.poison,0)
  assert.equal(hits(run(s,60),'poison').length,0)
})

test('药师第三弹落地生雾，离开毒雾不受伤，回到边界可命中最后一跳',()=>{
  const s=duel('healer')
  run(s,95,attack,()=>s.fields.length>0)
  const mist=s.fields[0]
  assert.deepEqual([mist.kind,mist.radius,mist.remaining],['venom',2.3,3])
  assert.deepEqual([mist.x,mist.z],[s.boss.x,s.boss.z])
  assert.deepEqual(hits(run(s,60),'venom').map(e=>e.amount),[4])
  s.boss.x=2.31
  assert.equal(hits(run(s,60),'venom').length,0)
  assert.deepEqual([mist.x,mist.z],[0,0])
  s.boss.x=2.3
  assert.deepEqual(hits(run(s,60),'venom').map(e=>e.amount),[4])
  assert.equal(s.fields.length,0)
  assert.equal(hits(run(s,60),'venom').length,0)
})
