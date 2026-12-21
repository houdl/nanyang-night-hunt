import type { Battle, Player } from '../game/combat'
import type { Seat } from '../game/duo'
import type { Profession } from '../game/character'
import { battleLog, bossLabel, type LogEntry } from '../game/battleLog'
import { type AgentUsage, type UsageBucket, usageSummary } from '../game/agentUsage'
import { isMinyak } from '../game/combat'
import { pursuitStrategy } from './pursuitHud'
import { aidNotice, jointNotice } from './aidHud'
import { bossPhase, bossStrategy, lakeStrategy, stiltStrategy } from './enemies'
import { allyTokens } from './allyHud'
import { petRoster, petVitals, teamPetCue } from './petLifeHud'
import { petNames, petSpecies } from '../game/petPlans'
import { petSkills } from '../game/petCombat'
import { battleClock } from './battleClock.ts'
import './agentHud.css'

type Tip={text:string,online:boolean,remembered?:boolean}
function set(el:Node,value:string) {
  if (el.textContent!==value) el.textContent=value
}
function status(usage:UsageBucket,picked:boolean) {
  if(usage.pending) return 'AI 分析中'
  if(usage.last==='limit') return 'AI 限流'
  if(usage.last==='off' || usage.last==='error') return '本地规则'
  if(picked) return 'AI 已选招'
  return usage.last ? '本地规则' : '观察中'
}

function feed(node:HTMLElement,title:string,pet?:Profession) {
  const mask='<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M3 3l7 6 6-3 6 3 7-6-3 12 1 6-11 9L5 21l1-6Z M8 15l6 2-2 3-4-5m16 0-6 2 2 3 4-5M13 23l3 2 3-2M16 10v3"/></svg>'
  node.innerHTML='<div class="agent-title">'+(pet?'':mask)+'<strong><i></i></strong><span></span></div>'+
    '<div class="agent-note"></div><ol></ol><div class="agent-total"></div>'
  if(pet) {
    node.dataset.pet=pet
    node.title=petSpecies[pet]+' · '+petNames[pet]
  }
  const find=(s:string)=>node.querySelector<HTMLElement>(s)!
  const role=find('strong i'),name=document.createTextNode(title)
  set(role,pet?'灵宠 · ':'首领 · ')
  find('strong').append(name)
  const list=find('ol')
  const rows=Array.from({length:5},()=>{
    const row=document.createElement('li')
    row.innerHTML='<time></time><b></b><em></em><span></span>'
    row.hidden=true
    list.append(row)
    return row
  })
  function update(items:LogEntry[]) {
    rows.forEach((row,i)=>{
      const item=items[i]
      row.hidden=!item
      if(!item)return
      const [at,name,result,detail]=row.children
      set(at,battleClock(item.time))
      set(name,item.name)
      set(result,item.result)
      set(detail,item.detail)
    })
  }
  return {role,name,status:find('.agent-title span'),note:find('.agent-note'),total:find('.agent-total'),update}
}

function petBar(before:HTMLElement,owner:string,kind:Profession) {
  const row=document.createElement('div')
  row.className='pet-life'
  row.innerHTML='<b><span></span></b><div role="meter" aria-valuemin="0"><i></i><span></span></div><strong></strong>'
  const [name,meter,status]=row.children
  set(name.firstChild!,owner)
  name.append(petNames[kind])
  meter.setAttribute('aria-label',owner+'的灵宠'+petNames[kind]+'生命')
  const bar=meter.firstElementChild as HTMLElement
  before.before(row)
  return (p:Player,time:number)=>{
    const v=petVitals(p,time)
    const value=v.hp+'/'+v.maxHp
    if(meter.lastChild!.textContent!==value) {
      set(meter.lastChild!,value)
      meter.setAttribute('aria-valuenow',String(v.hp))
      meter.setAttribute('aria-valuemax',String(v.maxHp))
      bar.style.transform='scaleX('+v.hp/v.maxHp+')'
    }
    if(row.dataset.tone!==v.tone)row.dataset.tone=v.tone
    set(status,v.status)
    return v
  }
}

export function createAgentHud(root:HTMLElement,initial:Battle,seat?:Seat,touch=false) {
  const coop=seat!==undefined
  const {mine:kind,ally}=petRoster(initial,seat)
  const log=battleLog()
  const pet=feed(root.querySelector('#pet-feed')!,petNames[kind],kind)
  const ownBar=petBar(pet.note,'我',kind)
  const allyBar=ally && petBar(pet.note,'队友',ally)
  const boss=feed(root.querySelector('#boss-feed')!,initial.twin?'双鬼':bossLabel(initial,initial.boss))
  const aid=document.createElement('div')
  aid.id='aid-notice'
  aid.hidden=true
  aid.innerHTML='<strong></strong><span></span><div role="status"></div>'
  const [aidName,aidStatus,aidTip]=aid.children
  const joint=document.createElement('div')
  joint.id='joint-plan'
  joint.hidden=true
  joint.innerHTML='<span>协同</span><b></b><strong></strong>'
  const [,plan,source]=joint.children
  boss.note.after(joint,aid)
  const report=root.querySelector('#usage-report')!
  const history=root.querySelector<HTMLDetailsElement>('#agent-history')!
  const summary=history.querySelector('summary')!
  const journal=history.querySelector<HTMLElement>('.journal')!
  const scope=coop?'全房':'本局'
  let hudRev=-1, journalRev=-1

  function render(state:Battle,meter:AgentUsage,tip?:Tip) {
    if(log.revision!==hudRev) {
      pet.update(log.pet)
      boss.update(log.boss)
      hudRev=log.revision
    }
    const {player:p,boss:b,twin}=state
    const life=ownBar(p,state.time)
    if(state.partner)allyBar?.(state.partner,state.time)
    const review=p.petReviews?.at(-1)
    // 休养前取消的指令仅留在战报里，归队后不再显示成待执行建议。
    const pick=review?.used || (p.petOrder?.source==='agent' && p.petOrder.until>=state.time) ? review : undefined
    set(pet.status,life.headline || (tip?.online?'AI 新领悟':tip?.remembered?'已掌握':
      meter.hint.pending?'AI 分析中':status(meter.pet,!!pick)))
    const suggestion=pick && (pick.used?'AI 已执行 · ':'AI 建议 · ')+petSkills[pick.move].name
    set(pet.note,life.note || teamPetCue(state) || tip?.text || suggestion || '命中首领后出击')
    set(pet.total,'出击 '+(p.petStats?.casts??0)+'　经验 +'+(p.petStats?.hits??0))
    const target=(!p.hp && state.partner ? state.partner : p).targetBoss
    const selected=twin?.hp && (!b.hp || target===1) ? twin : b
    const id=selected===b?0:1
    const oil=isMinyak(state,selected)
    const phase=bossPhase(selected,oil)
    // 极窄屏会收起“首领”前缀，强化和狂暴仍跟着当前目标的名字显示。
    set(boss.role,phase||state.lake?'':'首领 · ')
    set(boss.name,(phase?phase+' · ':'')+bossLabel(state,selected))
    const strategy=lakeStrategy(state) ?? stiltStrategy(state,meter.boss.pending>0) ??
      pursuitStrategy(state,selected) ?? bossStrategy(selected,oil,state.shades.length,log.executingAI(id))
    set(boss.status,strategy.status??status(meter.boss,false))
    set(boss.note,strategy.note)
    const tactic=jointNotice(state)
    joint.hidden=!tactic
    if(tactic) {
      set(plan,tactic.name)
      set(source,tactic.source)
    }
    const notice=aidNotice(state,touch)
    aid.hidden=!notice
    if(notice) {
      set(aidName,notice.name)
      set(aidStatus,notice.status)
      set(aidTip,notice.tip)
      aid.classList.toggle('danger',!!notice.danger)
      aid.classList.toggle('ready',!!notice.ready)
    }
    set(boss.total,scope+' '+usageSummary(meter).total+' tokens')
    return notice?.hint
  }

  function populate() {
    if(!history.open || journalRev===log.revision)return
    const all=[...log.pet.map(item=>({item,side:'灵宠'})),...log.boss.map(item=>({item,side:'首领'}))]
    all.sort((a,b)=>b.item.time-a.item.time)
    const offset=journal.scrollTop
    journal.replaceChildren(...all.map(({item,side})=>{
      const row=document.createElement('div')
      row.dataset.side=side
      row.innerHTML='<time></time><b></b><em></em><span></span>'
      const [at,name,result,detail]=row.children
      set(at,battleClock(item.time))
      set(name,side+' · '+item.name)
      set(result,item.result)
      set(detail,item.detail)
      return row
    }))
    journal.scrollTop=offset
    journalRev=log.revision
  }
  history.ontoggle=populate
  function review(meter:AgentUsage) {
    const usage=usageSummary(meter)
    const label=initial.pursuit && initial.alley ? (coop?'全房':'')+'联战累计' : scope
    const stats=[label+' '+usage.total+' tokens']
    if((initial.alley || initial.stilts || initial.lake) && (!coop || meter.ally.last || meter.ally.pending))stats.push('其中 AI 队友 '+allyTokens(meter.ally))
    stats.push('输入 '+usage.input,'输出 '+usage.output)
    if(usage.cache)stats.push('缓存 '+usage.cache+' 次')
    if(usage.pending)stats.push('等待 '+usage.pending+' 项')
    if(usage.partial)stats.push('部分用量未返回')
    set(report,stats.join('　'))
    const count=log.pet.length+log.boss.length
    const settled=!root.querySelector<HTMLElement>('#recap-detail')!.hidden
    history.hidden=!count && !settled
    const decisions=settled ? root.querySelector('#decision-list')?.childElementCount : 0
    set(summary,(decisions?'决策时间线 '+decisions+' 条　·　':'')+(settled?'详细战报':'本局战报')+(count?' '+count+' 条':''))
    populate()
  }
  function reset() {
    log.reset()
    hudRev=journalRev=-1
    history.open=false
    journal.replaceChildren()
  }
  return {kind,observe:log.observe,render,review,reset}
}
