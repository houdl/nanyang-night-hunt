import type { AllyTactic, Battle, BattleInput, Player } from './combat.ts'
import { HAUNT, type HauntCast, type HauntMove } from './haunt.ts'
import { KITS } from './roles.ts'
import type { AssistTask } from './teamplay.ts'

export const STILTS = {
  bossHp: 1500, reach: 2, lure: 4.5, lightTime: 1, returnTime: .9, exposeTime: 4.5,
  huntDamage: .25, huntLimit: 100, chaseTime:.96,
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
  cast?:HauntCast
  seen:HauntMove[]
  casts:number
  sacrificed?:true
}

export function stiltOpening(): StiltState {
  return {
    body: {x:0, z:-2}, lamp: {x:2.6, z:-2}, seen:[], casts:0,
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
export function stiltAlly(state:Battle,seat:0|1,p:Player,keys:BattleInput,tactic?:AllyTactic,task?:AssistTask) {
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
  const c=s.cast
  const cutting=c?.move==='thread' && b.action==='pounce' && (c.target!==seat || !mate?.hp)
  if(canLightLamp(state,p)) {
    keys.interact=true
    // 灯架就在手边时可边点灯边救人，不能为了点灯白白停掉一刀。
    if(!cutting)return commit(0)
  }

  const opening=s.phase==='hunt' && !s.light
  const luring=stiltTask(state,seat)==='lure'
  const plan=tactic?.choice
  const support=plan===2 && !!mate?.hp
  const ready=p.action==='run' || p.action==='idle' || p.action==='attack' || p.progress===1
  // 提前告诉真人分工，伙伴则打完当前一轮，留最后 0.65 秒（约 3.8 米）换位。
  const reposition=opening || s.phase==='exposed' && b.duration*(1-b.progress)<=.65
  if(reposition && task && !c && !task.danger && (task.kind==='lure' || task.kind==='lamp')) {
    if(task.kind==='lamp') {
      if(gap(s.lamp)>STILTS.reach-.35)walk(s.lamp)
    } else {
      const d=gap(s.body)
      if(d<6.5) {
        const dx=d>.2?(p.x-s.body.x)/d:-1
        const dz=d>.2?(p.z-s.body.z)/d:0
        walk({x:s.body.x+dx*7,z:s.body.z+dz*7})
        if(opening && d<2.7 && ready && !p.dodgeCd)keys.dodge=true
      }
    }
    if(s.phase==='exposed' && gap(b)<=kit.range)keys.attack=true
    return commit(0)
  }
  if(c) {
    const active=b.action==='pounce'
    const mine=c.target===seat
    const dodge=ready && !p.dodgeCd
    const light=opening && !luring
    // 提前赶到受缚者或躯体身边。普攻只在技能生效后按，避免把第一击交给飞头。
    if(c.move==='thread' || c.move==='ritual') {
      const rescue=c.move==='thread'
      if(rescue && mine && mate?.hp) {
        if(!active && gap(mate)>2)walk(mate)
        return commit(2)
      } else {
        const target=rescue ? mine ? p : mate! : s.body
        const d=gap(target)
        const lighting=light && !active && lampUnlocked(state)
        if(lighting)walk(s.lamp)
        else if(d>kit.range-.45)walk(target)
        if(d>kit.range+3.3 && dodge && !lighting)keys.dodge=true
        if(active && d<=kit.range)keys.attack=true
        return commit(rescue?2:1)
      }
    }
    if(c.move==='leech' && mine) {
      walk(luring ? {x:-6,z:5} : light ? s.lamp : s.body)
      keys.dodge=active && b.progress*b.duration>.27 && dodge
      return commit(0)
    }
    if(c.move==='gaze' && mine) {
      // 停止普攻解开自动朝向。背向飞头斜跑，给身后的搭档留出点灯路线。
      const dx=p.x-b.x,dz=p.z-b.z
      const side=seat===0?1:-1
      walk({x:p.x+dx-side*dz,z:p.z+dz+side*dx})
      if(!keys.x && !keys.z)keys.x=side
      return commit(0)
    }
    if(c.move==='night') {
      const d=gap(s.lamp)
      if(d>(light?STILTS.reach:HAUNT.lightRadius)-.55)walk(s.lamp)
      keys.dodge=dodge && d>HAUNT.lightRadius+4
      return commit(0)
    }
    if(c.move==='walker' && c.walker) {
      // 靠近场边不能继续直退。比较环绕方向的两处威胁，留出折返点灯的空间。
      const w=c.walker
      const clearance=(to:Point)=>{
        const head=mine ? Math.hypot(to.x-b.x,to.z-b.z)-HAUNT.headRadius : Infinity
        const body=!mine || !mate?.hp ? Math.hypot(to.x-w.x,to.z-w.z)-HAUNT.walkerRadius : Infinity
        return Math.min(head,body)
      }
      const danger=clearance(p)
      if(light && danger>1.6)walk(s.lamp)
      else {
        let best=-Infinity
        for(let i=0;i<12;i++) {
          const a=i*Math.PI/6
          const to={x:p.x+Math.cos(a)*3.3,z:p.z+Math.sin(a)*3.3}
          const r=Math.hypot(to.x,to.z)
          if(r>10.5)continue
          const cost=light ? Math.hypot(to.x-s.lamp.x,to.z-s.lamp.z)*.35 : r*.14
          const score=clearance(to)-cost
          if(score>best){best=score;walk(to)}
        }
      }
      keys.dodge=active && danger<.8 && dodge
      return commit(0)
    }
    if(c.move==='wisps' && c.fires) {
      const fire=c.fires.filter(f=>f.seat===seat).sort((a,b)=>gap(a)-gap(b))[0]
      if(fire) {
        // 站到拦截物背后，让鬼火先撞中飞头或躯体。点灯者优先走完最后几步。
        const cover=gap(b)<gap(s.body)?b:s.body
        const dx=cover.x-fire.x,dz=cover.z-fire.z
        const d=Math.max(.01,Math.hypot(dx,dz))
        walk(light && lampUnlocked(state) ? s.lamp : {x:cover.x+dx/d,z:cover.z+dz/d})
        keys.dodge=active && dodge && gap(fire)<HAUNT.fireRadius+.8
        return commit(0)
      }
    }
  }
  if(p.job==='healer' && ready && !(opening && plan===0) && (!luring || support)) {
    if(qReady && (p.hp<76 || mate?.hp && gap(mate)<=4.6 && mate.hp<(support?95:82)))keys.counter=true
    else if(eReady && (opening || support) && !p.shield && (!mate?.hp || gap(mate)<=7.5))keys.dash=true
    if(keys.counter || keys.dash)return commit(2)
  }
  if(opening) {
    const unlocked=lampUnlocked(state)
    if(luring) {
      // 走灯架对侧，给点灯者留出空间。
      walk(plan===0 ? {x:-8,z:3} : {x:-6,z:5})
    } else if(gap(s.lamp)>(plan===0 ? .5 : STILTS.reach-.5))walk(s.lamp)
    if(!ready)return keys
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
