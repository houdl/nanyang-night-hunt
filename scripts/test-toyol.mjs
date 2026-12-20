// 首关难度复测。只提交普通战斗输入，使用新存档的灵宠轮换，不读取密钥或访问模型。
import {createBattle,createDuoBattle,KITS,stepBattle,stepDuoBattle} from '../src/game/combat.ts'
import {bossDirector} from '../src/game/bossDirector.ts'
import {bossTactics,queueBossPlan} from '../src/game/bossTactics.ts'
import {PURSUIT} from '../src/game/pursuit.ts'

const hz=60
// --pursuit 只旁观现有战斗，估计求援窗口，不改输入、首领决策或血量。
const pursuit=process.argv.includes('--pursuit')
const windows=[]
function watchWindow(s) {
  if(!pursuit)return
  const row={duo:!!s.partner,time:0,canCall:false}
  windows.push(row)
  return ()=>{
    if(s.status!=='playing')return
    row.time=s.time
    if(row.canCall || s.shades.length || s.time+1e-9<(row.duo?PURSUIT.duoAt:PURSUIT.soloAt))return
    const alive=[s.boss,s.twin].filter(b=>b?.hp)
    row.canCall=alive.length===1 && alive[0].hp>alive[0].maxHp*PURSUIT.escapeHp
  }
}
const styles=['原地普攻','跟进普攻','绕场普攻','预警后撤','技能跟进','主动防御']
const labels={pendekar:'剑客',bomoh:'咒师',ranger:'游侠',healer:'药师'}
const choices=bossTactics[1].map((_,i)=>i)
const pairs=choices.flatMap(a=>choices.map(b=>[a,b]))

function input(s,style,delay,p=s.player) {
  const b=p.targetBoss===1?s.twin:s.boss
  const sword=p.job==='pendekar'
  const keys={x:0,z:0,attack:true,dodge:false,counter:false,dash:sword && s.time===0}
  if(style==='原地普攻')return keys
  if(style==='绕场普攻') {
    const angle=Math.atan2(p.x,p.z)
    return {...keys,x:Math.cos(angle),z:-Math.sin(angle)}
  }
  const dx=b.x-p.x,dz=b.z-p.z,d=Math.hypot(dx,dz)
  const retreat=style==='预警后撤' && (b.action==='pounce' || (b.action==='windup' && b.progress*b.duration>=delay))
  const follow=d>(sword?1.5:KITS[p.job].range-1)
  const speed=retreat?-1:follow?1:0
  if(d>0) {keys.x=speed*dx/d;keys.z=speed*dz/d}
  if(style==='主动防御' || style==='技能跟进') {
    const danger=style==='主动防御' && b.action==='windup' && b.progress>.78
    keys.dodge=!sword && danger && !p.dodgeCd
    keys.counter=!p.counterCd && (sword?danger:p.job==='healer'?p.hp<90:!s.shades.length)
    keys.dash=!p.dashCd && (sword?(s.time===0 || d>3):!s.shades.length)
  }
  return keys
}

// 依次模拟两种选招编号。若触发第 3、4 次询问，按相同顺序循环，模型延时按战斗时间计。
async function run(job,style,pair,delay=.25,latency=3) {
  const s=createBattle({opening:true,job})
  const watch=watchWindow(s)
  let pending,requests=0,hits=0
  const director=pair && bossDirector(()=>new Promise(resolve=>{
    pending={at:s.time+latency,resolve,choice:pair[requests++%pair.length]}
  }))
  for(let i=0;i<hz*90 && s.status==='playing';i++) {
    stepBattle(s,input(s,style,delay),1/hz)
    watch?.()
    director?.observe(s)
    if(pending && s.time>=pending.at) {
      pending.resolve(pending.choice)
      pending=undefined
      await Promise.resolve()
    }
    for(const e of s.events)if(e.type==='hit' && e.target==='player')hits++
  }
  director?.reset()
  return {status:s.status,hp:s.player.hp,hits,time:s.time,requests}
}

const report=[]
async function batch(label,job,style,delay,latency) {
  const local=await run(job,style,null,delay)
  const runs=await Promise.all(pairs.map(pair=>run(job,style,pair,delay,latency)))
  const avg=key=>(runs.reduce((sum,r)=>sum+r[key],0)/runs.length).toFixed(1)
  report.push({职业:labels[job],打法:label,本地:local.status,玩家胜:runs.filter(r=>r.status==='won').length,
    无伤胜:runs.filter(r=>r.status==='won' && !r.hits).length,超时:runs.filter(r=>r.status==='playing').length,
    平均受击:avg('hits'),平均余血:avg('hp'),平均秒数:avg('time'),平均询问:avg('requests')})
}
for(const job of Object.keys(KITS))for(const style of styles)await batch(style,job,style)
for(const reaction of [.15,.35,.45])await batch('后撤 '+reaction+' 秒','pendekar','预警后撤',reaction)
for(const wait of [0,7])await batch('后撤，选招耗时 '+wait+' 秒','pendekar','预警后撤',.25,wait)
console.log('每行先跑 1 局本地轮换，再统计 '+pairs.length+' 局固定选招组合。默认后撤反应时间 0.25 秒，模拟回复延迟 3 秒。')
console.table(report)

// 房主和客人的席位顺序都保留。两人各自根据自动锁定的目标作出反应。
function duo(job,ally,style,plans) {
  const s=createDuoBattle(job,ally)
  const watch=watchWindow(s)
  if(plans) {
    queueBossPlan(s,s.boss,plans[0])
    queueBossPlan(s,s.twin,plans[1])
  }
  let paired=false
  for(let i=0;i<hz*90 && s.status==='playing';i++) {
    stepDuoBattle(s,[input(s,style,.25),input(s,style,.25,s.partner)],1/hz)
    watch?.()
    if(s.boss.toyol?.response==='slamPair' || s.twin.toyol?.response==='slamPair')paired=true
  }
  return {status:s.status,hp:s.player.hp+s.partner.hp,both:!!(s.player.hp && s.partner.hp),paired}
}
const jobs=Object.keys(KITS)
function duoBatch(style,orders) {
  const runs=jobs.flatMap(job=>jobs.flatMap(ally=>orders.map(order=>duo(job,ally,style,order))))
  const won=runs.filter(r=>r.status==='won')
  return {打法:style,局数:runs.length,玩家胜:won.length,双人生还:won.filter(r=>r.both).length,合击起手:runs.filter(r=>r.paired).length,
    超时:runs.filter(r=>r.status==='playing').length,平均余血:(runs.reduce((sum,r)=>sum+r.hp,0)/runs.length).toFixed(1)}
}
const teamStyles=['跟进普攻','技能跟进','主动防御']
console.log('双人本地轮换，队伍满血 200。合击起手按第二只已开始追砸的局数统计。')
console.table(teamStyles.map(style=>duoBatch(style,[null])))
if(process.argv.includes('--pairs')) {
  console.log('双鬼各自预排一套连招，遍历全部职业与选招组合。')
  console.table(teamStyles.map(style=>duoBatch(style,pairs)))
}
if(pursuit) {
  console.log('仅统计该时刻仍在战斗的局数。可求援表示此后有一只小鬼存活且生命高于 20%。')
  console.table([false,true].map(duo=>{
    const rows=windows.filter(row=>row.duo===duo)
    const reached=t=>rows.filter(row=>row.time>=t).length
    const threshold=duo?PURSUIT.duoAt:PURSUIT.soloAt
    return {模式:duo?'双人':'单人',局数:rows.length,门槛秒数:threshold,达到门槛:reached(threshold),
      '30 秒':reached(30),'45 秒':reached(45),'60 秒':reached(60),可求援:rows.filter(row=>row.canCall).length}
  }))
}
