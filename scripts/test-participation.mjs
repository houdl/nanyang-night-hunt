// 按地图单关出发，使用与本地携 AI 相同的固定步和战报统计，不接模型或读取玩家存档。
import assert from 'node:assert/strict'
import { allyDirector } from '../src/game/allyDirector.ts'
import { allyInput, KITS, stepDuoBattle } from '../src/game/combat.ts'
import { localBattle } from '../src/game/localBattle.ts'
import { nightRoute } from '../src/game/nightRoute.ts'
import { startTourStage, trackTour } from '../src/game/tour.ts'

const hz=60, limit=150
const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
const attack={...idle,attack:true}
const scenarios=[
  {name:'只挪一步',expected:'lost',input:(_,frame)=>frame===0?{...idle,z:-1}:idle},
  {name:'开局按 J 一秒',expected:'lost',input:(_,frame)=>frame<hz?attack:idle},
  {name:'全程原地按 J',expected:'lost',input:()=>attack},
  {name:'每半秒换向按 J',expected:'lost',input:(_,frame)=>({...attack,x:frame%hz<hz/2?-1:1})},
  {name:'每四秒挪步按 J',expected:'lost',input:(_,frame)=>({
    ...attack,x:frame%(4*hz)<hz/5 ? (frame%(8*hz)<4*hz?1:-1) : 0,
  })},
  {name:'原地 J 交替 Q/E',input:(_,frame)=>({...attack,counter:frame%hz===0,dash:frame%hz===hz/2})},
  {name:'主动配合',expected:'won',input:(s,frame)=>{
    const keys=allyInput(s,0)
    // 按雨巷试玩指南，第一步先在出生点拉绳铺沙，再按预警走位。
    if(s.alley) {
      if(frame===0)keys.interact=true
      const {player:p,boss:b}=s
      if(!keys.dodge && !keys.dash && !keys.counter && Math.hypot(p.x-b.x,p.z-b.z)<=KITS[p.job].range)keys.attack=true
    }
    return keys
  }},
]

function simulate(stage,job,input) {
  const s=localBattle(job,'ai',stage), partner=allyDirector(1)
  startTourStage(s)
  for(let frame=0;frame<hz*limit && s.status==='playing';frame++) {
    const keys=input(s,frame)
    stepDuoBattle(s,[keys,partner.input(s,keys)],1/hz)
    trackTour(s)
  }
  partner.reset()
  const [{damage,pet,assists},ally]=s.tour.current
  const ai=ally.damage+ally.pet, total=damage+pet+ai
  return {job,status:s.status,time:s.time,damage,pet,assists,aiShare:total?ai/total:null}
}

function averageShare(runs) {
  const scored=runs.filter(r=>r.aiShare!==null)
  return scored.length ? scored.reduce((sum,r)=>sum+r.aiShare,0)/scored.length : null
}

function summary(input,stage,runs) {
  const count=status=>runs.filter(r=>r.status===status).length
  const share=averageShare(runs)
  return {输入:input,关卡:stage,胜:count('won'),负:count('lost'),超时:count('playing'),
    AI伤害占比:share===null?'—':(100*share).toFixed(1)+'%'}
}

const report=[], failures=[]
for(const scenario of scenarios) {
  const total=[]
  for(const {name,stage} of nightRoute) {
    const runs=Object.keys(KITS).map(job=>simulate(stage,job,scenario.input))
    total.push(...runs)
    for(const {job,status,time,damage,pet,assists} of runs) {
      if(!scenario.expected || status===scenario.expected)continue
      failures.push({输入:scenario.name,关卡:name,职业:job,预期:scenario.expected,结果:status,
        用时:time.toFixed(1),本人伤害:damage,灵宠伤害:pet,协作:assists})
    }
    report.push(summary(scenario.name,name,runs))
  }
  report.push(summary(scenario.name,'合计',total))
  if(scenario.expected==='won') {
    const share=averageShare(total)
    assert.ok(share>=.25 && share<=.35,'主动配合时 AI 和灵宠应平均承担 25% 到 35% 伤害，实际为 '+share)
  }
}

console.log('每局上限 '+limit+' 秒。只挪一步、短暂普攻和站桩普攻应战败，主动配合应通关。')
console.log('两种固定横移普攻应战败，交替使用技能仅作对照。AI 伤害占比包含队友的灵宠，按每局占比取平均，跳过全队零伤害的对局。')
console.table(report)
if(failures.length)console.table(failures)
assert.equal(failures.length,0,'携 AI 队友的战斗结果与预期不符，详见上表')
