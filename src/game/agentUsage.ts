import type { ReviewDecision } from './review'

type Source='model'|'cache'|'off'|'limit'|'error'
export type UsageReceipt={source:Source,input?:number,output?:number,total?:number,costMicros?:number,model?:string}
export type ModelCall<T>=(data:T,signal:AbortSignal,receipt?:(usage:UsageReceipt)=>void)=>Promise<number|undefined>
export type UsageBucket={
  input:number,output:number,total:number,partial:boolean,unknown:boolean,
  pending:number,cache:number,calls:number,last?:Source
  costMicros?:number|null
}
export type AgentUsage=Record<'pet'|'boss'|'hint'|'ally',UsageBucket> & {
  review?:UsageBucket & {results:Partial<Record<0|1,ReviewDecision>>,model?:string}
}
export const bucket=():UsageBucket=>({input:0,output:0,total:0,partial:false,unknown:false,pending:0,cache:0,calls:0})
export const agentUsage=():AgentUsage=>({pet:bucket(),boss:bucket(),hint:bucket(),ally:bucket()})

// 联战只继承已收到的回执。上一关未完的请求不再等待，不能把残留的「分析中」带到雨巷。
export function carryUsage(meter:AgentUsage):AgentUsage {
  const next=structuredClone(meter)
  if(next.review)next.review.results={}
  for(const part of Object.values(next)) {
    if(part.pending)part.unknown=part.partial=true
    part.pending=0
    delete part.last
  }
  return next
}
const valid=(n?:number):n is number=>n!==undefined && Number.isSafeInteger(n) && n>=0

export function recordUsage(part:UsageBucket,receipt:UsageReceipt) {
  part.last=receipt.source
  if(receipt.source==='cache') {part.cache++;return}
  if(receipt.source==='off'||receipt.source==='limit')return
  const {input,output,total}=receipt
  if(valid(input))part.input+=input
  if(valid(output))part.output+=output
  // 缺少价格的明细不能按零元累计。纯总量回执只标记明细缺失，保留其他可估算的费用。
  if(valid(input)||valid(output)) {
    const cost=receipt.costMicros
    part.costMicros=part.costMicros!==null && valid(cost) ? (part.costMicros??0)+cost : null
  }
  if(!valid(input)||!valid(output))part.partial=true
  if(valid(total))part.total+=total
  else if(valid(input) && valid(output))part.total+=input+output
  else part.unknown=true
  if(receipt.source==='model'||valid(total)||valid(input)||valid(output))part.calls++
}

// 每次调用只接收一张用量回执。保留发起时的对象，重试后迟到的回执不会进入新一局。
export function metered<T>(current:()=>UsageBucket,request:ModelCall<T>,changed?:()=>void):ModelCall<T> {
  return async (data,signal,onReceipt)=>{
    const part=current()
    part.pending++
    let reported=false
    const report=(receipt:UsageReceipt)=>{
      if(reported)return
      reported=true
      recordUsage(part,receipt)
      onReceipt?.(receipt)
    }
    try {
      // 联机开场和等待队友时没有连续的战斗快照，先让两席看到正在等待的请求。
      changed?.()
      const choice=await request(data,signal,report)
      if(!reported) report({source:choice===undefined?'error':'model'})
      return choice
    } finally {
      if(!reported) report({source:'error'})
      part.pending--
      if(current()===part)changed?.()
    }
  }
}

export function requestChoice<T>(path:string):ModelCall<T>{
  return async(data,signal,report)=>{
    if(!['https:','http:'].includes(location.protocol)) {
      report?.({source:'off'})
      return
    }
    const response=await fetch(path,{method:'POST',signal,
      headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})
    const header=response.headers.get('X-Agent-Usage')
    if(header) {
      try {
        const receipt=JSON.parse(header)
        if(['model','cache','off','limit','error'].includes(receipt?.source))report?.(receipt)
      } catch { /* 计量异常不会阻止选招。 */ }
    }
    if(response.ok && response.status!==204)return (await response.json()).choice
  }
}

export function usageSummary(meter:AgentUsage) {
  const parts=Object.values(meter)
  const sum=(key:'input'|'output'|'total'|'pending'|'calls'|'cache')=>parts.reduce((n,b)=>n+b[key],0)
  const partial=parts.some(b=>b.partial)
  const unknown=parts.some(b=>b.unknown)
  const format=(n:number,missing:boolean)=>missing ? n ? '≥'+n : '—' : String(n)
  return {
    total:format(sum('total'),unknown),input:format(sum('input'),partial),output:format(sum('output'),partial),
    pending:sum('pending'),cache:sum('cache'),calls:sum('calls'),unknown,partial,
  }
}
