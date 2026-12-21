import type { Profession } from './character'
import type { Battle, BattleEvent, Boss, Player } from './combat'
import { petFor } from './petPlans.ts'
import { KITS } from './roles.ts'
import { dragonHidden } from './lake.ts'
import { petMoves, petSkills, PET_COOLDOWN, petImpactAt, type PetMove, type PetSource } from './petSkills.ts'
export { petMoves, petSkills, PET_COOLDOWN, petImpactAt, type PetMove, type PetSource } from './petSkills.ts'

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
