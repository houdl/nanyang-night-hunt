import type { Profession } from './character'

export const petMoves = {
  pendekar:['claw','pounce','roar'],
  bomoh:['crescent','dust','eclipse'],
  ranger:['dive','feathers','gale'],
  healer:['ram','stomp','thorns'],
} as const satisfies Record<Profession,readonly string[]>
export type PetMove = typeof petMoves[Profession][number]
export type PetSource = 'agent'|'memory'|'local'
type Skill = {
  name:string, description:string, duration:number, radius:number,
  kind:'contact'|'projectile'|'area', damage:number[], stagger?:number
}

// 每段独立判定，面伤可同时波及两只小鬼。伤害和命中时刻不接受模型或客户端覆写。
export const petSkills:Record<PetMove,Skill> = {
  claw:     {name:'焰爪连撕',description:'突进后左右各挥一爪',kind:'contact',duration:1.16,radius:1.6,damage:[3,3]},
  pounce:   {name:'猛虎扑袭',description:'跃起重击，累积失衡',kind:'contact',duration:1.24,radius:1.6,damage:[8],stagger:4},
  roar:     {name:'震山吼',description:'近身咆哮，震伤周围敌人',kind:'area',duration:1.28,radius:2.8,damage:[6]},
  crescent: {name:'弦月刃',description:'振翅射出一道月刃',kind:'projectile',duration:1.12,radius:1.45,damage:[7]},
  dust:     {name:'流萤粉',description:'在落点洒下三段鳞粉',kind:'area',duration:1.4,radius:2.15,damage:[2,2,2]},
  eclipse:  {name:'月蚀爆',description:'引爆月印，打击范围内的敌人',kind:'area',duration:1.34,radius:2.65,damage:[7]},
  dive:     {name:'破空啄',description:'俯冲啄击，穿过暗影盾',kind:'contact',duration:1.12,radius:1.6,damage:[6]},
  feathers: {name:'三羽连射',description:'向目标连射三支飞羽',kind:'projectile',duration:1.26,radius:1.55,damage:[2,2,2]},
  gale:     {name:'季风旋',description:'卷起旋风，扫击一片区域',kind:'area',duration:1.28,radius:2.95,damage:[6]},
  ram:      {name:'藤甲冲撞',description:'冲向目标，累积失衡',kind:'contact',duration:1.14,radius:1.6,damage:[6],stagger:4},
  stomp:    {name:'大地重踏',description:'跳起踏地，震伤周围敌人',kind:'area',duration:1.32,radius:2.55,damage:[8]},
  thorns:   {name:'双生棘',description:'接连射出两枚荆刺',kind:'projectile',duration:1.18,radius:1.5,damage:[3,3]},
}
export const PET_COOLDOWN=3.9
export function petImpactAt(spec:Skill,i:number) {
  return (spec.kind==='area' && spec.damage.length===1 ? .56 : .5)+i*.12
}

export const PET_LIFE = {
  homeX:1.38, alleyZ:-1.35,
  maxHp:60, low:18, resume:36, reviveDelay:8, grace:1.5,
  dodgeCd:4.5, aidRange:5, aidCd:12, aidHp:12, regen:6,
} as const
