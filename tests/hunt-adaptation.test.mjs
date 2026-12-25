import test from 'node:test'
import assert from 'node:assert/strict'
import { localBattle } from '../src/game/localBattle.ts'
import { stepBattle, stepDuoBattle, ARENA_RADIUS } from '../src/game/combat.ts'
import { aimDragon, clearDragonAttack } from '../src/game/lake.ts'
import { groveOpening, interruptChant, startGrove } from '../src/game/grove.ts'
import { RIDGE } from '../src/game/ridge.ts'
import { habit } from '../src/game/movement.ts'
import { lakeStrategy, stiltStrategy, enemyIntent } from '../src/ui/enemies.ts'
import { wildHint } from '../src/ui/wildHud.ts'

const idle={x:0,z:0,attack:false,counter:false,dash:false,dodge:false}
function step(s,input={}) {
  const keys={...idle,...input}
  if(s.partner)stepDuoBattle(s,[keys,idle],1/60)
  else stepBattle(s,keys,1/60)
}
function until(s,done) {
  for(let i=0;i<800 && !done();i++)step(s)
  assert.ok(done())
}

test('两秒后读取实际走位，改变打法能消除旧习惯，重试不继承',()=>{
  const s=localBattle('ranger','solo',4)
  s.boss.duration=20
  for(let i=0;i<119;i++)step(s)
  assert.equal(habit(s),undefined)
  step(s)
  assert.equal(habit(s),'still')
  step(s,{x:1})
  assert.equal(habit(s),undefined)
  for(let i=0;i<120;i++)step(s,{x:i<60?1:-1})
  assert.equal(habit(s),'running')
  assert.equal(habit(localBattle('ranger','solo',4)),undefined)
})

test('巨龙按持续站桩、游走、抱团选招，开场巨浪、预定追击和模型选择均优先',()=>{
  for(const [mode,read,move,tip] of [
    ['solo','still','vortex','反制站桩'],['solo','running','breath','拦截游走'],['ai','paired','storm','反制抱团'],
  ]) {
    const s=localBattle('pendekar',mode,4),l=s.lake
    s.movement[read]=3
    aimDragon(s,ARENA_RADIUS)
    assert.equal(l.move,'wave')
    assert.equal(l.response,undefined)
    clearDragonAttack(l)
    aimDragon(s,ARENA_RADIUS)
    assert.equal(l.move,move)
    assert.equal(lakeStrategy(s).status,tip)
    const follow=l.follow
    clearDragonAttack(l)
    aimDragon(s,ARENA_RADIUS)
    assert.equal(l.move,follow)
    assert.equal(l.response,undefined)
  }
  const s=localBattle('ranger','solo',4)
  s.movement.still=3
  Object.assign(s.lake,{sequence:1,tactic:0,seen:['wave']})
  aimDragon(s,ARENA_RADIUS)
  assert.equal(s.lake.move,'breath')
  assert.equal(s.lake.executing,0)
  assert.equal(s.lake.response,undefined)
})

test('飞头降能用凝视破站桩、鬼火拆抱团，保留追招和最近两招去重',()=>{
  function choose(history,read='still',tactic) {
    const s=localBattle('ranger',read==='paired'?'ai':'solo',3)
    s.boss.progress=1
    s.movement[read]=3
    Object.assign(s.stilts,{seen:history,tactic})
    step(s)
    return s
  }
  const pair=['thread','walker']
  const seen=[...pair,'gaze','night','wisps','leech']
  const still=choose(seen)
  assert.equal(still.stilts.cast.move,'gaze')
  assert.equal(stiltStrategy(still,false).status,'反制站桩')
  assert.equal(choose(pair,'paired').stilts.cast.move,'wisps')
  assert.equal(choose(['thread']).stilts.cast.move,'walker')
  assert.equal(choose(seen,'still',0).stilts.cast.move,'thread')
  assert.notEqual(choose(['wisps','leech',...pair,'gaze','night']).stilts.cast.move,'gaze')
})

test('女鬼只针对玩家连续两次快速打断变阵，开场、慢打断和队友代打都不能触发',()=>{
  for(const [first,second,shifted] of [['lead','lead',true],['slow','lead',false],['lead','ally',false],['lead','miss',false]]) {
    const s=localBattle('healer','ai',5)
    for(const action of [first,second]) {
      const g=s.grove
      if(action!=='miss') {
        const p=action==='ally'?s.partner:s.player
        Object.assign(p,g.sites[g.real])
        s.boss.progress=action==='slow'?.9:.35
        assert.ok(interruptChant(s,p))
      }
      startGrove(s)
    }
    const {grove:g,boss:b}=s
    assert.equal(!!g.shifted,shifted)
    assert.equal(g.real!==groveOpening(3).real,shifted)
    const point=g.sites[g.real]
    assert.deepEqual({x:b.x,z:b.z},point)
    for(let i=0;i<60;i++)step(s,{x:1})
    assert.deepEqual({x:b.x,z:b.z},point)
  }
})

test('连续两次同侧闪躲后虎人会封路，交替闪躲不会触发，第三扑和锁定线保持原规则',()=>{
  for(const direction of [1,-1]) {
    const s=localBattle('pendekar','solo',6)
    const {ridge:r,boss:b}=s
    for(const i of [1,2]) {
      until(s,()=>r.strike===i && r.phase==='windup' && b.progress>=RIDGE.lockAt)
      const sign=i===1?1:direction
      step(s,{dodge:true,x:Math.cos(b.yaw)*sign,z:-Math.sin(b.yaw)*sign})
    }
    until(s,()=>r.strike===3 && r.phase==='windup')
    assert.equal(r.intercept,undefined)
    until(s,()=>r.cycle===2)
    if(direction===-1) {
      assert.equal(r.intercept,undefined)
      continue
    }
    assert.equal(r.intercept,1)
    assert.match(enemyIntent(s,b),/预判/)
    assert.match(wildHint(s,'普攻','空格','',''),/反向闪/)
    const p=s.player
    assert.ok(Math.sin(b.yaw-Math.atan2(p.x-b.x,p.z-b.z))>0)
    until(s,()=>b.progress>=RIDGE.lockAt)
    const point=[b.targetX,b.targetZ]
    for(let i=0;i<24;i++)step(s,{x:-1})
    assert.deepEqual([b.targetX,b.targetZ],point)
    until(s,()=>r.strike===2)
    assert.equal(r.intercept,undefined)
  }
})
