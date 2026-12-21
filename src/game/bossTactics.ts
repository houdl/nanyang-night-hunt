import type { Battle, Boss, BossSkill } from './combat.ts'

export const twinNames=['金瞳','紫瞳']
export const dragonChoices=['breath','storm','vortex'] as const
export const dragonPhaseNames={hunt:'巨龙苏醒',dive:'翻江倒海',rage:'天怒龙威',finish:'最终狂暴'} as const
export const dragonNames={
  wave:'滔天巨浪',coil:'盘龙绞杀',mirror:'龙魂分身',doom:'龙王灭世',
  breath:'焚湖龙息',storm:'双生雷链',vortex:'深渊漩涡',
} as const
export const hauntNames={
  thread:'血丝缠绕',leech:'吸血寄生',gaze:'摄魂凝视',night:'百鬼夜行',
  walker:'无头行尸',wisps:'鬼火追魂',ritual:'血祭重生',
} as const
export const stiltMoves=['thread','gaze','wisps'] as const
export const stiltPairs={thread:'walker',gaze:'night',wisps:'leech'} as const
// 只在飞头降还有可用后招且只剩一种新起手时，允许模型保留原轮换。
export const KEEP_FOLLOW=3
export const pairRange=4.8
export const ambushMoves=['blink','curse','claws','pounce'] as const
export const toyolEmpowered=(b:Boss)=>b.attacks>=2 && b.hp<=b.maxHp*.6
export const toyolPressing=(b:Boss)=>toyolEmpowered(b) && b.toyol?.hits===2
export const responseNames={
  ambushPair:'合击闪袭', slamPair:'合击追砸', guard:'延迟重砸', dodge:'截步重砸',
  retreat:'闪现封路', riposte:'格挡反击',
} as const
export type ToyolResponse=keyof typeof responseNames

export type ToyolMemory={
  misses:number, retreats:number, intercepts:number
  hits?:number
  defenses?:number
  dodgeSide?:number
  response?:ToyolResponse
  orbit?:number
  predictedOrbit?:true
  backing?:{x:number,z:number,time:number}
  melee?:{hits:number,until:number,seat:0|1}
  guardReadyAt?:number
  guardResult?:'block'|'flank'
  // 起手时记录目标位置和退路方向，出招后只用来判断是否后撤。
  start?:{x:number,z:number,yaw:number,dodgeSide?:number}
  ambush?:{reason:'retreat'|'miss',step:number}
  rearmAt?:number
}
export const skillNames:Record<BossSkill|'pounce'|'slide',string>={
  slam:'坠影重砸',claws:'裂月爪',curse:'噬灵环',blink:'闪现偷袭',
  spin:'黑油旋刃',jets:'三重油浪',rush:'折返滑行',return:'回身反冲',
  pounce:'扑击',slide:'滑行',
}

// 模型只能选组合编号。每一步仍使用原招式的距离、预警、命中和收招规则。
export const bossTactics = {
  1: [
    { name:'坠影追猎', moves:['slam','pounce'] },
    { name:'环刃封路', moves:['curse','claws'] },
    { name:'裂爪压阵', moves:['claws','slam'] },
  ],
  2: [
    { name:'旋刃截击', moves:['slide','spin'] },
    { name:'油浪折返', moves:['jets','rush'] },
    { name:'旋浪封巷', moves:['spin','jets'] },
  ],
} as const

// step 记录已进入蓄力的招数。保留完成的组合供战斗面板查看，后续决策可替换它。
export type BossPlan = {choice:number, step:number}

export function queueBossPlan(state:Battle,boss:Boss,choice:number):boolean {
  if(state.stilts || state.lake || state.status!=='playing' || !boss || (boss!==state.boss && boss!==state.twin) ||
      !boss.hp || boss.action==='dead' || boss.action==='escape' ||
      (boss.kind && (boss.kind==='minyak')!==!!state.alley)) return false
  const options=bossTactics[state.alley ? 2 : 1]
  if(!Number.isInteger(choice) || !options[choice]) return false
  if(boss.plan && boss.plan.step<options[boss.plan.choice].moves.length) return false
  boss.plan={choice,step:0}
  return true
}
