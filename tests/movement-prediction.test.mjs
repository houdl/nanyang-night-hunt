import assert from 'node:assert/strict'
import test from 'node:test'
import { ARENA_RADIUS, RULES, createDuoBattle, createAlleyBattle, createStiltBattle, createLakeBattle } from '../src/game/combat.ts'
import { ALLEY } from '../src/game/alley.ts'
import { movementPrediction } from '../src/ui/movementPrediction.ts'

const idle={x:0,z:0,dodge:false,dash:false,counter:false,attack:false}
const walk={...idle,x:-1}
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,a+' ≠ '+b)

test('备战等待不消耗预测窗口，持续断流最多推算半秒，恢复连接不重放旧操作',()=>{
  const s=createDuoBattle(), predictor=movementPrediction()
  predictor.receive(s,-1,0)
  for(let seq=0;seq<100;seq++)predictor.sent(seq,idle,seq*33)
  predictor.sent(100,walk,3400)
  close(predictor.visual(s,walk,3416).player.x,s.player.x-.016*RULES.speed)
  for(let seq=101;seq<200;seq++)predictor.sent(seq,walk,3400+(seq-100)*33)
  const stalled=predictor.visual(s,walk,7000)
  close(stalled.player.x,s.player.x-.5*RULES.speed)
  assert.equal(stalled.player.action,'idle')
  predictor.reset()
  assert.equal(predictor.visual(s,walk,7010),s)
  predictor.receive(s,undefined,7020)
  predictor.sent(201,walk,7030)
  assert.equal(predictor.visual(s,walk,7040),s)
})

test('局域网回执早于下次输入仍能连贯跑动，重放不会修改服务器战况',()=>{
  const s=createDuoBattle(), predictor=movementPrediction()
  predictor.receive(s,-1,0)
  predictor.sent(1,walk,0)
  const reply=structuredClone(s)
  reply.player.x-=RULES.speed/60
  reply.player.action='run'
  reply.time=1/60
  predictor.receive(reply,1,17)
  const saved=structuredClone(reply)
  const a=predictor.visual(reply,walk,18), b=predictor.visual(reply,walk,32)
  assert.ok(a.player.x>b.player.x)
  assert.deepEqual(saved,reply)
  assert.equal(b.boss,reply.boss)
  assert.equal(b.partner,reply.partner)
  assert.equal(b.events,reply.events)
})

test('方向闪避只做一次位移预演，实际扣血、冷却与硬直由回执决定',()=>{
  const s=createDuoBattle(), predictor=movementPrediction()
  predictor.receive(s,-1,0)
  predictor.sent(1,{...walk,dodge:true},10)
  predictor.sent(2,idle,22)
  const half=predictor.visual(s,idle,190)
  close(half.player.progress,.5)
  close(half.player.x,s.player.x-RULES.dodgeDistance/2)
  assert.equal(half.player.action,'dodge')
  assert.equal(half.player.dodgeCd,0)
  assert.equal(s.player.action,'idle')
  const rolling=structuredClone(s)
  Object.assign(rolling.player,{x:s.player.x-RULES.dodgeDistance*.25,action:'dodge',yaw:-Math.PI/2,
    progress:.25,duration:RULES.dodgeTime,dodgeCd:1.16})
  predictor.receive(rolling,2,200)
  const done=predictor.visual(rolling,idle,500)
  close(done.player.x,s.player.x-RULES.dodgeDistance)
  assert.equal(done.player.dodgeCd,1.16)
  const hurt=structuredClone(s)
  Object.assign(hurt.player,{hp:82,action:'hurt'})
  predictor.receive(hurt,2,520)
  predictor.sent(3,walk,525)
  assert.equal(predictor.visual(hurt,walk,550),hurt)
  predictor.receive(hurt,3,560)
  const end={...s,status:'won'}
  assert.equal(predictor.visual(end,idle,600),end)
})

test('四关预演遵守场地、雨巷油膜、高脚屋血丝和破阵慢动作',()=>{
  for(const s of [createDuoBattle(),createAlleyBattle(),createStiltBattle(),createLakeBattle()]){
    const predictor=movementPrediction()
    s.player.x=-ARENA_RADIUS+.1
    s.player.z=0
    predictor.receive(s,-1,0)
    predictor.sent(1,walk,10)
    close(predictor.visual(s,walk,200).player.x,-ARENA_RADIUS)
  }
  const s=createAlleyBattle(),oil=movementPrediction()
  s.alley.pools=[{x:s.player.x,z:s.player.z,until:5}]
  oil.receive(s,-1,0)
  oil.sent(1,walk,0)
  close(oil.visual(s,walk,100,true).player.x,s.player.x-.1*.28*ALLEY.oilSpeed*RULES.speed)
  const bound=createStiltBattle(),web=movementPrediction()
  bound.stilts.cast={move:'thread',target:0}
  bound.boss.action='pounce'
  web.receive(bound,-1,0)
  web.sent(1,{...walk,dodge:true},1)
  assert.equal(web.visual(bound,walk,120),bound)
})

test('撞向搭档时只限制自己的显示位置，攻击与技能不在客户端结算',()=>{
  const s=createDuoBattle(), predictor=movementPrediction()
  const saved=structuredClone(s)
  predictor.receive(s,-1,0)
  const approach={...idle,x:1,attack:true,dash:true}
  predictor.sent(1,approach,0)
  const view=predictor.visual(s,approach,400)
  close(view.partner.x-view.player.x,RULES.playerSpacing)
  assert.equal(view.player.energy,s.player.energy)
  assert.equal(view.player.dashCd,0)
  assert.deepEqual(saved,s)
})
