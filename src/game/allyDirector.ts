import { allyInput, type AllyTactic, type Battle, type Player } from './combat.ts'
import { AGENT_CONFIG } from './agentConfig.ts'
import type { Profession } from './character'
import type { ModelCall } from './agentUsage'

export const allyTactics=['守绳','集火','支援'] as const
export type AllyObservation={
  stage:2, job:Profession, mate:Profession, hp:number, allyHp:number, gap:number, mateGap:number,
  ropeCd:number, hits:number, hurt:number, slips:number, sand:boolean, weak:boolean, rage:boolean,
  targeted:boolean, move:'idle'|'slide'|'rush'|'return'|'spin'|'jets'
}

const cap=(n:number)=>Math.min(99,Math.round(n))
const hp=(p:Player)=>Math.ceil(100*p.hp/p.maxHp)
const lowHp=(p:Player)=>p.hp/p.maxHp<=AGENT_CONFIG.urgentHpRatio
const counters=()=>({hits:0,hurt:0,slips:0})

// 真人接管立即撤销请求。同一局再次托管时，重新观察两秒并保留上次询问的时间。
export function allyDirector(seat:0|1,plan?:ModelCall<AllyObservation>) {
  let battle:Battle|undefined, actor:Player|undefined
  let pending:AbortController|undefined
  let start=0,lastRequest=-Infinity
  let stats=counters()

  function suspend() {
    pending?.abort()
    pending=undefined
    if(actor)delete actor.allyTactic
    actor=undefined
    stats=counters()
  }
  function reset() {
    suspend()
    battle=undefined
    lastRequest=-Infinity
  }

  async function ask(s:Battle,p:Player,mate:Player,data:AllyObservation) {
    if(!plan)return
    const now=s.time
    lastRequest=now
    const call=pending=new AbortController()
    const timer=setTimeout(()=>call.abort(),13500)
    const finish=()=>{
      clearTimeout(timer)
      if(pending===call)pending=undefined
    }
    call.signal.addEventListener('abort',finish,{once:true})
    try {
      let cached=false
      const choice=await plan(data,call.signal,r=>{cached=r.source==='cache'})
      if(call.signal.aborted || s!==battle || actor!==p || s.status!=='playing' ||
        !s.boss.hp || !p.hp || !mate.hp || s.time-now>14 || (choice!==0 && choice!==1 && choice!==2))return
      p.allyTactic={choice,source:cached?'cache':'model',active:false,until:s.time+9}
    } catch {
      // 未收到合法选项时沿用原有的即时行动。
    } finally {
      finish()
    }
  }

  function input(s:Battle) {
    if(battle!==s) { reset(); battle=s }
    const p=seat===0?s.player:s.partner, mate=seat===0?s.partner:s.player
    const {alley,boss:b}=s
    if(!alley || !b.hp || !p?.hp || !mate?.hp || s.status!=='playing') {
      if(actor)suspend()
      return allyInput(s,seat)
    }
    if(!actor) {actor=p;start=s.time}
    // 读上一模拟步的有效事件，只统计搭档本人的攻守。没有额外 socket 或远程按键。
    for(const e of s.events) {
      if(e.type==='slip')stats.slips++
      if(e.type!=='hit' || e.petMove || e.seat!==1-seat)continue
      if(e.target==='boss')stats.hits++
      else stats.hurt++
    }
    const weak=b.action==='stunned' || b.action==='recover'
    // 受伤或回血可以立即改变本轮的等待时间。未完成的请求不会叠加。
    const urgent=b.enraged || lowHp(p) || lowHp(mate)
    const interval=urgent ? AGENT_CONFIG.urgentInterval : AGENT_CONFIG.normalInterval
    if(plan && !pending && s.time+1e-9>=Math.max(start+2,lastRequest+interval)) {
      const skill=b.skill
      const move=b.action!=='windup' && b.action!=='pounce' ? 'idle' :
        skill==='spin' || skill==='jets' || skill==='rush' || skill==='return' ? skill : 'slide'
      void ask(s,p,mate,{
        stage:2,job:p.job,mate:mate.job,hp:hp(p),allyHp:hp(mate),
        gap:cap(Math.hypot(b.x-p.x,b.z-p.z)),mateGap:cap(Math.hypot(p.x-mate.x,p.z-mate.z)),
        ropeCd:Math.ceil(alley.cooldown),hits:cap(stats.hits),hurt:cap(stats.hurt),slips:cap(stats.slips),
        sand:alley.sand>0,weak,rage:b.enraged,targeted:b.targetSeat===seat,move,
      })
      stats=counters()
    }
    const order=p.allyTactic
    if(order && order.source!=='local' && order.until>s.time) {
      order.active=false
      return allyInput(s,seat,order)
    }
    const keys=allyInput(s,seat)
    const choice=keys.interact ? 0 : weak || keys.attack ? 1 :
      keys.counter || keys.dash || mate.hp<75 ? 2 : 0
    p.allyTactic={choice,source:'local',active:!!(keys.interact || keys.attack || keys.counter ||
      keys.dash || keys.x || keys.z),until:s.time+1}
    return keys
  }
  return {input,suspend,reset}
}
