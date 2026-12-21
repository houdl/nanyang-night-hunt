import type { Profession } from './character'
import type { Battle, BattleEvent, Boss, Player } from './combat'
import { isMinyak } from './pursuit.ts'

type Kit = {
  attack:string, q:string, e:string, range:number
  qCd:number, eCd:number, qCost:number, eCost:number
}
export const KITS: Record<Profession,Kit> = {
  pendekar: {attack:'连斩', q:'回锋', e:'踏影', range:2.45, qCd:3, eCd:3.5, qCost:20, eCost:30},
  bomoh:    {attack:'火符', q:'缚阵', e:'引雷', range:6, qCd:6, eCd:5, qCost:20, eCost:30},
  ranger:   {attack:'吹箭', q:'藤网', e:'追踪箭', range:7, qCd:6, eCd:7, qCost:20, eCost:25},
  healer:   {attack:'草药弹', q:'回春雾', e:'叶盾', range:5, qCd:10, eCd:12, qCost:25, eCost:30},
}
export const RUN_SPEED=5.8
export const CHARGE = {release:.66, radius:2.65, duration:.72} as const
const shadeRange=6.5
const companions: Record<Profession,Profession> = {
  pendekar:'healer', healer:'pendekar', bomoh:'ranger', ranger:'bomoh',
}
export const companionFor = (job:Profession) => companions[job]

type Seat = 0 | 1
type Point = {x:number,z:number}
type ShotKind = 'dart' | 'fire' | 'herb' | 'seeker'
type FieldKind = 'bind' | 'thunder' | 'net' | 'mist' | 'venom'
export type Ability = ShotKind | FieldKind | 'shield' | 'poison'
type Owned = Point & { id:number, seat:Seat, duration:number }
export type Shot = Owned & {
  kind:ShotKind, fromX:number, fromZ:number, progress:number, combo:number,
  bossId:Seat, shadeId?:number, charged?:boolean
}
export type Field = Owned & {
  kind:FieldKind, radius:number, remaining:number, pulse:number
}
type Effects = {
  dragonHidden:(s:Battle)=>boolean
  mirrorStrike:(s:Battle,p:Player)=>boolean
  mirrorTarget:(s:Battle,p:Player)=>Point
  emit:(s:Battle, p:Player, event:BattleEvent, b?:Boss)=>void
  hurt:(s:Battle, p:Player, b:Boss, damage:number, stagger:number, ability:Ability)=>void
  shatter:(s:Battle, p:Player, radius:number, center:Point)=>boolean
}

const attacks = {
  bomoh:  {kind:'fire', duration:.48, damage:[10,11,23], stagger:5},
  ranger: {kind:'dart', duration:.32, damage:[6,7,8], stagger:3},
  healer: {kind:'herb', duration:.5, damage:[9,10,10], stagger:4},
} as const
export const rangedDuration = (job:Exclude<Profession,'pendekar'>) => attacks[job].duration
const fields = {
  bind:    {radius:3.6, duration:3, interval:.75},
  thunder: {radius:3.35, duration:.75, interval:0},
  net:     {radius:1.85, duration:4.5, interval:0},
  mist:    {radius:4.6, duration:4, interval:1, heal:6},
  venom:   {radius:2.3, duration:3, interval:1},
}
const gap = (a:Point,b:Point) => Math.hypot(a.x-b.x,a.z-b.z)
const seatOf = (s:Battle,p:Player):Seat => p===s.player ? 0 : 1
const owner = (s:Battle,seat:Seat) => seat===1 ? s.partner! : s.player
const spendTime = (left:number,dt:number) => left-dt<1e-9 ? 0 : left-dt

// 普攻先锁定存活幻影，若它在飞行途中被队友击破，弹体会自行消散。
function nearestShade(s:Battle,p:Player) {
  let nearest, best=Infinity
  for(const shade of s.shades) {
    const d=gap(shade,p)
    if(shade.action!=='dead' && d<best){ best=d; nearest=shade }
  }
  return nearest
}

export function cast(s:Battle,p:Player,b:Boss,fx:Effects) {
  if(p.job==='pendekar') return
  const job=p.job, seat=seatOf(s,p)
  const signal = (ability:Ability, at:Point) => fx.emit(s,p,{
    type:'ability', ability, x:at.x, z:at.z, target:'player',
  },b)
  const basic=p.action==='attack'
  const targeted=basic || job==='bomoh' || (job==='ranger' && p.action==='castE')
  if(targeted && s.lake && fx.dragonHidden(s) && !fx.mirrorStrike(s,p)) {
    const focus=fx.mirrorTarget(s,p)
    fx.emit(s,p,{type:'block',target:'boss',x:focus.x,z:focus.z},b)
    return
  }
  if(basic || (job==='ranger' && p.action==='castE')) {
    const shade=basic ? nearestShade(s,p) : undefined
    const target=shade ?? b, distance=gap(target,p)
    if(basic && distance>(shade ? Math.max(shadeRange,KITS[job].range) : KITS[job].range)) return
    const kind=basic ? attacks[job].kind : 'seeker'
    p.yaw=Math.atan2(target.x-p.x,target.z-p.z)
    const shot:Shot={
      kind, id:s.nextId++, seat, x:p.x, z:p.z, fromX:p.x, fromZ:p.z, progress:0,
      duration:Math.max(.12,Math.min(.29,distance/(kind==='dart'?37:26))),
      combo:p.combo, bossId:b===s.twin ? 1 : 0,
    }
    if(shade) shot.shadeId=shade.id
    if(p.charged && basic) shot.charged=true
    s.shots.push(shot)
    signal(kind,p)
    return
  }
  const q=p.action==='castQ'
  if(job==='healer' && !q) {
    for(const ally of [s.player,s.partner]) {
      if(!ally?.hp || gap(p,ally)>7.5) continue
      ally.shield=28
      ally.shieldTime=5
    }
    signal('shield',p)
    return
  }
  const kind = job==='healer' ? 'mist' : job==='ranger' ? 'net' : q ? 'bind' : 'thunder'
  const {duration,radius}=fields[kind]
  // 藤网铺在身前，直线拦截即将到来的突进。雷阵瞄准施法时的地面位置。
  const ahead=Math.min(2.6,gap(p,b)*.5)
  const at = kind==='mist' ? p : kind==='net'
    ? {x:p.x+ahead*Math.sin(p.yaw),z:p.z+ahead*Math.cos(p.yaw)} : b
  s.fields.push({kind, id:s.nextId++, seat, x:at.x, z:at.z, duration, radius, remaining:duration, pulse:0})
  signal(kind,at)
}

// 穿盾距离以发射点为准。格挡发生在命中前，挡下的弹体不回能、不施加标记或毒伤。
function blocked(s:Battle,p:Player,b:Boss,shot:Shot,fx:Effects) {
  const decoy=s.lake && fx.dragonHidden(s) && !fx.mirrorStrike(s,p)
  const guarded=b.ward && Math.hypot(shot.fromX-b.x,shot.fromZ-b.z)>KITS.pendekar.range
  if(!decoy && !guarded)return false
  fx.emit(s,p,{type:'block',target:'boss',x:b.x,z:b.z,ability:shot.kind},b)
  return true
}

function hitBasic(s:Battle,p:Player,b:Boss,shot:Shot,fx:Effects) {
  if(p.job==='pendekar') return
  const spec=attacks[p.job]
  const damage=spec.damage[shot.combo-1]
  fx.hurt(s,p,b,damage,spec.stagger,shot.kind)
  if(shot.charged) {
    fx.emit(s,p,{type:'burst',ability:'fire',target:'boss',x:b.x,z:b.z},b)
    const other=b===s.twin ? s.boss : s.twin
    if(other?.hp && gap(b,other)<=CHARGE.radius && !blocked(s,p,other,shot,fx))
      fx.hurt(s,p,other,damage,spec.stagger,'fire')
  } else if(shot.combo===3 && shot.kind==='dart' && b.hp) {
    if(!b.poison) b.poisonTick=1
    b.poison=3
    b.poisonSeat=shot.seat
  } else if(shot.combo===3 && shot.kind==='herb' && s.status==='playing') {
    const {duration,radius}=fields.venom
    s.fields.push({kind:'venom',id:s.nextId++,seat:shot.seat,x:b.x,z:b.z,duration,radius,remaining:duration,pulse:1})
  }
  // 同一只小鬼在短时间内连续挨远射才开盾，失衡与逃跑时仍可追击。
  if(!s.stilts && !s.lake && !isMinyak(s,b) && b.hp && !b.wardCd && b.action!=='stunned' && b.action!=='flee' && b.action!=='escape' &&
     Math.hypot(shot.fromX-b.x,shot.fromZ-b.z)>3.5) {
    b.rangedHits++
    b.hitWindow=2
    if(b.rangedHits>=4) {
      b.ward=1.6
      b.wardCd=7
      b.rangedHits=0
    }
  }
}

function resolveShots(s:Battle,fx:Effects) {
  for(const shot of s.shots) {
    const p=owner(s,shot.seat)
    const boss=shot.bossId===1 ? s.twin! : s.boss
    const target=shot.shadeId===undefined ? boss : s.shades.find(sh=>sh.id===shot.shadeId)
    if(!target || target.action==='dead') { shot.progress=1; continue }
    shot.x=shot.fromX+(target.x-shot.fromX)*shot.progress
    shot.z=shot.fromZ+(target.z-shot.fromZ)*shot.progress
    if(shot.shadeId===undefined && shot.kind!=='seeker' &&
       Math.hypot(shot.x-shot.fromX,shot.z-shot.fromZ)>KITS[p.job].range+1e-9) {
      shot.progress=1
      continue
    }
    if(shot.progress<1) continue
    if(shot.shadeId===undefined && blocked(s,p,boss,shot,fx)) continue
    if(shot.kind==='seeker') {
      fx.hurt(s,p,boss,31,12,'seeker')
      if(boss.hp) boss.mark=5
    } else {
      if(p.hp) p.energy=Math.min(p.maxEnergy,p.energy+6)
      if(shot.shadeId!==undefined) {
        fx.shatter(s,p,.6,target)
      } else hitBasic(s,p,boss,shot,fx)
    }
    if(s.status!=='playing') return
  }
  if(s.shots.length) s.shots=s.shots.filter(shot=>shot.progress<1)
}

function tickField(s:Battle,f:Field,enemies:Boss[],fx:Effects) {
  const caster=owner(s,f.seat)
  const inside=(p:Point)=>gap(f,p)<=f.radius
  if(f.kind==='mist') {
    for(const p of [s.player,s.partner]) {
      if(!p?.hp) continue
      if(p.hp<p.maxHp && inside(p)) {
        const amount=Math.min(fields.mist.heal,p.maxHp-p.hp)
        p.hp+=amount
        fx.emit(s,p,{type:'heal', target:'player', amount, x:p.x,z:p.z})
      }
      const pet=p.petLife
      if(!pet || pet.hp<=0 || pet.action==='down' || pet.hp>=pet.maxHp || !inside(pet)) continue
      const amount=Math.min(fields.mist.heal,pet.maxHp-pet.hp)
      pet.hp+=amount
      pet.healAt=s.time
      fx.emit(s,p,{type:'petHeal',target:'pet',amount,x:pet.x,z:pet.z})
    }
    return
  }
  if(f.kind==='thunder') {
    fx.emit(s,caster,{type:'bolt', target:'boss', x:f.x,z:f.z})
    fx.shatter(s,caster,f.radius,f)
  }
  for(const b of enemies) {
    if(!b.hp || !inside(b)) continue
    if(f.kind==='thunder') fx.hurt(s,caster,b,58,28,'thunder')
    if(f.kind==='bind') fx.hurt(s,caster,b,4,2,'bind')
    if(f.kind==='venom') fx.hurt(s,caster,b,4,0,'venom')
  }
}

// 先更新已有技能的时钟，再让双方出手。本帧新生成的弹体、护盾和区域保留完整时长。
export function advanceAbilityTimers(s:Battle,dt:number,enemies:Boss[]) {
  for(const shot of s.shots) shot.progress=Math.min(1,shot.progress+dt/shot.duration)
  for(const field of s.fields) field.remaining=spendTime(field.remaining,dt)
  for(const b of enemies) {
    b.mark=spendTime(b.mark,dt)
    b.slow=spendTime(b.slow,dt)
    b.ward=spendTime(b.ward,dt)
    b.wardCd=spendTime(b.wardCd,dt)
    b.hitWindow=spendTime(b.hitWindow,dt)
    if(!b.hitWindow) b.rangedHits=0
    if(b.poison) {
      b.poison=spendTime(b.poison,dt)
      b.poisonTick=spendTime(b.poisonTick,dt)
    }
  }
  for(const p of [s.player,s.partner]) {
    if(!p?.shieldTime) continue
    p.shieldTime=spendTime(p.shieldTime,dt)
    if(!p.shieldTime) p.shield=0
  }
}

export function resolveAbilities(s:Battle,enemies:Boss[],fx:Effects) {
  // 先结算上一次毒伤，再让本帧命中的第三箭刷新时长。连续命中不会推迟下一跳。
  for(const b of enemies) {
    if(b.poisonSeat===undefined) continue
    if(b.hp && !b.poisonTick) {
      fx.hurt(s,owner(s,b.poisonSeat),b,3,0,'poison')
      b.poisonTick=1
    }
    if(!b.hp || !b.poison) delete b.poisonSeat
    if(s.status!=='playing') return
  }
  resolveShots(s,fx)
  if(s.status!=='playing') return
  for(const f of s.fields) {
    if(f.kind==='net') continue
    if(f.kind==='bind') {
      for(const b of enemies) if(b.hp && gap(f,b)<=f.radius) b.slow=.15
    }
    if(f.kind==='thunder') {
      if(!f.remaining) tickField(s,f,enemies,fx)
    } else {
      // 施放时生效一次，之后按固定间隔触发，包括最后一次治疗。
      if(f.duration-f.remaining+1e-9 >= f.pulse) {
        f.pulse+=fields[f.kind].interval
        tickField(s,f,enemies,fx)
      }
    }
    if(s.status!=='playing') return
  }
  if(s.fields.length) s.fields=s.fields.filter(f=>f.remaining>0)
}
