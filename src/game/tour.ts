import { carryAidWounds } from './aid.ts'
import { emptyDefense, trackDefense, trackMoment, type Defense } from './combatStats.ts'
import type { Battle } from './combat'
import type { AgentUsage } from './agentUsage'

// 只保留同一趟挑战的战斗秒数和汇总值。席位沿用房间原始顺序，不随观察者交换。
type Contribution = {damage:number,pet:number,xp:number,assists:number}
type Current = Contribution & {defense:Defense}
export type Tour = {
  times:number[]
  players:[Contribution,Contribution]
  tokens:number, calls:number, incomplete:boolean
  current:[Current,Current]
}
const empty=():Contribution=>({damage:0,pet:0,xp:0,assists:0})
const current=():Current=>({...empty(),defense:emptyDefense()})
function plus(a:Contribution,b:Contribution):Contribution {
  return {damage:a.damage+b.damage,pet:a.pet+b.pet,xp:a.xp+b.xp,assists:a.assists+b.assists}
}

// 换关才归档上一关。再战丢弃本关的统计，同一份开局快照可多次使用。
export function startTourStage(state:Battle,previous?:Battle,advance=false) {
  if(previous)carryAidWounds(state,previous,advance)
  const prev=previous?.tour
  const tour:Tour={
    times:prev?.times.slice()??[],players:prev ? [...prev.players] : [empty(),empty()],
    tokens:prev?.tokens??0,calls:prev?.calls??0,incomplete:prev?.incomplete??false,
    current:[current(),current()],
  }
  if(previous && advance) {
    tour.times.push(previous.time)
    if(prev)for(const seat of [0,1] as const)tour.players[seat]=plus(prev.players[seat],prev.current[seat])
    // 两关联战把夜市用量带进了雨巷的 meter，等离开雨巷时统一计入。
    if(!state.pursuit) countUsage(tour,previous.agentUsage)
  }
  state.tour=tour
}

function countUsage(total:Pick<Tour,'tokens'|'calls'|'incomplete'>,meter?:AgentUsage) {
  if(!meter)return
  for(const part of Object.values(meter)) {
    total.tokens+=part.total
    total.calls+=part.calls
    if(part.unknown || part.pending)total.incomplete=true
  }
}

// 只在本地模拟或服务器固定步调用，重连、插值与界面重绘不重复累计。
export function trackTour(state:Battle) {
  if(!state.tour)return
  for(const e of state.events) {
    const row=state.tour.current[e.seat??0]
    trackMoment(row.defense,state,e)
    if(e.target==='player') {
      const victim=e.seat===1 ? state.partner : state.player
      trackDefense(row.defense,e,victim?.hp===0)
    }
    if(e.type==='hit' && e.target==='boss' && e.shadeId===undefined) {
      if(e.petMove) {
        row.pet+=e.amount??0
        if(e.petFirst)row.xp++
      } else row.damage+=e.amount??0
    }
    if(e.type==='interrupt' || (state.ridge && e.type==='stun') || e.type==='sand' || e.type==='lamp' || e.type==='resonate')row.assists++
  }
}

export function tourSummary(state:Battle,seat:0|1,meter?:AgentUsage) {
  const tour=state.tour!
  const times=[...tour.times,state.time]
  const usage={tokens:tour.tokens,calls:tour.calls,incomplete:tour.incomplete}
  countUsage(usage,meter??state.agentUsage)
  const total=times.reduce((a,b)=>a+b,0)
  return {times,total,usage,player:plus(tour.players[seat],tour.current[seat])}
}
