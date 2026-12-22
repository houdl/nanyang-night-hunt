import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {agentUsage, metered, recordUsage} from '../src/game/agentUsage.ts'
import {allyDirector} from '../src/game/allyDirector.ts'
import {createAlleyBattle, createDuoBattle} from '../src/game/combat.ts'
import {fromMySeat} from '../src/game/duo.ts'
import {allyOrder, allyTokens} from '../src/ui/allyHud.ts'
import {teamReview} from '../src/game/teamReview.ts'

test('本地守绳等待模型，缓存选出的集火先等时机，真正执行后更新，不重复计费',async()=>{
  const s=createAlleyBattle('ranger','bomoh'),usage=agentUsage().ally
  const reply=Promise.withResolvers()
  const brain=allyDirector(1,metered(()=>usage,async (_,signal,report)=>{
    const choice=await reply.promise
    report({source:'cache',total:200})
    return choice
  }))
  const read=()=>allyOrder(s,usage,true)
  brain.input(s)
  assert.match(read().task,/守绳/)
  assert.match(read().cue,/巷心/)
  s.time=2.1
  brain.input(s)
  assert.match(read().source,/本地.*等待模型/)
  reply.resolve(1)
  await flush()
  assert.equal(read().source,'缓存')
  assert.match(read().task,/集火.*等时机/)
  assert.equal(read().active,false)
  Object.assign(s.boss,{action:'stunned',hp:800})
  brain.input(s)
  assert.deepEqual(read(),{task:'集火 · 执行中',active:true,source:'缓存',cue:'一起攻击首领',tokens:'0 tokens'})
  assert.equal(usage.cache,1)
  brain.reset()
  assert.doesNotMatch(read().task,/集火/)
})

test('客机按自己的队友读模型指令，真人重连不显示旧指令',()=>{
  const s=createAlleyBattle(),meter=agentUsage()
  s.player.allyTactic={choice:2,source:'model',active:true,until:4}
  recordUsage(meter.ally,{source:'model',total:60})
  recordUsage(meter.boss,{source:'model',total:900})
  const guest=fromMySeat(structuredClone(s),1)
  const read=()=>allyOrder(guest,meter.ally,true)
  assert.equal(allyOrder(createDuoBattle(),meter.ally,true),undefined)
  assert.equal(allyOrder(guest,meter.ally,false),undefined)
  assert.deepEqual(read(),{task:'支援 · 执行中',active:true,source:'模型',cue:'靠近队友',tokens:'60 tokens'})
  guest.time=4
  assert.doesNotMatch(read().task,/支援/)
  guest.partner.hp=0
  assert.equal(read(),undefined)
  recordUsage(meter.ally,{source:'model'})
  assert.equal(allyTokens(meter.ally),'≥60 tokens')
})

test('夜市 AI 队友战术与结算一致，区分双鬼牵制与援军到场，独行时不显示',()=>{
  const s=createDuoBattle('ranger','bomoh'),usage=agentUsage().ally
  const read=()=>allyOrder(s,usage,true)
  s.partner.allyTactic={choice:0,source:'model',active:true,until:4}
  s.partner.allyReviews={total:1,used:1,orders:[{time:2,choice:0,source:'model',observation:'双鬼',action:'walk'}]}
  assert.match(read().task,/牵制.*执行中/)
  assert.match(read().cue,/双鬼/)
  assert.equal(teamReview(s).ally.latest.tactic,'牵制')
  s.twin.kind='minyak'
  assert.doesNotMatch(read().cue,/双鬼|巷心|守绳/)
  delete s.partner
  assert.equal(read(),undefined)
})

test('队友战术不能盖过油浪和回冲预警，离开危险区即可恢复配合建议',()=>{
  const s=createAlleyBattle(),usage=agentUsage().ally
  s.partner.allyTactic={choice:1,source:'model',active:true,until:3}
  Object.assign(s.boss,{x:0,z:-3,action:'windup',skill:'jets',yaw:0,targetX:0,targetZ:5,duration:1})
  Object.assign(s.player,{x:0,z:3})
  const cue=()=>allyOrder(s,usage,true).cue
  assert.match(cue(),/离开预警区/)
  s.player.x=1.5
  assert.match(cue(),/一起攻击/)
  s.boss.skill='return'
  assert.match(cue(),/让开滑行/)
  s.alley.sand=3
  assert.match(cue(),/准备一起集火/)
})
