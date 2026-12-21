import { dragonSeat, type DragonMove } from './lake.ts'
import { nextMarked } from './stilts.ts'
import type { HauntMove } from './haunt.ts'
import { AGENT_CONFIG } from './agentConfig.ts'
import type { ModelCall } from './agentUsage.ts'
import { bossLabel } from './battleLog.ts'
import { finishBossDecisions, recordBossChoice, trackBossChoice, type TrackedChoice } from './bossDecisions.ts'
import type { Profession } from './character.ts'
import { ARENA_RADIUS, inOil, isMinyak, type Battle, type Boss, type Player } from './combat.ts'
import { ambushMoves, bossTactics, queueBossPlan, toyolEmpowered } from './bossTactics.ts'

type TeamView={
  self:0|1, playerGap:number, allyAction:Boss['action']
  allyMove:NonNullable<Boss['skill']>|'pounce'|null, allyNext:(typeof ambushMoves)[number]|'slam'|null
}

// 双鬼共用一份房间状态。只取这一帧的事实，不等待另一只的模型请求，也不猜还没排好的连招。
function teamView(s:Battle,id:0|1):TeamView|undefined {
  if(!s.twin || !s.partner?.hp || !s.player.hp)return
  const ally=id===0 ? s.twin : s.boss
  if(!ally.hp || isMinyak(s,ally))return
  const {action,plan}=ally
  const ambush=ally.toyol?.ambush
  const next=ambush && ambushMoves[ambush.step]
  const gap=Math.hypot(s.player.x-s.partner.x,s.player.z-s.partner.z)
  return {
    self:id, playerGap:Math.ceil(Math.min(gap,ARENA_RADIUS*2)*10)/10, allyAction:action,
    allyMove:action==='windup' || action==='pounce' ? ally.skill??'pounce' : null,
    allyNext:next ?? (plan && bossTactics[1][plan.choice].moves[plan.step]) ?? null,
  }
}

export type BossObservation = {
  job:Profession, gap:number, travel:number,
  dodges:number, hits:number, attacks:number, hurt:number,
  history:number[]
} & (
  {stage:4,cycle:number,broken:number,pairGap:number,casts:number,radius:number,heals:number,petHits:number,rage:boolean,
   partner:Profession|null,partnerGap:number,partnerDodges:number,recent:DragonMove[]} |
  {stage:3,planning:boolean,cycle:number,bodyGap:number,lampGap:number,rage:boolean,pairGap:number,recent:HauntMove[]} |
  {stage:2,side:number,approach:number,slips:number,sand:boolean,oily:boolean,rage:boolean} |
  {stage:1,phase:0|1|2,misses:number,retreats:number,intercepts:number,team?:TeamView}
)
type Plan = ModelCall<BossObservation>
const cap = (n:number)=>Math.min(99,Math.max(0,Math.round(n)))

function sample(p:Player) {
  return {x:p.x,z:p.z,dodge:p.dodgeCd,q:p.counterCd,e:p.dashCd,casts:0,travel:0,side:0,approach:0,dodges:0,hits:0,hurt:0}
}
function windowStats(s:Battle,b:Boss) {
  return {
    start:s.time, heals:0, petHits:0, attacks:0, previous:b.attacks, charging:b.action==='windup',
    bx:b.x,bz:b.z,slips:0,seats:[sample(s.player),s.partner && sample(s.partner)],
  }
}

function tracker(s:Battle,b:Boss) {
  return {
    stats:windowStats(s,b), requests:0, pending:undefined as AbortController|undefined,
    phase:0, intercepts:0, lastLakeRequest:-Infinity, stiltCycle:0, stiltTarget:-1, selectedMove:undefined as number|undefined,
    history:[0,0,0,0,0,0], step:0, active:false, hit:false,
    decision:undefined as TrackedChoice|undefined,
  }
}
type Tracker = ReturnType<typeof tracker>
const regular=(s:Battle,b:Boss)=>b.action!=='escape' && isMinyak(s,b)===!!s.alley

// 每套连招只算一次执行和至多一次命中。折返的回程仍在同一步，后续普通招式不计入连招。
function record(s:Battle,b:Boss,id:0|1,t:Tracker) {
  const {stats}=t
  // 闪现、合击与反制重砸不推进普通轮换计数，折返的回程则和去程算同一招。
  stats.attacks+=b.attacks-stats.previous
  if(b.action==='windup' && !stats.charging && (b.oilCounter || b.skill==='blink' || b.toyol?.response))stats.attacks++
  stats.previous=b.attacks
  stats.charging=b.action==='windup'
  for(const [seat,v] of stats.seats.entries()) {
    const p=seat===0 ? s.player : s.partner
    if(!p || !v) continue
    const dx=p.x-v.x,dz=p.z-v.z
    v.travel+=Math.hypot(dx,dz)
    if(s.alley) {
      // 用上一帧玩家到首领的轴拆分玩家位移，首领滑近或换目标都不会虚增靠近米数。
      const x=stats.bx-v.x,z=stats.bz-v.z,gap=Math.hypot(x,z)
      if(gap>0) {
        v.side+=Math.abs(dx*z-dz*x)/gap
        v.approach+=Math.max(0,dx*x+dz*z)/gap
      }
    }
    if(p.dodgeCd>v.dodge)v.dodges++
    v.x=p.x
    v.z=p.z
    v.dodge=p.dodgeCd
    if(p.counterCd>v.q || p.dashCd>v.e)v.casts++
    v.q=p.counterCd
    v.e=p.dashCd
  }
  stats.bx=b.x
  stats.bz=b.z

  const hunter=s.stilts??s.lake
  if(hunter?.executing!==undefined && hunter.executing!==t.selectedMove) {
    t.selectedMove=hunter.executing
    t.history[t.selectedMove*2]++
    t.hit=false
  }
  const combo=b.plan
  if(combo && combo.step!==t.step) {
    t.step=combo.step
    t.active=t.step>0
    if(t.step===1) {
      t.history[2*combo.choice]++
      t.hit=false
    }
  }
  // 狂暴三连和站桩反制由本地发起。受击仍记入战况，单独归属命中记录。
  if(b.frenzy || b.oilCounter)t.active=false
  for(const event of s.events) {
    if(event.type==='slip')stats.slips++
    if(event.type==='heal')stats.heals++
    if(event.petMove && event.type==='hit' && event.target==='boss')stats.petHits++
    if(event.type!=='hit' || (event.bossId??0)!==id || event.petMove)continue
    const v=stats.seats[event.seat??0]
    if(!v)continue
    if(event.target==='boss') v.hits++
    else {
      v.hurt++
      // 援军也能造成玩家受伤，但不能替主将的连招或妖术增加命中次数。
      if(event.aid)continue
      if(!event.flood && t.selectedMove!==undefined && !t.hit) {
        t.history[2*t.selectedMove+1]++
        t.hit=true
      }
      if(combo && t.active && !t.hit) {
        t.history[2*combo.choice+1]++
        t.hit=true
      }
    }
  }
  // 结算帧可能已经转至收招、逃跑或硬直，先记下这一帧命中再关闭窗口。
  if(hunter?.executing===undefined)t.selectedMove=undefined
  if(b.action!=='windup' && b.action!=='pounce') t.active=false
}

// 合体失衡时为下一轮预选。只允许同一轮、同一位月印目标使用这份建议。
function huntTarget(s:Battle) {
  const h=s.stilts
  if(!h)return
  if(h.phase==='exposed')return {cycle:h.cycle+1,marked:nextMarked(s)}
  if(h.phase==='hunt' && !h.light)return {cycle:h.cycle,marked:h.marked}
}

// 每场模拟独享观察器。每只首领分别跟踪两个席位，换目标时不会把两人的坐标差当成走位。
export function bossDirector(plan:Plan) {
  const tracks=new Map<Boss,Tracker>()
  let battle:Battle|undefined
  function reset() {
    for(const t of tracks.values())t.pending?.abort()
    tracks.clear()
    battle=undefined
  }

  async function ask(s:Battle,b:Boss,t:Tracker,data:BossObservation) {
    const now=s.time, target=huntTarget(s)
    const hunter=data.stage===4 ? dragonSeat(s) : undefined
    const call=t.pending=new AbortController()
    const timer=setTimeout(()=>call.abort(),13500)
    const finish=()=>{
      clearTimeout(timer)
      if(t.pending===call)t.pending=undefined
    }
    call.signal.addEventListener('abort',finish,{once:true})
    try {
      let cached=false
      const choice=await plan(data,call.signal,receipt=>{cached=receipt.source==='cache'})
      if(call.signal.aborted || s.time-now>14 || s.status!=='playing' || !regular(s,b) ||
        (choice!==0 && choice!==1 && choice!==2))return
      const line=recordBossChoice(s,bossLabel(s,b),data,choice,cached)
      if(data.stage===4) {
        const lake=s.lake
        if(lake && lake.cycle===data.cycle &&
          dragonSeat(s)===hunter && lake.tactic===undefined) {
          lake.tactic=choice
          t.decision={line,id:choice}
          const {gap,pairGap,heals,petHits}=data
          lake.intel={gap,pairGap,heals,petHits}
        }
      } else if(s.stilts) {
        // 灯已燃起或月印易主后，丢弃对上一次追击的建议。
        const current=huntTarget(s)
        if(current && target && current.cycle===target.cycle && current.marked===target.marked &&
          s.stilts.tactic===undefined) {
          s.stilts.tactic=choice
          t.decision={line,id:choice}
        }
      } else if(queueBossPlan(s,b,choice))t.decision={line,id:choice,plan:b.plan}
    } catch {
      // 服务不可用时继续原有招式轮换。
    } finally {
      finish()
    }
  }

  function watch(s:Battle,b:Boss,id:0|1) {
    let t=tracks.get(b)
    if(!b.hp || b.action==='dead') {
      t?.pending?.abort()
      return
    }
    if(!t) {
      t=tracker(s,b)
      tracks.set(b,t)
      // 幻影退场的同一帧仍可能有它们的命中事件。
      return
    }
    record(s,b,id,t)
    const {stats}=t
    if(t.pending && s.time-stats.start>14)t.pending.abort()
    const lake=s.lake
    if(lake) {
      if(t.phase!==lake.cycle) {
        t.pending?.abort()
        t.phase=lake.cycle
        t.stats=windowStats(s,b)
        return
      }
      const interval=b.enraged ? AGENT_CONFIG.urgentInterval : AGENT_CONFIG.normalInterval
      if(t.requests>=4 || t.pending || lake.tactic!==undefined || lake.executing!==undefined ||
        s.time-stats.start<.8 || s.time-t.lastLakeRequest<interval)return
      const seat=dragonSeat(s)
      const p=seat===0?s.player:s.partner
      const v=stats.seats[seat]
      if(!p?.hp || !v)return
      const mate=seat===0?s.partner:s.player
      t.requests++
      t.lastLakeRequest=s.time
      t.stats=windowStats(s,b)
      void ask(s,b,t,{
        stage:4,cycle:cap(lake.cycle),broken:lake.broken.length,recent:lake.seen.slice(-2),
        partner:mate?.hp ? mate.job : null,partnerGap:mate?.hp ? cap(Math.hypot(mate.x-b.x,mate.z-b.z)) : 99,
        partnerDodges:mate?.hp ? cap(stats.seats[1-seat]?.dodges??0) : 0,
        radius:cap(lake.radius),heals:cap(stats.heals),petHits:cap(stats.petHits),
        casts:cap(v.casts),rage:b.enraged,job:p.job,gap:cap(Math.hypot(p.x-b.x,p.z-b.z)),
        pairGap:mate?.hp ? cap(Math.hypot(p.x-mate.x,p.z-mate.z)) : 99,
        travel:cap(v.travel),dodges:cap(v.dodges),hits:cap(v.hits),attacks:cap(stats.attacks),
        hurt:cap(v.hurt),history:t.history.map(cap),
      })
      return
    }
    const h=s.stilts
    if(h) {
      const goal=huntTarget(s)
      if(!goal){t.pending?.abort();return}
      const {cycle,marked}=goal
      if(t.stiltCycle!==cycle || t.stiltTarget!==marked) {
        t.pending?.abort()
        t.stiltCycle=cycle
        t.stiltTarget=marked
        t.stats=windowStats(s,b)
        return
      }
      const gapTime=b.enraged ? AGENT_CONFIG.urgentInterval : AGENT_CONFIG.normalInterval
      if(t.pending || t.requests>=4 || h.tactic!==undefined || h.executing!==undefined ||
        s.time-stats.start<(t.phase===cycle ? gapTime : .55))return
      const p=marked===0 ? s.player : s.partner
      const mate=marked===0 ? s.partner : s.player
      const v=stats.seats[marked]
      if(!p?.hp || !v)return
      t.requests++
      t.phase=cycle
      t.stats=windowStats(s,b)
      void ask(s,b,t,{
        stage:3,planning:h.phase==='exposed',cycle:cap(cycle),job:p.job,gap:cap(Math.hypot(p.x-b.x,p.z-b.z)),
        recent:h.seen.slice(-2),pairGap:mate?.hp ? cap(Math.hypot(mate.x-p.x,mate.z-p.z)) : 99,
        bodyGap:cap(Math.hypot(h.body.x-b.x,h.body.z-b.z)),
        lampGap:mate?.hp ? cap(Math.hypot(h.lamp.x-mate.x,h.lamp.z-mate.z)) : 99,
        travel:cap(v.travel),dodges:cap(v.dodges),hits:cap(v.hits),attacks:cap(stats.attacks),
        hurt:cap(v.hurt),history:t.history.map(cap),rage:b.enraged,
      })
      return
    }
    if(t.pending || t.requests>=(s.alley ? 2 : 4) || s.time-stats.start<(t.requests ? 9 : 2))return
    if(b.frenzy || b.oilCounter || (b.plan && (b.plan.step<2 || t.active)))return

    // 前两次沿用原节奏。此后只在上次采样后强化、狂暴或新触发截击时再问。
    // 等待中的多个变化合并为一次，截击期间的建议排在本地反制动作之后。
    const phase=b.enraged ? 2 : toyolEmpowered(b) ? 1 : 0
    const intercepts=b.toyol?.intercepts??0
    if(t.requests>=2 && phase<=t.phase && intercepts<=t.intercepts)return

    const seat=b.targetSeat??0
    const p=seat===0 ? s.player : s.partner
    const v=stats.seats[seat]
    const attacks=stats.attacks
    if(!p?.hp || !v || !(attacks || v.hits || v.hurt || stats.slips))return
    const team=teamView(s,id)
    const travel=cap(v.travel)
    const data:BossObservation={
      ...(s.alley ? {stage:2,side:Math.min(travel,cap(v.side)),approach:Math.min(travel,cap(v.approach)),
        slips:cap(stats.slips),sand:s.alley.sand>0,oily:inOil(s,p),rage:b.enraged} :
        {stage:1,phase,intercepts:cap(intercepts),
        ...(team ? {team} : {}),
        misses:cap(b.toyol?.misses??0),retreats:cap(b.toyol?.retreats??0)}),
      job:p.job, gap:cap(Math.hypot(p.x-b.x,p.z-b.z)),
      travel, dodges:cap(v.dodges), hits:cap(v.hits),
      attacks:cap(attacks), hurt:cap(v.hurt), history:t.history.map(cap),
    }
    t.requests++
    t.phase=phase
    t.intercepts=intercepts
    t.stats=windowStats(s,b)
    void ask(s,b,t,data)
  }

  function observe(s:Battle) {
    if(battle===s)for(const [b,t] of tracks) {
      const d=t.decision
      if(!d)continue
      const active=d.plan ? t.active && d.plan===b.plan && t.step===d.plan.step : t.selectedMove===d.id
      trackBossChoice(s,b,d,active)
    }
    if(s.status!=='playing')finishBossDecisions(s)
    if(s!==battle || s.status!=='playing')reset()
    if(s.status!=='playing' || s.shades.length)return
    battle=s
    // 客串首领只执行跨关动作，不能套用当前场地的连招。撤退或换位时一并取消旧请求。
    for(const [b,t] of tracks) {
      if((b===s.boss || b===s.twin) && regular(s,b))continue
      t.pending?.abort()
      tracks.delete(b)
    }
    if(regular(s,s.boss))watch(s,s.boss,0)
    if(s.twin && regular(s,s.twin))watch(s,s.twin,1)
  }

  return {observe,reset}
}
