import {usageSummary,type AgentUsage} from './agentUsage.ts'
import type {Player} from './combat'

function estimate(meter:AgentUsage,usage:ReturnType<typeof usageSummary>) {
  const parts=Object.values(meter)
  if(parts.some(p=>p.costMicros===null || (p.costMicros===undefined && (p.input||p.output)))) {
    return {cost:'—',costNote:'未配置价格'}
  }
  const incomplete=usage.partial || usage.pending>0 || parts.some(p=>p.total!==p.input+p.output)
  const micros=parts.reduce((n,p)=>n+(p.costMicros??0),0)
  if(!micros && incomplete)return {cost:'—',costNote:usage.pending?'等待用量返回':'部分用量未返回'}
  const cost=micros>0 && micros<100 ? '<¥0.0001' : '¥'+(micros/1_000_000).toFixed(4)
  return {cost,costNote:incomplete?'仅计已知明细':usage.calls?'按公开价估算':'无模型调用'}
}

// 模型调用按房间计量。缓存可以产生有效指令，执行率只看当前猎人灵宠实际收到的指令。
export function agentSummary(meter:AgentUsage,player:Pick<Player,'petReviews'>) {
  const usage=usageSummary(meter)
  const byRole={pet:meter.pet.calls,boss:meter.boss.calls,hint:meter.hint.calls,ally:meter.ally.calls,
    review:meter.review?.calls??0}
  const reviews=player.petReviews??[]
  const total=reviews.length,used=reviews.filter(r=>r.used).length
  const petOrders={total,used,rate:total?Math.round(100*used/total)+'%':'—'}
  return {...usage,...estimate(meter,usage),byRole,petOrders}
}
