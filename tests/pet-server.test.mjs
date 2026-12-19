import assert from 'node:assert/strict'
import test from 'node:test'
import {Readable} from 'node:stream'
import {petMiddleware,petPlanner,readPetModel} from '../server/pet.mjs'

const model={endpoint:'https://example.invalid/v1/chat/completions',key:'test-only',model:'test'}
const input={stage:1,job:'ranger',situation:'ward'}
const answer=(content)=>Response.json({choices:[{message:{content}}]})
const server='localhost:5173'

async function post(handler,data,options={}) {
  const req=Readable.from([Buffer.from(JSON.stringify(data))])
  req.url='/api/pet'
  req.method='POST'
  req.socket={remoteAddress:'127.0.0.1'}
  req.headers={origin:'http://'+server,host:server,'content-type':'application/json',...options}
  const res={statusCode:200,body:'',setHeader(){},end(text){this.body=text??''}}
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

test('网关并发最多四个，一小时最多32次，失败后一分钟内避免重试',async()=>{
  let clock=0,calls=0
  const plan=petPlanner(model,async()=>{calls++;throw Error('offline')},()=>clock)
  const contexts=['healer','ranger','bomoh','pendekar'].map(job=>({...input,job,situation:'engage'}))
  for(let i=0;i<9;i++){
    await Promise.all([...contexts,{...input,situation:'rage'}].map(plan))
    await plan(contexts[0])
    assert.equal(calls,Math.min((i+1)*4,32))
    clock+=60001
  }
  clock=3601000
  await plan(input)
  assert.equal(calls,33)
})
