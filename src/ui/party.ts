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
  | {type:'frame', round:number, state:Battle, ack?:[number,number], tactics?:Party['tactics']}
  | {type:'hint', round:number, id:number, choice?:number}
  | {type:'usage', round:number, meter:AgentUsage}
  | {type:'closed'|'error', message:string}
const storageKey = 'nanyang-night-hunt.party.v1'

// 凭证只保留在当前标签页，邀请链接只包含房间码和关卡预览。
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
  const kicker = dialog.querySelector<HTMLElement>('.party-kicker')!
  const entry = byId('party-entry'), hall = byId('party-hall')
  const open = byId('coop') as HTMLButtonElement
  const create = byId('create-room') as HTMLButtonElement
  const join = byId('join-room') as HTMLButtonElement
  const info = byId('invite-info')
  const copy = byId('copy-link') as HTMLButtonElement
  const link = byId('invite-link') as HTMLInputElement
  const start = byId('start-room') as HTMLButtonElement
  const status = byId('party-message')
  const web = ['http:','https:'].includes(location.protocol)
  const url = new URL(location.href)
  let invitation = web ? readInvitation(url.searchParams) : undefined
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
    kicker.textContent=pursuit?'两关联战　·　夜市追入雨巷':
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
    create.disabled = join.disabled = pending
  }
  // 选职业时刷新仍可打开邀请。入席后刷新只恢复本标签页的席位。
  function clearInvitation() {
    if (!web || !url.searchParams.has('room')) return
    invitation = undefined
    for (const key of ['room','stage','pursuit']) url.searchParams.delete(key)
    history.replaceState(history.state,'',url)
  }
  function hideLink() {
    info.hidden = link.hidden = true
    link.value = ''
  }
  function stop() {
    hideLink()
    host = null
    for(const finish of prompts.values())finish()
    if (ticket) connection.send({type:'leave'})
    connection.stop()
    ticket = party = undefined
    inBattle = false
    remember()
  }
  function exit() {
    stop()
    clearInvitation()
    dialog.close()
    open.focus({preventScroll:true})
  }
  function focusAction() {
    if (invitation) join.focus()
    else create.focus()
  }
  function menu(message='') {
    const invalid = web && url.searchParams.has('room') && !invitation
    if (invalid) kicker.textContent = '双人协战'
    entry.hidden = invalid
    hall.hidden = true
    create.hidden = !!invitation
    join.hidden = !invitation
    byId('party-title').textContent = invalid ? '邀请无效' : invitation ? '组队邀请' : '双人协战'
    showJob()
    busy(!web)
    status.textContent = invalid ? '邀请链接不完整，请让房主重新发送。' :
      web ? message : '离线文件仅支持单人。请用 npm run coop 启动房间服务。'
    byId('exit-room').textContent = '返回营地'
    if (!dialog.open) dialog.showModal()
    if (invalid) byId('exit-room').focus()
    else focusAction()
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
    const full = online && room.connected.every(Boolean)
    const inviting = owner && online && !room.characters[1]
    byId('party-title').textContent = inviting ? '邀请队友' : full ? '队伍就绪' : '双人协战'
    if (inviting) {
      info.hidden = false
      link.value = roomInvitation(host || location.origin,party.code,room)
      byId('invite-tip').textContent = !host ? '链接仅限本机新标签页。跨设备请用 npm run coop 启动。' :
        location.protocol==='https:' ? '把链接发给队友，对方选好职业后即可加入。' : '把链接发给同一局域网的队友。'
      copy.focus()
    } else {
      if (!info.hidden) status.textContent = ''
      hideLink()
    }
    start.hidden = inviting
    start.disabled = !owner || !full
    start.textContent = !online ? '正在重连' : !full ? '等待队友重连' : owner ? '并肩出发　↵' : '等待房主出发'
    if (owner && full) start.focus()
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
      clearInvitation()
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
          const round=party.room.round
          if (type==='input' && input) {
            if (connection.send({type,round,seq:seq+1,input})) return ++seq
          } else connection.send({type,round})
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
    if (inBattle) return party.update?.(state,msg.ack?.[party.seat])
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
      if (ticket) return {type:'resume',code:ticket.code,token:ticket.token}
      if (invitation) return {type:'join',code:invitation.code,character}
      return {type:'create',character,stage,...(pursuit ? {pursuit:true} : {})}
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
  create.onclick = join.onclick = requestRoom
  dialog.onkeydown = e => {
    if (entry.hidden || e.altKey || e.ctrlKey || e.metaKey || e.repeat || e.isComposing) return
    if (/^[1-4]$/.test(e.key)) jobs[Number(e.key)-1].click()
  }
  copy.onclick = async () => {
    const current = party
    if (!current || info.hidden) return
    try {
      await navigator.clipboard.writeText(link.value)
      if (party===current && !info.hidden) {
        link.hidden = true
        status.textContent='邀请链接已复制'
      }
    } catch {
      if (party!==current || info.hidden) return
      link.hidden = false
      link.focus()
      link.select()
      status.textContent='链接已选中，请按 ⌘C、Ctrl+C 或长按复制'
    }
  }
  start.onclick = () => party?.send('start')
  byId('exit-room').onclick = byId('dismiss').onclick = exit
  dialog.oncancel = e => { e.preventDefault(); exit() }
  function inviteTo(id:Stage,linked=false) {
    showStage(id,linked)
    menu()
  }
  open.onclick = () => inviteTo(1)
  const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined
  if (web && url.searchParams.has('room')) {
    if (invitation) showStage(invitation.stage,invitation.pursuit)
    menu()
  } else if (web && navigation?.type==='reload' && (ticket=readTicket())) {
    menu('正在恢复席位…')
    busy(true)
    connection.start()
  }
  return {dialog,open,exit,inviteTo}
}
