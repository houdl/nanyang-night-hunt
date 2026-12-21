// 第二关固定输入对照。真实战斗与观察器，模拟选招应答，无外部请求。
import { allyInput, companionFor, createAlleyBattle, KITS, stepDuoBattle } from '../src/game/combat.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { bossTactics } from '../src/game/bossTactics.ts'
import { allyDirector, allyTactics } from '../src/game/allyDirector.ts'
import { petDirector } from '../src/game/petDirector.ts'
import { petLedger } from '../src/game/petExperience.ts'

const jobs=Object.keys(KITS)
const choices=bossTactics[2].map((_,i)=>i)
const orders=[null,...choices.flatMap(a=>choices.map(b=>[a,b]))]
const modes=['原地普攻','跟进普攻','铺沙与防守']

function controls(s,p,mode) {
  const b=s.boss
  const input={x:0,z:0,attack:true}
  if(mode==='原地普攻')return input
  const sword=p.job==='pendekar'
  const dx=b.x-p.x,dz=b.z-p.z,gap=Math.hypot(dx,dz)
  if(gap>(sword ? 1.5 : KITS[p.job].range-1)) {
    input.x=dx/gap
    input.z=dz/gap
  }
  if(mode==='跟进普攻')return input
  const ready=s.time>2.5
  const danger=b.action==='windup' && b.progress>.78
  input.interact=s.time===0
  input.dodge=!sword && danger && !p.dodgeCd
  input.counter=!p.counterCd && (sword ? danger : p.job==='healer' ? p.hp<90 : ready)
  input.dash=!p.dashCd && (sword ? gap>3 && b.action==='stunned' : ready)
  return input
}

async function run(job,mate,mode,order,tactic) {
  const s=createAlleyBattle(job,mate??companionFor(job))
  const queue=[]
  const reply=choice=>new Promise(resolve=>queue.push({at:s.time+3,resolve,choice}))
  let requests=0,hits=0,oil=false,frenzy=0,linked=false,cooperated=false
  const director=order && bossDirector(()=>reply(order[requests++ % order.length]))
  const companion=tactic!==undefined && allyDirector(1,()=>reply(tactic))
  const pets=companion ? [s.player,s.partner].map((p,seat)=>
    petDirector(seat,petLedger(p.job,p.job),()=>reply(order[seat]))) : []
  for(let i=0;i<60*95 && s.status==='playing';i++) {
    const partner=mate ? controls(s,s.partner,mode) : companion ? companion.input(s) : allyInput(s,1)
    stepDuoBattle(s,[controls(s,s.player,mode),partner],1/60)
    director?.observe(s)
    for(const pet of pets)pet.observe(s)
    const command=s.partner.allyTactic
    if(command?.source==='model' && command.active)cooperated=true
    if(s.events.some(e=>e.petFollow))linked=true
    while(queue.length && s.time>=queue[0].at) {
      const item=queue.shift()
      item.resolve(item.choice)
      await Promise.resolve()
    }
    if(s.alley.pools?.length)oil=true
    frenzy=Math.max(frenzy,s.boss.frenzy??0)
    for(const event of s.events) if(event.type==='hit' && event.target==='player')hits++
  }
  director?.reset()
  if(companion)companion.reset()
  for(const pet of pets)pet.reset()
  // 让模拟中的在途请求也结束，及时清理观察器的超时计时器。
  for(const item of queue)item.resolve(undefined)
  return {status:s.status,hits,oil,frenzy,linked,cooperated,both:s.player.hp>0 && s.partner.hp>0}
}

const report=[]
for(const duo of [false,true]) for(const mode of modes) for(const plans of [[null],orders.slice(1)]) {
  const results=[]
  for(const job of jobs) for(const mate of duo ? jobs : [null]) {
    for(const plan of plans)results.push(await run(job,mate,mode,plan))
  }
  const count=check=>results.filter(check).length
  report.push({
    组队:duo?'双人输入':'携 AI',打法:mode,选招:plans[0]?'模拟':'本地',
    局数:results.length,玩家胜:count(r=>r.status==='won'),
    双人存活胜:count(r=>r.status==='won' && r.both),超时:count(r=>r.status==='playing'),
    平均受击:(results.reduce((n,r)=>n+r.hits,0)/results.length).toFixed(1),
    地面留油:count(r=>r.oil),狂暴起手:count(r=>r.frenzy>0),三段起手:count(r=>r.frenzy===3),
  })
}
console.log('覆盖 4 种携 AI 搭配与 16 种双人组合。按 9 种双招回答顺序循环模拟首领选招，延迟 3 秒，每局上限 95 秒。')
console.table(report)

const team=[]
for(const [index,tactic] of allyTactics.entries()) {
  const results=[]
  for(const job of jobs)for(const order of orders.slice(1)) {
    results.push(await run(job,null,'铺沙与防守',order,index))
  }
  team.push({战术:tactic,局数:results.length,玩家胜:results.filter(r=>r.status==='won').length,
    战术实际执行:results.filter(r=>r.cooperated).length,双宠接招:results.filter(r=>r.linked).length})
}
console.log('追加携 AI 对局，异步模拟队友、两只灵宠和首领的选招。执行和接招均按出现过的局数计。')
console.table(team)
