import test from 'node:test'
import assert from 'node:assert/strict'
import {setImmediate as flush} from 'node:timers/promises'
import {createBattle,createDuoBattle,createAlleyBattle,stepBattle,stepDuoBattle} from '../src/game/combat.ts'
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

test('两关真实模拟均等待首套收招，多段命中仅计一次，战况不变时只询问两次',async()=>{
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
    assert.equal(calls.length,2)
    const [first,second]=calls
    assert.equal(first.o.stage,s.alley?2:1)
    assert.equal('phase' in first.o,!s.alley)
    assert.ok(first.time>=2 && first.time<2.1)
    assert.deepEqual(first.o.history,empty)
    assert.ok(second.time-first.time>=9)
    assert.equal(second.step,2)
    assert.ok(!['windup','pounce'].includes(second.action))
    assert.deepEqual(second.o.history,[0,0,1,1,0,0])
    assert.equal(s.boss.plan.step,2)
  }
})

function engage(d,s) {
  d.observe(s)
  s.time+=2
  s.boss.attacks++
  d.observe(s)
}

test('小鬼阶段变化会追加询问，至少间隔九秒且最多四次，油鬼仔仍只问两次',async()=>{
  for(const s of [createBattle(),createAlleyBattle()]) {
    const calls=[], b=s.boss
    const d=bossDirector(async o=>{calls.push([s.time,o.phase])})
    async function attack(time) {
      s.time=time
      b.attacks++
      d.observe(s)
      await flush()
    }
    d.observe(s)
    await attack(2)
    await attack(11)
    b.hp=b.maxHp*.6
    await attack(19.9)
    await attack(20)
    await attack(29)
    b.hp=b.maxHp*.3
    b.enraged=true
    await attack(30)
    if(!s.alley)b.toyol={misses:3,retreats:2,intercepts:1}
    await attack(39)
    assert.deepEqual(calls,s.alley ? [[2,undefined],[11,undefined]] : [[2,0],[11,0],[20,1],[30,2]])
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

test('油鬼仔狂暴三连只计入实际起手与受击，复盘等待收招，断网仍保留两次上限',async()=>{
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
  assert.equal(calls.length,1)
  delete b.frenzy
  frame(15,'chase')
  await flush()
  assert.equal(calls[1].rage,true)
  assert.equal(calls[1].attacks,5)
  assert.equal(calls[1].hurt,3)
  assert.deepEqual(calls[1].history,[0,0,0,0,1,0])
  assert.deepEqual(b.plan,{choice:2,step:2})
  frame(25,'windup')
  assert.equal(calls.length,2)
})

test('截击不占用模型连招步数或命中。新截击触发额外询问，冷却中的变化合并',async()=>{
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
  assert.equal(calls.length,1)
  await frame(21,'recover')
  assert.deepEqual(calls[1].history,[0,0,1,0,0,0])
  assert.equal(calls[1].hurt,1)
  await frame(30,'windup')
  assert.equal(calls.length,2)
  b.toyol.intercepts++
  await frame(31,'windup')
  assert.equal(calls[2].intercepts,2)
  b.hp=b.maxHp*.5
  b.toyol.intercepts++
  await frame(32,'windup')
  assert.equal(calls.length,3)
  await frame(40,'windup')
  assert.equal(calls[3].intercepts,3)
  assert.equal(calls[3].phase,1)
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
