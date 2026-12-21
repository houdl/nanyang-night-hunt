import { AID, aidName, STILTS } from '../game/rules.ts'

export function aidBrief(stage:2|3) {
  const tip=stage===2
    ? `生命 ≤${AID.earlyHp*100}% 时可提前到 ${AID.earlyAt} 秒。走出血咒圈，拉绳可打断追击。`
    : `站在灯架 ${STILTS.reach} 米内可减轻潮息伤害，点灯可打断追击。`
  return `首领满 ${AID.callAt} 秒可向${aidName(stage)}求援。${tip}攻击首领可让援军下关带伤。`
}
