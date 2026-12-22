import type { BattleInput } from '../game/combat'

type Skill = 'attack' | 'dodge' | 'counter' | 'dash' | 'interact'
const skills: Record<string, Skill> = {
  KeyJ: 'attack', Space: 'dodge', KeyQ: 'counter', KeyE: 'dash',
}
const moveKeys = ['KeyA', 'KeyD', 'KeyW', 'KeyS']
const turnKeys = ['ArrowLeft', 'ArrowRight']

// 按键和触摸共用一次性技能队列，避免低帧率下漏掉快速点击。
export function controls(root: HTMLElement, pause: () => void, interactable=false,
  onPress?:(skill:Skill)=>void, onMove?:()=>void) {
  const bindings: Record<string, Skill> = interactable ? { ...skills, KeyF:'interact' } : skills
  const abort = new AbortController()
  const opts = { signal: abort.signal }
  const field = root.querySelector('canvas')!
  const stick = root.querySelector<HTMLElement>('#stick')!
  const knob = stick.querySelector('i')!
  const keys = new Set<string>()
  const pending = new Set<Skill>()
  const attacks = new Set<number>()
  let yaw = 0, sx = 0, sz = 0, manualTime = 0
  let joy: number | undefined
  let orbit: { id: number, x: number } | undefined
  const enabled = () => !root.hidden && !root.querySelector<HTMLElement>('#hud')!.inert
  function press(skill:Skill) {
    pending.add(skill)
    onPress?.(skill)
  }
  function reset() {
    keys.clear()
    pending.clear()
    attacks.clear()
    orbit = undefined
    joy = undefined
    sx = sz = 0
    knob.style.transform = ''
  }
  window.addEventListener('keydown', e => {
    if (root.hidden || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (!e.repeat) pause()
      return
    }
    if (!enabled() || !(bindings[e.code] || moveKeys.includes(e.code) || turnKeys.includes(e.code))) return
    e.preventDefault()
    if (e.repeat || (moveKeys.includes(e.code) && keys.has(e.code))) return
    keys.add(e.code)
    if (bindings[e.code]) press(bindings[e.code])
    else if (moveKeys.includes(e.code)) onMove?.()
  }, opts)
  window.addEventListener('keyup', e => {
    if (keys.delete(e.code) && moveKeys.includes(e.code)) onMove?.()
  }, opts)
  field.addEventListener('contextmenu', e => e.preventDefault(), opts)
  // Mac 触控板左右双指滑动，保留浏览器的捏合缩放。
  field.addEventListener('wheel', e => {
    if (e.ctrlKey || e.metaKey || !enabled() || !e.deltaX) return
    e.preventDefault()
    yaw -= e.deltaX * (e.deltaMode === 1 ? .045 : .004)
    manualTime = 1.5
  }, { ...opts, passive: false })
  field.addEventListener('pointerdown', e => {
    if (!enabled()) return
    field.setPointerCapture(e.pointerId)
    if (e.pointerType === 'mouse' && e.button === 0) {
      attacks.add(e.pointerId)
      press('attack')
    } else orbit = { id: e.pointerId, x: e.clientX }
  }, opts)
  field.addEventListener('pointermove', e => {
    if (orbit?.id !== e.pointerId) return
    yaw -= (e.clientX - orbit.x) * .007
    manualTime = 1.5
    orbit.x = e.clientX
  }, opts)

  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-action]')) {
    const skill = button.dataset.action as Skill
    button.addEventListener('pointerdown', e => {
      e.preventDefault()
      if (e.button !== 0 || !enabled()) return
      button.setPointerCapture(e.pointerId)
      if (skill === 'attack') attacks.add(e.pointerId)
      press(skill)
    }, opts)
    button.addEventListener('click', e => {
      if (e.detail === 0 && enabled()) press(skill)
    }, opts)
  }

  function move(e: PointerEvent) {
    if (joy !== e.pointerId) return
    const box = stick.getBoundingClientRect()
    const x = e.clientX - box.left - box.width/2
    const z = e.clientY - box.top - box.height/2
    const radius = box.width * .36
    const scale = Math.max(radius, Math.hypot(x,z))
    const moving = !!(sx || sz)
    sx = x/scale
    sz = z/scale
    knob.style.transform = `translate(${sx*radius}px,${sz*radius}px)`
    // 摇杆可能从正中心起拖。只在开始和停下时抢发，滑动期间按正常帧率采样。
    if (moving !== !!(sx || sz)) onMove?.()
  }
  stick.addEventListener('pointerdown', e => {
    if (joy !== undefined || !enabled()) return
    stick.setPointerCapture(e.pointerId)
    joy = e.pointerId
    move(e)
  }, opts)
  stick.addEventListener('pointermove', move, opts)
  root.addEventListener('lostpointercapture', e => {
    attacks.delete(e.pointerId)
    if (orbit?.id === e.pointerId) orbit = undefined
    if (joy === e.pointerId) {
      joy = undefined
      const moving = sx || sz
      sx = sz = 0
      knob.style.transform = ''
      if (moving) onMove?.()
    }
  }, opts)

  function direction() {
    const x = Number(keys.has('KeyD')) - Number(keys.has('KeyA')) + sx
    const z = Number(keys.has('KeyS')) - Number(keys.has('KeyW')) + sz
    const c = Math.cos(yaw), s = Math.sin(yaw)
    return {x: x*c + z*s, z: z*c - x*s}
  }
  function read(queueAttack = false): BattleInput {
    const input = {
      ...direction(),
      attack: attacks.size > 0 || keys.has('KeyJ') || pending.has('attack'),
      dodge: pending.has('dodge'), counter: pending.has('counter'), dash: pending.has('dash'),
      ...(interactable ? {interact:pending.has('interact')} : {}),
    }
    pending.clear()
    // 技能尚在收势时，保留一次短按的普通攻击。
    if (queueAttack && input.attack) pending.add('attack')
    return input
  }
  function turn(dt: number) {
    const direction = Number(keys.has('ArrowLeft')) - Number(keys.has('ArrowRight'))
    if (!direction) return
    yaw += dt * direction * 2.35
    manualTime = 1.5
  }
  // 两人近身且前后重叠时从侧面取景。移动或手动转镜期间保持玩家选定的方向。
  function frameMelee(dx: number, dz: number, dt: number, mate?: {x: number, z: number}) {
    manualTime = Math.max(0, manualTime-dt)
    if (manualTime || joy !== undefined || orbit || moveKeys.some(key => keys.has(key))) return
    const gap = Math.hypot(dx, dz)
    if (gap >= 2.8 || gap < .01) return
    // 两人从同侧贴近时，以两人的中线选取侧面，避开同伴挡住小鬼的角度。
    if (mate && Math.hypot(mate.x,mate.z)<2.8 && dx*mate.x+dz*mate.z>0) {
      const center = Math.atan2(dx+mate.x,dz+mate.z) - yaw
      const offset = Math.atan2(Math.sin(center),Math.cos(center))
      const turn = Math.max(0,1.86-Math.abs(offset))
      const side = Math.abs(offset)<.01 ? Math.sin(Math.atan2(dx,dz)-yaw) : offset
      yaw += (side>0 ? -1 : 1) * Math.min(dt*1.85,turn*(1-Math.exp(-dt*6)))
      return
    }
    const offset = Math.atan2(dx, dz) - yaw
    const side = Math.sin(offset)
    const needed = Math.min(1.28, 1.6/gap)
    const turn = Math.max(0, needed - Math.asin(Math.min(1, Math.abs(side))))
    const direction = side * Math.cos(offset) > 0 ? -1 : 1
    yaw += direction * Math.min(dt*1.64, turn*(1-Math.exp(-dt*7)))
  }
  return {
    read, direction, reset, turn, frameMelee,
    get pending() { return pending.size > 0 },
    get yaw() { return yaw },
    recenter() { yaw = manualTime = 0 },
    dispose() { abort.abort() }
  }
}
