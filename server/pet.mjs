import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { professions } from '../src/game/character.ts'
import { lessonsFor, petFor, petSpecies, situations, tactics } from '../src/game/petPlans.ts'
import { petMoves, petSkills } from '../src/game/petCombat.ts'
import { bossTactics, pairRange, skillNames, twinNames } from '../src/game/bossTactics.ts'
import { ARENA_RADIUS } from '../src/game/combat.ts'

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
const bossMetrics=['gap','travel','dodges','hits','attacks','hurt']
const toyolMetrics=['misses','retreats','intercepts']
const orderKeys=['stage','job','kind',...metrics,'ward','weak','history'].sort().join(',')
const bossFields=['stage','job',...bossMetrics,'history']
const bossKeys=[...bossFields].sort().join(',')
const toyolKeys=[...bossFields,'phase',...toyolMetrics].sort().join(',')
const counter=n=>Number.isInteger(n)&&n>=0&&n<=99
function validObservation({stage,job,history}) {
  return (stage===1 || stage===2) && professions.some(p=>p.id===job) &&
    Array.isArray(history) && history.length===6 && history.every((n,i)=>counter(n) && (i%2===0 || n<=history[i-1]))
}
function validOrder(input) {
  if(!input || Object.keys(input).sort().join(',')!==orderKeys || !validObservation(input)) return false
  const {job,kind,ward,weak}=input
  return (job===kind || petFor(job,job,1)===kind) &&
    metrics.every(k=>counter(input[k])) && typeof ward==='boolean' && typeof weak==='boolean'
}
const twinActions={chase:'追击',windup:'蓄力',pounce:'出招',guard:'正面格挡',stunned:'失衡',flee:'逃跑',recover:'收招'}
const twinMove=move=>['pounce','blink','slam','curse','claws'].includes(move)
function validTeam(team) {
  if(!team || Object.keys(team).sort().join(',')!=='allyAction,allyMove,allyNext,playerGap,self')return false
  const {self,playerGap,allyAction,allyMove,allyNext}=team
  const attacking=allyAction==='windup' || allyAction==='pounce'
  return (self===0 || self===1) && typeof playerGap==='number' && Number.isInteger(playerGap*10) &&
    playerGap>=0 && playerGap<=ARENA_RADIUS*2 && typeof allyAction==='string' && Object.hasOwn(twinActions,allyAction) &&
    (attacking ? twinMove(allyMove) : allyMove===null) && (allyNext===null || twinMove(allyNext))
}
function validBoss(input) {
  if(!input || !validObservation(input) || !bossMetrics.every(k=>counter(input[k])))return false
  const keys=Object.keys(input).sort().join(',')
  // 旧版单机页仍能发送原有摘要。只有第一关允许附带完整的截击统计。
  return keys===bossKeys || (input.stage===1 && keys===toyolKeys &&
    [0,1,2].includes(input.phase) && toyolMetrics.every(k=>counter(input[k])) && input.retreats<=input.misses)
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

const bossMoves={
  slam:'跳起重砸',pounce:'直线扑击',curse:'环形诅咒',claws:'近身扇形爪击',
  slide:'直线滑行',spin:'近身旋转攻击',jets:'三道油浪',rush:'折返滑行',
}
function bossPrompt(o) {
  const t=o.team
  return {
    最近数秒:{距离米数:o.gap,玩家移动米数:o.travel,玩家闪避:o.dodges,玩家命中:o.hits,
      首领起手:o.attacks,玩家受击:o.hurt},
    ...(o.phase===undefined ? {} : {小鬼状态:{
      阶段:['常态','强化','狂暴'][o.phase],连续落空:o.misses,玩家后撤:o.retreats,本局截击:o.intercepts,
    }}),
    ...(t ? {双鬼配合:{
      自己:twinNames[t.self],同伴:twinNames[1-t.self],两名玩家间距米:t.playerGap,
      同伴状态:twinActions[t.allyAction],同伴当前招式:skillNames[t.allyMove]??null,
      同伴已排下一招:skillNames[t.allyNext]??null,
    }} : {}),
    choices:bossTactics[o.stage].map(({name,moves},id)=>({
      id,连招:name,次序:moves.map(move=>bossMoves[move]),执行:o.history[id*2],命中:o.history[id*2+1],
    })),
  }
}

// 只接受实际报告的计数。没有明细时不反推，有完整明细时可直接相加。
function tokenUsage(usage) {
  const valid=n=>Number.isSafeInteger(n) && n>=0
  const input=[usage?.prompt_tokens,usage?.input_tokens].find(valid)
  const output=[usage?.completion_tokens,usage?.output_tokens].find(valid)
  const total=valid(usage?.total_tokens) ? usage.total_tokens : input+output
  const tokens={}
  if(valid(input)) tokens.input=input
  if(valid(output)) tokens.output=output
  if(valid(total)) tokens.total=total
  return tokens
}

function readChoice(answer) {
  if(answer?.finish_reason==='length' || typeof answer?.message?.content!=='string') return
  const content=answer.message.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/,'$1')
  let choice
  try {choice=JSON.parse(content)?.choice} catch {return}
  if(typeof choice==='string' && /^[012]$/.test(choice)) return Number(choice)
  if(Number.isInteger(choice) && choice>=0 && choice<3) return choice
}

async function choose(model,encounter,send) {
  const {stage,job,situation}=encounter
  const boss=stage===1 ? '小鬼，扑击、闪现和远程盾' : '油鬼仔，直线滑行，沙地可使其失衡'
  let context,task
  if(situation) {
    context={condition:situations[situation],choices:tactics(encounter).map((text,id)=>({id,text}))}
    task='你是南洋夜狩玩家的灵宠战术助手。为当前职业和战况选择一条最有用、能立即执行的提示。'
  } else if(encounter.kind) {
    context=orderPrompt(encounter)
    task='你是南洋夜狩玩家的灵宠战术助手。根据双方走位、近期攻防和各招出击成功记录，选择下一次应优先使用的攻击。快速移动时偏向范围技，开盾避开弹体，遇到破绽重击。'
  } else {
    context=bossPrompt(encounter)
    task='你是南洋夜狩的首领战术助手。结合目标玩家的职业、移动、距离和各套连招的命中记录，选择下一套最有机会命中的连招。'
    if(encounter.phase!==undefined)task+='对频繁后撤的玩家优先封路，连续落空时换用更可能命中的组合。'
    if(encounter.team)task+='有机会时优先与同伴配合。玩家相距不超过'+pairRange+'米时，结合同伴当前招式和已排下一招选择互补连招。对方重砸时封退路，对方用噬灵环时打内圈。没有明确分工时金瞳偏近身、紫瞳偏封路。玩家分散或同伴失衡时优先应对自己的目标。只选择编号，出手时机由游戏决定。'
  }
  const actor=encounter.kind || situation ? {enemy:boss} : {boss}
  const response=await send(model.endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(12500),
    headers:{'Authorization':'Bearer '+model.key,'Content-Type':'application/json'},
    body:JSON.stringify({
      model:model.model,max_tokens:1024,reasoning_effort:'low',response_format:{type:'json_object'},
      messages:[
        {role:'system',content:task+'请直接返回 JSON，只能为 {"choice":0}、{"choice":1} 或 {"choice":2}。'},
        {role:'user',content:JSON.stringify({...actor,role:professions.find(p=>p.id===job).name,...context})},
      ],
    }),
  })
  const result=await response.json()
  const choice=response.ok ? readChoice(result?.choices?.[0]) : undefined
  return {choice,tokens:tokenUsage(result?.usage)}
}

// 只有第一次请求计入用量。后续缓存命中，包括正在等待同一响应的请求，都不重复计数。
export function petPlanner(model,send=fetch,clock=Date.now) {
  const cache=new Map()
  let inflight=0, windowStart=clock(), count=0
  async function run(id,context,ttl,signal,onUsage) {
    function finish(source,choice,tokens) {
      if(typeof onUsage==='function') onUsage({source,...tokens})
      return signal?.aborted ? undefined : choice
    }
    if(!id || signal?.aborted) return finish('error')
    if(!model) return finish('off')
    const now=clock()
    for(const [key,item] of cache) if(item.until<=now) cache.delete(key)
    const existing=cache.get(id)
    if(existing) return finish('cache',(await existing.result).choice)
    if(now-windowStart>=3600000) { windowStart=now; count=0 }
    if(count>=32 || inflight>=4) return finish('limit')
    count++
    inflight++
    // 单个玩家离场不取消其他人正在共用的模型请求。
    const entry={until:now+ttl}
    entry.result=choose(model,context,send).catch(()=>({})).then(result=>{
      if(result.choice===undefined) entry.until=clock()+60000
      return result
    }).finally(()=>{inflight--})
    cache.set(id,entry)
    const {choice,tokens}=await entry.result
    return finish(choice===undefined?'error':'model',choice,tokens)
  }
  function plan({stage,job,situation},signal,onUsage) {
    const valid=professions.some(p=>p.id===job) &&
      lessonsFor(job).some(item=>item.stage===stage && item.situation===situation)
    const id=valid && [stage,job,situation].join('/')
    return run(id,{stage,job,situation},3600000,signal,onUsage)
  }
  plan.order=(input,signal,onUsage)=>{
    const id=validOrder(input) && ['order',input.stage,input.job,input.kind,
      ...metrics.map(k=>input[k]),input.ward,input.weak,...input.history].join('/')
    return run(id,input,60000,signal,onUsage)
  }
  plan.boss=(input,signal,onUsage)=>{
    // 协战信息只由房间内的观察器附加。单机 HTTP 接口继续严格校验原有字段。
    const {team,...base}=input??{}
    const valid=validBoss(base) && (team===undefined || (base.stage===1 && base.phase!==undefined && validTeam(team)))
    const id=valid && ['boss',input.stage,input.job,
      ...bossMetrics.map(k=>input[k]),...input.history,
      ...(input.phase===undefined ? [] : [input.phase,...toyolMetrics.map(k=>input[k])]),
      ...(team ? [team.self,team.playerGap,team.allyAction,team.allyMove,team.allyNext] : [])].join('/')
    return run(id,input,60000,signal,onUsage)
  }
  return plan
}

export function petMiddleware(plan,host) {
  return async function(req,res,next) {
    const order=req.url==='/api/pet/order'
    const boss=req.url==='/api/boss/order'
    if(!order && !boss && req.url!=='/api/pet') return next()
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
      if(!input || (order ? !validOrder(input) : boss ? !validBoss(input) :
        Object.keys(input).sort().join(',')!=='job,situation,stage')) return end(400)
      const decide=order ? plan.order : boss ? plan.boss : plan
      const choice=await decide(input,undefined,usage=>res.setHeader('X-Agent-Usage',JSON.stringify(usage)))
      if(choice===undefined) return end(204)
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({choice}))
    }catch { end(400) }
  }
}
