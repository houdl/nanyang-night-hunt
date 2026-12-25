import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { spawnSync } from 'node:child_process'
import { test } from 'node:test'
import { budgetStatus, dailyBudget, reservationMicros } from '../server/modelBudget.mjs'
import { petMiddleware, servicePlanner } from '../server/pet.mjs'

const model='MiniMax-M3.1-Flash'
const day=Date.parse('2026-12-25T23:59:59.999+08:00')
const hint={stage:1,job:'ranger',situation:'ward'}
const boss={stage:1,job:'ranger',gap:3,travel:7,dodges:2,hits:8,attacks:4,hurt:1,history:[8,2,4,3,2,2]}
const order={stage:1,job:'ranger',kind:'ranger',walk:4,chase:7,near:4,far:2,side:3,
  strikes:3,threats:1,hurt:0,dodges:1,ward:true,weak:false,history:[5,4,3,2,2,2]}
const ally={stage:2,job:'healer',mate:'ranger',hp:100,allyHp:42,gap:6,mateGap:4,ropeCd:2,hits:3,hurt:1,
  slips:1,sand:false,weak:false,rage:true,targeted:true,move:'return'}
const pursuit={stage:1,job:'ranger',decision:'call',toyolHp:60,hp:80,allyHp:null,
  gap:3,playerGap:0,wounds:0,hurt:5,move:'idle'}
const review={stage:1,job:'pendekar',won:false,seconds:56,remaining:20,damage:375,pet:46,evades:4,guards:0,
  taken:100,hits:6,assists:0,petCasts:7,petOrders:1,petUsed:1,lethal:'steal',frequent:'curse',
  frequentHits:3,choices:['lethal','frequent','pet']}
const answer=(usage,content='{"choice":1}',status=200)=>Response.json({usage,choices:[{message:{content}}]},{status})

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'night-budget-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  const dir=join(root,'data')
  const env={MODEL_NAME:model,MODEL_API_KEY:'mock',MODEL_BASE_URL:'https://example.invalid',NIGHT_HUNT_BUDGET_DIR:dir}
  const planner=(send,clock=()=>day)=>servicePlanner(env,undefined,send,clock)
  return {env,dir,planner,status:(now=day)=>budgetStatus(dir,now)}
}

test('全站 10 元在六类请求间共享，重建服务不清零，耗尽后缓存仍可用，次日零点恢复',async t=>{
  const {planner,status}=fixture(t)
  let now=day,calls=0
  const send=async()=>{calls++;return answer({prompt_tokens:calls===1?9_999_960:100,completion_tokens:10})}
  const plan=planner(send,()=>now)
  assert.equal(await plan(hint),1)
  const spent=status()
  assert.equal(spent.limit,10_000_000)
  assert.equal(spent.day,'2026-12-25')
  assert.equal(spent.confirmed,10_000_000)
  assert.equal(spent.remaining,0)
  assert.equal(await plan(hint),1)
  const second=planner(send,()=>now)
  for(const [ask,body] of [[second,hint],[second.boss,boss],[second.review,review],[second.order,order],
    [second.ally,ally],[second.pursuit,pursuit]]) {
    let receipt
    assert.equal(await ask(body,undefined,r=>{receipt=r}),undefined)
    assert.deepEqual(receipt,{source:'limit'})
  }
  assert.equal(calls,1)
  now++
  assert.equal(await second.boss(boss),1)
  assert.equal(status(now).day,'2026-12-26')
  assert.equal(status(now).micros,140)
  assert.equal(status().remaining,0)
})

test('并发先占最后一笔，多实例不能超订，合并和调用方离场只结算一次，跨日回执退回原日期',async t=>{
  const {dir,planner,status}=fixture(t)
  let probe
  await planner(async(_,req)=>{
    probe=reservationMicros(req.body)
    return answer({input_tokens:1,output_tokens:1})
  })(hint)
  // 预扣前模拟当日已有账单，保留刚好一次提示的额度。
  const existing=10_000_000-probe
  dailyBudget(dir)(model,'{}',day)({input:existing-5,output:0,total:existing-5})
  assert.equal(status().remaining,probe)
  const pending=Promise.withResolvers()
  let now=day,calls=0
  const start=()=>planner(()=>{calls++;return pending.promise},()=>now)
  const plan=start(),other=start(),controller=new AbortController()
  const first=plan(hint,controller.signal)
  const duplicate=plan(hint)
  assert.equal(status().remaining,0)
  assert.equal(status().confirmed,existing)
  assert.equal(await other(hint),undefined)
  controller.abort()
  now++
  assert.equal(await planner(async()=>answer({input_tokens:40,output_tokens:5}),()=>now)(hint),1)
  pending.resolve(answer({input_tokens:80,output_tokens:5}))
  assert.deepEqual(await Promise.all([first,duplicate]),[undefined,1])
  assert.equal(calls,1)
  assert.equal(status().micros,existing+100)
  assert.equal(status().confirmed,existing+100)
  assert.equal(status(now).micros,60)
})

test('缺失、单边、矛盾回执和网络异常保留预扣，网关错误与无效选招仍按完整用量结算',async t=>{
  const {planner,status}=fixture(t)
  let held=0
  for(const result of [undefined,answer(),answer({prompt_tokens:5}),answer({total_tokens:7}),
    answer({input_tokens:32,output_tokens:4,total_tokens:28})]) {
    const plan=planner(async(_,req)=>{
      held+=reservationMicros(req.body)
      if(!result)throw Error('offline')
      return result
    })
    await plan(hint)
    assert.equal(status().micros,held)
    assert.equal(status().confirmed,0)
  }
  for(const code of [200,503]) {
    const plan=planner(async()=>answer({prompt_tokens:60,completion_tokens:10},'invalid',code))
    assert.equal(await plan(hint),undefined)
  }
  assert.equal(status().micros,held+200)
  assert.equal(status().confirmed,200)
})

test('停用时不建库，未知价格、账本路径不可写或文件损坏时拒绝付费请求，接口不泄露账本',async t=>{
  const {env,dir,planner,status}=fixture(t)
  let calls=0
  const send=async()=>{calls++;return answer()}
  const call=async plan=>{
    const req=Readable.from([Buffer.from(JSON.stringify(hint))])
    Object.assign(req,{url:'/api/pet',method:'POST',headers:{origin:'http://localhost',host:'localhost','content-type':'application/json'},socket:{}})
    const res={setHeader(k,v){this[k]=v},end(body){this.body=body}}
    await petMiddleware(plan)(req,res,()=>assert.fail('unhandled'))
    assert.equal(res.statusCode,204)
    assert.equal(res.body,undefined)
    return JSON.parse(res['X-Agent-Usage'])
  }
  for(const [name,source] of [['','off'],['unknown','limit']]) {
    const plan=servicePlanner({...env,MODEL_NAME:name},undefined,send)
    assert.deepEqual(await call(plan),{source})
  }
  const file=status().file
  assert.equal(existsSync(dir),false)
  writeFileSync(dir,'not a directory')
  assert.deepEqual(await call(planner(send)),{source:'limit'})
  rmSync(dir)
  dailyBudget(dir)(model,'{}',day)
  writeFileSync(file,'invalid database')
  assert.deepEqual(await call(planner(send)),{source:'limit'})
  assert.equal(calls,0)
})

test('服务器本机命令只读查询账本，单列已知费用、预留和剩余额度',t=>{
  const {dir}=fixture(t)
  const now=Date.now()
  const inspect=()=>spawnSync(process.execPath,['--experimental-strip-types','server/budget-status.mjs'],
    {encoding:'utf8',env:{NIGHT_HUNT_BUDGET_DIR:dir}})
  assert.match(inspect().stdout,/剩余 ¥10\.000000/)
  assert.equal(existsSync(dir),false)
  const reserve=dailyBudget(dir)
  const settle=reserve(model,'{}',now)
  settle({input:1000,output:250,total:1250})
  settle({input:1,output:0,total:1})
  reserve(model,'{}',now)
  const check=inspect()
  assert.equal(check.status,0)
  assert.match(check.stdout,/完整回执估算 ¥0\.002000/)
  assert.match(check.stdout,/预留 ¥0\.004610/)
  assert.match(check.stdout,/剩余 ¥9\.993390/)
})
