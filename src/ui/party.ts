import { appearance, getProfession, professions } from '../game/character'
import type { Character, Profession } from '../game/character'
import { KITS } from '../game/rules'
import { warmHunt } from './expedition'
import { petFor, petNames } from '../game/petPlans'
import { symbols } from './skills'
import type { Stage } from '../game/progress'
import type { Battle } from '../game/combat'
import { fromMySeat, readInvitation, roomInvitation } from '../game/duo'
import { nightRoute } from '../game/nightRoute'
import type { Party, Room, Seat } from '../game/duo'
import type { AgentUsage } from '../game/agentUsage'
import { roomConnection } from './roomConnection'
import './party.css'

type Ticket = {code:string, seat:Seat, token:string}
type Packet =
  | {type:'host', origin:string|null}
  | ({type:'seat'} & Ticket)
  | ({type:'room'} & Room)
  | {type:'frame', round:number, state:Battle, tactics?:Party['tactics']}
  | {type:'hint', round:number, id:number, choice?:number}
  | {type:'usage', round:number, meter:AgentUsage}
  | {type:'closed'|'error', message:string}
const storageKey = 'nanyang-night-hunt.party.v1'

// 凭证只保留在当前标签页，邀请链接只包含房间码。
function remember(ticket?: Ticket) {
  try {
    if (ticket) sessionStorage.setItem(storageKey,JSON.stringify(ticket))
    else sessionStorage.removeItem(storageKey)
  } catch { /* 禁用存储时，当前页面内仍能重连。 */ }
}
function readTicket(): Ticket | undefined {
  try {
    const value = JSON.parse(sessionStorage.getItem(storageKey) || 'null')
    if (/^\d{6}$/.test(value?.code) && typeof value.token==='string') return value
  } catch { /* 从营地重新加入。 */ }
}

export function setupParty(character: Character, selectJob: (id:Profession) => void, enter: (party:Party,first:Battle) => void) {
  const byId = (id:string) => document.getElementById(id)!
  const dialog = byId('party') as HTMLDialogElement
  const entry = byId('party-entry'), hall = byId('party-hall')
  const open = byId('coop') as HTMLButtonElement
  const create = byId('create-room') as HTMLButtonElement
  const join = byId('join-room') as HTMLFormElement
  const code = byId('invite-code') as HTMLInputElement
  const link = byId('invite-link') as HTMLInputElement
  const start = byId('start-room') as HTMLButtonElement
  const status = byId('party-message')
  const web = ['http:','https:'].includes(location.protocol)
  let ticket:Ticket|undefined, party:Party|undefined
  const prompts=new Map<number,(choice?:number)=>void>()
  let promptId=0
  const hint:Party['hint']=(encounter,signal)=>new Promise(resolve=>{
    if(signal.aborted || !party?.online)return resolve(undefined)
    const id=++promptId
    const finish=(choice?:number)=>{
      signal.removeEventListener('abort',cancel)
      prompts.delete(id)
      resolve(choice)
    }
    const cancel=()=>finish()
    prompts.set(id,finish)
    signal.addEventListener('abort',cancel,{once:true})
    if (!connection.send({type:'hint',id,round:party.room.round,situation:encounter.situation})) finish()
  })
  let host:string|null = null, seq = 0
  let inBattle = false, stage: Stage=1, pursuit=false
  const jobs=professions.map(job=>{
    const button=document.createElement('button')
    button.type='button'
    button.dataset.partyJob=job.id
    button.setAttribute('aria-label',job.name)
    button.innerHTML='<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+symbols[job.id]+'"/></svg>'+job.name.slice(-2)
    button.onclick=()=>{ selectJob(job.id); showJob(); focusAction() }
    byId('party-jobs').append(button)
    return button
  })
  function showJob() {
    const job=getProfession(character.profession)
    const kit=KITS[job.id]
    for (const button of jobs) button.setAttribute('aria-pressed', String(button.dataset.partyJob===job.id))
    byId('party-skills').textContent=job.name+'　·　'+[kit.attack,kit.q,kit.e].join(' / ')
  }
  function showStage(id:Stage,linked=false) {
    stage=id
    pursuit=id===1 && linked
    dialog.querySelector<HTMLElement>('.party-kicker')!.textContent=pursuit?'两关联战　·　夜市追入雨巷':
      '第'+'一二三四'[id-1]+'关　·　'+nightRoute[id-1].name
    const brief={
      1:'合力迎战金瞳、紫瞳两只小鬼',
      2:'拉绳铺沙，合力讨伐油鬼仔',
      3:'引开飞头，搭档点灯。普攻断血丝，合体后集火',
      4:'穿过浪墙，认出倒影，联手打断灭世',
    }
    entry.querySelector('p')!.textContent=pursuit?'打伤援军，追击逃跑的小鬼，两关合计用时':brief[id]
  }

  function busy(pending:boolean) {
    for (const button of jobs) button.disabled=pending
    create.disabled = pending
    code.disabled = pending
    join.querySelector('button')!.disabled = pending
  }
  function stop() {
    for(const finish of prompts.values())finish()
    if (ticket) connection.send({type:'leave'})
    connection.stop()
    ticket = party = undefined
    inBattle = false
    remember()
  }
  function exit() {
    stop()
    dialog.close()
    open.focus({preventScroll:true})
  }
  function focusAction() {
    if (code.value.length===6) join.querySelector('button')!.focus()
    else if (code.value) code.focus()
    else create.focus()
  }
  function menu(message='') {
    entry.hidden = false
    hall.hidden = true
    showJob()
    busy(!web)
    status.textContent = web ? message : '离线文件仅支持单人。请用 npm run coop 启动房间服务。'
    byId('exit-room').textContent = '返回营地'
    if (!dialog.open) dialog.showModal()
    focusAction()
  }
  function finish(reason:string) {
    const ended = party?.ended
    stop()
    if (ended) ended(reason)
    else menu(reason)
  }
  function lobby() {
    if (!party) return
    const {room,seat,online}=party
    showStage(room.stage ?? 1,room.pursuit)
    warmHunt(stage)
    const owner = seat===0
    entry.hidden = true
    hall.hidden = false
    byId('room-code').textContent = party.code
    byId('exit-room').textContent = '离开房间'
    hall.querySelectorAll<HTMLElement>('.party-players div').forEach((node,i)=>{
      const member = room.characters[i]
      node.querySelector('i')!.style.backgroundColor = member ? appearance(member).cloth : 'transparent'
      node.querySelector('span')!.textContent = (i===0?'房主':'队友')+(i===seat?' · 我':'')
      const role=node.querySelector('strong')!
      role.textContent = member ? getProfession(member.profession).name : ''
      if(member){
        const kind=petFor(member.profession,room.characters[1-i]?.profession,i)
        const pet=document.createElement('small')
        pet.textContent=' · '+petNames[kind]
        role.append(pet)
      }
      node.querySelector('b')!.textContent = !member ? '等待加入' : room.connected[i] ? '已入席' : '重连中'
    })
    const invite = byId('invite-info')
    invite.hidden = !owner || !!room.characters[1]
    link.value = roomInvitation(host || location.origin,party.code,room)
    invite.querySelector('label')!.textContent = !host ? '仅限本机，另开一个标签页即可联调' :
      location.protocol === 'https:' ? '将邀请链接发给队友' : '将链接发给同一网络的伙伴'
    byId('lan-tip').textContent = host ? '' : '跨设备请用 npm run coop 启动，打开终端显示的 Network 地址。'
    const full = online && room.connected.every(Boolean)
    start.disabled = !owner || !full
    start.textContent = !online ? '正在重连' : !owner ? '等待房主出发' : full ? '并肩出发　↵' : '等待伙伴加入'
    if (owner && full) start.focus()
    else if (owner && !invite.hidden) byId('copy-link').focus()
  }

  function receive(msg: Packet) {
    if (msg.type==='host') { host=msg.origin; return }
    if (msg.type==='closed') return finish(msg.message)
    if (msg.type==='error') {
      if (!party || !party.online) {
        finish(msg.message)
      } else status.textContent=msg.message
      return
    }
    if (msg.type==='seat') {
      code.value = ''
      status.textContent = ''
      ticket = {code:msg.code,token:msg.token,seat:msg.seat}
      remember(ticket)
      return
    }
    if (!ticket) return
    if(msg.type==='hint' || msg.type==='usage') {
      if(party && msg.round===party.room.round) {
        if(msg.type==='hint')prompts.get(msg.id)?.(msg.choice)
        else party.usage?.(msg.meter)
      }
      return
    }
    if (msg.type==='room') {
      party ??= {
        code:ticket.code, seat:ticket.seat, online:true, room:msg, hint,
        get rttMs() { return party === this && this.online ? connection.rttMs : undefined },
        send(type,input) {
          if (!party?.online) return
          connection.send({type,round:party.room.round,...(input?{seq:++seq,input}:{})})
        },
      }
      party.online = true
      if(party.room.round!==msg.round)party.tactics=undefined
      party.room = msg
      if (msg.phase==='lobby') lobby()
      else party.update?.()
      return
    }
    if (msg.type!=='frame' || !party || msg.round!==party.room.round) return
    if(msg.tactics)party.tactics=msg.tactics
    const state = fromMySeat(msg.state,party.seat)
    if (inBattle) return party.update?.(state)
    dialog.close()
    try {
      inBattle = true
      enter(party,state)
    } catch (e) {
      console.error(e)
      finish('无法加载战斗场景，请检查 WebGL 支持。')
    }
  }
  const connection = roomConnection<Packet>({
    open() {
      const url = new URL('/coop',location.href)
      url.protocol = location.protocol==='https:'?'wss:':'ws:'
      return new WebSocket(url)
    },
    hasTicket: () => !!ticket,
    handshake() {
      return ticket ? {type:'resume',code:ticket.code,token:ticket.token} :
        {type:code.value?'join':'create',code:code.value,character,stage,...(!code.value && pursuit ? {pursuit:true} : {})}
    },
    packet: receive,
    failed: finish,
    disconnected() {
      for(const finish of prompts.values())finish()
      if (party) {
        party.online=false
        if (inBattle) party.update?.()
        else lobby()
      }
      status.textContent='连接中断，正在恢复席位…'
    },
  })
  window.addEventListener('offline',connection.offline)
  window.addEventListener('online',connection.online)
  function requestRoom() {
    busy(true)
    status.textContent='正在连接房间…'
    connection.start()
  }
  create.onclick = () => { code.value=''; requestRoom() }
  join.onsubmit = e => { e.preventDefault(); requestRoom() }
  code.oninput = () => { code.value = code.value.replace(/\D/g,'').slice(0,6) }
  dialog.onkeydown = e => {
    if (entry.hidden || e.target===code || e.altKey || e.ctrlKey || e.metaKey || e.repeat) return
    if (/^[1-4]$/.test(e.key)) jobs[Number(e.key)-1].click()
  }
  byId('copy-link').onclick = async () => {
    link.select()
    try {
      await navigator.clipboard.writeText(link.value)
      status.textContent='邀请链接已复制'
    } catch {
      status.textContent='链接已选中，请按 ⌘C 或长按复制'
    }
  }
  start.onclick = () => party?.send('start')
  byId('exit-room').onclick = byId('dismiss').onclick = exit
  dialog.oncancel = e => { e.preventDefault(); exit() }
  function inviteTo(id:Stage,linked=false) {
    code.value=''
    showStage(id,linked)
    menu()
  }
  open.onclick = () => inviteTo(1)
  const url = new URL(location.href)
  const invite = readInvitation(url.searchParams)
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (web && invite) {
    showStage(invite.stage,invite.pursuit)
    url.searchParams.delete('pursuit')
    url.searchParams.delete('stage')
    code.value=invite.code
    url.searchParams.delete('room')
    history.replaceState(null,'',url)
    menu()
  } else if (web && navigation?.type==='reload' && (ticket=readTicket())) {
    menu('正在恢复席位…')
    busy(true)
    connection.start()
  }
  return {dialog,open,exit,inviteTo}
}
