import { gameAudio } from './audio/gameAudio'
import { enterHunt, warmHunt } from './ui/expedition'
import { setupParty } from './ui/party'
import { cleared, type Stage } from './game/progress'
import { setupRoute } from './ui/route'
import { actionList, symbols } from './ui/skills'
import { KITS, PURSUIT } from './game/rules'
import { petJournal } from './ui/petJournal'
import { appearance, getProfession, palettes, professions, restore, saveKey } from './game/character'
import type { Appearance, Profession } from './game/character'
import { drawLake } from './scene/lake.js'
import { readInvitation } from './game/duo'
import { afterLoadingFrame, showLoading } from './ui/loading'

const el = (id: string) => document.getElementById(id)!
const camp = document.querySelector('main')!
const campReady=showLoading('正在准备营地',3)
const canvas = el('portrait') as HTMLCanvasElement
const lake = el('lake') as HTMLCanvasElement
const crest = el('portrait-loading')
const rotate = document.querySelector<HTMLElement>('.rotate')!
let viewer:ReturnType<typeof import('./scene/preview.js').preview> | undefined
let saved: string | null = null
try { saved = localStorage.getItem(saveKey) } catch { /* 禁用存储时仍可预览 */ }
const character = restore(saved)
const journal=petJournal(el('camp-pet') as HTMLButtonElement)

function selectJob(id: Profession) {
  if (character.profession === id) return
  character.profession = id
  character.cloth = getProfession(id).cloth
  refresh()
}

const jobs = el('jobs')
for (const job of professions) {
  const button = document.createElement('button')
  button.dataset.job = job.id
  button.dataset.hotkey = String(jobs.childElementCount + 1)
  button.setAttribute("aria-keyshortcuts", button.dataset.hotkey)
  button.innerHTML = '<svg viewBox="0 0 24 24"><path d="'+symbols[job.id]+'"/></svg><span>'+job.name+'</span>'
  button.onclick = () => selectJob(job.id)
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
  el('description').textContent = (job.id==='pendekar'?'':'射程 '+KITS[job.id].range+' 米。')+job.description
  el('role').textContent = job.role
  journal.update(job.id)
  el('camp-skills').innerHTML = actionList(job.id,KITS[job.id]).map(skill =>
    `<span title="${skill.tip}"><kbd>${skill.key}</kbd><svg viewBox="0 0 32 32" aria-hidden="true"><path d="${skill.icon}"/></svg>${skill.name}</span>`
  ).join('')
  el('notice').textContent = cleared(4) ? '珍尼湖 · 已通关' : cleared(3) ? '第四关已解锁 · 打开夜狩地图' :
    cleared(2) ? '第三关已解锁 · 打开夜狩地图' :
    cleared(1) ? '第二关已解锁 · 打开夜狩地图' : ''
  jobs.querySelectorAll('button').forEach(button => {
    button.setAttribute('aria-pressed', String(button.dataset.job === job.id))
  })
  el('palettes').querySelectorAll('button').forEach(button => {
    const key = button.dataset.key as Appearance
    button.setAttribute('aria-pressed', String(character[key] === Number(button.dataset.index)))
  })
  const outfit=appearance(character)
  if(!crest.hidden) {
    crest.querySelector('path')!.setAttribute('d',symbols[job.id])
    crest.style.setProperty('--cloth',outfit.cloth)
    crest.style.setProperty('--weapon',outfit.weapon)
  }
  viewer?.update(outfit)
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

const sound = el('sound')
const audio = gameAudio(sound)

const depart = el('depart') as HTMLButtonElement
depart.onpointerenter = () => warmHunt(1)
depart.onclick = () => launch(1)
let launching=false
// 营地和地图从第一关出发都包含跨关事件，只有明确选择单关计时才关闭。
async function launch(stage:Stage,pursuit=stage===1,back=depart) {
  if(launching || camp.hidden || camp.inert)return
  launching=true
  try {
    await enterHunt(appearance(character), audio, map => {
      refresh()
      if(map) route.show()
      else back.focus({preventScroll:true})
    }, undefined, stage,pursuit)
  } finally {
    launching=false
  }
}

const invitation=readInvitation(new URLSearchParams(location.search))
const coop = setupParty(character,selectJob,(party,first) => {
  const members = party.room.characters
  void enterHunt(appearance(members[party.seat]!), audio, () => {
    coop.exit()
    refresh()
  }, {party, first, ally:appearance(members[1-party.seat]!)},party.room.stage)
})
const route=setupRoute(character,launch,coop.inviteTo)

const pursuitOpen=el('pursuit-open') as HTMLButtonElement
const pursuitMenu=el('pursuit-menu') as HTMLDialogElement
el('pursuit-times').textContent=`单人 ${PURSUIT.soloAt} 秒、双人 ${PURSUIT.duoAt} 秒后，最后一只小鬼可求援。油鬼仔最多助战 ${PURSUIT.assistance} 秒，伤势带入雨巷。`
pursuitOpen.onclick=()=>pursuitMenu.showModal()
el('pursuit-back').onclick=()=>pursuitMenu.close()
el('pursuit-solo').onclick=()=>{ pursuitMenu.close(); launch(1,true,pursuitOpen) }
el('pursuit-duo').onclick=()=>{ pursuitMenu.close(); coop.inviteTo(1,true) }
pursuitMenu.onkeydown=e=>{
  if(e.code==='KeyT' && !e.metaKey && !e.altKey && !e.ctrlKey && !e.repeat) {
    e.preventDefault()
    el('pursuit-duo').click()
  }
}

// 营地可从键盘直接出发。Tab 聚焦的换装按钮仍由 Enter 正常激活。
window.addEventListener('keydown', e => {
  if (e.metaKey || e.altKey || e.ctrlKey || e.defaultPrevented || e.isComposing) return
  if (launching || camp.inert) return
  if (e.code === 'KeyM' && !sound.hidden && !e.repeat) {
    e.preventDefault()
    sound.click()
    return
  }
  if (camp.hidden || coop.dialog.open || journal.dialog.open || pursuitMenu.open) return
  if (e.code==='KeyL' && !e.repeat) {
    e.preventDefault()
    pursuitOpen.click()
    return
  }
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
// 选角、换色、地图和邀请无需等待 Three.js。慢网下也可直接出发。
campReady.step('正在绘制湖景')
const scenery=new ResizeObserver(()=>drawLake(lake))
scenery.observe(lake)
drawLake(lake)
campReady()
performance.mark('camp-interactive')

// 玩家立即出发时，先让战斗使用 GPU，回营后再建角色预览。
async function loadPortrait() {
  try {
    const {preview}=await import('./scene/preview.js')
    await afterLoadingFrame()
    if(camp.hidden || camp.inert) {
      await new Promise<void>(resolve=>{
        const observer=new MutationObserver(()=>{
          if(camp.hidden || camp.inert)return
          observer.disconnect()
          resolve()
        })
        observer.observe(camp,{attributeFilter:['hidden','inert']})
      })
    }
    viewer=preview(canvas)
    if (!viewer) {
      el('fallback').hidden=false
      depart.disabled=coop.open.disabled=route.trigger.disabled=pursuitOpen.disabled=true
      return
    }
    viewer.update(appearance(character))
    rotate.hidden=false
    performance.mark('portrait-ready')
    const prepare=()=>{
      if(!camp.hidden && !camp.inert && !coop.dialog.open)warmHunt(invitation?.stage??1)
    }
    if(window.requestIdleCallback)window.requestIdleCallback(prepare,{timeout:1600})
    else setTimeout(prepare,250)
  } catch(error) {
    console.error(error)
    const retry=document.createElement('button')
    retry.textContent='角色预览加载失败，点击刷新'
    retry.onclick=()=>location.reload()
    el('fallback').replaceChildren(retry)
    el('fallback').hidden=false
  } finally {
    crest.hidden=true
  }
}
void loadPortrait()
