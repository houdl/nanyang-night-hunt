import test from 'node:test'
import assert from 'node:assert/strict'
import { createAlleyBattle, createPursuitAlley, createPursuitBattle } from '../src/game/combat.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { pursuitLog, updatePursuit, withdraw } from '../src/game/pursuit.ts'
import { enemyIntent, enemyTitle } from '../src/ui/enemies.ts'
import { pursuitFirstCleared, pursuitHint, pursuitResult, pursuitStrategy, pursuitTime } from '../src/ui/pursuitHud.ts'

function assist(s,id) {
  s.shades=[]
  s.time=34
  s.pursuit.question={kind:'answer',bossId:id,until:36,answer:true,source:'cache'}
  updatePursuit(s,()=>createAlleyBattle().boss)
}

test('单人夜市追加油鬼仔，优先提示滑行和负伤，撤离后显示伤势并且不引导铺沙',()=>{
  const s=createPursuitBattle()
  assist(s,0)
  assert.equal(enemyTitle(s,s.boss),'小鬼')
  assert.equal(enemyTitle(s,s.twin),'油鬼仔')
  Object.assign(s.twin,{action:'windup',duration:1,progress:.4})
  assert.match(enemyIntent(s,s.twin),/滑行.*0.6 秒/)
  assert.match(pursuitHint(s),/横移避开滑道/)
  s.pursuit.wounds=130
  assert.equal(pursuitStrategy(s,s.boss).note,'油鬼仔负伤 130/200')
  withdraw(s)
  assert.match(pursuitHint(s),/撤离.*130/)
  assert.equal(pursuitFirstCleared(s),false)
})

test('双人夜市首席被援军替换，紫瞳逃入雨巷仍显示原身份，双首领与灵宠战报不串名',()=>{
  const s=createPursuitBattle('ranger','healer')
  const log=battleLog()
  s.shades=[]
  s.boss.action='windup'
  log.observe(s)
  s.boss.hp=0
  assist(s,1)
  Object.assign(s.boss,{action:'windup',duration:1,progress:0})
  assert.equal(enemyTitle(s,s.boss),'油鬼仔')
  assert.equal(enemyTitle(s,s.twin),'紫瞳小鬼')
  log.observe(s)
  assert.ok(log.boss.some(e=>e.result==='中断' && /金瞳/.test(e.detail)))
  assert.ok(log.boss.some(e=>e.name==='滑行' && /油鬼仔/.test(e.detail)))
  withdraw(s)
  s.status='escaped'
  const second=createPursuitAlley(s)
  second.time=5
  second.twin.action='windup'
  second.events=[{type:'petCast',petMove:'dive',target:'boss'},
    {type:'hit',target:'boss',bossId:1,amount:6,petMove:'dive',petFirst:true}]
  const replay=battleLog()
  replay.observe(second)
  assert.equal(enemyTitle(second,second.twin),'紫瞳小鬼')
  assert.match(replay.pet[0].detail,/紫瞳 −6/)
  assert.ok(replay.boss.some(e=>e.name==='扑击' && /紫瞳/.test(e.detail)))
  const entries=replay.boss.length
  second.events=[]
  replay.observe(structuredClone(second))
  assert.equal(replay.boss.length,entries)
  assert.equal(replay.boss.filter(e=>/接受求援/.test(e.result)).length,1)
  assert.ok(replay.boss.some(e=>e.time===34 && /缓存/.test(e.detail)))
  assert.equal(replay.pet[0].time,39)
})

test('偷能短跑和跨关逃脱提示不同，追到雨巷击败小鬼才点亮首关，单关演练不受影响',()=>{
  const s=createPursuitBattle()
  s.shades=[]
  Object.assign(s.boss,{action:'flee',hp:70})
  assert.equal(enemyIntent(s,s.boss),'携能逃跑')
  Object.assign(s.boss,{action:'escape',duration:3,progress:.5})
  assert.match(pursuitHint(s),/失衡可打断/)
  assert.match(enemyIntent(s,s.boss),/即将逃脱 1.5 秒/)
  s.status='escaped'
  s.time=48.3
  assert.equal(pursuitFirstCleared(s),false)
  const chase=createPursuitAlley(s)
  assert.equal(enemyTitle(chase,chase.twin),'小鬼')
  assert.equal(pursuitFirstCleared(chase),false)
  chase.time=10
  chase.boss.hp=0
  assert.match(pursuitHint(chase),/追击小鬼/)
  assert.equal(pursuitTime(chase),58.3)
  chase.status='lost'
  assert.match(pursuitResult(chase),/仍在雨巷/)
  chase.twin.hp=0
  assert.equal(pursuitFirstCleared(chase),true)
  assert.equal(pursuitFirstCleared(createAlleyBattle()),false)
})

test('夜市击杀正常解锁，雨巷开局战报带入受伤记录，重开从原快照读一次',()=>{
  const first=createPursuitBattle()
  Object.assign(first,{time:40,status:'won'})
  first.pursuit.wounds=120
  pursuitLog(first,'油鬼仔撤离','−120','伤势带入雨巷')
  assert.equal(pursuitFirstCleared(first),true)
  assert.match(pursuitResult(first),/120/)
  const seed=createPursuitAlley(first),log=battleLog()
  for(let i=0;i<2;i++) {
    log.reset()
    const s=structuredClone(seed)
    log.observe(s)
    assert.equal(s.boss.hp,880)
    assert.equal(log.boss.length,2)
    assert.equal(log.boss[0].time,40)
    assert.equal(log.boss[1].time,40)
    s.boss.hp=50
  }
})
