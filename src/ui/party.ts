import { appearance, getProfession, professions } from '../game/character'
import type { Character, Profession } from '../game/character'
import { KITS } from '../game/combat'
import { petFor, petNames } from '../game/petPlans'
import { symbols } from './skills'
import type { Stage } from '../game/progress'
import type { Battle } from '../game/combat'
import { fromMySeat } from '../game/duo'
import type { Party, Room, Seat } from '../game/duo'
import type { AgentUsage } from '../game/agentUsage'
import './party.css'

type Ticket = {code:string, seat:Seat, token:string}
type Packet =
  | {type:'host', origin:string|null}
  | ({type:'seat'} & Ticket)
  | ({type:'room'} & Room)
  | {type:'frame', round:number, state:Battle}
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
  let socket: WebSocket | undefined, ticket:Ticket|undefined, party:Party|undefined
  const prompts=new Map<number,(choice?:number)=>void>()
  let promptId=0
  const hint:Party['hint']=(encounter,signal)=>new Promise(resolve=>{
    if(signal.aborted || socket?.readyState!==WebSocket.OPEN || !party?.online)return resolve(undefined)
    const id=++promptId
    const finish=(choice?:number)=>{
      signal.removeEventListener('abort',cancel)
      prompts.delete(id)
      resolve(choice)
    }
    const cancel=()=>finish()
    prompts.set(id,finish)
    signal.addEventListener('abort',cancel,{once:true})
    socket.send(JSON.stringify({type:'hint',id,round:party.room.round,situation:encounter.situation}))
  })
  let host:string|null = null, seq = 0, retryUntil = 0, timer = 0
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
      id===3?'第三关　·　高脚屋':
      id===2?'第二关　·　雨后巷道':'第一关　·　村口夜市'
    entry.querySelector('p')!.textContent=pursuit?'打伤援军，追击逃跑的小鬼，两关合计用时':
      id===3?'一人引开飞头，一人点亮引魂灯，回返时集火':
      id===2?'拉绳铺沙，合力讨伐油鬼仔':'合力迎战金瞳、紫瞳两只小鬼'
  }

  function busy(pending:boolean) {
    for (const button of jobs) button.disabled=pending
    create.disabled = pending
    code.disabled = pending
    join.querySelector('button')!.disabled = pending
  }
  function stop() {
    for(const finish of prompts.values())finish()
    clearTimeout(timer)
    if (socket?.readyState===WebSocket.OPEN && ticket) socket.send(JSON.stringify({type:'leave'}))
    socket?.close()
    socket = undefined
    ticket = party = undefined
    inBattle = false
    retryUntil = 0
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
    link.value = (host || location.origin)+'/?room='+party.code+(room.pursuit?'&pursuit=1':room.stage===1?'':'&stage='+room.stage)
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
        if (ticket && msg.message.includes('已在线') && Date.now()<retryUntil) {
          socket?.close()
          return
        }
        finish(msg.message)
      } else status.textContent=msg.message
      return
    }
    if (msg.type==='seat') {
      clearTimeout(timer)
      retryUntil = 0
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
        send(type,input) {
          if (socket?.readyState!==WebSocket.OPEN || !party?.online) return
          socket.send(JSON.stringify({type,round:party.room.round,...(input?{seq:++seq,input}:{})}))
        },
      }
      party.online = true
      party.room = msg
      if (msg.phase==='lobby') lobby()
      else party.update?.()
      return
    }
    if (msg.type!=='frame' || !party || msg.round!==party.room.round) return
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
  function connect() {
    const url = new URL('/coop',location.href)
    url.protocol = location.protocol==='https:'?'wss:':'ws:'
    const channel = socket = new WebSocket(url)
    timer = window.setTimeout(()=>channel.close(),5500)
    channel.onopen = () => {
      if (socket!==channel) return
      const msg = ticket ? {type:'resume',code:ticket.code,token:ticket.token} :
        {type:code.value?'join':'create',code:code.value,character,stage,...(!code.value && pursuit ? {pursuit:true} : {})}
      channel.send(JSON.stringify(msg))
    }
    channel.onmessage = event => {
      if (socket===channel) receive(JSON.parse(event.data))
    }
    channel.onclose = () => {
      if (socket!==channel) return
      for(const finish of prompts.values())finish()
      clearTimeout(timer)
      if (!ticket) return finish('房间服务没有响应，请在项目目录运行 npm run coop。')
      retryUntil ||= Date.now()+30000
      if (Date.now()>=retryUntil) return finish('重连超时，请重新组队。')
      if (party) {
        party.online=false
        if (inBattle) party.update?.()
        else lobby()
      }
      status.textContent='连接中断，正在恢复席位…'
      timer=window.setTimeout(connect,1000)
    }
  }
  function requestRoom() {
    busy(true)
    status.textContent='正在连接房间…'
    connect()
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
  const invite = url.searchParams.get('room')
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (web && invite && /^\d{6}$/.test(invite)) {
    const id=url.searchParams.get('stage')
    showStage(id==='3'?3:id==='2'?2:1,url.searchParams.get('pursuit')==='1')
    url.searchParams.delete('pursuit')
    url.searchParams.delete('stage')
    code.value=invite
    url.searchParams.delete('room')
    history.replaceState(null,'',url)
    menu()
  } else if (web && navigation?.type==='reload' && (ticket=readTicket())) {
    menu('正在恢复席位…')
    retryUntil=Date.now()+30000
    busy(true)
    connect()
  }
  return {dialog,open,exit,inviteTo}
}
