import assert from 'node:assert/strict'
import test from 'node:test'
import {agentUsage,carryUsage,metered,recordUsage,usageSummary} from '../src/game/agentUsage.ts'
import {bossUsageLine,createRecap} from '../src/ui/recap.ts'

test('首领决策尝试包含缓存、限流、停用和无回执，只有已知调用与用量计入原有总数',()=>{
  const meter=agentUsage(),part=meter.boss
  for(const source of ['cache','limit','off'])recordUsage(part,{source,total:999,costMicros:999})
  recordUsage(part,{source:'error'})
  assert.equal(bossUsageLine(part,false),
    '首领决策尝试 4 次　模型调用 0 次　缓存命中 1 次　限流 1 次　模型停用 1 次　无模型回执 1 次')
  assert.equal(part.costMicros,undefined)
  recordUsage(part,{source:'model',input:10,output:2,costMicros:18})
  recordUsage(part,{source:'error',input:4,output:3,costMicros:16})
  recordUsage(part,{source:'model'})
  assert.match(bossUsageLine(part,true),
    /尝试 7 次（含跨关）.*模型调用 3 次（其中无有效建议 1 次，未返回用量 1 次）/)
  assert.equal(part.costMicros,34)
  assert.deepEqual(usageSummary(meter),{
    total:'≥19',input:'≥14',output:'≥5',pending:0,calls:3,cache:1,unknown:true,partial:true,
  })
  assert.equal(bossUsageLine({...part,decisions:undefined},false),'')
})

test('跨关只将仍未收到回执的请求记作无回执，已收响应头不重复计数，旧回复不影响再战',async()=>{
  const first=agentUsage(),gate=Promise.withResolvers()
  const ask=metered(()=>first.boss,async(early,signal,report)=>{
    if(early)report({source:'model',total:10})
    await gate.promise
    report({source:'model',total:20})
    return 1
  })
  const calls=[ask(true),ask(false)]
  assert.equal(bossUsageLine(first.boss,true),'首领决策尝试 2 次（含跨关）　模型调用 1 次　等待回执 1 次')
  const entry=carryUsage(first)
  const retry=structuredClone(entry)
  recordUsage(retry.boss,{source:'cache'})
  gate.resolve()
  await Promise.all(calls)
  assert.equal(first.boss.total,30)
  assert.equal(entry.boss.total,10)
  assert.equal(bossUsageLine(entry.boss,true),'首领决策尝试 2 次（含跨关）　模型调用 1 次　无模型回执 1 次')
  assert.equal(bossUsageLine(retry.boss,true),'首领决策尝试 3 次（含跨关）　模型调用 1 次　缓存命中 1 次　无模型回执 1 次')
  assert.equal(bossUsageLine(agentUsage().boss,false),'首领决策尝试 0 次　模型调用 0 次')
})

test('双人联战在详细用量里展示首领尝试次数，默认概览仍只显示模型调用',()=>{
  const nodes=new Map()
  const root={
    ownerDocument:{createElement:()=>({})},
    querySelector(id) {
      if(!nodes.has(id))nodes.set(id,{querySelector:()=>({}),append(child){this.line=child.textContent}})
      return nodes.get(id)
    },
  }
  const recap=createRecap(root,1)
  const meter=agentUsage()
  recordUsage(meter.boss,{source:'model',total:21})
  recordUsage(meter.boss,{source:'cache'})
  recordUsage(meter.boss,{source:'limit'})
  recap.refresh({player:{},pursuit:{},alley:{}},meter)
  assert.equal(nodes.get('#recap-calls').textContent,'调用　首领 1　灵宠 0　提示 0')
  assert.equal(nodes.get('#recap-usage').textContent,'首领 21 tokens')
  assert.equal(nodes.get('#recap-usage').line,
    '全房联战累计　首领决策尝试 3 次（含跨关）　模型调用 1 次　缓存命中 1 次　限流 1 次')
})
