import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { duplexPair } from 'node:stream'
import { setImmediate as flush } from 'node:timers/promises'
import { WebSocket } from 'ws'
import { attachCoop, inviteOrigin } from '../server/network.mjs'
import { allyInput } from '../src/game/combat.ts'
import { fromMySeat, readInvitation, roomInvitation } from '../src/game/duo.ts'

const origin = 'http://localhost:4173'

// 只把操作系统的 TCP 连接换成内存字节流，交给真实 HTTP 解析器和 ws 完成升级与收发。
function service(t, funnelHost) {
  const http = createServer()
  const dispose = attachCoop(http, funnelHost, undefined, undefined, { enabled:true })
  t.after(dispose)
  // 模拟时钟的逐帧测试关闭异步压缩，另用真实的协商连接检查压缩效果。
  return async (from = origin, host = 'localhost:4173', address = '127.0.0.1', perMessageDeflate = false) => {
    let bytes = 0
    const ws = new WebSocket('ws://' + host + '/coop', {
      origin: from, perMessageDeflate,
      createConnection() {
        const [client, server] = duplexPair()
        client.on('data', chunk => { bytes += chunk.length })
        server.remoteAddress = address
        http.emit('connection', server)
        return client
      },
    })
    const messages = []
    ws.on('message', data => messages.push(JSON.parse(data.toString())))
    await once(ws, 'open')
    await flush()
    return {
      ws, messages,
      get bytes() { return bytes },
      last: type => messages.findLast(packet => packet.type === type),
      send(type, fields) { ws.send(JSON.stringify({ type, ...fields })) },
      async drop() {
        ws.close()
        await once(ws, 'close')
        await flush()
      },
    }
  }
}

test('默认拒绝联机握手，不接管 Vite 热更新连接', () => {
  const http = createServer()
  const dispose = attachCoop(http)
  const replies = []
  const socket = {end:packet => replies.push(packet)}
  http.emit('upgrade',{url:'/?token=vite'},socket)
  assert.deepEqual(replies,[])
  http.emit('upgrade',{url:'/coop'},socket)
  assert.equal(replies.length,1)
  assert.match(replies[0],/^HTTP\/1\.1 403/)
  dispose()
  assert.equal(http.listenerCount('upgrade'),0)
})

test('邀请链接仅在对外监听时使用局域网地址，远程域名保持原样', () => {
  const interfaces = () => ({
    lo: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }],
    en0: [{ family: 'IPv4', internal: false, address: '192.168.1.28' }],
  })
  assert.equal(inviteOrigin(origin, '127.0.0.1', interfaces), null)
  assert.equal(inviteOrigin(origin, '0.0.0.0', interfaces), 'http://192.168.1.28:4173')
  assert.equal(inviteOrigin(origin, '::', () => ({})), null)
  assert.equal(inviteOrigin('https://game.example', '::', interfaces), 'https://game.example')
})

test('四关和联战只用邀请链接入房，确认选择职业才占席，过期链接无法加入', async t => {
  const domain = 'hunt.example.ts.net'
  const connect = service(t,domain)
  const site = 'https://' + domain
  const open = () => connect(site,domain)
  for (const route of [{stage:1},{stage:2},{stage:3},{stage:4},{stage:1,pursuit:true}]) {
    const host = await open()
    host.send('create',route)
    await flush()
    const {code,token} = host.last('seat')
    const link = roomInvitation(host.last('host').origin,code,host.last('room'))
    assert.ok(!link.includes(token))
    const invite = readInvitation(new URL(link).searchParams)
    assert.deepEqual(invite,{pursuit:false,...route,code})
    assert.deepEqual(host.last('room').connected,[true,false])
    const guest = await open()
    guest.send('join',{code:invite.code,character:{profession:'ranger'}})
    await flush()
    assert.deepEqual(host.last('room').connected,[true,true])
    assert.equal(host.last('room').characters[1].profession,'ranger')
    assert.equal(guest.last('room').stage,route.stage)
    assert.equal(!!guest.last('room').pursuit,!!route.pursuit)
    const late = await open()
    late.send('join',{code:invite.code})
    await flush()
    assert.equal(late.last('error').message,'房间已满')
    host.send('leave')
    await flush()
    late.send('join',{code:invite.code})
    await flush()
    assert.equal(late.last('error').message,'房间不存在或已结束')
    assert.equal(late.last('seat'),undefined)
    await Promise.all([host.drop(),guest.drop(),late.drop()])
  }
})

test('Funnel 只允许本机代理转发指定域名的 HTTPS 同源连接，邀请保留公网地址', async t => {
  const domain = 'hunt.example.ts.net'
  const from = 'https://' + domain
  const connect = service(t, domain)
  await assert.rejects(service(t)(from, domain), /403/)
  await assert.rejects(connect(from, 'localhost:4173'), /403/)
  await assert.rejects(connect('https://other.example.ts.net', domain), /403/)
  await assert.rejects(connect(from, domain, '192.168.1.28'), /403/)
  const host = await connect(from, domain)
  assert.equal(host.last('host').origin, from)
  host.send('create', {stage:2})
  await flush()
  assert.equal(host.last('room').stage, 2)
  await host.drop()
})

test('HTTP Upgrade 只接受同源连接，非法消息关闭当前连接', async t => {
  const connect = service(t)
  await assert.rejects(connect('http://localhost:8080'), /403/)
  await assert.rejects(connect(''), /403/)
  const good = await connect()
  assert.equal(good.last('host').type, 'host')
  for (const [bad, code] of [['{', 1007], [Buffer.from('{}'), 1008]]) {
    const { ws } = await connect()
    const closing = once(ws, 'close')
    ws.send(bad)
    const [status] = await closing
    assert.equal(status, code)
  }
  good.send('create')
  await flush()
  assert.equal(good.last('room').phase, 'lobby')
  await good.drop()
})

test('同房的压缩与普通连接收到相同快照，心跳回复排在快照之后', { timeout: 5000 }, async t => {
  const connect = service(t)
  const host = await connect(origin, 'localhost:4173', '127.0.0.1', true)
  const guest = await connect()
  assert.equal(host.ws.extensions, 'permessage-deflate')
  assert.equal(guest.ws.extensions, '')
  async function sync(peer) {
    const previous = peer.last('pong')
    peer.send('ping')
    while (peer.last('pong') === previous) await once(peer.ws, 'message')
  }
  host.send('create')
  await sync(host)
  guest.send('join', { code:host.last('seat').code })
  await sync(guest)
  await sync(host)
  const before = host.bytes
  host.send('start')
  await sync(host)
  const first = host.bytes - before
  assert.deepEqual(host.messages.slice(-3).map(m => m.type), ['room', 'frame', 'pong'])
  assert.deepEqual(host.last('frame'), guest.last('frame'))
  assert.ok(first < Buffer.byteLength(JSON.stringify(host.last('frame'))))

  guest.send('ready')
  await sync(guest)
  const after = host.bytes
  host.send('ready')
  await sync(host)
  assert.equal(host.last('room').phase, 'ready')
  assert.deepEqual(host.last('frame'), guest.last('frame'))
  assert.ok(host.bytes - after < first, '下一份快照应能复用上一份的压缩字典')
  await Promise.all([host.drop(),guest.drop()])
})

test('应用层心跳不占席位，与游戏消息共用每秒限额', async t => {
  t.mock.timers.enable({ apis:['Date'], now:1000 })
  const peer = await service(t)()
  const closing = once(peer.ws, 'close')
  for (let n=0; n<90; n++) peer.send('ping')
  peer.send('create')
  const [status] = await closing
  assert.equal(status, 1008)
  assert.equal(peer.messages.filter(m => m.type==='pong').length, 90)
  assert.equal(peer.last('seat'), undefined)
  assert.equal(peer.last('error'), undefined)
})

test('合击双圈亮起时断线，重连保留落点与剩余时间，接招只结算一次',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:1000})
  t.mock.method(performance,'now',()=>Date.now())
  const connect=service(t)
  const host=await connect()
  let guest=await connect()
  host.send('create',{character:{profession:'pendekar'}})
  await flush()
  const {code}=host.last('seat')
  guest.send('join',{code,character:{profession:'healer'}})
  await flush()
  host.send('start')
  await flush()
  for(const peer of [host,guest])peer.send('ready')
  await flush()
  const state=()=>host.last('frame').state
  let paused
  for(let seq=0;seq<900 && state().status==='playing';seq++) {
    const {player,partner,boss,twin,shades}=state()
    if(!paused && [boss,twin].every(b=>b.action==='windup' && b.toyol?.response?.endsWith('Pair'))) {
      const {token}=guest.last('seat')
      await guest.drop()
      paused=state()
      assert.deepEqual(host.last('room').connected,[true,false])
      t.mock.timers.tick(1600)
      await flush()
      guest=await connect()
      guest.send('resume',{code,token})
      await flush()
      assert.deepEqual(guest.last('frame').state,paused)
      assert.deepEqual(host.last('frame').state,paused)
    }
    for(const [peer,p] of [[host,player],[guest,partner]]) {
      const b=p.targetBoss===1?twin:boss
      const dx=b.x-p.x,dz=b.z-p.z,gap=Math.hypot(dx,dz)
      // 药师跟近剑客，使两名玩家进入合击范围。
      const follow=gap>(p===player?1.5:3)
      const defend=!!paused && b.action==='windup' && b.progress>.78
      peer.send('input',{seq,input:{x:follow?dx/gap:0,z:follow?dz/gap:0,attack:true,
        dash:p===player?seq===0:!shades.length,counter:p===player?defend:p.hp<90,dodge:p===partner && defend}})
    }
    await flush()
    t.mock.timers.tick(50)
    await flush()
    assert.deepEqual(host.last('frame'),guest.last('frame'))
  }
  assert.ok(paused)
  const casts=guest.messages.flatMap(m=>m.state?.events.filter(e=>e.type==='cast' &&
    [m.state.boss,m.state.twin][e.bossId].toyol?.response?.endsWith('Pair'))??[])
  assert.deepEqual(casts.map(e=>e.skill),['blink','slam'])
  assert.equal(state().status,'won')
  assert.deepEqual(host.last('room'),guest.last('room'))
  host.send('leave')
  await flush()
  await Promise.all([guest.drop(),host.drop()])
})

test('WebSocket 双端轮换点灯，血丝、行尸、鬼火期间重连后继续，双确认再战重置机关', async t => {
  t.mock.timers.enable({apis:['Date','setInterval'],now:1000})
  t.mock.method(performance,'now',()=>Date.now())
  const connect=service(t)
  const host=await connect()
  let guest=await connect()
  host.send('create',{stage:3,character:{profession:'pendekar'}})
  await flush()
  guest.send('join',{code:host.last('seat').code,character:{profession:'ranger'}})
  await flush()
  host.send('start')
  await flush()
  for(const peer of [host,guest])peer.send('ready')
  await flush()
  const initial=host.last('frame').state
  assert.equal(host.last('room').stage,3)
  const resumed=new Set()
  for(let seq=0;seq<20*100 && host.last('frame').state.status==='playing';seq++) {
    const current=host.last('frame').state
    const cast=current.stilts.cast
    if(cast && current.boss.action==='pounce' && ['thread','walker','wisps'].includes(cast.move) &&
        !resumed.has(cast.move)) {
      const {code,token}=guest.last('seat')
      await guest.drop()
      // 断开时服务端立即补发最后的模拟步，最多比上一帧多两步。
      const frozen=host.last('frame').state
      assert.equal(frozen.stilts.cast.move,cast.move)
      assert.ok(frozen.time-current.time<=2/60+1e-9)
      t.mock.timers.tick(900)
      await flush()
      assert.deepEqual(host.last('frame').state,frozen)
      guest=await connect()
      guest.send('resume',{code,token})
      await flush()
      assert.deepEqual(guest.last('frame').state,{...frozen,events:[]})
      resumed.add(cast.move)
    }
    for(const peer of [host,guest]) {
      const {round,state}=peer.last('frame')
      const view=fromMySeat(structuredClone(state),peer.last('seat').seat)
      peer.send('input',{seq,round,input:allyInput(view,0)})
    }
    await flush()
    t.mock.timers.tick(50)
    await flush()
    assert.deepEqual(host.last('frame'),guest.last('frame'))
  }
  assert.equal(host.last('frame').state.status,'won')
  assert.deepEqual(host.last('room'),guest.last('room'))
  assert.deepEqual([...resumed].sort(),['thread','walker','wisps'])
  const moves=host.messages.flatMap(m=>m.state?.events.filter(e=>e.type==='hauntCast').map(e=>e.hauntMove)??[])
  assert.equal(new Set(moves).size,7)
  const lamps=host.messages.flatMap(m=>m.state?.events.filter(e=>e.type==='lamp')??[])
  assert.deepEqual(lamps.slice(0,2).map(e=>e.seat),[1,0])
  host.send('retry')
  await flush()
  assert.equal(guest.last('room').phase,'settled')
  guest.send('retry')
  await flush()
  assert.equal(host.last('room').phase,'ready')
  assert.equal(host.last('frame').round,2)
  assert.deepEqual(host.last('frame').state,initial)
  assert.deepEqual(host.last('frame'),guest.last('frame'))
  host.send('leave')
  await flush()
  assert.equal(guest.last('closed').type,'closed')
  await Promise.all([guest.drop(),host.drop()])
})

test('WebSocket 直开珍尼湖，浪墙、龙影、灭世、合击期间断线重连，两端同步且只结算一次，终关仅可再战',async t=>{
  t.mock.timers.enable({apis:['Date','setInterval'],now:1000})
  t.mock.method(performance,'now',()=>Date.now())
  const connect=service(t)
  const host=await connect()
  let guest=await connect()
  host.send('create',{stage:4,character:{profession:'pendekar'}})
  await flush()
  const {code}=host.last('seat')
  guest.send('join',{code,character:{profession:'ranger'}})
  await flush()
  host.send('start')
  await flush()
  for(const peer of [host,guest])peer.send('ready')
  await flush()
  const state=()=>host.last('frame').state
  const initial=state()
  let resumed=false
  const resumedSkills=new Set()
  assert.equal(guest.last('room').stage,4)
  assert.equal(initial.lake.phase,'hunt')
  for(let seq=0;seq<20*120 && state().status==='playing';seq++) {
    const {lake,boss}=state()
    const move=lake.move
    const freeze=move==='wave' && boss.action==='pounce' && boss.progress>.4 ||
      move==='mirror' && boss.action==='windup' || move==='doom' && boss.action==='windup' && lake.meter>0
    if(freeze && !resumedSkills.has(move)){
      const {token}=guest.last('seat')
      await guest.drop()
      const paused=state()
      t.mock.timers.tick(850)
      await flush()
      assert.deepEqual(state(),paused)
      guest=await connect()
      guest.send('resume',{code,token})
      await flush()
      // 断线前已经结算的命中事件不能重播，技能进度和每人贡献都必须保留。
      assert.deepEqual(guest.last('frame').state,{...paused,events:[]})
      assert.deepEqual(host.last('frame'),guest.last('frame'))
      resumedSkills.add(move)
    }
    if(!resumed && state().lake.ready[0]) {
      const {token}=guest.last('seat')
      await guest.drop()
      const paused=state()
      assert.equal(paused.lake.phase,'finish')
      assert.deepEqual(paused.lake.ready,[true,false])
      t.mock.timers.tick(1700)
      await flush()
      guest=await connect()
      guest.send('resume',{code,token})
      await flush()
      assert.deepEqual(guest.last('frame').state,{...paused,events:[]})
      assert.deepEqual(host.last('frame'),guest.last('frame'))
      resumed=true
    }
    for(const peer of [host,guest]) {
      const {round,state}=peer.last('frame')
      const view=fromMySeat(structuredClone(state),peer.last('seat').seat)
      const input=allyInput(view,0)
      if(state.lake.phase==='finish')input.interact=peer===host || resumed
      peer.send('input',{seq,round,input})
    }
    await flush()
    t.mock.timers.tick(50)
    await flush()
    assert.deepEqual(host.last('frame'),guest.last('frame'))
  }
  assert.ok(resumed)
  assert.deepEqual([...resumedSkills],['wave','mirror','doom'])
  assert.equal(state().lake.combined,true)
  assert.equal(state().status,'won')
  assert.deepEqual(host.last('room'),guest.last('room'))
  const events=host.messages.flatMap(m=>m.state?.events??[])
  assert.deepEqual(events.filter(e=>e.type==='resonate').map(e=>e.seat),[0,1])
  assert.deepEqual(events.filter(e=>['dragonPhase','rage'].includes(e.type)).map(e=>e.type),['dragonPhase','rage'])
  assert.ok(state().lake.broken.length>0)
  assert.equal(events.filter(e=>e.type==='collapse').length,state().lake.broken.length)
  for(const type of ['finalRage','finish','won'])assert.equal(events.filter(e=>e.type===type).length,1)
  for(const p of [host,guest])p.send('next')
  await flush()
  assert.deepEqual(host.last('room').next,[false,false])
  assert.equal(host.last('room').stage,4)
  host.send('retry')
  await flush()
  assert.equal(guest.last('room').phase,'settled')
  guest.send('retry')
  await flush()
  assert.equal(host.last('room').phase,'ready')
  assert.equal(host.last('frame').round,2)
  assert.deepEqual(host.last('frame').state,initial)
  assert.deepEqual(host.last('frame'),guest.last('frame'))
  host.send('leave')
  await flush()
  await Promise.all([guest.drop(),host.drop()])
})

test('WebSocket 双端同步两只小鬼的伤害、战中重连、最终结算与再战', async t => {
  // 驱动真实服务端的 60Hz 时钟，避免依赖机器帧率和几十秒的墙钟等待。
  t.mock.timers.enable({ apis: ['Date','setInterval'], now: 1000 })
  t.mock.method(performance, 'now', () => Date.now())
  const connect = service(t)
  const host = await connect()
  let guest = await connect()
  host.send('create')
  await flush()
  const { code } = host.last('seat')
  guest.send('join', { code })
  await flush()
  assert.deepEqual(host.last('room').connected, [true, true])
  host.send('start')
  await flush()
  assert.equal(guest.last('room').phase, 'intro')
  for (const peer of [host, guest]) peer.send('ready')
  await flush()
  assert.equal(host.last('room').phase, 'ready')

  const state = () => host.last('frame').state
  const initial = state()
  assert.deepEqual([initial.boss.hp,initial.twin.hp], [440,440])
  assert.deepEqual(initial, guest.last('frame').state)
  for (let seq=0; seq<900 && state().status==='playing'; seq++) {
    const { player, partner, boss, twin } = state()
    // 依照上一份快照分头追击。一只倒下后合力追另一只，只向服务端发送按键和方向。
    for (const [peer, actor, enemy] of [[host,player,boss.hp ? boss : twin], [guest,partner,twin.hp ? twin : boss]]) {
      const dx=enemy.x-actor.x, dz=enemy.z-actor.z, distance=Math.hypot(dx,dz)
      peer.send('input', { seq, input: {
        x: distance>1.4 ? dx/distance : 0, z: distance>1.4 ? dz/distance : 0,
        attack:true, dash:seq===0, dodge:false,
        counter:enemy.action==='windup' && enemy.progress>.8 && !actor.counterCd,
      } })
    }
    await flush()
    t.mock.timers.tick(50)
    await flush()
    assert.deepEqual(host.last('frame'), guest.last('frame'))
    if (seq === 20) {
      const { token } = guest.last('seat')
      await guest.drop()
      assert.deepEqual(host.last('room').connected, [true,false])
      const paused = state()
      for (const enemy of [paused.boss,paused.twin]) assert.ok(enemy.hp>0 && enemy.hp<enemy.maxHp)
      t.mock.timers.tick(1200)
      await flush()
      guest = await connect()
      guest.send('resume', { code, token })
      await flush()
      assert.equal(guest.last('seat').seat, 1)
      assert.deepEqual(guest.last('frame').state, paused)
      assert.deepEqual(host.last('frame'), guest.last('frame'))
      assert.deepEqual(host.last('room').connected, [true,true])
    }
  }

  assert.equal(state().status, 'won')
  assert.deepEqual([state().boss.hp,state().twin.hp], [0,0])
  assert.equal(host.last('room').phase, 'settled')
  assert.deepEqual(host.last('room'), guest.last('room'))
  const events = host.messages.flatMap(msg => msg.type==='frame' ? msg.state.events : [])
  for (const type of ['break','defeat','won']) assert.equal(events.filter(e=>e.type===type).length,1)
  for (const id of [0,1]) {
    const hits=events.filter(e=>e.type==='hit' && e.target==='boss' && e.bossId===id)
    assert.equal(hits.reduce((sum,e)=>sum+e.amount,0),440)
  }
  host.send('retry')
  await flush()
  assert.deepEqual(guest.last('room').retry,[true,false])
  guest.send('retry')
  await flush()
  assert.equal(host.last('room').phase, 'ready')
  assert.equal(host.last('frame').round, 2)
  assert.deepEqual(host.last('frame'), guest.last('frame'))
  assert.deepEqual(state(),initial)
  guest.send('leave')
  await flush()
  assert.equal(host.messages.at(-1).type, 'closed')
  await Promise.all([guest.drop(), host.drop()])
})
