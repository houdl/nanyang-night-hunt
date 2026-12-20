import type { AllyTactic, Battle, BattleInput, Player } from './combat.ts'
import { KITS } from './roles.ts'

export const STILTS = {
  bossHp: 1500, reach: 2, lure: 4.5, lightTime: 1, returnTime: .9, exposeTime: 4.5,
  huntDamage: .25, huntLimit: 100,
} as const

type Point = { x:number, z:number }
export type StiltState = {
  body: Point, lamp: Point
  phase: 'hunt' | 'return' | 'exposed'
  marked: 0 | 1
  cycle: number, light: number, hpFloor: number
  soloUnlocked?: true
  tactic?: 0 | 1 | 2
  executing?: 0 | 1 | 2
  lastMove?: 0 | 1 | 2
}

export function stiltOpening(): StiltState {
  return {
    body: {x:0, z:-2}, lamp: {x:2.6, z:-2},
    phase:'hunt', marked:0, cycle:1, light:0, hpFloor:STILTS.bossHp-STILTS.huntLimit,
  }
}

export function nextMarked(state:Battle): 0 | 1 {
  return state.partner?.hp && (!state.player.hp || state.stilts?.marked===0) ? 1 : 0
}

// 离体距离以飞头和躯体为准。仅剩一人时，首次引离成功后允许其在本轮折返点灯。
export function lampUnlocked(state: Battle): boolean {
  const { stilts:s, boss:b }=state
  return !!s && state.status==='playing' && s.phase==='hunt' &&
    (!!s.soloUnlocked || Math.hypot(b.x-s.body.x,b.z-s.body.z)>=STILTS.lure)
}

// HUD、伙伴和灵宠共用存活者的分工。燃灯后就可以回身准备集火。
export function stiltTask(state:Battle,seat:0|1) {
  const s=state.stilts!
  if(s.phase!=='hunt' || s.light)return 'strike'
  if(!state.player.hp || !state.partner?.hp)return lampUnlocked(state)?'light':'lure'
  return s.marked===seat?'lure':'light'
}

export function canLightLamp(state: Battle, p: Player): boolean {
  const { stilts:s, player, partner }=state
  if(!s || s.light || !p.hp || (p!==player && p!==partner) || !lampUnlocked(state))return false
  if(player.hp && partner?.hp && p===(s.marked===0 ? player : partner))return false
  return Math.hypot(p.x-s.lamp.x,p.z-s.lamp.z)<=STILTS.reach &&
    (p.action==='idle' || p.action==='run' || p.action==='attack' || p.progress===1)
}

// 托管只产生普通输入，和真人共用点灯、闪避、技能消耗与命中判定。
export function stiltAlly(state:Battle,seat:0|1,p:Player,keys:BattleInput,tactic:AllyTactic|undefined,
  impact:number,threatened:boolean) {
  const {boss:b}=state
  const s=state.stilts!
  const mate=seat===0 ? state.partner : state.player
  const kit=KITS[p.job]
  const qReady=!p.counterCd && p.energy>=kit.qCost
  const eReady=!p.dashCd && p.energy>=kit.eCost
  const gap=(goal:Point)=>Math.hypot(goal.x-p.x,goal.z-p.z)
  const walk=(goal:Point)=>{
    const scale=Math.max(1,gap(goal))
    keys.x=(goal.x-p.x)/scale
    keys.z=(goal.z-p.z)/scale
  }
  const commit=(choice:AllyTactic['choice'])=>{
    if(tactic?.choice===choice)tactic.active=true
    return keys
  }
  if(threatened && impact>0 && impact<.26) {
    if(p.job==='pendekar' && qReady)keys.counter=true
    else if(!p.dodgeCd) {
      keys.dodge=true
      keys.x=Math.cos(b.yaw)
      keys.z=-Math.sin(b.yaw)
    }
    return keys
  }
  if(canLightLamp(state,p)) {
    keys.interact=true
    return commit(0)
  }

  const opening=s.phase==='hunt' && !s.light
  const luring=stiltTask(state,seat)==='lure'
  const plan=tactic?.choice
  const support=plan===2 && !!mate?.hp
  const ready=p.action==='run' || p.action==='idle' || p.action==='attack' || p.progress===1
  if(p.job==='healer' && ready && !(opening && plan===0) && (!luring || support)) {
    if(qReady && (p.hp<76 || mate?.hp && gap(mate)<=4.6 && mate.hp<(support?95:82)))keys.counter=true
    else if(eReady && (opening || support) && !p.shield && (!mate?.hp || gap(mate)<=7.5))keys.dash=true
    if(keys.counter || keys.dash)return commit(2)
  }
  if(opening) {
    const unlocked=lampUnlocked(state)
    if(luring) {
      // 走灯架对侧。专注引魂时拉到离灯最远一侧，给搭档留出避开外环的空间。
      walk(plan===0 ? {x:-8,z:3} : {x:-6,z:5})
    } else if(gap(s.lamp)>(plan===0 ? .5 : STILTS.reach-.5))walk(s.lamp)
    if(!ready || impact>0 && impact<.85)return keys
    if(support && qReady && b.action==='chase' && (unlocked || !luring && gap(mate)<4)) {
      if(p.job==='bomoh' && gap(b)<=7.5 && !b.slow)keys.counter=true
      if(p.job==='ranger' && gap(b)<5)keys.counter=true
      if(keys.counter)return commit(2)
    }
    // 等点灯时仍可边走边攻击。引头尚未成功前不降低移动速度。
    if(plan===1 && (!luring || unlocked) && gap(b)<=kit.range && b.hp>s.hpFloor) {
      keys.attack=true
      return commit(1)
    }
    return commit(0)
  }

  // 提前靠近即将回返的躯体。集火时抢攻，护援时和搭档集中在治疗半径内。
  if(support && mate && gap(mate)>4.2 && gap(mate)<7.5 && gap(s.body)<=kit.range-.5) {
    walk(mate)
    if(gap(b)<=kit.range && s.phase==='exposed')keys.attack=true
    return commit(2)
  }
  if(gap(s.body)>kit.range-(plan===1 ? 1.25 : .65))walk(s.body)
  if(plan===1 && s.phase==='return' && b.progress>.68 && gap(b)<=kit.range)keys.attack=true
  if(s.phase==='exposed') {
    if(p.job==='pendekar' && eReady && gap(b)<7)keys.dash=true
    else if(p.job==='bomoh' && eReady && gap(b)<7.5 && b.progress<.7)keys.dash=true
    else if(p.job==='bomoh' && plan===1 && qReady && gap(b)<7.5 && b.progress<.55)keys.counter=true
    else if(p.job==='ranger' && eReady && gap(b)<7.5 && !b.mark)keys.dash=true
    else if(gap(b)<=kit.range)keys.attack=true
  }
  return keys.x || keys.z || keys.dash || keys.attack || keys.counter ? commit(1) : keys
}
