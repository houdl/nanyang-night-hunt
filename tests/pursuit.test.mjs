import assert from 'node:assert/strict'
import test from 'node:test'
import {ALLEY,allyInput,bosses,createPursuitBattle,createPursuitAlley,createBattle,createAlleyBattle,
  isMinyak,stepDuoBattle,timeToImpact} from '../src/game/combat.ts'
import {pursuitDirector} from '../src/game/pursuitDirector.ts'
import {PURSUIT,updatePursuit} from '../src/game/pursuit.ts'
import {fromMySeat,tweenBattle} from '../src/game/duo.ts'
import {combatCues} from '../src/audio/cues.ts'

const idle={x:0,z:0}
const attack={...idle,attack:true}
const tick=(s,keys=idle)=>stepDuoBattle(s,[keys,idle],1/60)
function run(s,n,keys=idle) {
  for(let i=0;i<n;i++)tick(s,keys)
}
function frozen(b) {
  Object.assign(b,{action:'recover',duration:120,progress:0})
  delete b.skill
}
function first(duo=false) {
  const s=createPursuitBattle('pendekar',duo?'ranger':undefined)
  s.shades=[]
  for(const b of bosses(s))frozen(b)
  return s
}
function answer(s,kind,value=true) {
  const q=s.pursuit.question
  assert.equal(q?.kind,kind)
  q.answer=value
  q.source='model'
  tick(s)
}
function assist(s=first(),survivor=0) {
  if(s.partner)Object.assign(survivor?s.boss:s.twin,{hp:0,action:'dead'})
  s.time=s.partner?PURSUIT.duoAt:PURSUIT.soloAt
  tick(s)
  answer(s,'call')
  answer(s,'answer')
  assert.ok(s.pursuit.assistUntil)
  return s
}
function swing(s,b) {
  const p=s.player
  Object.assign(p,{x:b.x,z:b.z+1.4,action:'attack',duration:.4,progress:.39,combo:1,struck:false})
  tick(s)
}
function escape(s=first(),survivor=0) {
  if(s.partner)Object.assign(survivor?s.boss:s.twin,{hp:0,action:'dead'})
  const b=survivor?s.twin:s.boss
  b.hp=80
  tick(s)
  answer(s,'escape')
  assert.equal(b.action,'escape')
  return s
}

test('联战与单关互不影响。单人需破阵并满 20 秒，双人满 12 秒且只剩一只',()=>{
  const solo=first()
  run(solo,20*60-1)
  assert.equal(solo.pursuit.question,undefined)
  tick(solo)
  assert.equal(solo.pursuit.question.kind,'call')
  const pair=first(true)
  run(pair,721)
  assert.equal(pair.pursuit.question,undefined)
  pair.boss.hp=0
  tick(pair)
  assert.deepEqual([pair.pursuit.question.kind,pair.pursuit.question.bossId],['call',1])
  const opening=createPursuitBattle()
  opening.time=PURSUIT.soloAt
  updatePursuit(opening,()=>assert.fail('仍有幻影时不能求援'))
  assert.equal(opening.pursuit.question,undefined)
  opening.boss.hp=20
  updatePursuit(opening,()=>assert.fail('仍有幻影时不能召唤援军'))
  assert.equal(opening.pursuit.question,undefined)
  for(const s of [createBattle(),createAlleyBattle()]) {
    s.time=40
    s.boss.hp=12
    tick(s)
    assert.equal(s.pursuit,undefined)
  }
})

test('小鬼不求援或油鬼仔拒绝都不再重复请求，来源保留在战报',()=>{
  for(const call of [false,true]) {
    const s=first()
    s.time=31
    tick(s)
    answer(s,'call',call)
    if(call)answer(s,'answer',false)
    run(s,2700)
    assert.deepEqual([s.twin,s.pursuit.question,s.pursuit.assistUntil],[undefined,undefined,undefined])
    assert.equal(s.pursuit.log.length,call?2:1)
    assert.match(s.pursuit.log.at(-1).detail,/模型/)
  }
})

test('低血时旧的同意应援失效，超时改本地，逃跑与死战都只选择一次',()=>{
  const s=first()
  s.time=30
  tick(s)
  run(s,120)
  assert.equal(s.pursuit.question.kind,'answer')
  assert.match(s.pursuit.log[0].detail,/本地/)
  s.boss.hp=104
  answer(s,'answer')
  assert.equal(s.twin,undefined)
  answer(s,'escape',false)
  run(s,250)
  assert.equal(s.pursuit.question,undefined)
  assert.equal(s.boss.action,'recover')
  assert.equal(s.pursuit.log.at(-1).result,'决一死战')
})

test('只有已倒下的席位才被援军占用，原小鬼保持身份，两端视角交换不改变目标',()=>{
  for(const id of [0,1]) {
    const s=first(true)
    const previous=structuredClone(s)
    const original=id?s.twin:s.boss
    assist(s,id)
    const oil=id?s.boss:s.twin
    assert.ok(isMinyak(s,oil))
    assert.equal(bosses(s)[id],original)
    assert.deepEqual(bosses(s).map(b=>b.hp),id?[1000,440]:[440,1000])
    const guest=fromMySeat(structuredClone(s),1)
    assert.equal(bosses(guest)[1-id].kind,'minyak')
    const mid=tweenBattle(previous,s,.5)
    assert.equal(bosses(mid)[1-id].x,oil.x)
    assert.equal(guest.pursuit.assistUntil,s.pursuit.assistUntil)
    assert.equal(guest.player.targetBoss,s.partner.targetBoss)
  }
})

test('援军预警后只直线滑行，格挡会锁定真正的滑行者，10 秒后撤离且没有残留伤害',()=>{
  const s=assist(),oil=s.twin
  assert.equal(s.alley,undefined)
  const sounds=[]
  const cue=combatCues(id=>sounds.push(id))
  const seen=new Set()
  let parried=false
  for(let i=0;i<599;i++) {
    tick(s,{...idle,counter:oil.action==='windup' && timeToImpact(oil)<.24})
    cue(s,0)
    seen.add(oil.action)
    if(s.events.some(e=>e.type==='guard' && e.bossId===1)) {
      assert.equal(s.player.targetBoss,1)
      parried=true
    }
    assert.equal(oil.skill,undefined)
  }
  assert.ok(parried && seen.has('windup') && seen.has('pounce'))
  assert.ok(sounds.includes('slide'))
  assert.ok(oil.hp)
  tick(s)
  assert.deepEqual([oil.hp,oil.action,s.status,s.pursuit.assistUntil],[0,'dead','playing',undefined])
  const hp=s.player.hp
  run(s,120)
  assert.equal(s.player.hp,hp)
  assert.equal(s.pursuit.log.filter(l=>l.name==='油鬼仔撤离').length,1)
})

test('油膜按实际伤害记账，累计到 200 即退，不能溢出下关或算作击杀',()=>{
  const s=assist(),oil=s.twin
  swing(s,oil)
  assert.equal(s.pursuit.wounds,6)
  assert.equal(oil.hp,994)
  frozen(oil)
  for(let n=0;n<20;n++)swing(s,oil)
  assert.equal(s.events.find(e=>e.type==='hit' && !e.petMove).amount,4)
  assert.equal(s.events.some(e=>e.type==='won'||e.type==='defeat'),false)
  assert.deepEqual([s.pursuit.wounds,oil.hp,s.status],[200,0,'playing'])
  s.boss.hp=10
  swing(s,s.boss)
  assert.equal(s.status,'won')
  const next=createPursuitAlley(s)
  assert.deepEqual([next.boss.hp,next.twin,next.player.hp,next.partner.job],[800,undefined,100,'healer'])
})

test('援军仍在场时击杀小鬼会直接结算，携伤入巷，不能拿未结束或雨巷的状态再结算',()=>{
  const s=assist()
  assert.throws(()=>createPursuitAlley(s))
  swing(s,s.twin)
  s.boss.hp=9
  swing(s,s.boss)
  assert.deepEqual([s.status,s.twin.hp,s.pursuit.wounds],['won',0,6])
  const next=createPursuitAlley(s)
  assert.equal(next.boss.hp,994)
  assert.throws(()=>createPursuitAlley(next))
})

test('逃跑最后一帧的击杀、失衡和灵宠重击都先于转场，打断后不再次逃跑',()=>{
  for(const reason of ['lethal','stun','pet']) {
    const s=escape(),b=s.boss
    run(s,179)
    assert.equal(s.status,'playing')
    if(reason==='lethal')b.hp=10
    else b.stagger=96
    if(reason==='pet') {
      s.player.petAttack={id:3,x:b.x,z:b.z,originX:0,originZ:1,move:'pounce',
        duration:1.24,progress:.49,bossId:0,source:'local'}
      tick(s)
    } else swing(s,b)
    assert.equal(s.status,reason==='lethal'?'won':'playing')
    assert.equal(b.action,reason==='lethal'?'dead':'stunned')
    assert.equal(s.pursuit.escaped,undefined)
    if(reason!=='lethal') {
      run(s,120)
      assert.notEqual(b.action,'escape')
      assert.equal(s.pursuit.question,undefined)
    }
  }
})

test('小鬼低血时不会靠逃跑解除失衡，原偷能短跑仍然可被追击',()=>{
  const s=first()
  const b=s.boss
  Object.assign(b,{hp:50,action:'stunned',duration:.5,stagger:100})
  tick(s)
  answer(s,'escape')
  assert.equal(b.action,'stunned')
  run(s,28)
  assert.deepEqual([b.action,b.stagger],['escape',0])
  const other=first()
  Object.assign(other.boss,{hp:50,action:'flee',stolen:35,duration:2})
  tick(other)
  answer(other,'escape')
  assert.equal(other.boss.action,'flee')
  swing(other,other.boss)
  assert.equal(other.orb.amount,35)
  assert.equal(other.boss.action,'escape')
})

test('追入雨巷保留血量、席位、进度和伤势，倒地不复活，重复建档不叠加，旧战局不被修改',()=>{
  for(const hp of [0,32,78]) {
    const s=escape(first(true),1)
    s.player.hp=hp
    s.partner.hp=60
    s.pursuit.wounds=130
    s.player.shield=20
    s.player.shieldTime=15
    run(s,180)
    assert.equal(s.status,'escaped')
    const before=structuredClone(s)
    const next=createPursuitAlley(s)
    assert.deepEqual(createPursuitAlley(s),next)
    assert.deepEqual(s,before)
    assert.deepEqual([next.boss.hp,next.twin.hp,next.twin.maxHp,next.twin.escapedFrom],[870,80,440,1])
    assert.deepEqual([next.player.hp,next.player.shield,next.partner.hp,next.partner.job],[hp?Math.min(100,hp+50):0,0,100,'ranger'])
    assert.equal(next.player.action,hp?'idle':'dead')
    assert.equal(next.pursuit.firstTime,s.time)
    assert.equal(next.pursuit.log.at(-1).stage,2)
    assert.equal(next.time,0)
    assert.equal(next.player.petLife,undefined)
  }
})

test('第二关混战不套错油膜，击杀顺序任意，油鬼仔先死时 AI 会追击残血小鬼',()=>{
  for(const id of [0,1]) {
    const first=escape()
    run(first,180)
    const s=createPursuitAlley(first)
    const oil=s.boss,ghost=s.twin
    assert.equal(ghost.maxHp,520)
    assert.equal(oil.maxHp,ALLEY.bossHp)
    assert.equal(s.partner.job,'healer')
    Object.assign(ghost,{action:'chase',x:-5,z:-3})
    swing(s,ghost)
    assert.equal(ghost.hp,70)
    const a=bosses(s)[id],b=bosses(s)[1-id]
    a.hp=1
    swing(s,a)
    assert.equal(s.status,'playing')
    if(!id) {
      const keys=allyInput(s,1)
      assert.ok(keys.attack || keys.dash || keys.x || keys.z)
      assert.ok(!keys.interact)
    }
    b.hp=1
    swing(s,b)
    assert.equal(s.status,'won')
    assert.equal(s.pursuit.log.filter(l=>l.name==='追猎成功').length,1)
  }
})

test('离线观察器同样能触发联战，死战与逃跑由本局战况决定',()=>{
  const d=pursuitDirector()
  const s=first()
  s.boss.hp=75
  tick(s)
  d.observe(s)
  tick(s)
  assert.equal(s.boss.action,'escape')
  const other=first()
  other.boss.hp=50
  other.player.hp=15
  tick(other)
  d.observe(other)
  tick(other)
  assert.equal(other.pursuit.log[0].result,'决一死战')
})
