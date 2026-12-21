import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { setImmediate as flush } from 'node:timers/promises'
import { petMiddleware, petPlanner } from '../server/pet.mjs'
import { agentUsage, metered } from '../src/game/agentUsage.ts'
import { createPursuitBattle, createAlleyBattle } from '../src/game/combat.ts'
import { PURSUIT, updatePursuit } from '../src/game/pursuit.ts'
import { pursuitDirector } from '../src/game/pursuitDirector.ts'

const oil=()=>createAlleyBattle().boss
const model={endpoint:'https://example.invalid/test',model:'test',key:'test-only'}
const reply=choice=>Response.json({choices:[{message:{content:JSON.stringify({choice})}}],usage:{total_tokens:7}})

test('最后一只小鬼提议窃能追击，援军根据最新走位改成滑行封路，全程只询问两次',async()=>{
  const calls=[]
  const planner=petPlanner(model,async(_,req)=>{
    const [system,user]=JSON.parse(req.body).messages
    calls.push({task:system.content,...JSON.parse(user.content)})
    return reply(calls.length)
  })
  const meter=agentUsage()
  const brain=pursuitDirector(metered(()=>meter.boss,planner.pursuit))
  const s=createPursuitBattle('ranger','healer')
  s.shades=[]
  s.boss.hp=0
  Object.assign(s.twin,{x:0,z:0,targetSeat:0})
  s.time=PURSUIT.duoAt-5
  Object.assign(s.partner,{x:-8,z:0})
  brain.observe(s)
  // 最早一秒已过期。最后四秒先后撤 2 米，再横移 3 米，最后主将移动不计入猎人的行程。
  for(const [x,z,dodgeCd] of [[0,1,0],[0,3,0],[3,3,1],[3,3,0]]) {
    s.time++
    Object.assign(s.partner,{x,z,dodgeCd})
    brain.observe(s)
  }
  Object.assign(s.twin,{x:1,targetSeat:1,action:'windup',stealing:true,plan:{choice:2,step:1}})
  s.time++
  updatePursuit(s,oil)
  const call=s.pursuit.question
  brain.observe(s)
  brain.observe(s)
  await flush()
  assert.deepEqual([call.source,call.answer,call.plan],['model',true,'relay'])
  const first=calls[0].配合
  assert.deepEqual(first.目标近四秒,{移动米数:5,后退米数:2,横移米数:3,闪避次数:1})
  assert.equal(first.偷取或携带能量,true)
  assert.equal(first.主将已排下一招,'坠影重砸')
  assert.equal(first.目标席位,1)
  updatePursuit(s,oil)
  const answer=s.pursuit.question
  assert.equal(answer.proposal,'relay')
  s.time+=.2
  s.partner.x+=2
  brain.observe(s)
  await flush()
  assert.equal(calls[1].配合.主将提案,'接力')
  assert.equal(calls[1].配合.目标近四秒.移动米数,5)
  assert.equal(calls[1].配合.目标近四秒.后退米数,1)
  assert.deepEqual(calls[1].choices.slice(1).map(c=>c.招式),['窃能追击','滑行封路'])
  assert.match(calls[1].task,/改用另一套战术/)
  assert.deepEqual([answer.source,answer.answer,answer.plan],['model',true,'cutoff'])
  updatePursuit(s,oil)
  brain.observe(s)
  await flush()
  assert.equal(s.pursuit.joint.plan,'cutoff')
  assert.equal(calls.length,2)
  assert.deepEqual([meter.boss.total,meter.boss.pending],[14,0])
})

test('求援接口严格校验协同观察，主将提案、招式、走位与场地变化均隔离缓存',async()=>{
  let calls=0
  const plan=petPlanner(model,async()=>{calls++;return reply(2)})
  const handler=petMiddleware(plan)
  const joint={proposal:'relay',target:1,action:'windup',next:'rush',travel:6,side:3,back:2,dodges:1,sand:true,oilGap:1.5}
  const data={stage:2,decision:'answer',job:'ranger',bossHp:1,hp:100,allyHp:0,gap:3,playerGap:0,
    hurt:4,weak:false,move:'jets',joint}
  async function post(input) {
    const req=Readable.from([Buffer.from(JSON.stringify(input))])
    req.method='POST'
    req.url='/api/boss/pursuit'
    req.socket={remoteAddress:'127.0.0.1'}
    req.headers={host:'localhost',origin:'http://localhost','content-type':'application/json'}
    const out={statusCode:200,setHeader(k,v){if(k==='X-Agent-Usage')this.source=JSON.parse(v).source},
      end(body){if(body)this.choice=JSON.parse(body).choice}}
    await handler(req,out,()=>assert.fail('未注册求援路由'))
    return [out.statusCode,out.source,out.choice]
  }
  assert.deepEqual(await post(data),[200,'model',2])
  assert.deepEqual(await post(data),[200,'cache',2])
  for(const diff of [{proposal:'cutoff'},{next:null},{target:0},{back:1},{dodges:2},{oilGap:null},{sand:false}])
    assert.deepEqual(await post({...data,joint:{...joint,...diff}}),[200,'model',2])
  assert.equal(calls,8)
  const escape={stage:1,decision:'escape',job:'healer',toyolHp:1,hp:100,allyHp:0,gap:3,playerGap:0,
    hurt:10,wounds:0,move:'idle',joint:{proposal:null,target:0,action:'chase',next:null,
      travel:0,side:0,back:0,dodges:0,stealing:false}}
  const invalid=[{proposal:null},{proposal:'constructor'},{proposal:'unknown'},{action:'recover'},{target:2},
    {next:'gaze'},{oilGap:25},{oilGap:1.23},{sand:0},{back:-1},{side:7},{dodges:1.5},{lit:true},{prompt:'abc'}]
  for(const input of [...invalid.map(diff=>({...data,joint:{...joint,...diff}})),
    {...data,decision:'call'},{...data,joint:null},{...data,extra:true},{...data,stage:3},escape]) {
    assert.equal((await post(input))[0],400)
    assert.equal(await plan.pursuit(input),undefined)
  }
  assert.equal(calls,8)
})

test('逃跑只接受二选一，迟到的封路回复不能覆盖本地决定',async()=>{
  const s=createPursuitBattle()
  s.shades=[]
  s.time=PURSUIT.soloAt
  updatePursuit(s,oil)
  const call=s.pursuit.question,pending=Promise.withResolvers()
  const d=pursuitDirector(o=>o.decision==='call'?pending.promise:Promise.resolve(2))
  d.observe(s)
  s.time=call.until
  pending.resolve(2)
  await flush()
  assert.deepEqual([call.source,call.answer,call.plan],['local',true,undefined])
  s.boss.hp=1
  updatePursuit(s,oil)
  const escape=s.pursuit.question
  d.observe(s)
  await flush()
  assert.equal(escape.kind,'escape')
  assert.deepEqual([escape.source,escape.answer,escape.plan],['local',true,undefined])
})
