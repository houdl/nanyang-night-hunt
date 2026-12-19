import type { GameAudio } from '../audio/gameAudio'
import { ALLEY, allyInput, bosses, canPullSand, createAlleyBattle, createBattle, inSkillArea, isAreaSkill, nearRope, RULES, sandProtects, stepBattle, stepDuoBattle, timeToImpact } from '../game/combat'
import type { Battle, BattleEvent } from '../game/combat'
import { tweenBattle } from '../game/duo'
import type { Party } from '../game/duo'
import { cleared, markCleared, recordWin, type Stage } from '../game/progress'
import type { appearance } from '../game/character'
import { createArena } from '../scene/arena.js'
import { INTRO } from '../scene/opening.js'
import { prologue } from './prologue'
import { enemyBars, skillNames, twinNames } from './enemies'
import { controls } from './controls'
import layout from './hunt.html?raw'

const clock = (seconds: number) => [Math.floor(seconds/60),Math.floor(seconds%60)]
  .map(value => String(value).padStart(2,'0')).join(':')

type Outfit = ReturnType<typeof appearance>
type CoOp = { party: Party, first: Battle, ally: Outfit }

export function enterHunt(outfit: Outfit, sound: GameAudio, leave: (map?:boolean) => void, duo?: CoOp, stage:Stage=1) {
  const party = duo?.party
  const alley=stage===2
  const practice=alley && !cleared(1)
  const fresh=()=>alley ? createAlleyBattle() : createBattle({opening:true})
  const allyOutfit=duo?.ally ?? (alley ? {...outfit,cloth:outfit.cloth==='#315b99'?'#187871':'#315b99',weapon:'#d2e3eb'} : undefined)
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
  const impact = byId('impact')
  const numbers = byId('numbers')
  const pace = 1 / 60
  let arena: ReturnType<typeof createArena>
  try {
    arena = createArena(field, outfit, allyOutfit, alley)
  } catch (error) {
    root.remove()
    throw error
  }
  byId('battle-tools').prepend(tools)
  camp.hidden = true
  const pull=byId('pull-rope') as HTMLButtonElement
  const nextStage=byId('next-stage') as HTMLButtonElement
  if (alley) {
    root.classList.add('alley')
    field.setAttribute('aria-label','雨后巷道，F 拉绳铺沙，E 踏影，J 连斩，Q 回锋，空格闪避')
    byId('stage-no').textContent='贰'
    byId('stage-name').textContent='雨后巷道'
    byId('result-place').textContent='第二关　·　雨后巷道'+(practice?'　·　演练':'')
    byId('ally').hidden=false
    byId('battle-code').textContent=practice ? '演练 · 不记战绩' : '双人讨伐'
    byId('ally-name').textContent=party?'队友':'AI 伙伴'
    pull.hidden=false
  }
  document.title = '南洋夜狩 · '+byId('stage-name').textContent
  document.body.classList.add('playing')
  field.focus({preventScroll:true})
  const controller = controls(root, togglePause,alley)
  const skills = [
    ['dodge', RULES.dodgeCd, 0], ['counter', RULES.counterCd, RULES.counterCost],
    ['dash', RULES.dashCd, RULES.dashCost],
  ] as const
  const buttons = skills.map(([skill, duration, cost]) => {
    const button = root.querySelector<HTMLButtonElement>('[data-action='+skill+']')!
    if (cost) button.title += ' · 消耗 '+cost+' 点能量'
    return { button, duration, cost, cd: (skill+'Cd') as 'counterCd'|'dashCd'|'dodgeCd' }
  })
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  let state = duo?.first ?? fresh()
  const sequence = prologue(root, sound, skip,alley,!!state.twin)
  const burst = byId('burst-label')
  const dash = root.querySelector<HTMLElement>('[data-action=dash]')!
  const touch = matchMedia('(pointer:coarse)').matches
  let phase: 'intro'|'ready'|'active'|'ending'|'settled' = reduced || (party && party.room.phase!=='intro') ? 'ready' : 'intro'
  let round = party?.room.round, previous=state, received=0, closed=''
  const sync=byId('sync-status')
  const retry=byId('retry') as HTMLButtonElement
  const online=()=>!!party?.online && (alley || party.room.connected.every(Boolean))
  if (party) {
    byId('ally').hidden=false
    byId('battle-code').textContent='房间　'+party.code+(practice?' · 演练':'')
    byId('pause-label').textContent='菜单'
    byId('pause').title='协战菜单 · P / Esc'
    byId('pause').setAttribute('aria-label','协战菜单')
    byId('pause').querySelector('path')!.setAttribute('d','M5 6h14M5 12h14M5 18h14')
  }
  const place=alley?'alley':'market'
  sound.scene(place,phase)
  hud.inert = phase==='intro'
  let slowUntil=0
  let paused = false, last = performance.now(), frame = 0
  let elapsed = 0, endTime = 0, lag = 0, message = '', until = 0
  let best: number | null = null

  const health = byId('health'), energy = byId('energy')
  const healthText = byId('health-txt'), energyText = byId('energy-txt'), timer = byId('timer')
  const showEnemies = enemyBars(byId('enemy'),bosses(state),alley)
  const intent = byId('enemy').querySelector<HTMLElement>('.intent')!
  function set(el: HTMLElement, value: string) {
    if (el.textContent !== value) el.textContent=value
  }
  function notice(text: string, duration=1.25) {
    message=text
    until=state.time+duration
  }
  const pullLabel=pull.querySelector('span')!
  function alleyHud(ready:boolean) {
    const {player:p,boss:b,alley:a}=state
    if(!a) return
    const wind=b.action==='windup', weak=b.action==='stunned'
    const aimed=b.targetSeat===0, locked=b.skill==='return' || b.progress>=ALLEY.lockAt
    const remaining=((1-b.progress)*b.duration).toFixed(1)+' 秒'
    const skill=b.skill && skillNames[b.skill]
    const tracking=(locked?'锁定':'追踪')+(aimed?'你':'队友')
    const cue=b.skill==='rush' ? skill+' · '+tracking : skill ?? tracking
    set(intent,wind ? cue+'　'+remaining : weak?'失衡 · 伤害提升　'+remaining :
      b.action==='pounce' ? skill ?? '高速滑行' : b.action==='recover'?'破绽':'油膜护体')
    intent.classList.toggle('warning',wind || b.action==='pounce')
    const close=nearRope(p)
    const canPull=canPullSand(state,p)
    const target={x:(p.x<0?-1:1)*ALLEY.ropeX,z:ALLEY.ropeZ}
    const [x,y]=arena.project(target,1.4)
    const px=Math.min(field.clientWidth-66,Math.max(66,x))
    const py=Math.min(field.clientHeight*.7,Math.max(field.clientHeight*.25,y))
    pull.hidden=p.hp<=0 || phase==='ending' || !Number.isFinite(px+py) ||
      (!close && !a.sand && a.cooldown>0 && (x<0 || x>field.clientWidth || y<0 || y>field.clientHeight))
    pull.style.left=px+'px'
    pull.style.top=py+'px'
    pull.disabled=!canPull
    if(!canPull && !close && !a.cooldown) {
      const [cx,cy]=arena.project(p,1.4)
      const arrow=['→','↘','↓','↙','←','↖','↑','↗'][(Math.round(Math.atan2(y-cy,x-cx)*4/Math.PI)+8)%8]
      set(pullLabel,'绳索 '+arrow)
    } else set(pullLabel,a.sand ? '沙地 '+a.sand.toFixed(1)+'s' : a.cooldown ? '补沙 '+Math.ceil(a.cooldown)+'s' : '拉绳铺沙')
    let text=''
    if(!p.hp) text='你已倒地 · 正在观战'
    else if(ready) text=touch?'点拉绳铺沙，等油鬼仔打滑':'按 F 铺沙，等油鬼仔滑倒'
    else if(weak) text=p.dashCd>0 || Math.hypot(p.x-b.x,p.z-b.z)<=RULES.attackRange ?
      (touch?'按住连斩':'按住 J 连斩') : (touch?'踏影靠近，按住连斩':'E 突进，按住 J 连斩')
    else if(wind && b.skill==='spin') text=inSkillArea(b,p) ? (touch?'向圈外闪避':'向圈外撤，或按 Q 格挡') : '等旋刃扫过再靠近'
    else if(wind && b.skill==='jets') text=inSkillArea(b,p) ? '横移到油浪之间的空隙' : '避开三条油浪，准备反击'
    else if(wind && sandProtects(state,p)) text='沙地已就位，等它滑倒'
    else if(wind && b.skill==='return') text=touch?'原路折返，侧闪或回锋':'原路折返，空格侧闪或 Q 回锋'
    else if(b.skill==='rush' && (wind || b.action==='pounce')) text=touch?'连滑两次，用回锋截停':'连滑两次，按 Q 截停'
    else if(isAreaSkill(b.skill) && b.action==='pounce') text='趁收招靠近，准备连斩'
    else if(wind && locked && aimed) text=touch?'锁定后闪避或回锋':'红线锁定，空格侧闪或 Q 回锋'
    else if(wind && canPull) text=touch?'拉绳铺沙，截断滑行':'按 F 拉绳，让它滑进沙地'
    else if(a.sand) text=aimed?'引它穿过中央沙地':'队友引敌，等它滑倒再进攻'
    else if(wind) text=aimed?'引它穿过场地中央':'队友被锁定，避开滑行路线'
    else if(until>state.time) text=message
    else if(canPull) text=touch?'点击拉绳铺沙':'按 F 拉绳铺沙'
    else if(!a.cooldown) text='靠近金色绳索铺沙'
    else text=touch?'闪避滑行，回锋反击':'空格闪避　·　Q 回锋反击'
    set(hint,phase==='ending'?'':text)
  }
  function updateHud() {
    const {player:p}=state
    const foes=bosses(state)
    const target=(!p.hp && state.partner ? state.partner : p).targetBoss ?? 0
    const b=foes[target]
    showEnemies(foes,target,state.shades.length)
    if (state.partner) {
      const mate=state.partner
      set(byId('ally-hp'),mate.hp ? mate.hp+' / '+mate.maxHp : '已倒地')
      byId('ally-bar').style.transform='scaleX('+mate.hp/mate.maxHp+')'
    }
    set(timer,clock(state.time))
    set(healthText,p.hp+' / '+p.maxHp)
    set(energyText,String(p.energy))
    health.style.transform='scaleX('+p.hp/p.maxHp+')'
    energy.style.transform='scaleX('+p.energy/p.maxEnergy+')'
    for (const {button,duration,cd,cost} of buttons) {
      const left = p[cd]
      button.style.setProperty('--cool',(360*left/duration)+'deg')
      button.dataset.cd=left>0 ? left.toFixed(1) : ''
      button.classList.toggle('empty',p.energy<cost)
    }
    if(alley) return alleyHud(phase==='ready')
    const loading = b.action==='windup'
    const flee = b.action==='flee'
    const weak = b.action==='stunned'
    const ready = phase==='ready'
    const formation = state.shades.length>0
    dash.classList.toggle('lead',ready && formation)
    const incoming=state.twin && foes.find(enemy=>enemy.targetSeat===0 && enemy.action==='windup' && !enemy.skill)
    const areas=foes.filter(enemy=>isAreaSkill(enemy.skill) && (enemy.action==='windup' ||
      (enemy.skill==='slam' && enemy.action==='pounce')))
    const danger=areas.filter(enemy=>inSkillArea(enemy,p)).sort((a,b)=>timeToImpact(a)-timeToImpact(b))[0]
    let text=''
    if (party && !p.hp) text='你已倒地　·　正在观战'
    else if (ready) text=touch ? '点击踏影，突进破阵' : '按 E 踏影破阵，按住 J 连斩'
    else if (formation) text=touch ? '踏影破阵，或闪避扑击' : 'E 踏影破阵　·　空格闪避'
    else if (danger?.skill==='slam') text=touch?'闪出落点，躲开重砸':'按空格闪出落点，躲开重砸'
    else if (danger?.skill==='claws') text=touch?'绕到背后，或回锋挡爪':'绕到背后，或按 Q 挡爪'
    else if (danger?.skill==='curse') text='外环吸能，贴近小鬼或退到圈外'
    else if (incoming) {
      const name=twinNames[foes.indexOf(incoming)]
      text=name+(incoming.stealing?'要窃能':'扑向你')+(touch?'，闪避或回锋':'，空格闪避或 Q 回锋')
    }
    else if (areas.length) text=areas[0].skill==='curse'?'避开外环，内圈可以进攻':'避开预警区，等它出手再反击'
    else if (party && loading && b.targetSeat===1) text='小鬼瞄准队友，趁机攻击'
    else if (loading && b.attacks===1) {
      if (state.shattered===3 && b.progress<.42) text=touch ? '按住连斩，命中回能' : '按住 J 连斩，命中回能'
      else text=touch ? '向侧面闪避，躲开红线' : '按空格侧闪，躲开红线'
    }
    else if (loading && b.attacks===2) text=touch ? '小心窃能，扑击前按回锋' : '小心窃能，扑击前按 Q 格挡'
    else if (flee) text=!p.dashCd && p.energy>=RULES.dashCost
      ? touch ? '踏影追击，夺回能量' : '按 E 追击，夺回能量'
      : '追上小鬼，攻击夺回能量'
    else if (state.orb || state.twinOrb) text=state.twin?'靠近能量球，帮失主回能':'靠近青色能量球，拾回能量'
    else if (until>state.time) text=message
    else if (weak) text='趁小鬼失衡，连续攻击'
    else if (state.twin && foes.some(enemy=>!enemy.hp)) text='合力击败'+twinNames[target]+'小鬼'
    else if (b.attacks<2 && b.action==='recover') text='靠近后按住连斩'
    set(hint,phase==='ending'?'':text)
  }

  function react(event: BattleEvent) {
    const {type,target,amount} = event
    const ally=event.seat===1 && state.partner
    arena.event(event,state,elapsed)
    if (type==='defeat') {
      const name=twinNames[event.bossId ?? 0]
      notice(name+'已击败，转攻另一只',1.6)
      burst.hidden=false
      burst.textContent=name+'已击败'
      slowUntil=elapsed
      if(!reduced) burst.animate([{opacity:0},{opacity:1,offset:.2},{opacity:1,offset:.7},{opacity:0}],{duration:450})
    }
    if(type==='sand') notice(ally?'伙伴已铺沙':'沙地已铺好')
    if(type==='slip'){
      burst.hidden=false
      burst.textContent='滑倒失衡'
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
    if (ally && type!=='rage' && target!=='boss') return
    if (type==='hit' && target==='player') {
      impact.animate([{opacity:.75},{opacity:0}],{duration:340})
    }
    if (type==='guard') notice('回锋成功　·　反击')
    if (type==='drain') notice('噬灵环吸走 '+amount+' 点能量')
    if (type==='evade') notice('闪避成功')
    if (type==='miss') notice(alley?'油鬼仔滑空了':'小鬼扑空了')
    if (type==='pickup') notice('能量已追回')
    if (type==='rage') {
      const who=state.twin?twinNames[event.bossId ?? 0]:'小鬼'
      notice((alley?'油鬼仔':who)+'狂暴，出招加快')
    }
    if (type==='energy' && !ally) notice('能量不足，连斩命中可回复')
    if (type==='hit'||type==='steal'||type==='drain'||type==='pickup'||type==='guard') {
      const node=document.createElement('b')
      const actor=target==='boss' ? bosses(state)[event.bossId ?? 0] : state.player
      const [x,y]=arena.project(actor,target==='player'?2.35:2.05)
      const energyEvent=type==='steal'||type==='drain'||type==='pickup'
      node.style.left=(x+(party && target==='boss' ? ally ? 21 : -21 : 0))+'px'
      node.style.top=(y+(energyEvent?30:0))+'px'
      node.className=type==='guard'||energyEvent||ally?'spirit':target
      node.textContent=type==='guard'?'格挡':energyEvent?(type==='pickup'?'+':'−')+amount+' 能量':'−'+amount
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
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat||e.isComposing) return
    if (phase==='intro') {
      if (['Enter','NumpadEnter','Space','Escape'].includes(e.code)) {
        e.preventDefault()
        skip()
      } else if (['KeyW','KeyA','KeyS','KeyD','KeyE','KeyJ','KeyQ'].includes(e.code) || (alley && e.code==='KeyF')) {
        // 直接出招可以打断演出，仍把这一次输入传给控制器。
        skip()
      }
    } else if ((paused || phase==='settled') && e.code==='KeyB') {
      e.preventDefault()
      byId('return').click()
    }
  }
  window.addEventListener('keydown',shortcut,true)
  function dialog(isPause: boolean) {
    burst.hidden=true
    const win=state.status==='won'
    curtain.hidden=false
    hud.inert=true
    field.inert=true
    numbers.replaceChildren()
    controller.reset()
    byId('resume').hidden=!isPause
    byId('retry').hidden=isPause
    nextStage.hidden=isPause || !win || alley
    retry.classList.toggle('primary',nextStage.hidden)
    if(!isPause && win && !practice) markCleared(stage)
    byId('result').textContent=isPause?(party?'协战菜单':'暂歇片刻'):win?'讨伐成功':'讨伐失败'
    byId('result-note').textContent=isPause?'按住连斩回复能量，回锋格挡扑击，踏影突进追击。':
      win ? '已解锁第二关 · 雨后巷道。':
      '避开红色预警，等小鬼扑空后再反击。'
    byId('record').textContent='战斗用时 '+clock(state.time)+(win && best ? '　·　最佳 '+clock(best) : '')
    if (party) {
      byId('result-note').textContent=isPause ? '战斗仍在继续，离开将结束双方的房间。' :
        win ? '双人协战完成，战绩与单人挑战分开。' : '倒下一人后，存活的队友仍然可以获胜。'
      updateParty()
    }
    if(alley && !closed) {
      byId('result-note').textContent=isPause ? (party?'协战仍在继续，离开将结束房间。':'靠近绳索按 F 铺沙，等它失衡再突进连斩。') :
        win ? (practice?'演练完成。通关村口夜市后可记录第二关战绩。':'油鬼仔已伏诛，雨声渐歇。') : '开场按 F 铺沙，等它滑倒，再按 E 突进。'
    }
    byId(isPause?'resume':!nextStage.hidden?'next-stage':'retry').focus()
  }
  function continuePlay(){
    curtain.hidden=true
    hud.inert=false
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
    if (party && online()) party.send('input',controller.read())
  }
  function restart(next: Battle) {
    phase='ready'
    sound.scene(place,'ready')
    state=previous=next
    received=performance.now()
    slowUntil=lag=elapsed=until=0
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
      if (party && online()) party.send('input',controller.read())
    }
  }
  function visibility() { if (document.hidden) blur() }
  window.addEventListener('blur',blur)
  document.addEventListener('visibilitychange',visibility)
  byId('pause').onclick=togglePause
  byId('resume').onclick=togglePause
  retry.onclick=()=>{
    if (party) party.send('retry')
    else restart(fresh())
  }
  nextStage.onclick=()=>{
    if(party) party.send('next')
    else { dispose(); leave(true) }
  }
  byId('return').onclick=()=>{ dispose(); leave() }
  function dispose(){
    sound.menu(false)
    sound.scene('camp','ready')
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown',shortcut,true)
    window.removeEventListener('blur',blur)
    document.removeEventListener('visibilitychange',visibility)
    if (party) {
      party.update=undefined
      party.ended=undefined
    }
    sequence.hide()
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
    if(alley) set(byId('ally-name'),room.connected[1-seat]?'队友':'AI 托管')
    const waiting = !party.online ? '网络中断，正在重连…' :
      !online() ? '队友掉线，战斗暂停 · 保留席位 30 秒' :
      room.phase==='intro' && phase==='ready' ? '等待队友看完开场…' : ''
    sync.hidden=!waiting || !!closed
    set(sync,waiting)
    if (!online()) controller.reset()
    if (!curtain.hidden) {
      if (closed) {
        byId('result-note').textContent=closed
        retry.hidden=nextStage.hidden=true
        byId('return').focus()
      } else if (!paused) {
        nextStage.disabled=!online() || room.next?.[seat]
        set(nextStage,room.next?.[seat]?'等待队友同行':room.next?.[1-seat]?'同意前往第二关':'结伴前往第二关')
        retry.disabled=!online() || room.retry[seat]
        set(retry,waiting ? '等待重连' : room.retry[seat] ? '等待队友确认' :
          room.retry[1-seat] ? '接受再战 ↵' : '一起再战 ↵')
      }
    }
  }
  function receive(next?:Battle) {
    if (!party) return
    if (!next) { updateParty(); return }
    if (duo && !alley && next.alley) {
      dispose()
      enterHunt(outfit,sound,leave,{...duo,first:next},2)
      return
    }
    if (round!==party.room.round) {
      round=party.room.round
      cancelAnimationFrame(frame)
      restart(next)
      updateParty()
      return
    }
    previous=state
    state=next
    received=performance.now()
    if (party.room.phase==='active' || party.room.phase==='settled') sound.frame(state,controller.yaw)
    for (const event of state.events) react(event)
    if (phase!=='ending' && phase!=='settled') {
      if (state.status!=='playing') {
        phase='ending'
        endTime=elapsed+.85
        if (paused) continuePlay()
      } else if (party.room.phase==='active') phase='active'
      else if (party.room.phase==='intro' && phase==='ready') party.send('ready')
    }
    updateParty()
  }
  function endParty(reason:string) {
    closed=reason
    if (phase!=='settled' && phase!=='ending') {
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
      // 服务端统一推进世界。客户端只提交意图，帧率不影响移动速度或连斩频率。
      lag+=dt
      if (lag>=1/30 && online() && state.player.hp &&
          (party.room.phase==='ready'||party.room.phase==='active')) {
        lag=0
        party.send('input',controller.read())
      }
    } else lag+=step
    while(!party && lag>=pace && phase!=='ending'){
      const {action, progress}=state.player
      const input=controller.read(action==='dash' && progress<1)
      lag-=pace
      if (phase==='ready') {
        if (!Object.values(input).some(Boolean)) continue
        phase='active'
      }
      if(alley) stepDuoBattle(state,[input,allyInput(state,1)],pace)
      else stepBattle(state,input,pace)
      sound.frame(state,controller.yaw)
      for(const event of state.events) react(event)
      if (state.status!=='playing') {
        if (state.status==='won' && !practice) best=recordWin(state.time,stage)
        phase='ending'
        endTime=elapsed+.85
      }
    }
    if (phase==='active' && (!party || online())) {
      const actor=state.player.hp ? state.player : state.partner ?? state.player
      const partner=state.player.hp && state.partner?.hp ? state.partner : undefined
      const target=bosses(state)[actor.targetBoss ?? 0]
      const mate=partner && {x:partner.x-target.x,z:partner.z-target.z}
      controller.frameMelee(actor.x-target.x,actor.z-target.z,dt,mate)
    }
    const visual=party ? tweenBattle(previous,state,(now-received)/50) : state
    arena.draw(visual,controller.yaw,elapsed,dt,phase)
    updateHud()
    if (phase==='ending' && elapsed>=endTime) {
      phase='settled'
      dialog(false)
      return
    }
    frame=requestAnimationFrame(loop)
  }
  if (party) {
    party.update=receive
    party.ended=endParty
    receive(state)
  }
  loop(last)
}
