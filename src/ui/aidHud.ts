import type { Battle } from '../game/combat.ts'
import { AID, aidCap, aidName, inAidArea } from '../game/aid.ts'
import { STILTS } from '../game/stilts.ts'

export function aidBrief(stage:2|3) {
  const tip=stage===2
    ? `生命 ≤${AID.earlyHp*100}% 时可提前到 ${AID.earlyAt} 秒。走出血咒圈。`
    : `点灯或站在灯架 ${STILTS.reach} 米内可减轻潮息伤害。`
  return `首领满 ${AID.callAt} 秒可向${aidName(stage)}求援。${tip}攻击首领可让援军下关带伤。`
}

export function aidResult(s:Battle) {
  const a=s.aid
  return s.status==='won' && a?.wounds ? `${aidName(a.stage)}下关入场时少 ${a.wounds} 点生命。` : ''
}

// 跟随本机视角的实际危险区。即使瞄准的是队友，站在潮息路径上仍需横移。
export function aidNotice(s:Battle) {
  if(s.status!=='playing')return
  if(s.entryWounds && s.time<3)
    return {name:aidName(s.lake?3:2),status:'−'+s.entryWounds,tip:'上关助战，带伤入场'}
  const a=s.aid
  if(!a)return
  const {stage,guest:g,question}=a
  const name=aidName(stage)
  if(question)return question.kind==='call'
    ? {name:stage===2?'油鬼仔':'飞头降',status:'决策中',tip:'考虑向'+name+'求援'}
    : {name,status:'决策中',tip:'收到求援，等待回应'}
  if(!g || g.until<=s.time)return
  const status=Math.max(1,Math.ceil(g.until-s.time-1e-9))+' 秒'
  const c=g.cast
  if(c && !c.resolved && c.hitAt>s.time) {
    const danger=!!s.player.hp && inAidArea(s,s.player)
    const tip=stage===2 ? danger?'血咒 · 离开圆圈':'血咒 · 留在圈外' :
      danger?'潮息 · 立刻横移':'潮息 · 避开直线'
    return {name:name+'助战',status,tip,danger}
  }
  return {name:name+'助战',status,tip:'攻首领 · 反噬 '+a.wounds+'/'+aidCap(stage)}
}
