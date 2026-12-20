import type { Battle, BattleEvent, Boss, Player } from './combat'
import { petSkills } from './petCombat.ts'
import { LAKE, lakeDanger } from './lake.ts'

export const PET_LIFE = {
  homeX:1.38, alleyZ:-1.35,
  maxHp:60, low:18, resume:36, reviveDelay:8, grace:1.5,
  dodgeCd:4.5, aidRange:5, aidCd:12, aidHp:12, regen:6,
} as const

type Point={x:number,z:number}
export type PetLife = Point & {
  hp:number, maxHp:number, action:'follow'|'evade'|'retreat'|'down'
  reviveAt?:number, hitAt?:number, healAt?:number, aidAt?:number, revivedAt?:number
  dodge?:Point & {until:number}, dodgeReadyAt?:number, aidReadyAt?:number, regenAt?:number
}
type Emit=(s:Battle,p:Player,e:BattleEvent,b?:Boss)=>void
type World={
  radius:number, ropeX:number, ropeZ:number
  inSkillArea:(b:Boss,p:Point)=>boolean, timeToImpact:(b:Boss)=>number, emit:Emit
}

const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)
function inside(x:number,z:number,radius:number) {
  const k=radius/Math.max(radius,Math.hypot(x,z))
  return {x:x*k,z:z*k}
}
function move(pet:PetLife,goal:Point,step:number) {
  const k=Math.min(1,step/Math.max(.0001,gap(pet,goal)))
  pet.x+=(goal.x-pet.x)*k
  pet.z+=(goal.z-pet.z)*k
}
function rest(p:Player,pet:PetLife,now:number) {
  delete p.petTarget
  delete p.petAttack
  delete p.petOrder
  delete pet.dodge
  if(pet.hp) {
    pet.action='retreat'
    pet.regenAt=now+1
  } else {
    pet.action='down'
    pet.reviveAt=now+PET_LIFE.reviveDelay
    delete pet.regenAt
  }
}

// 只由范围技的实际伤害帧调用。灵宠不继承主人的格挡、护盾、能量或伤害。
export function hitPet(s:Battle,p:Player,b:Boss,damage:number,emit:Emit) {
  const pet=p.petLife
  if(!p.hp || !pet?.hp || (pet.revivedAt??-Infinity)+PET_LIFE.grace>s.time)return
  const amount=Math.min(pet.hp,damage)
  pet.hp-=amount
  pet.hitAt=s.time
  const {x,z}=pet
  emit(s,p,{type:'petHurt',target:'pet',amount,x,z},b)
  if(pet.hp<=PET_LIFE.low || pet.action==='retreat')rest(p,pet,s.time)
  if(!pet.hp)emit(s,p,{type:'petDown',target:'pet',x,z},b)
}

// 同时避开两只小鬼的落点。找不到安全点或来不及跑出时仍然会受伤。
function escape(pet:PetLife,home:Point,threats:Boss[],world:World) {
  let goal:Point|undefined,best=Infinity
  for(const r of [1.1,2.1,3.1,4.2]) {
    for(let i=0;i<16;i++) {
      const angle=i*Math.PI/8
      const point=inside(pet.x+r*Math.sin(angle),pet.z+r*Math.cos(angle),world.radius)
      if(threats.some(b=>world.inSkillArea(b,point)))continue
      const score=gap(point,pet)+.35*gap(point,home)
      if(score<best){ best=score; goal=point }
    }
    if(goal)break
  }
  return goal
}

// 出击时根据锁定落点估算脚下的位置。模型的振翅、挥爪和受击动效不参与命中判定。
function attacking(p:Player,home:Point,radius:number) {
  const a=p.petAttack!
  const shot=petSkills[a.move].kind==='projectile'
  const length=Math.max(.001,gap(home,a))
  const reach=shot ? Math.min(1.92,length*.37) : Math.max(0,length-.7)
  const t=Math.min(1,a.progress/(shot ? .235 : .48),(1-a.progress)/.25)
  const k=t*t*(3-2*t)*reach/length
  return inside(home.x+(a.x-home.x)*k,home.z+(a.z-home.z)*k,radius)
}

function advance(s:Battle,p:Player,dt:number,world:World,threats:Boss[]) {
  if(!p.hp)return
  const side=p===s.player ? -1 : 1
  // 雨巷出生点两侧是拉绳柱，灵宠站到稍前方，避免被机关挡住。
  const home=inside(p.x+side*PET_LIFE.homeX,p.z+(s.alley ? PET_LIFE.alleyZ : .15),world.radius)
  if(s.alley && Math.hypot(Math.abs(home.x)-world.ropeX,home.z-world.ropeZ)<1) {
    home.z=world.ropeZ+(home.z<world.ropeZ ? -1 : 1)
  }
  const pet=p.petLife??={...home,hp:PET_LIFE.maxHp,maxHp:PET_LIFE.maxHp,action:'follow'}
  if(pet.action==='down') {
    if(s.time+1e-9<(pet.reviveAt??Infinity))return
    pet.hp=pet.maxHp/2
    pet.action='follow'
    pet.revivedAt=s.time
    delete pet.reviveAt
    Object.assign(pet,home)
    world.emit(s,p,{type:'petRevive',target:'pet',amount:pet.hp,...home})
  }
  if(pet.action==='retreat') {
    move(pet,home,8*dt)
    if(pet.hp<PET_LIFE.resume && (gap(pet,p)<=2 || gap(pet,home)<.25) && s.time+1e-9>=(pet.regenAt??0)) {
      pet.hp=Math.min(pet.maxHp,pet.hp+PET_LIFE.regen)
      pet.regenAt=s.time+1
      pet.healAt=s.time
    }
    if(pet.hp<PET_LIFE.resume)return
    delete pet.regenAt
    pet.action='follow'
  }
  if(pet.dodge && pet.dodge.until<=s.time) {
    delete pet.dodge
    pet.action='follow'
  }
  if(!pet.dodge && !p.petAttack && !p.petTarget && (pet.dodgeReadyAt??0)<=s.time) {
    const danger=threats.find(b=>world.inSkillArea(b,pet))
    const goal=danger && escape(pet,home,threats,world)
    if(danger && goal) {
      pet.action='evade'
      pet.dodge={...goal,until:s.time+world.timeToImpact(danger)+.12}
      pet.dodgeReadyAt=s.time+PET_LIFE.dodgeCd
      world.emit(s,p,{type:'petDodge',target:'pet',x:pet.x,z:pet.z},danger)
    }
  }
  if(pet.dodge)move(pet,pet.dodge,8*dt)
  else if(p.petTarget)move(pet,p.petTarget,10*dt)
  else if(p.petAttack)Object.assign(pet,attacking(p,home,world.radius))
  else {
    // 漩涡里若仍每帧全速贴回主人，下一次吸力就会被完全抵消。超过牵引距离再加速跟上。
    const b=s.boss
    const trapped=s.lake?.move==='vortex' && b.action==='pounce' &&
      Math.hypot(pet.x-b.targetX,pet.z-b.targetZ)<LAKE.pullRadius && gap(pet,home)<3.2
    move(pet,home,(trapped?1.2:9.6)*dt)
  }
}

function assist(s:Battle,giver:Player,owner:Player,emit:Emit) {
  const helper=giver.petLife,pet=owner.petLife
  if(!giver.hp || !owner.hp || !helper || !pet?.hp || pet.hp>PET_LIFE.low ||
    helper.action!=='follow' || helper.hp<PET_LIFE.resume || giver.petAttack || giver.petTarget ||
    (helper.aidReadyAt??0)>s.time || gap(helper,pet)>PET_LIFE.aidRange)return
  const amount=Math.min(PET_LIFE.aidHp,pet.maxHp-pet.hp)
  pet.hp+=amount
  pet.aidAt=pet.healAt=s.time
  helper.aidReadyAt=s.time+PET_LIFE.aidCd
  emit(s,owner,{type:'petAid',target:'pet',amount,x:pet.x,z:pet.z})
}

export function stepPetLife(s:Battle,enemies:Boss[],dt:number,world:World) {
  if(s.lake) {
    const {move}=s.lake
    world={...world,inSkillArea:(_,p)=>(move==='wave' || move==='vortex' || move==='breath') && lakeDanger(s,p)}
  }
  const threats=enemies.filter(b=>{
    if(!b.hp || (!b.skill && !s.lake) || b.skill==='rush' || b.skill==='return')return false
    const t=world.timeToImpact(b)
    return t>0 && t<=.6
  })
  advance(s,s.player,dt,world,threats)
  if(s.partner) {
    advance(s,s.partner,dt,world,threats)
    assist(s,s.player,s.partner,world.emit)
    assist(s,s.partner,s.player,world.emit)
  }
}
