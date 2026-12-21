import type { Battle } from '../game/combat'
import type { combatCues, PlayEffect } from './cues'
import type { createMixer } from './mixer'
import type { Place, Section } from './score'

export type GameAudio = ReturnType<typeof gameAudio>

const soundKey='nanyang-night-hunt.sound.v1'
const modules={mixer:()=>import('./mixer.ts'),cues:()=>import('./cues.ts')}

// 全页只申请一次音频设备。浏览器拦截自动播放时，在玩家第一次操作中恢复它。
export function gameAudio(button:HTMLElement,load=modules) {
  let ctx:AudioContext | undefined, mix:ReturnType<typeof createMixer> | undefined
  let loadingMixer=false,loadingCues=false
  let cues:typeof combatCues|undefined,combat:ReturnType<typeof combatCues>|undefined
  let place:Place='camp', section:Section='ready', paused=false
  let enabled=true
  try { enabled=localStorage.getItem(soundKey)!=='off' } catch { /* 私密浏览仍可使用声音 */ }
  let timer:number|undefined, suspend:number|undefined
  const audible=()=>enabled && !document.hidden
  const active=()=>audible() && ctx?.state==='running'
  const play:PlayEffect=(...args)=>{ if (active() && !paused) mix?.effect(...args) }

  // 营地音乐无需战斗规则。慢请求跨过开场或换关时只跟随当前场景，不补播旧招式。
  async function prepareCues() {
    if (place==='camp' || !active() || cues || loadingCues) return
    loadingCues=true
    try {
      cues=(await load.cues()).combatCues
      combat=cues(play)
    } catch (error) {
      console.warn('无法加载战斗音效',error)
    } finally {
      loadingCues=false
    }
  }

  function scene(next:Place, part:Section) {
    if (place===next && section===part) return
    place=next
    section=part
    if (part==='ready' || part==='intro') combat=cues?.(play)
    if (!cues) void prepareCues()
    if (active()) mix?.scene(place,section)
  }
  function tick() {
    if (!ctx || !mix || !active()) return
    mix.scene(place,section)
    mix.schedule(ctx.currentTime+.16)
    mix.warm()
  }
  function label() {
    button.setAttribute('aria-pressed',String(enabled))
    button.title=enabled?'关闭声音 · M':'开启声音 · M'
    button.setAttribute('aria-label',enabled?'关闭声音':'开启声音')
  }
  function silence() {
    window.clearInterval(timer)
    timer=undefined
    window.clearTimeout(suspend)
    mix?.volume(0)
    mix?.stop()
    // 先淡出，避免 suspend 冻住一半的斩击，下一次打开时突然续响。
    suspend=window.setTimeout(()=>{ if (!audible()) void ctx?.suspend().catch(()=>{}) },150)
  }
  async function wake() {
    if (!audible()) return
    window.clearTimeout(suspend)
    try {
      // 在用户手势的同步调用栈内解锁设备，权限请求不能排到动态导入之后。
      ctx ??= new window.AudioContext()
      if (ctx.state!=='running') await ctx.resume()
      if (!active()) return
      void prepareCues()
      if (timer!==undefined || loadingMixer) return
      if (!mix) {
        loadingMixer=true
        try {
          const {createMixer}=await load.mixer()
          if (!active()) return
          mix=createMixer(ctx)
        } finally {
          loadingMixer=false
        }
      }
      mix.volume(paused ? .19 : 1)
      tick()
      timer=window.setInterval(tick,55)
    } catch (error) {
      if (!audible() || timer!==undefined || loadingMixer) return
      if (error instanceof DOMException && error.name==='NotAllowedError') return
      enabled=false
      silence()
      label()
      console.warn('无法启动游戏声音',error)
    }
  }
  if (!window.AudioContext) {
    enabled=false
    button.hidden=true
  }
  label()
  if (enabled) void wake()
  function unlock(event:Event) {
    if (!audible() || (active() && timer!==undefined)) return
    if (button.contains(event.target as Node)) return
    if (event instanceof KeyboardEvent && event.code==='KeyM') return
    void wake()
  }
  // 触摸屏在抬手时才授予播放权限。保留监听也能从系统打断中恢复。
  for (const type of ['pointerdown','pointerup','keydown','click']) {
    document.addEventListener(type,unlock,true)
  }
  button.onclick=()=>{
    if (!window.AudioContext) return
    enabled=!enabled
    try { localStorage.setItem(soundKey,enabled ? 'on' : 'off') } catch { /* 本页内仍有效 */ }
    label()
    if (audible()) void wake()
    else silence()
  }
  document.addEventListener('visibilitychange',()=>{
    if (!enabled) return
    if (document.hidden) silence()
    else void wake()
  })

  return {
    scene, play,
    menu(open:boolean) {
      paused=open
      if (active()) mix?.volume(open ? .19 : 1)
    },
    frame(state:Battle,yaw:number) {
      if (state.status==='playing') {
        const angry=(state.boss.hp && state.boss.enraged) || (state.twin?.hp && state.twin.enraged)
        scene(place,angry?'rage':'battle')
      }
      combat?.(state,yaw)
      if (state.status==='won' || state.status==='lost') scene(place,state.status)
    },
  }
}
