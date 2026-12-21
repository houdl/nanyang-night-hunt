import type { Battle } from './combat.ts'
import { liveBossDecision, liveBossOrders, type BossDecision } from './bossDecisions.ts'
import { livePetDecision, type PetDecision } from './petDirector.ts'

// 灵宠使用房间原始席位。首领使用世界编号，切换锁定目标无需再向房间提问。
export type LiveTactics = {
  pets:[PetDecision|null,PetDecision|null]
  bosses:[BossDecision|null,BossDecision|null]
  orders:{used:number,total:number}
}

// 记录会在原对象上补写起手、打断和伤害。只在值改变时复制，避免重复下发中文文本。
function sample<T extends PetDecision|BossDecision>(line:T|undefined,old?:T|null):T|null {
  if(!line)return null
  if(old && line.time===old.time && line.choice===old.choice && line.source===old.source &&
      line.observation===old.observation && line.status===old.status && line.executed===old.executed &&
      line.damage===old.damage && (!('boss' in line) || ('boss' in old && line.boss===old.boss)))return old
  return {...line}
}

export function liveTactics(s:Battle,old?:LiveTactics):LiveTactics|undefined {
  const a=sample(livePetDecision(s,0),old?.pets[0])
  const b=sample(s.partner && livePetDecision(s,1),old?.pets[1])
  const main=sample(liveBossDecision(s,0),old?.bosses[0])
  const twin=sample(s.twin && liveBossDecision(s,1),old?.bosses[1])
  const orders=liveBossOrders(s)
  if(!old && !a && !b && !main && !twin && !orders.total)return
  if(old && old.pets[0]===a && old.pets[1]===b && old.bosses[0]===main && old.bosses[1]===twin &&
    old.orders.used===orders.used && old.orders.total===orders.total)return old
  return {pets:[a,b],bosses:[main,twin],orders}
}
