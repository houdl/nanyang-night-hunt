import {test} from 'node:test'
import assert from 'node:assert/strict'
import {agentUsage,carryUsage,metered,requestChoice} from '../src/game/agentUsage.ts'

test('浏览器等正文选招完成才更新模型耗时，响应头仍及时记账',async t=>{
  let now=15
  t.mock.method(performance,'now',()=>now)
  const previous=globalThis.location
  globalThis.location={protocol:'https:'}
  t.after(()=>{if(previous)globalThis.location=previous;else delete globalThis.location})
  const meter=agentUsage(),updates=[]
  t.mock.method(globalThis,'fetch',async()=>({
    ok:true,status:200,headers:new Headers({'X-Agent-Usage':'{"source":"model","total":64}'}),
    async json() {
      assert.equal(meter.pet.total,64)
      assert.equal(meter.pet.latencyMs,undefined)
      now=538.7
      return {choice:0}
    },
  }))
  const call=metered(()=>meter.pet,requestChoice('/api/pet/order'),()=>updates.push(meter.pet.latencyMs))
  assert.equal(await call({},new AbortController().signal),0)
  assert.deepEqual(updates,[undefined,524])
  assert.equal(meter.pet.calls,1)
})

test('缓存、限流、停用、错误、取消和不明来源均不覆盖最近一次真实响应耗时',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const meter=agentUsage()
  const call=metered(()=>meter.boss,async(source,signal,report)=>{
    now+=source==='model'?1300:15
    if(source==='throw') {
      report({source:'model'})
      throw Error('broken body')
    }
    if(source!=='missing')report({source:source==='empty'?'model':source})
    return source==='empty'?undefined:1
  })
  await call('model')
  for(const source of ['cache','limit','off','error','missing','empty']) {
    await call(source)
    assert.equal(meter.boss.latencyMs,1300)
  }
  await assert.rejects(call('throw'),/broken body/)
  const controller=new AbortController()
  const late=call('model',controller.signal)
  now+=500
  controller.abort()
  await late
  assert.equal(meter.boss.latencyMs,1300)
})

test('双人并发按各次请求单独计时，跨关与再战隔离上局的耗时',async t=>{
  let now=0
  t.mock.method(performance,'now',()=>now)
  const first=agentUsage()
  let current=first
  const call=metered(()=>current.pet,async(gate,signal,report)=>{
    report({source:'model',total:9})
    await gate
    return 2
  })
  const gate=Promise.withResolvers()
  const slow=call(gate.promise)
  now=30
  const fast=call()
  now=200
  await fast
  await metered(()=>first.pet,async(_,signal,report)=>{
    report({source:'cache'})
    return 1
  })()
  assert.equal(first.pet.latencyMs,170)
  current=carryUsage(first)
  assert.equal(current.pet.latencyMs,undefined)
  assert.equal(current.pet.total,18)
  const retry=structuredClone(current)
  current=retry
  const fresh=call()
  now=550
  await fresh
  now=1200
  gate.resolve()
  await slow
  assert.equal(first.pet.latencyMs,1200)
  assert.equal(retry.pet.latencyMs,350)
})
