import type { BossDecision } from '../game/bossDecisions.ts'
import type { PetDecision } from '../game/petDirector.ts'
import type { LogEntry } from '../game/battleLog.ts'
import type { Battle } from '../game/combat.ts'
import { bossTactics, dragonNames, hauntNames, skillNames, twinNames } from '../game/bossTactics.ts'
import { petSkills } from '../game/petSkills.ts'
import { LAKE } from '../game/lake.ts'
import { battleClock } from './battleClock.ts'

const sources={model:'模型',cache:'缓存',memory:'记忆',local:'本地'}
// 这里只解释技能规则。观察取自发起决策时的样本，结果取自实际出手，不能反推模型动机。
const effects=new Map<string,string>([
  [dragonNames.storm,'雷链相连，拉开 '+LAKE.linkDistance+' 米可挣断'],
  [dragonNames.breath,'火线横扫龙头前方'],
  [dragonNames.vortex,'牵引猎人，持续造成伤害'],
  [hauntNames.thread,'缠住猎人，普攻可断丝'],
  [hauntNames.gaze,'持续对视会被石化'],
  [hauntNames.wisps,'鬼火追踪，可引回反噬'],
])
for(const combo of [...bossTactics[1],...bossTactics[2]])
  effects.set(combo.name,combo.moves.map(m=>skillNames[m]).join(' → '))
for(const move of Object.values(petSkills))effects.set(move.name,move.description)

type Decision=PetDecision|BossDecision
type Local={line:LogEntry,observation:string}
export function tacticText(d:Decision,offset=0) {
  const hit=d.damage?'伤害 '+d.damage:''
  const result=d.status+(hit?' · '+hit:'')
  const [name,joint]=d.choice.split(' · ')
  return {
    name,source:sources[d.source],time:battleClock(d.time+offset),
    observation:d.observation,effect:joint??effects.get(name)??'',result,
    joint:!!joint,
    label:hit?'战果':/^(待|已起手|起手|已出击|开始逃跑|已发出)/.test(d.status)?'行动':'结果',
  }
}

export function orderRate({used,total}:{used:number,total:number}) {
  return total?Math.round(100*used/total)+'%':'—'
}
export function responseTime(ms?:number) {
  return ms===undefined?'—':ms<1000?ms+' ms':(ms/1000).toFixed(2)+' 秒'
}

// “准备同一目标”不等于接力。只有第二只灵宠已经跟招才显示出手顺序。
export function relay(s:Battle) {
  for(const attack of [s.player.petAttack,s.partner?.petAttack]) {
    if(attack?.follow)return '接力 · '+petSkills[attack.follow].name+' → '+petSkills[attack.move].name
  }
}

// 只在第二只小鬼已经起手后才宣告合击。第一击结束时仍可从追砸者确定顺序。
export function twinStrike(s:Battle) {
  if(!s.twin || s.status!=='playing')return
  const follow=[s.boss,s.twin].findIndex(b=>b.toyol?.response==='slamPair' &&
    (b.action==='windup' || b.action==='pounce'))
  if(follow>=0)return {name:twinNames[1-follow]+'闪袭 → '+twinNames[follow]+'追砸',source:'本地'}
}

function put(node:Element,value:string) {
  if(node.textContent!==value)node.textContent=value
}

export function tacticHud(list:HTMLElement) {
  const box=document.createElement('div')
  box.className='live-tactic'
  box.hidden=true
  box.innerHTML='<div><strong></strong><b></b><time title="选招时间"></time></div>'+
    '<p><small>观察</small><span></span></p><p><small>招式</small><span></span></p><p><small></small><span></span></p>'
  list.before(box)
  const [headline,seen,move,outcome]=box.querySelectorAll<HTMLElement>(':scope > *')
  const [name,source,time]=headline.children
  let previous:Decision|undefined,entry:LogEntry|undefined,last=''
  return (decision?:Decision,offset=0,local?:Local)=>{
    // liveTactics 只在内容变化时创建新条目。离线战报则在同一条目上更新结果。
    if(decision && previous===decision)return
    if(!decision && !previous && entry===local?.line && last===(entry?.result??''))return
    const changed=decision?previous?.time!==decision.time || previous.choice!==decision.choice ||
      previous.source!==decision.source : entry!==local?.line
    previous=decision
    entry=decision?undefined:local?.line
    last=entry?.result??''
    // 战报使用联战累计时间，模型回执使用本关时钟。
    const d:Decision|undefined=decision??(local && {choice:local.line.name,source:'local',time:local.line.time,
      status:local.line.result,executed:true,observation:local.observation})
    if(!d) {
      if(!box.hidden)box.hidden=true
      return
    }
    const line=tacticText(d,decision?offset:0)
    box.hidden=false
    put(name,line.name)
    put(source,line.source)
    put(time,line.time)
    put(seen.lastElementChild!,line.observation)
    put(move.firstElementChild!,line.joint?'协同':'招式')
    put(move.lastElementChild!,line.effect)
    move.hidden=!line.effect
    box.dataset.source=d.source
    if(changed && !matchMedia('(prefers-reduced-motion: reduce)').matches)
      box.animate([{opacity:.6,transform:'translateY(3px)'},{opacity:1,transform:'none'}],{duration:190})
    put(outcome.firstElementChild!,line.label)
    put(outcome.lastElementChild!,line.result)
  }
}
