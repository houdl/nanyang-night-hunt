import assert from 'node:assert/strict'
import test from 'node:test'
import { Readable } from 'node:stream'
import { petMiddleware, petPlanner } from '../server/pet.mjs'
import { AGENT_CONFIG } from '../src/game/agentConfig.ts'

const model={endpoint:'https://example.invalid/v1/chat/completions',key:'test-key',model:'MiniMax-M3.1-Flash'}
const battle={
  stage:1,job:'pendekar',won:false,seconds:56,remaining:20,damage:375,pet:46,evades:4,guards:0,
  taken:100,hits:6,assists:0,petCasts:7,petOrders:1,petUsed:1,lethal:'steal',frequent:'curse',
  frequentHits:3,choices:['lethal','frequent','pet'],
}
const answer=content=>Response.json({
  usage:{prompt_tokens:100,completion_tokens:10},
  choices:[{message:{content}}],
})

async function post(handler,input,headers={}) {
  const req=Readable.from([Buffer.from(JSON.stringify(input))])
  req.url='/api/review'
  req.method='POST'
  req.headers={origin:'http://localhost',host:'localhost','content-type':'application/json',...headers}
  req.socket={}
  const res={statusCode:200,setHeader(k,v){this[k]=v},end(text){this.body=text}}
  await handler(req,res,()=>assert.fail('复盘请求未处理'))
  return [res.statusCode,res.body,res['X-Agent-Usage'] && JSON.parse(res['X-Agent-Usage'])]
}

test('复盘使用已登记的招式和应对法，只返回候选编号与用量，缓存按事实与候选顺序区分',async()=>{
  const requests=[]
  const api=petMiddleware(petPlanner(model,async(url,init)=>{
    assert.equal(url,model.endpoint)
    assert.ok(init.signal instanceof AbortSignal)
    requests.push(JSON.parse(init.body).messages)
    return answer('{"choice":1,"comment":"捏造的战绩"}')
  }))
  const result=await post(api,battle)
  assert.deepEqual(result,[200,'{"choice":1}',{
    source:'model',model:'MiniMax M3.1 Flash',input:100,output:10,total:110,costMicros:140,
  }])
  const [task,message]=requests[0]
  assert.match(task.content,/战后/)
  const data=JSON.parse(message.content)
  assert.equal(data.role,'马来剑客')
  assert.equal(data.猎人.成功闪避,4)
  assert.equal(data.致命一击.招式,'窃能扑击')
  assert.match(data.最常受击.应对,/内圈/)
  assert.equal(data.该招命中次数,3)
  assert.deepEqual(data.choices.map(c=>c.id),[0,1,2])
  const reversed=Object.fromEntries(Object.entries(battle).reverse())
  assert.deepEqual(await post(api,reversed),[200,'{"choice":1}',{source:'cache',model:'MiniMax M3.1 Flash'}])
  await post(api,{...battle,choices:[...battle.choices].reverse()})
  await post(api,{...battle,damage:370})
  assert.equal(requests.length,3)
})

test('所有关卡支持两选一，越界保留用量并回退，私有模型名不外传',async()=>{
  const win={...battle,won:true,remaining:0,taken:0,hits:0,lethal:null,frequent:null,frequentHits:0,
    choices:['defense','stage']}
  const api=petMiddleware(petPlanner({...model,model:'private'},async(_,init)=>{
    const [task,message]=JSON.parse(init.body).messages
    assert.doesNotMatch(task.content,/"choice":2/)
    return answer(JSON.parse(message.content).enemy.includes('小鬼')?'{"choice":2}':'{"choice":0}')
  }))
  assert.deepEqual(await post(api,win),[204,undefined,{source:'error',input:100,output:10,total:110}])
  for(const stage of [2,3,4]) {
    assert.deepEqual(await post(api,{...win,stage}),
      [200,'{"choice":0}',{source:'model',input:100,output:10,total:110}])
  }
  assert.deepEqual(await post(petMiddleware(petPlanner()),win),[204,undefined,{source:'off'}])
})

test('拦截跨站请求、个人信息、任意文本、无依据的候选和错误计数，不消耗额度',async()=>{
  let calls=0
  const planner=petPlanner(model,async()=>{calls++;return answer('{"choice":1}')})
  const api=petMiddleware(planner)
  assert.equal((await post(api,battle,{origin:'https://other.invalid'}))[0],403)
  assert.equal((await post(api,{...battle,notes:'x'.repeat(513)}))[0],413)
  for(const patch of [
    {name:'player'},{room:'ABCD'},{stage:5},{job:'constructor'},{won:'false'},{damage:undefined},
    {petUsed:2},{petOrders:1.5},{remaining:101},{taken:-1},{seconds:1e6},{guards:'0'},
    {lethal:'constructor'},{lethal:null},{lethal:['steal']},{frequent:'自定义文本'},{frequentHits:7},
    {choices:['defense']},{choices:['pet','pet']},{choices:['lethal','toString']},
    {choices:['pet',['stage']]},{choices:['lethal','pet','offense','partner']},
  ]) {
    const input={...battle,...patch}
    assert.equal((await post(api,input))[0],400)
    assert.equal(await planner.review(input),undefined)
  }
  assert.equal(calls,0)
})

test('战后与战中共用并发上限，合并同一复盘，网关异常时回退并释放名额',async()=>{
  const pending=Promise.withResolvers()
  let calls=0
  const planner=petPlanner(model,()=>{calls++;return pending.promise})
  const jobs=[planner({stage:1,job:'ranger',situation:'ward'})]
  for(let i=1;i<AGENT_CONFIG.maxConcurrent;i++)jobs.push(planner.review({...battle,seconds:i}))
  jobs.push(planner.review({...battle,seconds:1}))
  const api=petMiddleware(planner)
  assert.deepEqual(await post(api,{...battle,seconds:0}),[204,undefined,{source:'limit'}])
  assert.equal(calls,AGENT_CONFIG.maxConcurrent)
  pending.reject(Error('gateway failure'))
  assert.ok((await Promise.all(jobs)).every(value=>value===undefined))
  assert.deepEqual(await post(api,{...battle,seconds:0}),[204,undefined,{source:'error'}])
  assert.equal(calls,AGENT_CONFIG.maxConcurrent+1)
})
