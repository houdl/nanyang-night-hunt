import { covering, defendOnly } from './challenge.ts'
import { marketTarget } from './marketAlly.ts'
import { allyInput, canLakeInteract, type AllyTactic, type Battle, type BattleInput, type Player } from './combat.ts'
import { AGENT_CONFIG } from './agentConfig.ts'
import { inAidArea } from './aid.ts'
import { assistTask, type AssistTask } from './teamplay.ts'
import type { JointPlan } from './pursuit.ts'
import type { Profession } from './character'
import type { ModelCall } from './agentUsage'
import type { HauntMove } from './haunt.ts'

export const marketAllyTactics=['牵制','集火','支援'] as const
export const allyTactics=['守绳','集火','支援'] as const
export const lakeAllyTactics=['游走','集火','支援'] as const
export const stiltAllyTactics=['引魂','集火','支援'] as const
type AidRole=AssistTask['kind']|null
type AllyAid={
  plan:JointPlan|null,target:'self'|'mate'|null,follow:boolean,
  role:AidRole,mateRole:AidRole,ready:boolean,danger:boolean,mateDanger:boolean
}
export type AllyObservation={
  job:Profession, mate:Profession, hp:number, allyHp:number, gap:number, mateGap:number,
  hits:number, hurt:number, weak:boolean, rage:boolean, targeted:boolean
} & (
  {stage:1, twin:boolean, move:'idle'|'pounce'|'curse'|'blink'|'slam'|'claws'|'slide'} |
  {stage:2, aid?:AllyAid, ropeCd:number, slips:number, sand:boolean, move:'idle'|'slide'|'rush'|'return'|'spin'|'jets'} |
  {stage:4, cycle:number, broken:number, phase:'hunt'|'dive'|'rage'|'finish'} |
  {stage:3, aid?:AllyAid, cycle:number, lampGap:number, phase:'hunt'|'return'|'exposed', move:HauntMove|'idle', aimed:boolean, lit:boolean}
)

type AllyReview={
  time:number,choice:AllyTactic['choice'],source:'model'|'cache',observation:string,
  action?:'walk'|'attack'|'dodge'|'counter'|'dash'|'interact'
}
export type AllyReviews={total:number,used:number,orders:AllyReview[]}
const emptyReviews=():AllyReviews=>({total:0,used:0,orders:[]})

// 只保留发问时已经观察到的战况，不把异步返回时的新状态当成选招依据。
function reviewObservation(o:AllyObservation) {
  const team='自身生命 '+o.hp+'%，搭档 '+o.allyHp+'%，相距约 '+o.mateGap+' 米 · '
  if(o.stage===1)return team+(o.move==='slide'?'油鬼仔助战':o.weak?'小鬼露出破绽':o.twin?'双鬼夹击':'只剩一只小鬼')
  if(o.stage===4)return team+{hunt:'巨龙追猎',dive:'巨龙盘旋',rage:'巨龙狂暴',finish:'最终狂暴'}[o.phase]
  if(o.aid?.danger)return team+'身处援军攻击范围'
  if(o.aid?.mateDanger)return team+'搭档正受援军威胁'
  if(o.stage===3) {
    if(o.phase==='exposed')return team+'飞头降露出破绽'
    if(o.phase==='return')return team+'飞头回归'
    return team+(o.targeted?'自身带月印':'距灯约 '+o.lampGap+' 米')
  }
  if(o.weak)return team+'油鬼仔露出破绽'
  return team+(o.sand?'已铺沙':o.ropeCd?'拉绳冷却 '+o.ropeCd+' 秒':'拉绳已冷却')
}

const cap=(n:number)=>Math.min(99,Math.round(n))
const hp=(p:Player)=>Math.ceil(100*p.hp/p.maxHp)
const lowHp=(p:Player)=>p.hp/p.maxHp<=AGENT_CONFIG.urgentHpRatio
const twinsAlive=(s:Battle)=>!!(s.twin?.hp && s.boss.hp && !s.pursuit?.assistUntil)
const counters=()=>({hits:0,hurt:0,slips:0})

// 用相对席位描述分工。预警锁定起手位置，实际处于危险区的可能是另一人。
function aidObservation(s:Battle,seat:0|1,p:Player,mate:Player):{aid?:AllyAid} {
  const guest=s.aid?.guest
  if(!guest || s.time>=guest.until)return {}
  const cast=guest.cast && !guest.cast.resolved && guest.cast.hitAt>s.time ? guest.cast : undefined
  const task=assistTask(s,seat), other=assistTask(s,seat===0?1:0)
  return {aid:{
    plan:guest.joint?.plan??null,target:!cast ? null : cast.seat===seat ? 'self':'mate',
    follow:!!cast?.follow,role:task?.kind??null,mateRole:other?.kind??null,ready:!!task?.ready,
    danger:task?.danger??(!!cast && inAidArea(s,p)),mateDanger:other?.danger??(!!cast && inAidArea(s,mate)),
  }}
}

// 真人接管立即撤销请求。同一局再次托管时，重新观察两秒并保留上次询问的时间。
export function allyDirector(seat:0|1,plan?:ModelCall<AllyObservation>) {
  let battle:Battle|undefined, actor:Player|undefined
  let pending:AbortController|undefined
  let dodgeAt:number|undefined
  let start=0,lastRequest=-Infinity,cycle=0
  let stats=counters()
  let reviews=emptyReviews(),current:AllyReview|undefined

  function suspend() {
    dodgeAt=undefined
    pending?.abort()
    pending=undefined
    current=undefined
    // 换阶段、真人接管时保留历史，只在结算快照里下发，避免每帧重复同步。
    if(battle && battle.status!=='playing' && reviews.total) {
      const owner=seat===0?battle.player:battle.partner
      if(owner)owner.allyReviews=reviews
    }
    if(actor)delete actor.allyTactic
    actor=undefined
    stats=counters()
  }
  function reset() {
    suspend()
    battle=undefined
    reviews=emptyReviews()
    lastRequest=-Infinity
    cycle=0
  }

  async function ask(s:Battle,p:Player,mate:Player,data:AllyObservation) {
    if(!plan)return
    const now=s.time, guest=s.aid?.guest
    const target=data.stage===1?marketTarget(s,p):s.boss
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
        !target.hp || !p.hp || !mate.hp || s.time-now>14 || (choice!==0 && choice!==1 && choice!==2))return
      if(guest!==s.aid?.guest || guest && s.time>=guest.until)return
      if(data.stage===1 && (data.twin!==twinsAlive(s) || (data.move==='slide')!==!!s.pursuit?.assistUntil))return
      if((data.stage===2 || data.stage===3) && data.aid?.follow &&
        (!guest?.cast?.follow || guest.cast.resolved || guest.cast.hitAt<=s.time))return
      if(data.stage===3 && (s.stilts?.cycle!==data.cycle || s.stilts.phase!==data.phase))return
      if(data.stage===4 && (s.lake?.cycle!==data.cycle || s.lake.phase!==data.phase))return
      const source=cached?'cache':'model'
      p.allyTactic={choice,source,active:false,until:s.time+9}
      current={time:s.time,choice,source,observation:reviewObservation(data)}
      reviews.total++
      reviews.orders.push(current)
      if(reviews.orders.length>60)reviews.orders.shift()
    } catch {
      // 未收到合法选项时沿用原有的即时行动。
    } finally {
      finish()
    }
  }

  // 只延迟本地搭档的翻滚，走位和支援照常。危险解除就取消，不缓存过期方向。
  function decide(s:Battle,order?:AllyTactic) {
    const keys=allyInput(s,seat,order)
    if(!s.teamwork || seat!==1 || !keys.dodge) {
      dodgeAt=undefined
      return keys
    }
    dodgeAt??=s.time+.15
    if(s.time+1e-9<dodgeAt)keys.dodge=false
    return keys
  }

  function input(s:Battle,mateInput?:BattleInput) {
    if(battle!==s) { reset(); battle=s }
    const p=seat===0?s.player:s.partner, mate=seat===0?s.partner:s.player
    if(seat===1 && covering(s)) {
      if(actor)suspend()
      return defendOnly(decide(s))
    }
    if(s.grove || s.ridge)return decide(s)
    const {alley,stilts,lake}=s
    const market=!alley && !stilts && !lake
    const b=market && p ? marketTarget(s,p):s.boss
    if(s.shades.length || !b.hp || !p?.hp || !mate?.hp || s.status!=='playing') {
      if(actor)suspend()
      return decide(s)
    }
    // 真人发起合击时同一模拟步响应，避免已飞出的弹体先结算。真人房不会经过这条分支。
    if(lake && mateInput?.interact && canLakeInteract(s,p) && canLakeInteract(s,mate)) {
      dodgeAt=undefined
      return {x:0,z:0,attack:false,dodge:false,counter:false,dash:false,interact:true}
    }
    const arena=lake??stilts
    if(arena && cycle!==arena.cycle) {
      suspend()
      cycle=arena.cycle
    }
    if(!actor) {actor=p;start=s.time}
    // 读上一模拟步的有效事件，只统计搭档本人的攻守。没有额外 socket 或远程按键。
    for(const e of s.events) {
      if(e.type==='slip')stats.slips++
      if(e.type!=='hit' || e.petMove || e.seat!==1-seat)continue
      if(e.target==='boss')stats.hits++
      else stats.hurt++
    }
    const weak=stilts ? stilts.phase==='exposed' : b.action==='stunned' || b.action==='recover'
    // 受伤或回血可以立即改变本轮的等待时间。未完成的请求不会叠加。
    const urgent=b.enraged || lowHp(p) || lowHp(mate)
    const interval=urgent ? AGENT_CONFIG.urgentInterval : AGENT_CONFIG.normalInterval
    if(plan && !pending && s.time+1e-9>=Math.max(start+2,lastRequest+interval)) {
      const skill=b.skill
      const move=b.action!=='windup' && b.action!=='pounce' ? 'idle' :
        skill==='spin' || skill==='jets' || skill==='rush' || skill==='return' ? skill : 'slide'
      const common={
        job:p.job,mate:mate.job,hp:hp(p),allyHp:hp(mate),weak,rage:b.enraged,
        gap:cap(Math.hypot(b.x-p.x,b.z-p.z)),mateGap:cap(Math.hypot(p.x-mate.x,p.z-mate.z)),
        hits:cap(stats.hits),hurt:cap(stats.hurt),targeted:b.targetSeat===seat,
      }
      if(lake)void ask(s,p,mate,{...common,stage:4,cycle:cap(lake.cycle),phase:lake.phase,
        broken:lake.broken.length})
      else if(stilts)void ask(s,p,mate,{...common,...aidObservation(s,seat,p,mate),stage:3,cycle:cap(stilts.cycle),phase:stilts.phase,
        move:stilts.cast?.move??'idle',aimed:stilts.cast?.target===seat,lit:!!stilts.light,
        lampGap:cap(Math.hypot(stilts.lamp.x-p.x,stilts.lamp.z-p.z)),targeted:stilts.marked===seat})
      else if(alley)void ask(s,p,mate,{...common,...aidObservation(s,seat,p,mate),stage:2,ropeCd:Math.ceil(alley.cooldown),
        slips:cap(stats.slips),sand:alley.sand>0,move})
      else void ask(s,p,mate,{...common,stage:1,twin:twinsAlive(s),
        move:s.pursuit?.assistUntil?'slide':move==='idle'?'idle':
          skill==='blink'||skill==='curse'||skill==='claws'||skill==='slam'?skill:'pounce'})
      stats=counters()
    }
    const order=p.allyTactic
    if(order && order.source!=='local' && order.until>s.time) {
      order.active=false
      const keys=decide(s,order)
      // 只认该战术分支实际发出的输入。临场自保、待命、重复按键不能多算。
      if(current && order.active && (!current.action || current.action==='walk')) {
        const action=keys.interact?'interact':keys.dodge?'dodge':keys.counter?'counter':keys.dash?'dash':
          keys.attack?'attack':keys.x || keys.z?'walk':undefined
        if(action) {
          if(!current.action)reviews.used++
          current.action=action
        }
      }
      return keys
    }
    const keys=decide(s)
    const rescue=stilts?.cast?.move==='thread' && stilts.cast.target!==seat
    const choice=keys.interact ? 0 : rescue ? 2 : weak || keys.attack ? 1 :
      keys.counter || keys.dash || mate.hp<75 ? 2 : 0
    p.allyTactic={choice,source:'local',active:!!(keys.interact || keys.attack || keys.counter ||
      keys.dash || keys.x || keys.z),until:s.time+1}
    return keys
  }
  return {input,suspend,reset}
}
