import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALLEY, SKILLS, allyInput, createAlleyBattle, createBattle, createDuoBattle,
  inSkillArea, sandProtects, stepDuoBattle, timeToImpact,
} from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle = { x:0, z:0, attack:false, dodge:false, counter:false, dash:false }
const tick = (s, a, b) => stepDuoBattle(s, [{...idle,...a},{...idle,...b}], 1/60)
function until(s, done, input, limit = 600) {
  for (let i=0; i<limit; i++) {
    tick(s,input)
    if (done()) return
  }
  assert.fail('等待动作超时 '+JSON.stringify(s.boss))
}
const hit = s => s.events.filter(e=>e.target==='player' && e.type==='hit')
function wind(s, skill, progress=.999) {
  Object.assign(s.boss, {skill, action:'windup', progress, duration:1, x:0, z:0, yaw:0, targetX:0, targetZ:4})
  return s
}

test('单人小鬼两扑后依次跳砸、挥爪、吸能，双鬼分开出招且爆发错峰', () => {
  const s=createBattle()
  const moves=[]
  for(let i=0;i<60*22 && moves.length<5;i++) {
    tick(s)
    if(s.boss.action==='windup' && !s.boss.progress) moves.push(s.boss.skill ?? (s.boss.stealing?'steal':'probe'))
  }
  assert.deepEqual(moves,['probe','steal','slam','claws','curse'])
  const d=createDuoBattle()
  d.shades=[]
  for(const b of [d.boss,d.twin]) Object.assign(b,{attacks:2,z:.2})
  tick(d)
  assert.equal(d.boss.skill,'slam')
  assert.equal(d.twin.skill,'curse')
  assert.ok(timeToImpact(d.twin)-timeToImpact(d.boss)>=.719)
  const guest=fromMySeat(structuredClone(d),1)
  assert.equal(guest.boss.skill,'slam')
  assert.equal(guest.twin.targetSeat,0)
  assert.equal(guest.twin.skill,'curse')
})

test('起跳前锁定落点，飞行中不提前打人，倒计时连续，落地只结算一次', () => {
  const s=wind(createBattle(),'slam')
  const b=s.boss
  let previous=timeToImpact(b)
  for (let i=0;i<60;i++) {
    tick(s)
    if(b.action==='recover') break
    assert.equal(b.action,'pounce')
    assert.ok(timeToImpact(b)<=previous)
    previous=timeToImpact(b)
    assert.equal(s.player.hp,100)
  }
  assert.equal(b.action,'recover')
  assert.equal(s.player.hp,79)
  assert.equal(s.events.filter(e=>e.type==='cast').length,1)
  assert.equal(hit(s).length,1)
  for (let i=0;i<36;i++) tick(s)
  assert.equal(s.player.hp,79)
  const escaped=wind(createBattle(),'slam',.3)
  until(escaped,()=>escaped.boss.action==='recover',{x:1})
  assert.equal(escaped.boss.targetX,0)
  assert.equal(escaped.player.hp,100)
})

test('爪击只打正面 120 度，吸能只打环带，近身和外侧安全', () => {
  const s=wind(createBattle(),'claws')
  const b=s.boss
  b.yaw=Math.PI/2
  assert.equal(inSkillArea(b,{x:3,z:1}),true)
  assert.equal(inSkillArea(b,{x:-3,z:0}),false)
  assert.equal(inSkillArea(b,{x:1,z:2}),false)
  assert.equal(inSkillArea(b,{x:SKILLS.clawRange+.01,z:0}),false)
  for(const [z,unsafe] of [[1.6,false],[3,true],[SKILLS.curseOuter+.02,false]]) {
    const ring=wind(createBattle(),'curse')
    Object.assign(ring.player,{z,energy:9})
    tick(ring)
    assert.equal(ring.player.hp,unsafe?88:100)
    assert.equal(ring.player.energy,unsafe?0:9)
    assert.equal(ring.orb,null)
    assert.equal(ring.events.some(e=>e.type==='drain'),unsafe)
  }
})

test('范围技允许回锋和无敌帧，一人挡住也要分别判定另一名队友', () => {
  const d=wind(createDuoBattle(),'claws')
  d.shades=[]
  d.twin.action='recover'
  tick(d,{counter:true})
  assert.equal(d.player.hp,100)
  assert.equal(d.player.action,'counter')
  assert.equal(d.partner.hp,83)
  assert.equal(hit(d)[0].seat,1)
  const s=wind(createBattle(),'curse')
  tick(s,{dodge:true})
  assert.equal(s.player.hp,100)
  assert.equal(s.player.energy,70)
  assert.equal(s.events.some(e=>e.type==='evade'),true)
})

test('蓄力中打满失衡可以打断范围技，后续没有延迟伤害', () => {
  const s=wind(createBattle(),'claws',.62)
  s.player.z=1.7
  s.boss.stagger=99
  until(s,()=>s.boss.action==='stunned',{attack:true})
  assert.equal(s.boss.skill,undefined)
  for(let i=0;i<54;i++) {
    tick(s)
    assert.equal(s.events.some(e=>e.type==='cast'),false)
  }
  assert.equal(s.player.hp,100)
})

test('油浪三条平行线与两条安全间隙随朝向旋转，中心铺沙不挡范围技', () => {
  const s=wind(createAlleyBattle(),'jets')
  for(const yaw of [0,.4,Math.PI/2,-2]) {
    s.boss.yaw=yaw
    for(const x of [-SKILLS.jetOffset,-1.5,0,1.5,SKILLS.jetOffset]) {
      for(const z of [-1,4,14]) {
        const point={x:x*Math.cos(yaw)+z*Math.sin(yaw),z:z*Math.cos(yaw)-x*Math.sin(yaw)}
        assert.equal(inSkillArea(s.boss,point),z===4 && Math.abs(x)!==1.5)
      }
    }
  }
  s.boss.yaw=0
  s.player.x=0
  s.partner.x=1.65
  s.alley.sand=2
  assert.equal(sandProtects(s,s.player),false)
  tick(s)
  assert.equal(s.player.hp,80)
  assert.equal(s.partner.hp,100)
  assert.ok(s.alley.sand>0)
  for(let i=0;i<40;i++)tick(s)
  assert.equal(s.player.hp,80)
})

test('未截停的折返滑行沿原路线反冲，独立判定两段，序列化重放一致', () => {
  const s=createAlleyBattle()
  s.boss.attacks=1
  until(s,()=>s.boss.action==='pounce')
  assert.equal(s.boss.skill,'rush')
  const start={x:s.boss.x,z:s.boss.z}
  const replay=JSON.parse(JSON.stringify(s))
  let total=0,back=0
  for(let i=0;i<240;i++){
    tick(s)
    tick(replay)
    assert.deepEqual(s,replay)
    total+=hit(s).filter(e=>e.seat===0).length
    if(s.boss.skill==='return' && s.boss.action==='windup') {
      back++
      assert.equal(s.boss.targetX,start.x)
      assert.equal(s.boss.targetZ,start.z)
    }
    if(s.boss.action==='recover')break
  }
  assert.ok(back>40)
  assert.equal(total,2)
  assert.equal(s.player.hp,100-2*ALLEY.damage)
  assert.equal(s.boss.attacks,2)
})

test('去程撞沙或遭回锋立即终止连滑，回程也能被沙地拦住', () => {
  for(const mode of ['sand','guard','return']) {
    const s=createAlleyBattle()
    s.boss.attacks=1
    until(s,()=>s.boss.action==='pounce')
    if(mode==='return') until(s,()=>s.boss.skill==='return')
    if(mode==='guard') tick(s,{counter:true})
    else {
      tick(s,idle,{interact:true})
      assert.ok(s.alley.sand>0)
      // 返程先经过出生点、再进沙地。留在原位仍会被第二次击中。
      if(mode==='return') assert.equal(sandProtects(s,s.player),false)
    }
    until(s,()=>['recover','stunned'].includes(s.boss.action))
    assert.equal(s.boss.action,mode==='guard'?'recover':'stunned')
    assert.equal(s.player.hp,mode==='return'?100-2*ALLEY.damage:100)
    for(let i=0;i<50;i++) {
      tick(s)
      assert.notEqual(s.boss.skill,'return')
    }
  }
})

test('油鬼仔一轮从单滑进入双滑、油浪、近身旋刃，伙伴能靠走位避开范围招', () => {
  const s=createAlleyBattle()
  const moves=[]
  for(let i=0;i<60*24 && moves.length<5;i++){
    tick(s)
    if (s.boss.action==='windup' && !s.boss.progress) moves.push(s.boss.skill ?? 'slide')
  }
  assert.deepEqual(moves,['slide','rush','return','jets','spin'])
  for(const skill of ['jets','spin']) {
    const s=wind(createAlleyBattle(),skill,0)
    Object.assign(s.partner,{x:0,z:2})
    s.player.x=-4
    untilAI(s)
    assert.equal(s.partner.hp,100)
    assert.equal(inSkillArea(s.boss,s.partner),false)
    assert.equal(s.alley.cooldown,0)
  }
  function untilAI(s) {
    for(let i=0;i<90 && s.boss.action==='windup';i++) tick(s,idle,allyInput(s,1))
    assert.equal(s.boss.action,'pounce')
  }
})
