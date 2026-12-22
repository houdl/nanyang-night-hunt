import assert from 'node:assert/strict'
import test from 'node:test'
import {Readable} from 'node:stream'
import {petMiddleware,petPlanner,readPetModel} from '../server/pet.mjs'
import {AGENT_CONFIG} from '../src/game/agentConfig.ts'

const model={endpoint:'https://example.invalid/v1/chat/completions',key:'test-only',model:'test'}
const input={stage:1,job:'ranger',situation:'ward'}
const answer=(content)=>Response.json({choices:[{message:{content}}]})
const server='localhost:5173'

async function post(handler,data,options={},path='/api/pet',headers={}) {
  const req=Readable.from([Buffer.from(JSON.stringify(data))])
  req.url=path
  req.method='POST'
  req.socket={remoteAddress:'127.0.0.1'}
  req.headers={origin:'http://'+server,host:server,'content-type':'application/json',...options}
  const res={statusCode:200,body:'',setHeader(k,v){headers[k]=v},end(text){this.body=text??''}}
  await handler(req,res,()=>assert.fail('unexpected next'))
  return [res.statusCode,res.body]
}

test('灵宠后端只发送固定战况，合并同一局势的并发请求，只返回已校验的编号',async()=>{
  let calls=0,clock=0,request
  const plan=petPlanner(model,async (url,init)=>{
    calls++
    request={url,...init}
    return answer('{"choice":2}')
  },()=>clock)
  const handler=petMiddleware(plan)
  const results=await Promise.all([post(handler,input),post(handler,input)])
  assert.equal(calls,1)
  assert.deepEqual(results,Array(2).fill([200,'{"choice":2}']))
  assert.equal(request.url,model.endpoint)
  assert.equal(request.headers.Authorization,'Bearer '+model.key)
  assert.equal(request.redirect,'error')
  assert.ok(!request.body.includes(model.key))
  const prompt=JSON.parse(JSON.parse(request.body).messages[1].content)
  assert.equal(prompt.choices.length,3)
  assert.equal(prompt.role,'婆罗洲游侠')
  assert.equal(await plan(input),2)
  assert.equal(calls,1)
  clock=3600001
  await plan(input)
  assert.equal(calls,2)
})

test('没有配置、超时、模型接口错误、越界或无效输出均回退本地，不把原文或异常传给浏览器',async()=>{
  assert.equal(readPetModel(),undefined)
  assert.equal(readPetModel('/not-a-real-profile.env'),undefined)
  assert.equal(await petPlanner(undefined)(input),undefined)
  for(const send of [
    async()=>{throw Error('private gateway failure')},
    async()=>new Response('failed',{status:503}),
    async()=>answer('untrusted'),
    async()=>answer('{"choice":9}'),
    async()=>answer('{"choice":true}'),
    async()=>Response.json({choices:[{finish_reason:'length',message:{content:'{"choice":1}'}}]}),
  ]) assert.deepEqual(await post(petMiddleware(petPlanner(model,send)),input),[204,''])
})

test('拒绝跨站、非白名单数据、超长正文和自定义提示，Funnel 只接受指定来源',async()=>{
  let calls=0
  const handler=petMiddleware(petPlanner(model,async()=>{calls++;return answer('{"choice":0}')}),'test.example.ts.net')
  for(const payload of [{...input,job:'other'},{...input,prompt:'arbitrary'},{...input,situation:'constructor'},
    {...input,stage:2},{...input,stage:3},{...input,job:'x'.repeat(300)},
    {...input,job:'pendekar'},{...input,situation:'parry'}]) {
    assert.notEqual((await post(handler,payload))[0],200)
  }
  assert.equal((await post(handler,input,{origin:'https://other.example'}))[0],403)
  assert.equal((await post(handler,input,{'content-type':'text/plain'}))[0],415)
  assert.equal(calls,0)
  assert.deepEqual(await post(handler,input,{origin:'https://test.example.ts.net',host:'test.example.ts.net'}),[200,'{"choice":0}'])
  assert.equal(calls,1)
})

test('网关失败后一分钟内避免重试，到期可再次请求',async()=>{
  let clock=0,calls=0
  const plan=petPlanner(model,async()=>{calls++;throw Error('offline')},()=>clock)
  await plan(input)
  clock=59999
  await plan(input)
  assert.equal(calls,1)
  clock=60000
  await plan(input)
  assert.equal(calls,2)
})

const telemetry={stage:1,job:'ranger',kind:'ranger',walk:4,chase:7,near:4,far:2,side:3,
  strikes:3,threats:1,hurt:0,dodges:1,ward:true,weak:false,history:[5,4,3,2,2,2]}

test('两次缓存清理之间，战术按各自到期时间刷新，重复请求只计一次用量',async()=>{
  let now=0,calls=0
  const plan=petPlanner(model,async()=>reply({total_tokens:7},JSON.stringify({choice:calls++})),()=>now)
  const api=petMiddleware(plan)
  const order=()=>metered(api,'/api/pet/order',telemetry)
  assert.equal(await plan(input),0)
  now=250
  assert.deepEqual(await order(),[200,'{"choice":1}',{source:'model',total:7}])
  now=60000
  assert.equal(await plan(input),0)
  now=60249
  assert.deepEqual(await order(),[200,'{"choice":1}',{source:'cache'}])
  now=60250
  assert.deepEqual(await Promise.all([order(),order()]),[
    [200,'{"choice":2}',{source:'model',total:7}],
    [200,'{"choice":2}',{source:'cache'}],
  ])
  assert.equal(await plan(input),0)
  assert.equal(calls,3)
})

test('每小时额度由所有 Agent 共享，缓存不占额度，满额仍可读缓存，满一小时恢复',async()=>{
  let clock=0,calls=0
  const plan=petPlanner(model,async()=>{calls++;return answer('{"choice":1}')},()=>clock)
  const api=petMiddleware(plan)
  assert.equal(await plan(input),1)
  assert.equal(await plan(input),1)
  for(let i=1;i<AGENT_CONFIG.hourlyLimit;i++) {
    assert.equal(await plan.order({...telemetry,walk:i%100,chase:Math.floor(i/100)}),1)
  }
  assert.equal(calls,AGENT_CONFIG.hourlyLimit)
  clock=3599999
  assert.deepEqual(await metered(api,allyPath,allyView),[204,'',{source:'limit'}])
  assert.deepEqual(await metered(api,'/api/pet',input),[200,'{"choice":1}',{source:'cache'}])
  assert.equal(calls,AGENT_CONFIG.hourlyLimit)
  clock=3600000
  assert.deepEqual(await metered(api,allyPath,allyView),[200,'{"choice":1}',{source:'model'}])
  assert.equal(calls,AGENT_CONFIG.hourlyLimit+1)
})

test('选招只传双方汇总和对应三招的实战记录，网页单机与房间复用判断，不同走位重新判断',async()=>{
  const requests=[]
  const plan=petPlanner(model,async (_,req)=>{
    requests.push(JSON.parse(JSON.parse(req.body).messages[1].content))
    return answer('{"choice":2}')
  })
  const handler=petMiddleware(plan)
  assert.deepEqual(await post(handler,telemetry,{},'/api/pet/order'),[200,'{"choice":2}'])
  assert.equal(await plan.order(telemetry),2)
  assert.equal(requests.length,1)
  assert.deepEqual(requests[0].choices.map(c=>[c.招式,c.出击,c.成功]),[
    ['破空啄',5,4],['三羽连射',3,2],['季风旋',2,2]])
  assert.equal(requests[0].最近数秒.主人移动米数,4)
  assert.equal(requests[0].最近数秒.首领移动米数,7)
  assert.equal(requests[0].最近数秒.主人命中,3)
  await plan.order({...telemetry,side:1})
  await plan.order({...telemetry,kind:'pendekar'})
  assert.equal(requests.length,3)
  assert.equal(requests[2].pet,'马来虎')
})

test('双宠从自己的三招中选互补招式，同伴、目标、待发招式与 AI 队友战术分别参与缓存',async()=>{
  const requests=[]
  const planner=petPlanner(model,async (_,req)=>{
    const messages=JSON.parse(req.body).messages
    requests.push({task:messages[0].content,data:JSON.parse(messages[1].content)})
    return answer('{"choice":1}')
  })
  const api=petMiddleware(planner)
  const team={kind:'pendekar',move:'pounce',same:true,tactic:null}
  const pair={...telemetry,team}
  assert.equal(await planner.order(telemetry),1)
  assert.deepEqual(await post(api,pair,{},'/api/pet/order'),[200,'{"choice":1}'])
  assert.equal(await planner.order(pair),1)
  assert.equal(requests.length,2)
  assert.equal(requests[0].data.双宠配合,undefined)
  const {task,data}=requests[1]
  assert.match(task,/互补/)
  assert.deepEqual(data.双宠配合,{同伴:'马来虎',同伴出招或待发:'猛虎扑袭',招式效果:'跃起重击，累积失衡',
    同一目标:true,队友战术:null})
  assert.deepEqual(data.choices.map(c=>c.招式),['破空啄','三羽连射','季风旋'])
  for(const fields of [{same:false},{move:'roar'},{move:null},{kind:'healer',move:null}]) {
    assert.equal(await planner.order({...pair,team:{...team,...fields}}),1)
  }
  assert.equal(requests.length,6)
  assert.equal(requests[2].data.双宠配合.同一目标,false)
  assert.equal(requests.at(-1).data.双宠配合.同伴出招或待发,null)
  for(const tactic of [null,0,1,2]) {
    const view={...pair,stage:2,team:{...team,tactic}}
    assert.deepEqual(await post(api,view,{},'/api/pet/order'),[200,'{"choice":1}'])
    assert.equal(await planner.order(view),1)
  }
  assert.equal(requests.length,10)
  assert.deepEqual(requests.slice(-4).map(r=>r.data.双宠配合.队友战术),[null,'守绳','集火','支援'])
  assert.deepEqual(await post(api,{...pair,team:{...team,tactic:0}},{},'/api/pet/order'),[200,'{"choice":1}'])
  assert.equal(requests.at(-1).data.双宠配合.队友战术,'牵制')
  assert.doesNotMatch(requests.at(-1).task,/守绳/)
})

test('双宠只接受不同种类及其合法招式，拒绝伪造战术、原始坐标或非完整摘要',async()=>{
  let calls=0
  const planner=petPlanner(model,async()=>{calls++;return answer('{"choice":1}')})
  const api=petMiddleware(planner)
  const team={kind:'pendekar',move:'claw',same:false,tactic:null}
  const invalid=[{kind:'ranger',move:'dive'},{kind:'toString',move:null},{kind:'other'},{move:'ram'},
    {move:['claw']},{move:'constructor'},{same:0},{tactic:3},{x:3},{prompt:'foo'}]
  const missing=Object.keys(team).map(key=>{
    const fields={...team}
    delete fields[key]
    return fields
  })
  for(const payload of [
    ...[null,{},...missing,...invalid.map(fields=>({...team,...fields}))].map(team=>({...telemetry,team})),
    ...[-1,3,1.2,true,'1'].map(tactic=>({...telemetry,stage:2,team:{...team,tactic}})),
  ]) {
    assert.deepEqual(await post(api,payload,{},'/api/pet/order'),[400,''])
    assert.equal(await planner.order(payload),undefined)
  }
  assert.equal(calls,0)
})

test('拒绝任意输入、无效宠物和畸形战绩，模型建议不能附加伤害或改冷却',async()=>{
  let requests=0
  const handler=petMiddleware(petPlanner(model,async()=>{
    requests++
    return answer('{"choice":0,"damage":999,"cooldown":0}')
  }))
  const order=payload=>post(handler,payload,{},'/api/pet/order')
  for(const fields of [{kind:'healer'},{kind:'toString'},{stage:3},{prompt:'extra'},{side:-1},{ward:1},
    {strikes:3.1},{threats:100},{walk:'2'},{history:[0,1,0,0,0,0]},{history:[2,1,0,0,0]}]) {
    assert.equal((await order({...telemetry,...fields}))[0],400)
  }
  assert.equal(requests,0)
  assert.deepEqual(await order(telemetry),[200,'{"choice":0}'])
  assert.equal(requests,1)
})

const bossView={stage:1,job:'ranger',gap:3,travel:7,dodges:2,hits:8,attacks:4,hurt:1,history:[8,2,4,3,2,2]}
const allyView={stage:2,job:'healer',mate:'ranger',hp:100,allyHp:42,gap:6,mateGap:4,ropeCd:2,hits:3,hurt:1,
  slips:1,sand:false,weak:false,rage:true,targeted:true,move:'return'}
const allyPath='/api/ally/order'
test('最长合法摘要均可传送，双宠、双鬼和 AI 队友支持各关战术摘要',async()=>{
  const planner=petPlanner(model,async()=>answer('{"choice":0}'))
  const api=petMiddleware(planner)
  const job='pendekar',history=Array(6).fill(99)
  const pets={stage:2,job,kind:job,walk:99,chase:99,side:99,near:99,far:99,strikes:99,threats:99,hurt:99,
    dodges:99,ward:false,weak:false,history,team:{kind:'ranger',move:'feathers',same:false,tactic:null}}
  const base={job,gap:99,travel:99,dodges:99,hits:99,attacks:99,hurt:99,history}
  const oil={...base,stage:2,side:99,approach:99,slips:99,sand:false,oily:false,rage:false}
  const head={...base,stage:3,cycle:99,bodyGap:99,lampGap:99,rage:false,planning:false}
  const haunt={...head,pairGap:99,recent:['thread','walker']}
  const villagePets={...pets,stage:3,stiltRole:'strike'}
  const lakePets={...pets,stage:4}
  const dragon={...base,stage:4,cycle:3,broken:12,pairGap:20,casts:99,rage:true,radius:10,heals:99,petHits:99,
    partner:job,partnerGap:21,partnerDodges:99,recent:['mirror','vortex']}
  const lakeAlly={stage:4,job,mate:job,hp:100,allyHp:100,gap:99,mateGap:99,hits:99,hurt:99,
    cycle:3,broken:12,weak:false,rage:true,targeted:false,phase:'rage'}
  const companion={stage:3,job,mate:job,hp:100,allyHp:100,gap:99,mateGap:99,hits:99,hurt:99,
    cycle:99,lampGap:99,weak:false,rage:false,targeted:false,phase:'exposed'}
  const rescuer={...companion,phase:'hunt',move:'thread',aimed:false,lit:false}
  const toyol={...base,stage:1,phase:2,misses:99,retreats:99,intercepts:99}
  const twins={...toyol,team:{self:1,playerGap:21.9,allyAction:'windup',allyMove:'pounce',allyNext:'pounce'}}
  const market={stage:1,job,mate:job,hp:100,allyHp:100,gap:99,mateGap:99,hits:99,hurt:99,
    twin:false,weak:false,rage:false,targeted:false,move:'pounce'}
  const ally={stage:2,job,mate:job,hp:100,allyHp:100,gap:99,mateGap:99,ropeCd:99,hits:99,hurt:99,slips:99,
    sand:false,weak:false,rage:false,targeted:false,move:'return'}
  assert.ok(Buffer.byteLength(JSON.stringify(pets))>256)
  assert.equal(await planner.boss(twins),0)
  for(const [path,payload] of [['/api/pet/order',pets],['/api/boss/order',oil],['/api/boss/order',toyol],[allyPath,ally],
    ['/api/boss/order',twins],[allyPath,market],
    ['/api/pet/order',villagePets],['/api/boss/order',head],[allyPath,companion],
    ['/api/boss/order',haunt],[allyPath,rescuer],
    ['/api/pet/order',lakePets],['/api/boss/order',dragon],[allyPath,lakeAlly]]) {
    const size=Buffer.byteLength(JSON.stringify(payload))
    assert.deepEqual(await post(api,payload,{'content-length':String(size)},path),[200,'{"choice":0}'])
    const limit=path==='/api/pet/order' || path==='/api/boss/order' ? 320 : 256
    assert.deepEqual(await post(api,payload,{'content-length':String(limit+1)},path),[413,''])
    assert.deepEqual(await post(api,{...payload,extra:'x'.repeat(limit)}, {},path),[413,''])
  }
})

test('飞头降起手、队友应对和近期招式分别校验，新的战况不能命中旧缓存',async()=>{
  const prompts=[]
  const planner=petPlanner(model,async(_,req)=>{
    const messages=JSON.parse(req.body).messages
    prompts.push({system:messages[0].content,...JSON.parse(messages[1].content)})
    return answer('{"choice":1}')
  })
  const api=petMiddleware(planner)
  const head={...bossView,stage:3,cycle:2,bodyGap:5,lampGap:2,rage:false,planning:false,pairGap:8,recent:['gaze','night']}
  const companion={stage:3,job:'healer',mate:'ranger',hp:94,allyHp:36,gap:4,mateGap:8,hits:1,hurt:2,
    cycle:2,lampGap:3,weak:false,rage:false,targeted:false,phase:'hunt',move:'thread',aimed:false,lit:false}
  for(const change of [{},{},{pairGap:5},{recent:['wisps','leech']}])assert.equal(await planner.boss({...head,...change}),1)
  assert.equal(prompts.length,3)
  assert.deepEqual(prompts[0].choices.map(c=>c.招式),['血丝缠绕','摄魂凝视','鬼火追魂'])
  assert.deepEqual(prompts[0].近期招式,['摄魂凝视','百鬼夜行'])
  assert.equal(prompts[1].两人间距米,5)
  assert.doesNotMatch(prompts[0].system,/重砸|噬灵环|爪击/)
  for(const change of [{},{},{move:'ritual'},{aimed:true},{lit:true}])assert.equal(await planner.ally({...companion,...change}),1)
  assert.equal(prompts.length,7)
  assert.equal(prompts[3].当前招式,'血丝缠绕')
  assert.equal(prompts[4].当前招式,'血祭重生')
  assert.equal(prompts[5].自己是目标,true)
  assert.equal(prompts[6].引魂灯已点亮,true)
  for(const change of [{recent:['slam']},{recent:['gaze','night','thread']},{recent:[['walker']]},
    {pairGap:-1},{pairGap:24},{pairGap:undefined},{recent:undefined}])
    assert.deepEqual(await post(api,{...head,...change},{},'/api/boss/order'),[400,''])
  for(const change of [{move:'claws'},{move:'toString'},{move:['thread']},{aimed:1},{lit:undefined},
    {move:'idle',aimed:true},{phase:'return'}])
    assert.deepEqual(await post(api,{...companion,...change},{},allyPath),[400,''])
  assert.equal(prompts.length,7)
})

function reply(usage,content='{"choice":0}',finish_reason='stop',status=200) {
  return Response.json({usage,choices:[{finish_reason,message:{content}}]},{status})
}
async function metered(handler,path,data) {
  const headers={}
  const [status,body]=await post(handler,data,{},path,headers)
  return [status,body,JSON.parse(headers['X-Agent-Usage'])]
}

test('四种请求仅返回当前请求的用量字段，支持两套模型格式，数字缺失时不估算',async()=>{
  for(const [usage,expected] of [
    [{prompt_tokens:32,completion_tokens:8,total_tokens:40},{input:32,output:8,total:40}],
    [{input_tokens:7,output_tokens:0},{input:7,output:0,total:7}],
    [{input_tokens:15,output_tokens:2,total_tokens:19},{input:15,output:2,total:19}],
    [{total_tokens:98},{total:98}],
    [{input_tokens:3},{input:3}],
    [{prompt_tokens:-1,output_tokens:.5,total_tokens:'999',debug:'private'},{}],
    [undefined,{}],
  ]) {
    const api=petMiddleware(petPlanner(model,async()=>reply(usage)))
    for(const [path,body] of [['/api/pet',input],['/api/pet/order',telemetry],['/api/boss/order',bossView],[allyPath,allyView]]) {
      assert.deepEqual(await metered(api,path,body),[200,'{"choice":0}',{source:'model',...expected}])
      assert.deepEqual(await metered(api,path,body),[200,'{"choice":0}',{source:'cache'}])
    }
  }
})

test('模型截断或建议不可用仍记录实际 token，未配置和异常用独立来源，204 无原文',async()=>{
  const usage={input_tokens:7,output_tokens:12,total_tokens:19}
  for(const response of [
    reply(usage,'{"choice":0}','length'),reply(usage,'{"choice":7}'),reply(usage,'sensitive'),
    reply(usage,'{"choice":1}','stop',503),Response.json({usage}),
  ]) {
    const api=petMiddleware(petPlanner(model,async()=>response))
    assert.deepEqual(await metered(api,'/api/boss/order',bossView),
      [204,'',{source:'error',input:7,output:12,total:19}])
    assert.deepEqual(await metered(api,'/api/boss/order',bossView),[204,'',{source:'cache'}])
  }
  const offline=petMiddleware(petPlanner())
  assert.deepEqual(await metered(offline,'/api/pet',input),[204,'',{source:'off'}])
  const broken=petMiddleware(petPlanner(model,async()=>{throw Error('private')}))
  assert.deepEqual(await metered(broken,'/api/pet/order',telemetry),[204,'',{source:'error'}])
})

test('同一摘要的并发请求仅第一位上报真实用量，首个调用方退出不影响其他请求',async()=>{
  let resolve,calls=0
  const pending=new Promise(r=>{resolve=r})
  const planner=petPlanner(model,async()=>{calls++;return pending})
  const controller=new AbortController()
  const receipts=[]
  const first=planner.boss(bossView,controller.signal,item=>receipts.push(item))
  const second=planner.boss({...bossView},undefined,item=>receipts.push(item))
  controller.abort()
  resolve(reply({total_tokens:41},'{"choice":2}'))
  assert.deepEqual(await Promise.all([first,second]),[undefined,2])
  assert.equal(calls,1)
  assert.deepEqual(receipts,[{source:'model',total:41},{source:'cache'}])
})

test('Boss 连招使用每关固定的三选一，禁止客户端指定招式、职业或修改战绩结构',async()=>{
  const prompts=[]
  const planner=petPlanner(model,async (_,req)=>{
    const text=JSON.parse(req.body).messages[1].content
    prompts.push(JSON.parse(text))
    return reply({total_tokens:37},'{"choice":1,"damage":999}')
  })
  const api=petMiddleware(planner)
  const order=fields=>post(api,{...bossView,...fields},{},'/api/boss/order')
  for(const fields of [{job:'other'},{stage:3},{stage:'1'},{prompt:'arbitrary'},{choice:0},{kind:'ranger'},
    {gap:100},{travel:'3'},{dodges:-1},{hits:2.3},{attacks:true},{hurt:null},
    {history:[1,2,0,0,0,0]},{history:[1,1,0,0]},{history:[1,1,0,0,0,'0']}]) {
    assert.deepEqual(await order(fields),[400,''])
  }
  assert.equal(prompts.length,0)
  for(const stage of [1,2]) {
    assert.deepEqual(await order({stage}),[200,'{"choice":1}'])
    assert.equal(await planner.boss({...bossView,stage}),1)
  }
  assert.equal(prompts.length,2)
  assert.equal(prompts[0].role,'婆罗洲游侠')
  assert.match(prompts[0].boss,/小鬼/)
  assert.match(prompts[1].boss,/油鬼仔/)
  for(const prompt of prompts) {
    assert.deepEqual(prompt.choices.flatMap(o=>[o.执行,o.命中]),bossView.history)
    assert.ok(prompt.choices.every(o=>o.次序.length===2 && o.次序.every(Boolean)))
    assert.equal(prompt.最近数秒.玩家移动米数,bossView.travel)
    assert.equal(prompt.最近数秒.玩家受击,bossView.hurt)
  }
  await order({travel:3})
  assert.equal(prompts.length,3)
})

test('小鬼阶段与截击摘要影响缓存和选招，拒绝缺项、越界及其他关卡附加字段',async()=>{
  const prompts=[]
  const planner=petPlanner(model,async (_,req)=>{
    prompts.push(JSON.parse(JSON.parse(req.body).messages[1].content))
    return answer('{"choice":2}')
  })
  const api=petMiddleware(planner)
  const order=payload=>post(api,payload,{},'/api/boss/order')
  const current={...bossView,phase:1,misses:4,retreats:2,intercepts:1}
  for(const fields of [{stage:2},{phase:3},{phase:'1'},{phase:undefined},{misses:-1},{retreats:5},
    {intercepts:1.5},{intercepts:100},{retreats:undefined},{ambush:{reason:'retreat'}}]) {
    assert.deepEqual(await order({...current,...fields}),[400,''])
  }
  assert.equal(prompts.length,0)
  assert.deepEqual(await order(bossView),[200,'{"choice":2}'])
  assert.deepEqual(await order(current),[200,'{"choice":2}'])
  assert.equal(await planner.boss(current),2)
  assert.equal(prompts.length,2)
  assert.equal(prompts[0].小鬼状态,undefined)
  assert.deepEqual(prompts[1].小鬼状态,{阶段:'强化',连续落空:4,玩家后撤:2,本局截击:1})
  for(const fields of [{phase:0},{phase:2},{misses:5},{retreats:3},{intercepts:2}]) {
    assert.deepEqual(await order({...current,...fields}),[200,'{"choice":2}'])
  }
  assert.equal(prompts.length,7)
  assert.equal(prompts[2].小鬼状态.阶段,'常态')
  assert.equal(prompts[3].小鬼状态.阶段,'狂暴')
})

test('油鬼仔按走位、地面、狂暴及本局战绩选择原有三套连招，单机和房间共享缓存',async()=>{
  const requests=[]
  const planner=petPlanner(model,async (_,req)=>{
    const messages=JSON.parse(req.body).messages
    requests.push({task:messages[0].content,data:JSON.parse(messages[1].content)})
    return answer('{"choice":2}')
  })
  const api=petMiddleware(planner)
  const order=payload=>post(api,payload,{},'/api/boss/order')
  const old={...bossView,stage:2,history:[3,2,4,0,0,0]}
  const view={...old,side:4,approach:3,slips:1,sand:false,oily:true,rage:false}
  for(const fields of [{stage:1},{side:8},{approach:8},{side:-1},{approach:2.5},{slips:100},
    {slips:'1'},{sand:0},{oily:'yes'},{rage:undefined},{rage:2},{pools:[]},{phase:0},{team:{}}]) {
    assert.deepEqual(await order({...view,...fields}),[400,''])
    assert.equal(await planner.boss({...view,...fields}),undefined)
  }
  assert.equal(requests.length,0)
  assert.deepEqual(await order(old),[200,'{"choice":2}'])
  assert.deepEqual(await order(view),[200,'{"choice":2}'])
  assert.equal(await planner.boss(view),2)
  assert.equal(requests.length,2)
  assert.equal(requests[0].data.油鬼仔状态,undefined)
  const {task,data}=requests[1]
  assert.match(task,/沙地截停/)
  assert.match(task,/横移/)
  assert.deepEqual(data.油鬼仔状态,{阶段:'常态',目标横移米数:4,目标主动靠近米数:3,
    近期被沙地截停:1,场上有沙:false,目标踩油:true})
  assert.deepEqual(data.choices.map(c=>[c.id,c.连招,c.命中率百分比]),[
    [0,'旋刃截击',67],[1,'油浪折返',0],[2,'旋浪封巷',null]])
  for(const fields of [{side:3},{approach:2},{slips:0},{sand:true},{oily:false},{rage:true}]) {
    assert.equal(await planner.boss({...view,...fields}),2)
  }
  assert.equal(requests.length,8)
  assert.equal(requests.at(-1).data.油鬼仔状态.阶段,'狂暴')
  assert.deepEqual(await order({...view,job:'pendekar',gap:99,travel:99,side:99,approach:99,slips:99,
    dodges:99,hits:99,attacks:99,hurt:99,history:Array(6).fill(99),oily:false}),[200,'{"choice":2}'])
  assert.deepEqual(await metered(petMiddleware(petPlanner()),'/api/boss/order',view),[204,'',{source:'off'}])
})

test('双鬼通过 HTTP 只接收夜市白名单摘要，间距与同伴意图参与缓存',async()=>{
  const requests=[]
  const planner=petPlanner(model,async (_,req)=>{
    const messages=JSON.parse(req.body).messages
    requests.push({task:messages[0].content,data:JSON.parse(messages[1].content)})
    return answer('{"choice":1}')
  })
  const team={self:0,playerGap:3.2,allyAction:'windup',allyMove:'slam',allyNext:'claws'}
  const base={...bossView,phase:1,misses:0,retreats:0,intercepts:1}
  const order=fields=>planner.boss({...base,team:{...team,...fields}})
  const api=petMiddleware(planner)
  for(const fields of [{self:2},{playerGap:-1},{playerGap:'4'},{playerGap:23},{allyAction:'dead'},
    {allyAction:'stunned'},{allyAction:'guard'},{allyMove:'spin'},{allyNext:'unexpected'},{raw:'prompt'}]) {
    assert.equal(await order(fields),undefined)
    assert.deepEqual(await post(api,{...base,team:{...team,...fields}},{},'/api/boss/order'),[400,''])
  }
  assert.deepEqual(await post(api,{...bossView,team},{},'/api/boss/order'),[400,''])
  assert.deepEqual(await post(api,{...base,stage:2,team},{},'/api/boss/order'),[400,''])
  assert.equal(requests.length,0)
  assert.deepEqual(await post(api,{...base,team},{},'/api/boss/order'),[200,'{"choice":1}'])
  for(const fields of [{},{},{self:1},{playerGap:4.9},{allyMove:'curse'},{allyNext:null}]) {
    assert.equal(await order(fields),1)
  }
  assert.equal(requests.length,5)
  assert.match(requests[0].task,/优先与同伴配合/)
  assert.deepEqual(requests[0].data.双鬼配合,{自己:'金瞳',同伴:'紫瞳',两名玩家间距米:3.2,
    同伴状态:'蓄力',同伴当前招式:'坠影重砸',同伴已排下一招:'裂月爪'})
  assert.equal(requests[1].data.双鬼配合.自己,'紫瞳')
  assert.equal(requests[0].data.choices.length,3)
  assert.equal(await order({allyAction:'guard',allyMove:null}),1)
  assert.equal(requests.at(-1).data.双鬼配合.同伴状态,'正面格挡')
  assert.equal(requests.at(-1).data.双鬼配合.同伴当前招式,null)
  await planner.boss(base)
  assert.equal(requests.at(-1).data.双鬼配合,undefined)
  assert.doesNotMatch(requests.at(-1).task,/双鬼|同伴/)
})

test('夜市 AI 队友按双鬼、独鬼和油鬼仔助战区分战术，不能上送其他关卡机关',async()=>{
  const requests=[]
  const api=petMiddleware(petPlanner(model,async(_,req)=>{
    const messages=JSON.parse(req.body).messages
    requests.push({task:messages[0].content,data:JSON.parse(messages[1].content)})
    return answer('{"choice":0}')
  }))
  const state={stage:1,job:'healer',mate:'ranger',hp:72,allyHp:40,gap:4,mateGap:6,hits:1,hurt:3,
    twin:true,weak:false,rage:false,targeted:true,move:'pounce'}
  const order=fields=>post(api,{...state,...fields},{},allyPath)
  for(const fields of [{},{},{twin:false},{move:'idle'},{move:'blink'},{move:'curse'},{move:'claws'},
    {move:'slam'},{move:'slide',twin:false}])assert.deepEqual(await order(fields),[200,'{"choice":0}'])
  assert.equal(requests.length,8)
  const {task,data}=requests[0]
  assert.match(task,/夜市/)
  assert.doesNotMatch(task,/拉绳|铺沙/)
  assert.deepEqual(data.choices.map(c=>c.战术),['牵制','集火','支援'])
  assert.equal(data.双鬼在场,true)
  assert.equal(requests[1].data.双鬼在场,false)
  assert.match(requests.at(-1).data.当前招式,/油鬼仔/)
  for(const change of [{stage:2},{move:'return'},{move:'slide'},{move:'constructor'},{move:['pounce']},
    {twin:'true'},{twin:undefined},{aid:{}},{sand:true},{prompt:'raw'},{hurt:100}])
    assert.deepEqual(await order(change),[400,''])
  assert.equal(requests.length,8)
})

test('第二关 AI 队友只选战术，分清两人的职业与生命，逐项缓存并合并并发请求',async()=>{
  let now=0
  const requests=[]
  const planner=petPlanner(model,async (_,req)=>{
    const messages=JSON.parse(req.body).messages
    requests.push({task:messages[0].content,data:JSON.parse(messages[1].content)})
    return reply({total_tokens:34},'{"choice":2,"dash":true,"damage":999}')
  },()=>now)
  const api=petMiddleware(planner)
  const first=metered(api,allyPath,allyView)
  const second=metered(api,allyPath,allyView)
  const responses=await Promise.all([first,second])
  assert.deepEqual(responses,[
    [200,'{"choice":2}',{source:'model',total:34}],[200,'{"choice":2}',{source:'cache'}],
  ])
  assert.equal(await planner.ally(Object.fromEntries(Object.entries(allyView).reverse())),2)
  assert.equal(requests.length,1)
  const {task,data}=requests[0]
  assert.match(task,/AI 队友/)
  assert.match(data.enemy,/油鬼仔/)
  assert.equal(data.role,'娘惹药师')
  assert.deepEqual(data.队伍,{真人职业:'婆罗洲游侠',自己生命百分比:100,真人生命百分比:42,
    自己距首领米数:6,自己距真人米数:4})
  assert.deepEqual(data.最近数秒,{真人命中:3,真人受击:1,引滑截停:1})
  assert.deepEqual(data.战况,{铺沙冷却秒:2,场上有沙:false,首领露出破绽:false,首领狂暴:true,
    自己被锁定:true,首领当前招式:'回身反冲'})
  assert.deepEqual(data.choices.map(o=>[o.id,o.战术]),[[0,'守绳'],[1,'集火'],[2,'支援']])
  const changes={job:'pendekar',mate:'bomoh',hp:0,allyHp:100,gap:0,mateGap:99,ropeCd:0,
    hits:0,hurt:0,slips:0,sand:true,weak:true,rage:false,targeted:false,move:'idle'}
  for(const [key,value] of Object.entries(changes))assert.equal(await planner.ally({...allyView,[key]:value}),2)
  assert.equal(requests.length,1+Object.keys(changes).length)
  assert.equal(requests.at(-1).data.战况.首领当前招式,'未出招')
  for(const move of ['slide','rush','spin','jets']) {
    assert.deepEqual(await post(api,{...allyView,move},{},allyPath),[200,'{"choice":2}'])
    assert.ok(requests.at(-1).data.战况.首领当前招式)
  }
  now=60001
  assert.deepEqual(await metered(api,allyPath,allyView),[200,'{"choice":2}',{source:'model',total:34}])
})

test('AI 队友拒绝任何缺项、额外字段和关卡不匹配的输入，离线或建议无效时保留本地判断',async()=>{
  let calls=0
  const planner=petPlanner(model,async()=>{calls++;return reply({total_tokens:16},'{"choice":3}')})
  const api=petMiddleware(planner)
  const order=payload=>post(api,payload,{},allyPath)
  const missing=Object.keys(allyView).map(key=>{
    const fields={...allyView}
    delete fields[key]
    return fields
  })
  const invalid=[{stage:1},{stage:'2'},{job:'other'},{mate:'constructor'},{hp:101},{hp:-1},{allyHp:1.5},
    {allyHp:'100'},{gap:100},{mateGap:-1},{ropeCd:.2},{hits:100},{hurt:true},{slips:null},{sand:0},{weak:'no'},
    {rage:1},{targeted:null},{move:'claws'},{move:'toString'},{move:['slide']},{choice:1},{prompt:'extra'},{x:4,z:2}]
  for(const payload of [...missing,...invalid.map(fields=>({...allyView,...fields}))]) {
    assert.deepEqual(await order(payload),[400,''])
    assert.equal(await planner.ally(payload),undefined)
  }
  assert.deepEqual(await post(api,allyView,{origin:'https://other.example'},allyPath),[403,''])
  assert.equal(await planner.ally(allyView,AbortSignal.abort()),undefined)
  assert.equal(calls,0)
  assert.deepEqual(await metered(api,allyPath,allyView),[204,'',{source:'error',total:16}])
  assert.deepEqual(await metered(api,allyPath,allyView),[204,'',{source:'cache'}])
  assert.equal(calls,1)
  assert.deepEqual(await metered(petMiddleware(petPlanner()),allyPath,allyView),[204,'',{source:'off'}])
  const broken=petMiddleware(petPlanner(model,async()=>{throw Error('private')}))
  assert.deepEqual(await metered(broken,allyPath,allyView),[204,'',{source:'error'}])
})

test('各类 Agent 共用并发预算，满载时合并相同请求，超额不计用量，成功与异常均释放名额',async()=>{
  const requests=[]
  const planner=petPlanner(model,()=>{
    const pending=Promise.withResolvers()
    requests.push(pending)
    return pending.promise
  })
  const pursuit={stage:1,job:'ranger',decision:'call',toyolHp:60,hp:80,allyHp:null,
    gap:3,playerGap:0,wounds:0,hurt:5,move:'idle'}
  const pending=[planner(input),planner.order(telemetry),planner.boss(bossView),planner.pursuit(pursuit)]
  for(let i=pending.length;i<AGENT_CONFIG.maxConcurrent;i++)pending.push(planner.ally({...allyView,hits:i}))
  assert.equal(requests.length,AGENT_CONFIG.maxConcurrent)
  const api=petMiddleware(planner)
  const duplicate=planner(input)
  assert.deepEqual(await metered(api,allyPath,allyView),[204,'',{source:'limit'}])
  requests[0].resolve(answer('{"choice":0}'))
  assert.deepEqual(await Promise.all([pending[0],duplicate]),[0,0])
  const retry=planner.ally(allyView)
  assert.equal(requests.length,AGENT_CONFIG.maxConcurrent+1)
  requests[1].reject(Error('offline'))
  assert.equal(await pending[1],undefined)
  const again=planner.boss({...bossView,dodges:12})
  assert.equal(requests.length,AGENT_CONFIG.maxConcurrent+2)
  for(const request of requests.slice(2))request.resolve(answer('{"choice":1}'))
  assert.ok((await Promise.all([...pending.slice(2),retry,again])).every(choice=>choice===1))
})
