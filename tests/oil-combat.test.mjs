import test from 'node:test'
import assert from 'node:assert/strict'
import { ALLEY, RULES, createAlleyBattle, inOil, stepDuoBattle } from '../src/game/combat.ts'
import { queueBossPlan } from '../src/game/bossTactics.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle = {x:0,z:0}
const tick = (s,one=idle,two=idle) => stepDuoBattle(s,[one,two],1/60)
const near = (x,y) => assert.ok(Math.abs(x-y)<1e-7, x+' 与 '+y+' 不一致')
function until(s,done,one,two) {
  for(let i=0;i<720;i++) {
    tick(s,one,two)
    if(done(s.boss)) return
  }
  assert.fail('未到达预期动作，当前为 '+s.boss.action+' '+s.boss.skill)
}
function afterTutorial(enraged=false) {
  const s=createAlleyBattle()
  Object.assign(s.boss,{attacks:1,enraged,hp:enraged?300:1000})
  return s
}
const line = b => [b.targetX,b.targetZ,b.yaw]

test('首滑无油污，折返去回各按实际轨迹留油，倒计时和客机快照一致',()=>{
  const s=createAlleyBattle()
  until(s,b=>b.action==='recover')
  assert.equal(s.alley.pools,undefined)
  until(s,b=>b.skill==='rush' && b.action==='pounce')
  const replay=JSON.parse(JSON.stringify(s))
  for(let i=0;i<180 && s.boss.action!=='recover';i++){
    tick(s)
    tick(replay)
    assert.deepEqual(s,replay)
  }
  const pools=s.alley.pools
  assert.equal(pools.length,2)
  const guest=fromMySeat(structuredClone(s),1)
  assert.deepEqual(guest.alley.pools,pools)
  for(const pool of pools) {
    assert.ok(pool.until>s.time && pool.until<=s.time+ALLEY.poolTime)
    assert.equal(inOil(guest,pool),true)
  }
  const [first,last]=pools.map(pool=>pool.until)
  until(s,()=>s.time>=first)
  assert.equal(pools.length,1)
  until(s,()=>s.time>=last)
  assert.equal(pools.length,0)
})

test('油污只降低走路与普攻击移动，重叠不叠加，离开或任一人铺沙即恢复',()=>{
  const pool={x:-RULES.playerSpacing,z:4,until:5}
  for(const input of [{x:-1,z:0},{x:-1,z:0,attack:true},{x:-1,z:0,dodge:true},{...idle,dash:true}]) {
    const dry=createAlleyBattle(), wet=createAlleyBattle()
    wet.alley.pools=[pool,{...pool}]
    const moved=p=>Math.hypot(p.x-pool.x,p.z-pool.z)
    tick(wet,input)
    tick(dry,input)
    assert.ok(moved(dry.player)>0)
    near(moved(wet.player),moved(dry.player)*(input.dash || input.dodge?1:ALLEY.oilSpeed))
  }
  const s=createAlleyBattle()
  s.alley.pools=[pool]
  assert.equal(inOil(s,{x:pool.x+ALLEY.poolRadius+.01,z:4}),false)
  until(s,()=>!inOil(s,s.player),{x:-1,z:0})
  const x=s.player.x
  tick(s,{x:-1,z:0})
  near(x-s.player.x,RULES.speed/60)
  tick(s,idle,{...idle,interact:true})
  assert.equal(s.alley.pools,undefined)
  assert.equal(inOil(s,pool),false)
})

test('折返去程的虚影随真身锁线，站在假路线上无伤，回程只重瞄一次',()=>{
  const s=afterTutorial()
  const {boss:b,player:p}=s
  until(s,b=>b.action==='windup')
  assert.ok(b.feint)
  until(s,b=>b.progress>=ALLEY.lockAt)
  const locked=structuredClone(b.feint)
  const launch={x:b.x,z:b.z}
  // 将目标放在虚影路线的中段，真身经过时不得造成伤害。
  p.x=(locked.x+locked.targetX)/2
  p.z=(locked.z+locked.targetZ)/2
  until(s,b=>b.action==='pounce')
  assert.deepEqual(b.feint,locked)
  until(s,b=>b.skill==='return')
  assert.equal(p.hp,100)
  assert.equal(b.feint,undefined)
  assert.ok(Math.hypot(b.targetX-launch.x,b.targetZ-launch.z)>1)
  near(b.yaw,Math.atan2(p.x-b.x,p.z-b.z))
  const fixed=line(b)
  const length=Math.hypot(b.targetX-b.x,b.targetZ-b.z)
  until(s,b=>b.action==='pounce',{x:Math.cos(b.yaw),z:-Math.sin(b.yaw)})
  assert.deepEqual(line(b),fixed)
  near(b.duration,length/ALLEY.returnSpeed)
  until(s,b=>b.action==='recover')
  assert.equal(p.hp,100)
})

test('狂暴滑行、旋刃、油浪各自预警，三段后再接排队的 Agent 组合',()=>{
  const s=afterTutorial(true)
  const {boss:b}=s
  assert.ok(queueBossPlan(s,b,1))
  const skills=[undefined,'spin','jets']
  for(let i=0;i<skills.length;i++){
    until(s,b=>b.action==='windup' && !b.progress)
    assert.equal(b.frenzy,i+1)
    assert.equal(b.skill,skills[i])
    assert.equal(b.attacks,i+2)
    assert.equal(b.plan.step,0)
    assert.ok(b.duration>=1)
    until(s,b=>b.action==='recover')
    assert.equal(b.frenzy,i+1)
    if(i<2) near(b.duration,ALLEY.frenzyGap)
  }
  until(s,b=>b.action==='windup')
  assert.equal(b.frenzy,undefined)
  assert.equal(b.skill,'jets')
  assert.equal(b.plan.step,1)
})

test('撞沙、藤网与回锋会打断滑行，清理残影及狂暴段数，短时间不再连发',()=>{
  for(const rage of [false,true]) for(const mode of ['sand','net','guard']){
    const s=afterTutorial(rage)
    const b=s.boss
    if(mode==='net') {
      s.player.job='ranger'
      until(s,b=>b.action==='windup' && b.progress>.55)
      tick(s,{...idle,counter:true})
    }
    until(s,b=>b.action==='pounce')
    until(s,b=>b.action==='stunned' || b.action==='recover',
      {...idle,interact:mode==='sand',counter:mode==='guard'})
    assert.ok(s.events.some(e=>e.type==={sand:'slip',net:'snare',guard:'guard'}[mode]),mode)
    assert.equal(b.frenzy,undefined)
    assert.equal(b.feint,undefined)
    assert.equal(b.launch,undefined)
    assert.equal(s.alley.pools,undefined)
    until(s,b=>b.action==='windup')
    assert.equal(b.skill,'jets')
    assert.equal(b.frenzy,undefined)
  }
})

test('狂暴旋刃可以被回锋打断，保留另一席的独立受击判定',()=>{
  const s=afterTutorial(true)
  const {boss:b,player:p,partner:q}=s
  until(s,b=>b.frenzy===2 && b.progress>.76)
  Object.assign(p,{x:b.x-1.6,z:b.z})
  Object.assign(q,{x:b.x+1.6,z:b.z})
  const hp=p.hp
  tick(s,{...idle,counter:true})
  until(s,b=>b.action==='pounce')
  assert.equal(p.hp,hp)
  assert.equal(q.hp,73)
  assert.equal(b.frenzy,undefined)
  until(s,b=>b.action==='chase')
  assert.equal(b.attacks,3)
})

test('两席均可触发站桩反制，油浪锁定后横移可躲，反制不消耗 Agent 组合',()=>{
  for(const seat of [0,1]) for(const sidestep of [false,true]) {
    const s=createAlleyBattle(), b=s.boss
    const p=seat ? s.partner : s.player
    const control=one=>tick(s,seat?idle:one,seat?one:idle)
    assert.ok(queueBossPlan(s,b,1))
    tick(s,{...idle,interact:true})
    for(let i=0;i<480 && !b.oilCounter;i++)control({...idle,attack:true})
    assert.equal(b.oilCounter,true)
    assert.equal(b.targetSeat,seat)
    assert.equal(b.skill,'jets')
    assert.equal(b.plan.step,0)
    const locked=line(b)
    for(let i=0;i<110 && b.action==='windup';i++) {
      control(sidestep && i<16 ? {x:Math.cos(b.yaw),z:-Math.sin(b.yaw)} : idle)
    }
    assert.deepEqual(line(b),locked)
    assert.equal(p.hp,sidestep?100:100-ALLEY.counterDamage)
    until(s,b=>b.action==='windup')
    assert.equal(b.oilCounter,undefined)
    assert.equal(b.plan.step,1)
  }
})

test('首滑教学不被抢招，站桩时主动防御可清掉积累，空站不会被判定为站桩输出',()=>{
  const s=createAlleyBattle()
  tick(s,{...idle,interact:true})
  until(s,b=>b.action==='stunned',{...idle,attack:true})
  assert.ok(s.player.oilFocus)
  tick(s,{...idle,counter:true})
  assert.equal(s.player.oilFocus,undefined)
  until(s,b=>b.action==='windup')
  assert.equal(s.boss.oilCounter,undefined)
  assert.equal(s.boss.skill,'rush')
})
