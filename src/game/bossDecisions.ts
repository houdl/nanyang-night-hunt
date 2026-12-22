import type { Battle, Boss } from './combat.ts'
import type { HitCause } from './combatStats.ts'
import type { BossObservation } from './bossDirector.ts'
import type { PursuitQuestion } from './pursuit.ts'
import { bossTactics, dragonChoices, dragonNames, hauntNames, KEEP_FOLLOW, skillNames, stiltMoves, twinNames } from './bossTactics.ts'

export type BossDecision={
  time:number,boss:string,observation:string,choice:string,
  source:'model'|'cache'|'local',status:string,executed:boolean,damage?:number,regular?:true
}

// 每个世界席位只取一条实时指令。完整时间线只随结算帧下发，换关时不继承。
type Book={lines:BossDecision[],latest:Partial<Record<0|1,BossDecision>>,call?:BossDecision}
const reviews=new WeakMap<Battle,Book>()
const casting=new WeakMap<Boss,BossDecision>()
const feedback=new WeakMap<BossDecision,string>()
function append(s:Battle,line:BossDecision,slot?:0|1) {
  const book:Book=reviews.get(s)??{lines:[],latest:{}}
  line.time=Math.round(line.time*100)/100
  book.lines.push(line)
  if(slot!==undefined)book.latest[slot]=line
  reviews.set(s,book)
  return line
}
export function finishBossDecisions(s:Battle) {
  const book=reviews.get(s)
  if(!book || s.status==='playing')return
  s.bossReview=book.lines
  reviews.delete(s)
}
export function bossDecisions(s:Battle):BossDecision[] {
  return s.bossReview??[]
}

// 后续预选不抢走正在施放的招式。复制单条快照，让已发出的画面和结算记录互不改写。
export function liveBossDecision(s:Battle,id:0|1):BossDecision|undefined {
  const b=id===0?s.boss:s.twin
  if(!b || !b.hp || s.status!=='playing')return
  const line=(b.action!=='escape' && casting.get(b)) || reviews.get(s)?.latest[id]
  if(line)return {...line,status:feedback.get(line)??line.status}
}

// 与结算相同，仅计本关所有首领的常规模型建议。缓存、求援与保留原轮换不算新指令。
export function liveBossOrders(s:Battle) {
  let total=0,used=0
  for(const d of reviews.get(s)?.lines??bossDecisions(s)) {
    if(!d.regular || d.source!=='model')continue
    total++
    if(d.executed)used++
  }
  return {total,used}
}

function observation(o:BossObservation) {
  const gap=o.gap?'距目标约 '+o.gap+' 米':'目标已贴身'
  if(o.stage===4) {
    const pair=o.partner?'两人相距约 '+o.pairGap+' 米':gap
    const activity=o.heals?'猎人受到治疗 '+o.heals+' 次':o.petHits?'灵宠命中 '+o.petHits+' 次':'安全圈半径约 '+o.radius+' 米'
    return pair+'，'+activity
  }
  if(o.stage===3)return gap+'，'+(o.lampGap===99?'飞头距躯体约 '+o.bodyGap+' 米':o.lampGap?'搭档距灯约 '+o.lampGap+' 米':'搭档在灯旁')
  if(o.stage===2) {
    const movement=o.side?'目标侧移约 '+o.side+' 米':'目标几乎没有侧移'
    return movement+'，'+(o.oily?'正踩在油上':o.sand?'地面已铺沙':gap)
  }
  if(o.team) {
    const move=o.team.allyMove??o.team.allyNext
    const ally=twinNames[1-o.team.self]
    return '两人相距约 '+o.team.playerGap+' 米，'+(move?ally+(o.team.allyMove?'正使出':'准备')+skillNames[move]:gap)
  }
  return gap+'，目标'+(o.dodges?'闪避 '+o.dodges+' 次':o.travel?'移动约 '+o.travel+' 米':'几乎没有移动')
}

export function recordBossChoice(s:Battle,boss:string,data:BossObservation,id:number,cached:boolean,slot:0|1) {
  if(data.stage===3 && id===KEEP_FOLLOW)return append(s,{time:s.time,boss,observation:observation(data),
    choice:'保留原轮换',source:cached?'cache':'model',status:'未改招',executed:false},slot)
  const choice=data.stage===4?dragonNames[dragonChoices[id]]:data.stage===3?hauntNames[stiltMoves[id]]:
    bossTactics[data.stage][id].name
  return append(s,{time:s.time,boss,observation:observation(data),choice,
    source:cached?'cache':'model',regular:true,status:'待起手',executed:false},slot)
}

// 模型只能建议。连招以对应计划的实际蓄力步数为准，妖术与龙招以模拟确认的起手为准。
export type TrackedChoice={line:BossDecision,id:number,plan?:Boss['plan'],damagedAt?:number,liveStep?:number}
export function trackBossChoice(s:Battle,b:Boss,entry:TrackedChoice,active:boolean) {
  const {line,id,plan}=entry
  const started=plan?.step && plan.step!==entry.liveStep
  if(plan?.step) {
    line.executed=true
    line.status=plan.step===1?'起手 1/2':'起手 2/2'
    if(started)feedback.delete(line)
    entry.liveStep=plan.step
  } else if(!plan && (s.stilts??s.lake)?.executing===id) {
    line.executed=true
    line.status='已起手'
  }
  // active 是上一模拟步的归属。面板在新招起手当帧切换，自动追击和本地插招不占用模型指令。
  const current=plan ? (started || active) && plan===b.plan && !b.frenzy && !b.oilCounter :
    (s.stilts??s.lake)?.executing===id && s.lake?.combo!==2
  if(current && (b.action==='windup'||b.action==='pounce'))casting.set(b,line)
  else if(casting.get(b)===line) {
    casting.delete(b)
    // 只确认当前动作已经结束。没有扣血可能是闪避、吸收或打断，不能一概报作落空。
    if(!feedback.has(line) && (!plan || plan.step===2))
      feedback.set(line,b.action==='stunned'?'被打断':'已收招')
  }
  // 用上一步的执行窗口匹配这一步扣血时记录的招式。致命帧可能已清掉施法状态；
  // 同名的后续轮换、巨龙自动追击、其它席位的首领和援军不能借用本次选择。
  if(!active || !line.executed || !s.events.length || entry.damagedAt===s.time)return
  const slot=b===s.boss?0:b===s.twin?1:undefined
  if(slot===undefined || b.frenzy || b.oilCounter || s.lake?.combo===2)return
  const move:HitCause=plan?bossTactics[s.alley?2:1][id].moves[plan.step-1]:
    s.stilts?stiltMoves[id]:dragonChoices[id]
  for(const e of s.events) {
    if((e.bossId??0)!==slot || e.aid || e.flood || e.petMove || e.shadeId!==undefined)continue
    if(e.type==='dragonBreak' && e.dragonMove===move && move==='storm')feedback.set(line,'雷链已断')
    if(e.type==='hauntBreak' && e.hauntMove===move)feedback.set(line,
      move==='thread'?'血丝已断':move==='gaze'?'避开凝视':'鬼火散尽')
    if(e.type==='hauntFail' && e.hauntMove===move)feedback.set(line,'未化解')
    if(e.type==='snare' && move==='breath')feedback.set(line,'藤网拦截')
    if(e.type==='slip' && plan)feedback.set(line,'铺沙截停')
    if(e.type==='guard' && e.target==='player')feedback.set(line,'猎人格挡')
    if(e.type==='evade' && e.target==='player')feedback.set(line,'猎人闪避')
    if(e.type!=='hit' || e.target!=='player' || !e.amount || e.amount<=0 || !e.cause)continue
    if(e.cause!==move && !(move==='rush' && e.cause==='return') && !(move==='pounce' && e.cause==='steal'))continue
    line.damage=(line.damage??0)+e.amount
    entry.damagedAt=s.time
  }
}

// 每个求援问题只对应一次采样。过时的模型回复不得替代规则判定所用的现场生命值。
const questions=new WeakMap<PursuitQuestion,string>()
export function rememberQuestion(q:PursuitQuestion,observation:string) {
  questions.set(q,observation)
}
const stages=['小鬼','油鬼仔','飞头降','珍尼湖巨龙']
const escaping=new WeakMap<Battle,BossDecision>()
export function recordPursuitChoice(s:Battle,q:PursuitQuestion,yes:boolean,source:BossDecision['source'],joint='') {
  const observed=questions.get(q)
  if(!observed)return
  questions.delete(q)
  const stage=s.aid?.stage??1
  const host=stage===1 && s.partner && s.twin?twinNames[q.bossId]:stages[stage-1]
  const guest=stages[stage]
  const call=q.kind==='call',answer=q.kind==='answer'
  const action=call ? yes?'向'+guest+'求援':'独自迎战' : answer ? yes?'支援'+host:'拒绝支援' : yes?'逃往雨巷':'决一死战'
  const pending=q.kind==='escape' && yes
  const status=pending?'仅建议':!yes?'已执行':call?'已发出':'已到场'
  // 夜市援军接替倒地小鬼的席位；雨巷和高脚屋的援军是场外投影，不占主将的位置。
  const slot=answer ? stage===1 && yes ? q.bossId===0?1:0 : undefined : q.bossId
  const line=append(s,{time:s.time,boss:answer?guest:host,observation:observed,
    choice:joint?action+' · '+joint:action,source,status,executed:!pending},slot)
  const book=reviews.get(s)!
  if(call)book.call=line
  if(answer && book.call) {
    feedback.set(book.call,yes?'援军已到场':'援军拒绝')
    book.latest[q.bossId]=book.call
  }
  if(pending)escaping.set(s,line)
}

export function startEscape(s:Battle) {
  const line=escaping.get(s)
  if(!line)return
  line.executed=true
  line.status='开始逃跑'
  escaping.delete(s)
}
