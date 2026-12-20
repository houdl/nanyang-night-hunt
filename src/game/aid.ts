import { distanceToEdge } from './arenaBounds.ts'
import type { Battle, Player } from './combat.ts'
import { PURSUIT, pursuitAnswer, type PursuitEntry, type PursuitQuestion } from './pursuit.ts'
import { STILTS } from './stilts.ts'
import { LAKE } from './lake.ts'
import { boundByThread } from './haunt.ts'

type Stage=2|3
type Point={x:number,z:number}
type Seat=0|1
type Cast=Point & {seat:Seat,at:number,hitAt:number,resolved?:true}
type AidEntry=PursuitEntry & {damage?:[number,number]}
type Guest=Point & {yaw:number,start:number,until:number,cast?:Cast,casts:number,firstSeat?:Seat}
export type AidState={
  stage:Stage,log:AidEntry[],wounds:number,linkedDamage:number,
  called?:true,question?:PursuitQuestion,guest?:Guest
}

export const AID={
  callAt:20, earlyAt:12, earlyHp:.5, duration:PURSUIT.assistance, injuryCap:.15,
  radius:2.05, halfWidth:1.15,
  curse:{starts:[.3,4],windup:1.1,launch:.3},
  tide:{starts:[.6,5],windup:1.55},
} as const

export const aidName=(stage:Stage)=>stage===2?'飞头降':'珍尼湖巨龙'
export const aidCap=(stage:Stage)=>Math.floor((stage===2?STILTS:LAKE).bossHp*AID.injuryCap)
export const aidOpening=(stage:Stage):AidState=>({stage,log:[],wounds:0,linkedDamage:0})

// 只把上一关的反噬传给相邻的首领。再战重放本关最初的伤势，不引用本局打出的新反噬。
export function carryAidWounds(s:Battle,previous:Battle,advance:boolean) {
  const from=s.stilts?2:s.lake?3:undefined
  if(!from || s.time!==0)return
  const wounds=advance
    ? previous.status==='won' && previous.aid?.stage===from ? previous.aid.wounds : 0
    : previous.boss.kind===s.boss.kind ? previous.entryWounds : 0
  if(!wounds)return
  s.entryWounds=Math.min(wounds,aidCap(from))
  s.boss.hp=s.boss.maxHp-s.entryWounds
  if(s.stilts)s.stilts.hpFloor=s.boss.hp-STILTS.huntLimit
}

function record(s:Battle,name:string,result:string,detail:string,damage?:[number,number]) {
  const a=s.aid!
  a.log.push({stage:a.stage,time:s.time,name,result,detail,...(damage && {damage})})
}

export function dismissAid(s:Battle) {
  const a=s.aid
  if(!a)return
  delete a.question
  if(!a.guest)return
  const c=a.guest.cast
  const interrupted=a.stage!==2 ? '' : !a.guest.casts ? '未及施放血咒 · ' :
    c && !c.resolved ? '血咒中断 · ' : ''
  delete a.guest
  record(s,aidName(a.stage),'撤离',interrupted+(a.wounds?'下关带伤入场 −'+a.wounds:'未受反噬'))
}

// 共享实际扣血，含灵宠与持续伤害。累计再取整，不会因多段攻击多算反噬。
export function reflectAid(s:Battle,damage:number) {
  const a=s.aid
  if(!a?.guest || s.time+1e-9>=a.guest.until)return
  a.linkedDamage+=damage
  const cap=aidCap(a.stage)
  a.wounds=Math.min(cap,Math.floor(a.linkedDamage/2))
  if(a.wounds===cap)dismissAid(s)
}

// 潮息从龙影出发，经过锁定点延伸到栈桥边缘。角色恰在龙影脚下时朝向场心。
export function aidEnd(g:Point,c:Point) {
  const dx=c.x-g.x,dz=c.z-g.z
  const angle=Math.hypot(dx,dz)<1e-6?Math.atan2(-g.x,-g.z):Math.atan2(dx,dz)
  const x=Math.sin(angle),z=Math.cos(angle)
  const dist=distanceToEdge(g,x,z)
  return {x:g.x+dist*x,z:g.z+dist*z}
}

export function inAidArea(s:Battle,p:Point) {
  const g=s.aid?.guest,c=g?.cast
  if(!g || !c)return false
  if(s.aid!.stage===2)return Math.hypot(p.x-c.x,p.z-c.z)<=AID.radius
  const end=aidEnd(g,c)
  const x=end.x-g.x,z=end.z-g.z
  const t=((p.x-g.x)*x+(p.z-g.z)*z)/(x*x+z*z)
  return t>=-1e-9 && t<=1+1e-9 && Math.hypot(p.x-g.x-t*x,p.z-g.z-t*z)<=AID.halfWidth
}

function ask(s:Battle,kind:'call'|'answer') {
  s.aid!.question={kind,bossId:0,until:s.time+PURSUIT.decisionTime}
}

function decide(s:Battle) {
  const a=s.aid!
  // 追入雨巷的小鬼还活着时，不允许第三名首领叠加进场。
  if(s.twin?.hp)return
  const early=a.stage===2 && s.boss.hp<=s.boss.maxHp*AID.earlyHp
  if(!a.called && s.time+1e-9>=(early?AID.earlyAt:AID.callAt)) {
    a.called=true
    ask(s,'call')
    return
  }
  const q=a.question
  if(!q)return
  const answer=pursuitAnswer(s,q)
  if(!answer)return
  const {yes,source}=answer
  const name=aidName(a.stage)
  delete a.question
  if(q.kind==='call') {
    record(s,a.stage===2?'油鬼仔':'飞头降',yes?'请求支援':'独自迎战',source+' · '+name)
    if(yes)ask(s,'answer')
    return
  }
  record(s,name,yes?'接受求援':'拒绝支援',source+(yes?' · 援军将攻击猎人':' · 留守下关'))
  if(!yes)return
  const x=s.boss.x<=0?5.2:-5.2,z=-3.6
  a.guest={x,z,yaw:Math.atan2(-x,-z),start:s.time,until:s.time+AID.duration,casts:0}
}

type Strike=(s:Battle,p:Player,damage:number)=>void

// 只给援军两次施法机会，锁定后不追踪。用独立状态避免抢占主关卡的自动瞄准和解谜目标。
export function updateAid(s:Battle,strike:Strike) {
  const a=s.aid
  if(!a)return
  if(s.status!=='playing' || !s.boss.hp)return dismissAid(s)
  const g=a.guest
  if(!g)return decide(s)
  if(s.time+1e-9>=g.until)return dismissAid(s)
  const c=g.cast
  const move=a.stage===2?'血咒':'潮息'
  if(c) {
    if(s.time+1e-9<c.hitAt)return
    if(!c.resolved) {
      c.resolved=true
      // 锁定的是起手时的位置。只把实际损失的生命记到各猎人席位，队友也可能走入预警。
      const damage:[number,number]=[0,0]
      let occupied=false
      for(const p of [s.player,s.partner]) {
        if(!p?.hp || !inAidArea(s,p))continue
        occupied=true
        if(p.action==='hurt' || boundByThread(s,p))continue
        const before=p.hp
        // 灯亮后全队受到庇护，未点灯时只有守在灯架旁的猎人能减伤。
        const h=s.stilts
        const sheltered=h && (h.light>=1 || Math.hypot(p.x-h.lamp.x,p.z-h.lamp.z)<=STILTS.reach)
        strike(s,p,a.stage===2 ? 10 : sheltered ? 3 : 12)
        damage[p===s.player?0:1]=before-p.hp
      }
      const dealt=damage[0]+damage[1]
      record(s,move,dealt?'−'+dealt:occupied?'已化解':'落空',aidName(a.stage)+'助战',damage)
    }
    if(s.time>=c.hitAt+.35)delete g.cast
    return
  }
  const {starts,windup}=a.stage===2 ? AID.curse : AID.tide
  if(g.casts>=starts.length || s.time+1e-9<g.start+starts[g.casts] || s.time+windup>=g.until)return
  const b=s.boss
  // 错开主将即将命中的滑行，不向正被束缚的猎人释放潮息。
  if(s.alley && b.action==='windup' && Math.abs(b.duration*(1-b.progress)-windup)<.65)return
  // 油鬼仔收招后会换人。第二发血咒按第一发的实际目标换人，避免两发都追着 AI 队友。
  const seat:Seat=g.firstSeat!==undefined ? (g.firstSeat===0?1:0) :
    g.casts===0 ? (b.targetSeat===0?1:0) : (b.targetSeat??0)
  const target=seat?s.partner:s.player
  const p=target?.hp?target:seat?s.player:s.partner
  if(!p?.hp || boundByThread(s,p) || p.stoneUntil)return
  g.cast={x:p.x,z:p.z,seat:p===s.player?0:1,at:s.time,hitAt:s.time+windup}
  if(a.stage===2 && !g.casts)g.firstSeat=g.cast.seat
  const end=a.stage===3 ? aidEnd(g,p) : p
  g.yaw=Math.atan2(end.x-g.x,end.z-g.z)
  g.casts++
}
