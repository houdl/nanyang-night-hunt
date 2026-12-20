import { requestChoice, type ModelCall } from './agentUsage.ts'
import type { Battle, Boss, Player } from './combat.ts'
import type { HauntMove } from './haunt.ts'
import type { PursuitQuestion as Question } from './pursuit.ts'

export type PursuitObservation={
  job:Player['job'], hp:number, allyHp:number|null, gap:number, playerGap:number, hurt:number
} & (
  {stage:1,decision:Question['kind'],toyolHp:number,wounds:number,move:'idle'|'pounce'|'blink'|'slam'|'claws'|'curse'} |
  {stage:2|3,decision:'call'|'answer',bossHp:number,weak:boolean,move:'idle'|'slide'|'jets'|'spin'|'rush'|'return'|HauntMove}
)
export const requestPursuitOrder=requestChoice<PursuitObservation>('/api/boss/pursuit')

const percent=(actor:Boss|Player)=>Math.ceil(100*actor.hp/actor.maxHp)
const caller=(s:Battle,q:Question)=>q.bossId===0?s.boss:s.twin
// 联战雨巷保留夜市战报和旧伤。本关只受理油鬼仔自己提出的新问题。
const encounter=(s:Battle)=>s.lake ? undefined : s.alley || s.stilts ? s.aid : s.pursuit

export function localPursuitChoice(s:Battle,q:Question):boolean {
  // 猎人已经濒危时，援军可拒绝冒险，小鬼也会选择留下补刀。
  const strongest=Math.max(percent(s.player),s.partner ? percent(s.partner) : 0)
  if(q.kind==='call')return strongest>0
  return strongest>20
}

function snapshot(s:Battle,b:Boss,q:Question,hurt:number):PursuitObservation {
  const target=s.partner?.hp && (b.targetSeat===1 || !s.player.hp) ? s.partner : s.player
  const other=target===s.player ? s.partner : s.player
  const skill=b.skill
  const attacking=b.action==='windup' || b.action==='pounce'
  const common={
    job:target.job,hp:percent(target),hurt,
    allyHp:other ? percent(other) : null,gap:Math.round(Math.hypot(b.x-target.x,b.z-target.z)),
    playerGap:other?.hp ? Math.round(Math.hypot(other.x-target.x,other.z-target.z)) : 0,
  }
  if(s.aid && q.kind!=='escape') {
    const move=s.stilts ? s.stilts.cast?.move??'idle' : !attacking ? 'idle' :
      skill==='jets' || skill==='spin' || skill==='rush' || skill==='return' ? skill : 'slide'
    const weak=s.stilts ? s.stilts.phase==='exposed' : b.action==='stunned' || b.action==='recover'
    return {...common,stage:s.aid.stage,decision:q.kind,bossHp:percent(b),weak,move}
  }
  const move=!attacking ? 'idle' :
    skill==='blink' || skill==='slam' || skill==='claws' || skill==='curse' ? skill : 'pounce'
  return {...common,stage:1,decision:q.kind,toyolHp:percent(b),wounds:s.pursuit!.wounds,move}
}

// 只回答战斗规则提出的问题。请求不推进模拟，也不直接召唤援军或改变首领血量。
export function pursuitDirector(plan?:ModelCall<PursuitObservation>) {
  let battle:Battle|undefined
  let pending:{question:Question,call:AbortController}|undefined
  let sampled=-1
  const hits:{time:number,id:number,amount:number}[]=[]

  function reset() {
    pending?.call.abort()
    pending=undefined
    battle=undefined
    hits.length=0
    sampled=-1
  }

  async function ask(s:Battle,b:Boss,q:Question,request:ModelCall<PursuitObservation>) {
    const call=new AbortController()
    pending={question:q,call}
    const current=()=>!call.signal.aborted && battle===s && s.status==='playing' &&
      encounter(s)?.question===q && q.answer===undefined && caller(s,q)===b && b.hp>0
    const fallback=()=>{
      if(current()) {
        q.answer=localPursuitChoice(s,q)
        q.source='local'
      }
    }
    const timer=setTimeout(()=>{fallback();call.abort()},Math.round((q.until-s.time)*1000))
    call.signal.addEventListener('abort',()=>clearTimeout(timer),{once:true})
    try {
      const hurt=hits.reduce((sum,h)=>sum+(h.id===q.bossId ? h.amount : 0),0)
      let cached=false
      const choice=await request(snapshot(s,b,q,hurt),call.signal,r=>{cached=r.source==='cache'})
      if(!current())return
      if(s.time>=q.until || (choice!==0 && choice!==1))return fallback()
      q.answer=choice===1
      q.source=cached?'cache':'model'
    } catch {
      fallback()
    } finally {
      clearTimeout(timer)
      if(pending?.call===call)pending=undefined
    }
  }

  function observe(s:Battle) {
    if(s!==battle)reset()
    const run=encounter(s)
    if(!run || s.status!=='playing') {
      if(battle)reset()
      return
    }
    battle=s
    if(sampled!==s.time) {
      sampled=s.time
      while(hits.length && hits[0].time<=s.time-4)hits.shift()
      for(const e of s.events) {
        if(e.type==='hit' && e.target==='boss' && e.amount)
          hits.push({time:s.time,id:e.bossId??0,amount:e.amount})
      }
    }
    const q=run.question
    const b=q && caller(s,q)
    if(pending) {
      if(pending.question===q && q.answer===undefined && b?.hp && s.time<q.until)return
      pending.call.abort()
      pending=undefined
    }
    if(!q || q.answer!==undefined || !b?.hp || (s.aid && (q.kind==='escape' || q.bossId!==0)))return
    if(plan && s.time<q.until)void ask(s,b,q,plan)
    else {
      q.answer=localPursuitChoice(s,q)
      q.source='local'
    }
  }

  return {observe,reset}
}
