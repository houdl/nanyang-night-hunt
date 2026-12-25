import type { Battle, BattleEvent, Boss, Player } from './combat.ts'
import { hauntNames, KEEP_FOLLOW, stiltMoves, stiltPairs as pairs } from './bossTactics.ts'
import { KITS } from './roles.ts'
import { habit } from './movement.ts'

type Point={x:number,z:number}
type Seat=0|1
export type HauntMove=keyof typeof hauntNames
export type HauntCast={
  move:HauntMove, target:Seat, hits:number, goal:number, origin:Point,
  pulse?:number, hurt?:boolean, dodging?:boolean,
  walker?:Point & {yaw:number},
  fires?:(Point & {id:number,seat:Seat})[]
}
export const HAUNT={
  lightRadius:3.1,headRadius:1.45,walkerRadius:1.75,fireRadius:.78,reflectRadius:1.2,
  stoneTime:1.1,ritualRatio:.3,ritualHeal:135,drainHeal:9,
} as const
export const hauntAttacks={
  thread:{windup:.85,duration:3.35,damage:18},
  walker:{windup:.8,duration:3.2,damage:11},
  gaze:{windup:1.05,duration:2.15,damage:16},
  night:{windup:1.2,duration:3.1,damage:7},
  wisps:{windup:.95,duration:4,damage:9},
  leech:{windup:.85,duration:3.25,damage:5},
  ritual:{windup:1,duration:4.2,damage:0},
} as const

type Effects={
  emit:(s:Battle,p:Player,event:BattleEvent,b?:Boss)=>void
  hurt:(s:Battle,p:Player,damage:number,b:Boss)=>void
  reflect:(s:Battle,p:Player,b:Boss,damage:number,stagger:number)=>void
  pose:<T extends Player|Boss>(who:T,action:T['action'],duration?:number)=>void
}
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)
const actor=(s:Battle,seat:Seat)=>seat?s.partner:s.player
const other=(seat:Seat):Seat=>seat?0:1
const angle=(a:Point,b:Point)=>Math.atan2(b.x-a.x,b.z-a.z)
function approach(a:Point,to:Point,d:number) {
  const f=Math.min(1,d/Math.max(.0001,gap(a,to)))
  a.x+=(to.x-a.x)*f
  a.z+=(to.z-a.z)*f
}
export function ritualDue(s:Battle) {
  return !s.stilts!.sacrificed && s.boss.hp<=s.boss.maxHp*HAUNT.ritualRatio
}

// 每种起手有不同的后招。优先轮到还没亮过的招，模型的建议也要经过最近两招的限制。
const moves=stiltMoves.flatMap(move=>[move,pairs[move]])
// 预选与实际起手共用首轮展示、最近两招的限制。刚好只剩后招时交给本地轮换。
function available(seen:HauntMove[],move:HauntMove) {
  return !seen.slice(-2).includes(move) && (!seen.includes(move) || moves.every(m=>seen.includes(m)))
}
export function hauntOptions(seen:HauntMove[]) {
  const options=stiltMoves.flatMap((move,id)=>available(seen,move)?[id]:[])
  const last=seen.at(-1)
  if(options.length===1 && last && last in pairs && available(seen,pairs[last as keyof typeof pairs])) {
    options.push(KEEP_FOLLOW)
  }
  return options
}
function selectHaunt(s:Battle):HauntMove {
  const h=s.stilts!,last=h.seen.at(-1)
  delete h.response
  // 血祭优先，不消耗已经排好的下一次常规选招。点灯换轮时仍清空旧建议。
  if(ritualDue(s))return 'ritual'
  const choice=h.tactic
  delete h.tactic
  const fresh=(m:HauntMove)=>!h.seen.slice(-2).includes(m)
  const first=moves.find(m=>!h.seen.includes(m))
  if(choice!==undefined) {
    const requested=stiltMoves[choice]
    if(available(h.seen,requested)) {
      h.executing=choice
      return requested
    }
  }
  if(last && last in pairs) {
    const follow=pairs[last as keyof typeof pairs]
    if(available(h.seen,follow))return follow
  }
  // 只改自由起手，保留血祭、模型选招、既定后招和首轮每招都登场的约束。
  const read=habit(s)
  if(read && last && choice===undefined && (h.marked===0 || read==='paired')) {
    const move=read==='still'?'gaze':read==='running'?'thread':'wisps'
    if(available(h.seen,move)) {
      h.response=read
      return move
    }
  }
  return first ?? h.seen.find(m=>m!=='ritual' && fresh(m))!
}

export function beginHaunt(s:Battle,fx:Effects) {
  const h=s.stilts!,b=s.boss
  const move=selectHaunt(s)
  const target=h.marked
  const p=actor(s,target)!,mate=actor(s,other(target))
  const c:HauntCast={move,target,hits:0,goal:0,origin:{x:b.x,z:b.z}}
  if(move==='thread'||move==='leech')c.goal=2
  if(move==='gaze')c.goal=HAUNT.stoneTime
  if(move==='walker')c.walker={...h.body,yaw:angle(h.body,mate??p)}
  if(move==='ritual'){
    h.sacrificed=true
    c.goal=p.hp && mate?.hp?4:2
  }
  if(move==='wisps'){
    c.goal=3
    c.fires=Array.from({length:3},(_,i)=>{
      const seat=i===1 && mate?.hp?other(target):target
      const a=angle({x:0,z:0},p)+Math.PI*(.69+.62*i)
      return {id:i,seat,x:Math.sin(a)*9.6,z:Math.cos(a)*9.6}
    })
  }
  h.cast=c
  h.seen=[...h.seen.filter(m=>m!==move),move]
  // 血祭是额外的残血反击，不挤掉首次登场的鬼火与寄生。
  if(move!=='ritual' || h.seen.length===7)h.casts++
  b.attacks++
  b.yaw=angle(b,p)
  fx.pose(b,'windup',hauntAttacks[move].windup)
  fx.emit(s,p,{type:'hauntCast',hauntMove:move,target:'boss',x:b.x,z:b.z},b)
}

export function boundByThread(s:Battle,p:Player) {
  const c=s.stilts?.cast
  return c?.move==='thread' && s.boss.action==='pounce' && actor(s,c.target)===p
}

// 仅更改主动普攻的瞄准点，法阵、在途弹体、灵宠和毒伤都无法代替猎人解咒。
export function hauntFocus(s:Battle,p:Player) {
  const c=s.stilts?.cast
  if(!c || s.boss.action!=='pounce')return
  if(c.move==='ritual')return s.stilts!.body
  if(c.move!=='thread')return
  const trapped=actor(s,c.target)
  if(trapped!==p || !actor(s,other(c.target))?.hp)return trapped
}

export function hitHaunt(s:Battle,p:Player,point:Point,fx:Effects) {
  const c=s.stilts!.cast!
  const range=KITS[p.job].range
  if(gap(p,point)>range) {
    fx.emit(s,p,{type:'range',target:'player',amount:range})
    return
  }
  if(c.hits>=c.goal)return
  c.hits++
  fx.emit(s,p,{type:'hauntHit',target:'boss',hauntMove:c.move,amount:c.hits,x:point.x,z:point.z},s.boss)
}

// 面朝场外奔跑即背对飞头。灯架只有在线段中间才遮挡视线。
export function seesGaze(s:Battle,p:Player) {
  const b=s.boss,lamp=s.stilts!.lamp
  const dx=b.x-p.x,dz=b.z-p.z
  if(dx*Math.sin(p.yaw)+dz*Math.cos(p.yaw)<=0)return false
  const t=((lamp.x-p.x)*dx+(lamp.z-p.z)*dz)/Math.max(.001,dx*dx+dz*dz)
  return !(t>=0 && t<=1 && Math.hypot(lamp.x-p.x-t*dx,lamp.z-p.z-t*dz)<=.8)
}

function drain(s:Battle,p:Player,c:HauntCast,amount:number,fx:Effects) {
  const b=s.boss
  const heal=Math.min(b.maxHp-b.hp,amount)
  if(heal<=0)return
  b.hp+=heal
  // 本轮原有伤害上限仍有效。恢复的血量留到下一次合体再打。
  s.stilts!.hpFloor+=heal
  fx.emit(s,p,{type:'hauntHeal',target:'boss',hauntMove:c.move,amount:heal},b)
}

function chaseFires(s:Battle,c:HauntCast,dt:number,fx:Effects){
  const b=s.boss,h=s.stilts!
  c.fires=c.fires!.filter(f=>{
    if(!actor(s,f.seat)?.hp)f.seat=other(f.seat)
    const p=actor(s,f.seat)
    if(!p?.hp || s.status!=='playing')return false
    approach(f,p,(3.8+f.id*.42)*dt)
    if(gap(f,b)<=HAUNT.reflectRadius || gap(f,h.body)<=HAUNT.reflectRadius) {
      c.hits++
      fx.emit(s,p,{type:'hauntHit',target:'boss',hauntMove:c.move,amount:c.hits,x:f.x,z:f.z},b)
      fx.reflect(s,p,b,64,0)
      return false
    }
    if(gap(f,p)>HAUNT.fireRadius)return true
    if(p.action==='dodge')fx.emit(s,p,{type:'evade',target:'player'},b)
    else {
      c.hurt=true
      fx.hurt(s,p,hauntAttacks.wisps.damage,b)
    }
    return false
  })
}

// 由战斗时钟推进，所有计数和移动实体都在快照中。回放和恢复不依赖渲染帧率。
export function stepHaunt(s:Battle,dt:number,fx:Effects) {
  const h=s.stilts!,b=s.boss,c=h.cast!
  const p=actor(s,c.target)!,mate=actor(s,other(c.target))
  const move=c.move,spec=hauntAttacks[move]
  const end=(success:boolean)=>{
    fx.emit(s,p,{type:success?'hauntBreak':'hauntFail',hauntMove:move,target:'boss',x:b.x,z:b.z},b)
    delete h.cast
    delete h.executing
    fx.pose(b,'recover',.36)
  }
  if(!p.hp && (move==='thread' || move==='leech' || move==='gaze'))return end(false)
  if(b.action==='windup'){
    if(move==='ritual')approach(b,h.body,gap(b,h.body)*dt/Math.max(dt,b.duration*(1-b.progress)+dt))
    else if(move==='leech')approach(b,p,dt*14)
    else b.yaw=angle(b,p)
    if(b.progress<1)return
    if(move==='ritual')Object.assign(b,h.body)
    if(move==='leech') {
      p.dodgeCd=0
      c.dodging=p.action==='dodge'
    }
    fx.pose(b,'pounce',spec.duration)
    return
  }
  const age=b.progress*b.duration,done=b.progress>=1
  const pulse=(start:number,period:number)=>{
    if(age+1e-9<(c.pulse??start))return false
    c.pulse=(c.pulse??start)+period
    return true
  }
  const hit=(victim:Player)=>{
    if(!victim.hp || s.status!=='playing')return
    if(victim.action==='dodge')return fx.emit(s,victim,{type:'evade',target:'player'},b)
    c.hurt=true
    fx.hurt(s,victim,spec.damage,b)
  }
  switch(move) {
    case 'thread':
      if(c.hits>=c.goal)return end(true)
      if(done)hit(p)
      break
    case 'leech': {
      b.x=p.x
      b.z=p.z
      const dodging=p.action==='dodge'
      if(dodging && !c.dodging && ++c.hits>=c.goal)return end(true)
      c.dodging=dodging
      if(pulse(.58,.76)) {
        const before=p.hp
        hit(p)
        if(p.hp<before && s.status==='playing')drain(s,p,c,HAUNT.drainHeal,fx)
      }
      break
    }
    case 'gaze':
      b.yaw=angle(b,p)
      if(seesGaze(s,p) && p.action!=='dodge')c.hits=Math.min(c.goal,c.hits+dt)
      if(c.hits+1e-9>=c.goal){
        hit(p)
        if(p.hp){
          fx.pose(p,'hurt',1.25)
          p.stoneUntil=s.time+1.25
        }
        if(s.status==='playing')end(false)
        return
      }
      break
    case 'night': {
      const theta=b.progress*2*Math.PI
      b.x=c.origin.x*Math.cos(theta)-c.origin.z*Math.sin(theta)
      b.z=c.origin.z*Math.cos(theta)+c.origin.x*Math.sin(theta)
      b.yaw=angle(b,p)
      if(pulse(.75,.75))for(const who of [p,mate])if(who && gap(who,h.lamp)>HAUNT.lightRadius)hit(who)
      break
    }
    case 'walker': {
      const w=c.walker!,victim=mate?.hp?mate:p
      const remaining=b.duration-age
      const home=remaining<.45
      const goal=home?h.body:victim
      w.yaw=angle(w,goal)
      approach(w,goal,home?gap(w,goal)*dt/(remaining+dt):dt*4.1)
      b.yaw=angle(b,p)
      approach(b,p,dt*(b.enraged?5.6:4.9))
      if(!home && pulse(.9,1)) {
        if(gap(p,b)<=HAUNT.headRadius)hit(p)
        if(victim!==p && gap(victim,w)<=HAUNT.walkerRadius)hit(victim)
        else if(victim===p && gap(p,b)>HAUNT.headRadius && gap(p,w)<=HAUNT.walkerRadius)hit(p)
      }
      break
    }
    case 'wisps':
      chaseFires(s,c,dt,fx)
      if(!c.fires!.length && s.status==='playing')return end(!c.hurt)
      break
    case 'ritual':
      if(!mate?.hp || !p.hp)c.goal=2
      if(c.hits>=c.goal)return end(true)
      if(done)drain(s,p,c,HAUNT.ritualHeal,fx)
      break
  }
  if(s.status==='playing' && done)end(!c.hurt && move!=='ritual' && move!=='leech')
}
