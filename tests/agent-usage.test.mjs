import {test} from 'node:test'
import assert from 'node:assert/strict'
import {agentUsage, metered, recordUsage, requestChoice, usageSummary} from '../src/game/agentUsage.ts'

test('合并灵宠、提示与首领的实际调用，缓存、限流、关闭不重复累计',()=>{
  const meter=agentUsage()
  recordUsage(meter.pet,{source:'model',input:7,output:3})
  recordUsage(meter.boss,{source:'error',input:11,output:0,total:11})
  recordUsage(meter.hint,{source:'model',input:2,output:1,total:3})
  for(const source of ['cache','off','limit'])recordUsage(meter.hint,{source,total:999})
  assert.deepEqual(usageSummary(meter),{
    total:'24',input:'20',output:'4',pending:0,calls:3,cache:1,unknown:false,partial:false,
  })
  assert.equal(meter.hint.last,'limit')
  assert.equal(meter.pet.last,'model')
  assert.equal(meter.boss.last,'error')
})

test('已知总数不反推明细，缺失和非法用量显示未知或下限',()=>{
  const meter=agentUsage()
  recordUsage(meter.pet,{source:'model',total:9})
  assert.deepEqual(usageSummary(meter),{
    total:'9',input:'—',output:'—',pending:0,calls:1,cache:0,unknown:false,partial:true,
  })
  recordUsage(meter.hint,{source:'model',input:6,output:2,total:8})
  recordUsage(meter.boss,{source:'model',input:-3,output:1.5,total:'500'})
  assert.deepEqual(usageSummary(meter),{
    total:'≥17',input:'≥6',output:'≥2',pending:0,calls:3,cache:0,unknown:true,partial:true,
  })
})

test('重试时并发请求各自保留原计量表，每次最多接受一张回执，迟到的回执不刷新新局',async()=>{
  const previous=agentUsage()
  let current=previous
  const updates=[]
  const wait=Promise.withResolvers()
  const choose=metered(()=>current.boss,async (input,signal,report)=>{
    if(input===1)await wait.promise
    report({source:'model',total:input})
    report({source:'model',total:999})
    return 0
  },()=>updates.push([current.boss.pending,current.boss.total]))
  const first=choose(1)
  const second=choose(2)
  assert.equal(usageSummary(previous).pending,2)
  assert.equal(await second,0)
  assert.equal(previous.boss.pending,1)
  current=agentUsage()
  await choose(4)
  wait.resolve()
  await first
  assert.equal(previous.boss.total,3)
  assert.equal(previous.boss.pending,0)
  assert.equal(current.boss.total,4)
  assert.equal(current.boss.calls,1)
  assert.deepEqual(updates,[[1,0],[2,0],[1,2],[1,0],[0,4]])
})

test('模型无回执或网络报错时保留选招或异常，结束等待，标明用量未知',async()=>{
  const meter=agentUsage()
  const missing=metered(()=>meter.hint,async()=>1)
  const failing=metered(()=>meter.pet,async()=>{throw Error('offline')})
  assert.equal(await missing(),1)
  await assert.rejects(failing(),/offline/)
  assert.equal(meter.hint.last,'model')
  assert.equal(meter.pet.last,'error')
  assert.deepEqual(usageSummary(meter),{
    total:'—',input:'—',output:'—',pending:0,calls:1,cache:0,unknown:true,partial:true,
  })
})

test('浏览器读取 204 与正常响应的用量头，损坏的回执不阻断选招，离线页面不请求',async t=>{
  const location={protocol:'https:'}
  globalThis.location=location
  t.after(()=>{delete globalThis.location})
  const results=[
    new Response(null,{status:204,headers:{'X-Agent-Usage':'{"source":"error","total":21}'}}),
    Response.json({choice:0},{headers:{'X-Agent-Usage':'{"source":"model","input":8,"output":2}'}}),
    Response.json({choice:2},{headers:{'X-Agent-Usage':'invalid'}}),
  ]
  const fetch=t.mock.method(globalThis,'fetch',async()=>results.shift())
  const meter=agentUsage()
  const call=metered(()=>meter.boss,requestChoice('/api/boss/order'))
  const input={stage:1},signal=new AbortController().signal
  assert.equal(await call(input,signal),undefined)
  assert.equal(meter.boss.last,'error')
  assert.equal(meter.boss.total,21)
  assert.equal(await call(input,signal),0)
  assert.equal(usageSummary(meter).total,'31')
  assert.equal(await call(input,signal),2)
  assert.equal(usageSummary(meter).total,'≥31')
  location.protocol='file:'
  assert.equal(await call(input,signal),undefined)
  assert.equal(meter.boss.last,'off')
  assert.equal(fetch.mock.callCount(),3)
  const [path,options]=fetch.mock.calls[0].arguments
  assert.equal(path,'/api/boss/order')
  assert.equal(options.signal,signal)
  assert.equal(options.method,'POST')
  assert.deepEqual(JSON.parse(options.body),input)
})
