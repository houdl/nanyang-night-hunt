import type { Battle, Player } from './combat.ts'

// 雨后巷道的两根绳索共用一袋沙。预警宽度为直径，lockAt 是蓄力动作的进度。
export const ALLEY = {
  ropeX: 2.6, ropeZ: 4, reach: 1.9, sandRadius: 2.45, sandTime: 4, cooldown: 8,
  bossHp: 1000, lockAt: .55, slideWidth: 2.4, slideSpeed: 27, slipTime: 2.65, stunTime: 2,
  windup: 1.5, firstWindup: 2.05, rageWindup: 1.1, damage: 24, rageDamage: 30,
  oilDamage: .55, oilStagger: .45, returnSpeed: 32,
  poolRadius: 1.5, poolTime: 5.5, maxPools: 3, oilSpeed: .65,
  frenzyGap: .35, frenzyCooldown: 12,
  focusTime: 3.5, focusRadius: 1.25, counterCooldown: 6, counterDamage: 36,
} as const

export const nearestRope=(p:{x:number})=>({x:p.x<0?-ALLEY.ropeX:ALLEY.ropeX,z:ALLEY.ropeZ})

export function nearRope(p:{x:number,z:number}) {
  return Math.hypot(Math.abs(p.x)-ALLEY.ropeX,p.z-ALLEY.ropeZ)<=ALLEY.reach
}

export function canPullSand(state: Battle, p: Player) {
  return state.status === 'playing' && state.alley?.cooldown === 0 && p.hp > 0 && nearRope(p)
    && (p.action === 'idle' || p.action === 'run' || p.action === 'attack' || p.progress === 1)
}

export function inOil(state:Battle, p:{x:number,z:number}):boolean {
  return state.alley?.pools?.some(pool=>pool.until>state.time && Math.hypot(pool.x-p.x,pool.z-p.z)<=ALLEY.poolRadius) ?? false
}

// 滑行和协同铺油共享寿命、数量上限与拉绳清场规则。
export function placeOil(state:Battle,p:{x:number,z:number}) {
  const pools=state.alley!.pools??=[]
  pools.push({x:p.x,z:p.z,until:state.time+ALLEY.poolTime})
  if(pools.length>ALLEY.maxPools)pools.shift()
}
