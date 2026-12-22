import type { Character } from './character'
import type { Battle, BattleInput } from './combat'
import type { Encounter } from './petPlans'
import type { AgentUsage } from './agentUsage'
import type { Stage } from './progress'
import { nightRoute } from './nightRoute.ts'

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
  readonly rttMs?: number
  hint: (encounter:Encounter,signal:AbortSignal)=>Promise<number|undefined>
  usage?: (value:AgentUsage)=>void
  tactics?: import('./liveTactics').LiveTactics
  send: (type: 'ready' | 'start' | 'retry' | 'next' | 'input', input?: BattleInput) => number | undefined
  update?: (frame?: Battle, ack?: number) => void
  ended?: (reason: string) => void
}

// 邀请仅携带房间号与关卡预览。连接成功后统一以服务器下发的房间为准。
export function roomInvitation(origin:string,code:string,room:Pick<Room,'stage'|'pursuit'>) {
  const url=new URL('/',origin)
  url.searchParams.set('room',code)
  if(room.stage!==1)url.searchParams.set('stage',String(room.stage))
  else if(room.pursuit)url.searchParams.set('pursuit','1')
  return url.href
}

export function readInvitation(params:URLSearchParams) {
  const code=params.get('room')
  if(!code || !/^\d{6}$/.test(code))return
  const stage=nightRoute.find(entry=>String(entry.stage)===params.get('stage'))?.stage??1
  return {code,stage,pursuit:stage===1 && params.get('pursuit')==='1'}
}

// 每份快照只归一个客户端使用。HUD、战斗镜头和事件都以自己为 0 号。
export function fromMySeat(state: Battle, seat: Seat) {
  if (seat === 1 && state.partner) {
    const host = state.player
    state.player = state.partner
    state.partner = host
    const swap = (id?: Seat) => id === undefined ? undefined : id === 0 ? 1 : 0
    const guest=state.aid?.guest
    if(guest?.cast)guest.cast.seat=swap(guest.cast.seat)!
    if(guest?.firstSeat!==undefined)guest.firstSeat=swap(guest.firstSeat)
    for(const entry of state.aid?.log??[]) {
      if(entry.damage)entry.damage=[entry.damage[1],entry.damage[0]]
      if(entry.interrupter!==undefined)entry.interrupter=swap(entry.interrupter)
    }
    if (state.stilts) {
      state.stilts.marked=swap(state.stilts.marked)!
      const cast=state.stilts.cast
      if(cast) {
        cast.target=swap(cast.target)!
        for(const fire of cast.fires??[])fire.seat=swap(fire.seat)!
      }
    }
    if (state.lake) {
      // 只翻转个人记录，浪墙、分身与碎岸保持世界坐标。
      const {contributed,nextHit}=state.lake
      if(nextHit)state.lake.nextHit=[nextHit[1],nextHit[0],nextHit[3],nextHit[2]]
      if(contributed)state.lake.contributed=[contributed[1],contributed[0]]
      state.lake.ready=[state.lake.ready[1],state.lake.ready[0]]
    }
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
  let stilts=next.stilts
  const prev=previous.stilts?.cast,cast=stilts?.cast
  if(stilts && prev && cast && cast.move===prev.move) {
    const point=<P extends {x:number,z:number}>(from:P,to:P)=>({
      ...to,x:from.x+(to.x-from.x)*k,z:from.z+(to.z-from.z)*k,
    })
    const copy={...cast}
    if(cast.walker && prev.walker)copy.walker=point(prev.walker,cast.walker)
    if(cast.fires)copy.fires=cast.fires.map(f=>{
      const old=prev.fires?.find(g=>g.id===f.id)
      return old?point(old,f):f
    })
    stilts={...stilts,cast:copy}
  }
  return {
    ...next,stilts,
    player:blendPlayer(previous.player,next.player),
    partner:previous.partner && next.partner ? blendPlayer(previous.partner,next.partner) : next.partner,
    boss:previous.boss.kind===next.boss.kind && !(next.lake?.move==='mirror' && previous.lake?.move!=='mirror')
      ? blend(previous.boss,next.boss) : next.boss,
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
