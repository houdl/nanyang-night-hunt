import { ARENA_RADIUS, distanceToEdge } from './arenaBounds.ts'
import { inOil, placeOil } from './alley.ts'
import type { Battle, Player } from './combat.ts'
import { PURSUIT, pursuitAnswer, jointName, type JointOrder, type JointPlan, type PursuitEntry, type PursuitQuestion } from './pursuit.ts'
import { STILTS } from './stilts.ts'
import { LAKE } from './lake.ts'
import { boundByThread } from './haunt.ts'

type Stage=2|3
type Point={x:number,z:number}
type Seat=0|1
type Cast=Point & {seat:Seat,at:number,hitAt:number,resolved?:true,follow?:true}
type AidEntry=PursuitEntry & {damage?:[number,number],interrupter?:Seat}
type Guest=Point & {
  yaw:number,start:number,until:number,cast?:Cast,casts:number,firstSeat?:Seat,
  joint?:JointOrder,laidOil?:true
}
export type AidState={
  stage:Stage,log:AidEntry[],wounds:number,linkedDamage:number,
  called?:true,question?:PursuitQuestion,guest?:Guest
}

export const AID={
  callAt:20, earlyAt:12, earlyHp:.5, duration:PURSUIT.assistance, injuryCap:.15,
  radius:2.05, halfWidth:1.15, followAt:7, hitGap:.55,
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
  const entry:AidEntry={stage:a.stage,time:s.time,name,result,detail,...(damage && {damage})}
  a.log.push(entry)
  return entry
}

export function dismissAid(s:Battle) {
  const a=s.aid
  if(!a)return
  delete a.question
  if(!a.guest)return
  const c=a.guest.cast
  const interrupted=a.stage!==2 ? '' : !a.guest.casts ? '未及施放血咒 · ' :
    c && !c.resolved ? '血咒中断 · ' : ''
  delete s.player.jointHit
  if(s.partner)delete s.partner.jointHit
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

function ask(s:Battle,kind:'call'|'answer',proposal?:JointPlan) {
  s.aid!.question={kind,bossId:0,until:s.time+PURSUIT.decisionTime}
  if(proposal)s.aid!.question.proposal=proposal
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
  const {yes,source,joint,detail}=answer
  const name=aidName(a.stage)
  delete a.question
  if(q.kind==='call') {
    record(s,a.stage===2?'油鬼仔':'飞头降',yes?'请求支援':'独自迎战',detail??source+' · '+name)
    if(joint)ask(s,'answer',joint.plan)
    return
  }
  record(s,name,yes?'接受求援':'拒绝支援',detail??source+' · 留守下关')
  if(!joint)return
  const x=s.boss.x<=0?5.2:-5.2,z=-3.6
  a.guest={x,z,yaw:Math.atan2(-x,-z),start:s.time,until:s.time+AID.duration,casts:0,joint}
}

type Strike=(s:Battle,p:Player,damage:number)=>void

// 第三发必须借主将的招式或油污接力。玩家能用铺沙、点灯或打断主将阻止起手。
function followReady(s:Battle,g:Guest) {
  const b=s.boss,h=s.stilts
  if(!g.joint || b.action==='stunned')return false
  if(h)return h.phase==='hunt' && !h.light && !!h.cast && h.cast.move!=='ritual'
  if(!s.alley || s.alley.sand)return false
  return b.action==='windup' || b.action==='pounce' ||
    !!s.alley.pools?.some(pool=>pool.until>s.time)
}

function jointTarget(s:Battle,g:Guest) {
  const h=s.stilts,host=h?.cast?.target??s.boss.targetSeat??0
  const other=(seat:Seat):Seat=>seat===0?1:0
  const hunter=(seat:Seat)=>seat?s.partner:s.player
  const relay=g.joint?.plan==='relay'
  let seat=relay?host:other(host)
  if(s.alley) {
    // 接力先追踩油者，第二发始终换人。封路优先压制主将没在追的猎人。
    const main=hunter(host),mate=hunter(other(host))
    if(relay && main && mate?.hp && inOil(s,mate) && !inOil(s,main))seat=other(host)
    if(g.casts===1 && g.firstSeat!==undefined)seat=other(g.firstSeat)
  } else if(h?.cast?.move==='thread' || h?.cast?.move==='leech') {
    // 血丝和附身期间，龙影压制能自由行动的搭档，留出救援/翻滚机会。
    seat=other(host)
  }
  for(const candidate of [seat,other(seat)]) {
    const p=hunter(candidate)
    if(!p?.hp || p.stoneUntil || boundByThread(s,p))continue
    if(h?.cast?.move==='thread' && h.cast.target===candidate)continue
    return p
  }
}

// 只在起手这一帧预判，不读未来输入。跑动时截前路，原地守灯时潮息切向救援路径。
function jointAim(s:Battle,g:Guest,p:Player):Point {
  const at={x:p.x,z:p.z}
  if(g.joint?.plan!=='cutoff')return at
  const h=s.stilts
  if(p.action==='run' || p.action==='dodge') {
    const lead=h?1.45:1.7
    at.x+=Math.sin(p.yaw)*lead
    at.z+=Math.cos(p.yaw)*lead
  } else if(h) {
    const trapped=h.cast?.move==='thread' && (h.cast.target?s.partner:s.player)
    const path=trapped || h.lamp
    const step=Math.min(1,.95/Math.max(.01,Math.hypot(path.x-p.x,path.z-p.z)))
    at.x+=(path.x-p.x)*step
    at.z+=(path.z-p.z)*step
  }
  const scale=Math.max(1,Math.hypot(at.x,at.z)/ARENA_RADIUS)
  return {x:at.x/scale,z:at.z/scale}
}

// 两次常规施法和一次有条件的追击共用同一个预警、格挡和受击判定。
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
    // 追击额外给一次团队反制窗口，直到伤害结算。消耗本次机会，不再重新起手。
    if(c.follow && !c.resolved && (s.alley?.sand || s.stilts?.light)) {
      delete g.cast
      const entry=record(s,move,'追击中断',a.stage===2?'拉绳铺沙':'点亮引魂灯')
      const action=s.events.find(e=>e.type===(a.stage===2?'sand':'lamp'))
      if(action)entry.interrupter=action.seat??0
      return
    }
    if(s.time+1e-9<c.hitAt)return
    if(!c.resolved) {
      c.resolved=true
      // 锁定的是起手时的位置。只把实际损失的生命记到各猎人席位，队友也可能走入预警。
      const damage:[number,number]=[0,0]
      let occupied=false
      for(const p of [s.player,s.partner]) {
        if(!p?.hp || !inAidArea(s,p))continue
        occupied=true
        if(p.action==='hurt' || p.stoneUntil || boundByThread(s,p))continue
        const before=p.hp
        // 灯亮后全队受到庇护，未点灯时只有守在灯架旁的猎人能减伤。
        const h=s.stilts
        const sheltered=h && (h.light>=1 || Math.hypot(p.x-h.lamp.x,p.z-h.lamp.z)<=STILTS.reach)
        strike(s,p,a.stage===2 ? 10 : sheltered ? 3 : 12)
        damage[p===s.player?0:1]=before-p.hp
      }
      const dealt=damage[0]+damage[1]
      const combo=g.joint?jointName(a.stage,g.joint.plan):'助战'
      record(s,move,dealt?'−'+dealt:occupied?'已化解':'落空',
        aidName(a.stage)+' · '+combo+(c.follow?' · 追击':''),damage)
    }
    if(s.time>=c.hitAt+.35)delete g.cast
    return
  }
  const {starts,windup}=a.stage===2 ? AID.curse : AID.tide
  const follow=g.casts===starts.length
  if(g.casts>starts.length || s.time+windup>=g.until-1e-9)return
  if(s.time+1e-9<g.start+(follow?AID.followAt:starts[g.casts]))return
  if(follow && !followReady(s,g))return
  const b=s.boss
  // 错开主将即将命中的滑行，不向正被束缚的猎人释放潮息。
  if(s.alley && b.action==='windup' && Math.abs(b.duration*(1-b.progress)-windup)<.65)return
  const p=jointTarget(s,g)
  if(!p)return
  if(s.alley && g.joint?.plan==='relay' && !g.laidOil && !s.alley.sand &&
      b.action!=='stunned' && b.action!=='recover' && !inOil(s,p)) {
    placeOil(s,p)
    g.laidOil=true
    record(s,'油鬼仔','铺油','飞头降准备血咒 · 拉绳清油')
  }
  g.cast={...jointAim(s,g,p),seat:p===s.player?0:1,at:s.time,hitAt:s.time+windup,...(follow && {follow:true})}
  if(a.stage===2 && !g.casts)g.firstSeat=g.cast.seat
  const end=a.stage===3 ? aidEnd(g,g.cast) : g.cast
  g.yaw=Math.atan2(end.x-g.x,end.z-g.z)
  g.casts++
}
