import type { Battle, Player } from '../game/combat.ts'
import type { Seat } from '../game/duo.ts'
import type { AgentUsage, UsageBucket } from '../game/agentUsage.ts'
import { agentSummary } from '../game/agentSummary.ts'
import { liveBossOrders } from '../game/bossDecisions.ts'
import { combatStats } from '../game/combatStats.ts'
import { lossMoment, remainingPercent, reviewFacts, reviewText } from '../game/review.ts'
import { getProfession } from '../game/character.ts'
import { petSkills, type PetMove } from '../game/petCombat.ts'
import { petNames } from '../game/petPlans.ts'
import { petRoster } from './petLifeHud.ts'
import { showDecisions } from './decisions.ts'
import { battleClock } from './battleClock.ts'

// 评级只用于本关复盘，和竞速成绩、解锁条件无关。通关看承伤，未通关看首领剩余生命。
export function stageGrade(won:boolean,remaining:number,taken:number,maxHp:number,contributed:boolean) {
  if(!won)return remaining<=10?'B+':remaining<=30?'B':remaining<=60?'C':'D'
  if(!contributed || taken>maxHp/2)return 'A'
  return taken===0?'S':'A+'
}

export function damageSplit(hunter:number,pet:number) {
  const total=hunter+pet
  const share=total ? Math.round(100*hunter/total) : 0
  return {
    total, width:total ? 100*hunter/total : 0,
    hunter:total ? hunter+' · '+share+'%' : '0',
    pet:total ? pet+' · '+(100-share)+'%' : '0',
  }
}

// 同一招只占一行。每一次建议保留自己的观察窗口，避免把重叠的采样累加成整场移动量。
export function petReviewLines(player:Player,learned:string[],compact=false) {
  const lines:string[]=[]
  const {petStats:stats,petReviews:reviews=[]}=player
  if(stats)lines.push('出击 '+stats.casts+' 次　经验 +'+stats.hits+'　AI 指挥 '+stats.agent+' 次')
  const groups=new Map<PetMove,typeof reviews>()
  for(const r of reviews) {
    const group=groups.get(r.move)??[]
    group.push(r)
    groups.set(r.move,group)
  }
  for(const [move,group] of groups) {
    const used=group.filter(r=>r.used).length
    lines.push('AI 建议「'+petSkills[move].name+'」 · 执行 '+used+'/'+group.length+' 次')
    if(!compact)for(const r of group) {
      lines.push((group.length>1?(r.used?'已执行':'未执行')+' · ':'')+
        '你移动 '+r.walk+' 米，命中 '+r.strikes+' 次　首领移动 '+r.chase+' 米，出招 '+r.threats+' 次')
    }
  }
  if(learned.length)lines.push('本关新领悟',...new Set(learned))
  return lines
}

export function stageReview(state:Battle,seat:Seat) {
  if(state.status!=='won' && state.status!=='lost')return
  const stats=combatStats(state,seat)
  const won=state.status==='won'
  const remaining=remainingPercent(state)
  const split=damageSplit(stats.damage,stats.pet)
  const assists=state.tour?.current[seat].assists??0
  const teammate=state.partner && state.tour?.current[seat===0?1:0]
  const grade=stageGrade(won,remaining,stats.taken,state.player.maxHp,!!(split.total || assists))
  const threat=stats.lethal??stats.frequent
  return {
    stats,won,grade,remaining,split,assists,teammate,threat,moment:lossMoment(state,seat),
    warning:threat && (stats.lethal?'致命一击':'最常受击')+'　'+threat.boss+' · '+threat.move,
    rating:won?'胜利获得 A。有伤害或操作过机关时，承伤不超过最大生命的一半为 A+，零承伤为 S。':
      '按首领剩余生命评级。10% 以内为 B+，30% 以内为 B，60% 以内为 C，其余为 D。',
  }
}

// 首领选招与跨关决策共用计量。旧快照没有失败明细，无法还原尝试次数。
export function bossUsageLine(part:UsageBucket,crossing:boolean) {
  const d=part.decisions
  if(!d)return ''
  const attempts=part.calls+part.cache+d.off+d.limit+d.noReply+d.waiting
  const notes=[]
  if(d.invalid)notes.push('无有效建议 '+d.invalid+' 次')
  if(d.unmetered)notes.push('未返回用量 '+d.unmetered+' 次')
  const labels=['首领决策尝试 '+attempts+' 次'+(crossing?'（含跨关）':''),
    '模型调用 '+part.calls+' 次'+(notes.length?'（其中'+notes.join('，')+'）':'')]
  if(part.cache)labels.push('缓存命中 '+part.cache+' 次')
  if(d.limit)labels.push('限流 '+d.limit+' 次')
  if(d.off)labels.push('模型停用 '+d.off+' 次')
  if(d.noReply)labels.push('无模型回执 '+d.noReply+' 次')
  if(d.waiting)labels.push('等待回执 '+d.waiting+' 次')
  return labels.join('　')
}

// 只统计本关模型给出的常规战术。连招首次起手即算执行，未能出手的建议仍计入分母。
export function bossExecutionLine(state:Battle,coop:boolean) {
  const {total,used}=liveBossOrders(state)
  const rate=total?Math.round(100*used/total)+'%':'—'
  return (coop?'全房':'')+'本关首领常规选招（仅模型）　有效建议 '+total+' 条　实际起手 '+used+' 次　执行率 '+rate
}

// 本关贡献使用房间原始席位，灵宠指令使用已经翻转为本机视角的玩家。
export function createRecap(root:HTMLElement,partySeat?:Seat) {
  const seat=partySeat??0
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const curtain=get('curtain'),detail=get('recap-detail'),history=get('agent-history') as HTMLDetailsElement
  const hit=get('review-hit'),note=get('result-note'),record=get('record')
  const lessons=get('pet-lessons'),usage=get('usage-report')
  const bossUsage=root.ownerDocument.createElement('div')
  const bar=curtain.querySelector<HTMLElement>('.damage-bar')!
  const put=(id:string,value:number|string)=>{get(id).textContent=String(value)}

  function refresh(state:Battle,meter:AgentUsage) {
    if(detail.hidden)return
    const {cost,costNote,calls,total,petOrders,byRole,partial,pending,cache}=agentSummary(meter,state.player)
    const scope=(partySeat===undefined?'':'全房')+(state.pursuit && state.alley?'联战累计':'本关')
    put('ai-scope',scope+'调用 '+calls+' 次'+(cache?' · 缓存 '+cache+' 次':''))
    const roles=['首领 '+byRole.boss,'灵宠 '+byRole.pet,'提示 '+byRole.hint]
    if(byRole.ally || (state.partner && partySeat===undefined))roles.push('队友 '+byRole.ally)
    if(byRole.review)roles.push('复盘 '+byRole.review)
    put('recap-calls','调用　'+roles.join('　'))
    put('pet-orders',petOrders.total?'AI 指令执行 '+petOrders.used+'/'+petOrders.total+' · '+petOrders.rate:'')
    put('recap-tokens',total+' tokens')
    put('recap-price',cost)
    put('recap-price-note',costNote)
    const facts=reviewFacts(state,seat)
    const selected=meter.review?.results[seat]
    get('tactical-review').hidden=!facts
    if(facts) {
      const labels={model:'AI 建议',cache:'缓存建议',pending:'本地建议 · AI 分析中',local:'本地建议'}
      put('review-source',labels[selected?.source??'local'])
      const advice=reviewText(facts,selected?.focus??facts.choices[0])
      put('review-text',advice)
      note.hidden=!facts.won && !note.classList.contains('loss-moment') && !!note.textContent && advice.includes(note.textContent)
    }
    const model=meter.review?.model
    const entries=[['首领',meter.boss],['灵宠',meter.pet],['提示',meter.hint],['队友',meter.ally],['复盘',meter.review]] as const
    const parts=entries.flatMap(([name,p])=>{
      if(!p || !(p.calls || p.cache || p.partial || p.pending))return []
      const tokens=p.unknown ? p.total?'≥'+p.total:'—' : p.total
      return [name+' '+tokens+' tokens'+(p.cache && !p.decisions?'（缓存 '+p.cache+' 次）':'')]
    })
    put('recap-usage',(model?'复盘模型 '+model+'　':'')+parts.join('　'))
    const line=bossUsageLine(meter.boss,!!(state.pursuit || state.aid))
    if(line) {
      bossUsage.textContent=scope+'　'+line
      get('recap-usage').append(bossUsage)
    }
    put('recap-rate',cost==='—' || (!calls && !partial && !pending) ? '' :
      '按 MiniMax M3.1 Flash 公开价估算，每百万输入 ¥1、输出 ¥4。未计缓存折扣，实际费用以网关账单为准。')
  }

  function show(state:Battle,paused:boolean,learned:string[],best:number|null) {
    const view=paused?undefined:stageReview(state,seat)
    curtain.classList.toggle('settlement',!!view)
    for(const el of [get('result-rank'),get('result-clock'),get('recap'),get('tactical-review'),detail])el.hidden=!view
    history.open=false
    record.hidden=false
    note.hidden=false
    note.classList.toggle('loss-moment',!!view?.moment)
    hit.hidden=true
    if(!view) {
      history.before(lessons,usage)
      return
    }
    detail.append(lessons,usage)
    const {stats,grade,won,remaining,split,assists,teammate,threat,warning,rating,moment}=view
    const {mine,ally}=petRoster(state,seat)
    const p=state.player,pet=petNames[mine]
    put('result-grade',grade)
    get('result-rank').setAttribute('aria-label','本关评级 '+grade)
    get('result-rank').title=rating
    put('stage-time',state.time.toFixed(1)+' 秒')
    put('boss-left',won?(best?'个人最佳 '+best.toFixed(1)+' 秒':'首领已伏诛'):'首领剩余 '+remaining+'%')
    // 联战的记录行保留两个关卡各自的用时与合计，其他关卡用页首计时。
    record.hidden=!(state.pursuit && state.alley)
    put('recap-rating','本关评级 '+grade+'　'+rating)
    put('recap-boss-orders',bossExecutionLine(state,partySeat!==undefined))
    if(threat && warning && (!won || stats.lethal)) {
      hit.hidden=false
      hit.children[0].textContent=warning
      hit.children[1].textContent=won?'你倒地后，队友完成讨伐':'本关命中你 '+threat.hits+' 次'
      if(!won && !moment)note.textContent=threat.tip
    }
    if(moment) {
      const time=root.ownerDocument.createElement('time')
      time.textContent=(state.pursuit?'联战 ':'')+battleClock(moment.time)
      const next=root.ownerDocument.createElement('strong')
      next.textContent='下一局'
      note.replaceChildren(time,moment.event+'。',root.ownerDocument.createElement('br'),next,moment.next)
    }
    const frequent=stats.frequent
    const insight=moment && stats.lethal && moment.next!==stats.lethal.tip ?
      '致命一击　'+stats.lethal.move+'。'+stats.lethal.tip : ''
    put('recap-insight',insight+(frequent && (won || frequent.boss!==threat?.boss || frequent.move!==threat?.move)
      ? '最常受击　'+frequent.boss+' · '+frequent.move+' 命中你 '+frequent.hits+' 次。'+frequent.tip : ''))
    put('damage-total','伤害 '+split.total)
    put('hunter-name','你 · '+getProfession(p.job).name)
    put('pet-name','灵宠 · '+pet)
    put('hunter-damage',split.hunter)
    put('pet-damage',split.pet)
    bar.classList.toggle('empty',!split.total)
    bar.style.setProperty('--share',split.width+'%')
    put('recap-dodges',stats.evades)
    put('recap-special',p.job==='pendekar'?'格挡 '+stats.guards:'受击 '+stats.hits)
    put('recap-taken',stats.taken)
    const mate=get('teammate-damage')
    mate.hidden=!teammate
    if(teammate && ally && state.partner) {
      const label=partySeat===undefined?'AI 队友':'队友'
      mate.children[0].textContent=label+' · '+getProfession(state.partner.job).name+' '+teammate.damage
      mate.children[1].textContent='灵宠 · '+petNames[ally]+' '+teammate.pet
    }
    put('recap-assists',teammate && (assists || teammate.assists) ?
      '本关协作　你 '+assists+' 次　队友 '+teammate.assists+' 次' : '')
    const {casts=0,agent=0}=p.petStats??{}
    put('pet-progress',pet+'出击 '+casts+' 次 · 自主 '+(casts-agent)+' 次')
    showDecisions(root,state,partySeat,pet,learned)
  }
  return {show,refresh}
}
