import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { setImmediate as flush } from 'node:timers/promises'
import { petMiddleware, petPlanner } from '../server/pet.mjs'
import { agentUsage, metered } from '../src/game/agentUsage.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { createAlleyBattle, createBattle, createPursuitAlley, createPursuitBattle, stepBattle } from '../src/game/combat.ts'
import { PURSUIT, updatePursuit } from '../src/game/pursuit.ts'
import { pursuitDirector, requestPursuitOrder } from '../src/game/pursuitDirector.ts'

const model={endpoint:'https://example.invalid/test',model:'test',key:'test-only'}
const reply=choice=>Response.json({choices:[{message:{content:JSON.stringify({choice})}}],usage:{total_tokens:7}})
const oil=()=>createAlleyBattle().boss
function market() {
  const s=createPursuitBattle('healer')
  s.shades=[]
  s.time=PURSUIT.soloAt
  updatePursuit(s,oil)
  return s
}

test('小鬼求援、油鬼仔拒援和残血逃跑分别询问，逐问只请求一次，复用战况只记缓存',async()=>{
  const messages=[]
  const planner=petPlanner(model,async(_,req)=>{
    const [system,user]=JSON.parse(req.body).messages
    messages.push({task:system.content,data:JSON.parse(user.content)})
    return reply(messages.length===2?0:1)
  })
  const meter=agentUsage()
  const brain=pursuitDirector(metered(()=>meter.boss,planner.pursuit))
  const s=market()
  for(const kind of ['call','answer','escape']) {
    const q=s.pursuit.question
    assert.equal(q.kind,kind)
    brain.observe(s)
    brain.observe(s)
    await flush()
    assert.equal(q.source,'model')
    assert.equal(q.answer,kind!=='answer')
    brain.observe(s)
    updatePursuit(s,oil)
    if(kind==='answer') {
      assert.equal(s.twin,undefined)
      s.boss.hp=70
      updatePursuit(s,oil)
    }
  }
  assert.equal(s.boss.action,'escape')
  assert.deepEqual(messages.map(m=>m.data.choices.map(c=>c.id)),[[0,1,2],[0,1,2],[0,1]])
  assert.equal(messages[1].data.配合.主将提案,'接力')
  assert.equal(messages[2].data.配合,undefined)
  assert.match(messages[0].task,/求援/)
  assert.match(messages[1].task,/独立决定/)
  assert.equal(messages[1].data.boss,'油鬼仔')
  assert.match(messages[2].task,/逃到雨巷/)
  const next=market()
  brain.observe(next)
  await flush()
  assert.equal(next.pursuit.question.source,'cache')
  assert.equal(meter.boss.total,21)
  assert.equal(meter.boss.calls,3)
  assert.equal(meter.boss.cache,1)
  assert.equal(meter.boss.pending,0)
})

test('最后一只小鬼只上报自身近四秒的受伤、当前招式、玩家距离与继承伤势',async()=>{
  const s=createPursuitBattle('ranger','healer'),calls=[]
  const brain=pursuitDirector(async o=>{calls.push(o);return 0})
  s.shades=[]
  s.time=PURSUIT.duoAt-5
  const hit=(bossId,amount)=>({type:'hit',target:'boss',bossId,amount})
  s.events=[hit(1,25)]
  brain.observe(s)
  s.time+=4
  s.events=[hit(1,7),hit(0,18),{type:'hit',target:'player',amount:10}]
  brain.observe(s)
  brain.observe(s)
  s.time++
  s.events=[hit(1,10)]
  s.boss.hp=0
  Object.assign(s.twin,{x:0,z:0,hp:44,targetSeat:1,action:'windup',skill:'claws'})
  Object.assign(s.partner,{x:3,z:4,hp:52})
  s.player.x=-1
  s.pursuit.wounds=120
  updatePursuit(s,oil)
  brain.observe(s)
  await flush()
  assert.deepEqual(calls,[{stage:1,decision:'escape',job:'healer',toyolHp:10,hp:52,allyHp:100,
    gap:5,playerGap:4,hurt:17,wounds:120,move:'claws'}])
  assert.equal(s.pursuit.question.answer,false)
})

test('求援后等待油鬼仔独立同意，再由下一战斗步生成援军',async()=>{
  const s=market(),pending=Promise.withResolvers()
  const d=pursuitDirector(async o=>o.decision==='call' ? 1 : pending.promise)
  const step=()=>{
    stepBattle(s,{x:0,z:0},1/60)
    d.observe(s)
  }
  d.observe(s)
  await flush()
  step()
  assert.equal(s.pursuit.question.kind,'answer')
  for(let i=0;i<15;i++)step()
  pending.resolve(1)
  await flush()
  assert.equal(s.twin,undefined)
  step()
  assert.equal(s.twin.kind,'minyak')
  assert.equal(s.pursuit.assistUntil,s.time+PURSUIT.assistance)
  assert.equal(s.pursuit.question,undefined)
})

test('无模型、请求失败、非法选项和濒危玩家均走本地策略',async()=>{
  for(const plan of [undefined,async()=>{throw Error('offline')},async()=>3,async()=>undefined]) {
    const s=market(), d=pursuitDirector(plan)
    d.observe(s)
    await flush()
    assert.equal(s.pursuit.question.source,'local')
    assert.equal(s.pursuit.question.plan,undefined)
    assert.equal(s.pursuit.question.answer,true)
    updatePursuit(s,oil)
    s.player.hp=12
    d.observe(s)
    await flush()
    assert.equal(s.pursuit.question.source,'local')
    assert.equal(s.pursuit.question.answer,false)
  }
})

test('两秒超时主动结束请求，迟到的模型回复不能覆盖本地决定',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const s=market(), q=s.pursuit.question, pending=Promise.withResolvers()
  let signal
  const d=pursuitDirector((_,abort)=>{signal=abort;return pending.promise})
  d.observe(s)
  t.mock.timers.tick(1999)
  assert.equal(q.answer,undefined)
  t.mock.timers.tick(1)
  assert.ok(signal.aborted)
  pending.resolve(0)
  await flush()
  assert.deepEqual([q.answer,q.source],[true,'local'])
})

test('换局、战斗超时、阶段变化、死亡、取消和结算均使旧问题失效',async()=>{
  for(const mode of ['round','expired','phase','dead','reset','won']) {
    const s=market(), q=s.pursuit.question, pending=Promise.withResolvers()
    let signal
    const d=pursuitDirector((o,abort)=>{
      if(o.decision!=='call')return Promise.resolve(0)
      signal=abort
      return pending.promise
    })
    d.observe(s)
    if(mode==='round')d.observe(createBattle())
    if(mode==='expired') { s.time=q.until;updatePursuit(s,oil);d.observe(s) }
    if(mode==='phase') { s.boss.hp=25;updatePursuit(s,oil);d.observe(s) }
    if(mode==='dead')s.boss.hp=0
    if(mode==='reset')d.reset()
    if(mode==='won')s.status='won'
    pending.resolve(1)
    await flush()
    assert.equal(q.answer,undefined)
    if(mode==='phase' || mode==='expired')assert.equal(s.pursuit.question.answer,false)
    if(['round','phase','reset','expired'].includes(mode))assert.ok(signal.aborted)
    d.reset()
  }
})

test('旧版浏览器通过专用端点提交摘要，服务端仍严格验证字段并只返回二选一与实际用量',async t=>{
  let calls=0
  const plan=petPlanner(model,async()=>reply(++calls===1?0:2))
  const handler=petMiddleware(plan)
  const data={stage:1,decision:'call',job:'ranger',toyolHp:60,hp:100,allyHp:null,gap:2,
    playerGap:0,hurt:4,wounds:0,move:'idle'}
  async function post(path,{body,headers,method}) {
    assert.equal(path,'/api/boss/pursuit')
    const req=Readable.from([Buffer.from(body)])
    req.method=method
    req.url=path
    req.socket={remoteAddress:'127.0.0.1'}
    req.headers={host:'localhost',origin:'http://localhost','content-type':headers['Content-Type']}
    const out=new Headers()
    const res={statusCode:200,setHeader:(k,v)=>out.set(k,v),end(text){this.body=text}}
    await handler(req,res,()=>assert.fail('未注册路由'))
    return new Response(res.body,{status:res.statusCode,headers:out})
  }
  t.mock.method(globalThis,'fetch',post)
  globalThis.location={protocol:'http:'}
  t.after(()=>{delete globalThis.location})
  const meter=agentUsage(),signal=new AbortController().signal
  const order=metered(()=>meter.boss,requestPursuitOrder)
  assert.equal(await order(data,signal),0)
  assert.equal(await order(data,signal),0)
  assert.equal(meter.boss.last,'cache')
  assert.equal(meter.boss.total,7)
  assert.equal(await order({...data,decision:'answer'},signal),undefined)
  assert.equal(meter.boss.last,'error')
  assert.equal(meter.boss.total,14)
  for(const fields of [{stage:2},{job:'unknown'},{decision:'constructor'},{prompt:'abc'},{move:'jets'},
    {gap:-1},{hp:101},{allyHp:undefined},{playerGap:5},{hurt:.1},{wounds:201},{toyolHp:0},{decision:'escape'}]) {
    const invalid={...data,...fields}
    assert.equal(await plan.pursuit(invalid),undefined)
    const res=await post('/api/boss/pursuit',{method:'POST',body:JSON.stringify(invalid),headers:{'Content-Type':'application/json'}})
    assert.equal(res.status,400)
  }
  assert.equal(calls,2)
})

test('混战不询问客串首领，也不会把援军误作同伴提交双小鬼战术',async()=>{
  for(const slot of [0,1]) {
    const s=createPursuitBattle('healer','ranger'),calls=[]
    s.shades=[]
    const guest=slot===0?s.boss:s.twin
    guest.kind='minyak'
    guest.action='windup'
    guest.skill='jets'
    const d=bossDirector(async o=>{calls.push(o);return 1})
    d.observe(s)
    s.time=2
    s.boss.attacks++
    s.twin.attacks++
    d.observe(s)
    await flush()
    assert.equal(calls.length,1)
    assert.equal(calls[0].team,undefined)
    assert.equal(guest.plan,undefined)
    guest.hp=0
    s.status='escaped'
    const alley=createPursuitAlley(s)
    d.observe(alley)
    alley.time=2
    alley.boss.attacks++
    alley.twin.attacks++
    d.observe(alley)
    await flush()
    assert.equal(calls.length,2)
    assert.equal(calls[1].stage,2)
    assert.equal(alley.boss.plan.choice,1)
    assert.equal(alley.twin.plan,undefined)
  }
})
