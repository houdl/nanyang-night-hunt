import type { Battle, BattleInput } from './combat.ts'

// 只给本地携 AI 出战的队伍计时。战斗暂停时不走时，再战与追入雨巷都从头起算。
const teamworkTime=6
export const beginTeamwork=()=>({until:teamworkTime,movedUntil:0})
export type Teamwork=ReturnType<typeof beginTeamwork>

export function covering(s:Battle) {
  return !!s.teamwork && !!s.partner?.hp && s.status==='playing' && s.time+1e-9>=s.teamwork.until
}

// 留两秒给猎人走位后停步出手。只认本人的直接命中、实际施放的技能和机关，
// 包括治疗与护盾。灵宠、反伤、持续毒伤、被首领推开和重复空翻不计入。
export function leadTeam(s:Battle,walked:boolean) {
  const t=s.teamwork,p=s.player
  if(!t || !s.partner?.hp || !p.hp)return
  if(walked || p.action==='dodge')t.movedUntil=s.time+2
  const ability=p.action==='dash' || p.action==='guard' || p.action==='castQ' || p.action==='castE'
  if(ability || s.events.some(e=>e.seat===0 && (
    e.type==='lamp' || e.type==='sand' || e.type==='resonate' || e.type==='interrupt' ||
    e.type==='hauntHit' || e.type==='shatter' ||
    (s.time<=t.movedUntil && e.type==='hit' && e.target==='boss' && !!e.impact)
  )))t.until=s.time+teamworkTime
}

// 保留避险、点灯和铺沙。月印持有者无法点灯，队友必须完成另一半分工。
export function defendOnly(input:BattleInput):BattleInput {
  if(!input.attack && !input.counter && !input.dash)return input
  return {...input,attack:false,counter:false,dash:false}
}
