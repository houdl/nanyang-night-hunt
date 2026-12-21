import test from 'node:test'
import assert from 'node:assert/strict'
import { createBattle, createAlleyBattle, createStiltBattle, createLakeBattle, stepDuoBattle } from '../src/game/combat.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { bossDecisions } from '../src/game/bossDecisions.ts'
import { hauntOptions } from '../src/game/haunt.ts'
import { dragonOptions } from '../src/game/lake.ts'
import { bossExecutionLine } from '../src/ui/recap.ts'

const idle={x:0,z:0}
function end(s,brain) {
  s.status='lost'
  brain.observe(s)
  return bossDecisions(s)
}

test('前两关快速回复不挤掉还没起手的计划，过期释放后才能再排',async()=>{
  for(const s of [createBattle(),createAlleyBattle()]) {
    const asks=[]
    const brain=bossDirector(async()=>{asks.push(s.time);return 0})
    brain.observe(s)
    s.boss.attacks=2
    for(const time of [2,10,16,16.1]) {
      s.time=time
      brain.observe(s)
      await Promise.resolve()
    }
    assert.deepEqual(asks,[2,16.1])
    assert.deepEqual(end(s,brain).map(d=>d.status),['未执行 · 建议过期','未执行 · 战斗结束'])
  }
})

test('飞头降优先展示新招，唯一新起手可与原后招二选一，保留轮换不冒领施法',async()=>{
  assert.deepEqual(hauntOptions(['thread','walker','gaze','night']),[2])
  const s=createStiltBattle(),h=s.stilts
  h.seen=['thread','walker','gaze']
  const observations=[]
  const brain=bossDirector(async o=>{observations.push(o);return 3})
  for(const time of [0,.1,.7]){s.time=time;brain.observe(s)}
  await Promise.resolve()
  assert.deepEqual(observations[0].eligible,[2,3])
  assert.equal(h.tactic,undefined)
  s.boss.progress=1
  stepDuoBattle(s,[idle,idle],1/60)
  brain.observe(s)
  assert.equal(h.cast.move,'night')
  assert.equal(h.executing,undefined)
  const [row]=end(s,brain)
  assert.equal(row.status,'未改招')
  assert.equal(row.executed,false)
  assert.match(bossExecutionLine(s,true),/有效建议 0 条.*执行率 —/)
})

test('点灯保留已经排好的第二招，满两招后立即回返，不能再插入第三招',async()=>{
  for(const count of [1,2]) {
    const s=createStiltBattle(),h=s.stilts
    h.casts=count
    h.seen=['thread','walker'].slice(0,count)
    Object.assign(s.partner,h.lamp)
    s.boss.z=3
    const brain=bossDirector(async()=>2)
    for(const time of [0,.1,.7]){s.time=time;brain.observe(s)}
    await Promise.resolve()
    assert.equal(h.tactic,2)
    const casts=[]
    for(let i=0;i<600 && h.phase==='hunt';i++) {
      stepDuoBattle(s,[idle,{...idle,interact:true}],1/60)
      brain.observe(s)
      for(const e of s.events)if(e.type==='hauntCast')casts.push(e.hauntMove)
    }
    assert.equal(h.phase,'return')
    assert.deepEqual(casts,count===1?['wisps']:[])
    assert.equal(end(s,brain)[0].status,count===1?'已起手':'未执行 · 点灯换轮')
  }
})

test('血祭不会消耗预选或记为模型起手，之后同轮的普通妖术只计一次',async()=>{
  const s=createStiltBattle(),h=s.stilts
  const brain=bossDirector(async()=>1)
  for(const time of [0,.1,.7]){s.time=time;brain.observe(s)}
  await Promise.resolve()
  s.boss.hp=400
  const casts=[]
  for(let i=0;i<600 && casts.length<2;i++) {
    stepDuoBattle(s,[idle,idle],1/60)
    brain.observe(s)
    for(const e of s.events)if(e.type==='hauntCast')casts.push([e.hauntMove,h.executing])
  }
  assert.deepEqual(casts,[['ritual',undefined],['gaze',1]])
  assert.deepEqual(end(s,brain).map(d=>d.executed),[true])
})

test('巨龙按已锁定追击、真实距离和最近两招过滤，只剩一个选项时不请求',async()=>{
  const s=createLakeBattle(),h=s.lake,seen=[]
  h.seen=['wave','breath']
  h.follow='storm'
  assert.deepEqual(dragonOptions(s),[2])
  const brain=bossDirector(async o=>{seen.push(o.eligible);return 1})
  brain.observe(s)
  s.time=1
  brain.observe(s)
  assert.equal(seen.length,0)
  delete h.follow
  s.partner.x=s.player.x+7
  brain.observe(s)
  assert.equal(seen.length,0)
  s.partner.x-=.01
  brain.observe(s)
  await Promise.resolve()
  assert.deepEqual(seen,[[1,2]])
  assert.equal(h.tactic,1)
  h.cycle++
  brain.observe(s)
  assert.equal(h.tactic,undefined)
  assert.equal(h.intel,undefined)
  assert.equal(end(s,brain)[0].status,'未执行 · 巨龙换阶段')
})

test('巨龙开场提前选招，慢回包也不改变巨浪预警、释放与首次自由起手时间',async()=>{
  const s=createLakeBattle(),control=createLakeBattle(),answer=Promise.withResolvers()
  const times=[],moves=[]
  const brain=bossDirector(o=>{times.push(s.time);return answer.promise})
  for(let i=0;i<60*7;i++) {
    for(const battle of [s,control])stepDuoBattle(battle,[idle,idle],1/60)
    brain.observe(s)
    if(times.length && s.time-times[0]>=6) {
      answer.resolve(2)
      await Promise.resolve()
    }
    if(s.events.some(e=>e.type==='dragonCast')) {
      assert.ok(control.events.some(e=>e.type==='dragonCast'))
      moves.push([s.lake.move,s.lake.executing])
    }
  }
  assert.ok(times[0]>=.25 && times[0]<.3)
  assert.deepEqual(moves,[['wave',undefined],['vortex',2]])
  assert.equal(end(s,brain)[0].executed,true)
})

test('不在候选内的编号保留在复盘分母，不能入队或被算作实际施法',async()=>{
  const s=createLakeBattle()
  s.player.hp=0
  const brain=bossDirector(async()=>1)
  brain.observe(s)
  s.time=1
  brain.observe(s)
  await Promise.resolve()
  assert.equal(s.lake.tactic,undefined)
  assert.equal(end(s,brain)[0].status,'未执行 · 不在候选内')
  assert.match(bossExecutionLine(s,false),/有效建议 1 条.*执行率 0%/)
})
