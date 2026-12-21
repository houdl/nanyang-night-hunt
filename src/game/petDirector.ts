import type {Battle, Player} from './combat'
import type {Profession} from './character'
import {kindOfPet, nextPetMove, petMoves, type PetMove} from './petCombat.ts'
import {petLedger} from './petExperience.ts'
import {requestChoice, type ModelCall} from './agentUsage.ts'
import {dragonHidden} from './lake.ts'
import {stiltTask} from './stilts.ts'

// 只传一小段战斗的汇总数据。距离为米，方向相对主人，次数均为整数。
export type PetObservation={
  stage:1|2|3|4,job:Profession,kind:Profession,
  stiltRole?:'lure'|'light'|'strike'
  walk:number,chase:number,near:number,far:number,side:number,
  strikes:number,threats:number,hurt:number,dodges:number,
  ward:boolean,weak:boolean,history:number[]
  team?:{kind:Profession,move:PetMove|null,same:boolean,tactic:0|1|2|null}
}
type PetResult={time:number,cached?:true,damage?:number,blocked?:true,missed?:true}
export type PetReview=Pick<PetObservation,'walk'|'chase'|'strikes'|'threats'> & Partial<PetResult> & {
  move:PetMove,used:boolean
}
export const requestPetOrder=requestChoice<PetObservation>('/api/pet/order')

function sample(p:Player,b:Battle['boss']) {
  return {x:p.x,z:p.z,bx:b.x,bz:b.z,gap:Math.hypot(p.x-b.x,p.z-b.z),
    attack:b.attacks,dodge:p.dodgeCd,enemy:b.action}
}
const cap=(n:number)=>Math.min(99,Math.round(n))
const windowStats=()=>({walk:0,chase:0,side:0,strikes:0,threats:0,hurt:0,dodges:0})
type Ledger=ReturnType<typeof petLedger>
const resting=(p:Player)=>p.petLife?.action==='down' || p.petLife?.action==='retreat'

// 每名真人有自己的观察窗口。此对象放在模拟快照以外，异步结果只进入下一次合法出手的优先级。
export function petDirector(seat:0|1,ledger:Ledger,plan?:ModelCall<PetObservation>,onReview?:()=>void) {
  let previous:ReturnType<typeof sample>|undefined
  let start=0,near=0,target=0,stats=windowStats(),nextPlan=0,requests=0,nextMemory=0
  let pending:AbortController|undefined
  // 保留战斗中 HUD 使用的简版建议，其余证据只随结算帧同步。主人先倒地也能在局末取回。
  const results=new WeakMap<PetReview,PetResult>()
  let cast:PetReview|undefined
  function reset(){
    pending?.abort()
    cast=undefined
    pending=previous=undefined
    start=nextPlan=requests=nextMemory=0
    stats=windowStats()
  }

  function observe(s:Battle) {
    const p=seat===0 ? s.player : s.partner
    for(const event of s.events) {
      if((event.seat??0)!==seat || !event.petMove)continue
      ledger.record(event)
      if(!plan || event.petSource!=='agent')continue
      // 出击时绑定该次建议。后续多段、范围伤害不能记给中途刚返回的新建议。
      if(event.type==='petCast')cast=p?.petReviews?.at(-1)
      const result=cast?.used && cast.move===event.petMove && results.get(cast)
      if(!result)continue
      if(event.type==='hit' && event.target==='boss')result.damage=(result.damage??0)+(event.amount??0)
      if(event.type==='block')result.blocked=true
      if(event.type==='miss')result.missed=true
    }
    // 联机浏览器只记下服务器下发的结果，不替服务器选招。
    if(!plan)return
    if(!p?.hp || s.status!=='playing') {
      if(s.status!=='playing')for(const row of p?.petReviews??[])Object.assign(row,results.get(row))
      if(p)delete p.petOrder
      reset()
      return
    }
    // 暂停观察，不重置本局请求预算。受伤前的建议不能在归队后执行。
    if(resting(p)) {
      pending?.abort()
      pending=previous=undefined
      delete p.petOrder
      return
    }
    if(s.shades.length || !s.time)return
    const b=p.targetBoss===1 && s.twin ? s.twin : s.boss
    if(!b.hp)return
    const kind=kindOfPet(s,p)
    const moves:readonly PetMove[]=petMoves[kind]
    const now=s.time
    if(now>=nextMemory && (!p.petOrder || p.petOrder.until<now)) {
      nextMemory=now+.5
      // 至少两次样本才启用记忆。小样本加平滑，避免一次碰巧命中长期压过实战更稳定的招式。
      const report=ledger.report()
      let best=0,choice:PetMove|undefined
      moves.forEach((move,i)=>{
        const {casts,hits}=report[move]
        if(casts<2 || !hits || move===p.petLast || ((p.petUsed??0)&(1<<i)))return
        const score=(hits+1)/(casts+2)
        if(score>best) {best=score;choice=move}
      })
      if(choice) p.petOrder={move:choice,source:'memory',until:now+2}
    }

    if(requests>=2 || pending || now<nextPlan) return
    const current=sample(p,b)
    if(!previous || target!==(p.targetBoss??0)) {
      start=now
      near=current.gap
      target=p.targetBoss??0
      previous=current
      stats=windowStats()
    }
    const dx=p.x-previous.x,dz=p.z-previous.z
    stats.walk+=Math.hypot(dx,dz)
    stats.chase+=Math.hypot(b.x-previous.bx,b.z-previous.bz)
    stats.side+=Math.abs(dx*(b.z-p.z)-dz*(b.x-p.x))/Math.max(.01,current.gap)
    if(current.attack>previous.attack || (current.enemy==='windup' && previous.enemy!=='windup')) stats.threats++
    if(current.dodge>previous.dodge) stats.dodges++
    for(const event of s.events) {
      if(event.type!=='hit' || event.petMove || (event.seat??0)!==seat) continue
      if(event.target==='player') stats.hurt++
      else stats.strikes++
    }
    previous=current
    if(now-start<2.5 || !stats.strikes) {
      if(now-start>4) previous=undefined
      return
    }

    const report=ledger.report()
    const observation:PetObservation={
      stage:s.lake?4:s.stilts?3:s.alley?2:1,job:p.job,kind,
      ...(s.stilts ? {stiltRole:stiltTask(s,seat)} : {}),
      walk:cap(stats.walk),chase:cap(stats.chase),side:cap(stats.side),near:cap(near),far:cap(current.gap),
      strikes:cap(stats.strikes),threats:cap(stats.threats),hurt:cap(stats.hurt),dodges:cap(stats.dodges),
      ward:s.lake ? dragonHidden(s) : !!b.ward,weak:s.stilts ? s.stilts.phase==='exposed' : b.action==='stunned'||b.action==='recover',
      history:moves.flatMap(move=>{
        const {casts,hits}=report[move]
        return casts>99 ? [99,Math.round(99*hits/casts)] : [casts,hits]
      }),
    }
    // 只共享本局可见的搭档意图。两只宠物各有经验账本与请求预算，不等另一方回复。
    const mate=seat===0 ? s.partner : s.player
    if(mate?.hp) {
      const attack=mate.petAttack
      const tactic=p.allyTactic ?? mate.allyTactic
      observation.team={
        kind:kindOfPet(s,mate),
        move:mate.petTarget || (mate.petLife && mate.petLife.action!=='follow') ? null : attack?.move ?? nextPetMove(s,mate).move,
        same:(attack?.bossId ?? mate.targetBoss ?? 0)===(p.targetBoss??0),
        tactic:(s.alley || s.stilts || s.lake) && tactic && tactic.until>now ? tactic.choice : null,
      }
    }
    previous=undefined
    nextPlan=now+9
    requests++
    const call=pending=new AbortController()
    const timer=setTimeout(()=>call.abort(),13500)
    let cached=false
    plan(observation,call.signal,r=>{cached=r.source==='cache'}).then(choice=>{
      if(call.signal.aborted || !p.hp || resting(p) || s.status!=='playing' || s.time-now>14 ||
          choice===undefined || !Number.isInteger(choice) || !moves[choice]) return
      const {walk,chase,strikes,threats}=observation
      const move=moves[choice]
      p.petReviews??=[]
      const row={walk,chase,strikes,threats,move,used:false}
      p.petReviews.push(row)
      results.set(row,{time:s.time,...(cached?{cached:true}:{})})
      p.petOrder={move,source:'agent',until:s.time+13}
      onReview?.()
    }).catch(()=>{}).finally(()=>{
      clearTimeout(timer)
      if(pending===call) pending=undefined
    })
  }
  return {observe,reset}
}
