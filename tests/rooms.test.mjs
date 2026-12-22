import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRooms } from '../server/rooms.mjs'
import { petPlanner } from '../server/pet.mjs'
import { agentUsage, usageSummary } from '../src/game/agentUsage.ts'
import { ALLEY, RULES, STILTS, allyInput, canLightLamp } from '../src/game/combat.ts'

const idle = { x: 0, z: 0, attack: false, dodge: false, counter: false, dash: false }

// 只模拟收发边界和时钟，每个客户端保留发送当时的快照。
function session(orderPet, planner) {
  let time = 0
  const rooms = createRooms({ now: () => time, orderPet, planner })
  function peer() {
    const packets = []
    const p = {
      send: msg => packets.push(structuredClone(msg)),
      packets,
      last: type => packets.findLast(m => m.type === type),
      get state() { return p.last('frame')?.state },
      get room() { return p.last('room') },
      get seat() { return p.last('seat') },
      command: (type, args) => rooms.receive(p, { type, ...args }),
      input: (seq, keys) => p.command('input', { seq, input: { ...idle, ...keys } }),
      disconnect: () => rooms.disconnect(p),
    }
    return p
  }
  const a = peer(), b = peer()
  return {
    a, b, peer,
    ready(host, guest) {
      a.command('create', { character: host })
      b.command('join', { code: a.seat.code, character: guest })
      a.command('start')
      a.command('ready')
      b.command('ready')
    },
    advance(ms) { time += ms },
    tick(n) {
      for (let i=0;i<n;i++) {
        time += 1000/60
        rooms.tick()
      }
    },
  }
}

const framesOf = peer => peer.packets.filter(m => m.type === 'frame')
const eventsOf = peer => framesOf(peer).flatMap(m => m.state.events)

test('输入回执按房主、队友排列，断线前未消费的包不能获得确认，重连席位重新计数',()=>{
  const {a,b,ready,peer,tick}=session()
  ready()
  const ack=()=>a.last('frame').ack
  assert.deepEqual(ack(),[-1,-1])
  a.input(4,{x:-1})
  a.input(5,{})
  a.input(6,{x:NaN})
  b.input(17,{x:1})
  b.input(16,{})
  tick(3)
  assert.deepEqual(ack(),[5,17])
  assert.deepEqual(b.last('frame').ack,ack())
  const {code,token}=b.seat
  a.input(7,{x:1})
  b.input(18,{attack:true})
  b.disconnect()
  assert.deepEqual(ack(),[5,17])
  const back=peer()
  back.command('resume',{code,token})
  assert.deepEqual(ack(),[5,-1])
  back.input(0,{x:1})
  tick(3)
  assert.deepEqual(ack(),[5,0])
  assert.deepEqual(back.last('frame').ack,ack())
  a.input(8,{x:-1})
  tick(3)
  assert.deepEqual(ack(),[8,0])
})

test('破阵慢动作连续发出同一模拟步时，回执只确认实际消费的序号',()=>{
  const {a,b,ready,tick}=session()
  ready()
  let repeated=0
  for(let seq=0;seq<18;seq++) {
    const before=a.last('frame')
    a.input(seq,{dash:seq===0})
    b.input(seq+100,{})
    tick(3)
    const after=a.last('frame')
    if(after.state.time===before.state.time) {
      repeated++
      assert.deepEqual(after.ack,before.ack)
    } else assert.deepEqual(after.ack,[seq,seq+100])
  }
  assert.ok(repeated>0)
})

test('同一步松开或反向不改变闪避朝向，冷却中仍按最新方向移动',()=>{
  const {a,b,ready,tick}=session()
  ready()
  const start=a.state.player.x
  a.input(0,{x:-1,dodge:true,dodgeDirection:{x:1,z:0}})
  a.input(1,{})
  b.input(0,{x:1,dodge:true})
  b.input(1,{x:-1})
  tick(3)
  assert.equal(a.state.player.action,'dodge')
  assert.equal(a.state.player.yaw,-Math.PI/2)
  assert.equal(b.state.partner.yaw,Math.PI/2)
  assert.ok(a.state.player.x<start)
  assert.deepEqual(a.last('frame').ack,[1,1])
  tick(24)
  const {player}=a.state
  assert.ok(player.dodgeCd>0)
  a.input(2,{x:-1,dodge:true})
  a.input(3,{x:1})
  tick(3)
  assert.equal(a.state.player.action,'run')
  assert.ok(a.state.player.x>player.x)
})

test('房间同步灵宠生命，断线重连保留受击状态，输入无法改写血量',()=>{
  const {a,b,ready,tick,peer}=session()
  ready({profession:'ranger'},{profession:'ranger'})
  for(let i=0;i<450 && a.room.phase!=='settled';i++) {
    a.input(i,{attack:true,petLife:{hp:600}})
    b.input(i,{attack:true,petLife:{hp:0}})
    tick(3)
    if(a.state.events.some(e=>e.type==='petHurt'))break
  }
  const e=a.state.events.find(e=>e.type==='petHurt')
  assert.ok(e)
  const key=e.seat===0?'player':'partner'
  assert.equal(a.state[key].petLife.hp,60-e.amount)
  assert.deepEqual(a.state,b.state)
  const {code,token}=b.seat
  b.disconnect()
  tick(60)
  const back=peer()
  back.command('resume',{code,token})
  assert.deepEqual(back.state[key].petLife,b.state[key].petLife)
  tick(6)
  assert.deepEqual(back.state,a.state)
})

test('联机提示只接受当前轮本席位的合法战况，每席每局限三种、间隔四秒，重连不重置', async () => {
  const calls=[]
  const {a,b,ready,tick,peer,advance}=session(undefined,async encounter=>{
    calls.push(encounter)
    return 2
  })
  ready(undefined,{profession:'ranger'})
  const ask=(client,id,situation,extra)=>client.command('hint',{round:1,id,situation,...extra})
  await ask(a,1,'engage',{round:0})
  await ask(a,1.5,'engage')
  assert.equal(a.last('hint'),undefined)
  await ask(a,2,'ward',{seat:1,job:'ranger'})
  await ask(b,3,'parry')
  assert.equal(calls.length,0)
  await ask(a,4,'engage',{stage:2,job:'healer',meter:{total:999}})
  assert.deepEqual(a.last('hint'),{type:'hint',id:4,round:1,choice:2})
  await ask(b,5,'ward')
  assert.deepEqual(calls,[
    {stage:1,job:'pendekar',situation:'engage'},
    {stage:1,job:'ranger',situation:'ward'},
  ])
  advance(5000)
  await ask(a,6,'parry')
  assert.equal(a.last('hint').choice,undefined)
  a.input(0,{attack:true})
  tick(270)
  await ask(a,7,'engage')
  assert.equal(a.last('hint').choice,undefined)
  await ask(a,8,'parry')
  tick(270)
  await ask(a,9,'hurt')
  tick(270)
  assert.equal(a.room.phase,'active')
  const {code,token}=a.seat
  a.disconnect()
  const back=peer()
  back.command('resume',{code,token})
  await ask(back,10,'rage')
  assert.deepEqual(back.last('hint'),{type:'hint',round:1,id:10,choice:undefined})
  assert.deepEqual(calls.map(c=>c.situation),['engage','ward','parry','hurt'])
})

test('两席请求相同提示仅计一次用量，个人回复分发到各自连接，房间同步用量并随重连恢复', async () => {
  let calls=0
  const planner=petPlanner({endpoint:'https://example.invalid',model:'test',key:'test'},async()=>{
    calls++
    return Response.json({choices:[{message:{content:'{"choice":0}'}}],usage:{input_tokens:18,output_tokens:5}})
  })
  const {a,b,ready,peer}=session(undefined,planner)
  ready()
  await Promise.all([a,b].map((p,id)=>p.command('hint',{round:1,id,situation:'engage'})))
  assert.equal(calls,1)
  for(const [id,p] of [a,b].entries()) {
    assert.deepEqual(p.packets.filter(m=>m.type==='hint'),[{type:'hint',round:1,id,choice:0}])
    assert.deepEqual(p.last('usage'),a.last('usage'))
  }
  const {round,meter}=a.last('usage')
  assert.equal(round,1)
  assert.deepEqual(usageSummary(meter),{
    total:'23',input:'18',output:'5',pending:0,calls:1,cache:1,unknown:false,partial:false,
  })
  const {code,token}=b.seat
  b.disconnect()
  const back=peer()
  back.command('resume',{code,token})
  assert.deepEqual(back.state.agentUsage,meter)
})

function pendingReviews() {
  const requests=[]
  const planner=Object.assign(async(_,signal,report)=>{
    report({source:'model',input:5,output:1})
    return 0
  },{
    async review(facts,signal,report) {
      const pending=Promise.withResolvers()
      requests.push({facts,signal,resolve:pending.resolve})
      const choice=await pending.promise
      report({source:'model',input:10+choice,output:2,model:'MiniMax M3.1 Flash'})
      return choice
    },
  })
  return {planner,requests}
}

test('联机复盘按席位读取职业、战绩和灵宠，两份回复逆序返回仍按全房计费，重连不重发',async()=>{
  const {planner,requests}=pendingReviews()
  const {a,b,ready,tick,peer}=session(undefined,planner)
  ready({profession:'ranger'},{profession:'pendekar'})
  await b.command('hint',{id:1,round:1,situation:'engage'})
  for(let seq=0;seq<100;seq++) {
    a.input(seq,{attack:true})
    tick(3)
  }
  tick(60*120)
  assert.equal(a.room.phase,'settled')
  assert.equal(requests.length,2)
  assert.ok(requests[0].facts.damage>requests[1].facts.damage)
  assert.ok(requests[0].facts.petCasts>requests[1].facts.petCasts)
  for(const [seat,p] of [a.state.player,a.state.partner].entries()) {
    const {facts}=requests[seat],row=a.state.tour.current[seat]
    assert.equal(facts.job,p.job)
    assert.equal(facts.damage,row.damage)
    assert.equal(facts.pet,row.pet)
    assert.equal(facts.petCasts,p.petStats?.casts??0)
    assert.equal(facts.lethal,row.defense.lethal??null)
    assert.equal(facts.hits,row.defense.hits)
    assert.equal(a.state.agentUsage.review.results[seat].source,'pending')
  }
  assert.equal(a.state.agentUsage.review.pending,2)
  requests[1].resolve(1)
  await new Promise(setImmediate)
  const {code,token}=b.seat
  b.disconnect()
  const back=peer()
  back.command('resume',{code,token})
  const {review}=back.state.agentUsage
  assert.equal(review.pending,1)
  assert.equal(review.results[0].source,'pending')
  assert.deepEqual(review.results[1],{source:'model',focus:requests[1].facts.choices[1]})
  requests[0].resolve(0)
  await new Promise(setImmediate)
  const {meter,round}=a.last('usage')
  assert.equal(round,1)
  assert.deepEqual(a.last('usage'),back.last('usage'))
  assert.equal(meter.review.model,'MiniMax M3.1 Flash')
  assert.equal(meter.review.calls,2)
  assert.deepEqual(meter.review.results[0],{source:'model',focus:requests[0].facts.choices[0]})
  assert.deepEqual(meter.review.results[1],review.results[1])
  assert.deepEqual(usageSummary(meter),{
    total:'31',input:'26',output:'5',pending:0,calls:3,cache:0,unknown:false,partial:false,
  })
  assert.equal(requests.length,2)
})

test('雨巷复盘跳过托管席位，再战后旧回复不覆盖新局结果或用量',async()=>{
  const {planner,requests}=pendingReviews()
  const {a,b,tick}=alleySession(planner)
  a.command('ready')
  b.disconnect()
  for(const round of [1,2]) {
    a.input(0,{attack:true})
    tick(60*150)
    assert.equal(a.room.phase,'settled')
    assert.equal(requests.length,round)
    assert.equal(a.state.agentUsage.review.pending,1)
    assert.deepEqual(Object.keys(a.state.agentUsage.review.results),['0'])
    if(round===1) {
      a.command('retry')
      assert.ok(requests[0].signal.aborted)
      assert.deepEqual(a.state.agentUsage,agentUsage())
    }
  }
  requests[1].resolve(1)
  await new Promise(setImmediate)
  const {round,meter}=a.last('usage')
  assert.equal(round,2)
  assert.equal(meter.review.total,13)
  assert.deepEqual(meter.review.results[0],{source:'model',focus:requests[1].facts.choices[1]})
  const count=a.packets.length
  requests[0].resolve(0)
  await new Promise(setImmediate)
  assert.equal(a.packets.length,count)
  assert.equal(a.last('usage').meter.review.total,13)
})

test('开场等待时即时广播处理中，重连后仍计入本局用量但旧提示不发到新连接',async()=>{
  const pending=Promise.withResolvers()
  const {a,b,ready,peer}=session(undefined,async (data,signal,report)=>{
    await pending.promise
    report({source:'model',total:21})
    return 1
  })
  ready()
  const first=b.command('hint',{id:1,round:1,situation:'engage'})
  assert.equal(a.last('usage').meter.hint.pending,1)
  assert.deepEqual(a.last('usage'),b.last('usage'))
  const {code,token}=b.seat
  b.disconnect()
  const back=peer()
  back.command('resume',{code,token})
  assert.equal(back.state.agentUsage.hint.pending,1)
  pending.resolve()
  await first
  for(const p of [a,b,back])assert.equal(p.last('hint'),undefined)
  assert.deepEqual(a.last('usage'),back.last('usage'))
  assert.equal(back.last('usage').meter.hint.total,21)
  assert.equal(back.last('usage').meter.hint.pending,0)
})

test('灵宠和首领的服务器选招同步计入同一房间，双方战斗快照与用量广播一致',async()=>{
  const choose=input=>async (data,signal,report)=>{
    report({source:'model',input,output:1})
    return 1
  }
  const planner=Object.assign(choose(5),{order:choose(10),boss:choose(20)})
  const {a,b,ready,tick}=session(undefined,planner)
  const character={profession:'ranger'}
  ready(character,character)
  await a.command('hint',{id:1,round:1,situation:'engage'})
  for(let i=0;i<240;i++) {
    a.input(i,{attack:true})
    b.input(i,{attack:true})
    tick(3)
    if(i%10===0)await Promise.resolve()
    if(i===209) {
      assert.equal(a.state.twin.plan.step,0)
      assert.equal(a.state.agentUsage.boss.calls,2)
      assert.equal(usageSummary(a.state.agentUsage).total,'70')
    }
  }
  const {meter}=a.last('usage')
  assert.deepEqual(a.last('usage'),b.last('usage'))
  assert.deepEqual(a.state.agentUsage,meter)
  assert.deepEqual(b.state.agentUsage,meter)
  assert.equal(meter.hint.calls,1)
  assert.equal(meter.pet.calls,2)
  assert.equal(meter.boss.calls,3)
  assert.equal(usageSummary(meter).total,'91')
  a.command('leave')
})

test('同职业双人房里两只小鬼按各自视角询问模型，结果经同一份房间快照同步',async()=>{
  const views=[]
  const planner=petPlanner({endpoint:'https://example.invalid',key:'test',model:'test'},async(_,req)=>{
    const view=JSON.parse(JSON.parse(req.body).messages[1].content).双鬼配合
    if(view)views.push(view)
    const choice=view?.自己==='金瞳' ? 0 : 1
    return Response.json({choices:[{message:{content:JSON.stringify({choice})}}]})
  })
  const {a,b,ready,tick}=session(undefined,planner)
  ready({profession:'ranger'},{profession:'ranger'})
  for(let i=0;i<130 && !(a.state?.boss.plan && a.state?.twin.plan);i++) {
    a.input(i,{attack:true})
    b.input(i,{attack:true})
    tick(3)
    await Promise.resolve()
  }
  assert.deepEqual(views.map(v=>[v.自己,v.同伴]).sort(),[['紫瞳','金瞳'],['金瞳','紫瞳']].sort())
  assert.equal(views[0].两名玩家间距米,views[1].两名玩家间距米)
  assert.ok(views.every(v=>v.同伴当前招式==='扑击'))
  assert.equal(a.state.boss.plan.choice,0)
  assert.equal(a.state.twin.plan.choice,1)
  assert.deepEqual(a.state,b.state)
  a.command('leave')
})

test('重试终止旧提示，迟到的回复和用量不会串入新一局，新一局可再次询问',async()=>{
  const pending=Promise.withResolvers()
  let oldSignal
  const {a,b,ready,tick}=session(undefined,async (data,signal,report)=>{
    if(!oldSignal) {
      oldSignal=signal
      await pending.promise
      report({source:'model',total:99})
      return 0
    }
    report({source:'model',total:8})
    return 1
  })
  ready()
  const query={id:1,round:1,situation:'engage'}
  const first=a.command('hint',query)
  a.input(0,{attack:true})
  tick(60*130)
  assert.equal(a.room.phase,'settled')
  assert.equal(b.state.agentUsage.hint.pending,1)
  a.command('retry')
  b.command('retry')
  assert.ok(oldSignal.aborted)
  assert.deepEqual(a.state.agentUsage,agentUsage())
  await a.command('hint',{...query,round:2})
  assert.equal(a.last('hint').choice,1)
  assert.equal(b.last('usage').meter.hint.total,8)
  const counts=[a.packets.length,b.packets.length]
  pending.resolve()
  await first
  assert.deepEqual([a.packets.length,b.packets.length],counts)
})

// 仅根据最近一份房间快照走位。同向靠拢制造两只小鬼先后阵亡的情况。
function focusFire(a, b, tick, seq, id) {
  const { player, partner, boss, twin } = a.state
  const enemies = [boss,twin]
  const target = enemies[id].hp ? enemies[id] : enemies[1-id]
  const counter = enemies.some(enemy=>enemy.action==='windup' && enemy.progress>.8)
  for (const [client, p] of [[a,player],[b,partner]]) {
    const dx = target.x-p.x, dz = target.z-p.z, d = Math.hypot(dx,dz)
    client.input(seq, { x: d>1.4 ? dx/d : 0, z: d>1.4 ? dz/d : 0, attack: true, dash: seq===0, counter })
  }
  tick(3)
}

test('六位房间码、席位隔离与角色校验，只有房主能在满员后开战', () => {
  const { a, b, peer } = session()
  a.command('create', { character: { profession: 'bomoh', cloth: 2, skin: -1, weapon: '1', hp: 300 } })
  const { code } = a.seat
  assert.match(code, /^\d{6}$/)
  assert.equal(a.seat.seat, 0)
  assert.deepEqual(a.room.connected, [true, false])
  assert.deepEqual(a.room.characters, [{ profession: 'bomoh', cloth: 2, skin: 2, weapon: 0 }, null])
  a.command('start')
  assert.match(a.last('error').message, /等待/)
  a.command('join', { code })
  assert.equal(a.room.phase, 'lobby')
  b.command('join', { code: '000000' })
  assert.match(b.last('error').message, /不存在/)
  b.command('join', { code, character: { profession:'unknown',skin: 4, weapon: 1 } })
  assert.equal(b.seat.seat, 1)
  assert.notEqual(b.seat.token, a.seat.token)
  assert.ok(!JSON.stringify(a.packets).includes(b.seat.token))
  assert.deepEqual(a.room, b.room)
  assert.equal(a.room.characters[1].skin, 4)
  const c = peer()
  c.command('join', { code })
  assert.match(c.last('error').message, /已满/)
  b.command('start')
  assert.match(b.last('error').message, /房主/)
  a.command('start')
  assert.equal(a.room.phase, 'intro')
  assert.equal(a.room.round, 1)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.player.hp, 100)
  assert.equal(a.state.player.job,'bomoh')
  assert.equal(a.state.partner.job,'pendekar')
  assert.deepEqual([a.state.boss.maxHp,a.state.twin.maxHp], [440,440])
  assert.notEqual(a.state.boss.x,a.state.twin.x)
  c.command('join', { code })
  assert.match(c.last('error').message, /已开战/)
  a.command('leave')
  assert.equal(a.packets.at(-1).type, 'closed')
  assert.equal(b.packets.at(-1).type, 'closed')
  c.command('join', { code })
  assert.match(c.last('error').message, /不存在/)
})

test('双端准备后等待首个有效操作，丢弃伪造、异常、过期帧并每三步同步一次', () => {
  const { a, b, tick } = session()
  a.command('create')
  b.command('join', { code: a.seat.code })
  a.command('start')
  a.command('ready')
  a.command('ready')
  a.input(0, { dash: true })
  tick(60)
  assert.equal(a.room.phase, 'intro')
  b.command('ready')
  b.input(1, {})
  b.input(1, { attack: true })
  b.input(0, { counter: true })
  b.input(2, { attack: 'true' })
  b.input(2, { x: Infinity })
  b.input(2, { z: NaN })
  b.input(2, { z: 100 })
  b.input(2.5, { dash: true })
  b.input(2, { hp: 999, x: 0 })
  tick(60)
  assert.equal(a.room.phase, 'ready')
  assert.equal(a.state.time, 0)
  const spawnA = a.state.player, spawnB = a.state.partner
  b.input(3, { x: 1, z: 1, seat: 0, hp: 999 })
  assert.equal(a.room.phase, 'active')
  const count = a.packets.length
  tick(2)
  assert.equal(a.packets.length, count)
  tick(1)
  assert.equal(a.packets.length, count+1)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.player.x, spawnA.x)
  assert.equal(a.state.partner.hp, spawnB.hp)
  assert.ok(Math.abs(Math.hypot(a.state.partner.x-spawnB.x, a.state.partner.z-spawnB.z)-RULES.speed*.05)<1e-8)
  tick(33)
  const x = b.state.partner.x
  tick(15)
  assert.equal(b.state.partner.x, x)
  assert.equal(b.state.partner.action, 'idle')
  assert.equal(a.packets.length-count, 17)
})

test('任一席位单独踏影都可击散三影，客户端不能指定另一只小鬼代受伤害', () => {
  for (const seat of [0,1]) {
    const { a, b, ready, tick } = session()
    ready()
    const client = [a,b][seat]
    client.input(0, { dash:true, targetBoss:1-seat, bossId:1-seat })
    tick(36)
    const events = eventsOf(client)
    assert.deepEqual(framesOf(a),framesOf(b))
    assert.equal(events.filter(e=>e.type==='shatter').length,3)
    assert.equal(events.filter(e=>e.type==='break').length,1)
    assert.equal(a.state.shades.length,0)
    const hits=events.filter(e=>e.type==='hit' && e.target==='boss')
    assert.deepEqual(hits.map(e=>[e.seat,e.bossId,e.amount]),[[seat,seat,24]])
    const { player,partner,boss,twin } = a.state
    assert.equal([player,partner][seat].targetBoss,seat)
    for (const [id,enemy] of [boss,twin].entries()) {
      assert.equal(enemy.maxHp-enemy.hp, id===seat ? 24 : 0)
      assert.equal(enemy.stagger, id===seat ? 38 : 0)
    }
  }
})

test('技能短按不丢失，服务端统一破阵慢动作、踏影收势后连斩及事件', () => {
  const { a, b, ready, tick } = session()
  ready()
  a.input(0, { dash: true })
  a.input(1, {})
  b.input(0, { dash: true })
  tick(6)
  assert.equal(a.state.player.action, 'dash')
  a.input(2, { attack: true })
  a.input(3, {})
  for (let i=4;i<22;i++) {
    tick(3)
    a.input(i, {})
    b.input(i, {})
  }
  const events = eventsOf(a)
  assert.deepEqual(framesOf(a),framesOf(b))
  assert.equal(events.filter(e => e.type === 'break').length, 1)
  assert.equal(events.filter(e => e.type === 'shatter').length, 3)
  assert.ok(a.state.time > .55 && a.state.time < .7)
  assert.equal(a.state.player.action, 'attack')
  assert.notEqual(a.state.partner.action, 'attack')
  const hits = events.filter(e => e.type === 'hit' && e.target === 'boss')
  assert.deepEqual(hits.filter(e=>e.amount===24).map(e=>[e.seat,e.bossId]),[[0,0],[1,1]])
  assert.ok(hits.some(e=>e.seat===0 && e.amount===10))
})

test('两只小鬼先后扑击，各自的伤害、窃能与掉落都同步到正确席位', () => {
  const { a, b, ready, tick } = session()
  ready()
  const initial = [a.state.player.hp,a.state.partner.hp]
  // 首次踏影后留在原地，待小鬼带着能量逃走再各自追击。
  for (let seq=0; seq<180 && !a.state.twinOrb; seq++) {
    a.input(seq, { dash:seq===0 || a.state.boss.stolen>0 })
    b.input(seq, { dash:seq===0 || b.state.twin.stolen>0 })
    tick(3)
  }
  assert.equal(a.state.twinOrb?.seat,1)
  tick(18)
  const frames = framesOf(a)
  assert.deepEqual(frames,framesOf(b))
  const events = eventsOf(a)
  const hits = events.filter(e=>e.type==='hit' && e.target==='player')
  assert.deepEqual(hits.slice(0,2).map(e=>[e.bossId,e.seat,e.amount]),[[0,0,8],[1,1,8]])
  for (const [seat,actor] of [a.state.player,a.state.partner].entries()) {
    const damage = hits.filter(e=>e.seat===seat).reduce((sum,e)=>sum+e.amount,0)
    assert.equal(initial[seat]-actor.hp,damage)
    const key = seat===0 ? 'orb' : 'twinOrb'
    assert.ok(frames.some(m=>m.state[key]?.seat===seat))
    const theft = events.filter(e=>e.bossId===seat && ['steal','drop','pickup'].includes(e.type))
    assert.deepEqual(theft.map(e=>e.type),['steal','drop','pickup'])
    assert.ok(theft.every(e=>e.seat===seat && e.amount===RULES.stealAmount))
    assert.equal(a.state[key],null)
  }
})

test('两端看到同一只灵宠俯冲，断线冻结后能继续一次拾取，回能归失主',()=>{
  const {a,b,tick,peer}=session()
  a.command('create',{character:{profession:'ranger'}})
  b.command('join',{code:a.seat.code,character:{profession:'ranger'}})
  a.command('start')
  a.command('ready')
  b.command('ready')
  for(let i=0;i<240 && !a.state.partner.petTarget;i++){
    a.input(i,{attack:i===0 || a.state.boss.stolen>0})
    b.input(i,{attack:i===0 || a.state.twin.stolen>0})
    tick(3)
  }
  assert.equal(a.state.partner.petTarget.key,'twinOrb')
  assert.deepEqual(a.state,b.state)
  const {code,token}=b.seat
  const progress=b.state.partner.petTarget.progress
  b.disconnect()
  tick(60)
  const back=peer()
  back.command('resume',{code,token})
  assert.equal(back.state.partner.petTarget.progress,progress)
  tick(72)
  assert.deepEqual(a.state,back.state)
  assert.equal(back.state.partner.petTarget,undefined)
  assert.equal(a.state.twinOrb,null)
  const pickups=eventsOf(back).filter(e=>e.type==='pickup'&&e.bossId===1)
  assert.deepEqual(pickups.map(e=>[e.seat,e.amount]),[[1,RULES.stealAmount]])
})

test('掉线时冻结所有人，以私有令牌恢复，拒绝在线抢位、重复令牌和离线期间的指令', () => {
  const { a, b, ready, peer, tick, advance } = session()
  ready()
  a.input(7, { x: -1 })
  b.input(8, { x: 1 })
  tick(5)
  const { code, token } = b.seat
  const c = peer()
  c.command('resume', { code, token })
  assert.equal(c.last('error').type, 'error')
  b.disconnect()
  const paused = a.state
  assert.deepEqual(a.room.connected, [true, false])
  a.input(9, { attack: true })
  tick(60)
  advance(18_000)
  c.command('resume', { code, token: 'bad' })
  assert.equal(c.seat, undefined)
  c.command('resume', { code, token })
  assert.deepEqual(c.packets.slice(-3).map(m => m.type), ['seat','room','frame'])
  assert.equal(c.seat.seat, 1)
  assert.notEqual(c.seat.token, token)
  assert.deepEqual(c.state, paused)
  assert.deepEqual(a.room.connected, [true, true])
  b.disconnect()
  tick(3)
  assert.equal(c.state.player.action, 'idle')
  assert.equal(c.state.partner.x, paused.partner.x)
  c.input(0, { x: 1 })
  tick(3)
  assert.ok(c.state.partner.x > paused.partner.x)
  c.disconnect()
  const d = peer()
  d.command('resume', { code, token })
  assert.match(d.last('error').message, /重连/)
  advance(30_000)
  d.command('resume', { code, token: c.seat.token })
  assert.equal(d.seat, undefined)
  assert.equal(a.packets.at(-1).type, 'closed')
})

test('第一只小鬼阵亡后不能结算或转关，重连保留阵亡状态并继续追击另一只', () => {
  const { a, b, ready, peer, tick } = session()
  ready()
  let seq = 0
  while (a.state.twin.hp && seq<900 && a.state.status==='playing') {
    focusFire(a,b,tick,seq++,1)
  }
  const { boss, twin, events } = a.state
  assert.equal(twin.action,'dead')
  assert.equal(twin.hp,0)
  assert.ok(boss.hp>0)
  assert.deepEqual(events.filter(e=>e.type==='defeat').map(e=>e.bossId),[1])
  assert.equal(a.state.status,'playing')
  assert.equal(a.room.phase,'active')
  assert.deepEqual(a.state,b.state)
  assert.ok(!eventsOf(a).some(e=>e.type==='won'))
  for (const command of ['retry','next']) {
    a.command(command)
    b.command(command)
    assert.equal(a.room.round,1)
    assert.equal(a.room.stage,1)
    assert.equal(a.room.phase,'active')
  }

  const {code,token} = b.seat
  b.disconnect()
  const paused = a.state
  tick(120)
  const resumed = peer()
  resumed.command('resume',{code,token})
  assert.deepEqual(resumed.state,paused)
  assert.deepEqual(resumed.state.events,[])
  assert.equal(resumed.room.phase,'active')
  while (seq<900 && a.state.status==='playing') focusFire(a,resumed,tick,seq++,0)
  assert.equal(a.state.status,'won')
  assert.equal(a.state.boss.hp,0)
  assert.equal(a.state.twin.hp,0)
  assert.deepEqual(a.state,resumed.state)
  assert.equal(a.room.phase,'settled')
  assert.deepEqual(eventsOf(a).filter(e=>['defeat','won'].includes(e.type)).map(e=>e.type),['defeat','won'])
  const hits=eventsOf(resumed).filter(e=>e.type==='hit' && e.target==='boss')
  assert.ok(hits.length>0 && hits.every(e=>e.bossId===0))
})

test('战败及时结算，只在双方同意后开启独立新一轮并跳过开场', () => {
  const { a, b, ready, tick } = session()
  ready()
  a.input(1, { x: -1 })
  tick(60*130)
  assert.equal(a.room.phase, 'settled')
  assert.equal(a.state.status, 'lost')
  assert.equal(a.state.player.hp, 0)
  assert.equal(a.state.partner.hp, 0)
  assert.deepEqual(a.state, b.state)
  assert.equal(a.state.events.filter(e=>e.type==='lost').length, 1)
  const count = a.packets.length
  tick(120)
  assert.equal(a.packets.length, count)
  b.command('retry')
  b.command('retry')
  assert.deepEqual(a.room.retry, [false,true])
  assert.equal(a.room.round, 1)
  a.command('retry')
  assert.equal(a.room.round, 2)
  assert.equal(a.room.phase, 'ready')
  assert.deepEqual(a.room.retry,[false,false])
  assert.equal(a.state.time, 0)
  assert.deepEqual(a.last('frame').ack,[-1,-1])
  assert.equal(a.state.boss.hp, a.state.boss.maxHp)
  assert.equal(a.state.twin.hp, a.state.twin.maxHp)
  assert.deepEqual(a.state,b.state)
  assert.deepEqual(a.state.events, [])
  b.input(0, { dodge: true })
  tick(3)
  assert.equal(b.state.partner.action,'dodge')
})

test('同服房间数量受限、房间号不重复，回收超时房间和连接绑定', () => {
  const { peer, advance, tick } = session()
  const peers = Array.from({ length:100 }, () => peer())
  for (const p of peers) p.command('create')
  assert.equal(new Set(peers.map(p => p.seat.code)).size, 100)
  const last = peer()
  last.command('create')
  assert.equal(last.packets.at(-1).type, 'error')
  advance(10*60_000)
  tick(1)
  assert.ok(peers.every(p=>p.packets.at(-1).type==='closed'))
  peers[0].command('create')
  last.command('join', { code: peers[0].seat.code })
  assert.deepEqual(last.room.connected, [true,true])
})

function alleySession(planner) {
  const room = session(undefined,planner)
  const { a, b } = room
  a.command('create', { stage: 2, character: { cloth: 2 } })
  b.command('join', { code: a.seat.code, stage: 1, character: { cloth: 4 } })
  a.command('start')
  return room
}

function stiltSession() {
  const room=session()
  const {a,b}=room
  a.command('create',{stage:3,pursuit:true,character:{profession:'pendekar',cloth:2}})
  b.command('join',{code:a.seat.code,stage:1,character:{profession:'ranger',cloth:4}})
  a.command('start')
  return room
}

// 两端只按各自收到的快照发操作，保持 20 Hz 的发包频率。
function playTogether(a,b,tick) {
  for(let seq=0;seq<20*100 && a.room.phase!=='settled';seq++) {
    a.input(seq,allyInput(a.state,0))
    b.input(seq,allyInput(b.state,1))
    tick(3)
  }
}

test('仅开放四关，非法编号或字符串不能进入其他关卡',()=>{
  const {a}=session()
  for(const stage of [0,'3','4',5,1.5,null]) {
    a.command('create',{stage})
    assert.match(a.last('error').message,/尚未开放/)
    assert.equal(a.seat,undefined)
  }
  a.command('create',{stage:4})
  assert.equal(a.room.stage,4)
})

test('雨巷普通房和联战房均可双确认接连打到高脚屋和珍尼湖，沿用原席位和本趟战绩',()=>{
  for(const pursuit of [false,true]) {
    const {a,b,tick,peer}=session()
    a.command('create',{stage:pursuit?1:2,pursuit,character:{profession:'pendekar',skin:0,cloth:2}})
    b.command('join',{code:a.seat.code,character:{profession:'ranger',weapon:3}})
    const initial=a.room.characters
    a.command('start')
    if(pursuit) {
      a.command('ready')
      b.command('ready')
      for(let seq=0;seq<900 && a.room.phase!=='settled';seq++) focusFire(a,b,tick,seq,0)
      assert.equal(a.state.status,'won')
      a.command('next')
      b.command('next')
      assert.ok(b.state.pursuit)
    }
    assert.equal(a.room.stage,2)
    a.command('ready')
    b.command('ready')
    playTogether(a,b,tick)
    assert.equal(a.state.status,'won')
    const stiltWounds=a.state.aid.wounds
    const round=a.room.round
    const {code,token}=b.seat
    b.disconnect()
    a.command('next')
    assert.equal(a.room.stage,2)
    assert.deepEqual(a.room.next,[false,false])
    const back=peer()
    back.command('resume',{code,token})
    back.command('next')
    a.command('retry')
    assert.deepEqual(back.room.next,[false,true])
    a.command('next')
    assert.deepEqual([a.room.stage,a.room.round,a.room.phase],[3,round+1,'intro'])
    assert.deepEqual(a.room.characters,initial)
    assert.deepEqual(a.room,back.room)
    assert.deepEqual([a.seat.code,a.seat.seat,back.seat.code,back.seat.seat],[code,0,code,1])
    assert.deepEqual(a.state,back.state)
    assert.deepEqual([a.state.player.job,a.state.partner.job],['pendekar','ranger'])
    assert.equal(a.room.pursuit,undefined)
    assert.equal(a.state.pursuit,undefined)
    assert.equal(a.state.alley,undefined)
    assert.equal(a.state.time,0)
    assert.equal(a.state.boss.kind,'penanggal')
    assert.equal(a.state.stilts.cycle,1)
    assert.equal(a.state.boss.hp,a.state.boss.maxHp-stiltWounds)
    assert.equal(a.state.stilts.hpFloor,a.state.boss.hp-STILTS.huntLimit)
    a.command('ready',{round})
    back.command('ready')
    assert.equal(a.room.phase,'intro')
    a.command('ready')
    back.command('input',{round,seq:77,input:{...idle,interact:true}})
    assert.equal(a.room.phase,'ready')
    back.input(1,{interact:true})
    assert.equal(a.room.phase,'active')
    playTogether(a,back,tick)
    assert.equal(a.state.status,'won')
    const dragonWounds=a.state.aid.wounds
    assert.ok(dragonWounds>0)
    assert.equal(a.state.aid.guest,undefined)
    const throughStilts=[...a.state.tour.times,a.state.time]
    assert.equal(throughStilts.length,pursuit?3:2)
    const toLake=a.room.round
    a.command('next',{round:toLake})
    back.command('next',{round})
    assert.equal(a.room.stage,3)
    assert.deepEqual(back.room.next,[true,false])
    back.command('next',{round:toLake})
    assert.deepEqual([a.room.stage,a.room.round,a.room.phase],[4,toLake+1,'intro'])
    assert.deepEqual(a.room.characters,initial)
    assert.deepEqual([a.seat.code,a.seat.seat,back.seat.code,back.seat.seat],[code,0,code,1])
    assert.deepEqual(a.state.tour.times,throughStilts)
    assert.equal(a.state.time,0)
    assert.equal(a.state.stilts,undefined)
    assert.equal(a.state.boss.kind,'naga')
    assert.equal(a.state.lake.phase,'hunt')
    assert.equal(a.state.entryWounds,dragonWounds)
    assert.equal(a.state.boss.hp,a.state.boss.maxHp-dragonWounds)
    assert.equal(a.state.aid,undefined)
    const start=a.state
    assert.deepEqual(back.state,start)
    a.command('ready')
    back.command('ready')
    playTogether(a,back,tick)
    assert.equal(a.state.status,'won')
    assert.equal(a.state.boss.hp,0)
    assert.equal(a.state.lake.combined,undefined)
    assert.deepEqual(a.state.lake.ready,[false,false])
    assert.deepEqual(a.state.tour.current.map(row=>row.assists),[0,0])
    assert.equal(a.state.tour.current.reduce((sum,row)=>sum+row.damage+row.pet,0),start.boss.hp)
    assert.deepEqual(a.state.tour.times,throughStilts)
    assert.deepEqual(a.state,back.state)
    for(const p of [a,back])p.command('next')
    assert.equal(a.room.stage,4)
    assert.deepEqual(a.room.next,[false,false])
    for(const p of [a,back])p.command('retry')
    assert.deepEqual(a.state,start)
    assert.deepEqual(back.state,start)
  }
})

test('直开珍尼湖，开场掉线需重新确认，巨龙攻势与碎岸状态在断线期间冻结',()=>{
  const {a,b,peer,tick}=session()
  a.command('create',{stage:4,pursuit:true})
  b.command('join',{code:a.seat.code,stage:2})
  a.command('start')
  assert.equal(a.room.stage,4)
  assert.equal(a.room.pursuit,undefined)
  assert.deepEqual(a.state.tour.times,[])
  const {code,token}=b.seat
  b.command('ready')
  b.disconnect()
  a.command('ready')
  assert.equal(a.room.phase,'intro')
  const back=peer()
  back.command('resume',{code,token})
  back.command('ready')
  assert.equal(a.room.phase,'ready')
  back.input(0,{interact:true,lake:{phase:'finish',ready:[true,true]}})
  tick(6)
  assert.equal(a.room.phase,'active')
  assert.equal(a.state.lake.phase,'hunt')
  assert.deepEqual(a.state.lake.ready,[false,false])
  assert.ok(a.state.lake.broken.length===0)
  back.disconnect()
  const paused=a.state
  a.input(2,{interact:true})
  tick(29*60)
  assert.deepEqual(a.state,paused)
  const resumed=peer()
  resumed.command('resume',{code,token:back.seat.token})
  assert.deepEqual(resumed.state,paused)
  tick(3)
  assert.ok(a.state.time>paused.time)
  assert.deepEqual(resumed.state,a.state)
  resumed.disconnect()
  tick(30*60+1)
  assert.match(a.last('closed').message,/重连/)
})

test('高脚屋开战等双方就绪，点灯中掉线会冻结机关，重连后延续这一轮并交换月印',()=>{
  const {a,b,tick,peer}=stiltSession()
  assert.equal(a.room.stage,3)
  assert.equal(a.room.pursuit,undefined)
  assert.deepEqual(a.state,b.state)
  assert.equal(a.state.stilts.marked,0)
  assert.equal(a.state.boss.maxHp,STILTS.bossHp)
  const {code,token}=b.seat
  b.command('ready')
  b.disconnect()
  a.command('ready')
  a.input(0,{interact:true})
  tick(60)
  assert.equal(a.room.phase,'intro')
  const lighter=peer()
  lighter.command('resume',{code,token})
  lighter.command('ready')
  lighter.input(0,{interact:'true'})
  assert.equal(a.room.phase,'ready')
  lighter.input(1,{interact:true,stilts:{light:1,marked:1}})
  tick(3)
  assert.equal(a.room.phase,'active')
  assert.equal(a.state.stilts.light,0)
  assert.equal(a.state.stilts.marked,0)
  for(let seq=2;seq<180 && !canLightLamp(a.state,a.state.partner);seq++) {
    const {partner,stilts:{lamp}}=a.state
    const dx=lamp.x-partner.x,dz=lamp.z-partner.z,d=Math.hypot(dx,dz)
    lighter.input(seq,d>.5?{x:dx/d,z:dz/d}:{})
    tick(3)
  }
  assert.ok(canLightLamp(a.state,a.state.partner))
  lighter.input(200,{interact:true})
  lighter.input(201,{interact:false})
  tick(12)
  assert.ok(a.state.stilts.light>0 && a.state.stilts.light<1)
  const paused=a.state
  lighter.disconnect()
  a.input(205,{z:-1})
  tick(10*60)
  assert.deepEqual(a.state,paused)
  const back=peer()
  back.command('resume',{code,token:lighter.seat.token})
  assert.deepEqual(back.state,paused)
  for(let k=0;k<400 && a.state.stilts.cycle===1;k++) tick(3)
  assert.deepEqual(a.state,back.state)
  assert.equal(a.state.stilts.cycle,2)
  assert.equal(a.state.stilts.marked,1)
  assert.equal(a.state.boss.targetSeat,1)
  assert.equal(a.state.stilts.light,0)
  assert.deepEqual(eventsOf(a).filter(e=>e.type==='lamp').map(e=>e.seat),[1])
  assert.deepEqual(eventsOf(back).filter(e=>e.type==='lamp'),[])
  back.disconnect()
  tick(30*60+1)
  assert.match(a.last('closed').message,/重连/)
})

// 暂停托管只撤掉战术，血量、动作、技能冷却等战斗数据逐项保留。
function afterLocalHandoff(state,key='partner') {
  const {allyTactic,...actor}=state[key]
  assert.equal(allyTactic.source,'local')
  return {...state,[key]:actor}
}

test('第二关只为掉线席位询问队友战术，重连立即归还控制和清空战术',async()=>{
  for (const index of [0,1]) {
    const calls=[]
    const planner=petPlanner({endpoint:'https://example.invalid',key:'test',model:'test'},async(_,req)=>{
      calls.push(JSON.parse(JSON.parse(req.body).messages[1].content))
      return Response.json({choices:[{message:{content:'{"choice":1}'}}],usage:{input_tokens:17,output_tokens:3}})
    })
    const {a,b,tick,peer}=alleySession({ally:planner.ally})
    const offline=[a,b][index], human=[b,a][index]
    const actor=index ? 'partner' : 'player', partner=index ? 'player' : 'partner'
    const {code,token}=offline.seat
    a.command('ready')
    b.command('ready')
    a.input(0,{interact:true,allyTactic:{choice:2,active:true,source:'model'}})
    tick(150)
    assert.equal(calls.length,0)
    assert.equal(a.state.player.allyTactic,undefined)
    assert.equal(a.state.partner.allyTactic,undefined)
    offline.disconnect()
    tick(117)
    assert.equal(calls.length,0)
    tick(18)
    await new Promise(setImmediate)
    tick(3)
    assert.equal(calls.length,1)
    assert.ok(calls[0].队伍 && calls[0].战况)
    assert.equal(human.state[partner].allyTactic,undefined)
    assert.equal(human.state[actor].allyTactic.source,'model')
    assert.equal(human.state[actor].allyTactic.choice,1)
    assert.equal(human.state[actor].allyTactic.active,true)
    const {meter}=human.last('usage')
    assert.equal(meter.ally.total,20)
    assert.equal(meter.ally.calls,1)
    assert.equal(meter.ally.pending,0)
    assert.deepEqual(human.state.agentUsage,meter)
    const back=peer()
    back.command('resume',{code,token})
    assert.equal(back.state[actor].allyTactic,undefined)
    assert.deepEqual(back.state,human.state)
    assert.deepEqual(back.state.agentUsage,meter)
    tick(60*10)
    assert.equal(calls.length,1)
    human.command('leave')
  }
})

test('反复重连后同一席位可以继续询问，第四次缓存回复仍只记命中次数',async()=>{
  const {a,b,tick,peer}=alleySession({
    async ally(data,signal,report) {
      report({source:'cache'})
      return 1
    },
  })
  a.command('ready')
  let guest=b
  guest.disconnect()
  a.input(0,{attack:true})
  for (let n=1;n<=4;n++) {
    tick(n===1 ? 135 : 60*8)
    await new Promise(setImmediate)
    tick(3)
    const {player,partner,agentUsage}=a.state
    assert.ok(player.hp && partner.hp)
    assert.equal(agentUsage.ally.cache,n)
    assert.equal(agentUsage.ally.total,0)
    assert.equal(partner.allyTactic.source,'cache')
    const {code,token}=guest.seat
    guest=peer()
    guest.command('resume',{code,token})
    assert.equal(guest.state.partner.allyTactic,undefined)
    guest.disconnect()
  }
  a.command('leave')
})

function pendingAlly() {
  const requests=[]
  const room=alleySession({
    async ally(data,signal,report) {
      const pending=Promise.withResolvers()
      requests.push({signal,resolve:pending.resolve})
      // 模拟忽略取消、迟到的模型回复。
      await pending.promise
      report({source:'model',total:43})
      return 2
    },
  })
  room.a.command('ready')
  room.b.disconnect()
  room.a.input(0,{attack:true})
  room.tick(135)
  assert.equal(requests.length,1)
  assert.equal(room.a.state.agentUsage.ally.pending,1)
  return {...room,requests}
}

test('重连取消模型请求，短时反复掉线不重置间隔，两人离线立即停止托管',async()=>{
  const {a,b,peer,tick,requests}=pendingAlly()
  const {code,token}=b.seat
  const back=peer()
  back.command('resume',{code,token})
  assert.ok(requests[0].signal.aborted)
  back.disconnect()
  requests[0].resolve()
  await new Promise(setImmediate)
  tick(60*7)
  assert.equal(requests.length,1)
  assert.notEqual(a.state.partner.allyTactic?.source,'model')
  tick(60*2)
  assert.equal(requests.length,2)
  a.disconnect()
  assert.ok(requests[1].signal.aborted)
  requests[1].resolve()
  await new Promise(setImmediate)
  tick(60)
  const host=peer()
  host.command('resume',{code,token:a.seat.token})
  assert.equal(host.state.time,a.state.time)
  assert.equal(host.state.partner.allyTactic,undefined)
  host.command('leave')
})

test('结算和销房取消在途托管请求，重试后旧回复与用量都不能覆盖新一局',async()=>{
  const {a,tick,requests}=pendingAlly()
  tick(60*150)
  assert.equal(a.room.phase,'settled')
  assert.ok(requests[0].signal.aborted)
  assert.equal(a.state.partner.allyTactic,undefined)
  a.command('retry')
  assert.equal(a.room.round,2)
  assert.deepEqual(a.state.agentUsage,agentUsage())
  a.input(0,{attack:true})
  tick(135)
  assert.equal(requests.length,2)
  const count=a.packets.length
  requests[0].resolve()
  await new Promise(setImmediate)
  assert.equal(a.packets.length,count)
  tick(3)
  assert.equal(a.state.agentUsage.ally.pending,1)
  assert.equal(a.state.agentUsage.ally.total,0)
  assert.notEqual(a.state.partner.allyTactic?.source,'model')
  a.command('leave')
  assert.ok(requests[1].signal.aborted)
  requests[1].resolve()
  await new Promise(setImmediate)
  assert.equal(a.packets.at(-1).type,'closed')
})

test('双端收到相同的范围招、折返锁定与释放事件，跨快照不会重复施放', () => {
  const first=session()
  first.ready()
  first.a.input(0,{attack:true})
  first.tick(60*14)
  const casts = p => eventsOf(p).filter(e=>e.type==='cast')
  assert.deepEqual(casts(first.a),casts(first.b))
  for (const [bossId,skill] of [[0,'slam'],[1,'curse']]) {
    const events=casts(first.a).filter(e=>e.bossId===bossId && e.skill===skill)
    assert.equal(events.length,1)
    assert.ok(Number.isFinite(events[0].x+events[0].z))
  }

  const {a,b,tick}=alleySession()
  a.command('ready')
  b.command('ready')
  a.input(0,{interact:true})
  tick(60*16)
  const skills=p=>framesOf(p).map(frame=>frame.state.boss)
    .filter(b=>b.action==='windup').map(b=>[b.skill,b.targetX,b.targetZ])
  assert.deepEqual(skills(a),skills(b))
  const oil=p=>framesOf(p).map(({state})=>[state.boss.feint,state.alley.pools])
  assert.deepEqual(oil(a),oil(b))
  assert.ok(oil(a).some(([ghost])=>ghost))
  assert.ok(oil(a).some(([,pools])=>pools?.length===2))
  const back=skills(a).filter(([id])=>id==='return')
  assert.ok(back.length>10)
  assert.ok(back.every(([,x,z])=>x===back[0][1] && z===back[0][2]))
  assert.deepEqual(casts(a),casts(b))
  assert.deepEqual(casts(a).map(e=>e.skill),['jets','spin'])
})

test('房主可直接开第二关，F 仅在双方就绪后开战，短按铺沙与滑倒只同步一次', () => {
  const { a, b, tick } = alleySession()
  assert.equal(a.room.stage, 2)
  assert.equal(a.room.phase, 'intro')
  assert.deepEqual(a.room, b.room)
  assert.deepEqual(b.room.characters.map(c => c.cloth), [2,4])
  assert.equal(b.state.boss.maxHp, ALLEY.bossHp)
  assert.deepEqual(b.state.shades, [])
  a.command('ready')
  a.input(0, { interact: true })
  b.command('ready')
  b.input(0, { interact: 'true' })
  tick(30)
  assert.equal(a.room.phase, 'ready')
  assert.equal(b.state.time, 0)
  assert.equal(b.state.alley.sand, 0)
  b.input(1, { interact: true })
  b.input(2, { interact: false })
  assert.equal(a.room.phase, 'active')
  tick(3)
  assert.equal(a.state.alley.ropeX, ALLEY.ropeX)
  assert.ok(a.state.alley.sand > 0 && a.state.alley.cooldown > 0)
  tick(60*3)
  assert.equal(a.state.boss.action, 'stunned')
  assert.equal(a.state.alley.sand, 0)
  assert.equal(a.state.player.hp, 100)
  tick(60*6)
  assert.deepEqual(framesOf(a), framesOf(b))
  const effects = eventsOf(a).filter(e => e.type === 'sand' || e.type === 'slip')
  assert.deepEqual(effects.map(e => [e.type, e.seat]), [['sand',1],['slip',0]])
  assert.equal(effects[0].x, ALLEY.ropeX)
  assert.ok(Math.abs(Math.hypot(effects[1].x, effects[1].z) - ALLEY.sandRadius) < 1e-6)
})

test('第二关开场任一席位断线后等真人开战，AI 代拉绳，重连后只接受新连接的输入', () => {
  for (const index of [0,1]) {
    const { a, b, tick, peer, advance } = alleySession()
    const bot = [a,b][index], human = [b,a][index]
    const actor = index ? 'partner' : 'player'
    const { code, token } = bot.seat
    const replacement = peer()
    replacement.command('resume', { code, token })
    assert.equal(replacement.seat, undefined)
    human.command('ready')
    bot.disconnect()
    const offlineCount = bot.packets.length
    tick(15)
    assert.equal(human.room.phase, 'ready')
    assert.equal(human.state.time, 0)
    assert.equal(human.room.connected[index], false)
    human.input(0, { attack: true })
    tick(90)
    assert.equal(bot.packets.length, offlineCount)
    assert.equal(human.room.phase, 'active')
    assert.ok(human.state.time > 1)
    assert.equal(eventsOf(human).find(e => e.type === 'sand').seat, index)
    const before = human.state
    advance(20_000)
    replacement.command('resume', { code, token })
    assert.equal(replacement.seat.seat, index)
    assert.notEqual(replacement.seat.token, token)
    assert.deepEqual(replacement.room.connected, [true,true])
    assert.deepEqual(replacement.state, afterLocalHandoff(before,actor))
    assert.deepEqual(replacement.state, human.state)
    bot.input(100, { x: -1 })
    assert.equal(bot.last('error').type, 'error')
    replacement.input(0, { x: 1 })
    tick(6)
    const dx = human.state[actor].x - before[actor].x
    assert.ok(Math.abs(dx - .1*RULES.speed) < 1e-8)
    assert.deepEqual(replacement.state, human.state)
    replacement.disconnect()
    const stranger = peer()
    stranger.command('resume', { code, token })
    assert.equal(stranger.seat, undefined)
    stranger.command('join', { code })
    assert.match(stranger.last('error').message, /开战/)
  }
})

test('第二关 30 秒到期后不能凭旧令牌取代 AI，留在房间的玩家仍可继续战斗', () => {
  const { a, b, peer, advance, tick } = alleySession()
  const { code, token } = b.seat
  a.command('ready')
  b.command('ready')
  a.input(0, { attack: true })
  tick(6)
  b.disconnect()
  const before = a.state.time
  advance(30_000)
  const c = peer()
  for (const expired of [token, null]) {
    c.command('resume', { code, token: expired })
    assert.match(c.last('error').message, /重连/)
    assert.equal(c.seat, undefined)
  }
  tick(180)
  assert.equal(a.last('closed'), undefined)
  assert.ok(a.state.time > before)
  assert.deepEqual(a.room.connected, [true,false])
  assert.ok(eventsOf(a).some(e => e.type === 'hit' && e.seat === 1 && e.target === 'boss'))
})

test('第二关托管席位已过期时，最后一名真人仍有自己的 30 秒重连期，无人在线时战斗冻结', () => {
  const { a, b, peer, advance, tick } = alleySession()
  const { code, token } = a.seat
  a.command('ready')
  b.command('ready')
  a.input(0, { interact: true })
  tick(6)
  b.disconnect()
  advance(30_000)
  tick(3)
  const current = a.state
  a.disconnect()
  tick(60)
  advance(28_999)
  const c = peer()
  c.command('resume', { code, token })
  assert.equal(c.seat.seat, 0)
  assert.deepEqual(c.room.connected, [true,false])
  assert.deepEqual(c.state, afterLocalHandoff(current))
  tick(3)
  assert.ok(c.state.time > current.time)
  c.disconnect()
  advance(30_000)
  tick(1)
  const d = peer()
  d.command('resume', { code, token:c.seat.token })
  assert.equal(d.seat, undefined)
  assert.match(d.last('error').message, /不存在|已结束/)
})

test('第一关获胜后双方可改票，只有一致选择 next 才保留原队进入第二关开场', () => {
  const { a, b, ready, tick } = session()
  ready()
  const members = a.room.characters
  const seats = [a.seat, b.seat]
  a.command('next')
  b.command('next')
  assert.equal(a.room.stage, 1)
  for (let seq=0; seq<900 && a.room.phase!=='settled'; seq++) focusFire(a,b,tick,seq,0)
  assert.equal(a.state.status, 'won')
  assert.deepEqual(eventsOf(a).filter(e=>e.type==='defeat').map(e=>e.bossId),[0])
  assert.equal(a.room.phase, 'settled')
  a.command('next')
  a.command('next')
  b.command('retry')
  assert.deepEqual(b.room.next, [true,false])
  assert.deepEqual(b.room.retry, [false,true])
  assert.equal(b.room.round, 1)
  b.command('next')
  assert.equal(b.room.round, 2)
  assert.equal(b.room.stage, 2)
  assert.equal(b.room.phase, 'intro')
  assert.deepEqual(a.room, b.room)
  assert.deepEqual(a.room.characters, members)
  assert.deepEqual([a.seat, b.seat], seats)
  assert.deepEqual(a.room.next, [false,false])
  assert.deepEqual(a.room.retry, [false,false])
  assert.equal(a.state.boss.hp, ALLEY.bossHp)
  assert.equal(a.state.twin,undefined)
  assert.equal(a.state.twinOrb,undefined)
  assert.deepEqual(a.state,b.state)
  assert.equal(a.state.time, 0)
  assert.deepEqual(a.state.events, [])
  a.command('ready')
  b.command('ready')
  tick(60)
  assert.equal(a.room.phase, 'ready')
  a.input(0, { interact: true })
  tick(3)
  assert.equal(a.state.events[0].type, 'sand')
  assert.deepEqual(a.state, b.state)
})

test('第一关战败不能跳关，第二关双方在线时重试须双确认，离线席位由 AI 补位再战', () => {
  const first = session()
  first.ready()
  first.a.input(0, { interact: true })
  first.tick(6)
  assert.equal(first.a.room.phase, 'ready')
  assert.equal(first.a.state.time, 0)
  first.a.input(1, { attack: true })
  first.tick(60*100)
  assert.equal(first.a.state.status, 'lost')
  first.a.command('next')
  first.b.command('next')
  assert.equal(first.a.room.stage, 1)
  assert.equal(first.a.room.phase, 'settled')
  assert.deepEqual(first.a.room.next, [false,false])

  const { a, b, tick } = alleySession()
  a.command('ready')
  b.command('ready')
  const initial = a.state
  for (const round of [1,2]) {
    a.input(0, { interact: true })
    a.command('retry')
    b.command('retry')
    assert.equal(a.room.phase, 'active')
    tick(60*60)
    assert.equal(a.room.phase, 'settled')
    assert.equal(a.state.status, 'lost')
    a.command('next')
    b.command('next')
    assert.deepEqual(a.room.next, [false,false])
    a.command('retry')
    assert.deepEqual(a.room.retry, [true,false])
    assert.equal(a.room.round, round)
    if (round === 1) b.command('retry')
    else b.disconnect()
    assert.equal(a.room.round, round+1)
    assert.equal(a.room.phase, 'ready')
    assert.equal(a.room.stage, 2)
    assert.deepEqual(a.room.retry, [false,false])
    assert.deepEqual(a.state, initial)
  }
  a.input(0, { attack: true })
  tick(120)
  assert.equal(a.room.phase, 'active')
  assert.equal(a.state.alley.ropeX, ALLEY.ropeX)
})

test('咒师和游侠只能提交按键，缚阵与追踪箭跨断线保留，再战保留职业并清空上轮效果',()=>{
  const {a,b,tick,peer}=session()
  a.command('create',{character:{profession:'bomoh',cloth:77,skin:3,weapon:2,shield:99}})
  b.command('join',{code:a.seat.code,character:{profession:'ranger',cloth:-1,weapon:'3',job:'healer'}})
  const characters=[
    {profession:'bomoh',cloth:3,skin:3,weapon:2},
    {profession:'ranger',cloth:1,skin:2,weapon:0},
  ]
  assert.deepEqual(a.room.characters,characters)
  a.command('start')
  a.command('ready')
  b.command('ready')
  const initial=a.state
  assert.deepEqual([initial.player.job,initial.partner.job],['bomoh','ranger'])
  a.input(0,{counter:true,job:'healer',ability:'mist',shield:999,radius:40})
  b.input(0,{dash:true,seat:0,ability:'fire',bossId:0,damage:999})
  tick(15)
  const {player,boss,twin,fields,shots}=a.state
  assert.equal(player.shield,0)
  assert.ok(boss.slow>0 && twin.slow>0)
  assert.deepEqual(fields.map(f=>[f.kind,f.seat,f.x,f.z]),[['bind',0,boss.x,boss.z]])
  assert.ok(fields[0].radius<40 && fields[0].remaining>0)
  assert.deepEqual(shots.map(s=>[s.kind,s.seat,s.bossId]),[['seeker',1,1]])
  assert.ok(shots[0].progress>0 && shots[0].progress<1)
  assert.deepEqual(eventsOf(a).filter(e=>e.type==='ability').map(e=>[e.ability,e.seat]),[['bind',0],['seeker',1]])
  assert.deepEqual(framesOf(a),framesOf(b))

  const {code,token}=b.seat
  b.disconnect()
  const paused=a.state
  tick(60)
  const resumed=peer()
  resumed.command('resume',{code,token,character:{profession:'healer'}})
  assert.deepEqual(resumed.room.characters,characters)
  assert.deepEqual(resumed.state,paused)
  assert.deepEqual(resumed.state.events,[])
  tick(21)
  assert.deepEqual(resumed.state,a.state)
  assert.equal(a.state.shots.length,0)
  assert.ok(a.state.fields[0].remaining<fields[0].remaining)
  assert.ok(a.state.twin.mark>0 && !a.state.boss.mark)
  assert.deepEqual(eventsOf(resumed).filter(e=>e.ability==='seeker')
    .map(e=>[e.type,e.seat,e.bossId]),[['hit',1,1]])

  tick(60*130)
  assert.equal(a.state.status,'lost')
  a.command('retry')
  resumed.command('retry')
  assert.deepEqual(a.state,initial)
  assert.deepEqual(resumed.state,initial)
  a.input(0,{attack:true})
  resumed.input(0,{attack:true})
  tick(12)
  assert.deepEqual(a.state.shots.map(s=>[s.kind,s.seat]),[['dart',1],['fire',0]])
  assert.deepEqual(a.state,resumed.state)
})

test('第二关托管药师按原职业给两人施盾，真人接回同一状态后可施放回春雾',()=>{
  const {a,b,peer,tick}=session()
  a.command('create',{stage:2,character:{profession:'bomoh'}})
  b.command('join',{code:a.seat.code,character:{profession:'healer'}})
  a.command('start')
  a.command('ready')
  const {code,token}=b.seat
  b.disconnect()
  a.input(0,{counter:true})
  tick(90)
  assert.deepEqual(a.room.connected,[true,false])
  const before=a.state
  assert.equal(before.partner.job,'healer')
  assert.ok(before.partner.dashCd>0)
  assert.ok(before.player.shield>0 && before.player.shield===before.partner.shield)
  assert.equal(before.player.shieldTime,before.partner.shieldTime)
  assert.deepEqual(eventsOf(a).filter(e=>e.ability==='shield').map(e=>e.seat),[1])
  const replacement=peer()
  replacement.command('resume',{code,token})
  assert.deepEqual(replacement.state,afterLocalHandoff(before))
  replacement.input(0,{counter:true})
  tick(15)
  assert.deepEqual(a.state,replacement.state)
  assert.deepEqual(a.state.fields.map(f=>[f.kind,f.seat]),[['bind',0],['mist',1]])
  assert.ok(a.state.partner.shieldTime<before.partner.shieldTime)
  assert.deepEqual(eventsOf(replacement).filter(e=>e.type==='ability').map(e=>[e.ability,e.seat]),[['mist',1]])
})

test('同职业两席的服务器分别观测出击，客户端不能指定伤害或选招，AI 实际出手同步至两端',async()=>{
  const orders=[]
  const {a,b,tick}=session(async obs=>{ orders.push(obs);return 2 })
  const character={profession:'ranger'}
  a.command('create',{character})
  b.command('join',{code:a.seat.code,character})
  a.command('start')
  a.command('ready')
  b.command('ready')
  for(let i=0;i<210;i++) {
    a.input(i,{attack:true,petOrder:{move:'thorns',source:'agent'},petAttack:{damage:999}})
    b.input(i,{attack:true})
    tick(3)
    if(i%10===0) await Promise.resolve()
  }
  assert.equal(orders.length,2)
  assert.deepEqual(orders.map(o=>o.kind).sort(),['pendekar','ranger'])
  const cast=eventsOf(a).filter(e=>e.type==='petCast')
  assert.deepEqual(cast,eventsOf(b).filter(e=>e.type==='petCast'))
  const player=cast.filter(e=>e.seat===0),partner=cast.filter(e=>e.seat===1)
  assert.deepEqual(player.slice(0,2).map(e=>e.petMove),['dive','gale'])
  // 队友在中途换了目标，采样窗口重新开始，因此模型回复赶上下次合法出击即可。
  assert.equal(partner[0].petMove,'claw')
  assert.equal(player.find(e=>e.petSource==='agent').petMove,'gale')
  assert.equal(partner.find(e=>e.petSource==='agent').petMove,'roar')
  assert.deepEqual(a.state,b.state)
  assert.ok(!eventsOf(a).some(e=>e.amount===999))
  a.command('leave')
})

test('两端共用一份援军预警和模型用量，第三关中途重连不重发，终关不求援',async()=>{
  for(const stage of [2,3,4]) {
    const calls=[]
    const planner=async()=>undefined
    planner.pursuit=async(o,signal,report)=>{
      calls.push([o.stage,o.decision,o.joint?.proposal])
      report({source:'model',input:5,output:2,total:7})
      return o.decision==='call'?2:1
    }
    const {a,b,tick,peer}=session(undefined,planner)
    a.command('create',{stage,character:{profession:'pendekar'}})
    b.command('join',{code:a.seat.code,character:{profession:'ranger'}})
    a.command('start')
    a.command('ready')
    b.command('ready')
    let mate=b,seen=false
    for(let i=0;i<2000 && a.room.phase!=='settled';i++) {
      a.input(i,allyInput(a.state,0))
      mate.input(i,allyInput(mate.state,1))
      tick(3)
      if(a.state.aid?.question)await new Promise(resolve=>setImmediate(resolve))
      const c=a.state.aid?.guest?.cast
      if(!c || seen)continue
      seen=true
      assert.deepEqual(a.state.aid,mate.state.aid)
      assert.deepEqual(a.state.aid.guest.joint,{plan:'relay',source:'模型'})
      assert.equal(a.state.agentUsage.boss.total,14)
      assert.equal(a.state.agentUsage.boss.pending,0)
      if(stage===3) {
        const before=structuredClone(a.state.aid)
        const {code,token}=mate.seat
        mate.disconnect()
        tick(120)
        mate=peer()
        mate.command('resume',{code,token})
        assert.deepEqual(mate.state.aid,before)
      }
    }
    assert.equal(seen,stage!==4)
    assert.deepEqual(calls,stage===4 ? [] : [[stage,'call',null],[stage,'answer','cutoff']])
    assert.equal(a.state.status,'won')
    assert.deepEqual(mate.state,a.state)
    if(stage===4)assert.equal(a.state.aid,undefined)
    else {
      assert.ok(a.state.aid.wounds>0)
      assert.equal(a.state.aid.guest,undefined)
      assert.equal(a.state.agentUsage.boss.total,14)
    }
  }
})
