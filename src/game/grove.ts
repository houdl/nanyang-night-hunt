import type { Battle, Player } from './combat.ts'
import { RULES } from './rules.ts'

type Point={x:number,z:number}
export type GroveState={
  phase:'chant'|'gather'|'burst'|'exposed'|'recover'
  sites:Point[], real:number, cycle:number, broken:boolean
  quickBreaks?:number, shifted?:true
}

export const GROVE={
  bossHp:1080, reach:RULES.attackRange, safeRadius:3.2, innerRadius:1.75,
  chant:4.6, gather:1.85, burst:.55, exposed:4.2, recover:.85,
} as const

// 三个落点相距超过两倍普攻判定半径。每轮轮换朝向和真身，同一局的回放可复现。
export function groveOpening(cycle=1):GroveState {
  const sites=Array.from({length:3},(_,i)=>{
    const angle=i*Math.PI*2/3+(cycle-1)*Math.PI/6
    return {x:5*Math.sin(angle),z:-5*Math.cos(angle)}
  })
  return {sites,cycle,real:(cycle-1)%3,phase:'chant',broken:false}
}

const gap=(a:Point,b:Point)=>Math.hypot(b.x-a.x,b.z-a.z)
export function nearestSpirit(g:GroveState,p:Point) {
  return g.sites.reduce((best,site)=>gap(site,p)<gap(best,p)?site:best)
}

export function groveGuarded(g?:GroveState) {
  return !!g && (!g.broken || g.phase==='recover')
}

// 在三影中保留回锋、藤网和治疗，禁用会自动找出真身的技能。
export function groveSkillLocked(g:GroveState|undefined,job:Player['job'],slot:'counter'|'dash') {
  return groveGuarded(g) && (job==='bomoh' || (job!=='healer' && slot==='dash'))
}

export function groveSafe(g:GroveState,p:Point) {
  const d=gap(g.sites[g.real],p)
  return d<=GROVE.safeRadius && (g.broken || d>=GROVE.innerRadius)
}

function enter(s:Battle,phase:GroveState['phase']) {
  const g=s.grove!, b=s.boss
  g.phase=phase
  b.progress=0
  b.duration=GROVE[phase]
  b.stagger=phase==='exposed'?b.maxStagger:0
  if(phase==='recover') {
    s.shots.length=0
    for(const actor of [s.player,s.partner])if(actor)delete actor.petAttack
  }
  if(phase==='chant'){
    Object.assign(b,g.sites[g.real])
    b.duration=b.enraged?3.7:GROVE.chant
    // 换位时清除上一轮残留的标记，不能指出下一轮的真身。
    b.poison=b.mark=b.slow=0
    delete b.poisonSeat
  }
  b.action=phase==='exposed'?'stunned':phase==='burst'?'pounce':phase==='recover'?'recover':'windup'
}

export function startGrove(s:Battle) {
  const previous=s.grove
  const g=groveOpening((previous?.cycle??0)+1)
  // 玩家连续两轮抢断，真身下一轮从另两个落点中选离玩家更远的一处。
  // 换位在亮出蕉叶之前完成，揭示后即使玩家靠近也不再偷换真假。
  if(previous?.broken && previous.quickBreaks) {
    if(previous.quickBreaks>=2) {
      const a=(g.real+1)%3,b=(g.real+2)%3
      g.real=gap(s.player,g.sites[a])>gap(s.player,g.sites[b])?a:b
      g.shifted=true
    } else g.quickBreaks=previous.quickBreaks
  }
  s.grove=g
  s.boss.kind='pontianak'
  enter(s,'chant')
}

// 只认普攻出手时所在的落点，远射、踏影、持续伤害和灵宠都不能代替辨认。
export function interruptChant(s:Battle,p:Player) {
  const g=s.grove!,site=nearestSpirit(g,p)
  if(gap(site,p)>GROVE.reach)return false
  if(site!==g.sites[g.real]) {
    s.events.push({type:'illusion',target:'boss',seat:p===s.player?0:1,...site})
    return false
  }
  g.broken=true
  g.quickBreaks=p===s.player && s.boss.progress<=.55?(g.quickBreaks??0)+1:0
  enter(s,'gather')
  s.events.push({type:'interrupt',target:'boss',seat:p===s.player?0:1,...site})
  return true
}

export function updateGrove(s:Battle,hit:(s:Battle,p:Player,amount:number)=>void) {
  const g=s.grove!,b=s.boss
  const target=s.player.hp?s.player:s.partner!
  b.yaw=Math.atan2(target.x-b.x,target.z-b.z)
  if(b.progress<1)return
  switch(g.phase) {
    case 'chant':enter(s,'gather');break
    case 'gather':
      enter(s,'burst')
      b.attacks++
      for(const p of [s.player,s.partner]) {
        if(p?.hp && !groveSafe(g,p))hit(s,p,g.broken?28:38)
      }
      break
    case 'burst':
      if(g.broken) {
        enter(s,'exposed')
        s.events.push({type:'stun',target:'boss'})
      } else enter(s,'recover')
      break
    case 'exposed':enter(s,'recover');break
    case 'recover':startGrove(s);break
  }
}
