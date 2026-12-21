import test from 'node:test'
import assert from 'node:assert/strict'
import { allyInput, createAlleyBattle, createStiltBattle, stepDuoBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { assistTask } from '../src/game/teamplay.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { allyOrder } from '../src/ui/allyHud.ts'
import { teamPetCue } from '../src/ui/petLifeHud.ts'

function reinforce(s,follow=false) {
  s.time=follow?27:25
  s.aid.guest={x:0,z:-6,yaw:0,start:20,until:30,casts:follow?3:2,firstSeat:0,
    joint:{plan:'relay',source:'模型'},
    cast:{x:0,z:2,seat:0,at:s.time,hitAt:s.time+1.1,follow}}
  return s
}
const client=(s,seat)=>fromMySeat(structuredClone(s),seat)
const wait={x:0,z:0}
const order={choice:1,active:false,until:34,source:'model'}

test('拉绳只分给能按时赶到的一人。平手让被追的人走位，断线重连换席仍一致',()=>{
  const s=reinforce(createAlleyBattle(),true)
  Object.assign(s.player,{x:2.6,z:4})
  Object.assign(s.partner,{x:-2.6,z:4})
  for(const target of [0,1]) {
    s.boss.targetSeat=target
    assert.equal(assistTask(s,target).kind,'cover')
    assert.equal(assistTask(s,1-target).ready,true)
    for(const seat of [0,1]) {
      const view=client(s,seat)
      assert.deepEqual(assistTask(view,0),assistTask(s,seat))
      assert.match(allyOrder(view,{},true).cue,seat===target?/AI 守绳/:/拉绳打断/)
    }
  }
  s.alley.cooldown=2
  for(const seat of [0,1])assert.equal(assistTask(s,seat).kind,'evade')
  s.alley.cooldown=0
  s.player.hp=0
  s.partner.z=-7
  assert.equal(assistTask(s,1).kind,'evade')
  delete s.aid.guest
  assert.equal(assistTask(s,1),undefined)
})

test('第二发提前回绳边，追击到来才拉，队友的战报能还原打断人且不会重复',()=>{
  const s=reinforce(createAlleyBattle('pendekar','ranger'))
  const g=s.aid.guest
  s.alley.pools=[{x:6,z:5,until:31}]
  Object.assign(s.boss,{hp:900,action:'chase',duration:6,progress:0,x:0,z:-7})
  Object.assign(s.player,{x:0,z:2})
  Object.assign(s.partner,{x:-4,z:1})
  assert.equal(assistTask(s,1).kind,'rope')
  const keys=allyInput(s,1,{...order})
  assert.ok(keys.x>0 && keys.z>0 && !keys.interact)
  Object.assign(s.partner,{x:-2.6,z:4})
  s.time=27
  g.casts=3
  Object.assign(g.cast,{at:27,hitAt:28.1,follow:true})
  const rescue=allyInput(s,1,{...order})
  assert.equal(rescue.interact,true)
  stepDuoBattle(s,[wait,rescue],1/60)
  assert.equal(g.cast,undefined)
  assert.equal(s.aid.log.at(-1).interrupter,1)
  for(const seat of [0,1]) {
    const log=battleLog()
    log.observe(client(s,seat))
    log.observe(client(s,seat))
    const rows=log.boss.filter(e=>e.result==='追击中断')
    assert.equal(rows.length,1)
    assert.equal(rows[0].detail,(seat?'你':'队友')+'拉绳铺沙')
  }
})

test('灯架旁的搭档能一边普攻割丝一边点灯，不被旧集火战术抢走动作',()=>{
  const s=reinforce(createStiltBattle('pendekar','ranger'),true)
  Object.assign(s.boss,{action:'pounce',x:0,z:4,duration:3,progress:.3})
  Object.assign(s.partner,s.stilts.lamp)
  Object.assign(s.player,{x:0,z:1})
  s.stilts.cast={move:'thread',target:0,origin:{x:0,z:4},goal:2,hits:0}
  const keys=allyInput(s,1,{...order})
  assert.ok(keys.attack && keys.interact)
  stepDuoBattle(s,[wait,keys],1/60)
  assert.ok(s.stilts.light)
  assert.equal(s.aid.log.at(-1).interrupter,1)
  for(let i=0;i<120 && s.stilts.cast;i++)stepDuoBattle(s,[wait,allyInput(s,1)],1/60)
  assert.ok(s.events.some(e=>e.type==='hauntBreak' && e.hauntMove==='thread'))
})

test('破绽时双宠提示受距离、休养和冷却限制，真正命中后才衔接',()=>{
  const s=createAlleyBattle('pendekar','pendekar')
  Object.assign(s.boss,{action:'stunned',duration:3,progress:0,x:0,z:0})
  Object.assign(s.player,{x:-1,z:1})
  Object.assign(s.partner,{x:1,z:1})
  assert.match(teamPetCue(s),/双宠就绪/)
  s.partner.petReadyAt=2
  assert.equal(teamPetCue(s),undefined)
  s.partner.petReadyAt=0
  s.partner.petLife={action:'down',hp:0}
  assert.equal(teamPetCue(s),undefined)
  delete s.partner.petLife
  s.partner.z=9
  assert.equal(teamPetCue(s),undefined)
  s.partner.z=1
  for(let i=0;i<30 && !s.partner.petAttack;i++)stepDuoBattle(s,[wait,{...wait,attack:true}],1/60)
  assert.match(teamPetCue(s),/接招/)
  for(let i=0;i<30 && !s.player.petAttack;i++)stepDuoBattle(s,[{...wait,attack:true},wait],1/60)
  assert.equal(s.player.petAttack.follow,s.partner.petAttack.move)
  assert.equal(teamPetCue(s),'双宠接力中')
})
