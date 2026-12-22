import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ALLEY, KITS, LAKE, STILTS, allyInput, canPullSand, createAlleyBattle, createLakeBattle,
  createPursuitAlley, createPursuitBattle, createStiltBattle, stepBattle,
} from '../src/game/combat.ts'
import { startTourStage } from '../src/game/tour.ts'

const idle={x:0,z:0,dodge:false,attack:false,counter:false,dash:false}

test('独行只有自己的席位，带伙伴的开局仍使用完整首领生命',()=>{
  for(const [create,spec] of [[createAlleyBattle,ALLEY],[createStiltBattle,STILTS],[createLakeBattle,LAKE]]) {
    const s=create('ranger',null)
    assert.equal(s.partner,undefined)
    assert.equal(s.boss.maxHp,Math.round(spec.bossHp*.6))
    assert.equal(s.boss.hp,s.boss.maxHp)
    assert.equal(s.boss.targetSeat,0)
    const pair=create('ranger','bomoh')
    assert.equal(pair.partner.job,'bomoh')
    assert.equal(pair.boss.hp,spec.bossHp)
  }
})

test('独行追击和再战不召入第二席，保留伤势、逃跑首领及补给',()=>{
  const first=createPursuitBattle('ranger')
  first.status='escaped'
  first.boss.hp=47
  first.player.hp=25
  first.pursuit.wounds=51
  const s=createPursuitAlley(first,null)
  assert.equal(s.partner,undefined)
  assert.equal(s.boss.hp,s.boss.maxHp-51)
  assert.equal(s.player.hp,75)
  assert.equal(s.twin.hp,47)
  assert.equal(s.twin.targetSeat,0)
  assert.deepEqual(createPursuitAlley(first,null),s)
  assert.ok(canPullSand(s,s.player))
  stepBattle(s,{...idle,interact:true},1/60)
  assert.ok(s.events.some(e=>e.type==='sand'))
  for(let i=0;i<60*6;i++)stepBattle(s,idle,1/60)
  assert.equal(s.boss.targetSeat,0)
  assert.equal(s.twin.targetSeat,0)
  first.status='won'
  const clear=createPursuitAlley(first,null)
  assert.ok(!clear.partner && !clear.twin)
  assert.equal(clear.player.hp,clear.player.maxHp)
})

test('独行跨关反噬按实际伤害扣除，离体伤害上限按本关生命重算',()=>{
  const alley=createAlleyBattle('pendekar',null),stilts=createStiltBattle('pendekar',null)
  assert.equal(stilts.stilts.hpFloor,stilts.boss.hp-STILTS.huntLimit)
  alley.status='won'
  alley.aid.wounds=52
  startTourStage(stilts,alley,true)
  assert.equal(stilts.boss.hp,stilts.boss.maxHp-52)
  assert.equal(stilts.stilts.hpFloor,stilts.boss.hp-STILTS.huntLimit)
})

test('雨巷独行能自行拉绳引滑，首滑后可在失衡期反击',()=>{
  for(const job of Object.keys(KITS)) {
    const s=createAlleyBattle(job,null)
    stepBattle(s,{...idle,interact:true},1/60)
    for(let i=0;i<60*4 && s.boss.action!=='stunned';i++)stepBattle(s,idle,1/60)
    assert.ok(s.events.some(e=>e.type==='slip'))
    assert.equal(s.player.hp,s.player.maxHp)
    const before=s.boss.hp
    for(let i=0;i<60*2;i++)stepBattle(s,{...idle,z:-1,attack:true},1/60)
    assert.ok(s.boss.hp<before)
  }
})

// 用走位逻辑生成玩家自己的输入。全程走 stepBattle，不创建队友或第二份输入。
function play(s,finish=false) {
  const events=[]
  for(let frame=0;frame<60*120 && s.status==='playing';frame++) {
    const keys=allyInput(s,0)
    if(finish && s.lake.phase==='finish')keys.interact=true
    stepBattle(s,keys,1/60)
    events.push(...s.events)
  }
  assert.equal(s.status,'won',s.player.job)
  assert.ok(!s.partner && !events.some(e=>e.seat===1))
  return events
}

test('四职业独自引离点灯、普攻自救并打断血祭，七种妖术不依赖队友',()=>{
  for(const job of Object.keys(KITS)) {
    const s=createStiltBattle(job,null)
    const events=play(s)
    assert.equal(new Set(events.filter(e=>e.type==='hauntCast').map(e=>e.hauntMove)).size,7)
    assert.ok(events.some(e=>e.type==='lamp'))
    assert.ok(events.some(e=>e.type==='hauntBreak' && e.hauntMove==='thread'))
    assert.ok(events.some(e=>e.type==='hauntBreak' && e.hauntMove==='ritual'))
    assert.equal(s.stilts.phase,'exposed')
  }
})

test('独行巨龙不选双人雷链，四职业都可破招，终结可选且只需一次确认',()=>{
  for(const job of Object.keys(KITS)) {
    const s=createLakeBattle(job,null)
    const finish=job!=='healer'
    const events=play(s,finish)
    assert.ok(!events.some(e=>e.dragonMove==='storm'))
    for(const move of ['coil','mirror','doom'])assert.ok(events.some(e=>e.type==='dragonBreak' && e.dragonMove===move))
    assert.equal(events.filter(e=>e.type==='finish').length,finish?1:0)
    assert.deepEqual(s.lake.ready,[finish,false])
  }
})

test('独行未打断灭世时只结算一次伤害',()=>{
  const s=createLakeBattle('pendekar',null)
  Object.assign(s.lake,{phase:'rage',cycle:3})
  s.boss.enraged=true
  for(let i=0;i<60*7 && s.player.hp===s.player.maxHp;i++)stepBattle(s,idle,1/60)
  assert.equal(s.lake.move,'doom')
  assert.equal(s.lake.success,false)
  assert.equal(s.events.filter(e=>e.type==='hit' && e.target==='player').length,1)
})
