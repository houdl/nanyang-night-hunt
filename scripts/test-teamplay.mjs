// 固定两套援军选择和 16 种职业搭配。只模拟普通按键与模型选项，无网络请求。
import { allyInput, canLightLamp, createAlleyBattle, createStiltBattle, KITS, stepDuoBattle } from '../src/game/combat.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { pursuitDirector } from '../src/game/pursuitDirector.ts'
import { assistTask } from '../src/game/teamplay.ts'

function fixedInput(s,prepare) {
  const {player:p,stilts:h}=s
  const cast=s.aid.guest?.cast
  // 对照组在破绽结束后才换位。提示组在第二道潮息结算后按下一轮分工提前换位。
  const task=prepare && h?.phase==='exposed' && (!cast || cast.resolved) ? assistTask(s,0) : undefined
  const moving=task?.kind==='lamp' || task?.kind==='lure'
  const attack=!h || !moving && (h.phase!=='hunt' || h.light>0)
  const lure=moving ? task.kind==='lure' : h?.marked===0
  const goal=!h ? s.boss : attack ? h.body : lure ? {x:-4,z:6} : h.lamp
  const d=Math.hypot(goal.x-p.x,goal.z-p.z)
  const walk=d>(attack?KITS[p.job].range*.72:.7)
  return {x:walk?(goal.x-p.x)/d:0,z:walk?(goal.z-p.z)/d:0,attack,
    interact:!!h && canLightLamp(s,p) && Math.floor(s.time*60)%26===0}
}

async function trial(create,mode) {
  const scores={局数:0,胜局:0,接受求援:0,追击起手:0,机关打断:0,援军扣血合计:0}
  const jobs=Object.keys(KITS)
  for(const choice of [1,2])for(const job of jobs)for(const mate of jobs) {
    const s=create(job,mate),partner=allyDirector(1)
    const planner=pursuitDirector(async o=>o.decision==='call'?3-choice:choice)
    const bots=mode==='双托管'
    for(let frame=0;frame<60*150 && s.status==='playing';frame++) {
      const first=bots ? allyInput(s,0) : fixedInput(s,mode==='提前换位')
      stepDuoBattle(s,[first,bots?allyInput(s,1):partner.input(s,first)],1/60)
      planner.observe(s)
      if(s.aid.question)await Promise.resolve()
      const cast=s.aid.guest?.cast
      if(cast?.follow && cast.at===s.time)scores.追击起手++
    }
    planner.reset()
    partner.reset()
    scores.局数++
    if(s.status==='won')scores.胜局++
    for(const e of s.aid.log) {
      if(e.result==='接受求援')scores.接受求援++
      if(e.result==='追击中断')scores.机关打断++
      if(e.damage)scores.援军扣血合计+=e.damage[0]+e.damage[1]
    }
  }
  return {关卡:create===createAlleyBattle?'雨巷':'高脚屋',操作:mode,...scores}
}
const results=[]
for(const make of [createAlleyBattle,createStiltBattle]) {
  for(const mode of ['双托管','固定操作'])results.push(await trial(make,mode))
}
results.push(await trial(createStiltBattle,'提前换位'))
console.table(results)
