import type { Character } from './character'
import type { Battle, BattleInput } from './combat'
import type { Encounter } from './petPlans'
import type { AgentUsage } from './agentUsage'
import type { Stage } from './progress'

export type Seat = 0 | 1
export type Room = {
  stage: Stage
  pursuit?: boolean
  next: [boolean,boolean]
  phase: 'lobby' | 'intro' | 'ready' | 'active' | 'settled'
  characters: [Character, Character | null]
  connected: [boolean, boolean]
  retry: [boolean, boolean]
  round: number
}

export type Party = {
  code: string
  seat: Seat
  room: Room
  online: boolean
  hint: (encounter:Encounter,signal:AbortSignal)=>Promise<number|undefined>
  usage?: (value:AgentUsage)=>void
  send: (type: 'ready' | 'start' | 'retry' | 'next' | 'input', input?: BattleInput) => void
  update?: (frame?: Battle) => void
  ended?: (reason: string) => void
}

// 每份快照只归一个客户端使用。HUD、战斗镜头和事件都以自己为 0 号。
export function fromMySeat(state: Battle, seat: Seat) {
  if (seat === 1 && state.partner) {
    const host = state.player
    state.player = state.partner
    state.partner = host
    const swap = (id?: Seat) => id === undefined ? undefined : id === 0 ? 1 : 0
    if (state.stilts) state.stilts.marked = swap(state.stilts.marked)!
    // 小鬼的编号是世界坐标中的固定身份，只有玩家席位需要换算。
    for (const b of [state.boss, state.twin]) {
      if (!b) continue
      b.targetSeat = swap(b.targetSeat)
      b.stolenSeat = swap(b.stolenSeat)
      if(b.toyol?.melee)b.toyol.melee.seat=swap(b.toyol.melee.seat)!
      if (b.poisonSeat!==undefined) b.poisonSeat = swap(b.poisonSeat)
    }
    for (const orb of [state.orb, state.twinOrb]) if (orb) orb.seat = swap(orb.seat)
    for (const effect of [...state.shots,...state.fields]) effect.seat = effect.seat===0 ? 1 : 0
    for (const event of state.events) event.seat = swap(event.seat)
  }
  return state
}

// 两份相邻快照之间只平滑绘制位置和动作。生命、冷却、碰撞和事件始终取服务端结果。
export function tweenBattle(previous: Battle, next: Battle, fraction: number): Battle {
  if (fraction >= 1 || previous === next) return next
  const k = Math.max(0, fraction)
  function blend<T extends {x:number, z:number, yaw:number, action:string, progress:number}>(from:T, to:T) {
    if ('skill' in to && to.skill==='blink' && from.action==='windup' && to.action!=='windup') return to
    const angle = to.yaw - from.yaw
    return {
      ...to,
      x:from.x+(to.x-from.x)*k, z:from.z+(to.z-from.z)*k,
      yaw:from.yaw+Math.atan2(Math.sin(angle),Math.cos(angle))*k,
      progress:from.action===to.action && to.progress>=from.progress
        ? from.progress+(to.progress-from.progress)*k : to.progress,
    }
  }
  function blendPlayer(from:Battle['player'],to:Battle['player']) {
    const p=blend(from,to)
    const old=from.petLife,life=to.petLife
    if(old?.hp && life?.hp && old.revivedAt===life.revivedAt) {
      p.petLife={...life,x:old.x+(life.x-old.x)*k,z:old.z+(life.z-old.z)*k}
    }
    const last=from.petAttack, action=to.petAttack
    if(last && action && last.id===action.id && action.progress>=last.progress) {
      p.petAttack={...action,x:last.x+(action.x-last.x)*k,z:last.z+(action.z-last.z)*k,
        progress:last.progress+(action.progress-last.progress)*k}
    }
    const a=from.petTarget, b=to.petTarget
    if(a && b && a.key===b.key && a.x===b.x && a.z===b.z && b.progress>=a.progress) {
      p.petTarget={...b,progress:a.progress+(b.progress-a.progress)*k}
    }
    return p
  }
  return {
    ...next,
    player:blendPlayer(previous.player,next.player),
    partner:previous.partner && next.partner ? blendPlayer(previous.partner,next.partner) : next.partner,
    boss:previous.boss.kind===next.boss.kind ? blend(previous.boss,next.boss) : next.boss,
    twin:previous.twin && next.twin && previous.twin.kind===next.twin.kind ? blend(previous.twin,next.twin) : next.twin,
    shots:next.shots.map(shot=>{
      const old=previous.shots.find(item=>item.id===shot.id)
      if(!old) return shot
      return {...shot, x:old.x+(shot.x-old.x)*k, z:old.z+(shot.z-old.z)*k,
        progress:old.progress+(shot.progress-old.progress)*k}
    }),
    shades:next.shades.map(shade => {
      const old = previous.shades.find(s=>s.id===shade.id)
      return old ? blend(old,shade) : shade
    }),
  }
}
