import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {createBattle,createDuoBattle,createAlleyBattle,createStiltBattle,createLakeBattle,stepBattle,stepDuoBattle} from '../src/game/combat.ts'
import {bossDirector} from '../src/game/bossDirector.ts'

const hit=(target,seat=0,bossId=0)=>({type:'hit',target,seat,bossId,amount:10})
const empty=[0,0,0,0,0,0]

test('双鬼分席观察，只统计对应首领和目标的交手，排除幻影和灵宠，数据限幅',async()=>{
  const s=createDuoBattle('ranger','healer')
  const calls=[]
  const d=bossDirector(async o=>{calls.push(o);return o.job==='ranger' ? 0 : 2})
  d.observe(s)
  s.time=3
  d.observe(s)
  s.shades.length=0
  s.events=[hit('player')]
  d.observe(s)
  s.time=4
  s.player.x+=3
  s.player.z+=4
  s.player.dodgeCd=1
  s.partner.x+=101
  s.boss.attacks++
  s.twin.attacks+=2
  s.twin.toyol={misses:3,retreats:2,intercepts:1,start:{x:1,z:1,yaw:0}}
  s.events=[hit('boss'),hit('boss',1),hit('boss',0,1),hit('player',1,1),
    {...hit('boss',1,1),petMove:'charge'}]
  d.observe(s)
  assert.deepEqual(calls,[])
  s.time=5
  s.events=[]
  d.observe(s)
  const gap=Math.round(Math.hypot(s.player.x-s.boss.x,s.player.z-s.boss.z))
  assert.deepEqual(calls,[
    {stage:1,job:'ranger',gap,travel:5,dodges:1,hits:1,attacks:1,hurt:0,history:empty,
      phase:0,misses:0,retreats:0,intercepts:0,
      team:{self:0,playerGap:22,allyAction:'chase',allyMove:null,allyNext:null}},
    {stage:1,job:'healer',gap:99,travel:99,dodges:0,hits:0,attacks:2,hurt:1,history:empty,
      phase:0,misses:3,retreats:2,intercepts:1,
      team:{self:1,playerGap:22,allyAction:'chase',allyMove:null,allyNext:null}},
  ])
  await flush()
  assert.deepEqual(s.boss.plan,{choice:0,step:0})
  assert.deepEqual(s.twin.plan,{choice:2,step:0})
})

test('同伴正在蓄力与已排下一招分别采样，等待回复不锁定落点，独自作战不发配合信息',async()=>{
  for(const together of [true,false]) {
    const s=createDuoBattle(),calls=[],pending=Promise.withResolvers()
    const d=bossDirector(data=>{calls.push(data);return pending.promise})
    s.shades=[]
    s.player.x=-1.6
    s.partner.x=1.6
    const mate=s.twin
    if(!together)mate.hp=0
    d.observe(s)
    s.time=2.1
    s.boss.attacks=2
    Object.assign(mate,{action:'windup',skill:'slam',plan:{choice:0,step:1}})
    d.observe(s)
    assert.equal(calls.length,1)
    if(together)assert.deepEqual(calls[0].team,{self:0,playerGap:3.2,allyAction:'windup',allyMove:'slam',allyNext:'pounce'})
    else assert.equal(calls[0].team,undefined)
    s.partner.x=8
    mate.plan.step=2
    const idle={x:0,z:0}
    stepDuoBattle(s,[idle,idle],1/60)
    const before=structuredClone(s.boss)
    pending.resolve(1)
    await flush()
    assert.deepEqual(s.boss,{...before,plan:{choice:1,step:0}})
    if(together)assert.equal(calls[0].team.allyNext,'pounce')
    d.reset()
  }
})

test('两关真实模拟在常态下持续询问，完整连招中的多段命中仅计一次',async()=>{
  for(const s of [createBattle(),createAlleyBattle()]) {
    s.player.hp=s.player.maxHp=1000
    if(s.partner)s.partner.hp=s.partner.maxHp=1000
    const calls=[]
    const d=bossDirector(async o=>{
      calls.push({o,time:s.time,step:s.boss.plan?.step,action:s.boss.action})
      return 1
    })
    const idle={x:0,z:0}
    for(let n=0;n<60*33;n++) {
      if(s.partner)stepDuoBattle(s,[idle,idle],1/60)
      else stepBattle(s,idle,1/60)
      d.observe(s)
      if(n%10===0)await flush()
    }
    assert.equal(calls.length,4)
    const [first,second]=calls
    assert.equal(first.o.stage,s.alley?2:1)
    assert.equal('phase' in first.o,!s.alley)
    assert.ok(first.time>=2 && first.time<2.1)
    assert.deepEqual(first.o.history,empty)
    for(let i=1;i<calls.length;i++)assert.ok(Math.abs(calls[i].time-calls[i-1].time-8)<.02)
    assert.deepEqual(second.o.history,[0,0,1,1,0,0])
    assert.deepEqual(calls[2].o.history,[0,0,2,2,0,0])
  }
})

function engage(d,s) {
  d.observe(s)
  s.time+=2
  s.boss.attacks++
  d.observe(s)
}

test('四关使用同一套 8/5/3 秒节奏，阶段变化不重置上次发问时间，不要求额外受击或截击',async()=>{
  for(const s of [createBattle(),createAlleyBattle(),createStiltBattle(),createLakeBattle()]) {
    const calls=[], b=s.boss
    const d=bossDirector(async o=>{calls.push(s.time)})
    async function observe(time) {
      s.time=time
      d.observe(s)
      await Promise.resolve()
    }
    d.observe(s)
    b.attacks=2
    await observe(.1)
    await observe(2)
    await observe(9.99)
    await observe(10)
    b.hp=b.maxHp*.6
    if(s.lake)Object.assign(s.lake,{phase:'dive',cycle:2})
    await observe(11)
    await observe(14.99)
    await observe(15)
    await observe(20)
    b.hp=b.maxHp*.3
    b.enraged=true
    if(s.lake)Object.assign(s.lake,{phase:'rage',cycle:3})
    await observe(21)
    await observe(22.99)
    await observe(23)
    if(s.lake)Object.assign(s.lake,{phase:'finish',cycle:4})
    await observe(24)
    await observe(26)
    await observe(29)
    assert.deepEqual(calls,[2,10,15,20,23,26,29])
  }
})

test('双鬼分别计算间隔，慢回复不重发、不补发，另一只仍按自己的血量选招',async()=>{
  const s=createDuoBattle(),calls=[[],[]],pending=Promise.withResolvers()
  s.shades=[]
  const d=bossDirector(async o=>{
    const id=o.team.self
    calls[id].push(s.time)
    if(!id && calls[id].length===1)return pending.promise
  })
  d.observe(s)
  s.boss.attacks=s.twin.attacks=2
  s.boss.enraged=true
  s.boss.hp=20
  for(const time of [2,5,8,10,11]) {
    s.time=time
    d.observe(s)
    await flush()
  }
  assert.deepEqual(calls,[[2],[2,10]])
  pending.resolve(1)
  await flush()
  for(const time of [12,12.01,14.99,15]) {
    s.time=time
    d.observe(s)
    await flush()
  }
  assert.deepEqual(calls,[[2,12,15],[2,10]])
  d.reset()
})

test('油鬼仔三连中只保留最新预选，旧连招收招前不替换，过期建议不执行',async()=>{
  for(const expired of [false,true]) {
    const s=createAlleyBattle(),b=s.boss
    b.enraged=true
    b.hp=20
    let count=0
    const d=bossDirector(async()=>[1,0,2][count++])
    engage(d,s)
    await flush()
    const first=b.plan
    b.action='windup'
    first.step=1
    s.time=3
    d.observe(s)
    first.step=2
    s.time=5
    d.observe(s)
    await flush()
    assert.equal(b.plan,first)
    b.frenzy=1
    s.time=8
    d.observe(s)
    await flush()
    assert.equal(count,3)
    assert.equal(b.plan,first)
    delete b.frenzy
    b.action='recover'
    s.time=expired?23:9
    d.observe(s)
    assert.deepEqual(b.plan,expired?first:{choice:2,step:0})
    d.reset()
  }
})

test('点灯后可以提前准备下一轮，不能抢掉飞头当前施法或回返过程',async()=>{
  const s=createStiltBattle('pendekar','ranger'),h=s.stilts,calls=[]
  const d=bossDirector(async o=>{calls.push(o);return 2})
  Object.assign(h,{light:1,casts:2,executing:1})
  for(const time of [0,.1,1]){s.time=time;d.observe(s)}
  await flush()
  assert.deepEqual(calls.map(o=>[o.cycle,o.job,o.planning]),[[2,'ranger',true]])
  assert.equal(h.tactic,undefined)
  delete h.executing
  h.phase='return'
  s.time=2
  d.observe(s)
  assert.equal(h.tactic,undefined)
  h.phase='exposed'
  s.time=3
  d.observe(s)
  assert.equal(h.tactic,2)
  assert.equal(calls.length,1)
})

test('巨龙常规换席可以保留起手，原目标倒地时丢弃；不改写在途追击与命中归属',async()=>{
  for(const dead of [false,true]) {
    const s=createLakeBattle(),h=s.lake
    const answer=Promise.withResolvers()
    const d=bossDirector(()=>answer.promise)
    s.boss.attacks=0
    d.observe(s)
    s.time=1
    d.observe(s)
    s.boss.attacks++
    if(dead)s.player.hp=0
    Object.assign(h,{executing:1,combo:1,follow:'wave'})
    s.time=2
    d.observe(s)
    answer.resolve(2)
    await flush()
    assert.equal(h.tactic,undefined)
    assert.equal(h.follow,'wave')
    assert.equal(h.executing,1)
    delete h.follow
    delete h.executing
    delete h.combo
    s.time=3
    d.observe(s)
    assert.equal(h.tactic,dead?undefined:2)
    d.reset()
  }
})

test('油鬼仔分席投影走位，换目标与首领滑行不计入玩家主动靠近，只传汇总状态',async()=>{
  const s=createAlleyBattle('ranger','healer'), b=s.boss, calls=[]
  const d=bossDirector(async o=>{calls.push(o)})
  Object.assign(s.partner,{x:0,z:8})
  Object.assign(b,{x:0,z:0})
  d.observe(s)
  s.time=.5
  s.player.x+=8
  s.partner.z-=3
  b.attacks++
  s.events=[{type:'slip',target:'boss',seat:0}]
  d.observe(s)
  s.time=1
  s.partner.x+=4
  s.events=[hit('boss',1)]
  d.observe(s)
  s.time=2
  s.events=[]
  Object.assign(b,{x:4,z:2,targetSeat:1})
  s.alley.pools=[{x:4,z:5,until:4}]
  d.observe(s)
  await flush()
  assert.deepEqual(calls,[{stage:2,job:'healer',gap:3,travel:7,dodges:0,hits:1,attacks:1,hurt:0,
    history:empty,side:4,approach:3,slips:1,sand:false,oily:true,rage:false}])
  s.time=11
  s.alley.sand=2
  s.partner.z+=1
  b.attacks++
  d.observe(s)
  assert.deepEqual(calls[1],{...calls[0],gap:4,travel:1,hits:0,side:0,approach:0,slips:0,sand:true,oily:false})
})

test('油鬼仔狂暴三连不冒领模型命中，期间可预选，断网后按原定节奏继续尝试',async()=>{
  const s=createAlleyBattle(), b=s.boss, calls=[]
  const d=bossDirector(async o=>{
    calls.push(o)
    if(calls.length===1)return 2
    throw Error('offline')
  })
  engage(d,s)
  await flush()
  function frame(time,action,events=[]) {
    s.time=time
    s.events=events
    b.action=action
    if(action==='windup')b.attacks++
    d.observe(s)
  }
  b.plan.step=1
  frame(3,'windup')
  frame(4,'recover')
  b.plan.step=2
  frame(6,'windup')
  frame(8,'recover')
  b.enraged=true
  for(let i=1;i<=3;i++){
    b.frenzy=i
    frame(7+2*i,'windup')
    frame(8+2*i,'recover',[hit('player')])
  }
  assert.equal(calls.length,2)
  await flush()
  delete b.frenzy
  frame(15,'chase')
  await flush()
  assert.equal(calls[1].rage,true)
  assert.equal(calls[1].attacks+calls[2].attacks,5)
  assert.equal(calls[1].hurt+calls[2].hurt,3)
  assert.deepEqual(calls[2].history,[0,0,0,0,1,0])
  assert.deepEqual(b.plan,{choice:2,step:2})
  frame(25,'windup')
  assert.equal(calls.length,4)
})

test('截击不冒领模型命中，连续截击不打破决策间隔，强化后使用最新摘要',async()=>{
  const s=createBattle(), b=s.boss, calls=[]
  const d=bossDirector(async o=>{calls.push(o);return calls.length===1 ? 1 : undefined})
  engage(d,s)
  await flush()
  async function frame(time,action,events=[]) {
    s.time=time
    s.events=events
    b.action=action
    if(action==='windup')b.attacks++
    d.observe(s)
    await flush()
  }
  b.plan.step=1
  await frame(3,'windup')
  await frame(5,'recover')
  b.toyol={misses:2,retreats:2,intercepts:1,ambush:{reason:'retreat',step:1}}
  await frame(11,'windup')
  await frame(12,'pounce',[hit('player')])
  await frame(13,'recover')
  delete b.toyol.ambush
  b.plan.step=2
  await frame(20,'windup')
  assert.equal(calls.length,3)
  await frame(21,'recover')
  assert.deepEqual(calls[2].history,[0,0,1,0,0,0])
  assert.equal(calls[2].hurt,1)
  await frame(27,'windup')
  assert.equal(calls.length,3)
  b.toyol.intercepts++
  await frame(28,'windup')
  assert.equal(calls[3].intercepts,2)
  b.hp=b.maxHp*.5
  b.toyol.intercepts++
  await frame(32,'windup')
  assert.equal(calls.length,4)
  await frame(33,'windup')
  assert.equal(calls[4].intercepts,3)
  assert.equal(calls[4].phase,1)
})

test('未命中的组合不记闪现和普通招式的伤害，换局清空执行和命中',async()=>{
  const calls=[]
  const d=bossDirector(async o=>{calls.push(o);return 2})
  const s=createBattle()
  engage(d,s)
  await flush()
  function frame(step,action,events=[]) {
    s.time++
    s.boss.plan.step=step
    s.boss.action=action
    if(action==='windup')s.boss.attacks++
    s.events=events
    d.observe(s)
  }
  frame(1,'windup')
  frame(1,'recover')
  frame(1,'pounce',[hit('player')])
  frame(2,'windup')
  frame(2,'recover')
  frame(2,'pounce',[hit('player')])
  frame(2,'recover')
  assert.equal(calls.length,1)
  s.time+=2
  d.observe(s)
  assert.deepEqual(calls[1].history,[0,0,0,0,1,0])
  assert.equal(calls[1].hurt,2)
  engage(d,createBattle())
  assert.deepEqual(calls[2].history,empty)
  await flush()
  assert.equal(s.boss.plan.step,2)
})

test('取消、过期、首领阵亡或结算后拒绝迟到的建议，不阻塞模拟',async()=>{
  for(const stop of ['reset','expired','dead','lost']) {
    const s=createBattle()
    const pending=Promise.withResolvers()
    const signals=[]
    const d=bossDirector((o,signal)=>{signals.push(signal);return pending.promise})
    engage(d,s)
    s.time+=10
    d.observe(s)
    assert.equal(signals.length,1)
    if(stop==='reset')d.reset()
    else {
      if(stop==='expired')s.time+=5
      if(stop==='dead')s.boss.hp=0
      if(stop==='lost')s.status='lost'
      d.observe(s)
    }
    assert.equal(signals[0].aborted,true)
    pending.resolve(2)
    await flush()
    assert.equal(s.boss.plan,undefined)
  }
})

test('无效编号、服务关闭或异常只保留原轮换，第二次决策可正常恢复',async()=>{
  for(const result of [()=>undefined,()=>3,()=>-1,()=>.5,()=>{throw Error('offline')},()=>Promise.reject(Error('HTTP'))]) {
    const s=createBattle()
    let calls=0
    const d=bossDirector(()=>++calls===1 ? result() : Promise.resolve(0))
    engage(d,s)
    await flush()
    assert.equal(s.boss.plan,undefined)
    s.time+=9
    s.boss.attacks++
    d.observe(s)
    await flush()
    assert.deepEqual(s.boss.plan,{choice:0,step:0})
  }
})
