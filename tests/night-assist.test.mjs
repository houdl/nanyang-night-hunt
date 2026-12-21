import assert from 'node:assert/strict'
import test from 'node:test'
import { ALLEY, RULES, createPursuitBattle, stepDuoBattle, timeToImpact } from '../src/game/combat.ts'
import { PURSUIT, jointName } from '../src/game/pursuit.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle={x:0,z:0}
function tick(s,a=idle,b=idle) { stepDuoBattle(s,[a,b],1/60) }

function assist(plan,id=0,duo=true) {
  const s=createPursuitBattle('pendekar',duo?'pendekar':undefined)
  s.shades=[]
  s.time=PURSUIT.soloAt
  const ghost=id?s.twin:s.boss
  if(duo)Object.assign(id?s.boss:s.twin,{action:'dead',hp:0})
  Object.assign(ghost,{action:'recover',duration:1/60,attacks:3,targetSeat:duo?1-id:id,x:0,z:0,plan:{choice:1,step:0}})
  s.pursuit.called=true
  s.pursuit.question={kind:'answer',bossId:id,answer:true,plan,source:'model',until:s.time+1}
  tick(s)
  const oil=id?s.boss:s.twin
  assert.equal(s.pursuit.joint.plan,plan)
  return {s,ghost,oil}
}

test('窃能追击由小鬼起手，双席均改追实际拦截的能量失主，滑行只在预警后命中',()=>{
  for(const id of [0,1]) {
    const {s,ghost,oil}=assist('relay',id)
    const victim=id?s.player:s.partner
    const marked=id?s.partner:s.player
    Object.assign(marked,{x:0,z:4})
    Object.assign(victim,{x:0,z:2})
    tick(s)
    assert.equal(ghost.action,'windup')
    assert.ok(ghost.stealing)
    assert.equal(ghost.plan.step,0)
    assert.equal(oil.targetSeat,id)
    let stolen,charge,hit
    for(let i=0;i<210;i++) {
      tick(s)
      if(s.events.some(e=>e.type==='steal' && e.seat===1-id))stolen=s.time
      if(!charge && oil.action==='windup'){
        assert.ok(stolen)
        assert.equal(oil.targetSeat,1-id)
        assert.equal(oil.duration,1.25)
        const client=fromMySeat(structuredClone(s),1)
        assert.equal((id?client.boss:client.twin).targetSeat,id)
        charge=s.time
      }
      if(s.events.some(e=>e.type==='hit' && e.target==='player' && e.bossId===1-id && e.seat===1-id)) {
        hit=s.time
        break
      }
    }
    assert.equal(victim.energy,70-RULES.stealAmount)
    assert.equal(marked.energy,70)
    assert.ok(hit-charge>=1.25)
    assert.ok(hit-stolen>.72)
    assert.equal(s.pursuit.log.filter(x=>x.result===jointName(1,'relay')).length,1)
  }
})

test('滑行封路分头夹击，依据另一名猎人的走位预判，锁定后反向跑能脱险',()=>{
  for(const id of [0,1]) {
    const {s,ghost,oil}=assist('cutoff',id)
    const marked=id?s.partner:s.player
    const other=id?s.player:s.partner
    Object.assign(marked,{x:0,z:2})
    Object.assign(other,{x:-5,z:5})
    const walk=x=>id?tick(s,{x,z:0}):tick(s,idle,{x,z:0})
    walk(1)
    assert.equal(ghost.skill,'claws')
    assert.equal(ghost.plan.step,0)
    assert.equal(oil.targetSeat,1-id)
    for(let i=0;i<90 && !(oil.action==='windup' && oil.progress>=ALLEY.lockAt);i++)walk(1)
    assert.equal(oil.action,'windup')
    assert.ok(oil.progress>=ALLEY.lockAt)
    const path=[oil.targetX,oil.targetZ]
    const intercept=oil.x+(other.z-oil.z)*Math.tan(oil.yaw)
    assert.ok(intercept>other.x+2)
    for(let i=0;i<120 && oil.action!=='recover';i++){
      walk(-1)
      assert.deepEqual([oil.targetX,oil.targetZ],path)
    }
    assert.equal(oil.action,'recover')
    assert.equal(other.hp,100)
  }
})

test('单人可在扑击前格挡并侧闪避开后续滑行',()=>{
  const {s,ghost,oil}=assist('relay',0,false)
  Object.assign(s.player,{x:0,z:2})
  let guard=false,slide=false
  for(let i=0;i<215;i++) {
    const counter=ghost.action==='windup' && timeToImpact(ghost)<.16
    const dodge=oil.action==='windup' && timeToImpact(oil)<.12
    tick(s,{x:dodge?1:0,z:dodge?1:0,counter,dodge})
    if(s.events.some(e=>e.type==='guard' && e.bossId===0))guard=true
    if(oil.action==='pounce')slide=true
  }
  assert.ok(guard && slide)
  assert.equal(s.player.hp,100)
  assert.equal(ghost.stolen,0)
  assert.equal(oil.duration,.95)
})

test('小鬼长时间受控不会阻塞援军，撤离后清空配合状态',()=>{
  const {s,ghost,oil}=assist('relay',0,false)
  Object.assign(ghost,{action:'stunned',duration:30,progress:0})
  for(let i=0;i<180;i++)tick(s)
  assert.equal(oil.action,'windup')
  for(let i=180;i<600;i++)tick(s)
  assert.equal(oil.action,'dead')
  assert.equal(s.pursuit.joint,undefined)
  assert.equal(s.pursuit.log.filter(x=>x.result===jointName(1,'relay')).length,1)
})

test('滑行蓄力时才加入的裂爪让开整段路线，即使滑行途中被减速也留出闪避窗口',()=>{
  const {s,ghost,oil}=assist('cutoff',0,false)
  Object.assign(s.player,{x:0,z:2})
  Object.assign(ghost,{action:'recover',duration:.6,progress:0})
  let complete,impact
  for(let i=0;i<300;i++) {
    if(oil.action==='pounce')oil.slow=1
    tick(s)
    if(oil.action==='recover')complete??=s.time
    if(s.events.some(e=>e.type==='cast' && e.skill==='claws')) {
      impact=s.time
      break
    }
  }
  assert.ok(impact-complete>=.72)
})
