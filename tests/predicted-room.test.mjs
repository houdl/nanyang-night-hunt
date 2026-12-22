import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createRooms } from '../server/rooms.mjs'
import { fromMySeat } from '../src/game/duo.ts'
import { RUN_SPEED } from '../src/game/rules.ts'
import { duoInput } from '../src/ui/duoInput.ts'
import { duoTiming } from '../src/ui/duoTiming.ts'
import { movementPrediction } from '../src/ui/movementPrediction.ts'

// 60 Hz 显示与服务器模拟，30 Hz 输入，20 Hz 房间快照。每个方向各延迟九帧。
const oneWay = 9, press = 2, reverse = 20, release = 28
const step = RUN_SPEED / 60

function replay(seat, extraDelay, turn=reverse) {
  let frame = 0, now = 0, code, state, latest
  const rooms = createRooms({now:()=>now})
  const prediction = movementPrediction(), timing = duoTiming()
  const upstream = new Map(), downstream = new Map()
  const peers = [0,1].map(index=>({
    send(msg) {
      if (msg.type==='seat') code = msg.code
      if (msg.type!=='frame' || index!==seat) return
      latest = structuredClone(msg)
      // 开场双方已就绪。其后只投递发送时的副本，模拟真实消息边界。
      downstream.set(frame ? frame+oneWay : 0,latest)
    },
  }))
  rooms.receive(peers[0],{type:'create'})
  rooms.receive(peers[1],{type:'join',code})
  rooms.receive(peers[0],{type:'start'})
  for (const peer of peers) rooms.receive(peer,{type:'ready'})

  const outward = seat===0 ? -1 : 1
  let x = 0, seq = 0
  const pad = {pending:false,read:()=>({x,z:0,attack:false,dodge:false,counter:false,dash:false})}
  const sender = duoInput(timing,pad,input=>{
    prediction.sent(++seq,input,now)
    // 松键之后的包一起延后，保持 WebSocket 的有序交付。
    upstream.set(frame+oneWay+(frame>=release ? extraDelay : 0),{type:'input',seq,input})
  })
  const frames = []
  for (;frame<=96;frame++) {
    now = 1000*frame/60
    const oldX=x
    x = frame<press || frame>=release ? 0 : frame<turn ? outward : -outward
    sender.flush(now,true,x!==oldX)
    if (upstream.has(frame)) rooms.receive(peers[seat],upstream.get(frame))
    rooms.tick()
    const packet = downstream.get(frame)
    if (packet) {
      state = fromMySeat(structuredClone(packet.state),seat)
      Object.freeze(state.player)
      Object.freeze(state)
      timing.receive(state,now)
      prediction.receive(state,packet.ack[seat],now)
    }
    const baseline = timing.visual(state,now)
    const before = structuredClone(baseline)
    const view = prediction.visual(baseline,{x,z:0},now)
    assert.deepEqual(baseline,before)
    assert.deepEqual(view.partner,before.partner)
    assert.deepEqual(view.boss,before.boss)
    assert.equal(view.time,state.time)
    const server = seat===0 ? latest.state.player : latest.state.partner
    frames.push({x:view.player.x*outward,old:before.player.x*outward,server:server.x*outward})
  }
  return frames
}

test('双人 300 ms 往返下双方本地起步和变向在一帧内生效，松手后不再等回包滑行',t=>{
  for (const seat of [0,1]) {
    const f = replay(seat,0,seat===0 ? release : reverse)
    assert.ok(f[press+1].x>f[0].x)
    assert.equal(f[press+1].server,f[0].server)
    assert.equal(f[press+1].old,f[0].old)
    if (seat===1) {
      assert.ok(f[reverse+1].x<f[reverse].x)
      assert.ok(f[reverse+3].server>f[reverse].server)
    }
    const drift = key=>Math.max(...f.slice(release).map(p=>Math.abs(p[key]-f[release][key])))
    assert.ok(drift('old')>1)
    assert.ok(drift('x')<step*2)
    assert.ok(Math.abs(f.at(-1).x-f.at(-1).server)<.01)
    const latency = key=>Math.round((f.findIndex(p=>p[key]>f[0][key])-press)*1000/60)
    t.diagnostic((seat===0?'房主直行':'队友反向')+' 起步 '+latency('old')+' → '+latency('x')+
      ' ms，松手后最大偏移 '+drift('old').toFixed(2)+' → '+drift('x').toFixed(2)+' 米')
  }
})

test('松键上行额外迟到 50 ms 时按房间实际消费的时长修正，无单帧回弹',()=>{
  const extra = 3
  const f = replay(1,extra)
  const expected = f[0].server+(reverse-press-(release-reverse)-extra)*step
  assert.ok(Math.abs(f.at(-1).server-expected)<1e-6)
  assert.ok(Math.abs(f[release].x-expected)>step)
  assert.ok(Math.abs(f.at(-1).x-expected)<.01)
  for (let i=release+1;i<f.length;i++) assert.ok(Math.abs(f[i].x-f[i-1].x)<step*1.5)
})
