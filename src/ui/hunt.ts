import { createBattle, RULES, stepBattle } from '../game/combat'
import type { BattleEvent } from '../game/combat'
import { recordWin } from '../game/progress'
import type { appearance } from '../game/character'
import { createArena } from '../scene/arena.js'
import { INTRO } from '../scene/opening.js'
import { prologue } from './prologue'
import { controls } from './controls'
import layout from './hunt.html?raw'

const clock = (seconds: number) => [Math.floor(seconds/60),Math.floor(seconds%60)]
  .map(value => String(value).padStart(2,'0')).join(':')

export function enterHunt(outfit: ReturnType<typeof appearance>, sound: () => AudioContext | undefined, leave: () => void) {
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
    arena = createArena(field, outfit)
  } catch (error) {
    root.remove()
    throw error
  }
  byId('battle-tools').prepend(tools)
  camp.hidden = true
  document.title = "南洋夜狩 · 村口夜市"
  document.body.classList.add('playing')
  field.focus({preventScroll:true})
  const controller = controls(root, togglePause)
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
  const sequence = prologue(root, sound, skip)
  const burst = byId('burst-label')
  const dash = root.querySelector<HTMLElement>('[data-action=dash]')!
  const touch = matchMedia('(pointer:coarse)').matches
  let state = createBattle({opening:true})
  let phase: 'intro'|'ready'|'active'|'ending'|'settled' = reduced ? 'ready' : 'intro'
  hud.inert = phase==='intro'
  let slowUntil=0
  let paused = false, last = performance.now(), frame = 0
  let elapsed = 0, endTime = 0, lag = 0, message = '', until = 0
  let best: number | null = null

  const health = byId('health'), energy = byId('energy'), bossBar = byId('boss-hp'), stagger = byId('stagger')
  const healthText = byId('health-txt'), energyText = byId('energy-txt'), bossText = byId('boss-txt')
  const intent = byId('intent'), rage = byId('rage'), timer = byId('timer')
  function set(el: HTMLElement, value: string) {
    if (el.textContent !== value) el.textContent=value
  }
  function notice(text: string, duration=1.25) {
    message=text
    until=state.time+duration
  }
  function updateHud() {
    const {player:p,boss:b}=state
    set(timer,clock(state.time))
    set(healthText,p.hp+' / '+p.maxHp)
    set(energyText,String(p.energy))
    set(bossText,Math.ceil(100*b.hp/b.maxHp)+'%')
    health.style.transform='scaleX('+p.hp/p.maxHp+')'
    energy.style.transform='scaleX('+p.energy/p.maxEnergy+')'
    bossBar.style.transform='scaleX('+b.hp/b.maxHp+')'
    stagger.style.transform='scaleX('+b.stagger/b.maxStagger+')'
    rage.hidden=!b.enraged
    for (const {button,duration,cd,cost} of buttons) {
      const left = p[cd]
      button.style.setProperty('--cool',(360*left/duration)+'deg')
      button.dataset.cd=left>0 ? left.toFixed(1) : ''
      button.classList.toggle('empty',p.energy<cost)
    }
    const loading = b.action==='windup'
    const flee = b.action==='flee'
    const weak = b.action==='stunned'
    const ready = phase==='ready'
    const formation = state.shades.length>0
    dash.classList.toggle('lead',ready && formation)
    set(intent, formation ? '幻影 × '+state.shades.length : loading?(b.stealing?'窃能扑击':'扑击')+'　'+((1-b.progress)*b.duration).toFixed(1)+' 秒':
      weak?'失衡　·　伤害提升':flee?'携能逃跑':b.action==='recover'?'破绽':'')
    intent.classList.toggle('warning',loading)
    let text=''
    if (ready) text=touch ? '点击踏影，突进破阵' : '按 E 踏影破阵，按住 J 连斩'
    else if (formation) text=touch ? '踏影破阵，或闪避扑击' : 'E 踏影破阵　·　空格闪避'
    else if (loading && b.attacks===1) {
      if (state.shattered===3 && b.progress<.42) text=touch ? '按住连斩，命中回能' : '按住 J 连斩，命中回能'
      else text=touch ? '向侧面闪避，躲开红线' : '按空格侧闪，躲开红线'
    }
    else if (loading && b.attacks===2) text=touch ? '小心窃能，扑击前按回锋' : '小心窃能，扑击前按 Q 格挡'
    else if (flee) text=!p.dashCd && p.energy>=RULES.dashCost
      ? touch ? '踏影追击，夺回能量' : '按 E 追击，夺回能量'
      : '追上小鬼，攻击夺回能量'
    else if (state.orb) text='靠近青色能量球，拾回能量'
    else if (until>state.time) text=message
    else if (weak) text='趁小鬼失衡，连续攻击'
    else if (b.attacks<2 && b.action==='recover') text='靠近后按住连斩'
    set(hint,phase==='ending'?'':text)
  }

  function chime(kind: BattleEvent['type'] | 'windup', player: boolean) {
    const ctx = sound()
    if (!ctx || ctx.state!=='running') return
    const hz = kind==='break'?180:kind==='windup'?420:kind==='guard'?880:kind==='hit'?(player?108:290):kind==='pickup'?655:kind==='rage'?95:0
    if (!hz) return
    const tone=ctx.createOscillator(), volume=ctx.createGain(), now=ctx.currentTime
    const length=kind==='hit' ? .12 : .31
    tone.type=kind==='pickup'?'sine':'triangle'
    tone.frequency.setValueAtTime(hz,now)
    tone.frequency.exponentialRampToValueAtTime(kind==='pickup'||kind==='windup'?990:hz*.35,now+length)
    volume.gain.setValueAtTime(.065,now)
    volume.gain.exponentialRampToValueAtTime(.0001,now+length)
    tone.connect(volume).connect(ctx.destination)
    tone.start(now)
    tone.stop(now+length)
  }
  function react(event: BattleEvent) {
    const {type,target,amount} = event
    arena.event(event,state,elapsed)
    if (type==='break') {
      slowUntil=elapsed+(reduced ? 0 : .52)
      burst.hidden=false
      burst.textContent=state.player.action==='dash' ? '一击破阵' : '三影尽破'
      if (!reduced) burst.animate([{opacity:0,transform:'scale(1.4)'},{opacity:1,transform:'scale(1)',offset:.22},{opacity:1,offset:.68},{opacity:0}],{duration:950,fill:'forwards'})
      notice('幻影已破，能量回复',1.2)
    }
    chime(type,target==='player')
    if (type==='hit' && target==='player') {
      impact.animate([{opacity:.75},{opacity:0}],{duration:340})
    }
    if (type==='guard') notice('回锋成功　·　反击')
    if (type==='evade') notice('闪避成功')
    if (type==='miss') notice('小鬼扑空了')
    if (type==='pickup') notice('能量已追回')
    if (type==='rage') notice('小鬼狂暴，扑击加快')
    if (type==='energy') notice('能量不足，连斩命中可回复')
    if (type==='hit'||type==='steal'||type==='pickup'||type==='guard') {
      const node=document.createElement('b')
      const [x,y]=arena.project(state[target],target==='player'?2.35:2.05)
      const energyEvent=type==='steal'||type==='pickup'
      node.style.left=x+'px'
      node.style.top=(y+(energyEvent?30:0))+'px'
      node.className=type==='guard'||energyEvent?'spirit':target
      node.textContent=type==='guard'?'格挡':type==='steal'?'−'+amount+' 能量':type==='pickup'?'+'+amount+' 能量':'−'+amount
      numbers.append(node)
      node.onanimationend=()=>node.remove()
    }
  }

  function skip() {
    if (phase!=='intro') return
    phase='ready'
    sequence.hide()
    arena.reset()
    controller.reset()
    hud.inert=false
    lag=0
    field.focus({preventScroll:true})
  }
  function shortcut(e: KeyboardEvent) {
    if(e.ctrlKey||e.metaKey||e.altKey||e.repeat||e.isComposing) return
    if (phase==='intro') {
      if (['Enter','NumpadEnter','Space','Escape'].includes(e.code)) {
        e.preventDefault()
        skip()
      } else if (['KeyW','KeyA','KeyS','KeyD','KeyE','KeyJ','KeyQ'].includes(e.code)) {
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
    byId('result').textContent=isPause?'暂歇片刻':win?'讨伐成功':'讨伐失败'
    byId('result-note').textContent=isPause?'按住连斩回复能量，回锋格挡扑击，踏影突进追击。':
      win ? (best?'首关已通关，雨后巷道将在下一阶段开放。':'讨伐完成，浏览器未允许保存战绩。'):
      '避开红色预警，等小鬼扑空后再反击。'
    byId('record').textContent='战斗用时 '+clock(state.time)+(win && best ? '　·　最佳 '+clock(best) : '')
    byId(isPause?'resume':'retry').focus()
  }
  function continuePlay(){
    curtain.hidden=true
    hud.inert=false
    field.inert=false
    field.focus({preventScroll:true})
    paused=false
    last=performance.now()
    frame=requestAnimationFrame(loop)
  }
  function togglePause() {
    if (phase==='intro') { skip(); return }
    if (phase==='ending'||phase==='settled') return
    if (paused) return continuePlay()
    paused=true
    cancelAnimationFrame(frame)
    dialog(true)
  }
  function restart() {
    phase='ready'
    state=createBattle({opening:true})
    slowUntil=lag=elapsed=until=0
    numbers.replaceChildren()
    controller.reset()
    controller.recenter()
    arena.reset()
    continuePlay()
  }
  function blur() {
    if (!paused && phase==='active') togglePause()
    else controller.reset()
  }
  function visibility() { if (document.hidden) blur() }
  window.addEventListener('blur',blur)
  document.addEventListener('visibilitychange',visibility)
  byId('pause').onclick=togglePause
  byId('resume').onclick=togglePause
  byId('retry').onclick=restart
  byId('return').onclick=()=>{
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown',shortcut,true)
    window.removeEventListener('blur',blur)
    document.removeEventListener('visibilitychange',visibility)
    controller.dispose()
    arena.dispose()
    camp.querySelector('header')!.append(tools)
    root.remove()
    camp.hidden=false
    document.title=campTitle
    document.body.classList.remove('playing')
    leave()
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
    lag+=step
    while(lag>=pace && phase!=='ending'){
      const {action, progress}=state.player
      const input=controller.read(action==='dash' && progress<1)
      lag-=pace
      if (phase==='ready') {
        if (!Object.values(input).some(Boolean)) continue
        phase='active'
      }
      const previousAttacks = state.boss.attacks
      stepBattle(state,input,pace)
      if (state.boss.attacks !== previousAttacks) chime('windup',false)
      for(const event of state.events) react(event)
      if (state.status!=='playing') {
        if (state.status==='won') best=recordWin(state.time)
        phase='ending'
        endTime=elapsed+.85
      }
    }
    if (phase==='active') {
      controller.frameMelee(state.player.x-state.boss.x,state.player.z-state.boss.z,dt)
    }
    arena.draw(state,controller.yaw,elapsed,dt,phase)
    updateHud()
    if (phase==='ending' && elapsed>=endTime) {
      phase='settled'
      dialog(false)
      return
    }
    frame=requestAnimationFrame(loop)
  }
  loop(last)
}
