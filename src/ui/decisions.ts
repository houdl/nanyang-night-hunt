import { bossDecisions } from '../game/bossDecisions.ts'
import type { Battle } from '../game/combat'
import { combatStats } from '../game/combatStats.ts'
import type { Seat } from '../game/duo'
import { teamReview } from '../game/teamReview.ts'
import { battleClock } from './battleClock.ts'

const sources={model:'模型',cache:'缓存',local:'本地'}
export function decisionReport(s:Battle,partySeat?:Seat) {
  const team=teamReview(s,partySeat??0,partySeat!==undefined)
  const enemies=bossDecisions(s).map(d=>({
    role:'boss' as const,time:d.time,name:d.boss,source:d.source,
    observation:d.observation,tactic:d.choice,used:d.executed,
    result:d.status+(d.damage?' · '+(s.partner?'全队':'你')+'承伤 '+d.damage:''),
  }))
  const timeline=[...team.timeline,...enemies].sort((a,b)=>b.time-a.time)
  return {timeline,pet:team.pet,ally:team.ally,boss:enemies.at(-1)}
}

function element(tag:string,text:string) {
  const el=document.createElement(tag)
  el.textContent=text
  return el
}

// 首屏保留每一方最后一次决策。时间线记录下令时刻，结果来自结算时的实际执行记录。
export function showDecisions(root:HTMLElement,s:Battle,partySeat:Seat|undefined,petName:string,learned:string[]) {
  const {pet,ally,boss,timeline}=decisionReport(s,partySeat)
  const list=root.querySelector<HTMLElement>('#recap-decisions')!
  list.replaceChildren()
  function add(role:string,title:string,tactic:string,result:string,decision?:typeof timeline[number],detail?:string) {
    const row=document.createElement('div')
    row.dataset.role=role
    if(decision)row.append(element('time',battleClock(decision.time)+' · '+sources[decision.source]))
    row.append(element('b',title),element('strong',tactic),element('span',result))
    if(detail)row.append(element('small',detail))
    list.append(row)
  }
  const last=pet.latest
  if(last)add('pet',petName,last.tactic,last.result,last)
  else if(pet.total)add('pet',petName,'收到 '+pet.total+' 条指令','执行 '+pet.used+' 次')
  else add('pet',petName,s.player.petStats?.casts?'自主出击':'未出击','未收到 AI 指令')
  if(boss)add('boss',boss.name,boss.tactic,boss.result,boss,'观察到　'+boss.observation)
  else {
    const frequent=combatStats(s,partySeat??0).frequent
    if(frequent)add('boss',frequent.boss,frequent.move,'命中你 '+frequent.hits+' 次',undefined,'本关最常受击 · 无模型选招记录')
    else add('boss','首领','本地行动','无模型选招记录')
  }
  const mate=ally.latest
  if(mate)add('ally',mate.name.split(' · ')[0],mate.tactic,mate.result,mate,
    (partySeat===undefined?'队友':'托管期间')+'共执行 '+ally.used+'/'+ally.total+' 条指令')
  else if(s.partner && partySeat===undefined)add('ally','AI 队友','本地行动','未收到 AI 指令')
  const lessons=[...new Set(learned)]
  const lesson=root.querySelector<HTMLElement>('#recap-learned')!
  lesson.hidden=!lessons.length
  lesson.textContent=lessons.length?'新领悟 '+lessons.length+' 项　'+lessons.at(-1):''

  const record=root.querySelector<HTMLElement>('#decision-record')!
  record.hidden=!timeline.length
  const count=root.querySelector<HTMLElement>('#decision-count')!
  const more=ally.total>timeline.filter(d=>d.role==='ally').length
  count.textContent=timeline.length+' 条 · 最新在前'+(more?' · 每位队友保留最近 60 条':'')
  const log=root.querySelector<HTMLElement>('#decision-list')!
  log.replaceChildren(...timeline.map(d=>{
    const row=document.createElement('li')
    row.dataset.role=d.role
    const at=element('time',battleClock(d.time))
    const title=element('strong',d.name+' · '+d.tactic)
    const result=element('span',d.result)
    const source=element('small',sources[d.source])
    row.append(at,title,result,source,element('div',d.observation))
    return row
  }))
  log.scrollTop=0
}
