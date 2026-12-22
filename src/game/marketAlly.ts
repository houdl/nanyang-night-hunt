import { bosses, inSkillArea, isAreaSkill, isMinyak, timeToImpact, type AllyTactic, type Battle, type BattleInput, type Boss, type Player } from './combat.ts'
import { KITS, RULES } from './rules.ts'
import { ALLEY } from './alley.ts'

type Point={x:number,z:number}
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)

export function marketTarget(s:Battle,p:Player) {
  const current=p.targetBoss===1?s.twin:s.boss
  if(current?.hp && !isMinyak(s,current))return current
  return s.twin?.hp && !isMinyak(s,s.twin)?s.twin:s.boss
}

function threatened(s:Battle,b:Boss,p:Player) {
  const impact=timeToImpact(b)
  if(!b.hp || impact<=0 || impact>.24)return false
  if(isAreaSkill(b.skill))return inSkillArea(b,p)
  const dx=b.targetX-b.x,dz=b.targetZ-b.z
  const t=Math.min(1,Math.max(0,((p.x-b.x)*dx+(p.z-b.z)*dz)/(dx*dx+dz*dz||1)))
  const width=isMinyak(s,b)?ALLEY.slideWidth:RULES.pounceWidth
  return Math.hypot(p.x-b.x-dx*t,p.z-b.z-dz*t)<=width/2
}

// 只返回普通操作。走位、命中、格挡和技能消耗与玩家共用战斗判定。
export function marketAlly(s:Battle,seat:0|1,p:Player,keys:BattleInput,tactic?:AllyTactic) {
  const mate=seat?s.player:s.partner
  const kit=KITS[p.job]
  const q=!p.counterCd && p.energy>=kit.qCost
  const e=!p.dashCd && p.energy>=kit.eCost
  function walk(to:Point) {
    const d=Math.max(1,gap(p,to))
    keys.x=(to.x-p.x)/d
    keys.z=(to.z-p.z)/d
    return keys
  }
  if(s.shades.length) {
    if(p.job==='pendekar' && e)keys.dash=true
    else keys.attack=true
    return keys
  }
  const danger=bosses(s).find(b=>threatened(s,b,p))
  // 伙伴主要看自己被锁定的招式。牵制时也留意另一只小鬼的交叉预警。
  if(danger && (danger.targetSeat===seat || tactic?.choice===0)) {
    if(p.job==='pendekar' && q && !isAreaSkill(danger.skill))keys.counter=true
    else {
      keys.dodge=!p.dodgeCd
      const side=seat?1:-1
      keys.x=side*Math.cos(danger.yaw)
      keys.z=-side*Math.sin(danger.yaw)
    }
    return keys
  }
  const support=tactic?.choice===2 && mate?.hp
  if(mate?.hp && p.job==='healer') {
    const heal=q && (p.hp<=78 || mate.hp<=80)
    const shield=e && !mate.shield && (support || mate.hp<75 || s.boss.action==='windup')
    if(heal || shield) {
      if(support)tactic.active=true
      if(gap(p,mate)>(heal?4.45:7.4))return walk(mate)
      if(heal)keys.counter=true
      else keys.dash=true
      return keys
    }
  }
  if(support && gap(p,mate)>3.5) {
    tactic.active=true
    return walk(mate)
  }
  const focus=!!mate?.hp && tactic?.choice===1
  const target=marketTarget(s,focus?mate:p)
  const d=gap(p,target)
  // 自动瞄准最近的敌人。集火时先走到搭档的目标附近再出手。
  if(tactic && (focus || tactic.choice===0))tactic.active=true
  const current=p.targetBoss===1?s.twin:s.boss
  if(target!==current && d>1.5)return walk(target)
  const close=p.job==='pendekar' || target.ward
  if(d>(close?1.8:kit.range-.7))walk(target)
  if(p.job==='pendekar') {
    if(e && d>kit.range && d<=RULES.dashRange)keys.dash=true
  } else if(p.job==='ranger') {
    if(e && !target.mark && d<=RULES.castRange)keys.dash=true
    else if(q && d<4 && target.action==='chase')keys.counter=true
  } else if(p.job==='bomoh' && d<=RULES.castRange) {
    if(e && (target.slow || target.action==='stunned' || target.action==='recover'))keys.dash=true
    else if(q && !target.slow)keys.counter=true
  }
  // 搭档进攻、目标露出破绽或收到集火令时连击，其余时间一轮三连后留出观察窗口。
  const pressing=focus || mate?.action==='attack' || target.action==='stunned' || target.action==='recover'
  const regroup=!pressing && p.combo===3 && s.time<=p.comboUntil
  if(!regroup && !keys.counter && !keys.dash && d<=kit.range && target.action!=='guard')keys.attack=true
  return keys
}
