import { dragonAttacks, dragonOptions, dragonSeat, LAKE, type DragonMove } from './lake.ts'
import { nextMarked } from './stilts.ts'
import { hauntAttacks, hauntOptions, ritualDue, type HauntMove } from './haunt.ts'
import { RUN_SPEED, STILTS } from './rules.ts'
import { AGENT_CONFIG } from './agentConfig.ts'
import type { ModelCall } from './agentUsage.ts'
import { bossLabel } from './battleLog.ts'
import { finishBossDecisions, recordBossChoice, trackBossChoice, type TrackedChoice } from './bossDecisions.ts'
import type { Profession } from './character.ts'
import { ARENA_RADIUS, inOil, isMinyak, type Battle, type Boss, type Player } from './combat.ts'
import { ambushMoves, bossTactics, KEEP_FOLLOW, queueBossPlan, toyolEmpowered } from './bossTactics.ts'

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
  {stage:4,eligible:number[],cycle:number,broken:number,pairGap:number,casts:number,radius:number,heals:number,petHits:number,rage:boolean,
   partner:Profession|null,partnerGap:number,partnerDodges:number,recent:DragonMove[]} |
  {stage:3,eligible:number[],planning:boolean,cycle:number,bodyGap:number,lampGap:number,rage:boolean,pairGap:number,recent:HauntMove[]} |
  {stage:2,side:number,approach:number,slips:number,sand:boolean,oily:boolean,rage:boolean} |
  {stage:1,phase:0|1|2,misses:number,retreats:number,intercepts:number,team?:TeamView}
)
type Plan = ModelCall<BossObservation>
type Selection = {
  at:number, id:0|1|2, line:TrackedChoice['line'], data:BossObservation,
  target?:ReturnType<typeof huntTarget>, hunter?:0|1
}
const maxAge=14
const cap = (n:number)=>Math.min(99,Math.max(0,Math.round(n)))

// 每只首领单独计时。巨龙等实际转阶段，小鬼保留两次教学扑击。
function interval(s:Battle,b:Boss) {
  if(b.enraged)return AGENT_CONFIG.bossRageInterval
  const pressure=s.lake ? s.lake.phase==='dive' :
    s.alley || s.stilts ? b.hp<=b.maxHp*AGENT_CONFIG.bossPressureRatio : toyolEmpowered(b)
  return pressure ? AGENT_CONFIG.urgentInterval : AGENT_CONFIG.normalInterval
}

function sample(p:Player) {
  return {x:p.x,z:p.z,dodge:p.dodgeCd,q:p.counterCd,e:p.dashCd,casts:0,travel:0,side:0,approach:0,dodges:0,hits:0,hurt:0}
}
function windowStats(s:Battle,b:Boss) {
  return {
    start:s.time, hp:b.hp, heals:0, petHits:0, attacks:0, previous:b.attacks, charging:b.action==='windup',
    bx:b.x,bz:b.z,slips:0,seats:[sample(s.player),s.partner && sample(s.partner)],
  }
}

function tracker(s:Battle,b:Boss) {
  return {
    stats:windowStats(s,b), lastRequest:-Infinity, pending:undefined as AbortController|undefined,
    lakeCycle:s.lake?.cycle, stiltCycle:0, stiltTarget:-1, selectedMove:undefined as number|undefined,
    history:[0,0,0,0,0,0], step:0, active:false, hit:false,
    next:undefined as Selection|undefined,
    decision:undefined as (TrackedChoice & Selection)|undefined,
    latency:3, // 首问按 3 秒预估，之后只用本场该首领收到的非缓存回复校准。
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

// 点灯且本轮第二招起手后即可观察下一轮的月印目标。换人或换轮时旧建议无效。
function huntTarget(s:Battle) {
  const h=s.stilts
  if(!h)return
  if(h.phase!=='hunt' || (h.light && h.casts>=2))return {cycle:h.cycle+1,marked:nextMarked(s)}
  if(h.phase==='hunt' && !h.light)return {cycle:h.cycle,marked:h.marked}
}

// 点灯后下一轮还要等回返、失衡与追击。快速回复不必在本轮刚刚起手时就占住下一轮。
function hauntWindow(s:Battle,t:Tracker) {
  const h=s.stilts!,b=s.boss
  // 开局搭档已跑到灯前时，留出一点观察时间；只在首招追击期间延后，不能无限等点灯。
  if(!h.light && h.phase==='hunt' && !h.casts && b.action==='chase' && b.progress<1) {
    const seat=h.marked===0?1:0
    const mate=seat?s.partner:s.player
    if(mate?.hp && t.stats.seats[seat]?.travel &&
      Math.hypot(mate.x-h.lamp.x,mate.z-h.lamp.z)<=STILTS.reach+RUN_SPEED*.25)return false
  }
  if(!h.cast)return true
  const remaining=(1-b.progress)*b.duration+
    (b.action==='windup'?hauntAttacks[h.cast.move].duration:0)
  return h.light ? remaining+STILTS.returnTime+STILTS.chaseTime<=t.latency : remaining<=t.latency+1
}

// 巨龙每次自由选招包含起手和追击。按正在播放的动作和已锁定的下一招估算空档，
// 仅调整提问时机，不改变战斗时钟或要求战斗等待回复。
function dragonWindow(s:Battle,t:Tracker) {
  const h=s.lake!,b=s.boss
  let wait=(1-b.progress)*b.duration
  if(h.goal)wait=Math.min(wait,2)
  if(b.action==='windup' && h.move)wait+=dragonAttacks[h.move].release
  const locked=h.follow??(h.phase==='dive' && h.sequence===1?'mirror':undefined)
  if(locked) {
    const spec=dragonAttacks[locked]
    // 合作挑战可能被提前打断，给回复多留一些时间。
    wait+=spec.release+Math.min(spec.windup,2)
    if(wait>t.latency+2.5)return false
  } else if(t.latency>=AGENT_CONFIG.urgentInterval && t.latency>wait+1 && h.phase!=='finish') {
    // 本地起手即将发生，慢回复赶不上时等起手后再按真实招式去重。
    return false
  }
  const ratio=h.phase==='hunt'?LAKE.diveRatio:h.phase==='dive'?LAKE.rageRatio:h.phase==='rage'?LAKE.finishRatio:0
  const elapsed=s.time-t.stats.start
  if(!ratio || elapsed<1)return true
  const loss=(t.stats.hp-b.hp)/elapsed
  return loss<=0 || b.hp-b.maxHp*ratio>loss*Math.max(wait+.9,t.latency)
}

function skip(pick:Selection,reason:string) {
  if(!pick.line.executed)pick.line.status='未执行 · '+reason
}

function invalidReason(s:Battle,pick:Selection,assigned=false) {
  if(s.time-pick.at>maxAge)return '建议过期'
  if(pick.data.stage===4) {
    // 龙招依据两名猎人的局势选起手。轮流追击不使建议失效，瞄准仍在起手时重新判断。
    if(s.lake?.cycle!==pick.data.cycle)return '巨龙换阶段'
    if(!(pick.hunter ? s.partner?.hp : s.player.hp))return '原目标倒地'
  }
  if(pick.data.stage===3) {
    const h=s.stilts!
    // 点灯前排好且属于本轮前两招的建议仍可执行，灯亮后不再接受本轮迟到的回复。
    if(assigned && h.light && h.casts<2 && h.cycle===pick.target?.cycle && h.marked===pick.target.marked)return
    const target=huntTarget(s)
    if(!target || target.cycle!==pick.target?.cycle)return '点灯换轮'
    if(target.marked!==pick.target.marked)return '月印换人'
  }
}

function updateDecision(s:Battle,b:Boss,t:Tracker) {
  const d=t.decision
  if(d) {
    const active=d.plan ? t.active && d.plan===b.plan && t.step===d.plan.step : t.selectedMove===d.id
    trackBossChoice(s,b,d,active)
  }
  const stopped=!b.hp || b.action==='dead'?'首领倒地':
    b.action==='escape'?'首领逃跑':b!==s.boss && b!==s.twin || !regular(s,b)?'首领离场':
    s.status!=='playing'?'战斗结束':undefined
  if(stopped) {
    if(t.next)skip(t.next,stopped)
    if(d)skip(d,stopped)
    t.next=t.decision=undefined
    return
  }
  if(!d || d.line.executed)return
  const h=s.stilts??s.lake
  const queued=d.plan?b.plan===d.plan:h?.tactic===d.id
  const reason=invalidReason(s,d,true)
  if(!reason && queued)return
  skip(d,reason??(s.stilts?'妖术轮换限制':s.lake && d.id===1?'雷链条件变化':'招式已切换'))
  if(queued) {
    if(d.plan)delete b.plan
    else if(h) {
      delete h.tactic
      if(s.lake)delete s.lake.intel
    }
  }
  t.decision=undefined
}

// 下一次战术和正在执行的决策分开保存，直到当前动作收完才交接伤害归属。
function promote(s:Battle,b:Boss,t:Tracker) {
  const pick=t.next
  if(!pick)return
  const {id,data}=pick
  const reject=(reason:string)=>{skip(pick,reason);t.next=undefined}
  const invalid=invalidReason(s,pick)
  if(invalid)return reject(invalid)
  if(data.stage===4) {
    const lake=s.lake!
    if(lake.executing!==undefined || lake.tactic!==undefined)return
    if(!dragonOptions(s).includes(id))return reject(id===1?'雷链条件变化':'龙招重复')
    lake.tactic=id
    const {gap,pairGap,heals,petHits}=data
    lake.intel={gap,pairGap,heals,petHits}
  } else if(data.stage===3) {
    const h=s.stilts!
    if((h.light && h.phase!=='exposed') || h.executing!==undefined || h.tactic!==undefined || ritualDue(s))return
    if(!hauntOptions(h.seen).includes(id))return reject('妖术轮换限制')
    h.tactic=id
  } else {
    if(b.frenzy || b.oilCounter || t.active || !queueBossPlan(s,b,id))return
  }
  t.decision={...pick,plan:b.plan}
  t.next=undefined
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
    t.lastRequest=now
    t.stats=windowStats(s,b)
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
      if(call.signal.aborted || s.time-now>maxAge || s.status!=='playing' || !b.hp || !regular(s,b))return
      const slot=b===s.boss?0:1
      if(choice===KEEP_FOLLOW && data.stage===3 && data.eligible.includes(choice)) {
        if(!cached)t.latency=s.time-now
        recordBossChoice(s,bossLabel(s,b),data,choice,cached,slot)
        return
      }
      if(choice!==0 && choice!==1 && choice!==2)return
      const line=recordBossChoice(s,bossLabel(s,b),data,choice,cached,slot)
      const pick={at:now,id:choice,line,data,target,hunter} satisfies Selection
      if(!cached)t.latency=s.time-now
      if('eligible' in data && !data.eligible.includes(choice))return skip(pick,'不在候选内')
      if(t.next)skip(t.next,'新建议替换')
      t.next=pick
      promote(s,b,t)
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
    if(t.pending && s.time-t.lastRequest>maxAge) {
      t.pending.abort()
      return
    }
    promote(s,b,t)
    const due=!t.pending && s.time-t.lastRequest+1e-9>=interval(s,b)
    const lake=s.lake
    if(lake) {
      if(t.lakeCycle!==lake.cycle) {
        t.pending?.abort()
        t.lakeCycle=lake.cycle
        t.stats=windowStats(s,b)
        return
      }
      // 开场巨浪固定，提前观察首个自由起手，给慢回复留足巨浪演出的时间。
      const sampleTime=lake.cycle===1 && t.lastRequest===-Infinity ? .25 : .8
      if(!due || t.next || lake.tactic!==undefined || s.time-stats.start<sampleTime || !dragonWindow(s,t))return
      const eligible=dragonOptions(s)
      if(eligible.length<2)return
      const seat=dragonSeat(s)
      const p=seat===0?s.player:s.partner
      const v=stats.seats[seat]
      if(!p?.hp || !v)return
      const mate=seat===0?s.partner:s.player
      void ask(s,b,t,{
        stage:4,eligible,cycle:cap(lake.cycle),broken:lake.broken.length,recent:lake.seen.slice(-2),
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
      if(!due || t.next || h.tactic!==undefined || s.time-stats.start<.55 || !hauntWindow(s,t))return
      const eligible=hauntOptions(h.seen)
      if(eligible.length<2)return
      const p=marked===0 ? s.player : s.partner
      const mate=marked===0 ? s.partner : s.player
      const v=stats.seats[marked]
      if(!p?.hp || !v)return
      void ask(s,b,t,{
        stage:3,eligible,planning:cycle!==h.cycle,cycle:cap(cycle),job:p.job,gap:cap(Math.hypot(p.x-b.x,p.z-b.z)),
        recent:h.seen.slice(-2),pairGap:mate?.hp ? cap(Math.hypot(mate.x-p.x,mate.z-p.z)) : 99,
        bodyGap:cap(Math.hypot(h.body.x-b.x,h.body.z-b.z)),
        lampGap:mate?.hp ? cap(Math.hypot(h.lamp.x-mate.x,h.lamp.z-mate.z)) : 99,
        travel:cap(v.travel),dodges:cap(v.dodges),hits:cap(v.hits),attacks:cap(stats.attacks),
        hurt:cap(v.hurt),history:t.history.map(cap),rage:b.enraged,
      })
      return
    }
    if(!due || s.time-stats.start<2)return
    // 回包快时等排好的连招起手。慢回包提前问，油鬼仔狂暴三连结束前允许刷新预选。
    if(b.plan?.step===0 && t.latency<AGENT_CONFIG.urgentInterval)return
    if(t.next && b.enraged && (!b.frenzy || b.plan?.step===1))return
    const phase=b.enraged ? 2 : toyolEmpowered(b) ? 1 : 0
    const intercepts=b.toyol?.intercepts??0
    const seat=b.targetSeat??0
    const p=seat===0 ? s.player : s.partner
    const v=stats.seats[seat]
    const attacks=stats.attacks
    if(!p?.hp || !v)return
    if(t.lastRequest===-Infinity && !(attacks || v.hits || v.hurt || stats.slips))return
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
    void ask(s,b,t,data)
  }

  function observe(s:Battle) {
    if(battle===s)for(const [b,t] of tracks)updateDecision(s,b,t)
    if(s.status!=='playing')finishBossDecisions(s)
    if(s!==battle || s.status!=='playing')reset()
    if(s.status!=='playing' || s.shades.length || s.grove || s.ridge)return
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
