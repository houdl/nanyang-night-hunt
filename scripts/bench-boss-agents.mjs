// node --experimental-strip-types scripts/bench-boss-agents.mjs
import { allyInput, createBattle, createAlleyBattle, createStiltBattle, createLakeBattle,
  stepBattle, stepDuoBattle } from '../src/game/combat.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { bossDecisions } from '../src/game/bossDecisions.ts'
import { dragonChoices, stiltMoves } from '../src/game/bossTactics.ts'
import { LAKE } from '../src/game/lake.ts'

const hz=60, seconds=60
const stages=[['小鬼',createBattle],['油鬼仔',createAlleyBattle],['飞头降',createStiltBattle],['巨龙',createLakeBattle]]

// 只读发问当帧的观察值。轮换三种建议，尽量避开最近两招及不能成立的雷链。
function choose(o,index) {
  const moves=o.stage===3 ? stiltMoves : o.stage===4 ? dragonChoices : undefined
  const order=[0,1,2].map(i=>(index+i)%3)
  if(!moves)return order[0]
  return order.find(i=>!o.recent.includes(moves[i]) &&
    (moves[i]!=='storm' || o.partner && o.pairGap<LAKE.linkDistance)) ?? order[0]
}

async function run([name,create],delay) {
  const s=create(), queue=[]
  for(const p of [s.player,s.partner])if(p)p.hp=p.maxHp=10000
  let frame=0, requests=0, starts=0, lastPlan
  const director=bossDirector(o=>new Promise(resolve=>{
    queue.push({due:frame+delay*hz,choice:choose(o,requests++),resolve})
  }))
  for(;frame<hz*seconds && s.status==='playing';frame++) {
    // 合成血线保证各档都有观察时间。阶段转换、选招、蓄力及伤害均由战斗本身判定。
    s.boss.hp=Math.max(80,Math.round(s.boss.maxHp*(1-.95*frame/(hz*seconds))))
    if(s.partner)stepDuoBattle(s,[allyInput(s,0),allyInput(s,1)],1/hz)
    else stepBattle(s,{x:0,z:0,attack:true},1/hz)
    // 前两关以连招对象第一次起手计数，后两关只认实际施法事件，自动追击不重复计数。
    const plan=s.boss.plan
    if(plan?.step && plan!==lastPlan) {
      lastPlan=plan
      starts++
    }
    if(s.stilts?.executing!==undefined && s.events.some(e=>e.type==='hauntCast'))starts++
    if(s.lake?.executing!==undefined && s.lake.combo===1 && s.events.some(e=>e.type==='dragonCast'))starts++
    director.observe(s)
    while(queue[0]?.due<=frame) {
      const {resolve,choice}=queue.shift()
      resolve(choice)
      await Promise.resolve()
    }
  }
  // 到时仅触发结算以读取复盘，不补发在途回复、不推进剩余蓄力。
  if(s.status==='playing') {
    s.status='lost'
    director.observe(s)
  }
  for(const item of queue)item.resolve(undefined)
  const rows=bossDecisions(s).filter(row=>row.source==='model')
  const logged=rows.filter(row=>row.executed).length
  if(logged!==starts)throw new Error(`${name} 延迟 ${delay}s 的复盘起手 ${logged} 与战斗起手 ${starts} 不一致`)
  return {首领:name,延迟秒:delay,战斗秒:Number(s.time.toFixed(1)),请求:requests,
    有效建议:rows.length,实际起手:starts}
}

const report=[]
for(const stage of stages)for(const delay of [0,3,6])report.push(await run(stage,delay))
console.log('离线合成战况，单人原地普攻或双人托管，高生命猎人，首领血量按时间下降。延迟按战斗秒模拟。')
console.log('只计首领常规选招。有效建议为复盘收到的模型建议，实际起手按战斗确认计数，每套最多一次。')
console.table(report)
