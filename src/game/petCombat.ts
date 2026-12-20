import type { Profession } from './character'
import type { Battle, BattleEvent, Boss, Player } from './combat'
import { petFor } from './petPlans.ts'
import { KITS } from './roles.ts'
import { dragonHidden } from './lake.ts'

export const petMoves = {
  pendekar:['claw','pounce','roar'],
  bomoh:['crescent','dust','eclipse'],
  ranger:['dive','feathers','gale'],
  healer:['ram','stomp','thorns'],
} as const satisfies Record<Profession,readonly string[]>
export type PetMove = typeof petMoves[Profession][number]
export type PetSource = 'agent'|'memory'|'local'
type Skill = {
  name:string, description:string, duration:number, radius:number,
  kind:'contact'|'projectile'|'area', damage:number[], stagger?:number
}

// 每段独立判定，面伤可同时波及两只小鬼。伤害和命中时刻不接受模型或客户端覆写。
export const petSkills:Record<PetMove,Skill> = {
  claw:     {name:'焰爪连撕',description:'突进后左右各挥一爪',kind:'contact',duration:1.16,radius:1.6,damage:[3,3]},
  pounce:   {name:'猛虎扑袭',description:'跃起重击，累积失衡',kind:'contact',duration:1.24,radius:1.6,damage:[8],stagger:4},
  roar:     {name:'震山吼',description:'近身咆哮，震伤周围敌人',kind:'area',duration:1.28,radius:2.8,damage:[6]},
  crescent: {name:'弦月刃',description:'振翅射出一道月刃',kind:'projectile',duration:1.12,radius:1.45,damage:[7]},
  dust:     {name:'流萤粉',description:'在落点洒下三段鳞粉',kind:'area',duration:1.4,radius:2.15,damage:[2,2,2]},
  eclipse:  {name:'月蚀爆',description:'引爆月印，打击范围内的敌人',kind:'area',duration:1.34,radius:2.65,damage:[7]},
  dive:     {name:'破空啄',description:'俯冲啄击，穿过暗影盾',kind:'contact',duration:1.12,radius:1.6,damage:[6]},
  feathers: {name:'三羽连射',description:'向目标连射三支飞羽',kind:'projectile',duration:1.26,radius:1.55,damage:[2,2,2]},
  gale:     {name:'季风旋',description:'卷起旋风，扫击一片区域',kind:'area',duration:1.28,radius:2.95,damage:[6]},
  ram:      {name:'藤甲冲撞',description:'冲向目标，累积失衡',kind:'contact',duration:1.14,radius:1.6,damage:[6],stagger:4},
  stomp:    {name:'大地重踏',description:'跳起踏地，震伤周围敌人',kind:'area',duration:1.32,radius:2.55,damage:[8]},
  thorns:   {name:'双生棘',description:'接连射出两枚荆刺',kind:'projectile',duration:1.18,radius:1.5,damage:[3,3]},
}
export const PET_COOLDOWN=3.9
export function petImpactAt(spec:Skill,i:number) {
  return (spec.kind==='area' && spec.damage.length===1 ? .56 : .5)+i*.12
}
export type PetAttack = {
  id:number, move:PetMove, source:PetSource, bossId:0|1, x:number,z:number,
  originX:number,originZ:number, progress:number, duration:number, hit?:boolean, hitMask?:number
  follow?:PetMove, wait?:number
}
export type PetOrder = {move:PetMove,source:'agent'|'memory',until:number}
type Effects = {
  emit:(s:Battle,p:Player,event:BattleEvent,b:Boss)=>void
  strike:(s:Battle,p:Player,b:Boss,amount:number,stagger:number,action:PetAttack)=>void
}

export function kindOfPet(state:Battle,owner:Player) {
  return owner===state.player ? petFor(owner.job,state.partner?.job,0) : petFor(owner.job,state.player.job,1)
}

// 默认每轮三种招式各用一次。Agent 可以提前插入一招，不能连续重复或跳过剩余招式。
export function nextPetMove(s:Battle,p:Player,lead?:PetMove) {
  const moves:readonly PetMove[]=petMoves[kindOfPet(s,p)]
  const used=p.petUsed??0
  const available=(i:number)=>!(used&(1<<i)) && moves[i]!==p.petLast
  const suggested=p.petOrder && p.petOrder.until>=s.time ? moves.indexOf(p.petOrder.move) : -1
  const useOrder=suggested>=0 && moves[suggested]!==p.petLast &&
    (available(suggested) || p.petOrder?.source==='agent')
  // 同一目标上优先把范围攻击与单体攻击搭配。合法的模型与记忆选招优先于本地轮换。
  const complement=lead ? moves.findIndex((move,i)=>available(i) &&
    (petSkills[move].kind==='area')!==(petSkills[lead].kind==='area')) : -1
  const index=useOrder ? suggested : complement>=0 ? complement : moves.findIndex((_,i)=>available(i))
  const move=moves[index]
  const source=useOrder ? p.petOrder!.source : 'local'
  const mask=used|(1<<index)
  return {move,source,used:mask===7 ? 0 : mask} as const
}

function launch(s:Battle,p:Player,enemies:Boss[],fx:Effects) {
  if(s.time<(p.petReadyAt??0)) return
  const seat=p===s.player ? 0 : 1
  for(const e of s.events) {
    if(e.type!=='hit'||e.target!=='boss'||e.petMove||(e.seat??0)!==seat||
      e.ability==='poison'||e.ability==='venom'||e.ability==='bind') continue
    const bossId=e.bossId??0
    const b=enemies[bossId]
    if(!b?.hp || Math.hypot(b.x-p.x,b.z-p.z)>7.5) continue
    const mate=seat===0 ? s.partner : s.player
    const lead=mate?.hp && !mate.petTarget && mate.petAttack?.bossId===bossId ? mate.petAttack : undefined
    const {move,source,used}=nextPetMove(s,p,lead?.move)
    if(source!=='local' || p.petOrder && p.petOrder.until<s.time)delete p.petOrder
    p.petLast=move
    p.petUsed=used
    const stats=p.petStats??={casts:0,hits:0,agent:0}
    stats.casts++
    if(source==='agent') {
      stats.agent++
      const review=p.petReviews?.at(-1)
      if(review && review.move===move) review.used=true
    }
    p.petReadyAt=s.time+PET_COOLDOWN
    p.petAttack={id:s.nextId++,move,source,bossId,x:b.x,z:b.z,originX:p.x,originZ:p.z,
      progress:0,duration:petSkills[move].duration}
    // 只错开同一目标的首次命中，不改变招式伤害、命中半径或两位主人的触发条件。
    if(lead) {
      const remaining=(petImpactAt(petSkills[lead.move],0)-lead.progress)*lead.duration
      const first=petImpactAt(petSkills[move],0)*petSkills[move].duration
      const wait=remaining+.3-first
      p.petAttack.follow=lead.move
      if(wait>0)p.petAttack.wait=wait
    }
    fx.emit(s,p,{type:'petCast',target:'boss',petMove:move,petSource:source,x:b.x,z:b.z,
      ...(lead ? {petFollow:lead.move} : {})},b)
    break
  }
}

export function stepPet(s:Battle,p:Player,enemies:Boss[],dt:number,fx:Effects) {
  if(!p.hp || p.petTarget || dragonHidden(s) || (p.petLife && p.petLife.action!=='follow') || s.shades.length || s.status!=='playing') {
    delete p.petAttack
    return
  }
  const attack=p.petAttack
  if(!attack) {
    if(s.events.length) launch(s,p,enemies,fx)
    return
  }
  const b=enemies[attack.bossId]
  if(!b?.hp) {delete p.petAttack;return}
  if(attack.wait) {
    if(attack.wait>dt) {attack.wait-=dt;return}
    dt-=attack.wait
    delete attack.wait
  }
  const before=attack.progress
  const t=attack.progress=Math.min(1,before+dt/attack.duration)
  // 提前锁定落点。闪现、滑行或跑出范围都能躲开，不会跨地图瞬移追击。
  if(before<.4 && Math.hypot(b.x-attack.originX,b.z-attack.originZ)<=8) {
    attack.x=b.x
    attack.z=b.z
  }
  const spec=petSkills[attack.move]
  const area=spec.kind==='area'
  for(let i=0;i<spec.damage.length;i++) {
    const at=petImpactAt(spec,i)
    if(before>=at || t<at) continue
    let contact=false
    for(const target of enemies) {
      if(!target.hp || (!area && b!==target) || Math.hypot(attack.x-target.x,attack.z-target.z)>spec.radius) continue
      contact=true
      if(dragonHidden(s) || (spec.kind==='projectile' && target.ward &&
          Math.hypot(target.x-attack.originX,target.z-attack.originZ)>KITS.pendekar.range)) {
        fx.emit(s,p,{type:'block',target:'boss',x:target.x,z:target.z,petMove:attack.move,petSource:attack.source},target)
        continue
      }
      if(!attack.hit && p.petStats)p.petStats.hits++
      fx.strike(s,p,target,spec.damage[i],spec.stagger??0,attack)
      attack.hit=true
      attack.hitMask=(attack.hitMask??0)|(1<<i)
      if(s.status!=='playing') return
    }
    if(!contact) fx.emit(s,p,{type:'miss',target:'boss',x:attack.x,z:attack.z,petMove:attack.move,petSource:attack.source},b)
  }
  if(t>=1) delete p.petAttack
}
