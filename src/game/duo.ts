import type { Character } from './character'
import type { Battle, BattleInput } from './combat'

export type Seat = 0 | 1
export type Room = {
  stage: 1 | 2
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
    state.boss.targetSeat = swap(state.boss.targetSeat)
    state.boss.stolenSeat = swap(state.boss.stolenSeat)
    if (state.orb) state.orb.seat = swap(state.orb.seat)
    for (const event of state.events) event.seat = swap(event.seat)
  }
  return state
}

// 两份相邻快照之间只平滑绘制位置和动作。生命、冷却、碰撞和事件始终取服务端结果。
export function tweenBattle(previous: Battle, next: Battle, fraction: number): Battle {
  if (fraction >= 1 || previous === next) return next
  const k = Math.max(0, fraction)
  function blend<T extends {x:number, z:number, yaw:number, action:string, progress:number}>(from:T, to:T) {
    const angle = to.yaw - from.yaw
    return {
      ...to,
      x:from.x+(to.x-from.x)*k, z:from.z+(to.z-from.z)*k,
      yaw:from.yaw+Math.atan2(Math.sin(angle),Math.cos(angle))*k,
      progress:from.action===to.action && to.progress>=from.progress
        ? from.progress+(to.progress-from.progress)*k : to.progress,
    }
  }
  return {
    ...next,
    player:blend(previous.player,next.player),
    partner:previous.partner && next.partner ? blend(previous.partner,next.partner) : next.partner,
    boss:blend(previous.boss,next.boss),
    shades:next.shades.map(shade => {
      const old = previous.shades.find(s=>s.id===shade.id)
      return old ? blend(old,shade) : shade
    }),
  }
}
