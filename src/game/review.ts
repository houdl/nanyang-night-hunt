import type { Battle } from './combat'
import type { Seat } from './duo'
import type { Stage } from './progress'
import { bucket, metered, type AgentUsage, type ModelCall, type UsageReceipt } from './agentUsage.ts'
import { attacks, bossRemaining } from './combatStats.ts'
import { tactics } from './petPlans.ts'

type Focus='lethal'|'frequent'|'defense'|'offense'|'partner'|'pet'|'stage'
export type ReviewDecision={focus:Focus,source:'pending'|'local'|'model'|'cache'}

export function remainingPercent(s:Battle) {
  return s.status==='won'?0:Math.max(1,Math.ceil(100*bossRemaining(s)-1e-8))
}

// tour 始终按房间席位。客户端默认读本机玩家，房间替第二席复盘时显式传入 partner。
export function reviewFacts(s:Battle,seat:Seat,player=s.player) {
  const row=s.tour?.current[seat]
  if(!row || (s.status!=='won' && s.status!=='lost'))return
  const {evades,guards,taken,hits,lethal=null,frequent=null,counts}=row.defense
  const orders=player.petReviews??[]
  const stage:Stage=s.grove?5:s.ridge?6:s.lake?4:s.stilts?3:s.alley?2:1
  const frequentHits=frequent ? counts[frequent]??0 : 0
  const choices:Focus[]=[]
  if(lethal)choices.push('lethal')
  if(frequent && frequent!==lethal && frequentHits>=2)choices.push('frequent')
  if(s.partner && (row.assists || (stage>=2 && !row.damage)))choices.push('partner')
  if(taken || evades || guards)choices.push('defense')
  if(row.pet && !lethal)choices.push('pet')
  choices.push('offense','stage')
  return {
    stage,job:player.job,won:s.status==='won',seconds:Math.round(s.time),remaining:remainingPercent(s),
    damage:row.damage,pet:row.pet,assists:row.assists,evades,guards,taken,hits,
    petCasts:player.petStats?.casts??0,petOrders:orders.length,petUsed:orders.filter(r=>r.used).length,
    lethal,frequent,frequentHits,choices:choices.slice(0,3),
  }
}
export type ReviewFacts=NonNullable<ReturnType<typeof reviewFacts>>

// 模型只挑复盘重点，数字、实际招式以及应对方法都从同一份本关战绩和技能表拼出。
export function reviewText(f:ReviewFacts,focus:Focus) {
  const {stage,job,remaining,won}=f
  const close=!won && remaining<=30 ? '首领还剩 '+remaining+'% 生命。' : ''
  const defense=(f.evades?'你成功闪避 '+f.evades+' 次':'你没有成功闪避')+
    (job==='pendekar'?(f.guards?'，格挡 '+f.guards+' 次':f.evades?'，没有挡下攻击':'或格挡'):'')
  const mechanic=[
    '等小鬼扑空再反击，别在它蓄力时抢攻。',
    '提前铺沙，把油鬼仔的滑行路线引过沙地。',
    '引开飞头后点亮引魂灯，等它合体再进攻。',
    '灭世时集火龙珠，每名存活的猎人都要命中。',
    attacks.blossom[2],
    attacks.crash[2],
  ][stage-1]
  const cause=focus==='lethal'?f.lethal:focus==='frequent'?f.frequent:null
  if(cause) {
    const [,move,tip]=attacks[cause]
    const hit=cause===f.frequent && f.frequentHits>1 ?
      '你受击 '+f.hits+' 次，其中 '+f.frequentHits+' 次来自「'+move+'」。':
      focus==='lethal'?'你累计承伤 '+f.taken+' 点，最后被「'+move+'」击倒。':'「'+move+'」命中你 '+f.frequentHits+' 次。'
    if(job==='pendekar' && (cause==='pounce' || cause==='steal'))
      return close+defense+'。下次把回锋留给「'+move+'」，快被扑中时再出手。'
    return close+hit+tip
  }
  if(focus==='defense') {
    const advice=f.frequent ? attacks[f.frequent][2] : mechanic
    return defense+'，'+(f.taken?'累计承伤 '+f.taken+'。':'全程未掉血。')+advice
  }
  if(focus==='partner')return '你完成了 '+f.assists+' 次机关协作。'+mechanic
  if(focus==='pet')return '灵宠出击 '+f.petCasts+' 次，造成 '+f.pet+' 点伤害。灵宠就绪时，在 7.5 米内直接命中首领可触发出击。'
  if(focus==='offense') {
    const tip=stage===5 || stage===6?mechanic:tactics({stage,job,situation:'engage'})[0]+'。'
    return close+'你打出 '+f.damage+' 点伤害'+(f.pet?'，灵宠再添 '+f.pet+' 点':'')+'。'+tip
  }
  return (won?'本关用时 '+f.seconds+' 秒。':'首领还剩 '+remaining+'% 生命。')+mechanic
}

// 仅权威模拟端发起，按关卡与席位去重。结果随已有用量包返回，重连无须再次调用。
export async function requestReview(s:Battle,seat:Seat,ask:ModelCall<ReviewFacts>,signal:AbortSignal,changed:()=>void) {
  const player=seat===0?s.player:s.partner
  const meter=s.agentUsage
  if(!player || !meter || signal.aborted || meter.review?.results[seat])return
  const facts=reviewFacts(s,seat,player)
  if(!facts)return
  const review:NonNullable<AgentUsage['review']>=meter.review??={...bucket(),results:{}}
  const decision:ReviewDecision={focus:facts.choices[0],source:'pending'}
  review.results[seat]=decision
  let receipt:UsageReceipt|undefined
  try {
    const choice=await metered(()=>review,ask)(facts,signal,r=>{receipt=r})
    if(signal.aborted)return
    if(receipt?.model==='MiniMax M3.1 Flash')review.model=receipt.model
    if(receipt && (receipt.source==='model' || receipt.source==='cache') &&
      choice!==undefined && Number.isInteger(choice) && facts.choices[choice]) {
      decision.focus=facts.choices[choice]
      decision.source=receipt.source
    }
  } catch { /* 网络错误、超时沿用第一项本地建议。 */ }
  finally {
    if(decision.source==='pending')decision.source='local'
    if(!signal.aborted)changed()
  }
}
