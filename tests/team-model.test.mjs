import test from 'node:test'
import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { setImmediate as flush } from 'node:timers/promises'
import { petMiddleware, petPlanner } from '../server/pet.mjs'
import { allyDirector } from '../src/game/allyDirector.ts'
import { ALLEY, createAlleyBattle, createStiltBattle, stepDuoBattle } from '../src/game/combat.ts'
import { AID, dismissAid, updateAid } from '../src/game/aid.ts'

function planner(calls) {
  return petPlanner({endpoint:'https://example.invalid',key:'test',model:'test'},async(_,req)=>{
    const [system,user]=JSON.parse(req.body).messages
    calls.push({task:system.content,...JSON.parse(user.content)})
    return Response.json({choices:[{message:{content:'{"choice":1,"damage":999,"dash":true}'}}]})
  })
}

function enlist(s,plan) {
  s.time=AID.callAt
  updateAid(s,assert.fail)
  for(const kind of ['call','answer']) {
    assert.equal(s.aid.question.kind,kind)
    Object.assign(s.aid.question,{answer:true,plan})
    updateAid(s,assert.fail)
  }
  return s.aid.guest
}

test('追击中的真实摘要随原有询问提交，模型建议集火时仍由猎人按分工拉绳或点灯',async()=>{
  const calls=[],plan=planner(calls)
  for(const make of [createAlleyBattle,createStiltBattle]) {
    const s=make('ranger','healer'), second=!!s.alley
    const g=enlist(s,second?'relay':'cutoff')
    const brain=allyDirector(1,plan.ally)
    if(second) {
      Object.assign(s.partner,{x:ALLEY.ropeX,z:ALLEY.ropeZ})
      Object.assign(s.player,{x:0,z:0})
      s.alley.pools=[{x:0,z:0,until:g.until}]
    } else {
      Object.assign(s.partner,s.stilts.lamp)
      Object.assign(s.boss,{x:0,z:4,action:'pounce'})
      s.stilts.cast={move:'gaze',target:0}
    }
    for(const at of (second?AID.curse:AID.tide).starts) {
      s.time=g.start+at
      updateAid(s,assert.fail)
      if(g.casts===2)brain.input(s)
      s.time=g.cast.hitAt+.4
      updateAid(s,()=>{})
    }
    s.time=g.start+AID.followAt
    updateAid(s,assert.fail)
    assert.equal(g.cast.follow,true)
    const before=calls.length
    brain.input(s)
    await flush()
    assert.equal(s.partner.allyTactic.source,'model')
    assert.equal(s.partner.allyTactic.choice,1)
    assert.equal(brain.input(s).interact,true)
    assert.equal(calls.length,before+1)
    const {援军应对:a,task,choices}=calls.at(-1)
    assert.deepEqual(choices.map(c=>c.战术),[second?'守绳':'引魂','集火','支援'])
    assert.equal(a.敌方配合,second?'油污血咒':'截路潮息')
    assert.equal(a.自己分工,second?'拉绳铺沙':'点亮引魂灯')
    assert.equal(a.预警目标,second?'真人':'自己')
    assert.ok(a.追击中 && a.自己可立即打断追击)
    assert.match(task,second?/铺沙可打断血咒追击/:/点灯可打断潮息追击/)
    assert.match(task,/同步集火/)
    assert.equal(s.boss.hp,s.boss.maxHp)
    brain.reset()
  }
})

test('常规血咒分清预警目标与实际危险，援军离场后丢弃迟到的建议',async()=>{
  const s=createAlleyBattle(),pending=Promise.withResolvers(),calls=[]
  const brain=allyDirector(0,data=>{calls.push(data);return pending.promise})
  brain.input(s)
  enlist(s,'relay')
  s.time+=AID.curse.starts[0]
  updateAid(s,assert.fail)
  Object.assign(s.partner,{x:s.player.x,z:s.player.z})
  s.player.x=7
  brain.input(s)
  assert.deepEqual(calls[0].aid,{plan:'relay',target:'self',follow:false,
    role:null,mateRole:null,ready:false,danger:false,mateDanger:true})
  dismissAid(s)
  pending.resolve(2)
  await flush()
  assert.equal(s.player.allyTactic.source,'local')
})

test('真人已打断追击时，即使援军还在场也不会再接收旧的守绳建议',async()=>{
  const s=createAlleyBattle(),pending=Promise.withResolvers()
  let observed
  const brain=allyDirector(1,data=>{observed=data;return pending.promise})
  brain.input(s)
  const g=enlist(s,'relay')
  g.casts=2
  s.time=g.start+AID.followAt
  s.alley.pools=[{x:0,z:0,until:g.until}]
  updateAid(s,assert.fail)
  assert.equal(g.cast.follow,true)
  brain.input(s)
  assert.ok(observed.aid.follow)
  stepDuoBattle(s,[{x:0,z:0,interact:true},{x:0,z:0}],1/60)
  assert.equal(g.cast,undefined)
  assert.equal(s.aid.guest,g)
  pending.resolve(0)
  await flush()
  assert.equal(s.partner.allyTactic.source,'local')
})

test('队友接口逐项隔离援军缓存，拒绝非法分工和越界数据，保留旧摘要',async()=>{
  const calls=[],plan=planner(calls),handler=petMiddleware(plan)
  const base={stage:3,job:'pendekar',mate:'pendekar',hp:100,allyHp:100,gap:99,mateGap:99,hits:99,hurt:99,
    cycle:99,lampGap:99,weak:false,rage:false,targeted:false,phase:'hunt',move:'thread',aimed:false,lit:false}
  const aid={plan:'cutoff',target:'self',follow:true,role:'lamp',mateRole:'lure',ready:false,danger:false,mateDanger:false}
  async function post(input,length) {
    const req=Readable.from([Buffer.from(JSON.stringify(input))])
    req.method='POST'
    req.url='/api/ally/order'
    req.socket={remoteAddress:'127.0.0.1'}
    req.headers={host:'localhost',origin:'http://localhost','content-type':'application/json','content-length':length}
    const res={statusCode:200,setHeader(k,v){if(k==='X-Agent-Usage')this.source=JSON.parse(v).source},
      end(body){if(body)assert.deepEqual(JSON.parse(body),{choice:1})}}
    await handler(req,res,()=>assert.fail('未注册队友路由'))
    return [res.statusCode,res.source]
  }
  const data={...base,aid}
  const length=Buffer.byteLength(JSON.stringify(data))
  assert.ok(length>256)
  assert.deepEqual(await post(data,String(length)),[200,'model'])
  assert.deepEqual(await post({...base,aid:Object.fromEntries(Object.entries(aid).reverse())}),[200,'cache'])
  assert.equal(await plan.ally(data),1)
  assert.deepEqual(await post(base),[200,'model'])
  assert.equal(calls[1].援军应对,undefined)
  const changes={plan:'relay',target:'mate',follow:false,role:'evade',mateRole:'cover',ready:true,danger:true,mateDanger:true}
  for(const [key,value] of Object.entries(changes))
    assert.deepEqual(await post({...base,aid:{...aid,[key]:value}}),[200,'model'])
  assert.equal(calls.length,2+Object.keys(changes).length)
  const invalid=[{plan:'constructor'},{plan:null},{target:0},{target:null},{follow:1},{role:'rope'},
    {mateRole:'rope'},{mateRole:['lamp']},{danger:0},{mateDanger:'no'},{ready:true,follow:false},
    {ready:true,role:'evade'},{ready:undefined},{x:1}]
  for(const input of [...invalid.map(change=>({...base,aid:{...aid,...change}})),{...base,aid:null},
    {stage:4,job:'healer',mate:'ranger',hp:90,allyHp:80,gap:3,mateGap:1,hits:0,hurt:0,
      cycle:1,broken:0,phase:'hunt',weak:false,rage:false,targeted:false,aid}]) {
    assert.equal((await post(input))[0],400)
    assert.equal(await plan.ally(input),undefined)
  }
  assert.equal((await post(data,'385'))[0],413)
  assert.equal((await post({...data,text:'x'.repeat(384)}))[0],413)
  assert.equal(calls.length,2+Object.keys(changes).length)
})
