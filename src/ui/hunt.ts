import { groveGuarded, groveSkillLocked } from '../game/grove'
import { wildHint } from './wildHud'
import { nightRoute } from '../game/nightRoute'
import { localBattle } from '../game/localBattle'
import { covering } from '../game/challenge'
import { firstHunt } from './firstHunt'
import './firstHunt.css'
import type { GameAudio } from '../audio/gameAudio'
import { ALLEY, canPullSand, inOil, nearestRope, nearRope } from '../game/alley'
import { KITS, bosses, companionFor, inSkillArea, isAreaSkill, RULES, sandProtects, stepBattle, stepDuoBattle, timeToImpact } from '../game/combat'
import type { Battle, BattleEvent, Player } from '../game/combat'
import { duoTiming } from './duoTiming'
import { duoInput } from './duoInput'
import { movementPrediction } from './movementPrediction'
import { performanceHud } from './performanceHud'
import { comboDisplay } from './hitChain'
import type { Party } from '../game/duo'
import { cleared, previousStage, markCleared, recordWin, type LocalMode, type Stage } from '../game/progress'
import { agentUsage, carryUsage, metered, requestChoice } from '../game/agentUsage'
import { requestReview, type ReviewFacts } from '../game/review'
import { bossDirector, type BossObservation } from '../game/bossDirector'
import { createPursuitAlley, isMinyak } from '../game/combat'
import { pursuitDirector, requestPursuitOrder } from '../game/pursuitDirector'
import { dragonPhaseNames } from '../game/bossTactics'
import { bossLabel, hauntFeedback } from '../game/battleLog'
import { pursuitFirstCleared, pursuitHint, pursuitResult, pursuitTime } from './pursuitHud'
import { aidButtonY, aidResult } from './aidHud'
import { allyDirector, type AllyObservation } from '../game/allyDirector'
import { createAgentHud } from './agentHud'
import { allyOrder } from './allyHud'
import { allyCall } from './allyCall'
import { createPetGuide, requestHint } from '../game/pet'
import { petDirector, requestPetOrder } from '../game/petDirector'
import { browserLedger, petLedger } from '../game/petExperience'
import { petNames } from '../game/petPlans'
import { kindOfPet } from '../game/petCombat'
import { appearance, defaultCharacter, getProfession, palettes } from '../game/character'
import { createArena } from '../scene/arena.js'
import { INTRO } from '../scene/opening.js'
import { prologue } from './prologue'
import { startTourStage, trackTour } from '../game/tour'
import { combinedVictory, lakeHud, lakeReport } from './lakeHud'
import { stiltHud } from './stiltHud'
import { enemyBars, enemyTitle, guardHint } from './enemies'
import { controls } from './controls'
import { actionList, guide, rangeHint, symbols } from './skills'
import { battleClock as clock } from './battleClock.ts'
import { createRecap, petReviewLines } from './recap'
import { enterHunt, warmNext } from './expedition'
import './hunt.css'
import './performance.css'
import './recap.css'
import layout from './hunt.html?raw'

type Outfit = ReturnType<typeof appearance>
type CoOp = { party: Party, first: Battle, ally: Outfit }

function blocksRetreat(enemy:Battle['boss']) {
  return enemy.skill==='blink' && (enemy.toyol?.response==='retreat' || enemy.toyol?.ambush?.step===1)
}

export function mountHunt(outfit: Outfit, sound: GameAudio, leave: (map?:boolean) => void, group: CoOp|LocalMode='solo', stage:Stage=1, pursuit:boolean|Battle=false, prior?:Battle) {
  const duo=typeof group==='object' ? group : undefined
  const mode=typeof group==='string' ? group : 'solo'
  const party = duo?.party
  const alley=stage===2, stilts=stage===3, lake=stage===4
  const wild=stage===5 || stage===6?stage:undefined
  const hasPartner=!!party || mode==='ai'
  const interactable=alley || stilts || lake
  const linked=!!pursuit || !!duo?.first.pursuit
  const previousId=previousStage(stage)
  const practice=previousId!==undefined && !linked && !cleared(previousId)
  const job=outfit.job, kit=KITS[job]
  const touch = matchMedia('(pointer:coarse)').matches
  const tips=guide(job,kit,touch)
  const companion=getProfession(companionFor(job))
  const fresh=()=>localBattle(job,mode,stage,pursuit)
  const allyOutfit=duo?.ally ?? (hasPartner ? appearance({
    ...defaultCharacter, profession:companion.id, weapon:1,
    cloth:palettes.cloth[companion.cloth][1]===outfit.cloth ? getProfession(job).cloth : companion.cloth,
  }) : undefined)
  const campTitle = document.title
  const camp = document.querySelector('main')!
  const tools = document.querySelector<HTMLElement>('.tools')!
  const root = document.createElement('section')
  root.id = 'hunt'
  root.innerHTML = layout
  document.body.append(root)
  const byId = (id: string) => root.querySelector<HTMLElement>('#'+id)!
  const field = root.querySelector('canvas')!
  const hud = byId('hud'), curtain = byId('curtain')
  const hint = byId('hint')
  const reach = byId('reach')
  const impact = byId('impact')
  const numbers = byId('numbers')
  const pace = 1 / 60
  let arena: ReturnType<typeof createArena>
  try {
    arena = createArena(field, outfit, allyOutfit, stage, party?.seat)
  } catch (error) {
    root.remove()
    throw error
  }
  byId('battle-tools').prepend(tools)
  camp.hidden = true
  const pull=byId('pull-rope') as HTMLButtonElement
  const nextStage=byId('next-stage') as HTMLButtonElement
  byId('hero-name').textContent=getProfession(job).name
  root.querySelector('.sigil path')!.setAttribute('d',symbols[job])
  if (allyOutfit) {
    byId('ally').hidden=false
    byId('ally-kind').textContent=party?'队友':'AI'
    byId('battle-code').textContent=practice?'演练 · 不记战绩':'AI 协战'
    byId('ally-name').textContent=getProfession(allyOutfit.job).name
  }
  if (alley) {
    root.classList.add('alley')
    byId('stage-no').textContent='贰'
    byId('stage-name').textContent='雨后巷道'
    byId('result-place').textContent='第二关　·　雨后巷道'+(practice?'　·　演练':'')
    pull.hidden=false
  }
  if(stilts || lake) {
    root.classList.add(lake?'lake':'stilts')
    byId('stage-no').textContent=lake?'肆':'叁'
    byId('stage-name').textContent=lake?'珍尼湖':'高脚屋'
    byId('result-place').textContent=(lake?'终章　·　珍尼湖':'第三关　·　高脚屋')+(practice?'　·　演练':'')
    pull.setAttribute('aria-label',lake?(hasPartner?'双灵合击':'灵宠合击'):'点亮引魂灯')
    if(party)byId('ally-order').setAttribute('aria-label','双人分工')
  }
  if(wild) {
    const entry=nightRoute[wild-1]
    root.classList.add(entry.landmark)
    byId('stage-no').textContent='外'
    byId('stage-name').textContent=entry.name
    byId('result-place').textContent='番外　·　'+entry.name
    nextStage.textContent=wild===5?'前往月下山径　↵':'返回夜狩地图　↵'
  }
  if(linked) {
    root.classList.add('pursuit')
    byId('stage-name').textContent=alley?'联战 · 雨巷':'联战 · 夜市'
    byId('result-place').textContent=alley?'两关联战　·　雨后巷道':'两关联战　·　村口夜市'
    if(alley)byId('battle-code').textContent='两关联战'
    nextStage.textContent='前往雨巷　↵'
  }
  if(alley)nextStage.textContent='前往高脚屋　↵'
  if(stilts)nextStage.textContent='前往珍尼湖　↵'
  if(practice && !allyOutfit)byId('stage-name').append(' · 演练')
  document.title = '南洋夜狩 · '+byId('stage-name').textContent
  document.body.classList.add('playing')
  field.focus({preventScroll:true})
  const actionButton=(action:string)=>root.querySelector<HTMLButtonElement>('[data-action='+action+']')!
  const monitor=performanceHud(root,party,arena.renderScale,hasPartner)
  const controller = controls(root,togglePause,interactable,skill=>{
    // 输入当场反馈，角色动作、命中和扣血仍然以战斗状态为准。
    flushInput()
    const key=actionButton(skill)
    if(!key.hidden && !reduced)key.animate([{opacity:.55},{opacity:1}],{duration:130})
  },party ? ()=>flushInput(true) : undefined)
  const skills=actionList(job,kit)
  const pauseSkills=byId('pause-skills')
  for (const {action,key,name,tip,icon,cost,cd} of skills) {
    const button=actionButton(action)
    button.querySelector('span')!.textContent=name
    button.querySelector('path')!.setAttribute('d',icon)
    button.setAttribute('aria-label',name)
    const extra=cost ? cost+' 能量 · 冷却 '+cd+' 秒' : '按住 J 或鼠标左键，命中回能'
    button.title=name+' · '+tip+' · '+extra
    const row=document.createElement('div')
    row.innerHTML='<kbd>'+key+'</kbd><b>'+name+'</b><span>'+tip+'</span>'
    pauseSkills.append(row)
  }
  field.setAttribute('aria-label',[byId('stage-name').textContent, getProfession(job).name,
    'WASD 移动','左右方向键转镜头','空格闪避','F3 或 I 显示运行性能', ...skills.map(s=>s.key+' '+s.name),
    ...(alley?['F 拉绳铺沙']:stilts?[touch?'点亮引魂灯，长按普攻斩断血丝':'F 点灯，按住 J 斩断血丝']:lake?['最终狂暴时可继续攻击或'+(touch?'点按合击':'按 F 发动合击')]:[])].join('，'))
  const buttons = [
    {button:actionButton('dodge'),duration:RULES.dodgeCd,cost:0,cd:'dodgeCd'},
    {button:actionButton('counter'),duration:kit.qCd,cost:kit.qCost,cd:'counterCd'},
    {button:actionButton('dash'),duration:kit.eCd,cost:kit.eCost,cd:'dashCd'},
  ] as const
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const combo=comboDisplay(byId('hit-chain'),reduced)
  let state:Battle = duo?.first ?? fresh()
  const lesson=party?undefined:firstHunt(root,stage,state.player.job,touch)
  if(!party)startTourStage(state,prior,!!prior)
  prior=undefined
  let firstMarked=linked && cleared(1)
  function trackProgress() {
    if(!firstMarked && pursuitFirstCleared(state)) {
      markCleared(1)
      firstMarked=true
    }
  }
  const sequence = prologue(root, sound, skip, job, stage, !!state.twin)
  let meter=(state.agentUsage??=agentUsage())
  let reviewController:AbortController|undefined
  const agents=createAgentHud(root,state,party?.seat,touch)
  const recap=createRecap(root,party?.seat)
  if(!party && (state.pursuit?.log.length || state.entryWounds))agents.observe(state)
  const petKind=agents.kind
  const report=byId('tour-report')
  function refreshUsage() {
    if(!curtain.hidden) {
      agents.review(meter,state,party?.tactics)
      recap.refresh(state,meter)
      if(!report.hidden)lakeReport(report,state,party?.seat??0,meter)
    }
  }
  const plan=party ? undefined : metered(()=>meter.pet,requestPetOrder,refreshUsage)
  const director=petDirector(0,browserLedger(petKind,job),plan,showLessons)
  // 联机的托管队友与两只灵宠都由服务器调度。单机搭档的灵宠只用内存账本。
  const allyBrain=!party && hasPartner ? allyDirector(1,
    metered(()=>meter.ally,requestChoice<AllyObservation>('/api/ally/order'),refreshUsage)) : undefined
  const allyPet=allyBrain && state.partner ? petDirector(1,
    petLedger(kindOfPet(state,state.partner),state.partner.job),plan) : undefined
  const bossBrain=party ? undefined : bossDirector(
    metered(()=>meter.boss,requestChoice<BossObservation>('/api/boss/order'),refreshUsage))
  const pursuitBrain=!party && (state.aid || (linked && !alley)) ? pursuitDirector(
    metered(()=>meter.boss,requestPursuitOrder,refreshUsage)) : undefined
  const petGuide=createPetGuide({
    pet:petKind,onLearn:showLessons,
    request:party?.hint??metered(()=>meter.hint,requestHint,refreshUsage),
  })
  if(party) party.usage=value=>{meter=value;refreshUsage()}
  petGuide.prepare(state)
  const burst = byId('burst-label')
  const lead = actionButton(tips.melee?'dash':'attack')
  let phase: 'intro'|'ready'|'active'|'ending'|'settled' = reduced || (party && party.room.phase!=='intro') ? 'ready' : 'intro'
  const timing=duoTiming()
  const prediction=party && movementPrediction()
  const inputs=party && duoInput(timing,controller,input=>{
    const seq=party.send('input',input)
    if(seq!==undefined)prediction?.sent(seq,input,performance.now())
  })
  function flushInput(moved=false) {
    if(!party || !inputs)return
    const enabled=!paused && !closed && online() && state.player.hp>0 &&
      (party.room.phase==='ready'||party.room.phase==='active')
    inputs.flush(performance.now(),enabled,moved)
  }
  let round=party?.room.round, closed='', disconnected=false
  const sync=byId('sync-status')
  const retry=byId('retry') as HTMLButtonElement
  const allowsAI=()=>alley && !(linked && party?.room.phase==='intro')
  const online=()=>!!party?.online && (allowsAI() || party.room.connected.every(Boolean))
  if (party) {
    byId('battle-code').textContent='房间　'+party.code+(practice?' · 演练':'')
    byId('pause-label').textContent='菜单'
    byId('pause').title='协战菜单 · P / Esc'
    byId('pause').setAttribute('aria-label','协战菜单')
    byId('pause').querySelector('path')!.setAttribute('d','M5 6h14M5 12h14M5 18h14')
  }
  const place=nightRoute[stage-1].landmark
  sound.scene(place,phase)
  hud.inert = phase==='intro'
  let slowUntil=0
  let paused = false, last = performance.now(), frame = 0
  let elapsed = 0, endTime = 0, lag = 0, message = '', until = 0
  let reachEvent:BattleEvent|undefined, reachUntil=0
  let best: number | null = null

  const health = byId('health'), energy = byId('energy')
  const healthText = byId('health-txt'), energyText = byId('energy-txt'), timer = byId('timer')
  const showEnemies = enemyBars(byId('enemy'))
  function set(el: HTMLElement, value: string) {
    if (el.textContent !== value) el.textContent=value
  }
  function notice(text: string, duration=1.25) {
    message=text
    until=state.time+duration
  }
  function life(p:Player, hp:HTMLElement, ward:HTMLElement) {
    set(hp,!p.hp?'已倒地':p.shield ? String(p.hp) : p.hp+' / '+p.maxHp)
    ward.hidden=!p.shield
    if (p.shield) {
      set(ward,'盾 '+p.shield)
      ward.style.setProperty('--shield-time',p.shieldTime/5*100+'%')
    }
  }
  const shield=byId('shield'), allyShield=byId('ally-shield'), allyHp=byId('ally-hp')
  function available(p:Player) {
    return {q:!p.counterCd && p.energy>=kit.qCost, e:!p.dashCd && p.energy>=kit.eCost}
  }
  function defend(p:Player) {
    const ready=available(p)
    return (job==='healer'?ready.e:ready.q) ? tips.defend : tips.dodge
  }
  function attackHint(p:Player,b:Battle['boss']) {
    const ready=available(p)
    const gap=Math.hypot(p.x-b.x,p.z-b.z)
    if (b.ward && !tips.melee && gap>RULES.attackRange) {
      if (job==='bomoh' && gap<=RULES.castRange && (ready.q || ready.e)) {
        return (ready.q?tips.q:tips.e)+'可穿透暗影盾'
      }
      return '暗影盾挡弹，贴近或等盾消散'
    }
    if (gap>kit.range) {
      if (tips.melee && ready.e) return tips.pressure
      return '靠近目标，'+tips.hold
    }
    if (job==='healer') {
      const mate=state.partner
      if (ready.q && p.hp<p.maxHp-8) return tips.q+'治疗，留在雾中'
      if (ready.q && mate?.hp && mate.hp<mate.maxHp-8) return '靠近队友，再用 '+tips.q
      if (ready.e && !p.shield) return '等预警再用'+tips.e+'护身'
    }
    if (job==='bomoh' && ready.e) return ready.q && p.energy>=kit.qCost+kit.eCost ? tips.pressure : tips.e+'，'+tips.hold
    if (job==='ranger' && ready.e && !b.mark) return tips.pressure
    return tips.hold+'，命中回能'
  }
  const pullLabel=pull.querySelector('span')!
  const allyBox=byId('ally'), allyTask=byId('ally-task'), allySource=byId('ally-source')
  const allyCue=byId('ally-cue'), allyTokens=byId('ally-tokens')
  const mechanism=lake?lakeHud:stilts?stiltHud:undefined
  const updateRoles=mechanism?.(root,arena,!!party,touch)
  if(mode==='ai')byId('ally-order').insertAdjacentHTML('beforeend',
    '<b id="ally-cover">AI 自保中</b><span id="ally-resume"></span><span id="ally-call"></span>')
  const callout=mode==='ai'?byId('ally-call'):undefined
  const resumeHint=mode==='ai'?byId('ally-resume'):undefined
  function updateAlly() {
    const advice=allyOrder(state,meter.ally,!party || (allowsAI() && party.online && !party.room.connected[1-party.seat]))
    allyBox.classList.toggle('managed',!!advice)
    if(advice) {
      allyTask.classList.toggle('active',advice.active)
      set(allyTask,advice.task)
      set(allySource,advice.source)
      set(allyCue,advice.cue)
      set(allyTokens,advice.tokens)
    }
  }
  const oilPenalty='油污 · 步速 −'+Math.round((1-ALLEY.oilSpeed)*100)+'%\n'
  function alleyHud(ready:boolean,assist?:string) {
    const {player:p,boss:b,alley:a}=state
    if(!a) return
    const wind=b.action==='windup', weak=b.action==='stunned'
    const aimed=b.targetSeat===0, locked=b.action==='pounce' || b.skill==='return' || b.progress>=ALLEY.lockAt
    const oil=p.hp>0 && inOil(state,p)
    const side=p.dodgeCd?'横移':tips.dodge
    const close=nearRope(p)
    const canPull=canPullSand(state,p)
    const [x,y]=arena.project(nearestRope(p),1.4)
    const {width,height}=arena.viewport
    const px=Math.min(width-66,Math.max(66,x))
    const py=Math.min(height*.7,Math.max(height*.25,y))
    pull.hidden=!b.hp || p.hp<=0 || phase==='ending' || !Number.isFinite(px+py) ||
      (!close && !a.sand && a.cooldown>0 && (x<0 || x>width || y<0 || y>height))
    pull.style.left=px+'px'
    pull.style.top=aidButtonY(state,arena,px,py,height)+'px'
    pull.disabled=!canPull
    if(!canPull && !close && !a.cooldown) {
      const [cx,cy]=arena.project(p,1.4)
      const arrow=['→','↘','↓','↙','←','↖','↑','↗'][(Math.round(Math.atan2(y-cy,x-cx)*4/Math.PI)+8)%8]
      set(pullLabel,'绳索 '+arrow)
    } else set(pullLabel,a.sand ? '沙地 '+a.sand.toFixed(1)+'s' : a.cooldown ? '补沙 '+Math.ceil(a.cooldown)+'s' : '拉绳铺沙')
    const pursuitCue=pursuitHint(state)
    const wound=state.pursuit?.wounds
    let text=''
    if(!p.hp) text='你已倒地 · 正在观战'
    else if(ready && state.pursuit?.escaped) text='追入雨巷 · 已补给，先击败小鬼'
    else if(ready && wound) text='油鬼仔负伤 '+wound+' 点，'+tips.sand
    else if(ready) text=tips.sand+'，等油鬼仔滑倒'
    else if(pursuitCue) text=pursuitCue
    else if(!wind && b.action!=='pounce' && state.twin?.hp && p.targetBoss===1) text=attackHint(p,state.twin)
    else if(weak) text=attackHint(p,b)
    else if(b.frenzy===1 && b.action==='recover') text='旋刃将至，拉开距离'
    else if(b.frenzy===2 && (b.action==='recover' || b.action==='pounce')) text='油浪将至，准备横移'
    else if(wind && b.skill==='spin') {
      if(!inSkillArea(b,p)) text=b.frenzy?'留在圈外，小心下一波油浪':'避开旋刃，准备反击'
      else if(tips.melee && available(p).q) text='向圈外撤，或用'+tips.q
      else text=p.dodgeCd?'向圈外撤离':'向圈外闪避'
    } else if(wind && b.skill==='jets') {
      if(b.oilCounter && aimed) text=inSkillArea(b,p)?'站桩被识破，横移到油浪之间':'已避开油浪，边走边打'
      else text=inSkillArea(b,p)?'横移到油浪之间的空隙':'避开三条油浪，准备反击'
    } else if(wind && sandProtects(state,p)) text='沙地已就位，等它滑倒'
    else if((wind || b.action==='pounce') && b.skill==='return') text=aimed?'回冲重新锁定，'+side:'回冲锁定队友，避开橙线'
    else if(b.feint) text=locked?'蓝影无伤，'+side+'躲红线':'蓝影无伤，等红线锁定'
    else if(isAreaSkill(b.skill) && b.action==='pounce') text='趁收招，'+tips.hold
    else if(b.action==='pounce') text=b.frenzy?'避开滑行，接下来是旋刃':'横移避开滑行路线'
    else if(wind && locked && aimed) text='滑道锁定，'+defend(p)
    else if(assist) text=assist
    else if(a.pools?.length && canPull) text=tips.sand+'，清除油污'
    else if(wind && canPull) text=touch?'拉绳铺沙，截断滑行':'按 F 拉绳，让它滑进沙地'
    else if(a.sand) text=aimed?'引它穿过中央沙地':'队友引敌，等它滑倒再进攻'
    else if(wind) text=aimed?'引它穿过场地中央':'队友被锁定，避开滑行路线'
    else if(oil) text=side+'离开油污，恢复步速'
    else if(until>state.time) text=message
    else if(canPull) text=touch?'点击拉绳铺沙':'按 F 拉绳铺沙'
    else if(!a.cooldown) text='靠近金色绳索铺沙'
    else text=attackHint(p,b)
    hint.classList.toggle('oil',oil)
    set(hint,phase==='ending'?'':(oil?oilPenalty:'')+text)
  }
  // 同一份服务器快照常会绘制多帧。视角和交互标记仍逐帧跟随，文字和战报随新战况刷新。
  let lastHud:Battle|undefined,lastPhase='',lastTime=-1,lastRefresh=-1
  let assist:string|undefined
  function updateHud() {
    const {player:p}=state
    const foes=bosses(state)
    const target=(!p.hp && state.partner ? state.partner : p).targetBoss ?? 0
    const b=foes[target]
    if(state!==lastHud || state.time!==lastTime || phase!==lastPhase || elapsed-lastRefresh>=.1) {
      lastHud=state
      lastTime=state.time
      lastPhase=phase
      lastRefresh=elapsed
      showEnemies(state,foes,target)
      lesson?.render(state)
      set(reach,phase==='active' && !groveGuarded(state.grove) && (!mechanism || state.stilts?.phase==='exposed' || (lake && state.lake?.move!=='mirror')) ? rangeHint(p,b,state.shades.length,state.time<reachUntil?reachEvent:undefined) : '')
      const tip=phase==='active' && p.hp && (!party || online()) ? petGuide.read(state,touch) : undefined
      assist=agents.render(state,meter,tip,party?.tactics)
      if (state.partner) {
        const mate=state.partner
        const defensive=mode==='ai' && phase==='active' && covering(state)
        allyBox.classList.toggle('covering',defensive)
        if(defensive) {
          allyBox.classList.add('managed')
          if(resumeHint)set(resumeHint,state.teamwork?.lastAttack?'换位 3 米再命中，或用技能':'走位命中或用技能恢复协战')
        } else if(!updateRoles)updateAlly()
        if(callout) {
          const call=phase==='active'?allyCall(state):undefined
          if(call) {
            allyBox.classList.add('managed')
            if(allyBox.dataset.call!==call.tone)allyBox.dataset.call=call.tone
          } else if(allyBox.dataset.call)delete allyBox.dataset.call
          set(callout,call?.text??'')
        }
        life(mate,allyHp,allyShield)
        byId('ally-bar').style.transform='scaleX('+mate.hp/mate.maxHp+')'
      }
      set(timer,clock(pursuitTime(state)))
      life(p,healthText,shield)
      set(energyText,String(p.energy))
      health.style.transform='scaleX('+p.hp/p.maxHp+')'
      energy.style.transform='scaleX('+p.energy/p.maxEnergy+')'
      for (const {button,duration,cd,cost} of buttons) {
        const left = p[cd]
        button.style.setProperty('--cool',(360*left/duration)+'deg')
        const cdText=left>0 ? left.toFixed(1) : ''
        if(button.dataset.cd!==cdText)button.dataset.cd=cdText
        const locked=cd!=='dodgeCd' && groveSkillLocked(state.grove,p.job,cd==='dashCd'?'dash':'counter')
        button.classList.toggle('empty',locked || p.energy<cost)
        if(state.grove)button.disabled=locked
      }
    } else if(!mechanism && !alley)return
    if(updateRoles) return updateRoles(state,meter.ally,phase,attackHint(p,b),assist)
    if(alley) return alleyHud(phase==='ready',assist)
    if(wild)return set(hint,wildHint(state,tips.hold,tips.dodge,attackHint(p,b),until>state.time?message:''))
    const loading = b.action==='windup'
    const flee = b.action==='flee'
    const weak = b.action==='stunned'
    const ready = phase==='ready'
    const formation = state.shades.length>0
    lead.classList.toggle('lead',formation && (ready || !tips.melee))
    const incoming=state.twin && foes.find(enemy=>!isMinyak(state,enemy) && enemy.targetSeat===0 && enemy.action==='windup' && !enemy.skill)
    const pursuitCue=pursuitHint(state)
    const areas=foes.filter(enemy=>isAreaSkill(enemy.skill) && (enemy.action==='windup' ||
      (enemy.skill==='slam' && enemy.action==='pounce')))
    const danger=areas.filter(enemy=>inSkillArea(enemy,p)).sort((a,b)=>timeToImpact(a)-timeToImpact(b))[0]
    const cutoff=areas.some(enemy=>blocksRetreat(enemy) && !enemy.targetSeat)
    const orbit=foes.some(enemy=>enemy.action==='windup' && enemy.toyol?.predictedOrbit && !enemy.targetSeat)
    let text=''
    if (state.partner && !p.hp) text='你已倒地　·　正在观战'
    else if (ready) text=tips.melee ? tips.opening+'，'+tips.hold : tips.opening
    else if (formation) text=tips.melee ? tips.opening+'　·　'+tips.dodge : tips.opening
    else if (danger?.toyol?.response==='ambushPair') text='双鬼合击，分开跑出眼纹圈'
    else if (danger?.toyol?.response==='slamPair') text='合击追砸，离开十字落点'
    else if (danger?.toyol?.response==='dodge') text='小鬼预判闪避，反向出圈'
    else if (danger?.toyol?.response==='riposte') text=tips.melee && available(p).q ?
      '格挡反击，侧闪或用'+tips.q : '格挡反击，移出扇形区域'
    else if (danger?.toyol?.response==='guard') text=tips.melee && available(p).q ?
      '延迟重砸，落地前再用'+tips.q : '延迟重砸，走出十字圈'
    else if (danger?.skill==='slam') text=touch?'闪出落点，躲开重砸':'按空格闪出落点，躲开重砸'
    else if (danger && blocksRetreat(danger)) text='闪现封路，侧闪出圈'
    else if (danger?.skill==='blink') text=touch?'闪现偷袭，出圈或闪避':'闪现偷袭，出圈或按空格'
    else if (danger?.skill==='claws') text=tips.melee && available(p).q ? '绕到背后，或用'+tips.q+'挡爪' : '绕到背后，避开挥爪'
    else if (danger?.skill==='curse') text='外环吸能，贴近小鬼或退到圈外'
    else if (orbit) text='小鬼预判绕圈，立即变向'
    else if (incoming?.predicted || (!state.twin && loading && !b.skill && b.predicted)) {
      text='预判扑击，立即改向避开扑击路线'
    } else if (incoming) {
      const name=bossLabel(state,incoming)
      text=name+(incoming.stealing?'要窃能':'扑向你')+'，'+defend(p)
    }
    else if (cutoff) text='闪现封路，变向避开眼纹圈'
    else if (b.action==='guard') text=guardHint(b,p) || attackHint(p,b)
    else if (areas.length) text=areas[0].skill==='curse'?'避开外环，内圈可以进攻':'避开预警区，等它出手再反击'
    else if (pursuitCue) text=pursuitCue
    else if (state.partner && loading && b.targetSeat===1) text='小鬼瞄准队友，趁机攻击'
    else if (loading && b.attacks===1) {
      if (state.shattered===3 && b.progress<.42) text=tips.hold+'，命中回能'
      else text=defend(p)
    }
    else if (loading) text=(b.stealing?'小心窃能，':'扑击将至，')+defend(p)
    else if (flee) text=tips.melee && available(p).e ? tips.e+'追击，夺回能量' : '追上小鬼，'+tips.hold+'夺回能量'
    else if (state.orb || state.twinOrb) text=state.twin?'靠近能量球，帮失主回能':'靠近青色能量球，拾回能量'
    else if (until>state.time) text=message
    else if (weak || b.ward) text=attackHint(p,b)
    else if (state.twin && foes.some(enemy=>!enemy.hp)) text='击败'+enemyTitle(state,b)
    else if (b.action==='recover' || (!tips.melee && b.action==='chase')) text=attackHint(p,b)
    set(hint,phase==='ending' ? state.status==='escaped'?'小鬼逃脱，追入雨巷':'' : text)
  }

  function react(event: BattleEvent) {
    const {type,target,amount} = event
    const ally=event.seat===1 && state.partner
    arena.event(event,state,elapsed)
    combo.record(event,state.time)
    if(event.petMove) return
    if (type==='defeat') {
      const id=event.bossId??0
      const enemies=bosses(state)
      const name=bossLabel(state,enemies[id])
      const other=enemies[1-id]
      notice(name+'已击败'+(other?.hp?'，转攻'+bossLabel(state,other):''),1.6)
      burst.hidden=false
      burst.textContent=name+'已击败'
      slowUntil=elapsed
      if(!reduced) burst.animate([{opacity:0},{opacity:1,offset:.2},{opacity:1,offset:.7},{opacity:0}],{duration:450})
    }
    if(lake && (type==='dragonPhase' || type==='rage' || type==='finalRage' || (type==='finish' && combinedVictory(state)))) {
      burst.textContent=type==='finish'?(hasPartner?'双灵弑龙':'灵宠弑龙'):dragonPhaseNames[state.lake!.phase]
      burst.hidden=false
      slowUntil=elapsed
      if(!reduced) burst.animate([{opacity:0,transform:'scale(1.2)'},{opacity:1,offset:.25},{opacity:0}],{duration:450})
    }
    if(type==='sand') notice(ally?'伙伴已铺沙':'沙地已铺好')
    if(type==='illusion' && !ally)notice('这是幻影，找逆风蕉叶',.85)
    if(type==='slip' || type==='interrupt' || (state.ridge && type==='stun')){
      burst.hidden=false
      burst.textContent=type==='interrupt'?'吟唱已断':type==='stun'?'撞柱失衡':'滑倒失衡'
      slowUntil=elapsed
      if(!reduced) burst.animate([{opacity:0,transform:'scale(1.25)'},{opacity:1,offset:.25},{opacity:0}],{duration:450})
    }
    if (type==='break') {
      slowUntil=elapsed+(reduced ? 0 : .52)
      burst.hidden=false
      burst.textContent=(ally || state.player).action==='dash' ? '一击破阵' : '三影尽破'
      if (!reduced) burst.animate([{opacity:0,transform:'scale(1.4)'},{opacity:1,transform:'scale(1)',offset:.22},{opacity:1,offset:.68},{opacity:0}],{duration:950,fill:'forwards'})
      notice('幻影已破，能量回复',1.2)
    }
    if(event.hauntMove && type!=='hauntCast') {
      const outcome=type==='hauntBreak' || type==='hauntFail'
      const text=hauntFeedback(event)
      if(!text || type==='hauntHit' && state.events.some(e=>e.type==='hauntBreak'))return
      const node=document.createElement('b')
      const at=event.x!=null && event.z!=null?{x:event.x,z:event.z}:state.boss
      const [x,y]=arena.project(at,outcome?3.5:2.6)
      node.style.left=x+'px'
      node.style.top=y+'px'
      node.className=type==='hauntFail' || type==='hauntHeal'?'haunt-harm':'spirit'
      node.textContent=text
      numbers.append(node)
      node.onanimationend=()=>node.remove()
      return
    }
    const support=type==='heal' || type==='absorb'
    const guestHit=event.aid && type==='hit' && target==='player'
    if (ally && type!=='rage' && target!=='boss' && !support && !guestHit) return
    const meleeBlock=type==='block' && !event.ability
    if (!ally && (type==='range' || type==='block' && event.ability)) {
      if(lake && type==='block')return
      reachEvent=event
      reachUntil=state.time+1.1
    }
    if (!reduced && !ally && type==='hit' && target==='player' && amount) {
      impact.animate([{opacity:.75},{opacity:0}],{duration:340})
    }
    if (type==='guard') notice(event.aid ? (alley?'已格挡血咒':'已格挡潮息') : kit.q+'成功　·　反击')
    if (type==='snare') notice(stilts?'藤网截停，留意引离距离':'藤网截停，趁机进攻')
    if (type==='ability' && event.ability==='mist') notice('留在雾中，持续回复生命')
    if (type==='ability' && event.ability==='shield') notice('叶盾生效，抵挡伤害')
    if (type==='drain') notice('噬灵环吸走 '+amount+' 点能量')
    if (type==='evade') notice('闪避成功')
    if (type==='miss' && !stilts && !lake && !wild) notice(isMinyak(state,bosses(state)[event.bossId??0])?'油鬼仔滑空了':'小鬼扑空了')
    if (type==='pickup') notice('能量已追回')
    if (type==='rage') {
      const enemy=bosses(state)[event.bossId??0]
      notice(lake?'风暴收缩，向湖心靠拢':isMinyak(state,enemy)?'油鬼仔狂暴，小心三连击':bossLabel(state,enemy)+'狂暴，追击加快')
    }
    if (type==='energy' && !ally) notice('能量不足，'+tips.hold+'回能')
    if (type==='hit'||type==='steal'||type==='drain'||type==='pickup'||type==='guard'||meleeBlock||support) {
      const node=document.createElement('b')
      const actor=target==='boss' ? bosses(state)[event.bossId ?? 0] : ally || state.player
      const source=event.x!=null && event.z!=null ? {x:event.x,z:event.z} : actor
      const [x,y]=arena.project(source,target==='player'?2.35:wild?2.95:lake?3.28:stilts?2.75:alley?2.46:2.21)
      const energyEvent=type==='steal'||type==='drain'||type==='pickup'
      const strike=type==='hit' && target==='boss'
      const narrow=strike && arena.viewport.width<=610
      const offset=strike && state.partner ? ally ? 44 : -36 : 0
      // 竖屏两侧为灵宠、首领战术栏。将两人的数字在中央错开，保留暴击标签。
      const left=narrow ? arena.viewport.width/2 : x+offset
      const rise=strike && ally ? narrow?42:19 : 0
      node.style.left=left+'px'
      node.style.top=(y+(energyEvent?30:support?-26:rise))+'px'
      node.className=guestHit?'guest-hit':support?type:type==='guard'||energyEvent||ally?'spirit':target
      if (strike) {
        node.dataset.impact=event.impact ?? 'tick'
        if (event.linked)node.classList.add('linked')
        if (ally) node.classList.add('partner-hit')
      }
      node.textContent=guestHit?(alley?'血咒':'潮息')+' · '+(ally?'队友':'你')+' −'+amount:
        type==='heal'?'+'+amount+' 生命':type==='absorb'?'吸收 '+amount:
        type==='guard'?'格挡':meleeBlock?(lake?'靠近有倒影的真身':stilts?'离体免伤':'挡住'):energyEvent?(type==='pickup'?'+':'−')+amount+' 能量':'−'+amount
      numbers.append(node)
      node.onanimationend=()=>node.remove()
    }
  }

  function skip() {
    if (phase!=='intro') return
    phase='ready'
    sound.scene(place,'ready')
    sequence.hide()
    arena.reset()
    controller.reset()
    hud.inert=false
    lag=0
    field.focus({preventScroll:true})
    if (party) {
      party.send('ready')
      updateParty()
    }
  }
  function shortcut(e: KeyboardEvent) {
    if(e.ctrlKey||e.metaKey||e.altKey||e.isComposing) return
    if(e.code==='F3'||e.code==='KeyI') {
      e.preventDefault()
      if(!e.repeat && !paused && phase!=='settled')monitor.toggle()
      return
    }
    if(e.repeat)return
    if (phase==='intro') {
      if (['Enter','NumpadEnter','Space','Escape'].includes(e.code)) {
        e.preventDefault()
        skip()
      } else if (['KeyW','KeyA','KeyS','KeyD','KeyE','KeyJ','KeyQ'].includes(e.code) || (interactable && e.code==='KeyF')) {
        // 直接出招可以打断演出，仍把这一次输入传给控制器。
        skip()
      }
    } else if (lesson && e.code==='KeyH' && (phase==='ready' || phase==='active')) {
      e.preventDefault()
      lesson.toggle()
    } else if ((paused || phase==='settled') && e.code==='KeyB') {
      e.preventDefault()
      byId('return').click()
    }
  }
  window.addEventListener('keydown',shortcut,true)
  function showLessons() {
    refreshUsage()
    const lessons=byId('pet-lessons')
    const lines=petReviewLines(state.player,petGuide.learned,paused)
    lessons.hidden=!lines.length
    lessons.textContent=petNames[petKind]+' · '+lines.join('\n')
  }
  function dialog(isPause: boolean) {
    if(!isPause) petGuide.cancel()
    burst.hidden=true
    const win=state.status==='won'
    curtain.hidden=false
    hud.inert=true
    field.inert=true
    numbers.replaceChildren()
    controller.reset()
    byId('resume').hidden=!isPause
    byId('retry').hidden=isPause
    nextStage.hidden=isPause || !win || lake
    if(!nextStage.hidden)warmNext(stage)
    report.hidden=isPause || !lake || !win
    retry.classList.toggle('primary',nextStage.hidden)
    if(!isPause && win && !practice && (!linked || alley)) markCleared(stage)
    byId('result').textContent=isPause?(party?'协战菜单':'暂歇片刻'):
      win ? lake ? (combinedVictory(state)?(hasPartner?'双灵弑龙':'灵宠弑龙'):'巨龙伏诛') : linked && alley ? '联战胜利' : '讨伐成功' : '讨伐失败'
    pauseSkills.hidden=!isPause
    lesson?.review(isPause)
    byId('result-note').textContent=isPause ? tips.hold+'，命中回复能量。':
      win ? '已解锁第二关 · 雨后巷道。':
      '避开红色预警，等小鬼扑空后再反击。'
    byId('record').textContent='战斗用时 '+clock(state.time)+(win && best ? '　·　最佳 '+clock(best) : '')
    if (party) {
      byId('result-note').textContent=isPause ? '战斗仍在继续，离开将结束双方的房间。' :
        win ? '双人协战完成，战绩与单人挑战分开。' : '倒下一人后，存活的队友仍然可以获胜。'
      updateParty()
    }
    if(alley && !closed) {
      byId('result-note').textContent=isPause ? (party?'协战仍在继续，离开将结束房间。':'靠近绳索，'+tips.sand+'，等它失衡再进攻。') :
        win ? (practice?'演练完成。通关村口夜市后可记录第二关战绩。':'油鬼仔已伏诛，雨声渐歇。') : '开场'+tips.sand+'，等它滑倒，'+tips.hold+'。'
    }
    if(stilts && !closed) {
      const light=hasPartner?'月印者引开飞头，搭档靠近引魂灯':'引开飞头，灯架解锁后返回灯旁'
      byId('result-note').textContent=isPause ? light+(touch?'点按灯架':'按 F 点灯')+'。普攻断血丝，闪避两次甩掉寄生，背对飞头避开凝视。合体后集火。'+(party?'协战仍在继续。':'') :
        win ? (practice?'演练完成。通关雨后巷道后可记录第三关战绩。':'引魂灯重燃，飞头降已伏诛。') :
        light+'点灯。天黑留在灯下，血祭时普攻躯体打断回血。'
    }
    if(lake && !closed) {
      const command=touch?'点按合击':'按 F 合击'
      const response=!hasPartner?'灵宠会与你一起出击。':party?'可先后响应，期间照常攻击和闪避。协战仍在继续。':'你发起合击后，AI 会自动响应。'
      byId('result-note').textContent=isPause ? '找缺口，辨倒影，打断灭世。最终狂暴时可继续攻击或'+command+'。'+response :
        win ? (practice?'演练完成。通关高脚屋后可记录终章战绩。':'巨浪平息，珍尼湖重归宁静。') :
        (hasPartner?'雷链要拉开七米。':'')+'击碎龙鳞，靠近有倒影的真龙攻击，灭世时'+(hasPartner?'两人都要':'')+'命中投影。'
      if(win)byId('record').textContent=best?'终章个人最佳　'+best.toFixed(1)+' 秒':''
    }
    if(wild) {
      const guide=wild===5?'花瓣通向幻影。靠近逆风蕉叶，'+tips.hold+'打断吟唱，留在真身旁躲过爆发。':
        '前两扑等爪痕锁定后'+tips.dodge+'。第三扑站到虎人与石柱之间，锁定后再闪。'
      byId('result-note').textContent=isPause || !win?guide:wild===5?'幻影散尽，林间风停。':'虎啸渐息，山径重开。'
    }
    if(linked && !closed) {
      if(!isPause)byId('result-note').textContent=pursuitResult(state)
      if(!party && alley)retry.textContent='从雨巷再战　↵'
      byId('record').textContent=alley?'夜市 '+clock(state.pursuit!.firstTime??0)+'　雨巷 '+clock(state.time)+
        '　合计 '+pursuitTime(state).toFixed(1)+' 秒':'联战用时 '+state.time.toFixed(1)+' 秒'
    }
    const woundNote=aidResult(state)
    if(!isPause && !closed && woundNote)byId('result-note').append(woundNote)
    recap.show(state,isPause,petGuide.learned,best)
    if(mode==='ai' && state.status==='lost' && !state.player.hp)byId('result-note').prepend('你已倒地，协战结束。')
    showLessons()
    curtain.scrollTop=0
    byId(closed?'return':isPause?'resume':!nextStage.hidden?'next-stage':'retry').focus({preventScroll:true})
  }
  function continuePlay(){
    monitor.reset()
    inputs?.reset()
    curtain.hidden=true
    hud.inert=phase==='ending'
    field.inert=false
    field.focus({preventScroll:true})
    paused=false
    sound.menu(false)
    last=performance.now()
    frame=requestAnimationFrame(loop)
  }
  function togglePause() {
    if (phase==='intro') { skip(); return }
    if (phase==='ending'||phase==='settled') return
    if (paused) return continuePlay()
    paused=true
    sound.menu(true)
    cancelAnimationFrame(frame)
    dialog(true)
    prediction?.reset()
    if (party && online()) party.send('input',controller.read())
  }
  function restart(next: Battle) {
    reviewController?.abort()
    phase='ready'
    root.classList.remove('finale','finishing')
    combo.reset()
    sound.scene(place,'ready')
    lesson?.restart()
    if(!party)startTourStage(next,state)
    state=next
    timing.reset()
    prediction?.reset()
    prediction?.receive(next,-1,performance.now())
    if(party)timing.receive(next,performance.now())
    best=null
    slowUntil=lag=elapsed=until=reachUntil=0
    reachEvent=undefined
    petGuide.reset()
    director.reset()
    allyPet?.reset()
    allyBrain?.reset()
    bossBrain?.reset()
    pursuitBrain?.reset()
    agents.reset()
    if(!party && (state.pursuit?.log.length || state.entryWounds))agents.observe(state)
    meter=(next.agentUsage??=agentUsage())
    petGuide.prepare(next)
    numbers.replaceChildren()
    controller.reset()
    controller.recenter()
    arena.reset()
    continuePlay()
  }
  function blur() {
    if (!party && !paused && phase==='active') togglePause()
    else {
      controller.reset()
      inputs?.reset()
      prediction?.reset()
      if (party && online()) party.send('input',controller.read())
    }
  }
  function visibility() {
    monitor.reset()
    inputs?.reset()
    if (document.hidden)blur()
  }
  window.addEventListener('blur',blur)
  document.addEventListener('visibilitychange',visibility)
  byId('pause').onclick=togglePause
  byId('resume').onclick=togglePause
  retry.onclick=()=>{
    if (party) party.send('retry')
    else restart(fresh())
  }
  let transferring=false
  function pursue() {
    if(transferring)return
    transferring=true
    const entry=mode==='ai'?createPursuitAlley(state):createPursuitAlley(state,null)
    entry.agentUsage=carryUsage(meter)
    dispose()
    void enterHunt(outfit,sound,leave,mode,2,entry,state)
  }
  nextStage.onclick=()=>{
    if(party) party.send('next')
    else if(wild===5) {
      dispose()
      void enterHunt(outfit,sound,leave,mode,6)
    }
    else if(alley || stilts) {
      dispose()
      void enterHunt(outfit,sound,leave,mode,alley?3:4,false,state)
    }
    else if(linked) pursue()
    else { dispose(); leave(true) }
  }
  byId('return').onclick=()=>{ dispose(); leave() }
  function dispose(){
    reviewController?.abort()
    sound.menu(false)
    sound.scene('camp','ready')
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown',shortcut,true)
    window.removeEventListener('blur',blur)
    document.removeEventListener('visibilitychange',visibility)
    if (party) {
      party.usage=undefined
      party.update=undefined
      party.ended=undefined
    }
    sequence.hide()
    bossBrain?.reset()
    pursuitBrain?.reset()
    petGuide.dispose()
    director.reset()
    allyPet?.reset()
    allyBrain?.reset()
    controller.dispose()
    arena.dispose()
    camp.querySelector('header')!.append(tools)
    root.remove()
    camp.hidden=false
    document.title=campTitle
    document.body.classList.remove('playing')
  }

  function updateParty() {
    if (!party) return
    const {room,seat}=party
    if(alley) set(byId('ally-kind'),room.connected[1-seat]?'队友':allowsAI()?'AI 托管':'等待重连')
    const waiting = !party.online ? '网络中断，正在重连…' :
      !online() ? '队友掉线，战斗暂停 · 保留席位 30 秒' :
      room.phase==='intro' && phase==='ready' ? '等待队友看完开场…' : ''
    sync.hidden=!waiting || !!closed
    set(sync,waiting)
    // 断线和恢复时都清掉积攒的按键，重连首包直接回到服务器的位置。
    if (!online() || disconnected) {
      combo.reset()
      prediction?.reset()
      controller.reset()
      timing.reset()
      inputs?.reset()
      monitor.reset()
      disconnected=!online()
    }
    if (!curtain.hidden) {
      if (closed) {
        byId('result-note').textContent=closed
        retry.hidden=nextStage.hidden=true
        byId('return').focus()
      } else if (!paused) {
        const missing=alley && !room.connected.every(Boolean)
        nextStage.disabled=!online() || missing || room.next?.[seat]
        const destination=stilts?'第四关':alley?'第三关':'第二关'
        set(nextStage,missing?'等待队友重连':room.next?.[seat]?'等待队友同行':
          (room.next?.[1-seat]?'同意前往':'结伴前往')+destination)
        retry.disabled=!online() || room.retry[seat]
        set(retry,waiting ? '等待重连' : room.retry[seat] ? '等待队友确认' :
          room.retry[1-seat] ? '接受再战 ↵' : '一起再战 ↵')
      }
    }
  }
  function enterEnding() {
    phase='ending'
    if(!party && !wild && state.status!=='escaped') {
      reviewController=new AbortController()
      const ask=requestChoice<ReviewFacts>('/api/review')
      void requestReview(state,0,(data,signal,report)=>ask(data,
        AbortSignal.any([signal,AbortSignal.timeout(15000)]),report),reviewController.signal,refreshUsage)
    }
    const finale=combinedVictory(state) && !reduced
    const finishing=state.status==='won' && !reduced && !finale
    endTime=elapsed+(finale?2.15:finishing?1.18:.85)
    if (finale || finishing) hud.inert=true
    if(finale)root.classList.add('finale')
    if(finishing)root.classList.add('finishing')
  }
  function receive(next?:Battle,ack?:number) {
    if (!party) return
    if (!next) { updateParty(); return }
    if (duo && ((stage===1 && next.alley) || (alley && next.stilts) || (stilts && next.lake))) {
      dispose()
      void enterHunt(outfit,sound,leave,{...duo,first:next},next.lake?4:next.stilts?3:2)
      return
    }
    if (round!==party.room.round) {
      round=party.room.round
      cancelAnimationFrame(frame)
      restart(next)
      updateParty()
      return
    }
    monitor.packet()
    const receivedAt=performance.now()
    timing.receive(next,receivedAt)
    if(!paused && online())prediction?.receive(next,ack,receivedAt)
    state=next
    trackProgress()
    meter=next.agentUsage??meter
    if (party.room.phase==='active' || party.room.phase==='settled') sound.frame(state,controller.yaw)
    director.observe(state)
    agents.observe(state)
    if(paused) showLessons()
    for (const event of state.events) react(event)
    if (phase!=='ending' && phase!=='settled') {
      if (state.status!=='playing') {
        enterEnding()
        if (paused) continuePlay()
      } else if (party.room.phase==='active') phase='active'
      else if (party.room.phase==='intro' && phase==='ready') party.send('ready')
    }
    updateParty()
  }
  function endParty(reason:string) {
    closed=reason
    if (phase!=='settled' && (phase!=='ending' || state.status==='escaped')) {
      cancelAnimationFrame(frame)
      phase='settled'
      sound.scene(place,'ready')
      sequence.hide()
      dialog(false)
      byId('result').textContent='协战结束'
    }
    updateParty()
  }

  function loop(now: number) {
    const dt=Math.min(.1,Math.max(0,(now-last)/1000))
    last=now
    elapsed+=dt
    if (phase==='intro') {
      if (elapsed<INTRO.end) {
        sequence.draw(elapsed)
        arena.draw(state,0,elapsed,dt,phase)
        frame=requestAnimationFrame(loop)
        return
      }
      skip()
    }
    if (!burst.hidden && elapsed>slowUntil+.45) burst.hidden=true
    const step=elapsed<slowUntil ? dt*.28 : dt
    controller.turn(dt)
    if (party) {
      // 服务端统一推进世界。客户端只提交意图，帧率不影响移动或攻击频率。
      flushInput()
    } else lag+=step
    while(!party && lag>=pace && phase!=='ending'){
      const {action, progress}=state.player
      const input=controller.read((action==='dash' || action==='castQ' || action==='castE') && progress<1)
      lag-=pace
      if (phase==='ready') {
        if (!Object.values(input).some(Boolean)) continue
        phase='active'
      }
      if(allyBrain) stepDuoBattle(state,[input,allyBrain.input(state,input)],pace)
      else stepBattle(state,input,pace)
      lesson?.observe(state,input)
      trackTour(state)
      director.observe(state)
      allyPet?.observe(state)
      bossBrain?.observe(state)
      pursuitBrain?.observe(state)
      trackProgress()
      agents.observe(state)
      sound.frame(state,controller.yaw)
      for(const event of state.events) react(event)
      if (state.status!=='playing') {
        allyBrain?.suspend()
        if (state.status==='won' && !practice && !linked) best=recordWin(state.time,stage,mode)
        enterEnding()
      }
    }
    let visual=party ? timing.visual(state,now) : state
    if(prediction && online() && (party?.room.phase==='ready'||party?.room.phase==='active')) {
      visual=prediction.visual(visual,controller.direction(),now,elapsed<slowUntil)
    }
    if (phase==='active' && (!party || online())) {
      const actor=visual.player.hp ? visual.player : visual.partner ?? visual.player
      const partner=visual.player.hp && visual.partner?.hp ? visual.partner : undefined
      const target=bosses(visual)[actor.targetBoss ?? 0]
      const mate=partner && {x:partner.x-target.x,z:partner.z-target.z}
      if(state.lake?.move!=='mirror' && !state.grove && !state.ridge)controller.frameMelee(actor.x-target.x,actor.z-target.z,dt,mate)
    }
    arena.draw(visual,controller.yaw,elapsed,dt,phase)
    combo.draw(state.time)
    monitor.frame(now,!!party && party.room.phase==='active' && online())
    updateHud()
    if (phase==='ending' && elapsed>=endTime) {
      if(state.status==='escaped') {
        if(!party) { pursue(); return }
        // 双人自动追击由房间推进，等待下一回合快照，不重复提交 next。
        frame=requestAnimationFrame(loop)
        return
      }
      phase='settled'
      dialog(false)
      return
    }
    frame=requestAnimationFrame(loop)
  }
  if (party) {
    party.update=receive
    party.ended=endParty
    receive(state,-1)
  }
  loop(last)
  if(linked && stage===1)warmNext(stage)
}
