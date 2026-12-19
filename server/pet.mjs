import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { professions } from '../src/game/character.ts'
import { lessonsFor, situations, tactics } from '../src/game/petPlans.ts'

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

async function choose(model,encounter,send) {
  const {stage,job,situation}=encounter
  const choices=tactics(encounter)
  const boss=stage===1 ? '小鬼，扑击、闪现和远程盾' : '油鬼仔，直线滑行，沙地可使其失衡'
  const response=await send(model.endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(12500),
    headers:{'Authorization':'Bearer '+model.key,'Content-Type':'application/json'},
    body:JSON.stringify({
      model:model.model,max_tokens:1024,reasoning_effort:'low',response_format:{type:'json_object'},
      messages:[
        {role:'system',content:'你是南洋夜狩玩家的灵宠战术助手。为当前职业和战况选择一条最有用、能立即执行的提示。请直接返回 JSON，只能为 {"choice":0}、{"choice":1} 或 {"choice":2}。'},
        {role:'user',content:JSON.stringify({enemy:boss,role:professions.find(p=>p.id===job).name,condition:situations[situation],choices:choices.map((text,id)=>({id,text}))})},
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
  if(Number.isInteger(choice) && choice>=0 && choice<choices.length) return choice
}

// 三个枚举决定全部模型输入。相同战况共用结果和进行中的请求，禁止把接口当作任意提示词代理。
export function petPlanner(model,send=fetch,clock=Date.now) {
  const cache=new Map()
  let inflight=0, windowStart=clock(), count=0
  return async function plan({stage,job,situation}) {
    if(!model || !professions.some(p=>p.id===job) ||
      !lessonsFor(job).some(item=>item.stage===stage && item.situation===situation)) return
    const id=[stage,job,situation].join('/')
    const now=clock()
    const existing=cache.get(id)
    if(existing && existing.until>now) return existing.result
    if(now-windowStart>=3600000) { windowStart=now; count=0 }
    if(count>=32 || inflight>=4) return
    count++
    inflight++
    const entry={until:now+3600000}
    entry.result=choose(model,{stage,job,situation},send).catch(()=>undefined).then(choice=>{
      if(choice===undefined) entry.until=clock()+60000
      return choice
    }).finally(()=>{inflight--})
    cache.set(id,entry)
    return entry.result
  }
}

export function petMiddleware(plan,host) {
  return async function(req,res,next) {
    if(req.url!=='/api/pet') return next()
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
      if(!input || Object.keys(input).sort().join(',')!=='job,situation,stage') return end(400)
      const choice=await plan(input)
      if(choice===undefined) return end(204)
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({choice}))
    }catch { end(400) }
  }
}
