import type { Battle, BattleInput, Player } from './combat.ts'
import { crossing } from './arenaBounds.ts'
import { GROVE, groveSafe } from './grove.ts'
import { RIDGE } from './ridge.ts'
import { KITS, RULES } from './rules.ts'

type Point={x:number,z:number}
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)

// 选一根对准它只需短距离移动的柱子，站在虎人与石柱之间。过早侧闪会把追踪线带偏。
function lure(b:Point,p:Point) {
  let best=Infinity, goal=p
  for(const pillar of RIDGE.pillars) {
    const length=gap(b,pillar)
    if(length<3)continue
    const x=(pillar.x-b.x)/length,z=(pillar.z-b.z)/length
    const t=Math.max(1.55,Math.min(length-1.35,(p.x-b.x)*x+(p.z-b.z)*z))
    const at={x:b.x+t*x,z:b.z+t*z}
    const score=gap(p,at)
    if(score<best) {best=score;goal=at}
  }
  return goal
}

export function wildAlly(s:Battle,seat:0|1,p:Player,keys:BattleInput) {
  const {boss:b,grove:g,ridge:r}=s, mate=seat?s.player:s.partner
  const d=gap(p,b),kit=KITS[p.job]
  function walk(to:Point) {
    const length=Math.max(.3,gap(p,to))
    keys.x=(to.x-p.x)/length
    keys.z=(to.z-p.z)/length
    return keys
  }
  if(g) {
    if(g.phase==='chant') {
      // 本地搭档居中待命，不用走位透露真身。打断或吟唱结束后再进圈。
      if(s.teamwork && seat===1)return Math.hypot(p.x,p.z)>RULES.playerSpacing?walk({x:0,z:0}):keys
      if(mate?.hp && (1-b.progress)*b.duration>3)return keys
      if(d>GROVE.reach-.5)return walk(b)
      keys.attack=true
      return keys
    }
    if(g.phase==='recover')return keys
    if(g.phase==='gather' && !groveSafe(g,p)) {
      if(d>GROVE.safeRadius)return walk(b)
      return walk({x:p.x+(p.x-b.x || .01),z:p.z+(p.z-b.z)})
    }
    if(!g.broken)return keys
  }
  if(r && (r.phase==='windup' || r.phase==='pounce')) {
    const incoming=crossing(b,b.targetX,b.targetZ,p,RIDGE.width/2)<=1
    if(r.phase==='windup' && b.progress<RIDGE.lockAt) {
      if(r.strike===3 && b.targetSeat===seat)return walk(lure(b,p))
    } else if(incoming) {
      const x=Math.cos(b.yaw),z=-Math.sin(b.yaw)
      const sign=p.x*x+p.z*z>0?-1:1
      keys.x=x*sign
      keys.z=z*sign
      keys.dodge=!p.dodgeCd && (r.phase==='pounce' || (1-b.progress)*b.duration<.16)
      return keys
    }
  }
  const q=!p.counterCd && p.energy>=kit.qCost
  const e=!p.dashCd && p.energy>=kit.eCost
  const team=mate?.hp && gap(p,mate)<4.4
  if(p.job==='healer') {
    if(q && (p.hp<76 || (team && mate.hp<76)))keys.counter=true
    else if(e && !p.shield && (p.hp<75 || (team && mate.hp<75)))keys.dash=true
  } else if(p.job==='pendekar') {
    if(e && d>kit.range && d<=RULES.dashRange && b.action!=='windup')keys.dash=true
  } else if(d<=RULES.castRange) {
    if(p.job==='ranger' && e && !b.mark)keys.dash=true
    if(p.job==='bomoh') {
      if(e && b.action==='stunned')keys.dash=true
      else if(q && !b.slow)keys.counter=true
    }
  }
  keys.attack=!keys.counter && !keys.dash && d<=kit.range
  return d>kit.range-.65?walk(b):keys
}
