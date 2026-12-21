import assert from 'node:assert/strict'
import test from 'node:test'
import { Readable } from 'node:stream'
import { petMiddleware, petPlanner } from '../server/pet.mjs'

const common={job:'ranger',gap:6,travel:9,dodges:2,hits:5,attacks:3,hurt:1,history:[5,4,3,1,2,0]}
const head={...common,stage:3,cycle:2,bodyGap:5,lampGap:2,rage:false,planning:true,pairGap:8,recent:['gaze','night']}
const dragon={...common,stage:4,cycle:2,broken:1,pairGap:3,casts:2,rage:false,radius:11,heals:1,petHits:2,
  partner:'healer',partnerGap:5,partnerDodges:1,recent:['mirror','wave']}

function setup(choice) {
  const prompts=[]
  const plan=petPlanner({model:'test',key:'test',endpoint:'https://example.invalid'},async(_,req)=>{
    const [system,user]=JSON.parse(req.body).messages
    const data=JSON.parse(user.content)
    prompts.push({task:system.content,...data})
    const id=choice??data.choices.at(-1).id
    return Response.json({choices:[{message:{content:JSON.stringify({choice:id})}}],usage:{total_tokens:27}})
  })
  return {plan,prompts,api:petMiddleware(plan)}
}

async function post(api,data,bytes) {
  const req=Readable.from([Buffer.from(JSON.stringify(data))])
  req.url='/api/boss/order'
  req.method='POST'
  req.socket={remoteAddress:'127.0.0.1'}
  req.headers={origin:'http://localhost',host:'localhost','content-type':'application/json','content-length':bytes}
  const res={statusCode:200,setHeader(k,v){if(k==='X-Agent-Usage')this.usage=JSON.parse(v)},end(body){this.body=body}}
  await api(req,res,()=>assert.fail('unexpected next'))
  return [res.statusCode,res.body,res.usage]
}

test('飞头降和巨龙仅向模型提供可用起手，保留原编号、历史命中和各自缓存',async()=>{
  for(const [data,moves] of [[head,['血丝缠绕','鬼火追魂']],[dragon,['焚湖龙息','深渊漩涡']]]) {
    const {plan,prompts,api}=setup()
    const query={...data,eligible:[0,2]}
    assert.deepEqual(await post(api,query),[200,'{"choice":2}',{source:'model',total:27}])
    assert.deepEqual(prompts[0].choices.map(c=>[c.id,c.招式,c.执行,c.命中]),[[0,moves[0],5,4],[2,moves[1],2,0]])
    assert.doesNotMatch(prompts[0].task,/"choice":1/)
    assert.match(prompts[0].task,/"choice":2/)
    const receipts=[]
    assert.equal(await plan.boss(query,undefined,item=>receipts.push(item)),2)
    assert.deepEqual(receipts,[{source:'cache'}])
    assert.equal(await plan.boss({...data,eligible:[0,1]}),1)
    assert.deepEqual(prompts[1].choices.map(c=>c.id),[0,1])
    assert.doesNotMatch(prompts[1].task,/"choice":2/)
    assert.equal(await plan.boss(data),2)
    assert.deepEqual(prompts[2].choices.map(c=>c.id),[0,1,2])
    assert.equal(await plan.boss({...data,eligible:[0,1,2]}),2)
    assert.equal(prompts.length,4)
  }
})

test('候选外的合法模型编号保留原值和计费回执，由战斗侧判定未执行',async()=>{
  const {api}=setup(1)
  assert.deepEqual(await post(api,{...dragon,eligible:[0,2]}),[200,'{"choice":1}',{source:'model',total:27}])
})

test('只有飞头降能在原后招与新起手之间选择保留轮换，普通选招不能返回 3',async()=>{
  const {plan,prompts}=setup(3)
  const duel={...head,recent:['walker','gaze'],eligible:[2,3]}
  assert.equal(await plan.boss(duel),3)
  assert.deepEqual(prompts[0].choices.map(c=>c.id),[2,3])
  assert.match(prompts[0].choices[1].效果,/百鬼夜行/)
  assert.equal(await plan.boss({...duel,eligible:[0,2]}),undefined)
  for(const data of [{...head,eligible:[2,3]},{...duel,eligible:[1,3]},{...duel,eligible:[0,1,3]},
    {...duel,recent:['night','gaze']},{...dragon,eligible:[2,3]}])assert.equal(await plan.boss(data),undefined)
  assert.equal(prompts.length,2)
})

test('起手候选只允许三四关完整摘要携带，必须是升序且至少提供两个不同选择',async()=>{
  const {plan,api,prompts}=setup()
  for(const data of [head,dragon]) {
    for(const eligible of [null,{},0,'1',[],[0],['0',1],[true,2],[[1],2],[1.5,2],[-1,2],[3],[1,1],[2,0],[0,1,2,3]]) {
      const query={...data,eligible}
      assert.equal(await plan.boss(query),undefined)
      assert.equal((await post(api,query))[0],400)
    }
  }
  for(const data of [{...common,stage:1},{...common,stage:2},{...head,recent:undefined,pairGap:undefined},
    {...dragon,recent:undefined,partner:undefined,partnerGap:undefined,partnerDodges:undefined}]) {
    assert.equal((await post(api,{...data,eligible:[0,1]}))[0],400)
  }
  assert.equal(prompts.length,0)
})

test('单机允许最长巨龙候选摘要，仍限制超长请求头和流式正文',async()=>{
  const {api,prompts}=setup()
  const data={...dragon,job:'pendekar',partner:'pendekar',gap:99,travel:99,dodges:99,hits:99,attacks:99,hurt:99,
    history:Array(6).fill(99),casts:99,partnerGap:99,partnerDodges:99,heals:99,petHits:99,broken:12,
    pairGap:20,recent:['mirror','vortex'],eligible:[0,1,2]}
  const size=Buffer.byteLength(JSON.stringify(data))
  assert.ok(size>320)
  assert.deepEqual(await post(api,data,String(size)),[200,'{"choice":2}',{source:'model',total:27}])
  assert.equal((await post(api,data,'400'))[0],413)
  assert.equal((await post(api,{...data,extra:'x'.repeat(100)}))[0],413)
  assert.equal((await post(api,dragon,'321'))[0],413)
  assert.equal(prompts.length,1)
})
