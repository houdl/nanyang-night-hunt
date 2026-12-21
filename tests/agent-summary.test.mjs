import {test} from 'node:test'
import assert from 'node:assert/strict'
import {petPlanner} from '../server/pet.mjs'
import {agentUsage,carryUsage,metered,recordUsage} from '../src/game/agentUsage.ts'
import {agentSummary} from '../src/game/agentSummary.ts'

const input={stage:1,job:'ranger',situation:'ward'}
function planner(usage,model='MiniMax-M3.1-Flash',content='{"choice":1}') {
  return petPlanner({model,key:'test',endpoint:'https://example.invalid'},async()=>
    Response.json({usage,choices:[{message:{content}}]}))
}

test('按公开输入输出单价合计，缓存复用不重复收费，回执不含模型配置',async()=>{
  const meter=agentUsage(),receipts=[]
  const ask=metered(()=>meter.hint,planner({prompt_tokens:3400,completion_tokens:3173}))
  for(let i=0;i<2;i++)await ask(input,undefined,r=>receipts.push(r))
  assert.deepEqual(receipts,[
    {source:'model',input:3400,output:3173,total:6573,costMicros:16092},
    {source:'cache'},
  ])
  const summary=agentSummary(meter,{})
  assert.equal(summary.cost,'¥0.0161')
  assert.equal(summary.costNote,'按公开价估算')
  assert.equal(summary.total,'6573')
  assert.equal(summary.cache,1)
  assert.equal(summary.calls,1)
  assert.deepEqual(summary.byRole,{pet:0,boss:0,hint:1,ally:0,review:0})
  assert.deepEqual(summary.petOrders,{total:0,used:0,rate:'—'})
})

test('联战继承用量与费用，失败的模型输出有明细也计入，执行率只看本关自己的灵宠指令',async()=>{
  const first=agentUsage()
  await metered(()=>first.boss,planner({input_tokens:1000,output_tokens:250},'minimax-m3.1-flash','invalid'))(input)
  first.hint.pending++
  const meter=carryUsage(first)
  recordUsage(meter.pet,{source:'model',input:100,output:100,costMicros:500})
  recordUsage(meter.ally,{source:'model',input:400,output:25,costMicros:500})
  const summary=agentSummary(meter,{petReviews:[{used:true},{used:false}]})
  assert.equal(summary.cost,'¥0.0030')
  assert.equal(summary.costNote,'仅计已知明细')
  assert.equal(summary.total,'≥1875')
  assert.equal(summary.pending,0)
  assert.deepEqual(summary.byRole,{pet:1,boss:1,hint:0,ally:1,review:0})
  assert.deepEqual(summary.petOrders,{total:2,used:1,rate:'50%'})
})

test('没有明细与等待中的请求不误报零费用，部分用量只计已知项',async()=>{
  const meter=agentUsage()
  for(const source of ['off','limit','cache'])recordUsage(meter.boss,{source,costMicros:999})
  assert.equal(agentSummary(meter,{}).cost,'¥0.0000')
  meter.pet.pending++
  assert.equal(agentSummary(meter,{}).cost,'—')
  meter.pet.pending--
  await metered(()=>meter.pet,planner({total_tokens:35}))(input)
  assert.equal(agentSummary(meter,{}).cost,'—')
  await metered(()=>meter.pet,planner({output_tokens:1}))(input)
  const summary=agentSummary(meter,{})
  assert.equal(summary.cost,'<¥0.0001')
  assert.equal(summary.costNote,'仅计已知明细')
})

test('不假设未知模型的单价，混合费率、非法费用或旧回执不展示误导性的金额',async()=>{
  const meter=agentUsage()
  await metered(()=>meter.hint,planner({input_tokens:300,output_tokens:800},'other'))(input)
  assert.equal(agentSummary(meter,{}).costNote,'未配置价格')
  await metered(()=>meter.hint,planner({input_tokens:300,output_tokens:800}))(input)
  assert.equal(agentSummary(meter,{}).cost,'—')
  for(const costMicros of [undefined,-1,NaN,Infinity]) {
    const old=agentUsage()
    recordUsage(old.pet,{source:'model',input:10,output:10,costMicros})
    assert.equal(agentSummary(old,{}).cost,'—')
  }
})
