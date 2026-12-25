import { ALLEY, inGuardArc, isMinyak, RULES, timeToImpact, type Battle, type Player } from '../game/combat.ts'
import { ambushMoves, bossTactics, responseNames, skillNames, dragonChoices, dragonPhaseNames, dragonNames, hauntNames, stiltMoves, toyolEmpowered, toyolPressing } from '../game/bossTactics.ts'
import { bossLabel } from '../game/battleLog.ts'
import { wildIntent } from './wildHud.ts'
import { LAKE } from '../game/lake.ts'

type Boss = Battle['boss']
const responses={paired:'反制抱团',still:'反制站桩',running:'拦截游走'}

function set(node: HTMLElement, text: string) {
  if (node.textContent!==text) node.textContent=text
}

function timed(node:HTMLElement, label:string, seconds:number) {
  node.hidden=!(seconds>0)
  if (!node.hidden) set(node,label+' '+Math.ceil(seconds)+'s')
}

export function bossPhase(b:Boss,alley:boolean) {
  if(!b.hp)return ''
  if(b.enraged)return '狂暴'
  if(b.kind==='penanggal'||b.kind==='naga'||b.kind==='pontianak'||b.kind==='harimau')return ''
  return !alley && toyolEmpowered(b)?'强化':''
}

const raisingGuard=(b:Boss)=>b.progress+1e-9<RULES.guardAt

// 格挡固定朝向，只拦截剑客正面的连斩和踏影。远程职业继续看各自的攻击提示。
export function guardHint(b:Boss,p:Player) {
  if(b.action!=='guard' || p.job!=='pendekar')return ''
  if(!inGuardArc(b,p))return '已绕开格挡，趁机进攻'
  return raisingGuard(b) ? '小鬼抬臂，停手或绕后' : '正面格挡中，绕后或等它收招'
}

export function lakeStrategy(state:Battle) {
  const lake=state.lake
  if(!lake)return
  const {phase,tactic,executing,move,follow,combo}=lake
  if(!state.boss.hp)return {status:'已击败',note:'风暴散去，湖面归静'}
  const {intel}=lake
  const sample=intel ? '选招时 · '+(intel.pairGap===99?'目标距龙 '+intel.gap+' 米':'两人相距 '+intel.pairGap+' 米')+'\n' : ''
  if(move) {
    const note=(executing===undefined?'':sample)+dragonNames[move]+(follow?' → '+dragonNames[follow]:combo===2?' · 追击':'')
    return {status:lake.response?responses[lake.response]:(executing===undefined?'本地':'AI 执行中'),note}
  }
  if(executing!==undefined && follow)return {status:'AI 执行中',note:'追击 · '+dragonNames[follow]}
  if(tactic!==undefined)return {status:'AI 已选招',note:sample+'准备'+dragonNames[dragonChoices[tactic]]}
  const {player:p,partner:q}=state
  const space=!q?'距你 '+Math.round(Math.hypot(p.x-state.boss.x,p.z-state.boss.z))+' 米':
    p.hp && q.hp?'猎人间距 '+Math.round(Math.hypot(p.x-q.x,p.z-q.z))+' 米':'剩余 1 人'
  return {note:space+' · '+(phase==='rage' || phase==='finish'?'半径 '+Math.round(lake.radius)+' 米':dragonPhaseNames[phase])}
}

export function stiltStrategy(state:Battle,pending:boolean) {
  const h=state.stilts
  if(!h)return
  if(!state.boss.hp)return {status:'已击败',note:'引魂灯重燃'}
  if(h.phase==='exposed') {
    let note=state.player.hp && state.partner?.hp?'月印将在下一轮转移':'失衡 · 集中攻击'
    if(h.tactic!==undefined)note='AI 预选 · '+hauntNames[stiltMoves[h.tactic]]
    else if(pending)note='AI 正在筹划下轮'
    return {status:'合体失衡',note}
  }
  if(h.cast)return {status:h.response?responses[h.response]:(h.executing!==undefined?'AI 执行中':'本地'),note:(h.light?'灯下反击 · ':'')+hauntNames[h.cast.move]}
  if(h.phase==='return')return {status:'回返',note:'灯火召回飞头'}
  if(h.light)return {note:'灯已亮 · 提防反击'}
  if(h.tactic!==undefined)return {status:'AI 已选招',note:'准备'+hauntNames[stiltMoves[h.tactic]]}
  return {note:'追击'+(h.marked===0?'你':'队友')+' · 分离减伤'}
}

// 右侧区分已排好的建议、本地反制与实际执行。反制期间计划保留，不能拿它预测下一招。
export function bossStrategy(b:Boss,alley:boolean,shades:number,executingAI:boolean) {
  if(!b.hp)return {status:'已击败',note:''}
  if(shades)return {note:'召出幻影，分散追击'}
  if(alley && b.oilCounter && (b.action==='windup' || b.action==='pounce')) {
    return {status:'本地反制',note:'识破站桩 · 三重油浪'}
  }
  if(alley && b.frenzy) {
    const note={1:'高速滑行 → 黑油旋刃',2:'黑油旋刃 → 三重油浪',3:'三重油浪'}[b.frenzy]
    return {status:'本地连击',note:b.frenzy+'/3 '+note}
  }
  if(b.action==='guard')return {
    status:'本地反制',note:raisingGuard(b)?'抬臂准备格挡近战':'挡住连斩或踏影就反击',
  }
  const response=b.toyol?.response
  if(response && (b.action==='windup' || b.action==='pounce')) {
    const note={
      ambushPair:'双鬼合击 1/2 · 分开站位',slamPair:'双鬼合击 2/2 · 离开落点',
      guard:'识别格挡 · 延迟落地',dodge:'识别闪避 · 预判落点',
      retreat:'识别后撤 · 横移避开眼纹圈',riposte:'格挡成功 · 避开扇形区域',
    }[response]
    return {status:'本地反制',note}
  }
  const {ambush,misses=0,retreats=0,predictedOrbit}=b.toyol??{}
  const retreat=ambush ? ambush.reason==='retreat' : retreats>=2
  const observed=predictedOrbit?'识别绕圈':retreat?'识别后撤':toyolPressing(b)?'连续命中 · 加速追击':''
  const count=misses?'落空 '+misses+' 次':''
  const pattern=observed ? observed+(count?' · '+count:'') : (misses>1?'连续':'')+count
  if(ambush) {
    const next=ambushMoves[ambush.step]
    const upcoming=next==='blink' ? '闪现封路' : next && skillNames[next]
    const move='封路 '+ambush.step+'/'+ambushMoves.length
    const reason=pattern || '变招封路'
    return {status:'本地反制',note:reason+'\n'+move+(upcoming?' → '+upcoming:'')}
  }
  const plan=b.plan
  if(plan && (plan.step<2 || executingAI)) {
    const combo=bossTactics[alley?2:1][plan.choice]
    const next=combo.moves[plan.step]
    const note=combo.name+(next?' → '+skillNames[next]:'　2/2')
    return {status:executingAI?'AI 执行中':'AI 已排招',note:pattern?pattern+'\n'+note:note}
  }
  if(alley) {
    if(b.action==='stunned')return {note:'失衡 · 油膜失效'}
    if(b.action==='recover')return {note:'收招 · 油膜失效'}
    if(b.skill==='return')return {note:'回程重新瞄准，方向已锁定'}
    if(b.feint)return {note:'蓝色虚影掩护真身滑行'}
    return {note:'油膜减伤 · 铺沙截停滑行'}
  }
  return {note:pattern || (toyolEmpowered(b)?'加速追击，蓄力缩短':'伺机扑击，夺取能量')}
}

// 上方只报招式、目标和剩余时间，距离或状态变化不能挤掉预警。
export function toyolIntent(b:Boss, multiple:boolean, shades:number) {
  if (!b.hp) return ''
  if (b.action==='escape') return '即将逃脱 '+Math.max(.1,b.duration*(1-b.progress)).toFixed(1)+' 秒'
  const victim=b.targetSeat===0?'你':'队友'
  if (shades) return multiple ? '瞄准'+victim : '幻影 × '+shades
  if (b.action==='guard') {
    const raising=raisingGuard(b)
    const left=((raising ? RULES.guardAt : 1)-b.progress)*b.duration
    return (raising?'准备格挡':'正面格挡')+' '+Math.max(.1,left).toFixed(1)+' 秒'
  }
  if (b.action==='windup' || b.action==='pounce') {
    const seconds=timeToImpact(b)
    const timing=seconds>0 ? ' '+seconds.toFixed(1)+' 秒' : ''
    if(b.toyol?.response)return responseNames[b.toyol.response]+timing
    if(b.skill==='blink' && b.toyol?.ambush?.step===1)return '闪现封路'+timing
    if(b.toyol?.predictedOrbit && b.skill==='blink')return '预判闪现'+timing
    if(b.toyol?.predictedOrbit && b.skill==='slam')return '预判重砸'+timing
    if (b.skill) return skillNames[b.skill]+timing
    if (b.predicted) return '预判'+(multiple?victim:'扑击')+timing
    if (multiple) return (b.stealing?'窃能 · ':'扑向')+victim+timing
    return (b.stealing?'窃能扑击':'扑击')+timing
  }
  if (b.action==='stunned') return multiple?'失衡 · 集火':'失衡　·　伤害提升'
  if (b.action==='flee') return '携能逃跑'
  if (b.action==='recover') return '破绽'
  if (b.enraged) return '狂暴追猎'
  return multiple?'追击'+victim:''
}

// 折返在回程预警出现时就已重新瞄准并锁线，不能再等到去程的锁定时刻。
export function alleyIntent(b:Boss) {
  if(!b.hp)return ''
  const timing=' '+Math.max(.1,(1-b.progress)*b.duration).toFixed(1)+' 秒'
  if(b.action==='stunned')return '失衡 · 伤害提升'+timing
  if(b.action==='recover') {
    if(b.frenzy===1)return '即将接黑油旋刃'
    if(b.frenzy===2)return '即将接三重油浪'
    return '破绽'
  }
  if(b.action!=='windup' && b.action!=='pounce')return '油膜护体'
  const stage=b.oilCounter?'识破站桩 · ':b.frenzy?b.frenzy+'/3 ':''
  const move=b.skill?skillNames[b.skill]:'高速滑行'
  if(b.action==='pounce')return stage+move
  if(b.skill==='spin' || b.skill==='jets')return stage+move+timing
  const locked=b.skill==='return' || b.progress>=ALLEY.lockAt
  const target=b.targetSeat===1?'队友':'你'
  return stage+move+' · '+(locked?'锁定':'追踪')+target+timing
}

export function enemyTitle(s:Battle,b:Boss) {
  const name=bossLabel(s,b)
  if(s.stilts || s.lake || s.grove || s.ridge)return name
  return name==='油鬼仔' || name==='小鬼' ? name : name+'小鬼'
}

export function enemyIntent(s:Battle,b:Boss) {
  if(s.grove || s.ridge)return wildIntent(s)
  if(s.lake) {
    if(!b.hp)return ''
    const {phase,move,follow}=s.lake
    if(move && (b.action==='windup'||b.action==='pounce')){
      const h=s.lake
      if(h.success)return dragonNames[move]+' · 已化解'
      const active=b.action==='pounce'
      if(active && (h.goal || move==='storm'))return dragonNames[move]
      const progress=move==='storm' && s.partner ?
        Math.hypot(s.player.x-s.partner.x,s.player.z-s.partner.z).toFixed(1)+' / '+LAKE.linkDistance+' 米' :
        h.goal && move!=='mirror'?h.meter+' / '+h.goal:''
      const countdown=Math.max(.1,b.duration*(1-b.progress)).toFixed(1)+' 秒'
      return [dragonNames[move],progress,active?'持续 '+countdown:countdown].filter(Boolean).join(' · ')
    }
    if(follow)return '准备追击 · '+dragonNames[follow]
    return dragonPhaseNames[phase]
  }
  if(s.stilts) {
    if(!b.hp)return ''
    const {phase,marked,light,cast}=s.stilts
    if(phase==='exposed')return '合体失衡 · '+Math.max(.1,b.duration*(1-b.progress)).toFixed(1)+' 秒'
    if(phase==='return')return '飞头回返'
    if(cast) {
      const {move,hits,goal,target}=cast
      const left=Math.max(.1,b.duration*(1-b.progress)).toFixed(1)+' 秒'
      const aim=target===0?'你':'队友'
      const meter=move==='gaze'?'石化 '+Math.floor(100*hits/goal)+'%':
        move==='thread'||move==='leech'||move==='ritual'?hits+' / '+goal:
        move==='wisps' && cast.fires?'剩 '+cast.fires.length+' 团':''
      const prep=move==='gaze'||move==='thread'||move==='leech'?'锁定'+aim:'蓄力'
      return [hauntNames[move],b.action==='windup'?prep:meter,left].filter(Boolean).join(' · ')
    }
    if(light)return '灯火引魂'
    return '月印 · 追击'+(marked===0?'你':'队友')
  }
  if(!isMinyak(s,b))return toyolIntent(b,!!s.twin,s.shades.length)
  if(!b.hp)return ''
  if(s.twin && b.action==='windup') {
    const seconds=Math.max(.1,(1-b.progress)*b.duration).toFixed(1)
    const attack=b.skill ? skillNames[b.skill] : '滑行'
    return attack+' '+seconds+' 秒'
  }
  return alleyIntent(b)
}

// 援军可能新增一席或替换倒地的小鬼。保留两个血条节点，按快照更新身份。
export function enemyBars(root: HTMLElement) {
  const template = root.querySelector<HTMLElement>('.foe')!
  const bars = Array.from({length:2},() => {
    const item = template.cloneNode(true) as HTMLElement
    const find = (selector:string) => item.querySelector<HTMLElement>(selector)!
    return {item,name:find('strong'),en:find('em'),hp:find('.boss-hp'),loss:find('.hp-loss'),lastHp:0,value:find('.boss-txt'),stagger:find('.stagger'),
      shadow:find('.shadow'),marked:find('.marked'),poison:find('.poison'),slowed:find('.slowed'),
      rage:find('.rage'),intent:find('.intent'),debuff:find('.debuff')}
  })
  root.replaceChildren(bars[0].item)
  return (state:Battle,foes:Boss[],target:number) => {
    const multiple=foes.length>1
    root.classList.toggle('multiple',multiple)
    const second=bars[1].item
    if(multiple && !second.parentNode)root.append(second)
    else if(!multiple && second.parentNode)second.remove()
    for (const [index, b] of foes.entries()) {
      const bar=bars[index]
      const oil=isMinyak(state,b)
      set(bar.name,enemyTitle(state,b))
      bar.en.hidden=multiple
      if(!multiple)set(bar.en,state.grove?'PONTIANAK':state.ridge?'HARIMAU JADIAN':state.lake?'NAGA TASIK CHINI':state.stilts?'PENANGGAL':oil?'ORANG MINYAK':'TOYOL')
      const dead=!b.hp
      const warning=b.action==='windup' || b.action==='pounce' || b.action==='guard' || b.action==='escape'
      bar.item.classList.toggle('locked',multiple && !dead && index===target)
      bar.item.classList.toggle('defeated',dead)
      set(bar.value,multiple && dead?oil && !state.alley?'已撤离':'已击败':Math.ceil(100*b.hp/b.maxHp)+'%')
      bar.item.classList.toggle('exposed',b.action==='stunned')
      const fraction=b.hp/b.maxHp
      if (fraction!==bar.lastHp || !bar.hp.style.transform) {
        bar.loss.classList.toggle('falling',fraction<bar.lastHp)
        bar.hp.style.transform=bar.loss.style.transform='scaleX('+fraction+')'
        bar.lastHp=fraction
      }
      const lake=state.lake
      const challenge=lake && b.action==='windup' && (lake.move==='storm'||lake.move==='coil'||lake.move==='doom')
      const haunt=state.stilts?.cast
      const progress=haunt && b.action==='pounce' && haunt.goal>0 &&
        (haunt.move==='thread'||haunt.move==='leech'||haunt.move==='ritual'||haunt.move==='gaze')
      const timing=(state.grove || state.ridge) && b.action==='windup'
      bar.item.classList.toggle('challenge',!!challenge || !!progress || !!timing)
      bar.item.classList.toggle('petrifying',haunt?.move==='gaze')
      const armor=timing?b.progress:progress?Math.min(1,haunt.hits/haunt.goal):challenge ? lake.move==='storm' && state.partner ?
        Math.min(1,Math.hypot(state.player.x-state.partner.x,state.player.z-state.partner.z)/LAKE.linkDistance) :
        (lake.meter??0)/(lake.goal??1) : b.stagger/b.maxStagger
      bar.stagger.style.transform='scaleX('+(dead?0:armor)+')'
      const phase=!dead && lake?.phase==='finish'?dragonPhaseNames.finish:bossPhase(b,oil)
      bar.rage.hidden=!phase
      set(bar.rage,phase)
      bar.debuff.hidden=dead || !(b.ward>0 || b.mark>0 || b.poison>0 || b.slow>0)
      if (!bar.debuff.hidden) {
        timed(bar.shadow,multiple?'影盾':'暗影护盾',b.ward)
        timed(bar.marked,multiple?'弱点':'弱点 +25%',b.mark)
        timed(bar.poison,'中毒',b.poison)
        bar.slowed.hidden=!b.slow
      }
      bar.intent.classList.toggle('warning',warning)
      set(bar.intent,enemyIntent(state,b))
    }
  }
}
