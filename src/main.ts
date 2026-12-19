import { enterHunt } from './ui/hunt'
import { setupParty } from './ui/party'
import { cleared, type Stage } from './game/progress'
import { setupRoute } from './ui/route'
import './ui/hunt.css'
import { appearance, getProfession, palettes, professions, restore, saveKey } from './game/character'
import type { Appearance } from './game/character'
import { preview } from './scene/preview.js'

const el = (id: string) => document.getElementById(id)!
const canvas = el('portrait') as HTMLCanvasElement
const viewer = preview(canvas, el('lake'))
if (!viewer) {
  el('fallback').hidden = false
  document.querySelector<HTMLElement>('.rotate')!.hidden = true
}

let saved: string | null = null
try { saved = localStorage.getItem(saveKey) } catch { /* 禁用存储时仍可预览 */ }
const character = restore(saved)

const symbols = {
  pendekar: 'm7 19 4-4m-6-3 7 7m-3-6 8-9 4-1-1 5-8 8M5 17l2 2-3 2-1-1zM4 4l4 1 2 3-2 2-3-2zM16 16l5 5m-5-3 3-3',
  bomoh: 'M12 2 9 9 3 12l6 3 3 7 3-7 6-3-6-3zM12 9l-2 3 2 3 2-3zM4 3v4M2 5h4m14 12v4m-2-2h4',
  ranger: 'M5 20 21 4m-6 0h6v6M2 16l4 2 2 4m-5-9C4 7 8 4 12 3L21 13q-1 6-9 8M5 10l9 9',
  healer: 'M12 21C5 17 7 8 12 3c5 5 7 14 0 18ZM7 11 2 8q0 11 10 13 10-2 10-13l-5 3M12 21v-9',
}

const jobs = el('jobs')
for (const job of professions) {
  const button = document.createElement('button')
  button.dataset.job = job.id
  button.dataset.hotkey = String(jobs.childElementCount + 1)
  button.setAttribute("aria-keyshortcuts", button.dataset.hotkey)
  button.innerHTML = '<svg viewBox="0 0 24 24"><path d="'+symbols[job.id]+'"/></svg><span>'+job.name+'</span>'
  button.onclick = () => {
    if (character.profession === job.id) return
    character.profession = job.id
    character.cloth = job.cloth
    refresh()
  }
  jobs.append(button)
}

const labels = { cloth: '衣装', skin: '肤色', weapon: '武器' }
for (const key of Object.keys(labels) as Appearance[]) {
  const row = document.createElement('div')
  row.className = 'tones'
  row.setAttribute('role', 'group')
  row.setAttribute('aria-label', labels[key])
  row.innerHTML = '<span>'+labels[key]+'</span>'
  palettes[key].forEach(([name, color], i) => {
    const button = document.createElement('button')
    button.style.setProperty('--tone', color)
    button.dataset.key = key
    button.dataset.index = String(i)
    button.title = name
    button.setAttribute('aria-label', labels[key]+' · '+name)
    button.onclick = () => { character[key] = i; refresh() }
    row.append(button)
  })
  el('palettes').append(row)
}

function refresh() {
  const job = getProfession(character.profession)
  el('english').textContent = job.title
  el('name').textContent = job.name
  el('description').textContent = job.description
  el('role').textContent = job.role
  const playable = job.id === 'pendekar'
  el('depart').querySelector('span')!.textContent = playable ? '进入第一关' : '切换至剑客'
  el('notice').textContent = !playable ? '第一关仅开放马来剑客' : cleared(2) ? '雨后巷道 · 已通关' : cleared(1) ? '第二关已解锁 · 打开夜狩地图' : ''
  jobs.querySelectorAll('button').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.job === job.id))
  })
  el('palettes').querySelectorAll('button').forEach(button => {
    const key = button.dataset.key as Appearance
    button.setAttribute('aria-pressed', String(character[key] === Number(button.dataset.index)))
  })
  viewer?.update(appearance(character))
}
refresh()

el('save').onclick = () => {
  try {
    localStorage.setItem(saveKey, JSON.stringify(character))
    el('notice').textContent = '已保存到此浏览器'
  } catch {
    el('notice').textContent = '保存失败，请允许浏览器使用本地存储'
  }
}
let drag: { id: number, x: number } | undefined
canvas.onpointerdown = e => {
  canvas.setPointerCapture(e.pointerId)
  drag = { id: e.pointerId, x: e.clientX }
}
canvas.onpointermove = e => {
  if (drag?.id !== e.pointerId) return
  viewer?.turn((e.clientX - drag.x)*.013)
  drag.x = e.clientX
}
canvas.onlostpointercapture = () => { drag = undefined }
el('left').onclick = () => viewer?.turn(-Math.PI/4)
el('right').onclick = () => viewer?.turn(Math.PI/4)

if (!document.fullscreenEnabled) el('fullscreen').hidden = true
el('fullscreen').onclick = async () => {
  if (document.fullscreenElement) await document.exitFullscreen()
  else await document.documentElement.requestFullscreen()
}
document.onfullscreenchange = () => {
  const label = document.fullscreenElement ? '退出全屏' : '全屏'
  el('fullscreen').setAttribute('aria-label', label)
  el('fullscreen').title = label
}

// 用户开启后用 Web Audio 生成低音与缓慢起伏的泛音。
let audio: AudioContext | undefined
const sound = el('sound')
if (!window.AudioContext) sound.hidden = true
sound.onclick = async () => {
  if (!audio) {
    audio = new AudioContext()
    for (const hz of [146.83, 220, 293.66, 440.5]) {
      const tone = audio.createOscillator()
      const gain = audio.createGain()
      const depth = audio.createGain()
      const lfo = audio.createOscillator()
      tone.frequency.value = hz
      gain.gain.value = depth.gain.value = 1.5/hz
      lfo.frequency.value = hz/2400
      lfo.connect(depth).connect(gain.gain)
      tone.connect(gain).connect(audio.destination)
      lfo.start()
      tone.start()
    }
    await audio.resume()
  } else if (audio.state === 'running') await audio.suspend()
  else await audio.resume()
  const on = audio.state === 'running'
  sound.setAttribute('aria-pressed', String(on))
  sound.title = on ? '关闭环境音' : '开启环境音'
  sound.setAttribute('aria-label', sound.title)
}


const depart = el('depart') as HTMLButtonElement
depart.disabled = !viewer
depart.onclick = () => {
  if (character.profession !== 'pendekar') {
    character.profession = 'pendekar'
    refresh()
    return
  }
  launch(1)
}
function launch(stage:Stage) {
  const outfit=appearance({...character,profession:'pendekar'})
  try {
    enterHunt(outfit, () => audio, map => {
      refresh()
      if(map) route.show()
      else depart.focus({preventScroll:true})
    }, undefined, stage)
  } catch (error) {
    console.error(error)
    el('notice').textContent = '无法进入场景，请检查 WebGL 支持后刷新'
  }
}

const coop = setupParty(character,(party,first) => {
  const members = party.room.characters
  enterHunt(appearance(members[party.seat]!), () => audio, () => {
    coop.exit()
    refresh()
  }, {party, first, ally:appearance(members[1-party.seat]!)},first.alley ? 2 : 1)
})
coop.open.disabled = !viewer
const route=setupRoute(launch,coop.inviteTo)
route.trigger.disabled=!viewer

// 营地可从键盘直接出发。Tab 聚焦的换装按钮仍由 Enter 正常激活。
const camp = document.querySelector('main')!
window.addEventListener('keydown', e => {
  if (e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented || e.isComposing) return
  if (e.code === 'KeyM' && !sound.hidden && !e.repeat) {
    e.preventDefault()
    sound.click()
    return
  }
  if (camp.hidden || coop.dialog.open) return
  if (e.code==='KeyG' && !e.repeat) {
    e.preventDefault()
    route.trigger.click()
    return
  }
  if (e.code === 'KeyT' && !e.repeat) {
    e.preventDefault()
    coop.open.click()
    return
  }
  if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
    e.preventDefault()
    viewer?.turn(e.code === 'ArrowLeft' ? -.19 : .19)
    return
  }
  if (e.repeat) return
  const job = /^Digit([1-4])$/.exec(e.code)
  if (job) {
    e.preventDefault()
    jobs.querySelectorAll('button')[Number(job[1])-1].click()
    depart.focus({preventScroll:true})
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    if (e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible')) return
    e.preventDefault()
    depart.click()
  }
})
