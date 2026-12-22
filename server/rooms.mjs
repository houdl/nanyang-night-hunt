// 每个连接只能控制一个席位。房间不依赖 WebSocket，收发边界是解码后的消息对象。
import { randomBytes, randomInt } from 'node:crypto'
import { defaultCharacter, palettes, professions } from '../src/game/character.ts'
import { createAlleyBattle, createDuoBattle, createStiltBattle, createLakeBattle, createPursuitBattle, createPursuitAlley, stepDuoBattle } from '../src/game/combat.ts'
import { startTourStage, trackTour } from '../src/game/tour.ts'
import { pursuitDirector } from '../src/game/pursuitDirector.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { kindOfPet } from '../src/game/petCombat.ts'
import { petLedger } from '../src/game/petExperience.ts'
import { petDirector } from '../src/game/petDirector.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { liveTactics } from '../src/game/liveTactics.ts'
import { agentUsage, carryUsage, metered } from '../src/game/agentUsage.ts'
import { requestReview } from '../src/game/review.ts'
import { lessonsFor } from '../src/game/petPlans.ts'

const MAX_ROOMS = 100
const RESUME_MS = 30_000
const IDLE_MS = 10 * 60_000
const INPUT_MS = 500
const HZ = 60
const battles = new Map([[1,createDuoBattle],[2,createAlleyBattle],[3,createStiltBattle],[4,createLakeBattle]])
const neutral = () => ({ x: 0, z: 0, attack: false, dodge: false, counter: false, dash: false, interact:false })
const keys = ['attack', 'dodge', 'counter', 'dash']
const token = () => randomBytes(24).toString('base64url')
const connected = room => room.seats.every(seat => seat?.peer)
const crossing = room => room.pursuit && room.stage===2 && room.phase==='intro'
const assisted = room => room.stage===2 && room.state && !crossing(room) && room.seats.some(s => s.peer)
const error = (peer, message) => peer.send({ type: 'error', message })

function newSeat(raw) {
  // 职业和配色仅在入席时按白名单读取。伤害、技能、血量均由服务端生成。
  const job = professions.find(item=>item.id===raw?.profession) ?? professions[0]
  const character = { ...defaultCharacter, profession:job.id, cloth:job.cloth }
  for (const field of Object.keys(palettes)) {
    const value = raw?.[field]
    if (Number.isInteger(value) && value >= 0 && value < palettes[field].length) character[field] = value
  }
  return { character, peer: null, token: null, ready: false, retry: false }
}

function broadcast(room, packet) {
  // 两席使用同一份原始战况。只在本次同步广播共享编码，下一步的状态和用量仍会变化。
  let encoded
  for (const seat of room.seats) {
    if (!seat?.peer) continue
    encoded ??= room.encode?.(packet)
    seat.peer.send(packet, encoded)
  }
}

function describe(room) {
  broadcast(room, {
    type: 'room', stage: room.stage, next: room.seats.map(s => !!s?.next), phase: room.phase, round: room.round,
    ...(room.pursuit ? {pursuit:true} : {}),
    characters: room.seats.map(s => s?.character ?? null),
    connected: room.seats.map(s => !!s?.peer),
    retry: room.seats.map(s => !!s?.retry),
  })
}

function snapshot(room) {
  if (!room.state) return
  const tactics=room.state.status==='playing' ? liveTactics(room.state,room.tactics) : undefined
  // 每个事件只随一份快照下发。即使慢动作期间没有模拟步，也不重复发送上帧的事件。
  broadcast(room, {
    type: 'frame', round: room.round, ack: room.seats.map(seat => seat.ack),
    state: { ...room.state, events: room.events },
    ...(tactics && tactics!==room.tactics ? { tactics } : {}),
  })
  room.tactics=tactics
  room.events = []
}

function clearInput(seat) {
  seat.input = neutral()
  seat.heldAttack = false
  seat.inputAt = -Infinity
}

function queueInput(seat, { seq, input }, time, stage) {
  if (!Number.isSafeInteger(seq) || seq <= seat.seq || !input || typeof input !== 'object') return false
  const { x, z } = input
  if (!Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > 4 || Math.abs(z) > 4) return false
  if (keys.some(key => typeof input[key] !== 'boolean')) return false
  if (input.interact !== undefined && typeof input.interact !== 'boolean') return false
  const length = Math.max(1, Math.hypot(x, z))
  seat.input.x = x / length
  seat.input.z = z / length
  // 只从第一份按下闪避的有效包取方向。后续包仍可改变走位，不能改写这次闪避。
  if (input.dodge && !seat.input.dodge) {
    seat.input.dodgeDirection = { x:seat.input.x, z:seat.input.z }
  }
  // 同一模拟步可能先收到按下再收到松开，短按仍须消费一次。
  for (const key of keys) seat.input[key] ||= input[key]
  const interact = stage!==1 && input.interact
  if (interact) seat.input.interact = true
  seat.heldAttack = input.attack
  seat.seq = seq
  seat.inputAt = time
  return !!(x || z || interact || keys.some(key => input[key]))
}

function readInput(seat, time) {
  const input = seat.input
  if (time - seat.inputAt >= INPUT_MS) {
    input.x = input.z = 0
    input.attack = seat.heldAttack = false
  }
  return input
}

function begin(room, time, nextStage=false) {
  const previous=room.state
  room.bossDirector?.reset()
  room.pursuitDirector?.reset()
  room.prompts?.abort()
  // 联战换关只有房间能结算。练习再战从原始入场快照恢复，不重复扣血或加血。
  if (nextStage) {
    if (room.stage===1 && room.pursuit) {
      room.entry=createPursuitAlley(room.state)
      room.entry.agentUsage=carryUsage(room.state.agentUsage)
    } else if (room.stage===2) {
      // 两关联战止于雨巷。保留房间和席位，高脚屋从独立的开局、计时和模型用量开始。
      room.pursuit=false
      delete room.entry
    }
    room.stage++
  }
  room.phase = room.round && !nextStage ? 'ready' : 'intro'
  room.tactics=undefined
  room.round++
  room.activity = time
  const jobs=room.seats.map(seat=>seat.character.profession)
  if(room.pursuit)room.state=room.entry ? structuredClone(room.entry) : createPursuitBattle(...jobs)
  else room.state=battles.get(room.stage)(...jobs)
  const round=room.round
  const meter=room.state.agentUsage??=agentUsage()
  startTourStage(room.state, previous, nextStage)
  const changed=()=>{
    if(round===room.round && !room.prompts.signal.aborted)
      broadcast(room,{type:'usage',round,meter})
  }
  room.prompts=new AbortController()
  room.review=room.planner?.review && (seat=>requestReview(room.state,seat,room.planner.review,room.prompts.signal,changed))
  room.hint=room.planner && metered(()=>meter.hint,room.planner,changed)
  room.bossDirector=room.planner?.boss && bossDirector(metered(()=>meter.boss,room.planner.boss,changed))
  room.pursuitDirector=room.state.aid || (room.pursuit && room.stage===1) ? pursuitDirector(
    room.planner?.pursuit && metered(()=>meter.boss,room.planner.pursuit,changed)) : undefined
  const choosePet=room.orderPet && metered(()=>meter.pet,room.orderPet,changed)
  const chooseAlly=room.planner?.ally && metered(()=>meter.ally,room.planner.ally,changed)
  for(const [i,p] of [room.state.player,room.state.partner].entries()) {
    const seat=room.seats[i]
    seat.hints=new Set()
    seat.nextHint=0
    seat.director?.reset()
    seat.experience??=petLedger(kindOfPet(room.state,p),p.job)
    seat.director=petDirector(i,seat.experience,choosePet)
    seat.allyDirector?.reset()
    seat.allyDirector=room.stage===2 ? allyDirector(i,chooseAlly) : undefined
  }
  room.events = []
  room.slowTicks = room.credit = room.ticks = 0
  for (const seat of room.seats) {
    seat.seq = seat.ack = -1
    seat.ready = seat.retry = seat.next = false
    clearInput(seat)
  }
  describe(room)
  snapshot(room)
}

function advance(room, time) {
  // 破阵慢动作只改变模拟步频，输入和快照仍以真实时间处理。
  room.credit += room.slowTicks ? .28 : 1
  if (room.slowTicks) room.slowTicks--
  if (room.credit >= 1) {
    room.credit--
    const { state, seats, inputs } = room
    // 第二关托管时每步只接收一个来源的输入，原玩家重连即接回同一角色。
    for (let i=0;i<2;i++) {
      const seat=seats[i]
      inputs[i]=seat.peer ? readInput(seat,time) : seat.allyDirector.input(state)
    }
    stepDuoBattle(state, inputs, 1 / HZ)
    // 固定步内同步消费，复用两席的输入对象。施招时的短按普攻保留到收势后的第一步。
    for (let i=0;i<2;i++) {
      const seat=seats[i]
      if (!seat.peer) continue
      // 只确认实际推进过模拟的输入。慢动作空帧及断线清空的输入不能提前确认。
      if (seat.inputAt !== -Infinity) seat.ack = seat.seq
      const input=inputs[i], action=(i===0 ? state.player : state.partner).action
      input.attack=seat.heldAttack || (input.attack && (action==='dash' || action==='castQ' || action==='castE'))
      input.dodge=input.counter=input.dash=input.interact=false
      input.dodgeDirection=undefined
    }
    trackTour(state)
    if(room.pursuitDirector)room.pursuitDirector.observe(state)
    room.bossDirector?.observe(state)
    for(const seat of room.seats) seat.director.observe(state)
    room.events.push(...state.events)
    if (state.events.some(e => e.type === 'break')) room.slowTicks = Math.round(.52 * HZ)
    if (state.status !== 'playing') {
      for (const seat of room.seats) seat.allyDirector?.suspend()
      if(state.status==='escaped') {
        snapshot(room)
        return begin(room,time,true)
      }
      room.phase = 'settled'
      room.activity = time
      // 只为在线的真人复盘。首帧带上等待状态，后续结果沿用按回合隔离的用量消息。
      for(const [i,seat] of room.seats.entries())if(seat.peer)room.review?.(i)
      describe(room)
      snapshot(room)
      return
    }
  }
  if (++room.ticks % 3 === 0) snapshot(room)
}

// 联机提示走已有的房间连接，所有模型用量由主机累计，客户端只提交战况编号。
async function hint(room,seat,{round,id,situation}) {
  const peer=seat.peer
  if(!room.state || round!==room.round || !Number.isSafeInteger(id))return
  const job=seat.character.profession
  const stage=room.stage
  let choice
  if(room.hint && room.phase!=='settled' && room.state.time>=seat.nextHint &&
     seat.hints.size<3 && !seat.hints.has(situation) &&
     lessonsFor(job).some(item=>item.stage===stage && item.situation===situation)) {
    seat.hints.add(situation)
    seat.nextHint=room.state.time+4
    choice=await room.hint({job,stage,situation},room.prompts.signal).catch(()=>undefined)
  }
  if(peer===seat.peer && round===room.round && !room.prompts.signal.aborted)
    peer.send({type:'hint',id,round,choice})
}

export function createRooms({ now = Date.now, planner, orderPet=planner?.order, encode } = {}) {
  const rooms = new Map()
  const members = new Map()

  function close(room, message) {
    room.prompts?.abort()
    room.bossDirector?.reset()
    if(room.pursuitDirector)room.pursuitDirector.reset()
    for(const seat of room.seats) {
      seat?.director?.reset()
      seat?.allyDirector?.reset()
    }
    rooms.delete(room.code)
    for (const seat of room.seats) if (seat?.peer) members.delete(seat.peer)
    broadcast(room, { type: 'closed', message })
  }

  function expired(room, time) {
    if (room.stage===2 && room.state && !crossing(room)) {
      for (const seat of room.seats) {
        if (!seat.peer && time >= seat.deadline) seat.token = null
      }
      // 已过期的托管席位不影响另一位玩家独立的 30 秒重连期。
      if (!room.seats.some(seat => seat.peer || seat.token)) {
        close(room, '双方重连超时，房间已结束')
        return true
      }
    } else if (room.seats.some(s => s && !s.peer && time >= s.deadline)) {
      close(room, '队友未在 30 秒内重连，房间已结束')
      return true
    }
    if (room.phase !== 'active' && time - room.activity >= IDLE_MS) {
      close(room, '房间长时间未操作，已结束')
    } else return false
    return true
  }

  function bind(room, index, peer, time) {
    const seat = room.seats[index]
    // 恢复真人控制前撤掉托管战术，但保留本轮已用次数和下一次请求时间。
    seat.allyDirector?.suspend()
    seat.peer = peer
    seat.token = token()
    seat.seq = seat.ack = -1
    clearInput(seat)
    members.set(peer, { room, seat })
    room.activity = time
    peer.send({ type: 'seat', code: room.code, seat: index, token: seat.token })
    describe(room)
    // 重连的浏览器可能错过了本轮上一次战术变化，首帧补齐当前两席的记录。
    room.tactics=undefined
    snapshot(room)
  }

  function enter(peer, msg, time) {
    if (msg.type === 'create') {
      if (rooms.size >= MAX_ROOMS) return error(peer, '房间已满，请稍后再试')
      const stage = msg.stage===undefined ? 1 : msg.stage
      if (!battles.has(stage)) return error(peer, '关卡尚未开放')
      let code
      do { code = String(randomInt(100000, 1000000)) } while (rooms.has(code))
      const room = { code, seats: [newSeat(msg.character), null], phase: 'lobby', round: 0, stage, orderPet, planner, encode, inputs:[] }
      room.pursuit=room.stage===1 && msg.pursuit===true
      rooms.set(code, room)
      return bind(room, 0, peer, time)
    }
    if (msg.type !== 'join' && msg.type !== 'resume') return error(peer, '请先创建或加入房间')
    const room = rooms.get(msg.code)
    if (!room || expired(room, time)) return error(peer, '房间不存在或已结束')
    if (msg.type === 'resume') {
      const index = room.seats.findIndex(s => s?.token && s.token === msg.token)
      if (index < 0) return error(peer, '重连凭证无效或已过期')
      // 浏览器刷新或切换网络时，旧连接的关闭通知可能比新连接晚到。
      if (room.seats[index].peer) return peer.send({type:'error',message:'席位已在线',retryable:true})
      return bind(room, index, peer, time)
    }
    if (room.phase !== 'lobby') return error(peer, '房间已开战')
    if (room.seats[1]) return error(peer, '房间已满')
    room.seats[1] = newSeat(msg.character)
    bind(room, 1, peer, time)
  }

  function receive(peer, msg) {
    if (!msg || typeof msg.type !== 'string') return error(peer, '消息格式错误')
    const member = members.get(peer)
    const time = now()
    if (!member) return enter(peer, msg, time)
    const { room, seat } = member
    if (expired(room, time)) return
    if(msg.round!==undefined && msg.round!==room.round)return
    switch (msg.type) {
      case 'hint':
        return hint(room,seat,msg)
      case 'leave':
        return close(room, '玩家已离开，房间已结束')
      case 'start':
        if (room.seats[0] !== seat) return error(peer, '仅房主可以开战')
        if (room.phase !== 'lobby') return error(peer, '房间已开战')
        if (!connected(room)) return error(peer, '请等待两人到齐')
        return begin(room, time)
      case 'ready':
        if (room.phase !== 'intro') return
        seat.ready = true
        if (room.seats.every(s => s.ready || (room.stage===2 && !crossing(room) && !s.peer))) {
          room.phase = 'ready'
          room.activity = time
          describe(room)
          snapshot(room)
        }
        return
      case 'input':
        if ((room.phase !== 'ready' && room.phase !== 'active') || (!connected(room) && !assisted(room))) return
        if (queueInput(seat, msg, time, room.stage) && room.phase === 'ready') {
          room.phase = 'active'
          describe(room)
        }
        return
      case 'next':
      case 'retry': {
        if (room.phase !== 'settled') return
        const next = msg.type==='next'
        if (next && (!battles.has(room.stage+1) || room.state.status!=='won' || !connected(room))) return
        if (room.stage>=3 && !connected(room)) return
        seat.next = next
        seat.retry = !next
        if (room.seats.every(s => s[msg.type] || (!next && room.stage===2 && !s.peer))) return begin(room,time,next)
        return describe(room)
      }
      default:
        error(peer, '操作无效，请先离开当前房间')
    }
  }

  function disconnect(peer) {
    const member = members.get(peer)
    if (!member) return
    const { room, seat } = member
    members.delete(peer)
    seat.peer = null
    if((room.pursuit || room.stage>=3) && room.phase==='intro')seat.ready=false
    if(room.phase==='settled') seat.next=false
    room.activity = now()
    seat.deadline = room.activity + RESUME_MS
    if (assisted(room)) {
      clearInput(seat)
      if (room.phase==='intro' && room.seats.every(s=>!s.peer || s.ready)) room.phase='ready'
      if (room.phase==='settled' && room.seats.every(s=>!s.peer || s.retry)) return begin(room,room.activity)
    } else {
      for (const player of room.seats) if (player) {
        player.allyDirector?.suspend()
        clearInput(player)
      }
    }
    describe(room)
    snapshot(room)
  }

  function tick() {
    const time = now()
    for (const room of rooms.values()) {
      if (!expired(room, time) && room.phase === 'active' && (connected(room) || assisted(room))) advance(room, time)
    }
  }

  return { receive, disconnect, tick }
}
