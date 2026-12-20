import type {Battle,Boss} from './combat.ts'
import {localPursuitChoice} from './pursuitDirector.ts'

export const PURSUIT={
  soloAt:20, duoAt:12, decisionTime:2, assistance:10, injuryCap:.2,
  escapeHp:.2, escapeTime:3, heal:.5,
} as const

export type PursuitDecision='call'|'answer'|'escape'
export type PursuitEntry={stage:1|2|3,time:number,name:string,result:string,detail:string}
export type PursuitQuestion={
  kind:PursuitDecision,bossId:0|1,until:number,answer?:boolean,source?:'model'|'cache'|'local'
}
export type PursuitState={
  wounds:number, log:PursuitEntry[], question?:PursuitQuestion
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
  delete run.hits
  pursuitLog(s,'油鬼仔撤离','−'+run.wounds,'伤势带入雨巷 · 上限 '+oil.maxHp*PURSUIT.injuryCap)
}

function ask(s:Battle,bossId:0|1,kind:PursuitDecision) {
  s.pursuit!.question={kind,bossId,until:s.time+PURSUIT.decisionTime}
}

function summon(s:Battle,id:0|1,createOil:()=>Boss) {
  const run=s.pursuit!
  const ghost=id===0?s.boss:s.twin!
  const oil=createOil()
  const slot=1-id
  oil.kind='minyak'
  oil.x=ghost.x<=0?5:-5
  oil.z=ghost.z<=0?3:-3
  oil.targetSeat=s.partner?.hp && (!s.player.hp || ghost.targetSeat===0) ? 1 : 0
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

// 同一模拟时钟裁决各关的模型回执，超时或断网只采用本地选择。
export function pursuitAnswer(s:Battle,q:PursuitQuestion) {
  if(q.answer===undefined && s.time+1e-9<q.until)return
  if(q.answer!==undefined && s.time<=q.until+1e-9)
    return {yes:q.answer,source:sources[q.source??'local']}
  return {yes:localPursuitChoice(s,q),source:sources.local}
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
      const {yes,source}=decision
      delete run.question
      if(q.kind==='call') {
        pursuitLog(s,'小鬼',yes?'请求支援':'独自迎战',source+' · 每趟只可求援一次')
        if(yes)ask(s,id,'answer')
        return
      }
      if(q.kind==='answer') {
        pursuitLog(s,'油鬼仔',yes?'接受求援':'拒绝支援',source+(yes?' · 最多助战 '+PURSUIT.assistance+' 秒':' · 留守雨巷'))
        if(yes)summon(s,id,createOil)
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
