import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { createStiltBattle, stepDuoBattle, STILTS } from '../src/game/combat.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { stiltOrders } from '../src/ui/stiltHud.ts'
import { enemyTitle, enemyIntent, stiltStrategy } from '../src/ui/enemies.ts'
import { stiltTask } from '../src/game/stilts.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { combatCues } from '../src/audio/cues.ts'
import { petPlanner } from '../server/pet.mjs'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
const advance=(s,brain,n)=>{
  for(let i=0;i<n;i++) {
    stepDuoBattle(s,[idle,idle],1/60)
    brain.observe(s)
  }
}

test('双方分工相反，灯架距离与 F 和触屏提示一致。战报和音效只记一次点灯',()=>{
  const s=createStiltBattle()
  const read=(seat,touch=false)=>stiltOrders(fromMySeat(structuredClone(s),seat),touch,'合击')
  assert.equal(enemyTitle(s,s.boss),'飞头降')
  assert.match(enemyIntent(s,s.boss),/追击你/)
  assert.equal(read(0).mine,read(1).mate)
  assert.equal(read(1).mine,'点灯')
  Object.assign(s.partner,s.stilts.lamp)
  assert.equal(read(1).canLight,false)
  s.boss.z=s.stilts.body.z+STILTS.lure+.02
  assert.match(read(1).hint,/按 F/)
  assert.match(read(1,true).hint,/点按/)
  assert.equal(read(0).canLight,false)
  const log=battleLog()
  const sounds=[]
  const play=combatCues(id=>sounds.push(id))
  const spells=new Set()
  for(let i=0;i<60*15 && s.stilts.phase!=='exposed';i++){
    stepDuoBattle(s,[idle,{...idle,interact:true}],1/60)
    log.observe(s)
    play(s,0)
    if(s.stilts.cast && s.stilts.light===1){
      spells.add(s.stilts.cast.move)
      assert.doesNotMatch(enemyIntent(s,s.boss),/扑击|回返|合体失衡/)
    }
  }
  assert.deepEqual([...spells],['thread','walker'])
  assert.equal(sounds.filter(x=>x==='ward').length,1)
  assert.equal(log.boss.filter(r=>r.name==='引魂灯').length,1)
  assert.ok(log.boss.every(r=>!r.detail.includes('小鬼')))
  assert.equal(log.boss.find(r=>r.name==='血丝缠绕').result,'未化解')
  assert.match(log.boss.find(r=>r.name==='血丝缠绕').detail,/你 −18/)
  assert.equal(log.boss.filter(r=>r.name==='无头行尸').length,1)
  assert.equal(read(1).mine,'集火')
  assert.match(enemyIntent(s,s.boss),/合体失衡/)
})

test('一人倒地后，灵宠和双方界面都跟随幸存者从引头切换为点灯',()=>{
  const s=createStiltBattle()
  const read=seat=>stiltOrders(fromMySeat(structuredClone(s),seat),false,'合击')
  s.player.hp=0
  stepDuoBattle(s,[idle,idle],1/60)
  assert.equal(read(0).mate,'引开飞头')
  assert.equal(stiltTask(s,1),'lure')
  s.boss.z=s.stilts.body.z+STILTS.lure+.1
  stepDuoBattle(s,[idle,idle],1/60)
  Object.assign(s.boss,s.stilts.body)
  Object.assign(s.partner,s.stilts.lamp)
  assert.equal(read(0).mate,'点灯')
  assert.equal(read(1).canLight,true)
  assert.equal(stiltTask(s,1),'light')
  stepDuoBattle(s,[idle,{...idle,interact:true}],1/60)
  assert.equal(stiltTask(s,1),'strike')
  assert.equal(read(0).mate,'回身迎击')
})

test('飞头降按月印目标预选，预警与命中由模拟负责，点灯后拒绝迟到的答复',async()=>{
  const s=createStiltBattle('ranger','healer')
  const plan=Promise.withResolvers(),calls=[]
  const brain=bossDirector((o,signal)=>{calls.push({o,signal});return plan.promise})
  advance(s,brain,50)
  assert.equal(calls.length,1)
  const [{o,signal}]=calls
  assert.equal(o.stage,3)
  assert.equal(o.job,'ranger')
  assert.equal(o.planning,false)
  assert.equal(o.cycle,1)
  Object.assign(s.partner,s.stilts.lamp)
  s.boss.z=s.stilts.body.z+STILTS.lure+.1
  stepDuoBattle(s,[idle,{...idle,interact:true}],1/60)
  brain.observe(s)
  assert.ok(signal.aborted)
  plan.resolve(2)
  await flush()
  assert.equal(s.stilts.tactic,undefined)
  brain.reset()
})

test('失衡时预选的是下轮搭档，建议可跨越换印保留且只执行一次',async()=>{
  const s=createStiltBattle('pendekar','ranger')
  s.stilts.phase='exposed'
  s.stilts.light=1
  Object.assign(s.boss,{action:'stunned',duration:STILTS.exposeTime,progress:0})
  const pending=Promise.withResolvers(),calls=[]
  const brain=bossDirector(data=>{calls.push(data);return pending.promise})
  advance(s,brain,80)
  assert.equal(calls.length,1)
  assert.equal(calls[0].job,'ranger')
  assert.equal(calls[0].planning,true)
  assert.equal(calls[0].cycle,2)
  assert.match(stiltStrategy(s,true).note,/筹划下轮/)
  advance(s,brain,196)
  assert.equal(s.stilts.marked,1)
  pending.resolve(0)
  await flush()
  assert.equal(s.stilts.tactic,0)
  assert.equal(stiltStrategy(s,false).status,'AI 已选招')
  advance(s,brain,60)
  assert.equal(s.stilts.cast.move,'thread')
  assert.equal(s.boss.skill,undefined)
  assert.equal(s.stilts.executing,0)
  assert.equal(stiltStrategy(s,false).status,'AI 执行中')
  assert.equal(s.stilts.tactic,undefined)
  const log=battleLog()
  log.observe(s)
  assert.equal(log.executingAI(0),true)
  assert.equal(calls.length,1)
  brain.reset()
})

test('高脚屋的三种模型共用服务，提示、字段校验、战况缓存都区分关卡与分工',async()=>{
  const requests=[]
  const plan=petPlanner({key:'test',model:'test',endpoint:'https://example.invalid'},async(_,req)=>{
    requests.push(JSON.parse(JSON.parse(req.body).messages[1].content))
    return Response.json({choices:[{message:{content:'{"choice":1}'}}]})
  })
  const s=createStiltBattle('pendekar','ranger')
  const observations=[]
  const brain=bossDirector(o=>{observations.push(o);return plan.boss(o)})
  advance(s,brain,50)
  await flush()
  assert.equal(s.stilts.tactic,1)
  const data=observations[0]
  assert.equal(await plan.boss(data),1)
  assert.equal(requests.length,1)
  assert.match(requests[0].boss,/飞头降/)
  assert.equal(requests[0].choices.length,3)
  assert.equal(await plan.boss({...data,planning:true}),1)
  assert.equal(requests.length,2)
  for(const bad of [{planning:0},{cycle:-1},{lampGap:100},{text:'extra'},{stage:1}])
    assert.equal(await plan.boss({...data,...bad}),undefined)
  const ally=allyDirector(1,plan.ally)
  ally.input(s)
  s.time+=2.1
  ally.input(s)
  await flush()
  assert.equal(s.partner.allyTactic.source,'model')
  assert.equal(requests[2].自己有月印,false)
  assert.equal(requests[2].choices[0].战术,'引魂')
  const pet={stage:3,kind:'ranger',job:'ranger',walk:3,chase:4,near:8,far:3,side:1,strikes:2,
    threats:1,hurt:0,dodges:0,ward:false,weak:false,history:[0,0,0,0,0,0],stiltRole:'light'}
  assert.equal(await plan.order(pet),1)
  assert.equal(requests[3].主人分工,'点亮引魂灯')
  assert.equal(await plan.order({...pet,stiltRole:'strike'}),1)
  assert.equal(requests[4].主人分工,'合体集火')
  assert.equal(await plan.order({...pet,stiltRole:'other'}),undefined)
  assert.equal(await plan.order({...pet,stage:1}),undefined)
  assert.equal(requests.length,5)
  brain.reset()
  ally.reset()
})
