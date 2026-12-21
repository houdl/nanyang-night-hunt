// 营地与战斗共用这些数值。这里只引用类型，避免选角时加载战斗模拟。
import type { Profession } from './character'

type Kit = {
  attack:string, q:string, e:string, range:number
  qCd:number, eCd:number, qCost:number, eCost:number
}
export const KITS: Record<Profession,Kit> = {
  pendekar: {attack:'连斩', q:'回锋', e:'踏影', range:2.45, qCd:3, eCd:3.5, qCost:20, eCost:30},
  bomoh:    {attack:'火符', q:'缚阵', e:'引雷', range:6, qCd:6, eCd:5, qCost:20, eCost:30},
  ranger:   {attack:'吹箭', q:'藤网', e:'追踪箭', range:7, qCd:6, eCd:7, qCost:20, eCost:25},
  healer:   {attack:'草药弹', q:'回春雾', e:'叶盾', range:5, qCd:10, eCd:12, qCost:25, eCost:30},
}
export const RUN_SPEED=5.8
export const CHARGE = {release:.66, radius:2.65, duration:.72} as const
const companions: Record<Profession,Profession> = {
  pendekar:'healer', healer:'pendekar', bomoh:'ranger', ranger:'bomoh',
}
export const companionFor = (job:Profession) => companions[job]

export const RULES = {
  speed: RUN_SPEED, attackRange: KITS.pendekar.range, attackEnergy: 6, castRange: 7.5,
  dodgeCd: 1.25, dodgeTime: .36, dodgeDistance: 3.3,
  counterCd: KITS.pendekar.qCd, counterCost: KITS.pendekar.qCost, guardTime: .65,
  dashCd: KITS.pendekar.eCd, dashCost: KITS.pendekar.eCost, dashRange: 6, dashTime: .3,
  pounceWidth: 2.2, pounceTime: .32, firstWindup: 1.45, windupTime: 1.05, missRecovery: 1, stealAmount: 35,
  blinkGap: 4.2, retreatTime: .5, separationTime: 1.4,
  guardAt: .4, toyolGuardTime: 1, toyolGuardCd: 7, guardRecovery: .7,
  rageThreshold: .3, stunTime: 1.45, weaknessBonus: 1.6,
  shadeWindup: 1.7, shadePounce: .36, shadeWidth: 1.6,
  shadeDamage: 5, shadeBurst: 3.3, shadeReward: 30,
  duoBossHp: 880, duoShadeBurst: 4.1, twinDelay: .55, playerSpacing: 1.15,
} as const

export const PURSUIT={
  soloAt:20, duoAt:12, decisionTime:2, assistance:10, injuryCap:.2,
  escapeHp:.2, escapeTime:3, heal:.5,
} as const

export const STILTS = {
  bossHp: 1500, reach: 2, lure: 4.5, lightTime: 1, returnTime: .9, exposeTime: 4.5,
  huntDamage: .25, huntLimit: 100, chaseTime:.96,
} as const

export const AID={
  callAt:20, earlyAt:12, earlyHp:.5, duration:PURSUIT.assistance, injuryCap:.15,
  radius:2.05, halfWidth:1.15, followAt:7, hitGap:.55,
  curse:{starts:[.3,4],windup:1.1,launch:.3},
  tide:{starts:[.6,5],windup:1.55},
} as const

export const aidName=(stage:2|3)=>stage===2?'飞头降':'珍尼湖巨龙'
