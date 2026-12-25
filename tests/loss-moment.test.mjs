import test from 'node:test'
import assert from 'node:assert/strict'
import { allyDirector } from '../src/game/allyDirector.ts'
import { createPursuitAlley, stepBattle, stepDuoBattle } from '../src/game/combat.ts'
import { localBattle } from '../src/game/localBattle.ts'
import { startTourStage, trackTour } from '../src/game/tour.ts'
import { lossMoment, reviewFacts, reviewText } from '../src/game/review.ts'
import { stageReview } from '../src/ui/recap.ts'

test('六关独行与携 AI 的战败片段都对应本人实际出错的时刻和数值',()=>{
  const advice=[/能量球/,/铺沙/,/断丝/,/缺口/,/亮环/,/锁定/]
  for(const mode of ['solo','ai'])for(let stage=1;stage<=6;stage++) {
    const s=localBattle('pendekar',mode,stage),partner=allyDirector(1)
    startTourStage(s)
    const events=[]
    for(let frame=0;frame<150*60 && s.status==='playing';frame++) {
      const input={x:0,z:frame===0?-1:0}
      if(s.partner)stepDuoBattle(s,[input,partner.input(s,input)],1/60)
      else stepBattle(s,input,1/60)
      trackTour(s)
      for(const e of s.events)if(e.target==='player' && !e.seat && (e.type==='hit' || e.type==='steal'))
        events.push({time:s.time,amount:e.amount})
    }
    assert.equal(s.status,'lost')
    const {moment}=stageReview(s,0)
    assert.ok(events.some(e=>e.time===moment.time && moment.event.includes(e.amount+' 点')))
    if(mode==='solo')assert.match(moment.next,advice[stage-1])
    assert.deepEqual(lossMoment(JSON.parse(JSON.stringify(s)),0),moment)
  }
})

test('断吟后离圈与未打断分别给出建议，换轮和远程建议不会改写事实',()=>{
  for(const broken of [true,false]) {
    const s=localBattle('ranger','ai',5)
    startTourStage(s)
    s.time=6.5
    s.grove.broken=broken
    s.events=[{target:'player',type:'hit',cause:'blossom',amount:8,seat:0},
      {target:'boss',type:'illusion',seat:1}]
    trackTour(s)
    assert.equal(lossMoment(s,0),undefined)
    s.grove.broken=!broken
    s.status='lost'
    const {moment}=stageReview(s,0)
    assert.match(moment.next,broken?/3.2 米/:/亮环/)
    assert.match(lossMoment(s,1).next,/蕉叶/)
    const facts=reviewFacts(s,0)
    assert.ok(!('moment' in facts))
    for(const focus of facts.choices) {
      reviewText(facts,focus)
      assert.deepEqual(lossMoment(s,0),moment)
    }
    s.status='won'
    assert.equal(stageReview(s,0).moment,undefined)
  }
})

test('追入雨巷时只复盘这一段，时钟与联战累计一致，重试不沿用上局片段',()=>{
  const first=localBattle('pendekar','solo',1,true)
  startTourStage(first)
  first.time=18
  first.events=[{type:'steal',target:'player',amount:35}]
  trackTour(first)
  first.status='escaped'
  assert.equal(lossMoment(first,0),undefined)
  const entry=createPursuitAlley(first,null)
  const alley=localBattle('pendekar','solo',2,entry)
  startTourStage(alley,first,true)
  alley.time=4
  alley.events=[{type:'hit',target:'player',cause:'slide',amount:20},{type:'slip',target:'boss'}]
  trackTour(alley)
  alley.status='lost'
  const {moment}=stageReview(alley,0)
  assert.equal(moment.time,22)
  assert.match(moment.event,/已铺沙/)
  const retry=localBattle('pendekar','solo',2,entry)
  startTourStage(retry,alley)
  retry.events=[{type:'absorb',target:'player',amount:20},{type:'hit',target:'boss',amount:15}]
  trackTour(retry)
  retry.status='lost'
  assert.equal(stageReview(retry,0).moment,undefined)
})
