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

// 只供本地结算使用，和远程复盘的选项、回复分开。时间与战斗 HUD 一样，追入雨巷后接着夜市累计。
export function lossMoment(s:Battle,seat:Seat) {
  const m=s.tour?.current[seat].defense.moment
  if(s.status!=='lost' || !m)return
  const time=m.time+(s.pursuit?.firstTime??0)
  const show=(event:string,next:string)=>({time,event,next})
  if(m.kind==='theft')return show('小鬼窃走了你 '+m.amount+' 点能量',
    '第二扑锁定后侧闪。若被偷，趁小鬼逃跑时追击，打落能量球。')
  if(m.kind==='decoy')return show('你打中了花瓣指向的幻影','看逆风摇动的蕉叶，靠近到 2.45 米内普攻打断吟唱。')
  const hit=(event:string,next:string)=>show(event+'，损失 '+m.amount+' 点生命',next)
  switch(m.detail) {
    case 'sand':return hit('已铺沙，滑行仍先撞到你','让沙地隔在你和油鬼仔之间，等红线锁定再横移。')
    case 'bare':return hit('滑行命中时巷心没有沙','开场先拉绳铺沙。拉绳还在冷却时，等红线锁定再侧闪。')
    case 'broken':return hit('吟唱已断，你在安全圈外','打断后有 1.85 秒集合，留在真身周围 3.2 米内。')
    case 'chant':return hit('吟唱未打断，爆发时你没站进亮环','来不及打断时，站进亮环，避开红色圆心。')
    case 'aligned':return hit('第三扑对准了石柱，也击中了你','对准后等爪痕锁定，再横向闪出扑击路线。')
    case 'offLine':return hit('第三扑没对准石柱，击中了你','先站到虎人与石柱之间，等方向锁定再侧闪。')
  }
  switch(m.cause) {
    case 'night':return hit('百鬼夜行时你在灯圈外','天一黑就向灯架跑，留在 3.1 米内直到天亮。')
    case 'thread':return hit('血丝未能及时斩断','独行时连续普攻两次断丝。两人都在场时，由搭档靠近救人。')
    case 'storm':return hit('雷链爆发时两人相距不足 7 米','雷链连上后立即背向搭档跑，拉开 7 米再回头进攻。')
    case 'wave':return hit('巨浪经过时你没在缺口内','先横移到箭头指向的缺口，等浪墙经过再追龙首。')
    case 'mirror':return hit('龙魂分身未被识破','找水面有倒影的真身，进入 3.2 米内普攻。剑客要贴近到 2.45 米。')
    default:return hit('「'+attacks[m.cause][1]+'」命中你',attacks[m.cause][2])
  }
}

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
