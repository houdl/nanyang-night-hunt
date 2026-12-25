import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { allowedOrigin } from './origin.mjs'
import { costMicros, dailyBudget, isMiniMaxFlash, maxOutputTokens } from './modelBudget.mjs'
import { reviewKey, reviewPrompt, validReview } from './review.mjs'
import { professions } from '../src/game/character.ts'
import { lessonsFor, petFor, petSpecies, situations, tactics } from '../src/game/petPlans.ts'
import { petMoves, petSkills } from '../src/game/petCombat.ts'
import { allyTactics, marketAllyTactics, stiltAllyTactics, lakeAllyTactics } from '../src/game/allyDirector.ts'
import { bossTactics, hauntNames, KEEP_FOLLOW, stiltMoves, stiltPairs, dragonNames, dragonPhaseNames, dragonChoices, pairRange, skillNames, twinNames } from '../src/game/bossTactics.ts'
import { ALLEY, ARENA_RADIUS, STILTS } from '../src/game/combat.ts'
import { LAKE } from '../src/game/lake.ts'
import { PURSUIT, jointName } from '../src/game/pursuit.ts'
import { AID, aidName, aidCap } from '../src/game/aid.ts'
import { AGENT_CONFIG } from '../src/game/agentConfig.ts'

// 三项配置整体读取。项目里明确留空时停用模型，避免误用旧文件中的凭据。
export function readPetModel(file,env={}) {
  try {
    if(file && !['MODEL_BASE_URL','MODEL_NAME','MODEL_API_KEY'].some(k=>Object.hasOwn(env,k))) {
      env=parseEnv(readFileSync(file,'utf8'))
    }
    const {MODEL_BASE_URL:base,MODEL_NAME:model,MODEL_API_KEY:key}=env
    if(!base?.trim() || !model?.trim() || !key?.trim())return
    const url=new URL(base)
    if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash) return
    return {model:model.trim(),key:key.trim(),endpoint:url.href.replace(/\/+$/,'')+'/chat/completions'}
  } catch { return }
}

const metrics=['walk','chase','side','near','far','strikes','threats','hurt','dodges']
const bossMetrics=['gap','travel','dodges','hits','attacks','hurt']
const toyolMetrics=['misses','retreats','intercepts']
const oilMetrics=['side','approach','slips']
const oilFlags=['sand','oily','rage']
const allyMetrics=['gap','mateGap','hits','hurt']
const allyFlags=['weak','rage','targeted']
const pursuitFields=['stage','job','decision','toyolHp','hp','allyHp','gap','playerGap','wounds','hurt','move']
const aidFields=['stage','job','decision','bossHp','hp','allyHp','gap','playerGap','weak','hurt','move']
const pursuitKeys=input=>input.stage===1?pursuitFields:aidFields
const jointFields=['proposal','action','next','target','travel','side','back','dodges']
const jointKeys={
  1:[...jointFields,'stealing'],
  2:[...jointFields,'sand','oilGap'],
  3:[...jointFields,'lit','lampGap'],
}
const jointPlans={relay:'接力',cutoff:'封路'}
const jointEffects={
  1:{relay:'小鬼伺机窃能，油鬼仔滑行追击能量失主或小鬼的目标',cutoff:'小鬼用爪击或重砸施压，油鬼仔预判退路，双人时分头夹击'},
  2:{relay:'飞头降优先追击踩油者。未铺沙且油鬼仔能行动时可额外铺一次油配合血咒',cutoff:'飞头降预判走位，用血咒封锁退路'},
  3:{relay:'飞头降牵魂后巨龙用潮息跟进。血丝或寄生时优先压制能行动的搭档',cutoff:'巨龙用潮息横截点灯或救援路线'},
}
const pursuitChoices={
  call:['独自作战','向油鬼仔求援'],
  answer:['拒绝支援','到夜市支援小鬼'],
  escape:['留下死战','逃往雨巷'],
}
const commonAllyFields=['stage','job','mate','hp','allyHp',...allyMetrics,...allyFlags]
const marketAllyFields=[...commonAllyFields,'move','twin']
const alleyAllyFields=[...commonAllyFields,'move','ropeCd','slips','sand']
const stiltAllyFields=[...commonAllyFields,'cycle','lampGap','phase']
const hauntAllyFields=[...stiltAllyFields,'move','aimed','lit']
const allyAidFields=['plan','target','follow','role','mateRole','ready','danger','mateDanger']
const allyRoles={rope:'拉绳铺沙',lamp:'点亮引魂灯',lure:'引开飞头',evade:'避开预警',cover:'掩护搭档'}
const lakeAllyFields=[...commonAllyFields,'cycle','broken','phase']
const lakePhases=['hunt','dive','rage','finish']
const lakeBossFields=['cycle','broken','pairGap','casts','rage','radius','heals','petHits']
const stiltBossFields=['cycle','bodyGap','lampGap','rage','planning']
const stiltRoles={lure:'引开飞头',light:'点亮引魂灯',strike:'合体集火'}
const allyMoves=['idle','slide','rush','return','spin','jets']
const tacticsByStage={1:marketAllyTactics,2:allyTactics,3:stiltAllyTactics,4:lakeAllyTactics}
const allyGoals=['引导滑行穿过沙地，准备拉绳铺沙','抓住首领破绽，与真人合力进攻','靠近真人，按职业治疗、护盾或拦截']
const allyChoices=allyTactics.map((name,id)=>({id,战术:name,目标:allyGoals[id]}))
const orderFields=['stage','job','kind',...metrics,'ward','weak','history']
const orderKeys=[...orderFields].sort().join(',')
const pairKeys=[...orderFields,'team'].sort().join(',')
const bossFields=['stage','job',...bossMetrics,'history']
const bossKeys=[...bossFields].sort().join(',')
const toyolKeys=[...bossFields,'phase',...toyolMetrics].sort().join(',')
const oilKeys=[...bossFields,...oilMetrics,...oilFlags].sort().join(',')
const lakeBossKeys=[...bossFields,...lakeBossFields].sort().join(',')
const dragonKeys=[...bossFields,...lakeBossFields,'partner','partnerGap','partnerDodges','recent'].sort().join(',')
const stiltBossKeys=[...bossFields,...stiltBossFields].sort().join(',')
const hauntBossKeys=[...bossFields,...stiltBossFields,'recent','pairGap'].sort().join(',')
const hauntMove=move=>typeof move==='string' && Object.hasOwn(hauntNames,move)
const counter=n=>Number.isInteger(n)&&n>=0&&n<=99
function validObservation({stage,job,history}) {
  return (stage===1 || stage===2 || stage===3 || stage===4) && professions.some(p=>p.id===job) &&
    Array.isArray(history) && history.length===6 && history.every((n,i)=>counter(n) && (i%2===0 || n<=history[i-1]))
}
function validOrder(input) {
  if(!input || !validObservation(input))return false
  const {job,kind,ward,weak,team,stage}=input
  if((job!==kind && petFor(job,job,1)!==kind) || !metrics.every(k=>counter(input[k])) ||
      typeof ward!=='boolean' || typeof weak!=='boolean')return false
  let fields=Object.keys(input)
  if(stage===3) {
    if(typeof input.stiltRole!=='string' || !Object.hasOwn(stiltRoles,input.stiltRole))return false
    fields=fields.filter(k=>k!=='stiltRole')
  }
  const keys=fields.sort().join(',')
  if(keys===orderKeys)return true
  if(keys!==pairKeys || !team || Object.keys(team).sort().join(',')!=='kind,move,same,tactic')return false
  return team.kind!==kind && professions.some(p=>p.id===team.kind) &&
    (team.move===null || petMoves[team.kind].includes(team.move)) && typeof team.same==='boolean' &&
    (team.tactic===null || allyChoices.some(c=>c.id===team.tactic))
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
  // 带 AI 伙伴时，夜市双鬼的配合摘要也会从本地战斗通过 HTTP 发来。
  if(Object.hasOwn(input,'team') && (input.stage!==1 || input.phase===undefined || !validTeam(input.team)))return false
  const keys=Object.keys(input).filter(k=>k!=='eligible' && k!=='team').sort().join(',')
  if(Object.hasOwn(input,'eligible')) {
    if(keys!==dragonKeys && keys!==hauntBossKeys)return false
    const ids=input.eligible
    if(!Array.isArray(ids) || ids.length<2 || ids.length>3)return false
    for(const [i,id] of ids.entries()) {
      if(i>0 && id<=ids[i-1])return false
      if(id===KEEP_FOLLOW) {
        if(input.stage!==3 || ids.length!==2 || i!==1 || !Array.isArray(input.recent))return false
        const last=input.recent.at(-1)
        if(!stiltMoves.includes(last) || input.recent.includes(stiltPairs[last]) || input.recent.includes(stiltMoves[ids[0]]))return false
      } else if(![0,1,2].includes(id))return false
    }
  }
  // 旧版单机页仍能发送原有摘要。扩展统计只能按关卡整组发送。
  if(input.stage===4)return (keys===lakeBossKeys || keys===dragonKeys &&
    (input.partner===null ? input.partnerGap===99 && input.pairGap===99 && input.partnerDodges===0 :
      professions.some(p=>p.id===input.partner) && counter(input.partnerGap) && counter(input.partnerDodges)) &&
    Array.isArray(input.recent) && input.recent.length<=2 &&
    input.recent.every(move=>typeof move==='string' && Object.hasOwn(dragonNames,move))) &&
    typeof input.rage==='boolean' && [1,2,3,4].includes(input.cycle) &&
    input.rage===(input.cycle>=3) && counter(input.broken) && input.broken<=LAKE.sectors &&
    counter(input.radius) && input.radius>=Math.round(LAKE.minRadius) && input.radius<=ARENA_RADIUS &&
    [input.pairGap,input.casts,input.heals,input.petHits].every(counter)
  if(input.stage===3)return (keys===stiltBossKeys || keys===hauntBossKeys &&
    Array.isArray(input.recent) && input.recent.length<=2 && input.recent.every(hauntMove) &&
    counter(input.pairGap) && (input.pairGap===99 || input.pairGap<=ARENA_RADIUS*2)) &&
    typeof input.rage==='boolean' && typeof input.planning==='boolean' &&
    counter(input.cycle) && input.cycle>0 && counter(input.bodyGap) && counter(input.lampGap)
  if(keys===bossKeys)return true
  if(input.stage===2)return keys===oilKeys && oilMetrics.every(k=>counter(input[k])) &&
    oilFlags.every(k=>typeof input[k]==='boolean') && input.side<=input.travel && input.approach<=input.travel
  return keys===toyolKeys && [0,1,2].includes(input.phase) &&
    toyolMetrics.every(k=>counter(input[k])) && input.retreats<=input.misses
}

function allyKeys(input) {
  if(input.stage===1)return marketAllyFields
  if(input.stage===4)return lakeAllyFields
  if(input.stage===3)return Object.hasOwn(input,'move') ? hauntAllyFields : stiltAllyFields
  return alleyAllyFields
}

function validAllyAid({stage,aid}) {
  if(!aid || (stage!==2 && stage!==3) || Object.keys(aid).length!==allyAidFields.length ||
    !allyAidFields.every(k=>Object.hasOwn(aid,k)))return false
  const roles=stage===2 ? [null,'rope','evade','cover'] : [null,'lamp','lure','evade','cover']
  const {plan,target,follow,role,mateRole,ready,danger,mateDanger}=aid
  return (plan===null || typeof plan==='string' && Object.hasOwn(jointPlans,plan)) &&
    [null,'self','mate'].includes(target) && roles.includes(role) && roles.includes(mateRole) &&
    [follow,ready,danger,mateDanger].every(v=>typeof v==='boolean') &&
    (target!==null || !(follow || danger || mateDanger)) && (plan!==null || !follow && !role && !mateRole) &&
    (!ready || follow && (role==='rope' || role==='lamp'))
}

function validAlly(input) {
  if(!input || ![1,2,3,4].includes(input.stage))return false
  const fields=allyKeys(input), aid=Object.hasOwn(input,'aid')
  if(Object.keys(input).length!==fields.length+(aid?1:0) || !fields.every(k=>Object.hasOwn(input,k)) ||
    (aid && !validAllyAid(input)))return false
  if(![input.job,input.mate].every(job=>professions.some(p=>p.id===job)) ||
    ![input.hp,input.allyHp].every(n=>Number.isInteger(n) && n>=0 && n<=100) ||
    !allyMetrics.every(k=>counter(input[k])) || !allyFlags.every(k=>typeof input[k]==='boolean'))return false
  if(input.stage===1)return typeof input.twin==='boolean' &&
    (input.move==='idle' || twinMove(input.move) || (!input.twin && input.move==='slide'))
  if(input.stage===2)return counter(input.ropeCd) && counter(input.slips) &&
    typeof input.sand==='boolean' && allyMoves.includes(input.move)
  if(!counter(input.cycle) || !input.cycle)return false
  if(input.stage===4)return counter(input.broken) && input.broken<=LAKE.sectors && lakePhases[input.cycle-1]===input.phase
  if(fields===hauntAllyFields && (typeof input.lit!=='boolean' || typeof input.aimed!=='boolean' ||
    (input.move==='idle' ? input.aimed : input.phase!=='hunt' || !hauntMove(input.move))))return false
  return counter(input.lampGap) && ['hunt','return','exposed'].includes(input.phase)
}

function validJoint({stage,decision,move,allyHp,joint:t}) {
  const fields=jointKeys[stage]
  if(!t || Object.keys(t).length!==fields.length || !fields.every(k=>Object.hasOwn(t,k)))return false
  if(decision==='call' ? t.proposal!==null :
    decision!=='answer' || typeof t.proposal!=='string' || !Object.hasOwn(jointPlans,t.proposal))return false
  if((t.target!==0 && t.target!==1) || (t.target===1 && allyHp===null) ||
    typeof t.action!=='string' || !Object.hasOwn(twinActions,t.action) ||
    (t.action==='windup' || t.action==='pounce')!==(move!=='idle') ||
    ![t.travel,t.side,t.back,t.dodges].every(counter) || t.side>t.travel || t.back>t.travel)return false
  const distance=n=>typeof n==='number' && Number.isInteger(n*10) && n>=0 && n<=ARENA_RADIUS*2
  if(stage===1)return typeof t.stealing==='boolean' && (t.next===null || twinMove(t.next))
  if(stage===2)return typeof t.sand==='boolean' && (t.oilGap===null || distance(t.oilGap)) &&
    (t.next===null || t.next!=='idle' && allyMoves.includes(t.next))
  return typeof t.lit==='boolean' && distance(t.lampGap) && (t.next===null || stiltMoves.includes(t.next))
}

function validPursuit(input) {
  if(!input || ![1,2,3].includes(input.stage))return false
  const fields=pursuitKeys(input)
  const joint=Object.hasOwn(input,'joint')
  if(Object.keys(input).length!==fields.length+(joint?1:0) || !fields.every(k=>Object.hasOwn(input,k)) ||
    (joint && !validJoint(input)))return false
  const {stage,job,decision,toyolHp,hp,allyHp,gap,playerGap,wounds,hurt,move,bossHp,weak}=input
  const within=(n,max)=>Number.isInteger(n) && n>=0 && n<=max
  if(!professions.some(p=>p.id===job) || !within(hp,100) || !hp || !within(hurt,999) ||
    !(allyHp===null || within(allyHp,100)) || (!allyHp && playerGap!==0) ||
    !within(gap,ARENA_RADIUS*2) || !within(playerGap,ARENA_RADIUS*2))return false
  if(stage===1)return typeof decision==='string' && Object.hasOwn(pursuitChoices,decision) &&
    within(toyolHp,100) && toyolHp>0 && (decision==='escape')===(toyolHp<=PURSUIT.escapeHp*100) &&
    within(wounds,ALLEY.bossHp*PURSUIT.injuryCap) && (move==='idle' || twinMove(move))
  return (decision==='call' || decision==='answer') && within(bossHp,100) && bossHp>0 &&
    typeof weak==='boolean' && (stage===2 ? allyMoves.includes(move) : move==='idle' || hauntMove(move))
}

// 旧版页面与逃跑问题沿用二选一，新版在同一轮请求里确定是否参战和配合方式。
function pursuitChoicesFor(o,choices) {
  const t=o.joint
  if(!t)return {choices:choices.map((text,id)=>({id,text}))}
  const names=o.stage===3?hauntNames:skillNames
  const field=o.stage===1 ? {偷取或携带能量:t.stealing} :
    o.stage===2 ? {已铺沙:t.sand,目标踩油:t.oilGap!==null && t.oilGap<=ALLEY.poolRadius,目标距最近油池米数:t.oilGap} :
      {灯已亮:t.lit,目标距灯米数:t.lampGap,目标受灯庇护:t.lit || t.lampGap<=STILTS.reach}
  const tactic=(plan,id)=>({id,text:jointPlans[plan],招式:jointName(o.stage,plan),效果:jointEffects[o.stage][plan]})
  return {
    配合:{主将提案:jointPlans[t.proposal]??null,主将动作:t.action==='flee' && o.stage===3?'回返躯体':twinActions[t.action],
      主将已排下一招:names[t.next]??null,目标席位:t.target,
      目标近四秒:{移动米数:t.travel,后退米数:t.back,横移米数:t.side,闪避次数:t.dodges},...field},
    choices:[{id:0,text:choices[0]},tactic('relay',1),tactic('cutoff',2)],
  }
}

function pursuitPrompt(o) {
  if(o.stage!==1) {
    const host=o.stage===2?'油鬼仔':'飞头降',guest=aidName(o.stage)
    const choices=o.decision==='call' ? ['独自作战','向'+guest+'求援'] : ['拒绝支援','支援'+host]
    const names=o.stage===2?skillNames:hauntNames
    return {
      主将:{名称:host,生命百分比:o.bossHp,近四秒受伤:o.hurt,当前招式:names[o.move]??null,露出破绽:o.weak},
      猎人:{目标生命百分比:o.hp,另一个玩家生命百分比:o.allyHp,目标距离米:o.gap,玩家间距米:o.playerGap},
      援军:{名称:guest,招式:o.stage===2?'定点血咒':'直线潮息',助战秒数上限:AID.duration,下关伤势上限:aidCap(o.stage)},
      ...pursuitChoicesFor(o,choices),
    }
  }
  return {
    夜市战况:{小鬼生命百分比:o.toyolHp,小鬼近四秒受伤:o.hurt,小鬼当前招式:skillNames[o.move]??null,
      目标生命百分比:o.hp,另一个玩家生命百分比:o.allyHp,目标距离米:o.gap,玩家间距米:o.playerGap,
      油鬼仔累计伤势:o.wounds,油鬼仔伤势上限:ALLEY.bossHp*PURSUIT.injuryCap},
    ...pursuitChoicesFor(o,pursuitChoices[o.decision]),
  }
}

function allyPrompt(o) {
  if(o.stage===1)return {
    真人职业:professions.find(p=>p.id===o.mate).name,自己生命百分比:o.hp,真人生命百分比:o.allyHp,
    自己距首领米数:o.gap,队友距离米数:o.mateGap,自己被锁定:o.targeted,真人命中:o.hits,真人受击:o.hurt,
    双鬼在场:o.twin,首领露出破绽:o.weak,首领狂暴:o.rage,
    当前招式:o.move==='idle'?'未出招':o.move==='slide'?'油鬼仔滑行':skillNames[o.move],
    choices:marketAllyTactics.map((战术,id)=>({id,战术})),
  }
  if(o.stage===4)return {
    真人职业:professions.find(p=>p.id===o.mate).name,自己生命百分比:o.hp,真人生命百分比:o.allyHp,
    阶段:dragonPhaseNames[o.phase],已碎湖岸:o.broken,收招中:o.weak,
    被锁定:o.targeted,距龙首米数:o.gap,队友距离米数:o.mateGap,巨龙狂暴:o.rage,真人命中:o.hits,真人受击:o.hurt,
    choices:lakeAllyTactics.map((战术,id)=>({id,战术})),
  }
  const a=o.aid
  const cooperation=a ? {援军应对:{
    援军:aidName(o.stage),敌方配合:a.plan && jointName(o.stage,a.plan),
    预警目标:a.target==='self'?'自己':a.target==='mate'?'真人':null,追击中:a.follow,
    自己在预警内:a.danger,真人在预警内:a.mateDanger,
    自己分工:allyRoles[a.role]??null,真人分工:allyRoles[a.mateRole]??null,自己可立即打断追击:a.ready,
  }} : {}
  if(o.stage===3)return {
    ...cooperation,
    真人职业:professions.find(p=>p.id===o.mate).name,自己生命百分比:o.hp,真人生命百分比:o.allyHp,
    轮次:o.cycle,阶段:{hunt:'离体追击',return:'回返',exposed:'合体失衡'}[o.phase],
    自己有月印:o.targeted,自己距灯米数:o.lampGap,自己距首领米数:o.gap,队友距离米数:o.mateGap,
    引魂灯已点亮:o.lit,当前招式:o.move==='idle'?'未出招':hauntNames[o.move],自己是目标:o.aimed,
    首领狂暴:o.rage,真人命中:o.hits,真人受击:o.hurt,
    choices:stiltAllyTactics.map((战术,id)=>({id,战术})),
  }
  return {
    ...cooperation,
    队伍:{真人职业:professions.find(p=>p.id===o.mate).name,自己生命百分比:o.hp,真人生命百分比:o.allyHp,
      自己距首领米数:o.gap,自己距真人米数:o.mateGap},
    最近数秒:{真人命中:o.hits,真人受击:o.hurt,引滑截停:o.slips},
    战况:{铺沙冷却秒:o.ropeCd,场上有沙:o.sand,首领露出破绽:o.weak,首领狂暴:o.rage,
      自己被锁定:o.targeted,首领当前招式:o.move==='idle' ? '未出招' : skillNames[o.move]},
    choices:allyChoices,
  }
}

function orderPrompt(o) {
  const t=o.team
  const partner=t?.move && petSkills[t.move]
  return {
    pet:petSpecies[o.kind],
    ...(o.stage===3 ? {主人分工:stiltRoles[o.stiltRole]} : {}),
    ...(t ? {双宠配合:{
      同伴:petSpecies[t.kind],同伴出招或待发:partner?.name??null,招式效果:partner?.description??null,
      同一目标:t.same,队友战术:t.tactic===null ? null : tacticsByStage[o.stage][t.tactic],
    }} : {}),
    最近数秒:{主人移动米数:o.walk,其中横移米数:o.side,首领移动米数:o.chase,
      起始距离:o.near,当前距离:o.far,主人命中:o.strikes,首领起手:o.threats,
      主人受击:o.hurt,主人闪避:o.dodges,[o.stage===4?'巨龙分身中':'首领远程盾']:o.ward,首领露出破绽:o.weak},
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
  thread:'束缚落单目标，迫使搭档离开灯架靠近解救',gaze:'打断站桩输出，迫使目标背身或借灯架遮挡',
  wisps:'三团鬼火追踪移动中的猎人，可被引回飞头或躯体',
  breath:'旋转扫射，压制远程和站桩输出',storm:'牵制靠近的双人，拉开'+LAKE.linkDistance+'米挣断，单人禁用',
  vortex:'持续吸附，限制频繁走位',
}
function openingChoices(o,moves,names) {
  // 只筛选可起手的招式，编号和命中历史都按原招式表索引。
  return (o.eligible??[0,1,2]).map(id=>id===KEEP_FOLLOW ? {
    id,招式:'保留原轮换',效果:'不指定新起手，允许原后招「'+hauntNames[stiltPairs[o.recent.at(-1)]]+'」按战况接续',
  } : ({
    id,招式:names[moves[id]],效果:bossMoves[moves[id]],执行:o.history[2*id],命中:o.history[2*id+1],
  }))
}
function bossPrompt(o) {
  const t=o.team
  if(o.stage===4)return {
    阶段:dragonPhaseNames[lakePhases[o.cycle-1]],阶段首招:o.cycle===4?'延续攻势':dragonNames[['wave','coil','doom'][o.cycle-1]],
    可用半径米:o.radius,已碎湖岸:o.broken,猎人治疗次数:o.heals,灵宠命中次数:o.petHits,两名猎人间距米:o.pairGap===99?null:o.pairGap,
    近期招式:o.recent?.map(m=>dragonNames[m]),
    搭档:o.partner ? {职业:professions.find(p=>p.id===o.partner).name,距龙首米数:o.partnerGap,闪避:o.partnerDodges} : undefined,
    目标:{距龙首米数:o.gap,移动米数:o.travel,职业技能使用:o.casts,闪避:o.dodges,命中:o.hits,受击:o.hurt,巨龙出招:o.attacks},
    choices:openingChoices(o,dragonChoices,dragonNames),
  }
  if(o.stage===3)return {
    追击轮次:o.cycle,预选下轮:o.planning,狂暴:o.rage,飞头距躯体米数:o.bodyGap,搭档距灯米数:o.lampGap===99?null:o.lampGap,
    两人间距米:o.pairGap===99?null:o.pairGap,近期招式:o.recent?.map(m=>hauntNames[m]),
    月印目标:{距离米数:o.gap,移动米数:o.travel,闪避:o.dodges,命中:o.hits,受击:o.hurt,首领起手:o.attacks},
    choices:openingChoices(o,stiltMoves,hauntNames),
  }
  const oil=o.rage!==undefined
  return {
    最近数秒:{距离米数:o.gap,玩家移动米数:o.travel,玩家闪避:o.dodges,玩家命中:o.hits,
      首领起手:o.attacks,玩家受击:o.hurt},
    ...(o.phase===undefined ? {} : {小鬼状态:{
      阶段:['常态','强化','狂暴'][o.phase],连续落空:o.misses,玩家后撤:o.retreats,本局截击:o.intercepts,
    }}),
    ...(oil ? {油鬼仔状态:{
      阶段:o.rage?'狂暴':'常态',目标横移米数:o.side,目标主动靠近米数:o.approach,
      近期被沙地截停:o.slips,场上有沙:o.sand,目标踩油:o.oily,
    }} : {}),
    ...(t ? {双鬼配合:{
      自己:twinNames[t.self],同伴:twinNames[1-t.self],两名玩家间距米:t.playerGap,
      同伴状态:twinActions[t.allyAction],同伴当前招式:skillNames[t.allyMove]??null,
      同伴已排下一招:skillNames[t.allyNext]??null,
    }} : {}),
    choices:bossTactics[o.stage].map(({name,moves},id)=>{
      const runs=o.history[id*2],hits=o.history[id*2+1]
      return {id,连招:name,次序:moves.map(move=>bossMoves[move]),执行:runs,命中:hits,
        ...(oil ? {命中率百分比:runs ? Math.round(100*hits/runs) : null} : {})}
    }),
  }
}

// 只接受实际报告的计数。没有明细时不反推，有完整明细时可直接相加。
function tokenUsage(usage,model) {
  const valid=n=>Number.isSafeInteger(n) && n>=0
  const input=[usage?.prompt_tokens,usage?.input_tokens].find(valid)
  const output=[usage?.completion_tokens,usage?.output_tokens].find(valid)
  const total=valid(usage?.total_tokens) ? usage.total_tokens : input+output
  const tokens={}
  if(valid(input)) tokens.input=input
  if(valid(output)) tokens.output=output
  if(valid(total)) tokens.total=total
  // 公开价每百万输入 1 元、输出 4 元。以百万分之一元累计，未计网关差价与缓存优惠。
  // https://minimax.cn/blog/minimax-m31f
  if(isMiniMaxFlash(model) && (valid(input) || valid(output))) {
    const cost=costMicros(input??0,output??0)
    if(valid(cost))tokens.costMicros=cost
  }
  return tokens
}

function readChoice(answer,mayKeep=false) {
  if(answer?.finish_reason==='length' || typeof answer?.message?.content!=='string') return
  const content=answer.message.content.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/,'$1')
  let choice
  try {choice=JSON.parse(content)?.choice} catch {return}
  if(mayKeep && (choice===KEEP_FOLLOW || choice===String(KEEP_FOLLOW)))return KEEP_FOLLOW
  if(typeof choice==='string' && /^[012]$/.test(choice)) return Number(choice)
  if(Number.isInteger(choice) && choice>=0 && choice<3) return choice
}

function binaryChoice(encounter) {
  return (encounter.decision && !encounter.joint) || encounter.review?.choices.length===2
}

function requestBody(model,encounter) {
  const {stage,job,situation}=encounter
  const boss=stage===4 ? '珍尼湖巨龙，穿过浪墙、击碎龙鳞、靠倒影识破分身，协力打断灭世，最终狂暴时可继续攻击或双灵合击' :
    stage===3 ? '高脚屋飞头降，离体追击月印目标，另一人点灯迫使其回返失衡' : stage===1 ? '小鬼，扑击、闪现和远程盾' : '油鬼仔，直线滑行，沙地可使其失衡'
  let context,task
  if(encounter.review) {
    context=reviewPrompt(encounter.review)
    task='你是南洋夜狩的战后教练。只依据本关结果、职业、受击和攻防记录，从 choices 中选一个最有帮助的复盘重点。失败时优先找可避免的失误，胜利时找值得保留或改进的打法。不得补充事实，不要输出评语。'
  } else if(encounter.decision) {
    context=pursuitPrompt(encounter)
    if(stage!==1) {
      const host=context.主将.名称, guest=context.援军.名称
      task=encounter.decision==='call'
        ? '你是'+host+'。结合近四秒受伤、当前破绽和玩家实力，决定是否向'+guest+'求援。只有一次机会，对方可以拒绝。'
        : '你是'+guest+'。收到'+host+'的求援，结合战况和下关的风险独立决定是否支援。'
      task+='助战时主将实际扣血的 50% 会额外反噬援军并带入下一关，最多损失援军最大生命的 '+(AID.injuryCap*100)+'%。'
    } else task={
      call:'你是村口夜市最后一只小鬼。结合近四秒受伤和玩家实力，决定是否向油鬼仔求援。只有一次机会，油鬼仔可以拒绝。',
      answer:'你是油鬼仔。收到小鬼求援，独立决定是否拒绝。最多支援'+PURSUIT.assistance+'秒，只用直线滑行。受伤会带到雨巷，兼顾小鬼面临的压力和保留自身战力。',
      escape:'你是村口夜市最后一只小鬼。选择死战或逃到雨巷与油鬼仔会合。逃跑需要'+PURSUIT.escapeTime+'秒且可被失衡打断，追来的玩家可恢复最大生命的'+(PURSUIT.heal*100)+'%。',
    }[encounter.decision]
    if(encounter.joint) {
      task+=encounter.decision==='call'?'若求援，请向援军提议一套配合方式。':'可以同意主将的提案、改用另一套战术或拒绝。'
      if(stage===2)task+='两次常规血咒尽量换人。未铺沙且主将出招或场上有油时可额外追击一次。'
      if(stage===3)task+='两次常规潮息后，灯未亮且飞头施展血祭之外的妖术时可额外追击一次。'
      task+='结合主将当前动作、已排招式和目标近四秒走位选择。目标难以移动时可接力，频繁侧移、后退或两人分散时可封路。游戏负责预警与错开命中。'
    }
  } else if(situation) {
    context={condition:situations[situation],choices:tactics(encounter).map((text,id)=>({id,text}))}
    task='你是南洋夜狩玩家的灵宠战术助手。为当前职业和战况选择一条最有用、能立即执行的提示。'
  } else if(encounter.kind) {
    context=orderPrompt(encounter)
    task='你是南洋夜狩玩家的灵宠战术助手。根据双方走位、近期攻防和各招出击成功记录，选择下一次应优先使用的攻击。快速移动时偏向范围技，开盾避开弹体，遇到破绽重击。'
    if(stage===4)task+='配合搭档灵宠，分身期间等待主人辨认真身，收招时集中攻击。'
    else if(stage===3)task+='配合主人引离飞头或守灯，合体失衡后集中输出。破血丝和打断血祭需要猎人亲自普攻。'
    else if(encounter.team) {
      task+='结合另一只灵宠的招式与队友战术互补。同一目标时交替打失衡与输出，单体重击和范围技相互配合。目标分开时优先应付自己的目标，有机会用范围技支援。'
      task+=stage===1?'牵制时分担双鬼压力，':'守绳时配合截停，'
      task+='集火时抓破绽，支援时优先牵制。只选自己的招式编号。'
    }
  } else if(encounter.mate) {
    context=allyPrompt(encounter)
    task=stage===1 ? '你是村口夜市的 AI 队友。双鬼在场时可牵制一只小鬼，敌人露出破绽时配合集火，真人生命低或频繁受击时优先支援。避让油鬼仔滑行，走位与技能由游戏实时决定。只选战术编号。' :
      stage===4 ? '你是珍尼湖的 AI 队友。找浪墙缺口并挣断雷链，优先击鳞、识破真身和协力打断灭世，巨龙收招时集火龙首，搭档危急时支援。只选战术编号。' :
      stage===3 ? '你是高脚屋的 AI 队友。有月印则引开飞头，否则尽快点灯。搭档被缠或低血时支援，血祭及合体时集火。游戏实时处理割丝、连闪、背身避视、夜行避险、躲行尸和引鬼火。只选战术编号。' :
      '你是南洋夜狩第二关的 AI 队友。role 是你的职业。根据两人的血量、距离、职业与战况选择下一段战术。真人血量低或频繁受击时优先支援，首领露出破绽时配合集火。首领滑行且场上有沙或即将能铺沙时可守绳，旋刃和油浪无法用沙截停。只选战术编号，走位、闪避、铺沙和技能时机由游戏实时决定。'
    if(encounter.aid) {
      task+=stage===2 ? '自己负责拉绳时选守绳，铺沙可打断血咒追击。' : '选引魂配合点灯，点灯可打断潮息追击。真人被血丝缠住时优先支援割丝。'
      task+='常规预警靠走位躲避。真人负责机关时让出路线，搭档受伤时支援掩护。安全且主将露出破绽时，与真人同步集火主将，伤害会反噬援军。实时避险和救援优先于战术建议。'
    }
  } else {
    context=bossPrompt(encounter)
    task='你是南洋夜狩的首领战术助手。结合目标职业、距离和移动判断打法，频繁闪避时优先限制走位。局势相近时优先历史命中率高的招式，未执行过视为未知。只选 choices 中的原始 id。'
    if(stage===4)task+='巨龙结合两人间距、治疗、灵宠命中和安全区收缩选择起手，优先压制持续施法的远程猎人。追击由游戏判定。'
    else if(stage===3)task+='飞头降结合月印目标的走位、搭档距灯距离和两人间距，选择能阻碍点灯或集火的起手。后续反击和血祭由游戏判定。'
    else if(stage===2)task+='油鬼仔对主动靠近或近身目标优先旋刃起手，远处横移频繁时用三道油浪封路，直线退避或踩油减速时可滑行追击。场上有沙或近期被沙地截停时，偏向不含滑行的旋浪封巷。狂暴三连由游戏执行，只选后续普通组合。'
    else task+='剑客贴身时用裂爪压阵，远程站桩时用坠影追猎，频繁后撤时用环刃封路。连续落空时换招。'
    if(stage>=3 && !encounter.eligible)task+='避开最近两招。'
    if(encounter.team)task+='有机会时优先与同伴配合。玩家相距不超过'+pairRange+'米时，结合同伴当前招式和已排下一招选择互补连招。对方重砸时封退路，对方用噬灵环时打内圈。没有明确分工时金瞳偏近身、紫瞳偏封路。玩家分散或同伴失衡时优先应对自己的目标。只选择编号，出手时机由游戏决定。'
  }
  const actor=encounter.decision==='answer' ? {boss:stage===1?'油鬼仔':aidName(stage)} :
    encounter.review || encounter.kind || encounter.mate || situation ? {enemy:boss} : {boss}
  const format=encounter.eligible ? '请直接返回 JSON，只能为 '+encounter.eligible.map(choice=>JSON.stringify({choice})).join(' 或 ')+'。' :
    binaryChoice(encounter) ? '请直接返回 JSON，只能为 {"choice":0} 或 {"choice":1}。' :
    '请直接返回 JSON，只能为 {"choice":0}、{"choice":1} 或 {"choice":2}。'
  return JSON.stringify({
    model:model.model,max_tokens:maxOutputTokens,reasoning_effort:'low',response_format:{type:'json_object'},
    messages:[
      {role:'system',content:task+format},
      {role:'user',content:JSON.stringify({...actor,role:professions.find(p=>p.id===job).name,...context})},
    ],
  })
}

async function choose(model,encounter,send,body) {
  const response=await send(model.endpoint,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(encounter.decision ? PURSUIT.decisionTime*1000 : 12500),
    headers:{'Authorization':'Bearer '+model.key,'Content-Type':'application/json'},
    body,
  })
  const result=await response.json()
  const choice=response.ok ? readChoice(result?.choices?.[0],encounter.eligible?.includes(KEEP_FOLLOW)) : undefined
  return {choice:binaryChoice(encounter) && choice===2 ? undefined : choice,tokens:tokenUsage(result?.usage,model.model)}
}

// 生产、开发和预览共用付费入口。模型未启用时不会创建账本文件。
export function servicePlanner(env,file,send=fetch,clock=Date.now) {
  return petPlanner(readPetModel(file,env),send,clock,dailyBudget(env.NIGHT_HUNT_BUDGET_DIR))
}

// 只有第一次请求计入用量。后续缓存命中，包括正在等待同一响应的请求，都不重复计数。
export function petPlanner(model,send=fetch,clock=Date.now,reserve) {
  // 直接使用默认网络传输的调用方也必须走持久化预算。
  if(send===fetch && !reserve)reserve=dailyBudget(process.env.NIGHT_HUNT_BUDGET_DIR)
  const cache=new Map()
  let inflight=0, windowStart=clock(), count=0
  let lastSweep=windowStart
  async function run(id,context,ttl,signal,onUsage) {
    function finish(source,choice,tokens) {
      if(typeof onUsage==='function') {
        const usage={source,...tokens}
        // 不透传网关配置或别名。仅在获得复盘选择时公布已知型号的固定展示名。
        if(context?.review && choice!==undefined && isMiniMaxFlash(model?.model)) usage.model='MiniMax M3.1 Flash'
        onUsage(usage)
      }
      return signal?.aborted ? undefined : choice
    }
    if(!id || signal?.aborted) return finish('error')
    if(!model) return finish('off')
    const now=clock()
    // 每分钟最多扫描一次，清理不再访问的战况。当前战况仍按自己的到期时间判断。
    if(now-lastSweep>=60000) {
      lastSweep=now
      for(const [key,item] of cache) if(item.until<=now) cache.delete(key)
    }
    const existing=cache.get(id)
    if(existing && existing.until>now) return finish('cache',(await existing.result).choice)
    if(existing) cache.delete(id)
    if(now-windowStart>=3600000) { windowStart=now; count=0 }
    if(count>=AGENT_CONFIG.hourlyLimit || inflight>=AGENT_CONFIG.maxConcurrent) return finish('limit')
    const body=requestBody(model,context)
    const settle=reserve?.(model.model,body,now)
    if(reserve && !settle)return finish('limit')
    count++
    inflight++
    // 单个玩家离场不取消其他人正在共用的模型请求。
    const entry={until:now+ttl}
    entry.result=choose(model,context,send,body).catch(()=>({})).then(result=>{
      settle?.(result.tokens)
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
  plan.review=(input,signal,onUsage)=>{
    const id=validReview(input) && reviewKey(input)
    return run(id,{stage:input?.stage,job:input?.job,review:input},3600000,signal,onUsage)
  }
  plan.order=(input,signal,onUsage)=>{
    const team=input?.team
    const id=validOrder(input) && ['order',input.stage,input.job,input.kind,
      ...(input.stage===3?[input.stiltRole]:[]),...metrics.map(k=>input[k]),input.ward,input.weak,...input.history,
      ...(team ? [team.kind,team.move,team.same,team.tactic] : [])].join('/')
    return run(id,input,60000,signal,onUsage)
  }
  plan.ally=(input,signal,onUsage)=>{
    const id=validAlly(input) && ['ally',...allyKeys(input).map(k=>input[k]),
      ...(input.aid ? allyAidFields.map(k=>input.aid[k]) : [])].join('/')
    return run(id,input,60000,signal,onUsage)
  }
  plan.pursuit=(input,signal,onUsage)=>{
    const id=validPursuit(input) && ['pursuit',...pursuitKeys(input).map(k=>input[k]),
      ...(input.joint ? jointKeys[input.stage].map(k=>input.joint[k]) : [])].join('/')
    return run(id,input,60000,signal,onUsage)
  }
  plan.boss=(input,signal,onUsage)=>{
    const team=input?.team
    const valid=validBoss(input)
    const id=valid && ['boss',input.stage,input.job,
      ...bossMetrics.map(k=>input[k]),...input.history,
      ...(input.phase===undefined ? [] : [input.phase,...toyolMetrics.map(k=>input[k])]),
      ...(input.stage===4 ? [...lakeBossFields.map(k=>input[k]),input.partner,input.partnerGap,input.partnerDodges,...(input.recent??[])] :
        input.stage===3 ? [...stiltBossFields.map(k=>input[k]),input.pairGap,...(input.recent??[])] :
        input.rage===undefined ? [] : [...oilMetrics,...oilFlags].map(k=>input[k])),
      ...(input.eligible ? ['eligible',...input.eligible] : []),
      ...(team ? [team.self,team.playerGap,team.allyAction,team.allyMove,team.allyNext] : [])].join('/')
    return run(id,input,60000,signal,onUsage)
  }
  return plan
}

export function petMiddleware(plan,funnelHost,origins) {
  const routes=new Map([
    ['/api/pet',[input=>Object.keys(input).sort().join(',')==='job,situation,stage',plan]],
    ['/api/review',[validReview,plan.review,512]],
    ['/api/pet/order',[validOrder,plan.order,320]],
    ['/api/boss/order',[validBoss,plan.boss,336]],
    ['/api/boss/pursuit',[validPursuit,plan.pursuit,448]],
    ['/api/ally/order',[validAlly,plan.ally,384]],
  ])
  return async function(req,res,next) {
    const route=routes.get(req.url)
    if(!route)return next()
    const [valid,decide,maxBytes=256]=route
    const end=status=>{res.statusCode=status;res.end()}
    if(!allowedOrigin(req,funnelHost,origins)) return end(403)
    if(req.method!=='POST') return end(405)
    if(req.headers['content-type']?.split(';')[0]!=='application/json') return end(415)
    const length=Number(req.headers['content-length'])
    if(length>maxBytes) return end(413)
    res.setHeader('Cache-Control','no-store')
    try {
      let raw='',size=0
      for await(const chunk of req) {
        size+=Buffer.byteLength(chunk)
        if(size>maxBytes) return end(413)
        raw+=chunk
      }
      const input=JSON.parse(raw)
      // 仅援军在场时的队友摘要需要扩容，旧版与珍尼湖仍限 256 字节。
      if(valid===validAlly && !input?.aid && (length>256 || size>256))return end(413)
      // 带完整候选的巨龙摘要最长 323 字节，旧包维持原上限。
      if(valid===validBoss && !input?.eligible && (length>320 || size>320))return end(413)
      if(!input || !valid(input))return end(400)
      const choice=await decide(input,undefined,usage=>res.setHeader('X-Agent-Usage',JSON.stringify(usage)))
      if(choice===undefined) return end(204)
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({choice}))
    }catch { end(400) }
  }
}
