import type { Battle } from '../game/combat.ts'
import { AID, aidCap, aidName, inAidArea } from '../game/aid.ts'
import { boundByThread } from '../game/haunt.ts'
import { jointName } from '../game/pursuit.ts'
import { canLightLamp, STILTS } from '../game/stilts.ts'
import { assistTask, type AssistTask } from '../game/teamplay.ts'

export function aidBrief(stage:2|3) {
  const tip=stage===2
    ? `生命 ≤${AID.earlyHp*100}% 时可提前到 ${AID.earlyAt} 秒。走出血咒圈，拉绳可打断追击。`
    : `站在灯架 ${STILTS.reach} 米内可减轻潮息伤害，点灯可打断追击。`
  return `首领满 ${AID.callAt} 秒可向${aidName(stage)}求援。${tip}攻击首领可让援军下关带伤。`
}

export function aidResult(s:Battle) {
  const a=s.aid
  return s.status==='won' && a?.wounds ? `${aidName(a.stage)}下关入场时少 ${a.wounds} 点生命。` : ''
}

// 追入雨巷后仍保留夜市战报，只读当前关的提案和已生效的合招。
export function jointNotice(s:Battle) {
  if(s.status!=='playing' || s.lake)return
  const run=s.alley || s.stilts ? undefined : s.pursuit
  const stage=s.aid?.stage??1
  const q=s.aid?.question??run?.question
  if(q?.kind==='answer' && q.proposal && q.until>s.time)
    return {name:jointName(stage,q.proposal),source:'提案'}
  const guest=s.aid?.guest
  const joint=guest && guest.until>s.time ? guest.joint :
    run?.assistUntil && run.assistUntil>s.time ? run.joint : undefined
  if(joint)return {name:jointName(stage,joint.plan),source:joint.source}
}

type Notice={name:string,status:string,tip:string,danger?:boolean,ready?:boolean,hint?:string}

export function nextStiltOrder(task?:AssistTask) {
  if(task?.kind==='lure')return {role:'下轮引开飞头',hint:'即将换印，向外引开飞头'}
  if(task?.kind==='lamp')return {role:'下轮守灯',hint:'即将换印，靠近灯架准备点灯'}
}

// 常规攻击期间只分配站位。追击真正起手后才提示按键，避免让人误以为机关能挡住前两发。
function assignment(s:Battle,task?:AssistTask) {
  if(s.stilts?.phase==='exposed')return nextStiltOrder(task)
  switch(task?.kind) {
    case 'rope':return {role:'你守绳',hint:'守在绳旁，准备打断追击'}
    case 'lamp':return canLightLamp(s,s.player)?{role:'你点灯'}:{role:'你守灯',hint:'守在灯旁，准备打断追击'}
    case 'lure':return {role:'引开飞头'}
    case 'cover':return s.alley?{role:'队友守绳',hint:'队友守绳，留意血咒'}:{role:'队友守灯'}
    case 'evade':return {role:'',hint:task.follow?(s.alley?'避开血咒落点':'避开潮息直线'):undefined}
  }
}

// 房间快照已经换成本机视角。即使瞄准的是队友，站在潮息路径上仍需横移。
export function aidNotice(s:Battle,touch=false):Notice|undefined {
  if(s.status!=='playing')return
  if(s.entryWounds && s.time<3)
    return {name:aidName(s.lake?3:2),status:'−'+s.entryWounds,tip:'上关助战，带伤入场'}
  const a=s.aid
  if(!a)return
  const {stage,guest:g,question}=a
  const name=aidName(stage)
  if(question)return question.kind==='call'
    ? {name:stage===2?'油鬼仔':'飞头降',status:'决策中',tip:'考虑向'+name+'求援'}
    : {name,status:'决策中',tip:'收到求援，等待回应'}
  const status=g && g.until>s.time?Math.max(1,Math.ceil(g.until-s.time-1e-9))+' 秒':'已撤离'
  const last=a.log.at(-1)
  // 临近撤离才打断时，下一份快照可能已没有援军。
  const interrupted=last?.result==='撤离'?a.log.at(-2):last
  if(interrupted?.result==='追击中断' && s.time-interrupted.time<1.6) {
    const who=interrupted.interrupter===undefined?'':interrupted.interrupter===0?'你':'队友'
    return {name:interrupted.name+interrupted.result,status,tip:who+interrupted.detail}
  }
  if(!g || g.until<=s.time) {
    if(stage===2 && last && s.time-last.time<2 && (last.result==='拒绝支援' || last.result==='撤离'))
      return {name,status:last.result,tip:last.detail}
    return
  }
  const c=g.cast
  const move=stage===2?'血咒':'潮息'
  const p=s.player
  const blocked=!p.hp?'已倒地':p.stoneUntil && p.stoneUntil>s.time?'石化中':boundByThread(s,p)?'血丝缠身':''
  const task=blocked?undefined:assistTask(s,0)
  const {role,hint}=assignment(s,task)??{}
  if(c && !c.resolved && c.hitAt>s.time) {
    const danger=task?.danger??(!!p.hp && inAidArea(s,p))
    const countdown=(Math.ceil((c.hitAt-s.time)*10-1e-9)/10).toFixed(1)
    const aimed='瞄准'+(c.seat===0?'你':'队友')
    const warning=(c.follow?'追击':move)+' '+countdown+' 秒 · '
    if(task?.ready) {
      const key=stage===2?(touch?'点按拉绳':'按 F 拉绳'):(touch?'点按引魂灯':'按 F 点灯')
      return {name:aimed+' · 可打断',status,tip:warning+key,ready:true,danger,hint:key+'，打断追击'}
    }
    const dodge=stage===2 ? (danger?'离开圆圈':'留在圈外') : (danger?'立刻横移':'避开直线')
    const title=role && (!danger || task?.kind==='cover') ? aimed+' · '+role : (stage===2?name:'巨龙')+aimed
    return {name:title,status,tip:warning+(blocked || dodge),danger,
      hint:task && danger ? stage===2?'先走出血咒圈':'横移躲开潮息' : hint}
  }
  const wounds='反噬 '+a.wounds+'/'+aidCap(stage)
  if(role)return {name:stage===2?'拉绳防追击':'点灯防追击',status,tip:role+' · '+wounds,hint}
  const tip='援军受'+wounds
  if(last?.damage && s.time-last.time<1.6) {
    const [self,mate]=last.damage
    const result=self && mate?'命中两人':self?'命中你':mate?'命中队友':last.result
    return {name:move+result,status,tip}
  }
  return {name:name+'助战',status,tip}
}

// 拉绳和点灯的提示都贴近猎人头顶。优先抬高按钮，给危险区内猎人的准星留出空间。
export function aidButtonY(s:Battle,view:{project:(p:{x:number,z:number},height:number)=>number[]},
  x:number,y:number,height:number) {
  const c=s.aid?.guest?.cast
  if(!c || c.resolved || s.time>=c.hitAt)return y
  const gap=30+Math.min(48,height*.045)
  let overlaps=false,top=y,bottom=y
  for(const p of [s.player,s.partner,s.boss]) {
    if(!p?.hp)continue
    const [px,py]=view.project(p,2.66)
    if(Math.abs(px-x)>=gap+38 || Math.abs(py-y)>2*gap)continue
    if(p!==s.boss && Math.abs(py-y)<gap && inAidArea(s,p))overlaps=true
    top=Math.min(top,py)
    bottom=Math.max(bottom,py)
  }
  if(!overlaps)return y
  return top-gap>=height*.25 ? top-gap : Math.min(height*.72,bottom+gap)
}
