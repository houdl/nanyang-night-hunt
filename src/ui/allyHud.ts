import { allyTactics, marketAllyTactics } from '../game/allyDirector.ts'
import type { UsageBucket } from '../game/agentUsage.ts'
import { ALLEY, inSkillArea, isAreaSkill, sandProtects, type Battle } from '../game/combat.ts'
import { assistTask } from '../game/teamplay.ts'
import { focusOpening } from '../game/teamSupport.ts'

const sources={model:'模型',cache:'缓存',local:'本地'}
const directions=['引敌穿过巷心','一起攻击首领','靠近队友']

export function allyTokens(usage:UsageBucket) {
  const total=usage.unknown ? usage.total?'≥'+usage.total:'—' : String(usage.total)
  return total+' tokens'
}

// 客机的队友始终在 1 席。重连后只认当前控制权，不延用上个快照里的托管指令。
export function allyOrder(state:Battle,usage:UsageBucket,automated:boolean) {
  const {player:p,partner:mate,boss:b}=state
  if(!automated || state.stilts || state.lake || !mate?.hp || !p.hp || state.status!=='playing')return
  if(state.grove || state.ridge) {
    const g=state.grove,r=state.ridge
    const luring=r?.phase==='windup' && b.targetSeat===1
    const task=g?.phase==='chant'?'居中待命':g?.phase==='gather'?'返回安全圈':
      g?.phase==='recover'?'等待换位':luring?(r.strike===3?'引虎撞柱':'引开虎人'):
        r?.phase==='windup' || r?.phase==='pounce'?'避开爪痕':'集火'
    const cue=b.action==='stunned'?'趁失衡，一起集火':
      g?.phase==='chant' || g?.phase==='recover'?'留意逆风蕉叶':
      g?(g.broken?'真身旁集合':'站进亮环，避开红心'):
      b.targetSeat?'避开队友的路线':'第三扑引向石柱'
    return {task,source:'本地',tokens:allyTokens(usage),active:true,cue}
  }
  const order=mate.allyTactic && mate.allyTactic.until>state.time ? mate.allyTactic : undefined
  if(!state.alley && !order)return
  const tactics=state.alley?allyTactics:marketAllyTactics
  const task=order?tactics[order.choice]+(order.active?' · 执行中':' · 等时机'):'观察中'
  let source=order?sources[order.source]:''
  if(usage.pending)source+=(source?' · ':'')+'等待模型'
  const status={task,source,tokens:allyTokens(usage),active:!!order?.active}
  if(!state.alley && order) {
    const pair=b.hp && state.twin?.hp && b.kind!=='minyak' && state.twin.kind!=='minyak'
    const cue=mate.job==='healer' && mate.action==='castQ'?'靠近队友的回春雾':
      order.choice===0?(pair?'分开牵制双鬼':'留意首领预警'):directions[order.choice]
    return {...status,cue}
  }
  let cue=order?directions[order.choice]:state.time?'留意首领预警':'开战后选战术'
  const locked=b.action==='windup' && (b.skill==='return' || b.progress>=ALLEY.lockAt)
  const duty=assistTask(state,0)
  if(!b.hp && state.twin?.hp)cue='一起追击小鬼'
  else if(duty?.ready)cue='拉绳打断追击'
  else if(duty?.danger)cue='先离开血咒圈'
  else if(sandProtects(state,p))cue='准备一起集火'
  else if(b.action==='windup' && inSkillArea(b,p))cue='先离开预警区'
  else if(!isAreaSkill(b.skill) && (b.action==='pounce' || locked))cue='让开滑行路线'
  else if(duty?.kind==='rope')cue='你守绳，留意追击'
  else if(duty?.kind==='cover')cue='AI 守绳，留意血咒'
  else if(mate.job==='healer' && mate.action==='castQ')cue='靠近队友的回春雾'
  else if(focusOpening(state,0))cue='跟上队友，一起集火'
  return {...status,cue}
}
