import assert from 'node:assert/strict'
import test from 'node:test'
import { createDuoBattle } from '../src/game/combat.ts'
import { duoTiming } from '../src/ui/duoTiming.ts'

const initial=createDuoBattle()
function snapshot(time) {
  // 一米每秒，两个席位沿不同坐标轴移动，位移可直接换算成模拟秒数。
  return Object.freeze({...initial,time,events:[],
    player:Object.freeze({...initial.player,x:time}),
    partner:Object.freeze({...initial.partner,z:-time})})
}

// 旧策略的单轴对照。提前收包时只保留 80% 插值余量，最长 75ms。
function baseline() {
  let start=0,duration=0,from=0,to=0
  const at=now=>now>=start+duration?to:from+(to-from)*(now-start)/duration
  function receive(time,now) {
    if(time===to)return
    from=at(now)
    to=time
    duration=50+Math.min(25,Math.max(0,start+duration-now)*.8)
    start=now
  }
  return {at,receive}
}

// 用相同的到达时间、动画帧和丢帧序列比较新旧方案。跳过第一秒冷启动。
function replay(arrivals,{hz=60,slow=false,skip=false}={}) {
  const clock=duoTiming(),old=baseline()
  let state=snapshot(0),packet=0,arrival=50,steps=0,credit=0,last=0
  clock.receive(state,0)
  const stats=()=>({prior:0,count:0,stops:0,squared:0,peak:0,lag:0})
  const before=stats(),after=stats()
  const speed=slow ? .28 : 1
  for(let i=1;i<=10*hz;i++) {
    const now=1000*i/hz
    while(arrival<=now+1e-8) {
      // 与房间一致，每三个 60 Hz 调度步发一包，破阵时允许某一包没有推进。
      for(let tick=0;tick<3;tick++) {
        credit+=speed
        if(credit>=1){credit--;steps++}
      }
      state=snapshot(steps/60)
      clock.receive(state,arrival)
      old.receive(state.time,arrival)
      arrival+=arrivals[packet++%arrivals.length]
    }
    if(skip && i%23<2)continue
    const visual=clock.visual(state,now)
    assert.equal(visual.events,state.events)
    assert.equal(visual.time,state.time)
    assert.ok(Math.abs(visual.player.x+visual.partner.z)<1e-9)
    assert.ok(visual.player.x>=after.prior-1e-9 && visual.player.x<=state.player.x+1e-9)
    for(const [stat,x] of [[before,old.at(now)],[after,visual.player.x]]) {
      if(now>1000) {
        const ratio=(x-stat.prior)*1000/(now-last)/speed
        stat.count++
        if(ratio<.05)stat.stops++
        stat.squared+=(ratio-1)**2
        stat.peak=Math.max(stat.peak,ratio)
        stat.lag+=(state.time-x)*1000/speed
      }
      stat.prior=x
    }
    last=now
  }
  const summarize=s=>({stops:s.stops,rms:Math.sqrt(s.squared/s.count),peak:s.peak,lag:s.lag/s.count})
  return {before:summarize(before),after:summarize(after)}
}

test('20 Hz 正常链路无额外延迟，高低刷新率交替 30/70ms 抖动也保持匀速',()=>{
  for(const hz of [30,60,120,144]) {
    const stable=replay([50],{hz})
    assert.ok(stable.after.rms<1e-9)
    assert.ok(Math.abs(stable.after.lag-stable.before.lag)<1e-9)
    const mixed=replay([30,70],{hz})
    assert.ok(mixed.after.rms<1e-9)
    assert.ok(mixed.after.lag-mixed.before.lag<2)
  }
})

test('随机延迟较小时不反复加速，较大时有序连包也能缓解停顿',t=>{
  let seed=47
  const random=()=>((seed=seed*16807%2147483647)/2147483647)
  for(const jitter of [8,75]) {
    let oldError=0,newError=0,oldStops=0,newStops=0,lag=0
    for(let sample=0;sample<10;sample++) {
      let previous=0
      const arrivals=Array.from({length:200},(_,i)=>{
        const next=Math.max(previous,(i+1)*50+Math.round(random()*jitter))
        const gap=next-previous
        previous=next
        return gap
      })
      const {before,after}=replay(arrivals)
      oldError+=before.rms
      newError+=after.rms
      oldStops+=before.stops
      newStops+=after.stops
      lag+=after.lag-before.lag
    }
    t.diagnostic('0–'+jitter+'ms 随机延迟 · 停步帧 '+oldStops+' → '+newStops+'，额外显示延迟 '+(lag/10).toFixed(2)+'ms')
    assert.ok(newError<oldError*.75)
    assert.ok(lag/10<(jitter===8?2:13))
    assert.ok(jitter===8 ? newStops===0 : newStops<oldStops*.5)
  }
})

test('连包、连续迟到、破阵重复包及渲染丢帧均降低停步和速度误差，控制附加延迟',t=>{
  for(const [name,pattern,options] of [
    ['两包同到',[100,0],{}],
    ['连续迟到',[85,70,5,15,75],{}],
    ['慢动作',[50],{slow:true}],
    ['混合抖动及丢帧',[40,90,15,52,53,22,78],{skip:true}],
  ]) {
    const {before,after}=replay(pattern,options)
    const compare=key=>before[key].toFixed(2)+' → '+after[key].toFixed(2)
    t.diagnostic(name+' · 停步帧 '+before.stops+' → '+after.stops+'，相对速度均方根误差 '+compare('rms')+
      '，峰值倍速 '+compare('peak')+'，距最新位置平均毫秒 '+compare('lag'))
    assert.ok(after.stops<before.stops,name)
    assert.ok(after.rms<before.rms*.75,name)
    assert.ok(after.peak<before.peak,name)
    assert.ok(after.lag-before.lag<(options.slow?26:15),name)
  }
})

test('严重积压最多插值 100ms，恢复后回收余量，退回稳定 50ms',()=>{
  const clock=duoTiming()
  let frame
  for(const [i,now] of [0,50,50,150,150].entries()) {
    frame=snapshot(i*.05)
    clock.receive(frame,now)
  }
  assert.ok(clock.visual(frame,235).player.x<frame.player.x)
  assert.equal(clock.visual(frame,250),frame)
  for(let i=1;i<=20;i++) {
    frame=snapshot(.2+i*.05)
    clock.receive(frame,150+i*50)
  }
  assert.ok(Math.abs(clock.visual(frame,1175).player.x-1.175)<1e-9)
  assert.equal(clock.visual(frame,1200),frame)
})

test('跳过一份权威快照时平摊位移，停止收包后不外推，转向不穿过新目标',()=>{
  const clock=duoTiming()
  clock.receive(snapshot(0),0)
  clock.receive(snapshot(.05),50)
  const lost=snapshot(.15)
  clock.receive(lost,150)
  assert.ok(Math.abs(clock.visual(lost,187.5).player.x-.1)<1e-9)
  const reverse={...snapshot(.2),player:{...lost.player,x:.04}}
  const start=clock.visual(lost,200).player.x
  clock.receive(reverse,200)
  for(let i=0;i<=100;i++){
    const x=clock.visual(reverse,200+i).player.x
    assert.ok(x>=.04 && x<=start)
  }
  assert.equal(clock.visual(reverse,800),reverse)
})
