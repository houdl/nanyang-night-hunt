import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { createLakeBattle, createStiltBattle, createPursuitBattle, createPursuitAlley } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { battleClock } from '../src/ui/battleClock.ts'
import { combinedVictory, lakeHud, lakeOrders, lakeReport } from '../src/ui/lakeHud.ts'
import { enemyTitle, enemyIntent, lakeStrategy } from '../src/ui/enemies.ts'
import { startTourStage, trackTour, tourSummary } from '../src/game/tour.ts'
import { agentUsage, carryUsage } from '../src/game/agentUsage.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { combatCues } from '../src/audio/cues.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { petPlanner } from '../server/pet.mjs'

test('计时满 4 秒时战报和计时器都显示第 4 秒，跨分钟不提前进位',()=>{
  let t=0
  for(let i=0;i<240;i++)t+=1/60
  assert.equal(battleClock(t),'00:04')
  assert.equal(battleClock(60-1/60),'00:59')
  assert.equal(battleClock(60-1e-10),'01:00')
})

test('两端按各自位置预警，最终狂暴仍优先显示走位、打断和技能读条',()=>{
  const s=createLakeBattle()
  const read=(seat,touch=false)=>lakeOrders(fromMySeat(structuredClone(s),seat),touch,'进攻')
  assert.equal(enemyTitle(s,s.boss),'珍尼湖巨龙')
  assert.match(enemyIntent(s,s.boss),/巨龙苏醒/)
  assert.equal(read(0).mine,'攻龙首')
  assert.equal(read(0).can,false)
  assert.doesNotMatch(read(0).hint,/按 F/)
  Object.assign(s.player,{x:3,z:4})
  Object.assign(s.partner,{x:-4,z:1})
  Object.assign(s.lake,{phase:'dive',move:'wave',gapX:-4})
  Object.assign(s.boss,{action:'windup',targetX:3,targetZ:4})
  assert.equal(read(0).mine,'找缺口')
  assert.equal(read(1).mine,'守缺口')
  assert.equal(read(0).other,read(1).mine)
  assert.match(read(0).hint,/浪墙/)
  Object.assign(s.lake,{move:'doom',meter:63,goal:120,contributed:[true,false]})
  assert.match(enemyIntent(s,s.boss),/63 \/ 120/)
  assert.match(read(0).hint,/队友也要攻击投影/)
  assert.equal(read(1).mine,'打断')
  assert.match(read(1,true).hint,/点按普攻/)
  assert.equal(read(0).other,read(1).mine)
  s.lake.broken=[0]
  Object.assign(s.partner,{x:9,z:1})
  assert.equal(read(1).mine,'撤离')
  assert.match(read(1).hint,/湖心/)
  s.lake.phase='finish'
  s.lake.ready[1]=true
  assert.equal(read(1).can,false)
  assert.equal(read(1).mine,'撤离')
  assert.match(read(1).hint,/湖心/)
  assert.equal(read(0).can,true)
  assert.match(read(0).hint,/打断灭世/)
  assert.match(enemyIntent(s,s.boss),/灭世.*63 \/ 120.*秒/)
  assert.match(lakeStrategy(s).note,/灭世/)
  s.lake.move='mirror'
  assert.match(read(0).hint,/看倒影/)
})

test('最终狂暴可以继续攻击，合击按钮区分发起、响应和已响应。紧急提示不遮挡按钮',()=>{
  const s=createLakeBattle()
  const nodes={}
  const get=id=>nodes[id]??={classList:{add(){},toggle(){}}}
  const root={dataset:{},querySelector:get}
  const pull=get('#pull-rope')
  Object.assign(pull,{querySelector:get,getAttribute:k=>pull[k],setAttribute:(k,v)=>{pull[k]=v}})
  const draw=lakeHud(root,{project:p=>[p.x,p.z]},true,true)
  const render=(seat=0)=>draw(fromMySeat(structuredClone(s),seat),agentUsage().ally,'active','攻击')
  render()
  assert.ok(pull.hidden)
  s.lake.phase='finish'
  s.boss.action='chase'
  assert.equal(enemyIntent(s,s.boss),'最终狂暴')
  assert.match(lakeOrders(s,false,'攻击').hint,/继续攻击或按 F 合击/)
  render()
  assert.equal(get('#ally-source').textContent,'最终狂暴')
  assert.ok(!pull.hidden && !pull.disabled)
  assert.equal(pull['aria-label'],'双灵合击')
  assert.equal(get('#hint').textContent,'继续攻击或点按合击')
  s.lake.ready[0]=true
  s.time+=20
  render()
  assert.equal(pull['aria-label'],'已响应')
  assert.ok(pull.disabled)
  assert.match(get('#hint').textContent,/继续攻击和闪避/)
  assert.equal(get('#ally-task').textContent,'你 · 攻龙首')
  render(1)
  assert.ok(!pull.hidden && !pull.disabled)
  assert.equal(pull['aria-label'],'响应合击')
  assert.match(get('#hint').textContent,/队友已响应.*点按合击/)
  Object.assign(s.lake,{move:'wave',gapX:3})
  s.boss.action='windup'
  s.partner.x=-3
  render(1)
  assert.match(get('#hint').textContent,/→ .*缺口/)
  assert.equal(pull['aria-label'],'响应合击')
  assert.ok(!pull.hidden && !pull.disabled)
  s.partner.hp=0
  render(1)
  assert.ok(pull.hidden)
  assert.match(get('#hint').textContent,/观战/)
  s.status='won'
  render()
  assert.ok(pull.hidden)
  assert.equal(get('#hint').textContent,'')
})

test('最终狂暴的普通击杀不算合击，只有胜利且 combined 标记为真才播放双灵合击',()=>{
  const s=createLakeBattle()
  Object.assign(s.lake,{phase:'finish',ready:[true,true]})
  s.status='won'
  assert.equal(combinedVictory(s),false)
  s.lake.combined=true
  assert.equal(combinedVictory(s),true)
  s.status='playing'
  assert.equal(combinedVictory(s),false)
  s.status='lost'
  assert.equal(combinedVictory(s),false)
})

test('断链、破鳞、识破分身和打断灭世分别结算，收招后仍保留对应战报',()=>{
  const s=createLakeBattle(),log=battleLog()
  for(const [dragonMove,result] of Object.entries({storm:'已挣断',coil:'已破鳞',mirror:'已识破',doom:'已打断'})) {
    s.lake.move=dragonMove
    s.boss.action='windup'
    s.events=[{type:'dragonCast',dragonMove,target:'boss'}]
    s.time++
    log.observe(s)
    s.boss.action='pounce'
    s.events=[{type:'dragonBreak',dragonMove,target:'boss'}]
    s.time++
    log.observe(s)
    s.boss.action='recover'
    delete s.lake.move
    s.events=[]
    s.time++
    log.observe(s)
    assert.equal(log.boss[0].result,result)
  }
  assert.equal(log.boss.length,4)
})

test('巨龙的出招、预警、战报和音效一致，网络重复快照不重复结算',()=>{
  const s=createLakeBattle(),log=battleLog(),sounds=[]
  const audio=combatCues(id=>sounds.push(id))
  Object.assign(s.lake,{phase:'dive',move:'storm',executing:1,combo:1,follow:'mirror'})
  Object.assign(s.boss,{action:'windup',duration:1,targetX:s.player.x,targetZ:s.player.z})
  assert.match(enemyIntent(s,s.boss),/雷链/)
  assert.match(lakeOrders(s,false,'进攻').hint,/挣断雷链/)
  assert.match(lakeStrategy(s).note,/雷链 → 龙魂分身/)
  assert.equal(lakeStrategy(s).status,'AI 执行中')
  s.events=[{type:'dragonCast',dragonMove:'storm',target:'boss'}]
  s.time=1
  log.observe(s)
  audio(s,0)
  assert.ok(sounds.includes('lightning'))
  assert.equal(log.executingAI(0),true)
  assert.match(log.boss[0].name,/雷链/)
  s.time=2
  s.events=[{type:'hit',seat:0,target:'player',amount:13},{type:'hit',seat:1,target:'player',amount:8,flood:true}]
  s.boss.action='recover'
  delete s.lake.move
  delete s.lake.executing
  log.observe(s)
  assert.equal(log.boss.find(e=>e.name==='双生雷链').result,'−13')
  assert.equal(log.boss.find(e=>e.name==='湖水侵袭').result,'−8')
  s.time=3
  s.lake.broken.push(1)
  s.events=[{type:'collapse',target:'boss',x:4.8},{type:'dragonPhase',target:'boss'}]
  log.observe(s)
  log.observe(s)
  assert.equal(log.boss.filter(line=>line.name==='湖岸崩塌').length,1)
  assert.ok(!log.boss.some(line=>/小鬼|扑击/.test(line.name+line.detail)))
})

test('整趟只累计实际进入的关卡，不重复计算联战用量、再战与灵宠伤害',()=>{
  const s=createPursuitBattle('ranger','healer')
  startTourStage(s)
  s.time=30
  s.status='won'
  s.agentUsage=agentUsage()
  Object.assign(s.agentUsage.pet,{calls:1,total:100})
  s.events=[{type:'hit',target:'boss',amount:57,seat:0},{type:'hit',target:'boss',amount:56,seat:1}]
  trackTour(s)
  const alley=createPursuitAlley(s)
  alley.agentUsage=carryUsage(s.agentUsage)
  startTourStage(alley,s,true)
  alley.time=40
  Object.assign(alley.agentUsage.boss,{calls:1,total:12})
  alley.events=[{type:'sand',target:'player',seat:1}]
  trackTour(alley)
  const village=createStiltBattle()
  startTourStage(village,alley,true)
  village.time=45
  village.events=[{type:'hit',seat:1,target:'boss',amount:11,petMove:'dive',petFirst:true}]
  trackTour(village)
  const lake=createLakeBattle()
  startTourStage(lake,village,true)
  lake.time=5
  lake.events=[{type:'hit',seat:1,target:'boss',amount:999}]
  trackTour(lake)
  const retry=createLakeBattle()
  startTourStage(retry,lake)
  retry.time=60
  retry.events=[{type:'resonate',seat:1,target:'boss'},{type:'hit',seat:1,target:'boss',amount:44}]
  trackTour(retry)
  const meter=agentUsage()
  Object.assign(meter.boss,{calls:1,total:51,pending:1})
  const guest=fromMySeat(structuredClone(retry),1)
  const report=tourSummary(guest,1,meter)
  assert.deepEqual(report.times,[30,40,45,60])
  assert.equal(report.total,175)
  assert.deepEqual(report.usage,{tokens:163,calls:3,incomplete:true})
  assert.deepEqual(report.player,{damage:100,pet:11,xp:1,assists:2})
  const el={textContent:''}
  lakeReport(el,guest,1,meter)
  assert.match(el.textContent,/四关总用时.*175.0/)
  assert.match(el.textContent,/≥163 tokens/)
  startTourStage(retry)
  lakeReport(el,retry,0,meter)
  assert.match(el.textContent,/终章用时/)
  assert.doesNotMatch(el.textContent,/四关/)
})

test('巨龙与 AI 搭档共享战况，按阶段请求并丢弃跨阶段建议',async()=>{
  const s=createLakeBattle('ranger','healer'),samples=[]
  const first=Promise.withResolvers()
  const brain=bossDirector((data,signal)=>{samples.push({data,signal});return samples.length===1?first.promise:Promise.resolve(1)})
  brain.observe(s)
  s.time=.1
  brain.observe(s)
  s.time=1
  s.player.x-=1
  s.player.counterCd=2
  s.events=[{type:"heal",target:"player",seat:1},{type:"hit",target:"boss",petMove:"dive",seat:0}]
  brain.observe(s)
  assert.equal(samples[0].data.stage,4)
  assert.equal(samples[0].data.travel,1)
  assert.equal(samples[0].data.partner,'healer')
  assert.equal(samples[0].data.partnerDodges,0)
  assert.deepEqual(samples[0].data.recent,[])
  assert.equal(samples[0].data.casts,1)
  assert.equal(samples[0].data.radius,11)
  assert.equal(samples[0].data.heals,1)
  assert.equal(samples[0].data.petHits,1)
  s.events=[]
  s.lake.phase='dive'
  s.lake.cycle++
  s.time=5
  brain.observe(s)
  first.resolve(2)
  await flush()
  assert.ok(samples[0].signal.aborted)
  assert.equal(s.lake.tactic,undefined)
  s.time=9.5
  brain.observe(s)
  await flush()
  assert.equal(s.lake.tactic,1)
  assert.equal(s.lake.intel.pairGap,samples[1].data.pairGap)
  assert.match(lakeStrategy(s).note,/选招时/)
  assert.match(lakeStrategy(s).note,/雷链/)
  const calls=[]
  const companion=allyDirector(1,async data=>{calls.push(data);return 2})
  companion.input(s)
  s.time+=2.1
  companion.input(s)
  await flush()
  assert.equal(calls[0].stage,4)
  assert.equal(calls[0].broken,0)
  assert.equal(s.partner.allyTactic.source,'model')
  Object.assign(s.lake,{phase:'finish',cycle:4})
  s.boss.enraged=true
  delete s.lake.tactic
  brain.observe(s)
  assert.ok(!companion.input(s).interact)
  assert.equal(s.partner.allyTactic.source,'local')
  s.time+=6
  brain.observe(s)
  companion.input(s)
  await flush()
  assert.equal(calls.at(-1).phase,'finish')
  assert.equal(samples.at(-1).data.cycle,4)
  assert.equal(s.lake.tactic,1)
  assert.equal(s.partner.allyTactic.source,'model')
  companion.reset()
  brain.reset()
})

test('珍尼湖 Agent 仅接收固定摘要，碎岸、间距和队友战术参与缓存',async()=>{
  const calls=[]
  const planner=petPlanner({model:'test',endpoint:'https://example.invalid',key:'test'},async(_,req)=>{
    calls.push(JSON.parse(JSON.parse(req.body).messages[1].content))
    return Response.json({choices:[{message:{content:'{"choice":1}'}}]})
  })
  const data={stage:4,job:'ranger',cycle:1,broken:0,pairGap:4,casts:2,rage:false,radius:11,heals:1,petHits:2,gap:8,travel:3,
    dodges:1,attacks:2,hurt:0,hits:1,history:[0,0,0,0,0,0]}
  assert.equal(await planner.boss(data),1)
  assert.equal(await planner.boss(data),1)
  assert.match(calls[0].boss,/巨龙/)
  assert.equal(calls[0].choices.length,3)
  assert.equal(await planner.boss({...data,pairGap:8}),1)
  assert.equal(await planner.boss({...data,broken:1}),1)
  for(const diff of [{cycle:0},{broken:13},{radius:0},{heals:100},{petHits:-1},{pairGap:-1},{notes:'extra'},{stage:2}])
    assert.equal(await planner.boss({...data,...diff}),undefined)
  assert.equal(calls.length,3)
  const ally={stage:4,job:'healer',mate:'ranger',hp:100,allyHp:100,gap:4,mateGap:3,hits:3,hurt:1,cycle:1,
    broken:0,phase:'hunt',weak:false,rage:false,targeted:false}
  assert.equal(await planner.ally(ally),1)
  assert.equal(calls[3].choices[0].战术,'游走')
  assert.equal(await planner.ally({...ally,broken:13}),undefined)
  const pet={stage:4,job:'ranger',kind:'ranger',walk:3,chase:2,near:7,far:4,side:2,strikes:4,threats:1,
    hurt:1,dodges:0,ward:false,weak:true,history:data.history,team:{kind:'healer',move:null,same:true,tactic:0}}
  assert.equal(await planner.order(pet),1)
  assert.equal(calls[4].双宠配合.队友战术,'游走')
  const duo={...data,partner:'healer',partnerGap:2,partnerDodges:3,recent:['wave','breath']}
  assert.equal(await planner.boss(duo),1)
  assert.equal(calls[5].搭档.职业,'娘惹药师')
  assert.equal(calls[5].搭档.闪避,3)
  assert.deepEqual(calls[5].近期招式,['滔天巨浪','焚湖龙息'])
  assert.equal(await planner.boss({...duo,partnerDodges:2}),1)
  assert.equal(await planner.boss({...duo,recent:['wave']}),1)
  for(const diff of [{recent:['tail']},{recent:['wave','storm','doom']},{partner:'fake'},{partnerGap:-1}])
    assert.equal(await planner.boss({...duo,...diff}),undefined)
  assert.equal(calls.length,8)
  assert.equal(await planner.ally({...ally,cycle:4,phase:'finish',rage:true}),1)
  assert.equal(calls[8].阶段,'最终狂暴')
  assert.equal(await planner.boss({...duo,cycle:4,rage:true}),1)
  assert.equal(calls[9].阶段,'最终狂暴')
  assert.equal(calls[9].阶段首招,'延续攻势')
  assert.equal(await planner.boss({...duo,cycle:4,rage:false}),undefined)
  assert.equal(await planner.boss({...duo,cycle:5,rage:true}),undefined)
})
