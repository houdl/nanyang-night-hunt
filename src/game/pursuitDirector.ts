import { requestChoice, type ModelCall } from './agentUsage.ts'
import type { Battle, Boss, Player } from './combat.ts'
import type { PursuitQuestion as Question } from './pursuit.ts'

export type PursuitObservation={
  stage:1, job:Player['job'], decision:Question['kind'],
  toyolHp:number, hp:number, allyHp:number|null, gap:number, playerGap:number,
  wounds:number, hurt:number, move:'idle'|'pounce'|'blink'|'slam'|'claws'|'curse'
}
export const requestPursuitOrder=requestChoice<PursuitObservation>('/api/boss/pursuit')

const percent=(actor:Boss|Player)=>Math.ceil(100*actor.hp/actor.maxHp)
const caller=(s:Battle,q:Question)=>q.bossId===0?s.boss:s.twin

export function localPursuitChoice(s:Battle,q:Question):boolean {
  // 猎人已经濒危时，油鬼仔可拒绝冒险，小鬼也会选择留下补刀。
  const strongest=Math.max(percent(s.player),s.partner ? percent(s.partner) : 0)
  if(q.kind==='call')return strongest>0
  return strongest>20
}

function snapshot(s:Battle,b:Boss,q:Question,hurt:number):PursuitObservation {
  const target=s.partner?.hp && (b.targetSeat===1 || !s.player.hp) ? s.partner : s.player
  const other=target===s.player ? s.partner : s.player
  const skill=b.skill
  const move=b.action!=='windup' && b.action!=='pounce' ? 'idle' :
    skill==='blink' || skill==='slam' || skill==='claws' || skill==='curse' ? skill : 'pounce'
  return {
    stage:1,job:target.job,decision:q.kind,toyolHp:percent(b),hp:percent(target),
    allyHp:other ? percent(other) : null,gap:Math.round(Math.hypot(b.x-target.x,b.z-target.z)),
    playerGap:other?.hp ? Math.round(Math.hypot(other.x-target.x,other.z-target.z)) : 0,
    wounds:s.pursuit!.wounds,hurt,move,
  }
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
      s.pursuit?.question===q && q.answer===undefined && caller(s,q)===b && b.hp>0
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
    if(!s.pursuit || s.alley || s.status!=='playing') {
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
    const q=s.pursuit.question
    const b=q && caller(s,q)
    if(pending) {
      if(pending.question===q && q.answer===undefined && b?.hp && s.time<q.until)return
      pending.call.abort()
      pending=undefined
    }
    if(!q || q.answer!==undefined || !b?.hp)return
    if(plan && s.time<q.until)void ask(s,b,q,plan)
    else {
      q.answer=localPursuitChoice(s,q)
      q.source='local'
    }
  }

  return {observe,reset}
}
