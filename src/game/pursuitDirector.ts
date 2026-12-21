import { requestChoice, type ModelCall } from './agentUsage.ts'
import { finishBossDecisions, rememberQuestion } from './bossDecisions.ts'
import { ambushMoves, bossTactics, stiltMoves } from './bossTactics.ts'
import type { Battle, Boss, Player } from './combat.ts'
import type { HauntMove } from './haunt.ts'
import type { JointPlan, PursuitQuestion as Question } from './pursuit.ts'

type JointView={
  proposal:JointPlan|null,action:Boss['action'],target:0|1,
  travel:number,side:number,back:number,dodges:number
} & (
  {stealing:boolean,next:typeof ambushMoves[number]|'slam'|null} |
  {sand:boolean,oilGap:number|null,next:'slide'|'spin'|'jets'|'rush'|'return'|null} |
  {lit:boolean,lampGap:number,next:typeof stiltMoves[number]|null}
)

export type PursuitObservation={
  job:Player['job'], hp:number, allyHp:number|null, gap:number, playerGap:number, hurt:number
  joint?:JointView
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
  rememberQuestion(q,s.partner?'两名猎人中最高生命 '+strongest+'%':'猎人生命 '+strongest+'%')
  if(q.kind==='call')return strongest>0
  return strongest>20
}

type Position={x:number,z:number}
const position=({x,z}:Position)=>({x,z})
const hunter=(p:Player)=>({...position(p),dodgeCd:p.dodgeCd})
function sample(s:Battle) {
  return {time:s.time,player:hunter(s.player),partner:s.partner && hunter(s.partner),
    boss:position(s.boss),twin:s.twin && position(s.twin)}
}
type Sample=ReturnType<typeof sample>

// 两席分别保留四秒稀疏轨迹。沿每一段开始时的主将方向投影，主将移动和切换目标不算猎人后退。
function jointView(s:Battle,b:Boss,q:Question,p:Player,trail:Sample[]):JointView {
  let travel=0,side=0,back=0,dodges=0
  const target=p===s.player?0:1
  let to:Pick<Player,'x'|'z'|'dodgeCd'>=p
  for(let i=trail.length-1;i>=0;i--) {
    const frame=trail[i]
    const from=target===0?frame.player:frame.partner
    const boss=q.bossId===0?frame.boss:frame.twin
    if(!from || !boss)break
    const dx=to.x-from.x,dz=to.z-from.z
    const x=from.x-boss.x,z=from.z-boss.z,gap=Math.hypot(x,z)
    travel+=Math.hypot(dx,dz)
    if(gap) {
      side+=Math.abs(dx*z-dz*x)/gap
      back+=Math.max(0,dx*x+dz*z)/gap
    }
    if(to.dodgeCd>from.dodgeCd)dodges++
    to=from
  }
  const common={target,action:b.action,proposal:q.proposal??null,
    travel:Math.round(travel),side:Math.round(side),back:Math.round(back),dodges} as const
  // 距离向上取到分米。服务端按场地半径判定是否踩油或受灯架庇护。
  const gapTo=(at:Position)=>Math.ceil(Math.hypot(at.x-p.x,at.z-p.z)*10)/10
  const {plan}=b
  if(s.stilts) {
    const {light,lamp,tactic}=s.stilts
    return {...common,lit:light>=1,lampGap:gapTo(lamp),next:tactic===undefined?null:stiltMoves[tactic]}
  }
  if(s.alley) {
    const pools=s.alley.pools?.filter(pool=>pool.until>s.time)
    const next=b.frenzy===1 ? 'spin' : b.frenzy===2 ? 'jets' :
      b.skill==='rush' ? 'return' : (plan && bossTactics[2][plan.choice].moves[plan.step])??null
    return {...common,sand:s.alley.sand>0,oilGap:pools?.length?Math.min(...pools.map(gapTo)):null,next}
  }
  const ambush=b.toyol?.ambush
  const next=(ambush && ambushMoves[ambush.step]) ?? (plan && bossTactics[1][plan.choice].moves[plan.step]) ?? null
  return {...common,stealing:b.stealing || b.stolen>0,next}
}

function snapshot(s:Battle,b:Boss,q:Question,hurt:number,trail:Sample[]):PursuitObservation {
  const target=s.partner?.hp && (b.targetSeat===1 || !s.player.hp) ? s.partner : s.player
  const other=target===s.player ? s.partner : s.player
  const skill=b.skill
  const attacking=b.action==='windup' || b.action==='pounce'
  const common={
    job:target.job,hp:percent(target),hurt,
    allyHp:other ? percent(other) : null,gap:Math.round(Math.hypot(b.x-target.x,b.z-target.z)),
    playerGap:other?.hp ? Math.round(Math.hypot(other.x-target.x,other.z-target.z)) : 0,
    ...(q.kind!=='escape' && {joint:jointView(s,b,q,target,trail)}),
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
  const trail:Sample[]=[]

  function reset() {
    pending?.call.abort()
    pending=undefined
    battle=undefined
    hits.length=0
    trail.length=0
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
      const data=snapshot(s,b,q,hurt,trail)
      const hp=data.stage===1?data.toyolHp:data.bossHp
      rememberQuestion(q,'主将生命 '+hp+'%，目标生命 '+data.hp+'%')
      const choice=await request(data,call.signal,r=>{cached=r.source==='cache'})
      if(!current())return
      if(s.time>=q.until || (choice!==0 && choice!==1 && !(choice===2 && q.kind!=='escape')))return fallback()
      q.answer=choice!==0
      if(q.answer && q.kind!=='escape')q.plan=choice===1?'relay':'cutoff'
      q.source=cached?'cache':'model'
    } catch {
      fallback()
    } finally {
      clearTimeout(timer)
      if(pending?.call===call)pending=undefined
    }
  }

  function observe(s:Battle) {
    if(s.status!=='playing')finishBossDecisions(s)
    if(s!==battle)reset()
    const run=encounter(s)
    if(!run || s.status!=='playing') {
      if(battle)reset()
      return
    }
    battle=s
    if(sampled!==s.time) {
      sampled=s.time
      while(trail.length && trail[0].time<s.time-4)trail.shift()
      if((!run.called || run.question) && (!trail.length || s.time-trail.at(-1)!.time>=.1-1e-9))
        trail.push(sample(s))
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
