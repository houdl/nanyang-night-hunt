import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KITS, RULES, bosses, createBattle, createDuoBattle, createAlleyBattle, stepBattle, stepDuoBattle,
} from '../src/game/combat.ts'

const idle={x:0,z:0,attack:false,counter:false,dash:false,dodge:false}
const q={counter:true}, e={dash:true}, attack={attack:true}

// 每步记录一次事件，避免同一招式多次命中却只检查到最后一帧。
function run(state,frames,first={},second={}) {
  const inputs=[{...idle,...first},{...idle,...second}]
  const events=[]
  for(let i=0;i<frames;i++){
    if(state.partner)stepDuoBattle(state,inputs,1/60)
    else stepBattle(state,inputs[0],1/60)
    events.push(...state.events)
  }
  return events
}

// 让首领停留在无额外增伤的收招阶段，隔离射程、治疗、伤害与冷却判定。
function stationary(state) {
  state.shades=[]
  for(const b of bosses(state))Object.assign(b,{action:'recover',duration:30,progress:0})
  return state
}

function incomingClaws({boss:b,player:p}) {
  Object.assign(b,{x:p.x,z:p.z-3,yaw:0,action:'windup',skill:'claws',duration:1/60,progress:0})
}

test('缚阵内追击速度降至 55%，离阵停止扣血，边界重入与末次脉冲均有效',()=>{
  const s=createBattle({job:'bomoh'})
  const control=structuredClone(s)
  run(s,1,q)
  run(s,10)
  run(control,11)
  const start=s.boss.z
  run(control,1)
  run(s,1)
  const f=s.fields[0]
  assert.equal(f.kind,'bind')
  assert.ok(Math.abs((s.boss.z-start)/(control.boss.z-start)-.55)<1e-8)
  assert.ok(s.boss.slow>0)
  assert.equal(s.boss.maxHp-s.boss.hp,4)
  stationary(s)
  Object.assign(s.boss,{x:f.x+f.radius+.01,z:f.z})
  run(s,45)
  assert.equal(s.boss.slow,0)
  assert.equal(s.boss.maxHp-s.boss.hp,4)
  s.boss.x=f.x+f.radius
  const hits=run(s,135).filter(event=>event.type==='hit')
  assert.deepEqual(hits.map(h=>[h.ability,h.amount]),[['bind',4],['bind',4],['bind',4]])
  assert.equal(s.fields.length,0)
  run(s,9)
  assert.equal(s.boss.slow,0)
})

test('引雷锁定施法时的地面，延迟结束只打圈内首领，最外缘命中一次',()=>{
  const s=stationary(createDuoBattle('bomoh'))
  run(s,1,e)
  run(s,12)
  const {x,z,radius,kind}=s.fields[0]
  assert.equal(kind,'thunder')
  assert.deepEqual([x,z],[s.boss.x,s.boss.z])
  s.boss.x=x-radius-.01
  s.twin.x=x+radius
  const before=run(s,44)
  assert.ok(!before.some(event=>event.type==='bolt' || event.type==='hit'))
  assert.deepEqual([s.fields[0].x,s.fields[0].z],[x,z])
  const events=run(s,1)
  assert.deepEqual(events.filter(ev=>ev.type==='bolt').map(ev=>[ev.x,ev.z]),[[x,z]])
  assert.deepEqual(events.filter(ev=>ev.type==='hit').map(ev=>[ev.bossId,ev.ability,ev.amount]),[[1,'thunder',58]])
  assert.equal(s.boss.hp,s.boss.maxHp)
  assert.equal(s.fields.length,0)
  assert.deepEqual(run(s,3),[])
})

test('藤网能截停首关扑击和第二关滑行，命中时消耗一次并留下失衡窗口',()=>{
  for(const s of [createBattle({job:'ranger'}),createAlleyBattle('ranger')]){
    run(s,1,q)
    run(s,11)
    const net=s.fields[0]
    assert.equal(net.kind,'net')
    const events=run(s,168)
    const trapped=events.filter(h=>h.type==='snare')
    assert.equal(trapped.length,1)
    assert.ok(Math.hypot(net.x-trapped[0].x,net.z-trapped[0].z)<=net.radius+1e-8)
    assert.equal(s.fields.length,0)
    assert.equal(s.player.hp,s.player.maxHp)
    assert.equal(s.boss.action,'stunned')
    assert.equal(s.boss.duration,1.65)
    assert.equal(s.boss.stagger,s.boss.maxStagger)
    assert.equal(s.boss.stealing,false)
    assert.ok(!run(s,120).some(h=>h.type==='snare'))
  }
})

test('油鬼仔先撞沙则藤网保留至过期，跃砸穿过藤网仍在落点结算',()=>{
  const alley=createAlleyBattle('ranger')
  run(alley,1,q,{interact:true})
  const events=run(alley,179)
  assert.equal(events.filter(h=>h.type==='slip').length,1)
  assert.ok(!events.some(h=>h.type==='snare'))
  assert.equal(alley.fields[0].kind,'net')
  run(alley,103)
  assert.equal(alley.fields.length,0)

  const s=stationary(createBattle({job:'ranger'}))
  run(s,1,q)
  run(s,11)
  Object.assign(s.boss,{action:'windup',skill:'slam',progress:0,duration:1/60,targetX:s.player.x,targetZ:s.player.z})
  const slam=run(s,30)
  assert.ok(slam.some(h=>h.type==='cast' && h.skill==='slam'))
  assert.ok(!slam.some(h=>h.type==='snare'))
  assert.equal(s.fields[0].kind,'net')
  assert.ok(s.player.hp<s.player.maxHp)
})

test('追踪箭本身不吃新标记增伤，队友对同一只小鬼的伤害在五秒内提高 25%',()=>{
  const s=stationary(createDuoBattle('ranger','bomoh'))
  s.partner.x=-3
  s.partner.z=2
  run(s,1,e)
  const hits=run(s,32).filter(h=>h.type==='hit')
  assert.deepEqual(hits.map(h=>[h.bossId,h.ability,h.amount]),[[0,'seeker',31]])
  assert.ok(s.boss.mark>4.8 && s.boss.mark<=5)
  assert.equal(s.twin.mark,0)
  function partnerHit() {
    run(s,1,{},attack)
    const hits=run(s,32).filter(h=>h.type==='hit' && !h.petMove)
    assert.deepEqual(hits.map(h=>[h.seat,h.bossId,h.ability]),[[1,0,'fire']])
    return hits[0].amount
  }
  const bonus=partnerHit()
  run(s,Math.round(s.boss.mark*60))
  assert.equal(s.boss.mark,0)
  assert.equal(bonus,Math.round(partnerHit()*1.25))
})

test('回春雾在边界内逐秒治疗、上限截断，离阵或倒地不治疗，叶盾也不复活',()=>{
  const s=stationary(createDuoBattle('healer'))
  const {player:p,partner:ally}=s
  p.hp=69
  ally.hp=96
  ally.x=p.x+4.6
  run(s,1,q)
  const heals=frames=>run(s,frames).filter(h=>h.type==='heal').map(h=>[h.seat,h.amount])
  assert.deepEqual(heals(11),[[0,6],[1,4]])
  assert.equal(ally.hp,100)
  ally.hp=80
  ally.x+=.01
  assert.deepEqual(heals(60),[[0,6]])
  ally.x-=.1
  assert.deepEqual(heals(60),[[0,6],[1,6]])
  Object.assign(ally,{hp:0,action:'dead'})
  assert.deepEqual(heals(120),[[0,6],[0,6]])
  assert.equal(s.fields.length,0)
  assert.equal(p.hp,99)
  run(s,1,e)
  run(s,12)
  assert.ok(p.shield>0)
  assert.deepEqual([ally.hp,ally.action,ally.shield],[0,'dead',0])
})

test('叶盾完整吸收时动作不中断，破盾只扣溢出伤害并立即清空护盾计时',()=>{
  const s=stationary(createBattle({job:'healer'}))
  const p=s.player
  run(s,1,e)
  run(s,12)
  assert.equal(p.shield,28)
  function strike() {
    incomingClaws(s)
    return run(s,1).filter(h=>h.target==='player').map(h=>[h.type,h.amount])
  }
  assert.deepEqual(strike(),[['absorb',17]])
  assert.deepEqual([p.hp,p.shield,p.action],[100,11,'castE'])
  assert.deepEqual(strike(),[['absorb',11],['hit',6]])
  assert.deepEqual([p.hp,p.shield,p.shieldTime,p.action],[94,0,0,'hurt'])
})

test('叶盾按施放时的距离覆盖队友，五秒到期的同一帧先消盾再受击',()=>{
  for(const gap of [7.5,7.51]){
    const s=stationary(createDuoBattle('healer'))
    const {player:p,partner:ally}=s
    ally.x=p.x+gap
    run(s,1,e)
    run(s,12)
    assert.equal(ally.shield,gap===7.5 ? 28 : 0)
    run(s,299)
    assert.ok(p.shieldTime>0 && p.shield===28)
    incomingClaws(s)
    const events=run(s,1)
    assert.ok(!events.some(h=>h.type==='absorb'))
    assert.deepEqual([p.hp,p.shield,p.shieldTime,ally.shield],[83,0,0,0])
  }
})

const ranged=['bomoh','ranger','healer']

test('草药弹在 0.5 秒普攻的 40% 处离手，从下一帧开始飞行',()=>{
  const s=stationary(createBattle({job:'healer'}))
  s.boss.z=0
  run(s,11,attack)
  assert.equal(s.shots.length,0)
  run(s,1)
  assert.equal(s.shots[0].progress,0)
  run(s,1)
  assert.ok(s.shots[0].progress>0)
})

test('三种远程普攻只命中射程内目标，命中才回能且不超过上限',()=>{
  for(const job of ranged)for(const extra of [0,.01]){
    const s=stationary(createBattle({job}))
    s.boss.z=s.player.z-KITS[job].range-extra
    s.player.energy=98
    run(s,1,attack)
    const events=run(s,35)
    assert.equal(events.filter(h=>h.type==='ability').length,extra ? 0 : 1)
    assert.equal(events.filter(h=>h.type==='hit').length,extra ? 0 : 1)
    assert.equal(s.player.energy,extra ? 98 : 100)
    assert.equal(s.shots.length,0)
  }
})

test('远程普攻优先破最近幻影，飞行途中被队友抢先破阵则消散，不转伤首领或重复回能',()=>{
  for(const job of ranged){
    const solo=createBattle({job,opening:true})
    run(solo,1,attack)
    const soloEvents=run(solo,30)
    assert.deepEqual(soloEvents.filter(h=>h.type==='shatter').map(h=>h.shadeId),[0])
    assert.equal(solo.boss.hp,solo.boss.maxHp)
    assert.equal(solo.player.energy,70+RULES.attackEnergy)
    const duo=createDuoBattle(job,'pendekar')
    duo.player.energy=10
    run(duo,1,attack,e)
    run(duo,12)
    assert.equal(duo.shots[0].shadeId,0)
    const events=run(duo,20)
    assert.equal(duo.shots.length,0)
    assert.equal(duo.shattered,3)
    assert.equal(events.filter(h=>h.type==='break').length,1)
    assert.ok(!events.some(h=>h.seat===0 && (h.type==='hit' || h.type==='shatter')))
    assert.equal(duo.player.energy,10+RULES.shadeReward)
  }
})

test('三职业 Q、E 可双向短按衔接，各扣一次能量，冷却期间重复输入不重复施放',()=>{
  for(const [job,qName,eName] of [['bomoh','bind','thunder'],['ranger','net','seeker'],['healer','mist','shield']]){
    for(const reverse of [false,true]){
      const s=stationary(createBattle({job}))
      const kit=KITS[job]
      run(s,1,reverse ? e : q)
      run(s,1,reverse ? q : e)
      const events=run(s,60)
      const casts=events.filter(h=>h.type==='ability').map(h=>h.ability)
      assert.deepEqual(casts,reverse ? [eName,qName] : [qName,eName])
      const repeat=run(s,30,{...q,...e})
      assert.ok(!repeat.some(h=>h.type==='ability' || h.type==='energy'))
      assert.equal(s.player.energy,70-kit.qCost-kit.eCost)
      assert.ok(s.player.counterCd>0 && s.player.dashCd>0)
    }
  }
})

test('衔接技能到出手时才检查余量，能量不足不启动冷却，受击丢弃待施放技能',()=>{
  for(const job of ranged){
    const kit=KITS[job]
    const s=stationary(createBattle({job}))
    s.player.energy=kit.qCost+kit.eCost-1
    run(s,1,q)
    run(s,1,e)
    const events=run(s,45)
    assert.deepEqual(events.filter(h=>h.type==='energy').map(h=>h.amount),[kit.eCost])
    assert.equal(s.player.dashCd,0)
    assert.equal(s.player.energy,kit.eCost-1)
    const interrupted=stationary(createBattle({job}))
    run(interrupted,1,q)
    incomingClaws(interrupted)
    run(interrupted,1,e)
    assert.equal(interrupted.player.action,'hurt')
    assert.ok(!run(interrupted,60).some(h=>h.type==='ability'))
    assert.equal(interrupted.player.dashCd,0)
    assert.equal(interrupted.player.energy,70-kit.qCost)
  }
})

test('持续按住技能时不会提前刷新，冷却刚好归零的那一帧允许第二次扣费和施放',()=>{
  for(const job of ranged)for(const [key,button,clock] of [['q',q,'counterCd'],['e',e,'dashCd']]){
    const s=stationary(createBattle({job}))
    const kit=KITS[job], duration=kit[key+'Cd'], cost=kit[key+'Cost']
    const casts=run(s,duration*60,button).filter(h=>h.type==='ability')
    assert.equal(casts.length,1)
    assert.ok(Math.abs(s.player[clock]-1/60)<1e-8)
    assert.equal(s.player.energy,70-cost)
    run(s,1,button)
    assert.equal(s.player[clock],duration)
    assert.equal(s.player.energy,70-2*cost)
    const second=run(s,20).filter(h=>h.type==='ability')
    assert.deepEqual(second.map(h=>h.ability),[casts[0].ability])
  }
})
