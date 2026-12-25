import { AGENT_CONFIG } from './agentConfig.ts'
import type { Battle, BattleInput, Boss, Player } from './combat.ts'

// 只给本地携 AI 出战的队伍计时。战斗暂停时不走时，再战与追入雨巷都从头起算。
const teamworkTime=6
export type Teamwork={
  until:number, movedUntil:number, led?:true, nextLink:number, rescuedAt?:number,
  opening?:{id:0|1,until:number}, linkedAt?:number
}
export const beginTeamwork=():Teamwork=>({until:teamworkTime,movedUntil:0,nextLink:0})

export function covering(s:Battle) {
  return !!s.teamwork && !!s.partner?.hp && s.status==='playing' && s.time+1e-9>=s.teamwork.until
}

// 开局给搭档的六秒行动时间不算领队贡献。自保、倒地和石化期间不能合击或救援。
function cooperating(s:Battle,t:Teamwork) {
  return t.led && !covering(s) && !!s.partner?.hp && !s.partner.stoneUntil &&
    s.player.hp>0 && s.status==='playing'
}

// 队友在破绽期先手，玩家必须亲自打中同一目标。只增强这次命中，伤害仍受各关上限约束。
export function linkStrike(s:Battle,p:Player,b:Boss) {
  const t=s.teamwork
  if(!t || !cooperating(s,t) || (s.stilts && s.stilts.phase!=='exposed'))return false
  const id=b===s.twin?1:0
  if(p===s.partner) {
    if(s.time>=t.nextLink && (b.action==='stunned' || b.action==='recover' || b.mark>0)) {
      t.opening={id,until:Math.min(t.until,s.time+1.8)}
      t.nextLink=s.time+7
    }
    return false
  }
  if(t.opening?.id!==id || s.time+1e-9>=t.opening.until)return false
  delete t.opening
  t.linkedAt=s.time
  return true
}

export function rescueReady(s:Battle) {
  const {teamwork:t,player:p}=s
  return !!t && t.rescuedAt===undefined && !p.shield && p.hp<=p.maxHp*AGENT_CONFIG.urgentHpRatio && cooperating(s,t)
}

// 每关一次近距离接应。整轮伤害结算后才给盾，不能抵消致命伤，也不覆盖药师叶盾。
export function rally(s:Battle) {
  const {teamwork:t,player:p,partner:q}=s
  if(!t || !q || !rescueReady(s) || Math.hypot(p.x-q.x,p.z-q.z)>6)return
  t.rescuedAt=s.time
  p.shield=16
  p.shieldTime=4
  s.events.push({type:'rally',seat:0,target:'player',amount:p.shield,x:p.x,z:p.z})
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
  ))) {
    t.led=true
    t.until=s.time+teamworkTime
  }
}

// 保留避险、点灯和铺沙。月印持有者无法点灯，队友必须完成另一半分工。
export function defendOnly(input:BattleInput):BattleInput {
  if(!input.attack && !input.counter && !input.dash)return input
  return {...input,attack:false,counter:false,dash:false}
}
