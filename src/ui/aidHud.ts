import type { Battle } from '../game/combat.ts'
import { AID, aidCap, aidName, inAidArea } from '../game/aid.ts'
import { STILTS } from '../game/stilts.ts'

export function aidBrief(stage:2|3) {
  const tip=stage===2
    ? `生命 ≤${AID.earlyHp*100}% 时可提前到 ${AID.earlyAt} 秒。红光落地前走出血咒圈。`
    : `点灯或站在灯架 ${STILTS.reach} 米内可减轻潮息伤害。`
  return `首领满 ${AID.callAt} 秒可向${aidName(stage)}求援。${tip}攻击首领可让援军下关带伤。`
}

export function aidResult(s:Battle) {
  const a=s.aid
  return s.status==='won' && a?.wounds ? `${aidName(a.stage)}下关入场时少 ${a.wounds} 点生命。` : ''
}

// 跟随本机视角的实际危险区。即使瞄准的是队友，站在潮息路径上仍需横移。
export function aidNotice(s:Battle) {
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
  const last=a.log.at(-1)
  if(!g || g.until<=s.time) {
    if(stage===2 && last && s.time-last.time<2 && (last.result==='拒绝支援' || last.result==='撤离'))
      return {name,status:last.result,tip:last.detail}
    return
  }
  const status=Math.max(1,Math.ceil(g.until-s.time-1e-9))+' 秒'
  const c=g.cast
  if(c && !c.resolved && c.hitAt>s.time) {
    const danger=!!s.player.hp && inAidArea(s,s.player)
    const countdown=(Math.ceil((c.hitAt-s.time)*10-1e-9)/10).toFixed(1)
    const tip=stage===2 ? '血咒 '+countdown+' 秒 · '+(danger?'离开圆圈':'留在圈外') :
      danger?'潮息 · 立刻横移':'潮息 · 避开直线'
    return {name:name+'瞄准'+(c.seat===0?'你':'队友'),status,tip,danger}
  }
  const tip='援军受反噬 '+a.wounds+'/'+aidCap(stage)
  if(stage===2 && last?.damage && s.time-last.time<1.6) {
    const [self,mate]=last.damage
    const result=self && mate?'命中两人':self?'命中你':mate?'命中队友':last.result
    return {name:'血咒'+result,status,tip}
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
