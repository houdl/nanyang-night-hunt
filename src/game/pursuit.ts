import type {Battle,Boss} from './combat.ts'
import {localPursuitChoice} from './pursuitDirector.ts'
import {recordPursuitChoice,startEscape} from './bossDecisions.ts'

export const PURSUIT={
  soloAt:20, duoAt:12, decisionTime:2, assistance:10, injuryCap:.2,
  escapeHp:.2, escapeTime:3, heal:.5,
} as const

export type PursuitDecision='call'|'answer'|'escape'
export type JointPlan='relay'|'cutoff'
export type JointOrder={plan:JointPlan,source:string}
const plans={
  1:{relay:'窃能追击',cutoff:'滑行封路'},
  2:{relay:'油污血咒',cutoff:'血咒截路'},
  3:{relay:'牵魂潮息',cutoff:'截路潮息'},
} as const
export function jointName(stage:1|2|3,plan:JointPlan) {return plans[stage][plan]}
export type PursuitEntry={stage:1|2|3,time:number,name:string,result:string,detail:string}
export type PursuitQuestion={
  kind:PursuitDecision,bossId:0|1,until:number,answer?:boolean,source?:'model'|'cache'|'local'
  proposal?:JointPlan,plan?:JointPlan
}
export type PursuitState={
  wounds:number, log:PursuitEntry[], question?:PursuitQuestion
  joint?:JointOrder & {opened?:true}
  called?:boolean, assistUntil?:number, hits?:number
  decided?:boolean, preparing?:boolean, escaped?:boolean, firstTime?:number
}

// 种类跟随首领，地图只决定能否拉绳和留下油污。旧快照按原来的地图规则判断。
export function isMinyak(s:Battle,b:Boss) {
  return b.kind ? b.kind==='minyak' : !!s.alley
}

export function pursuitLog(s:Battle,name:string,result:string,detail:string) {
  s.pursuit?.log.push({stage:s.alley?2:1,time:s.time,name,result,detail})
}

export function withdraw(s:Battle) {
  const run=s.pursuit
  if(!run?.assistUntil || s.alley)return
  const oil=isMinyak(s,s.boss)?s.boss:s.twin!
  oil.hp=oil.stagger=oil.poison=0
  oil.action='dead'
  delete oil.poisonSeat
  delete oil.skill
  delete run.assistUntil
  delete run.joint
  delete run.hits
  pursuitLog(s,'油鬼仔撤离','−'+run.wounds,'伤势带入雨巷 · 上限 '+oil.maxHp*PURSUIT.injuryCap)
}

function ask(s:Battle,bossId:0|1,kind:PursuitDecision,proposal?:JointPlan) {
  s.pursuit!.question={kind,bossId,until:s.time+PURSUIT.decisionTime}
  if(proposal)s.pursuit!.question.proposal=proposal
}

function summon(s:Battle,id:0|1,createOil:()=>Boss) {
  const run=s.pursuit!
  const ghost=id===0?s.boss:s.twin!
  const oil=createOil()
  const slot=1-id
  oil.kind='minyak'
  oil.x=ghost.x<=0?5:-5
  oil.z=ghost.z<=0?3:-3
  const follow=run.joint?.plan==='relay'
  oil.targetSeat=s.partner?.hp && (!s.player.hp || ghost.targetSeat===(follow?1:0)) ? 1 : 0
  const p=oil.targetSeat ? s.partner! : s.player
  oil.yaw=Math.atan2(p.x-oil.x,p.z-oil.z)
  // 保留存活小鬼的编号，旧目标上的弹体和灵宠攻击不能转移到援军。
  s.shots=s.shots.filter(shot=>shot.bossId!==slot)
  for(const player of [s.player,s.partner]) {
    if(player?.petAttack?.bossId===slot)delete player.petAttack
  }
  if(slot===0)s.boss=oil
  else s.twin=oil
  run.hits=0
  run.assistUntil=s.time+PURSUIT.assistance
}

const sources={model:'模型',cache:'缓存',local:'本地'}

// 本地提案沿用同一套战术。援军可采纳提案，铺沙或血丝束缚时改为封路。
function localPlan(s:Battle,q:PursuitQuestion):JointPlan {
  if(s.alley?.sand || s.stilts?.cast?.move==='thread')return 'cutoff'
  if(q.proposal)return q.proposal
  const b=q.bossId?s.twin!:s.boss
  if(b.stealing || s.alley?.pools?.some(pool=>pool.until>s.time))return 'relay'
  if(s.alley)return b.action==='chase' || b.action==='stunned'?'cutoff':'relay'
  const apart=s.partner?.hp && s.player.hp && Math.hypot(s.player.x-s.partner.x,s.player.z-s.partner.z)>4
  const hunter=b.targetSeat?s.partner:s.player
  return apart || hunter?.action==='run' ? 'cutoff' : 'relay'
}

// 同一模拟时钟裁决各关的模型回执，超时或断网只采用本地选择。
export function pursuitAnswer(s:Battle,q:PursuitQuestion) {
  if(q.answer===undefined && s.time+1e-9<q.until)return
  const timely=q.answer!==undefined && s.time<=q.until+1e-9
  const yes=timely?q.answer!:localPursuitChoice(s,q)
  const originId=timely?q.source??'local':'local'
  const source=sources[originId]
  if(!yes || q.kind==='escape') {
    recordPursuitChoice(s,q,yes,originId)
    return {yes,source}
  }
  const joint:JointOrder=timely && q.plan ? {plan:q.plan,source} : {plan:localPlan(s,q),source:sources.local}
  const name=jointName(s.aid?.stage??1,joint.plan)
  const action=q.kind==='call'?'提议':joint.plan===q.proposal?'采纳':'选择'
  recordPursuitChoice(s,q,yes,originId,action+name)
  const origin=source===joint.source?source:source+'回应 · '+joint.source+'选招'
  return {yes,source,joint,detail:origin+' · '+action+name}
}

// 所有招式、持续伤害和灵宠命中结算完再确定逃脱。同帧击杀或失衡优先。
export function updatePursuit(s:Battle,createOil:()=>Boss) {
  const run=s.pursuit
  if(!run || s.alley || s.shades.length || run.assistUntil || s.status!=='playing')return
  if(s.boss.hp && s.twin?.hp)return
  const id=s.boss.hp ? 0 : 1
  const ghost=id===0?s.boss:s.twin
  if(!ghost?.hp || isMinyak(s,ghost))return
  if(ghost.action==='escape') {
    if(ghost.progress<1)return
    run.escaped=true
    pursuitLog(s,'小鬼逃脱','追入雨巷','剩余生命 '+ghost.hp+' · 全队追击')
    return
  }

  const low=ghost.hp<=ghost.maxHp*PURSUIT.escapeHp
  const q=run.question
  if(q) {
    // 求援回复抵达时若已进入逃跑阶段，旧决定作废。
    if(q.bossId!==id || (q.kind==='escape')!==low)delete run.question
    else {
      const decision=pursuitAnswer(s,q)
      if(!decision)return
      const {yes,source,joint,detail}=decision
      delete run.question
      if(q.kind==='call') {
        pursuitLog(s,'小鬼',yes?'请求支援':'独自迎战',detail??source+' · 每趟只可求援一次')
        if(joint)ask(s,id,'answer',joint.plan)
        return
      }
      if(q.kind==='answer') {
        pursuitLog(s,'油鬼仔',yes?'接受求援':'拒绝支援',detail??source+' · 留守雨巷')
        if(joint) {
          run.joint=joint
          summon(s,id,createOil)
        }
        return
      }
      pursuitLog(s,'小鬼',yes?'准备逃跑':'决一死战',source+' · 剩余生命 '+ghost.hp)
      if(yes)run.preparing=true
    }
  }

  if(run.preparing) {
    // 不允许用逃跑解除失衡，或吞掉偷能后本该掉落的能量球。
    if(ghost.action==='stunned' || ghost.action==='pounce' || ghost.action==='flee')return
    delete run.preparing
    delete ghost.plan
    delete ghost.skill
    delete ghost.predicted
    delete ghost.toyol
    ghost.ward=0
    ghost.stealing=false
    ghost.action='escape'
    startEscape(s)
    ghost.duration=PURSUIT.escapeTime
    ghost.progress=0
    pursuitLog(s,'即将逃脱',PURSUIT.escapeTime+' 秒','打出失衡或击杀可阻止逃脱')
  } else if(low && !run.decided) {
    run.decided=true
    ask(s,id,'escape')
  } else if(!low && !run.called && s.time+1e-9>=(s.partner?PURSUIT.duoAt:PURSUIT.soloAt)) {
    run.called=true
    ask(s,id,'call')
  }
}
