import assert from 'node:assert/strict'
import test from 'node:test'
import { localBattle } from '../src/game/localBattle.ts'
import { stepDuoBattle } from '../src/game/combat.ts'
import { linkStrike, covering } from '../src/game/challenge.ts'
import { allyCall } from '../src/ui/allyCall.ts'
import { startTourStage, trackTour } from '../src/game/tour.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
function frame(s,first={},second={}) {
  stepDuoBattle(s,[{...idle,...first},{...idle,...second}],1/60)
  trackTour(s)
}
function wait(s,stop,first,second,max=120) {
  for(let i=0;i<max && !stop();i++)frame(s,first,second)
  assert.ok(stop())
}

function leadWithAttack(s) {
  s.shades=[]
  Object.assign(s.boss,{x:s.player.x,z:s.player.z-2})
  wait(s,()=>s.teamwork.led,{attack:true,z:-1})
}

test('队友在失衡时命中引出合击，毒伤不接招，领队本人下一击的实际增伤进战报',()=>{
  const s=localBattle('pendekar','ai',6)
  startTourStage(s)
  const {boss:b,teamwork:t}=s
  s.ridge.phase='exposed'
  Object.assign(b,{action:'stunned',duration:4.6,z:2.4})
  wait(s,()=>b.hp<b.maxHp,{attack:true,z:-1})
  wait(s,()=>!!t.opening,{}, {attack:true})
  assert.match(allyCall(s).text,/跟我打/)
  const until=t.opening.until
  Object.assign(b,{poison:1.5,poisonTick:.001,poisonSeat:0})
  frame(s)
  assert.ok(s.events.some(e=>e.ability==='poison' && !e.linked))
  assert.equal(t.opening.until,until)
  const before=s.tour.current[0].damage
  wait(s,()=>s.events.some(e=>e.linked),{attack:true})
  const hit=s.events.find(e=>e.linked)
  assert.equal(hit.impact,'critical')
  assert.equal(hit.amount,Math.round([10,12,17][s.player.combo-1]*1.6*1.35))
  assert.equal(s.tour.current[0].damage-before,hit.amount)
  assert.match(allyCall(s).text,/合击/)
  for(let i=0;i<60;i++) {
    frame(s,{attack:true},{attack:true})
    assert.equal(t.opening,undefined)
    assert.ok(!s.events.some(e=>e.linked))
  }
})

test('双鬼分开记招，开场、错目标、超时、AI 倒地或进入自保都没有合击奖励',()=>{
  const s=localBattle('pendekar','ai',1)
  const {boss:b,twin,teamwork:t,player:p,partner:q}=s
  twin.action='recover'
  linkStrike(s,q,twin)
  assert.equal(t.opening,undefined)
  leadWithAttack(s)
  b.action='recover' // 消除优先于合击提示的扑击预警
  linkStrike(s,q,twin)
  assert.equal(t.opening.id,1)
  assert.match(allyCall(s).text,/紫瞳/)
  assert.equal(linkStrike(s,p,b),false)
  const dead=structuredClone(s)
  dead.partner.hp=0
  assert.equal(linkStrike(dead,dead.player,dead.twin),false)
  assert.equal(allyCall(dead),undefined)
  s.time=t.opening.until
  assert.equal(linkStrike(s,p,twin),false)
  s.time=t.until+2
  assert.ok(covering(s))
  linkStrike(s,q,twin)
  assert.ok(t.opening.until<s.time)
  assert.equal(allyCall(s),undefined)
})

test('近距离救援要先有有效操作，每关一次，已有护盾、远距离、石化及自保均不消耗次数',()=>{
  const s=localBattle('pendekar','ai',6)
  const {player:p,partner:q,teamwork:t}=s
  p.hp=35
  frame(s)
  assert.equal(p.shield,0)
  q.x=7
  leadWithAttack(s)
  assert.equal(p.shield,0)
  assert.match(allyCall(s).text,/靠近我/)
  q.x=1
  q.stoneUntil=1
  frame(s)
  assert.equal(p.shield,0)
  delete q.stoneUntil
  p.shield=28
  p.shieldTime=3
  frame(s)
  assert.equal(p.shield,28)
  p.shieldTime=.01
  const inactive=structuredClone(s)
  inactive.time=8
  inactive.player.action='idle'
  frame(inactive)
  assert.ok(covering(inactive))
  assert.equal(inactive.player.shield,0)
  assert.equal(inactive.teamwork.rescuedAt,undefined)
  frame(s)
  assert.equal(t.rescuedAt,s.time)
  assert.equal(p.shield,16)
  assert.equal(p.shieldTime,4)
  assert.equal(allyCall(s).tone,'aid')
  assert.equal(s.events.filter(e=>e.type==='rally').length,1)
  p.shieldTime=.01
  frame(s)
  assert.equal(p.shield,0)
  assert.ok(!s.events.some(e=>e.type==='rally'))
})

test('已经协战也不能用救援抵消当帧致命伤',()=>{
  const s=localBattle('ranger','ai',6)
  leadWithAttack(s)
  const p=s.player
  p.hp=10
  s.ridge.phase='pounce'
  Object.assign(s.boss,{x:p.x,z:p.z-.2,targetX:p.x,targetZ:p.z+2,action:'pounce',duration:.3})
  frame(s)
  assert.equal(s.status,'lost')
  assert.equal(s.teamwork.rescuedAt,undefined)
  assert.equal(p.shield,0)
})

test('低血量时仍以雷链分散为先，已拉开距离也不喊玩家回头接盾',()=>{
  const s=localBattle('pendekar','ai',4)
  leadWithAttack(s)
  s.boss.action='windup'
  s.lake.move='storm'
  s.player.hp=25
  assert.match(allyCall(s).text,/雷链/)
  s.partner.x=8
  assert.equal(allyCall(s),undefined)
})

test('呼喊只在危险区域生效，走出锁定路线或解除危机时立刻撤下',()=>{
  for(const stage of [1,2,3,4,5,6]) {
    const s=localBattle('ranger','ai',stage)
    const {boss:b,player:p}=s
    Object.assign(b,{action:'windup',progress:.8,duration:1,targetX:p.x,targetZ:p.z})
    if(s.stilts)s.stilts.cast={move:'ritual'}
    if(s.grove)s.grove.phase='gather'
    if(s.ridge)s.ridge.phase='windup'
    if(s.lake)Object.assign(s.lake,{move:'wave',gapX:4})
    assert.equal(allyCall(s)?.tone,'danger',stage)
    if(s.stilts)delete s.stilts.cast
    else if(s.grove)Object.assign(p,{x:b.x+2.5,z:b.z})
    else p.x=5
    assert.equal(allyCall(s),undefined,stage)
  }
})
