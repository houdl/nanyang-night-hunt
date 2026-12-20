import test from 'node:test'
import assert from 'node:assert/strict'
import { battleLog } from '../src/game/battleLog.ts'
import { queueBossPlan } from '../src/game/bossTactics.ts'
import { ALLEY,createBattle,createDuoBattle,createAlleyBattle,stepDuoBattle,bosses } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle={x:0,z:0},attack={...idle,attack:true}
function tick(s,log,keys=idle,ally=idle) {
  stepDuoBattle(s,[keys,ally],1/60)
  log.observe(s)
}
function until(s,log,done) {
  for(let i=0;i<1800 && s.status==='playing';i++) {
    tick(s,log)
    if(done())return
  }
  assert.fail('等待战报超时 '+JSON.stringify(log))
}
function close(s) {
  s.shades=[]
  for(const b of bosses(s)) Object.assign(b,{z:2,action:'recover',duration:60})
  return s
}

test('双目标三段伤害按一次出击记账，排招、起手和首次命中的经验对应同一只灵宠',()=>{
  const log=battleLog(),s=close(createDuoBattle('bomoh','ranger'))
  s.boss.x=-1
  s.twin.x=1
  s.player.petOrder={move:'dust',source:'agent',until:6}
  log.observe(s)
  assert.equal(log.pet[0].result,'已排招')
  tick(s,log,attack)
  until(s,log,()=>!!s.player.petAttack)
  assert.equal(log.pet[0].result,'起手')
  until(s,log,()=>!s.player.petAttack)
  assert.equal(log.pet.length,1)
  assert.equal(log.pet[0].name,'流萤粉')
  assert.equal(log.pet[0].result,'−12')
  assert.match(log.pet[0].detail,/你的星翎.*AI.*XP \+1.*金瞳 −6.*紫瞳 −6/)
  assert.equal(log.pet[0].detail.match(/XP/g).length,1)
  assert.equal(log.boss.length,0)
})

test('联机按三个模拟步合一帧，客机同职业双宠能区分施法者、来源和命中，重复帧不计两遍',()=>{
  const log=battleLog(),s=close(createDuoBattle('ranger','ranger'))
  s.partner.petOrder={move:'claw',source:'memory',until:5}
  for(let i=0;i<40;i++) {
    const events=[]
    for(let j=0;j<3;j++) {
      stepDuoBattle(s,[attack,attack],1/60)
      events.push(...s.events)
    }
    const snapshot=fromMySeat(structuredClone({...s,events}),1)
    const before=structuredClone(snapshot)
    log.observe(snapshot)
    const revision=log.revision
    log.observe(structuredClone(snapshot))
    assert.equal(log.revision,revision)
    assert.deepEqual(snapshot,before)
  }
  assert.equal(log.pet.length,2)
  const own=log.pet.find(e=>e.name==='焰爪连撕')
  const other=log.pet.find(e=>e.name==='破空啄')
  assert.match(own.detail,/你的赤焰.*记忆.*紫瞳 −6/)
  assert.match(other.detail,/队友的翠哨.*本地.*金瞳 −6/)
  assert.equal(own.result,'−6')
  assert.equal(other.result,'−6')
})

test('双宠接招在两端显示真实招式和归属，战报不额外计算一次出击',()=>{
  const logs=[battleLog(),battleLog()], s=close(createAlleyBattle())
  for(let i=0;i<110;i++) {
    stepDuoBattle(s,[attack,attack],1/60)
    logs.forEach((log,seat)=>log.observe(fromMySeat(structuredClone(s),seat)))
  }
  for(const [seat,log] of logs.entries()) {
    assert.equal(log.pet.length,2)
    const follow=log.pet.find(e=>e.name==='季风旋')
    assert.match(follow.detail,seat ? /你的翠哨.*接赤焰的焰爪连撕.*XP/ : /队友的翠哨.*接赤焰的焰爪连撕.*XP/)
    assert.equal(follow.result,'−6')
  }
})

test('过期未执行、被护盾拦挡、中断和落空均不计命中经验',()=>{
  for(const outcome of ['未出手','被挡','中断','落空']) {
    const log=battleLog(),s=close(createBattle({job:'ranger'}))
    s.boss.z=0
    s.player.petOrder={move:'feathers',source:'agent',until:2}
    log.observe(s)
    if(outcome==='未出手')until(s,log,()=>s.time>2)
    else {
      tick(s,log,attack)
      until(s,log,()=>s.player.petAttack?.progress>.42)
      if(outcome==='被挡')s.boss.ward=1.6
      if(outcome==='中断')s.orb={x:2,z:4,readyAt:s.time,amount:10}
      if(outcome==='落空')s.boss.x=5
      until(s,log,()=>!s.player.petAttack)
    }
    assert.equal(log.pet.length,1)
    assert.equal(log.pet[0].result,outcome)
    assert.doesNotMatch(log.pet[0].detail,/XP/)
  }
})

test('首领在扑击时用暗影盾拦截玩家弹体，不把扑击记成被挡',()=>{
  const s=createBattle({job:'ranger'}),log=battleLog()
  until(s,log,()=>s.boss.action==='windup')
  s.time+=1/60
  s.events=[{type:'block',target:'boss',ability:'arrow'}]
  log.observe(s)
  assert.equal(log.boss[0].result,'起手')
  assert.doesNotMatch(log.boss[0].detail,/暗影盾/)
})

test('双鬼分别记近战格挡与反击，暗影盾挡弹不算挡刀，原 AI 连招仍待执行',()=>{
  const s=close(createDuoBattle()),log=battleLog()
  const {boss:b,twin}=s
  queueBossPlan(s,b,2)
  b.action=twin.action='guard'
  log.observe(s)
  assert.equal(log.boss.filter(row=>row.name==='近战格挡' && row.result==='起手').length,2)
  s.time+=.5
  Object.assign(b,{action:'windup',skill:'claws',toyol:{response:'riposte'}})
  twin.action='recover'
  s.events=[
    {type:'block',target:'boss',bossId:1,ability:'dart'},
    {type:'block',target:'boss',bossId:1,petMove:'feathers'},
    {type:'block',target:'boss',bossId:0,seat:1},
  ]
  log.observe(s)
  const revision=log.revision
  log.observe(structuredClone(s))
  assert.equal(log.revision,revision)
  const [counter,miss,guard,queued]=log.boss
  assert.equal(guard.result,'挡住')
  assert.match(guard.detail,/金瞳.*本地反制.*队友/)
  assert.equal(miss.result,'落空')
  assert.match(miss.detail,/紫瞳/)
  assert.equal(counter.name,'格挡反击')
  assert.equal(counter.result,'起手')
  assert.equal(log.executingAI(0),false)
  assert.equal(queued.result,'已排招')
  s.time+=1
  b.action='recover'
  s.events=[{type:'hit',target:'player',amount:17,bossId:0,seat:1}]
  log.observe(s)
  assert.equal(guard.result,'挡住')
  assert.equal(counter.result,'−17')
  assert.match(counter.detail,/本地反制.*队友 −17/)
  s.time+=1
  delete b.toyol.response
  b.action='windup'
  b.plan.step=1
  s.events=[]
  log.observe(s)
  assert.match(log.boss[0].detail,/AI 裂爪压阵 1\/2/)
  assert.equal(log.executingAI(0),true)
})

test('守势遭背击、失衡或击杀时记为被打断，不虚报反击',()=>{
  for(const action of ['recover','stunned','dead']){
    const s=createBattle(),log=battleLog()
    s.boss.action='guard'
    log.observe(s)
    s.time+=.6
    s.boss.action=action
    s.events=[{type:'hit',target:'boss',amount:10,...(action==='recover'?{}:{ability:'dart'})}]
    log.observe(s)
    assert.deepEqual(log.boss.map(e=>[e.name,e.result]),[['近战格挡','被打断']])
  }
})

test('两名剑客同帧正面命中只出一次反击，其中一人绕后破防则取消反击',()=>{
  for(const rear of [true,false]) {
    const s=close(createDuoBattle()),log=battleLog()
    Object.assign(s.boss,{action:'guard',duration:1,progress:.5,x:0,yaw:0})
    s.twin.x=8
    if(rear)Object.assign(s.partner,{x:0,z:0})
    log.observe(s)
    for(let i=0;i<20 && s.boss.action==='guard';i++)tick(s,log,attack,attack)
    const guard=log.boss.at(-1)
    assert.equal(guard.result,rear?'被打断':'挡住')
    assert.match(guard.detail,rear?/挡下你的剑招/:/挡下两人的剑招/)
    assert.equal(log.boss.filter(e=>e.name==='格挡反击').length,rear?0:1)
  }
})

test('双鬼分别排招，教学扑击及之后的常规招式不冒充 AI，两步各有自己的结果',()=>{
  const log=battleLog(),s=createDuoBattle()
  queueBossPlan(s,s.boss,2)
  queueBossPlan(s,s.twin,1)
  log.observe(s)
  assert.ok(log.boss.every(e=>e.result==='已排招'))
  until(s,log,()=>s.status==='lost')
  const revision=log.revision
  log.observe(structuredClone(s))
  assert.equal(log.revision,revision)
  assert.equal(log.boss.filter(e=>e.result==='已排招').length,2)
  assert.equal(log.boss.filter(e=>e.detail.includes('AI')).length,6)
  assert.ok(log.boss.filter(e=>e.name.endsWith('扑击')).every(e=>e.detail.includes('本地')))
  const claw=log.boss.find(e=>e.detail.includes('裂爪压阵 1/2'))
  assert.equal(claw.name,'裂月爪')
  assert.equal(claw.result,'−34')
  assert.match(claw.detail,/金瞳.*你 −17.*队友 −17/)
  assert.ok(log.boss.some(e=>e.name==='裂月爪' && /紫瞳.*环刃封路 2\/2/.test(e.detail)))
})

test('本地反制插队时单独记录触发原因、四招与结果，预定的 AI 连招随后恢复',()=>{
  const log=battleLog(),s=createBattle(),b=s.boss
  b.attacks=2
  b.toyol={misses:2,retreats:2,intercepts:0}
  queueBossPlan(s,b,1)
  log.observe(s)
  tick(s,log)
  assert.equal(log.boss[0].name,'闪现封路')
  assert.equal(log.boss[0].result,'起手')
  assert.match(log.boss[0].detail,/本地反制 1\/4.*后撤.*落空 2 次/)
  assert.equal(log.executingAI(0),false)
  until(s,log,()=>b.plan.step===1)
  const counter=log.boss.filter(row=>row.detail.includes('本地反制')).reverse()
  assert.deepEqual(counter.map(row=>row.name),['闪现封路','噬灵环','裂月爪','窃能扑击'])
  assert.ok(counter.every((row,i)=>row.detail.includes((i+1)+'/4') && row.result!=='起手'))
  assert.equal(log.executingAI(0),true)
  assert.match(log.boss[0].detail,/AI 环刃封路 1\/2/)
  until(s,log,()=>b.plan.step===2)
  assert.equal(log.executingAI(0),true)
  assert.match(log.boss[0].detail,/AI 环刃封路 2\/2/)
  until(s,log,()=>b.action==='recover')
  assert.equal(log.executingAI(0),false)
})

test('反制途中追加的绕圈闪现计为本地追击，不重复记为第一招封路',()=>{
  const log=battleLog(),s=createBattle(),b=s.boss
  Object.assign(b,{action:'windup',skill:'blink'})
  b.toyol={misses:3,retreats:0,intercepts:1,predictedOrbit:true,ambush:{reason:'miss',step:2}}
  log.observe(s)
  assert.equal(log.boss[0].name,'闪现偷袭')
  assert.match(log.boss[0].detail,/本地 · 绕圈预判/)
  assert.doesNotMatch(log.boss[0].detail,/反制|AI/)
})

test('折返滑行的去程和回程合为一次，随后同名滑行属于本地轮换',()=>{
  const log=battleLog(),s=createAlleyBattle()
  queueBossPlan(s,s.boss,1)
  log.observe(s)
  until(s,log,()=>s.status==='lost')
  const rows=log.boss.filter(e=>e.name==='折返滑行')
  assert.equal(rows.length,2)
  assert.match(rows[1].detail,/油鬼仔.*AI 油浪折返 2\/2.*你 −48/)
  assert.match(rows[1].detail,/蓝影佯攻.*留下油污.*回冲锁定你/)
  assert.equal(rows[1].detail.match(/留下油污/g).length,1)
  assert.equal(rows[1].result,'−48')
  assert.match(rows[0].detail,/本地.*队友 −48/)
  assert.match(rows[0].detail,/回冲锁定队友/)
  assert.ok(!log.boss.some(e=>e.name==='回身反冲'))
})

test('站桩反制与紧接着的同名 AI 油浪分开计伤，客机显示正确的站桩目标',()=>{
  const s=createAlleyBattle('ranger','pendekar'),b=s.boss
  const log=battleLog(),guest=battleLog()
  queueBossPlan(s,b,1)
  log.observe(s)
  for(let i=0;i<600 && !b.oilCounter;i++)tick(s,log,attack)
  assert.ok(b.oilCounter)
  assert.equal(b.plan.step,0)
  assert.equal(log.executingAI(0),false)
  guest.observe(fromMySeat(structuredClone(s),1))
  assert.match(guest.boss[0].detail,/本地反制.*站桩.*锁定队友/)
  until(s,log,()=>b.plan.step===1)
  const [ai,counter]=log.boss
  assert.equal(counter.name,'三重油浪')
  assert.match(counter.detail,/本地反制.*站桩.*锁定你/)
  assert.equal(counter.result,'−'+ALLEY.counterDamage)
  assert.equal(ai.name,counter.name)
  assert.equal(ai.result,'起手')
  assert.match(ai.detail,/AI 油浪折返 1\/2/)
  assert.equal(log.executingAI(0),true)
})

test('油鬼仔狂暴三连击每段单独结算，沙地打断不虚报后两段，两者都不抢 AI 排招',()=>{
  for(const sand of [false,true]) {
    const log=battleLog(),s=createAlleyBattle(),b=s.boss
    Object.assign(b,{enraged:true,hp:200,attacks:1})
    queueBossPlan(s,b,0)
    log.observe(s)
    tick(s,log,{...idle,interact:sand})
    until(s,log,()=>b.frenzy===1)
    assert.equal(log.executingAI(0),false)
    until(s,log,()=>b.plan.step===1)
    const rows=log.boss.filter(e=>e.detail.includes('本地狂暴连击')).reverse()
    assert.deepEqual(rows.map(e=>e.name),sand?['高速滑行']:['高速滑行','黑油旋刃','三重油浪'])
    assert.ok(rows.every((e,i)=>e.detail.includes((i+1)+'/3') && e.result!=='起手'))
    if(sand)assert.equal(rows[0].result,'滑倒')
    else assert.match(rows[0].detail,/留下油污/)
    assert.ok(rows.slice(1).every(e=>!e.detail.includes('油污')))
    assert.match(log.boss[0].detail,/AI 旋刃截击 1\/2/)
    assert.equal(log.executingAI(0),true)
  }
})

test('区分玩家格挡、走出范围、失衡打断及铺沙截停，灵宠结果不计给首领',()=>{
  for(const outcome of ['被挡','落空','被打断','滑倒']) {
    const log=battleLog(),s=outcome==='滑倒' ? createAlleyBattle() : createBattle()
    if(s.alley)tick(s,log,{...idle,interact:true})
    else {
      Object.assign(s.boss,{attacks:3,z:2})
      tick(s,log)
      if(outcome==='被打断') {
        s.boss.stagger=99
        tick(s,log,attack)
      } else if(outcome==='落空')s.player.x=7
      else {
        until(s,log,()=>s.boss.progress>.8)
        tick(s,log,{...idle,counter:true})
      }
    }
    until(s,log,()=>['stunned','recover'].includes(s.boss.action))
    assert.equal(log.boss.length,1)
    assert.equal(log.boss[0].result,outcome)
  }
})

test('只保留最新 60 条，重置清空两个列表并刷新版本',()=>{
  const log=battleLog(),s=createBattle()
  for(let i=1;i<=63;i++) {
    s.time=i
    s.boss.action='windup'
    s.player.petOrder={source:'agent',move:'claw',until:i+2}
    log.observe(s)
    s.time+=.5
    s.boss.action='recover'
    log.observe(s)
  }
  for(const rows of [log.boss,log.pet]){
    assert.equal(rows.length,60)
    assert.equal(rows[0].time,63)
    assert.equal(rows.at(-1).time,4)
  }
  const revision=log.revision
  log.reset()
  assert.ok(log.revision>revision)
  assert.equal(log.pet.length+log.boss.length,0)
})
