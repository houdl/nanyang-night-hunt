import type { Profession } from '../game/character'
import type { BattleEvent, Player, Boss } from '../game/combat.ts'
import { KITS, RULES } from '../game/rules.ts'

// 营地、协战和战斗使用同一套职业徽记。徽记为 24 格，技能为 32 格。
export const symbols = {
  pendekar: 'm7 19 4-4m-6-3 7 7m-3-6 8-9 4-1-1 5-8 8M5 17l2 2-3 2-1-1zM4 4l4 1 2 3-2 2-3-2zM16 16l5 5m-5-3 3-3',
  bomoh: 'M12 2 9 9 3 12l6 3 3 7 3-7 6-3-6-3zM12 9l-2 3 2 3 2-3zM4 3v4M2 5h4m14 12v4m-2-2h4',
  ranger: 'M5 20 21 4m-6 0h6v6M2 16l4 2 2 4m-5-9C4 7 8 4 12 3L21 13q-1 6-9 8M5 10l9 9',
  healer: 'M12 21C5 17 7 8 12 3c5 5 7 14 0 18ZM7 11 2 8q0 11 10 13 10-2 10-13l-5 3M12 21v-9',
}

const moves = {
  pendekar: {
    attack: ['m9 20 5 5m-9-3 8 7m-4-3-4 3-2-2 3-4m3-2L23 5l6-2-1 6-15 15m-1-2 12-13M6 7h6m-3-3v6', '贴身连斩，第三击重创敌人'],
    q: ['m16 3 11 5-1 10q-2 6-10 11-8-5-10-11L5 8zM16 9v13m-4-8 4-5 4 5', '受击前格挡，自动反击'],
    e: ['M3 25 19 8h-7l17-4-5 17v-8L9 28m0-12-4 4m11 4-5 5', '向目标突进，累积失衡'],
  },
  bomoh: {
    attack: ['M15 2c3 7-5 9-4 15l-4-5c-6 10 0 17 9 17s15-10 7-20l-1 6c-1-7-3-10-7-13ZM16 17l4 7-4 5-4-5Z','第三击蓄力爆炸，波及附近敌人'],
    q: ['M16 2 29 23H3ZM16 30 3 9h26ZM16 12l3 4-3 4-3-4Z','在目标脚下布阵，持续伤害并减速'],
    e: ['M18 3 6 19h9l-3 11 15-17H17l5-10ZM5 11l6-8m11 22 5-6','落雷延迟 0.75 秒，先缚阵再引雷'],
  },
  ranger: {
    attack: ['m4 25 14-14 3 3L7 28ZM18 11l10-8-7 11M8 21H3m8 3v5M9 10h5M6 14h4','第三击射出毒箭，目标中毒 3 秒'],
    q: ['M3 8 16 3l13 5-3 17-10 4-10-4ZM6 7l19 19M14 4l13 13M4 16l11 11M26 7 7 26M18 4 5 17m23-1L17 27','向前方撒网，截停扑击或滑行'],
    e: ['M28 15a12 12 0 1 1-11-11m6 11a7 7 0 1 1-6-6M15 17 28 4m-5 0h5v5M5 27l5-5','标记弱点 5 秒，全队伤害提升 25%'],
  },
  healer: {
    attack: ['M5 26Q5 8 28 4q-1 22-23 22ZM3 29 22 11M11 21v-6m5 1h6M3 6h6M6 3v6','第三击在落点留下毒雾，持续 3 秒'],
    q: ['M13 4h6v6h6v6h-6v6h-6v-6H7v-6h6ZM3 22q3-2 6 0m15 0q3 2 5 0M5 27q5-2 11 0t11 0','雾内立即回复 6 点，随后每秒回复 6 点，持续 4 秒'],
    e: ['M16 3 28 8q0 15-12 21Q4 23 4 8ZM11 22Q8 11 22 10q0 13-11 12Zm0 0 7-8','为自己和 7.5 米内队友提供 28 点护盾，持续 5 秒'],
  },
} as const

type Kit = (typeof KITS)[Profession]
export function actionList(job:Profession, kit:Kit) {
  const defs = moves[job]
  const button = (action:string, key:string, name:string, [icon,text]:readonly string[], cost=0, cd=0) => {
    const targeted=job==='bomoh' || (job==='ranger' && key==='E')
    const distance=action==='attack' ? kit.range : targeted ? RULES.castRange : 0
    const tip=distance ? distance+' 米内，'+text : text
    return {action,key,name,icon,tip,cost,cd}
  }
  return [
    button('attack','J',kit.attack,defs.attack),
    button('counter','Q',kit.q,defs.q,kit.qCost,kit.qCd),
    button('dash','E',kit.e,defs.e,kit.eCost,kit.eCd),
  ]
}

// 距离提示与躲避预警分开显示。幻影有独立的开场射程，不能拿本体的距离判断。
export function rangeHint(p:Player, b:Boss, shades:number, recent?:BattleEvent) {
  if (!p.hp || !b.hp || shades) return ''
  const gap=Math.hypot(p.x-b.x,p.z-b.z)
  const kit=KITS[p.job]
  if (recent?.type==='range' && gap>(recent.amount ?? RULES.castRange)) {
    return '技能超距 · '+(recent.amount ?? RULES.castRange)+' 米内'
  }
  if (b.ward>0 && gap>RULES.attackRange && p.job!=='pendekar') {
    return (recent?.type==='block'?'被挡 · ':'')+RULES.attackRange+' 米内穿盾'
  }
  return gap>kit.range ? kit.attack+'需在 '+kit.range+' 米内' : ''
}

// 输入仍用 attack/counter/dash；所有面向玩家的提示均以该职业的技能名为准。
export function guide(job:Profession, kit:Kit, touch:boolean) {
  const melee=job==='pendekar'
  const key=(k:string,name:string)=>touch ? name : k+' '+name
  const attack=key('J',kit.attack), q=key('Q',kit.q), e=key('E',kit.e)
  const gap=touch?'':' '
  const hold='按住'+gap+attack
  const dodge=touch?'侧闪':'空格侧闪'
  const sand=touch?'点拉绳铺沙':'按 F 铺沙'
  const opening=melee ? (touch?'点':'按 ')+e+'破阵' : hold+'，远程破阵'
  const pressure = {
    pendekar: e+'突进，'+hold,
    bomoh: q+'减速，再用'+gap+e,
    ranger: e+'标记弱点，'+hold,
    healer: '靠近至 '+kit.range+' 米内，'+hold,
  }[job]
  const defend=job==='bomoh' ? dodge+'避开红线' : dodge+'或'+gap+(job==='healer'?e:q)
  return {melee,attack,q,e,hold,dodge,sand,opening,pressure,defend}
}
