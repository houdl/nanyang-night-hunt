import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { setImmediate as flush } from 'node:timers/promises'
import { petPlanner, petMiddleware } from '../server/pet.mjs'
import { agentUsage, metered } from '../src/game/agentUsage.ts'
import { createAlleyBattle, createStiltBattle, createLakeBattle, createPursuitBattle, createPursuitAlley } from '../src/game/combat.ts'
import { AID, aidCap, aidName, updateAid } from '../src/game/aid.ts'
import { pursuitDirector } from '../src/game/pursuitDirector.ts'

const model={endpoint:'https://example.invalid/test',model:'test',key:'test-only'}
const reply=choice=>Response.json({choices:[{message:{content:JSON.stringify({choice})}}],usage:{total_tokens:7}})
function begin(s) {
  s.time=AID.callAt
  updateAid(s)
  return s.aid.question
}

test('雨巷和高脚屋分别询问主将与援军，传入真实招式、受伤和站位，拒绝后不再求援',async()=>{
  const messages=[]
  const planner=petPlanner(model,async(_,req)=>{
    const [system,user]=JSON.parse(req.body).messages
    messages.push({task:system.content,data:JSON.parse(user.content)})
    return reply([2,1,1,0][messages.length-1])
  })
  const meter=agentUsage()
  const brain=pursuitDirector(metered(()=>meter.boss,planner.pursuit))
  const first=createPursuitBattle('ranger','healer')
  first.status='won'
  first.pursuit.wounds=100
  const alley=createPursuitAlley(first)
  // 模拟带有夜市旧问题的快照，不应替油鬼仔回答。
  alley.pursuit.question={kind:'escape',bossId:0,until:99}
  for(const s of [alley,createStiltBattle('ranger','healer')]) {
    const stage=s.aid.stage
    s.time=AID.callAt-1
    s.events=[{type:'hit',target:'boss',bossId:0,amount:17},{type:'hit',target:'boss',bossId:1,amount:30}]
    brain.observe(s)
    s.events=[]
    Object.assign(s.boss,{action:'windup',hp:1,x:0,z:0,targetSeat:1})
    if(stage===2) {
      s.boss.skill='jets'
      s.boss.plan={choice:1,step:1}
      s.alley.sand=2
      s.alley.pools=[{x:3,z:4,until:19},{x:3,z:5,until:23}]
    } else {
      s.stilts.cast={move:'gaze',target:1}
      s.stilts.tactic=2
      s.stilts.light=1
    }
    Object.assign(s.partner,{x:3,z:4,hp:65})
    Object.assign(s.player,{x:-1,z:4})
    begin(s)
    for(const kind of ['call','answer']) {
      const q=s.aid.question
      assert.equal(q.kind,kind)
      brain.observe(s)
      brain.observe(s)
      await flush()
      assert.equal(q.source,'model')
      const {task,data}=messages.at(-1)
      assert.deepEqual(data.choices.map(c=>c.id),[0,1,2])
      assert.equal(data.配合.主将动作,'蓄力')
      assert.equal(data.配合.主将已排下一招,stage===2?'折返滑行':'鬼火追魂')
      assert.equal(data.配合.目标席位,1)
      if(stage===2) {
        assert.ok(data.配合.已铺沙 && data.配合.目标踩油)
        assert.equal(data.配合.目标距最近油池米数,1)
      } else assert.ok(data.配合.灯已亮 && data.配合.目标受灯庇护)
      assert.deepEqual(data.猎人,{目标生命百分比:65,另一个玩家生命百分比:100,目标距离米:5,玩家间距米:4})
      assert.equal(data.主将.近四秒受伤,17)
      assert.equal(data.主将.生命百分比,1)
      assert.equal(data.主将.当前招式,stage===2?'三重油浪':'摄魂凝视')
      assert.equal(data.援军.名称,aidName(stage))
      assert.equal(data.援军.下关伤势上限,aidCap(stage))
      assert.match(task,/反噬/)
      if(kind==='answer') {
        assert.match(task,/独立决定/)
        assert.equal(data.boss,aidName(stage))
        assert.equal(data.配合.主将提案,stage===2?'封路':'接力')
        assert.equal(q.plan,stage===2?'relay':undefined)
      } else {
        assert.equal(data.配合.主将提案,null)
        assert.equal(q.plan,stage===2?'cutoff':'relay')
      }
      assert.equal(s.aid.guest,undefined)
      updateAid(s)
    }
    assert.equal(!!s.aid.guest,stage===2)
    s.time+=AID.duration+1
    updateAid(s)
    updateAid(s)
    assert.equal(s.aid.question,undefined)
  }
  assert.equal(alley.pursuit.question.answer,undefined)
  assert.equal(messages.length,4)
  assert.equal(meter.boss.total,28)
  assert.equal(meter.boss.pending,0)
})

test('新关卡请求超时使用本地选择，濒危时拒援，战斗切换后迟到的回复作废',async t=>{
  t.mock.timers.enable({apis:['setTimeout']})
  const s=createStiltBattle(),pending=Promise.withResolvers()
  const d=pursuitDirector(()=>pending.promise)
  const q=begin(s)
  d.observe(s)
  t.mock.timers.tick((q.until-s.time)*1000)
  assert.deepEqual([q.source,q.answer,q.plan],['local',true,undefined])
  updateAid(s)
  s.partner.hp=0
  s.player.hp=20
  d.observe(s)
  t.mock.timers.tick((s.aid.question.until-s.time)*1000)
  assert.deepEqual([s.aid.question.source,s.aid.question.answer,s.aid.question.plan],['local',false,undefined])
  const other=createAlleyBattle()
  const old=begin(other)
  d.observe(other)
  d.observe(createLakeBattle())
  pending.resolve(1)
  await flush()
  assert.equal(old.answer,undefined)
  assert.equal(s.aid.question.answer,false)
})

test('求援端点隔离关卡与决定的缓存，拒收终关、越关招式、逃跑、旧字段和未知选择',async()=>{
  let calls=0
  const plan=petPlanner(model,async()=>reply(++calls===4?2:1))
  const handler=petMiddleware(plan)
  const data={stage:2,decision:'call',job:'ranger',bossHp:1,hp:100,allyHp:0,gap:3,playerGap:0,hurt:4,weak:false,move:'idle'}
  async function post(extra) {
    const input={...data,...extra}
    const req=Readable.from([Buffer.from(JSON.stringify(input))])
    req.method='POST'
    req.url='/api/boss/pursuit'
    req.socket={remoteAddress:'127.0.0.1'}
    req.headers={host:'localhost',origin:'http://localhost','content-type':'application/json'}
    const res={statusCode:200,setHeader(k,v){if(k==='X-Agent-Usage')this.source=JSON.parse(v).source},end(){}}
    await handler(req,res,()=>assert.fail('未注册路由'))
    return [res.statusCode,res.source]
  }
  assert.deepEqual(await post({}),[200,'model'])
  assert.deepEqual(await post({}),[200,'cache'])
  assert.deepEqual(await post({stage:3}),[200,'model'])
  assert.deepEqual(await post({stage:3,decision:'answer'}),[200,'model'])
  assert.deepEqual(await post({decision:'answer'}),[204,'error'])
  for(const fields of [{stage:1},{stage:4},{decision:'escape'},{move:'gaze'},{stage:3,move:'slide'},
    {weak:'yes'},{bossHp:0},{bossHp:101},{toyolHp:5},{wounds:1},{job:'unknown'},{gap:-1},{playerGap:1}]) {
    assert.deepEqual(await post(fields),[400,undefined])
    assert.equal(await plan.pursuit({...data,...fields}),undefined)
  }
  assert.equal(calls,4)
})
