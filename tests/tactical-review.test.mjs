import test from 'node:test'
import assert from 'node:assert/strict'
import {validReview} from '../server/review.mjs'
import {agentUsage,carryUsage,usageSummary} from '../src/game/agentUsage.ts'
import {agentSummary} from '../src/game/agentSummary.ts'
import {createBattle,createAlleyBattle,createStiltBattle,createLakeBattle} from '../src/game/combat.ts'
import {requestReview,reviewFacts,reviewText} from '../src/game/review.ts'
import {startTourStage} from '../src/game/tour.ts'
import {decisionReport} from '../src/ui/decisions.ts'

function market() {
  const s=createBattle()
  startTourStage(s)
  s.status='lost'
  s.time=56.01
  s.agentUsage=agentUsage()
  s.boss.hp=s.boss.maxHp*.2
  s.player.petStats={casts:7,agent:1,hits:7}
  s.player.petReviews=[{time:8,walk:9,chase:5,strikes:3,threats:1,move:'roar',used:true,damage:6}]
  s.tour.current[0]={
    damage:375,pet:46,assists:0,xp:7,
    defense:{evades:4,guards:0,taken:100,hits:5,counts:{steal:1,curse:4},lethal:'steal',frequent:'curse'},
  }
  return s
}

test('本关建议使用真实职业和战绩，模型能选择与致命招不同的高频受击重点',async()=>{
  const s=market()
  const facts=reviewFacts(s,0)
  assert.ok(validReview(facts))
  assert.deepEqual(facts.choices,['lethal','frequent','defense'])
  assert.match(reviewText(facts,'lethal'),/20%.*闪避 4 次.*回锋.*窃能扑击/)
  const review=async(input,signal,report)=>{
    assert.deepEqual(input,facts)
    report({source:'model',input:120,output:17,total:137,costMicros:188,model:'MiniMax M3.1 Flash'})
    return 1
  }
  let changes=0
  const ask=()=>requestReview(s,0,review,new AbortController().signal,()=>changes++)
  await Promise.all([ask(),ask()])
  await ask()
  const bucket=s.agentUsage.review
  assert.equal(bucket.model,'MiniMax M3.1 Flash')
  assert.equal(bucket.calls,1)
  assert.equal(changes,1)
  const choice=bucket.results[0]
  assert.deepEqual(choice,{source:'model',focus:'frequent'})
  assert.match(reviewText(facts,choice.focus),/受击 5 次.*4 次.*噬灵环.*内圈/)
  assert.equal(agentSummary(s.agentUsage,s.player).cost,'¥0.0002')
  const carried=carryUsage(s.agentUsage)
  assert.equal(usageSummary(carried).total,'137')
  assert.deepEqual(carried.review.results,{})
})

test('四关战绩符合接口，胜利、独自倒地和非剑客不会套用回锋建议',()=>{
  for(const [i,create] of [createBattle,createAlleyBattle,createStiltBattle,createLakeBattle].entries()) {
    const s=create('ranger')
    startTourStage(s)
    s.status='won'
    const facts=reviewFacts(s,0)
    assert.equal(facts.stage,i+1)
    assert.equal(facts.remaining,0)
    assert.ok(validReview(facts))
    for(const focus of facts.choices)assert.doesNotMatch(reviewText(facts,focus),/回锋|击倒|undefined/)
  }
  const s=market()
  s.player.job='healer'
  s.status='won'
  assert.doesNotMatch(reviewText(reviewFacts(s,0),'lethal'),/回锋|还剩/)
})

test('本地、超时、无效选项和缓存各自标明来源，缓存不计模型调用',async()=>{
  for(const [source,choice] of [['off'],['limit'],['error'],['model',37],['cache',1]]) {
    const s=market()
    const ask=async(data,signal,report)=>{
      if(source==='error')throw new DOMException('超时','TimeoutError')
      report({source,model:'internal'})
      return choice
    }
    await requestReview(s,0,ask,new AbortController().signal,()=>{})
    const {results,model,pending,calls}=s.agentUsage.review
    assert.equal(model,undefined)
    assert.equal(pending,0)
    assert.equal(calls,source==='model'?1:0)
    assert.deepEqual(results[0],source==='cache'?{source,focus:'frequent'}:{source:'local',focus:'lethal'})
  }
})

test('战斗、转场不复盘，离开后旧响应不刷新界面也不计入下一关',async()=>{
  const s=market(),controller=new AbortController()
  let calls=0,resolve
  const run=()=>requestReview(s,0,async()=>{calls++;return new Promise(r=>{resolve=r})},
    controller.signal,()=>assert.fail('已离开'))
  s.status='playing'
  await run()
  s.status='escaped'
  await run()
  assert.equal(calls,0)
  s.status='won'
  const task=run()
  assert.equal(s.agentUsage.review.results[0].source,'pending')
  controller.abort()
  const next=carryUsage(s.agentUsage)
  resolve(1)
  await task
  assert.equal(next.review.calls,0)
  assert.equal(next.review.partial,true)
  assert.deepEqual(next.review.results,{})
})

test('时间线按本关决策时刻倒序，招式仅建议与已造成伤害各自保留',()=>{
  const s=market()
  s.bossReview=[{time:14,boss:'小鬼',choice:'坠影追猎',observation:'目标已贴身',
    source:'cache',executed:false,status:'仅建议'}]
  const {pet,boss,timeline}=decisionReport(s)
  assert.deepEqual(timeline.map(d=>d.time),[14,8])
  assert.equal(boss.result,'仅建议')
  assert.equal(boss.source,'cache')
  assert.match(pet.latest.result,/造成 6 点伤害/)
})
