import test from 'node:test'
import assert from 'node:assert/strict'
import {createBattle,createDuoBattle,createPursuitAlley,createPursuitBattle} from '../src/game/combat.ts'
import {fromMySeat} from '../src/game/duo.ts'
import {startTourStage,trackTour} from '../src/game/tour.ts'
import {bossExecutionLine,damageSplit,petReviewLines,stageGrade,stageReview} from '../src/ui/recap.ts'
import {decisionReport} from '../src/ui/decisions.ts'

test('本关评级只看战果、真实贡献和承伤，不把零出手当成无伤通关',()=>{
  const win=(taken,contributed=true)=>stageGrade(true,0,taken,100,contributed)
  assert.deepEqual([win(0),win(1),win(50),win(51),win(0,false)],['S','A+','A+','A','A'])
  const loss=percent=>stageGrade(false,percent,100,100,true)
  assert.deepEqual([10,11,30,31,60,61].map(loss),['B+','B','B','C','C','D'])
})

test('两份伤害占比合计 100%，没有命中时不虚构灵宠占比',()=>{
  assert.deepEqual(damageSplit(0,0),{total:0,width:0,hunter:'0',pet:'0'})
  assert.deepEqual(damageSplit(1,7),{total:8,width:12.5,hunter:'1 · 13%',pet:'7 · 87%'})
  assert.equal(damageSplit(0,7).pet,'7 · 100%')
})

test('单人首领常规选招区分没有建议和没有执行，时间线保留未执行原因',()=>{
  const s=createBattle()
  s.status='lost'
  assert.equal(bossExecutionLine(s,false),'本关首领常规选招（仅模型）　有效建议 0 条　实际起手 0 次　执行率 —')
  s.bossReview=[{regular:true,time:9,boss:'小鬼',choice:'坠影追猎',observation:'目标已贴身',
    source:'model',executed:false,status:'未执行 · 阶段变化'}]
  assert.match(bossExecutionLine(s,false),/有效建议 1 条　实际起手 0 次　执行率 0%/)
  assert.equal(decisionReport(s).timeline[0].result,'未执行 · 阶段变化')
})

test('双人复盘合计两只首领本关的模型起手，跨关、缓存和本地记录只进时间线',()=>{
  const s=createDuoBattle()
  s.status='won'
  const order={regular:true,time:6,boss:'金瞳',choice:'坠影追猎',observation:'目标已贴身',
    source:'model',executed:true,status:'起手 2/2'}
  s.bossReview=[order,{...order,time:9,boss:'紫瞳',status:'起手 1/2'},
    {...order,time:12,source:'cache'},{...order,time:14,regular:undefined,choice:'向油鬼仔求援',status:'已发出'},
    {...order,time:15,regular:undefined,source:'local',choice:'逃往雨巷',status:'开始逃跑'},
    {...order,time:16,executed:false,status:'未执行 · 战斗结束'}]
  for(const seat of [0,1]) {
    const state=fromMySeat(structuredClone(s),seat)
    assert.equal(bossExecutionLine(state,true),'全房本关首领常规选招（仅模型）　有效建议 3 条　实际起手 2 次　执行率 67%')
    const {timeline}=decisionReport(state,seat)
    assert.equal(timeline.length,6)
    assert.equal(timeline[0].result,'未执行 · 战斗结束')
  }
})

test('两台设备各自显示本人受击和伤害，首领进度一致，退出或暂停不生成失败评级',()=>{
  const state=createDuoBattle()
  startTourStage(state)
  assert.equal(stageReview(state,0),undefined)
  state.player.hp=state.partner.hp=0
  state.boss.hp=0
  state.twin.hp=1
  state.events=[
    {type:'hit',seat:0,target:'boss',amount:8},
    {type:'hit',seat:1,target:'boss',petMove:'dive',amount:17},
    {type:'hit',seat:0,target:'player',cause:'curse',amount:11},
    {type:'hit',seat:1,target:'player',cause:'claws',amount:4},
  ]
  trackTour(state)
  state.status='lost'
  const host=stageReview(state,0)
  const guest=stageReview(fromMySeat(structuredClone(state),1),1)
  assert.equal(host.remaining,1)
  assert.equal(guest.remaining,host.remaining)
  assert.equal(host.split.total,8)
  assert.equal(guest.split.total,17)
  assert.equal(host.teammate.pet,17)
  assert.equal(guest.teammate.damage,8)
  assert.match(host.warning,/致命一击.*噬灵环/)
  assert.match(guest.warning,/致命一击.*裂月爪/)
  assert.match(guest.threat.tip,/背后/)
})

test('队友独自击败首领时，本人和队友的伤害分别显示，协作计入无伤评级',()=>{
  const s=createDuoBattle()
  startTourStage(s)
  s.status='won'
  s.events=[{type:'hit',target:'boss',seat:1,amount:315}]
  trackTour(s)
  const view=stageReview(s,0)
  assert.equal(view.split.total,0)
  assert.equal(view.teammate.damage,315)
  assert.equal(view.grade,'A')
  s.events=[{type:'lamp',seat:0}]
  trackTour(s)
  assert.equal(stageReview(s,0).grade,'S')
})

test('跨关后只评价当前关卡，逃跑转场无结算，先前已倒地的猎人没有新的致命招',()=>{
  const state=createPursuitBattle('pendekar','ranger')
  startTourStage(state)
  state.player.hp=0
  state.events=[{type:'hit',target:'player',amount:10,cause:'curse'}]
  trackTour(state)
  state.status='escaped'
  assert.equal(stageReview(state,0),undefined)
  const next=createPursuitAlley(state)
  startTourStage(next,state,true)
  next.status='lost'
  const report=stageReview(next,0)
  assert.equal(report.threat,undefined)
  assert.equal(report.stats.taken,0)
  assert.equal(report.split.total,0)
})

test('重复灵宠建议只显示一次招名，保留每段的实际结果和移动数据',()=>{
  const {player}=createBattle()
  const sample={move:'roar',walk:16,chase:5,strikes:1,threats:2,used:true}
  player.petReviews=[sample,{...sample,walk:13,used:false}]
  const text=petReviewLines(player,['先退开','先退开']).join('\n')
  assert.equal(text.match(/震山吼/g).length,1)
  assert.match(text,/执行 1\/2 次/)
  assert.match(text,/已执行.*16 米/)
  assert.match(text,/未执行.*13 米/)
  assert.equal(text.match(/先退开/g).length,1)
  assert.doesNotMatch(petReviewLines(player,[],true).join('\n'),/移动/)
})
