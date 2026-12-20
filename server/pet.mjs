import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { professions } from '../src/game/character.ts'
import { lessonsFor, petFor, petSpecies, situations, tactics } from '../src/game/petPlans.ts'
import { petMoves, petSkills } from '../src/game/petCombat.ts'

// 仅服务端在启动时按主机指定的路径读取。没有配置时本地灵宠依然可用。
export function readPetModel(file) {
  if(!file) return
  try {
    const {MODEL_BASE_URL:base,MODEL_NAME:model,MODEL_API_KEY:key}=parseEnv(readFileSync(file,'utf8'))
    const url=new URL(base)
    if(!key || !model || url.protocol!=='https:' || url.username || url.password || url.search || url.hash) return
    return {model,key,endpoint:url.href.replace(/\/+$/,'')+'/chat/completions'}
  } catch { return }
}

const metrics=['walk','chase','side','near','far','strikes','threats','hurt','dodges']
const orderKeys=['stage','job','kind',...metrics,'ward','weak','history'].sort().join(',')
const counter=n=>Number.isInteger(n)&&n>=0&&n<=99
function validOrder(input) {
  if(!input || Object.keys(input).sort().join(',')!==orderKeys) return false
  const {job,kind,stage,history,ward,weak}=input
  return (stage===1 || stage===2) && professions.some(p=>p.id===job) &&
    (job===kind || petFor(job,job,1)===kind) &&
    metrics.every(k=>counter(input[k])) && typeof ward==='boolean' && typeof weak==='boolean' &&
    Array.isArray(history) && history.length===6 && history.every((n,i)=>counter(n) && (i%2===0 || n<=history[i-1]))
}

function orderPrompt(o) {
  return {
    pet:petSpecies[o.kind],
    最近数秒:{主人移动米数:o.walk,其中横移米数:o.side,首领移动米数:o.chase,
      起始距离:o.near,当前距离:o.far,主人命中:o.strikes,首领起手:o.threats,
      主人受击:o.hurt,主人闪避:o.dodges,首领远程盾:o.ward,首领露出破绽:o.weak},
    choices:petMoves[o.kind].map((move,id)=>{
      const spec=petSkills[move]
      return {id,招式:spec.name,效果:spec.description,弹体可被盾挡:spec.kind==='projectile',
        命中半径:spec.radius,基础总伤害:spec.damage.reduce((a,b)=>a+b,0),出击:o.history[id*2],成功:o.history[id*2+1]}
    }),
  }
}

async function choose(model,encounter,send) {
  const {stage,job,situation}=encounter
  const context=situation ? {condition:situations[situation],choices:tactics(encounter).map((text,id)=>({id,text}))} : orderPrompt(encounter)
  const task=situation ? '为当前职业和战况选择一条最有用、能立即执行的提示。' :
    '根据双方走位、近期攻防和各招出击成功记录，选择下一次应优先使用的攻击。快速移动时偏向范围技，开盾避开弹体，遇到破绽重击。'
  const boss=stage===1 ? '小鬼，扑击、闪现和远程盾' : '油鬼仔，直线滑行，沙地可使其失衡'
  const response=await send(model.endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(12500),
    headers:{'Authorization':'Bearer '+model.key,'Content-Type':'application/json'},
    body:JSON.stringify({
      model:model.model,max_tokens:1024,reasoning_effort:'low',response_format:{type:'json_object'},
      messages:[
        {role:'system',content:'你是南洋夜狩玩家的灵宠战术助手。'+task+'请直接返回 JSON，只能为 {"choice":0}、{"choice":1} 或 {"choice":2}。'},
        {role:'user',content:JSON.stringify({enemy:boss,role:professions.find(p=>p.id===job).name,...context})},
      ],
    }),
  })
  if(!response.ok) return
  const result=await response.json()
  const answer=result.choices?.[0]
  if(answer?.finish_reason==='length' || typeof answer?.message?.content!=='string') return
  const content=answer.message.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/,'$1')
  const {choice}=JSON.parse(content)
  if(typeof choice==='string' && /^[012]$/.test(choice)) return Number(choice)
  if(Number.isInteger(choice) && choice>=0 && choice<3) return choice
}

// 战术提示与实战选招共用预算。仅相同的战况摘要可共用模型判断。
export function petPlanner(model,send=fetch,clock=Date.now) {
  const cache=new Map()
  let inflight=0, windowStart=clock(), count=0
  async function run(id,context,ttl) {
    if(!model)return
    const now=clock()
    for(const [key,item] of cache) if(item.until<=now) cache.delete(key)
    const existing=cache.get(id)
    if(existing && existing.until>now) return existing.result
    if(now-windowStart>=3600000) { windowStart=now; count=0 }
    if(count>=32 || inflight>=4) return
    count++
    inflight++
    const entry={until:now+ttl}
    entry.result=choose(model,context,send).catch(()=>undefined).then(choice=>{
      if(choice===undefined) entry.until=clock()+60000
      return choice
    }).finally(()=>{inflight--})
    cache.set(id,entry)
    return entry.result
  }
  async function plan({stage,job,situation}) {
    if(!professions.some(p=>p.id===job) ||
      !lessonsFor(job).some(item=>item.stage===stage && item.situation===situation)) return
    return run([stage,job,situation].join('/'),{stage,job,situation},3600000)
  }
  plan.order=async input=>{
    if(!validOrder(input)) return
    const id=['order',input.stage,input.job,input.kind,...metrics.map(k=>input[k]),input.ward,input.weak,...input.history]
    return run(id.join('/'),input,60000)
  }
  return plan
}

export function petMiddleware(plan,host) {
  return async function(req,res,next) {
    const order=req.url==='/api/pet/order'
    if(!order && req.url!=='/api/pet') return next()
    const {origin,host:authority}=req.headers
    const same=authority && origin===(req.socket.encrypted?'https://':'http://')+authority
    const funnel=host && authority===host && origin==='https://'+host &&
      ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
    const end=status=>{res.statusCode=status;res.end()}
    if(!same && !funnel) return end(403)
    if(req.method!=='POST') return end(405)
    if(req.headers['content-type']?.split(';')[0]!=='application/json') return end(415)
    if(Number(req.headers['content-length'])>256) return end(413)
    res.setHeader('Cache-Control','no-store')
    try {
      let raw=''
      for await(const chunk of req) {
        if(raw.length+chunk.length>256) return end(413)
        raw+=chunk
      }
      const input=JSON.parse(raw)
      if(!input || (order ? !validOrder(input) : Object.keys(input).sort().join(',')!=='job,situation,stage')) return end(400)
      const choice=await (order ? plan.order(input) : plan(input))
      if(choice===undefined) return end(204)
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({choice}))
    }catch { end(400) }
  }
}
