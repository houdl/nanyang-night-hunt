import type { Battle, Player } from '../game/combat'
import type { Seat } from '../game/duo'
import type { Profession } from '../game/character'
import { battleLog, bossLabel, type LogEntry } from '../game/battleLog'
import type { AgentUsage, UsageBucket } from '../game/agentUsage'
import { agentSummary } from '../game/agentSummary'
import { liveTactics, type LiveTactics } from '../game/liveTactics'
import { orderRate, relay, responseTime, tacticHud, twinStrike } from './tacticHud'
import { isMinyak } from '../game/combat'
import { pursuitStrategy } from './pursuitHud'
import { aidNotice, jointNotice } from './aidHud'
import { bossPhase, bossStrategy, lakeStrategy, stiltStrategy } from './enemies'
import { wildStrategy } from './wildHud'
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
    '<div class="agent-note"></div><ol></ol><div class="agent-total">'+
    '<p><span></span><span></span></p><p><span></span><span></span></p></div>'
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
  const [total,extra,calls,latency]=node.querySelectorAll<HTMLElement>('.agent-total span')
  return {role,name,status:find('.agent-title span'),note:find('.agent-note'),tactic:tacticHud(list),
    total,extra,calls,latency,update}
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
  const label=initial.pursuit && initial.alley ? (coop?'全房':'')+'联战累计' : scope
  let hudRev=-1, journalRev=-1, nextRead=0
  let live:LiveTactics|undefined
  function totals(state:Battle,meter:AgentUsage) {
    const stats=agentSummary(meter,state.player)
    const orders=live?.orders
    set(pet.total,'出击 '+(state.player.petStats?.casts??0)+' · 经验 +'+(state.player.petStats?.hits??0))
    set(pet.extra,stats.petOrders.total?'指令执行 '+stats.petOrders.rate:'')
    set(pet.calls,(state.partner?'双宠':'灵宠')+'调用 '+meter.pet.calls+' 次')
    set(pet.latency,meter.pet.latencyMs===undefined?'':'最近 '+responseTime(meter.pet.latencyMs))
    set(boss.calls,'首领调用 '+meter.boss.calls+' 次')
    set(boss.latency,meter.boss.latencyMs===undefined?'':'最近 '+responseTime(meter.boss.latencyMs))
    set(boss.total,label+'调用 '+stats.calls+' 次 · '+stats.total+' tokens')
    set(boss.extra,stats.cost==='—'?'费用未知':stats.costNote==='仅计已知明细'?'部分 '+stats.cost:'约 '+stats.cost)
    set(bossRate,orders?.total?'模型起手 '+orders.used+'/'+orders.total+' · '+orderRate(orders):'')
  }
  const bossRate=document.createElement('p')
  boss.calls.parentElement!.after(bossRate)

  function render(state:Battle,meter:AgentUsage,tip?:Tip,remote?:LiveTactics) {
    // 单机按战斗时钟采样，房间只读服务器已确认的摘要。避免逐绘制帧重新统计费用。
    if(state.time>=nextRead || remote && remote!==live || hudRev!==log.revision) {
      nextRead=state.time+.16
      live=coop?remote:liveTactics(state,live)
      totals(state,meter)
    }
    if(log.revision!==hudRev) {
      pet.update(log.pet)
      boss.update(log.boss)
      hudRev=log.revision
    }
    const {player:p,boss:b,twin}=state
    const offset=state.pursuit?.firstTime??0
    const mine=live?.pets[seat??0]??undefined
    pet.tactic(mine,offset)
    const life=ownBar(p,state.time)
    if(state.partner)allyBar?.(state.partner,state.time)
    const review=p.petReviews?.at(-1)
    // 休养前取消的指令仅留在战报里，归队后不再显示成待执行建议。
    const pick=review?.used || (p.petOrder?.source==='agent' && p.petOrder.until>=state.time) ? review : undefined
    const link=relay(state)
    set(pet.status,life.headline || (link?'双宠接力':tip?.online?'AI 新领悟':tip?.remembered?'已掌握':
      meter.hint.pending || meter.pet.pending?'AI 分析中':mine?.source==='memory'?'记忆选招':
      mine?.source==='local'?'自主出击':mine?.executed?'AI 已执行':status(meter.pet,!!pick)))
    const suggestion=pick && (pick.used?'AI 已执行 · ':'AI 建议 · ')+petSkills[pick.move].name
    const petNote=life.note || link || teamPetCue(state) || tip?.text || (!mine && (suggestion || '命中首领后出击'))
    if(pet.note.hidden!==!petNote)pet.note.hidden=!petNote
    set(pet.note,petNote || '')
    const target=(!p.hp && state.partner ? state.partner : p).targetBoss
    const selected=twin?.hp && (!b.hp || target===1) ? twin : b
    const id=selected===b?0:1
    const choice=live?.bosses[id]??undefined
    boss.tactic(choice,offset,log.localBoss(id))
    const oil=isMinyak(state,selected)
    const phase=bossPhase(selected,oil)
    // 极窄屏会收起“首领”前缀，强化和狂暴仍跟着当前目标的名字显示。
    set(boss.role,phase||state.lake?'':'首领 · ')
    set(boss.name,(phase?phase+' · ':'')+bossLabel(state,selected))
    const strategy=wildStrategy(state) ?? lakeStrategy(state) ?? stiltStrategy(state,meter.boss.pending>0) ??
      pursuitStrategy(state,selected) ?? bossStrategy(selected,oil,state.shades.length,log.executingAI(id))
    set(boss.status,strategy.status??status(meter.boss,choice?.status==='待起手'))
    // 巨龙的选招采样和连招表已在战术中，顶部只保留当前动作和临场提示。
    const note=choice?strategy.note.split('\n').filter(text=>!text.startsWith('选招时') &&
      text!==choice.choice && text!=='准备'+choice.choice &&
      !(selected.plan && text.startsWith(choice.choice))).join('\n'):strategy.note
    if(boss.note.hidden!==!note)boss.note.hidden=!note
    set(boss.note,note)
    const tactic=jointNotice(state)??twinStrike(state)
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
  function review(meter:AgentUsage,state:Battle,remote?:LiveTactics) {
    const usage=agentSummary(meter,state.player)
    const stats=[label+' '+usage.total+' tokens']
    if(initial.partner && (!coop || meter.ally.last || meter.ally.pending))stats.push('其中 AI 队友 '+allyTokens(meter.ally))
    stats.push('输入 '+usage.input,'输出 '+usage.output)
    if(usage.cache)stats.push('缓存 '+usage.cache+' 次')
    if(usage.pending)stats.push('等待 '+usage.pending+' 项')
    if(usage.partial)stats.push('部分用量未返回')
    const count=log.pet.length+log.boss.length
    const settled=!root.querySelector<HTMLElement>('#recap-detail')!.hidden
    if(!settled) {
      const {calls,cost,costNote,petOrders}=usage
      const orders=(coop?remote:live)?.orders
      stats.push('模型调用 '+calls+' 次','预估 '+cost+'（'+costNote+'）')
      if(petOrders.total)stats.push('我的灵宠执行 '+petOrders.used+'/'+petOrders.total+' · '+petOrders.rate)
      if(orders?.total)stats.push('首领常规模型起手 '+orders.used+'/'+orders.total+' · '+orderRate(orders))
      for(const [role,part] of [['灵宠',meter.pet],['首领',meter.boss],['队友',meter.ally]] as const) {
        if(part.latencyMs!==undefined)stats.push(role+'最近响应 '+responseTime(part.latencyMs))
      }
    }
    set(report,stats.join('　'))
    history.hidden=!count && !settled
    const decisions=settled ? root.querySelector('#decision-list')?.childElementCount : 0
    set(summary,(decisions?'决策时间线 '+decisions+' 条　·　':'')+(settled?'详细战报':'本局战报')+(count?' '+count+' 条':''))
    populate()
  }
  function reset() {
    log.reset()
    nextRead=0
    live=undefined
    pet.tactic()
    boss.tactic()
    hudRev=journalRev=-1
    history.open=false
    journal.replaceChildren()
  }
  return {kind,observe:log.observe,render,review,reset}
}
