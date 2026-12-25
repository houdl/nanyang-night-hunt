import type { AllyTactic, Battle, BattleInput, Boss, Player } from './combat.ts'
import { KITS } from './roles.ts'
import { habit, type Habit } from './movement.ts'
import { dragonChoices, type dragonNames } from './bossTactics.ts'

export const LAKE = {
  bossHp:2340,diveRatio:.7,rageRatio:.4,finishRatio:.1,
  sectors:12,innerRadius:7.4,minRadius:6.4,shrinkTime:15,floodTime:1,floodDamage:8,
  waveHalf:.65,gapHalf:1.9,linkDistance:7,mirrorReach:3.2,
  breathHalf:.27,vortexRadius:2.5,pullRadius:8.5,pulse:.65,
} as const

export const dragonAttacks = {
  wave:{windup:1.55,release:3,damage:16},
  breath:{windup:1.3,release:2.6,damage:7},
  storm:{windup:2.6,release:.8,damage:19},
  vortex:{windup:1.1,release:3,damage:6},
  coil:{windup:5,release:.8,damage:22},
  mirror:{windup:5,release:.8,damage:18},
  doom:{windup:5,release:.8,damage:40},
} as const

type Point = {x:number,z:number}
type Seat = 0|1
export type DragonMove = keyof typeof dragonNames
export type LakeState = {
  phase:'hunt'|'dive'|'rage'|'finish'
  cycle:number,broken:number[],radius:number,cracking?:number
  ready:[boolean,boolean]
  combined?:boolean
  move?:DragonMove,origin?:Point,gapX?:number,sweep?:number,startYaw?:number
  response?:Habit
  shades?:Point[],coilAngle?:number,goal?:number,meter?:number,success?:boolean
  contributed?:[boolean,boolean]
  // 同一波的四个受击冷却随房间冻结，按主人、搭档、主人灵宠、搭档灵宠排列。
  nextHit?:number[]
  sequence:number,combo?:1|2,follow?:DragonMove
  seen:DragonMove[]
  tactic?:0|1|2,executing?:0|1|2
  intel?:{gap:number,pairGap:number,heals:number,petHits:number}
}

export function lakeOpening(radius:number):LakeState {
  return {phase:'hunt',cycle:1,broken:[],radius,sequence:0,ready:[false,false],seen:[]}
}

export function canLakeInteract(state:Battle,p:Player):boolean {
  return state.lake?.phase==='finish' && state.status==='playing' && p.hp>0 &&
    (p===state.player || p===state.partner) && !state.lake.ready[p===state.player?0:1]
}

const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)
const step=Math.PI*2/LAKE.sectors
const paired=(s:Battle)=>!!(s.player.hp && s.partner?.hp)

export function lakeSector(p:Point) {
  return (Math.floor(Math.atan2(p.z,p.x)/step+1e-10)+LAKE.sectors)%LAKE.sectors
}
export function lakeUnsafe(state:Battle,p:Point):boolean {
  const h=state.lake
  if(!h)return false
  const r=Math.hypot(p.x,p.z)
  return r>h.radius || (r>LAKE.innerRadius && h.broken.includes(lakeSector(p)))
}

// 分身时自动瞄准只选身边最近的龙影。灵宠、毒伤和已有法阵不能代替玩家识别倒影。
export function dragonHidden(state:Battle):boolean {
  return state.lake?.move==='mirror' && state.boss.action==='windup'
}
export function mirrorTarget(s:Battle,p:Point):Point {
  let best:Point=s.boss
  if(dragonHidden(s))for(const shade of s.lake!.shades??[])if(gap(p,shade)<gap(p,best))best=shade
  return best
}
export function mirrorStrike(s:Battle,p:Point):boolean {
  // 显形前，搭档上一步已经起手的攻击也不能代替领队识破分身。
  if(s.teamwork && p===s.partner && dragonHidden(s))return false
  return gap(s.boss,p)<=LAKE.mirrorReach && mirrorTarget(s,p)===s.boss
}

// 可视化、伤害判定、自动走位均从同一份快照计算位置。所有角度均为弧度。
export function waveZ(b:Boss) {
  return -12.5+(b.action==='pounce'?b.progress*25:0)
}
export function coilRadius(s:Battle) {
  const start=Math.min(9,s.lake!.radius-.4)
  return start+(3-start)*(s.boss.action==='windup'?s.boss.progress:1)
}
export function breathOffset(b:Boss,p:Point) {
  const a=Math.atan2(p.x-b.x,p.z-b.z)-b.yaw
  return Math.atan2(Math.sin(a),Math.cos(a))
}

export function lakeDanger(state:Battle,p:Point):boolean {
  const {lake:h,boss:b}=state
  if(!h || h.success || (b.action!=='windup' && b.action!=='pounce'))return false
  const target={x:b.targetX,z:b.targetZ}
  const casting=b.action==='windup'
  switch(h.move) {
    case 'wave':return Math.abs(p.x-h.gapX!)>LAKE.gapHalf && (casting || Math.abs(p.z-waveZ(b))<=LAKE.waveHalf)
    case 'breath':return Math.abs(breathOffset(b,p))<=LAKE.breathHalf
    case 'storm':return casting && paired(state) && gap(state.player,state.partner!)<LAKE.linkDistance
    case 'vortex':return gap(p,target)<=LAKE.vortexRadius
    case 'coil':return casting && Math.hypot(p.x,p.z)>coilRadius(state)
    case 'mirror':case 'doom':return casting
    default:return false
  }
}

export function clearDragonAttack(h:LakeState,reset=false) {
  for(const key of ['move','origin','cracking','shades','gapX','sweep','startYaw','goal','meter',
    'contributed','coilAngle','success','nextHit'] as const)delete h[key]
  if(reset) {
    h.sequence=0
    delete h.tactic
    delete h.follow
  }
  if(!h.follow) {
    delete h.combo
    delete h.executing
  }
  if(h.tactic===undefined && h.executing===undefined)delete h.intel
}

// 药师施法和远程持续拉开距离容易吸引追击，其余情况交替压制两名猎人。
export function dragonSeat(state:Battle):Seat {
  const {player:p,partner:q,boss:b}=state
  if(!p.hp)return 1
  if(!q?.hp)return 0
  const priority=(a:Player)=>{
    if(a.job==='healer' && (a.action==='castQ' || a.action==='castE' || a.counterCd>7.5))return 2
    return gap(a,b)>6.5 ? 1 : 0
  }
  const diff=priority(q)-priority(p)
  if(diff!==0)return diff>0 ? 1 : 0
  return b.attacks%2===1 ? 1 : 0
}

const dragonAllowed=(s:Battle,m:DragonMove)=>m!=='storm' || paired(s) && gap(s.player,s.partner!)<LAKE.linkDistance
// 追击不能被改写，也不能紧接着再选同一招。实际起手时仍按当帧间距复核。
export function dragonOptions(s:Battle) {
  const h=s.lake!
  return dragonChoices.flatMap((move,id)=>
    move!==h.follow && !h.seen.slice(-2).includes(move) && dragonAllowed(s,move)?[id]:[])
}

// 保留每阶段首招。后续按最近两招去重，模型可选择起手，但不能覆盖技能限制和已经排好的追击。
function nextDragonMove(s:Battle):DragonMove {
  const h=s.lake!
  delete h.response
  const index=h.sequence++
  if(!index && h.phase!=='finish')return h.phase==='hunt'?'wave':h.phase==='dive'?'coil':'doom'
  if(h.phase==='dive' && index===1)return 'mirror'
  const allowed=(m:DragonMove)=>dragonAllowed(s,m)
  const pending=h.follow
  if(pending) {
    delete h.follow
    h.combo=2
    if(allowed(pending))return pending
    // 雷链排队期间搭档可能已倒地或分散。重新挑选合法追击，不替换已亮出的预警。
  }
  const fresh=(m:DragonMove)=>allowed(m) && !h.seen.slice(-2).includes(m)
  const choices:DragonMove[]=h.phase==='hunt' ? ['breath','storm','vortex','wave'] :
    h.phase==='dive' ? ['vortex','storm','breath','wave','coil','mirror'] :
      ['storm','breath','vortex','wave','mirror','coil','doom']
  const order=(m:DragonMove)=>h.seen.indexOf(m)
  // 未展示过的招式优先。之后优先取最长时间没有出现的技能。
  choices.sort((a,b)=>order(a)-order(b))
  const first=choices.find(fresh)??choices.find(m=>allowed(m) && m!==h.seen.at(-1))!
  if(pending)return first
  let opener=first
  if(h.tactic!==undefined) {
    const move=dragonChoices[h.tactic]
    if(fresh(move)) {
      h.executing=h.tactic
      opener=move
    } else delete h.intel
    delete h.tactic
  } else {
    const read=habit(s)
    if(read && (read==='paired' || dragonSeat(s)===0)) {
      const move=read==='paired'?'storm':read==='still'?'vortex':'breath'
      if(fresh(move)) {
        opener=move
        h.response=read
      }
    }
  }
  const follow=choices.find(m=>m!==opener && allowed(m) && m!==h.seen.at(-1))
  if(follow) {
    h.combo=1
    h.follow=follow
  }
  return opener
}

function crack(h:LakeState,target:Point) {
  const at=lakeSector(target)
  for(let offset=0;offset<LAKE.sectors;offset++) {
    const delta=Math.ceil(offset/2)*(offset%2?1:-1)
    const id=(at+delta+LAKE.sectors)%LAKE.sectors
    if(!h.broken.includes(id))return id
  }
}

export function trackDragonCast(s:Battle,arenaRadius:number) {
  const h=s.lake!,b=s.boss
  if(h.move==='breath') {
    b.yaw=h.startYaw!+(b.action==='pounce'?b.progress*h.sweep!:0)
    const x=Math.sin(b.yaw),z=Math.cos(b.yaw),dot=b.x*x+b.z*z
    const edge=Math.sqrt(dot*dot+arenaRadius*arenaRadius-b.x*b.x-b.z*b.z)-dot
    b.targetX=b.x+edge*x
    b.targetZ=b.z+edge*z
  } else if(h.move==='coil' && b.action==='windup') {
    const r=coilRadius(s)
    b.x=Math.cos(h.coilAngle!)*r
    b.z=Math.sin(h.coilAngle!)*r
  }
}

export function dragonGoal(s:Battle) {
  const move=s.lake?.move
  if(move==='mirror')return 1
  if(move==='coil')return paired(s)?86:40
  if(move==='doom')return paired(s)?120:55
}

export function aimDragon(state:Battle,arenaRadius:number) {
  const h=state.lake!,b=state.boss
  const seat=dragonSeat(state)
  const target=seat===0?state.player:state.partner!
  const move=h.move=nextDragonMove(state)
  h.seen=[...h.seen.filter(m=>m!==move),move]
  b.attacks++
  b.targetSeat=seat
  b.yaw=Math.atan2(target.x-b.x,target.z-b.z)
  b.targetX=target.x
  b.targetZ=target.z
  h.origin={x:b.x,z:b.z}
  if(move==='wave') {
    // 让缺口离开被盯上的一侧，保留足够路程供场边玩家抵达。
    h.gapX=target.x>0?-2.6:2.6
  } else if(move==='breath') {
    h.sweep=(target.x>b.x?1:-1)*2.55
    h.startYaw=b.yaw-h.sweep*.45
  } else if(move==='coil') {
    h.coilAngle=Math.atan2(target.z,target.x)
    h.cracking=crack(h,target)
  } else if(move==='mirror') {
    // 用战斗时刻与锁定位置打散真身席位，重连与回放无需同步随机源。
    const copies=[{x:-5.2,z:-1.5},{x:0,z:-2.4},{x:5.2,z:-1.5}]
    // 优先显形在两人近身范围外，避免上一轮的连击刚好命中，三龙还没出现就消失。
    const available=copies.filter(point=>[state.player,state.partner].every(p=>!p?.hp || gap(p,point)>LAKE.mirrorReach+.45))
    const pool=available.length?available:copies
    const slot=Math.abs(Math.round(state.time*60+target.x*7+target.z*13))%pool.length
    Object.assign(b,copies.splice(copies.indexOf(pool[slot]),1)[0])
    h.shades=copies
    state.shots.length=0
  } else if(move==='doom') {
    h.cracking=crack(h,target)
    h.contributed=[false,false]
    // 投影永远落在可到达的内圈，近战也能参与打断。
    const scale=Math.min(1,3.5/Math.max(.01,Math.hypot(b.x,b.z)))
    b.x*=scale
    b.z*=scale
  }
  const goal=dragonGoal(state)
  if(goal) {
    h.goal=goal
    h.meter=0
  }
  if(move==='wave'||move==='breath'||move==='vortex')h.nextHit=[0,0,0,0]
  trackDragonCast(state,arenaRadius)
  return target
}

// AI 只提交普通的移动、闪避和职业输入。先执行队伍机制，再考虑模型指派的游走、集火或支援。
export function lakeAlly(state:Battle,seat:Seat,p:Player,keys:BattleInput,tactic?:AllyTactic) {
  const h=state.lake!,b=state.boss
  const kit=KITS[p.job],mate=seat===0?state.partner:state.player
  const q=!p.counterCd && p.energy>=kit.qCost,e=!p.dashCd && p.energy>=kit.eCost
  const ready=p.action==='run' || p.action==='idle' || p.action==='attack' || p.progress===1
  const use=(choice:0|1|2)=>{
    if(tactic?.choice===choice)tactic.active=true
    return keys
  }
  const walk=(to:Point)=>{
    const d=Math.max(.1,gap(to,p))
    keys.x=(to.x-p.x)/d
    keys.z=(to.z-p.z)/d
  }
  // 合击由玩家选择。没人发起时，搭档照常躲招、输出和治疗。
  if(h.ready[1-seat] && mate?.hp && canLakeInteract(state,p)) {
    keys.interact=true
    return keys
  }
  const range=gap(p,b)
  const goal=b.action==='windup' && !!h.goal
  const mirror=dragonHidden(state)
  const rangeLimit=mirror?Math.min(kit.range,LAKE.mirrorReach):kit.range
  const attack=()=>{keys.attack=range<=rangeLimit && (!mirror || mirrorStrike(state,p))}
  const towardCenter=Math.hypot(p.x,p.z)>h.radius-.3 || lakeUnsafe(state,p)
  // 本地搭档留在安全区，玩家负责辨认倒影。双人房托管仍按原时机行动。
  if(mirror && state.teamwork && seat===1) {
    if(towardCenter)walk({x:0,z:0})
    return keys
  }
  if(mirror && b.progress*b.duration<1.32)return keys
  if(h.move==='storm' && b.action==='windup' && mate?.hp) {
    if(b.progress*b.duration<.42)return keys
    // 在安全圈里找最接近的分离点，靠墙时也不会把队友推入水中。
    let best=Infinity
    for(let i=0;i<24;i++) {
      const a=i*Math.PI/12
      const to={x:mate.x+Math.cos(a)*(LAKE.linkDistance+.5),z:mate.z+Math.sin(a)*(LAKE.linkDistance+.5)}
      const r=Math.hypot(to.x,to.z)
      if(r>h.radius-.25 || lakeUnsafe(state,to))continue
      const cost=gap(p,to)+r*.25
      if(cost<best){walk(to);best=cost}
    }
    if(!Number.isFinite(best))walk({x:-mate.x,z:-mate.z})
    if(ready && gap(p,mate)<3 && !p.dodgeCd)keys.dodge=true
    return use(0)
  }
  if(h.move==='wave' && p.z>=waveZ(b)-LAKE.waveHalf) {
    const x=h.gapX!+(p.x<h.gapX!?-.75:.75)
    if(Math.abs(p.x-h.gapX!)>LAKE.gapHalf-.28) {
      walk({x,z:Math.max(-3,Math.min(3,p.z))})
      return use(0)
    }
    if(!towardCenter) {
      walk({x,z:Math.max(-4,Math.min(4,b.z))})
      attack()
      return use(0)
    }
  }
  if(towardCenter) {
    walk({x:0,z:0})
    return use(0)
  }
  if(h.move==='vortex') {
    const center={x:b.targetX,z:b.targetZ}
    if(gap(center,p)<LAKE.vortexRadius+1.23) {
      let best=-Infinity
      for(let i=0;i<12;i++) {
        const to={x:p.x+Math.cos(i*step)*2,z:p.z+Math.sin(i*step)*2}
        if(lakeUnsafe(state,to))continue
        const score=gap(center,to)-.16*gap(b,to)
        if(score>best){walk(to);best=score}
      }
      if(ready && gap(center,p)<1.2 && !p.dodgeCd)keys.dodge=true
      else if(gap(center,p)>LAKE.vortexRadius)attack()
      return use(0)
    }
  }
  if(h.move==='breath' && !h.success) {
    const sign=Math.sign(h.sweep!)
    const ahead=sign*breathOffset(b,p)
    const remaining=Math.abs(h.sweep!)*(b.action==='windup'?1:1-b.progress)
    if(ahead>-.5 && ahead<remaining+.38) {
      // 迎着扫射方向穿过去，比顺着火焰跑更快脱离火线。
      const a=Math.atan2(p.x-b.x,p.z-b.z)-sign*.86
      const r=Math.min(4.5,Math.max(2,range))
      walk({x:b.x+Math.sin(a)*r,z:b.z+Math.cos(a)*r})
      if(p.job==='ranger' && q && ready && b.action==='windup')keys.counter=true
      else if(ready && b.action==='pounce' && ahead<.57 && !p.dodgeCd)keys.dodge=true
      return use(0)
    }
  }
  const support=!goal && tactic?.choice===2 && !!mate?.hp
  const closeMate=mate?.hp && gap(mate,p)<=4.6
  const casting=ready && !mirror
  if(p.job==='healer' && casting && !goal) {
    if(q && (p.hp<78 || closeMate && mate.hp<(support?96:78)))keys.counter=true
    else if(e && !p.shield && (support || b.action==='windup'))keys.dash=true
    if(keys.counter || keys.dash)return use(2)
  }
  if(support && mate && !closeMate && gap(mate,b)<kit.range && range<kit.range) {
    walk(mate)
    attack()
    return use(2)
  }
  if(range>rangeLimit-(tactic?.choice===1?1.15:.5) || mirror && !mirrorStrike(state,p))walk(b)
  if(tactic?.choice===0 && range>.05 && range<kit.range-.6 && b.action==='chase') {
    const dir=seat===0?1:-1
    keys.x=dir*(p.z-b.z)/range
    keys.z=dir*(b.x-p.x)/range
    attack()
    return use(0)
  }
  if(casting && e && range<=7.5 && (
    p.job==='pendekar' && range<7 || p.job==='ranger' && !b.mark || p.job==='bomoh'
  ))keys.dash=true
  else if(casting && q && p.job==='bomoh' && !goal && range<=7.5)keys.counter=true
  else attack()
  return use(1)
}
