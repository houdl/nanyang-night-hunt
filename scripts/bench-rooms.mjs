// node --experimental-strip-types scripts/bench-rooms.mjs [4..100]
// 实际房间模拟与 JSON 输出，不启动端口，也不将客户端输入生成、网络和压缩耗时计入服务器步长。
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { createRooms } from '../server/rooms.mjs'
import { allyInput } from '../src/game/combat.ts'

const count = Number(process.argv[2] ?? 24)
assert.ok(Number.isInteger(count) && count >= 4 && count <= 100, '房间数须为 4 到 100 的整数')
const seconds = 30

async function run(shared, size, duration) {
  let now=0, pending=0, peak=0, frames=0, encodes=0, bytes=0, events=0
  const calls={boss:0,pet:0,pursuit:0,review:0}
  const order=role=>async (_,signal,report)=>{
    peak=Math.max(peak,++pending)
    calls[role]++
    await flush()
    pending--
    if(signal.aborted)return
    report({source:'model',input:20,output:1})
    return role==='review'?0:1
  }
  const planner=Object.assign(async()=>0,{
    boss:order('boss'),order:order('pet'),pursuit:order('pursuit'),review:order('review'),
  })
  function encode(packet) {
    if(packet.type==='frame')encodes++
    return JSON.stringify(packet)
  }
  const rooms=createRooms({now:()=>now,planner,encode:shared?encode:undefined})
  const pairs=Array.from({length:size},(_,index)=>{
    let code,state
    const peers=[0,1].map(seat=>({
      send(packet,encoded) {
        const wire=encoded??encode(packet)
        if(packet.type==='seat')code=packet.code
        if(packet.type!=='frame')return
        frames++
        bytes+=Buffer.byteLength(wire)
        // 本地异步回执可能遇到调度停顿。只在比较字节数时把实测毫秒统一按一位计，
        // 保留字段本身，既不改战况也不为共享编码再做一次序列化。
        for(const {latencyMs} of Object.values(packet.state.agentUsage)) {
          if(latencyMs>=10)bytes-=String(latencyMs).length-1
        }
        events+=packet.state.events.length
        if(seat===0)state=packet.state
      },
    }))
    const stage=index%4+1
    rooms.receive(peers[0],{type:'create',stage,pursuit:stage===1,character:{profession:'pendekar'}})
    rooms.receive(peers[1],{type:'join',code,character:{profession:'healer'}})
    rooms.receive(peers[0],{type:'start'})
    for(const peer of peers)rooms.receive(peer,{type:'ready'})
    return seq=>{
      if(state.status!=='playing')for(const peer of peers)rooms.receive(peer,{type:'retry'})
      return peers.map((peer,i)=>{
        const input=allyInput(state,i)
        // 夜市没有内置托管，两席各自靠近并攻击自己的小鬼。
        if(stage===1) {
          const p=i===0?state.player:state.partner
          const b=p.targetBoss===1?state.twin:state.boss
          const dx=b.x-p.x,dz=b.z-p.z,d=Math.hypot(dx,dz)
          input.attack=true
          input.x=d>1.6?dx/d:0
          input.z=d>1.6?dz/d:0
        }
        return [peer,{type:'input',seq,input}]
      })
    }
  })
  const samples=[]
  for(let tick=0;tick<duration*60;tick++) {
    now=tick*1000/60
    const commands=tick%2===0 ? pairs.flatMap(input=>input(tick)) : []
    const start=performance.now()
    for(const [peer,cmd] of commands)rooms.receive(peer,cmd)
    rooms.tick()
    await flush()
    samples.push(performance.now()-start)
  }
  await flush()
  return {samples,encodes,stats:{frames,bytes,events,calls,peak}}
}

for(const shared of [false,true])await run(shared,4,5)
// 正反次序各测一次，降低预热顺序对结果的影响。
const runs=[]
for(const shared of [false,true,true,false])runs.push(await run(shared,count,seconds))
const { stats }=runs[0]
for(const trial of runs)assert.deepEqual(trial.stats,stats,'两种发送路径产生的战况或调用次数不同')
assert.equal(runs[0].encodes,stats.frames)
assert.equal(runs[1].encodes*2,stats.frames)
assert.ok(stats.frames>=seconds*20*count*2 && stats.calls.boss && stats.calls.pet && stats.peak>1)
console.log(`${count} 个双人房间 · 四关 · 模拟 ${seconds} 秒 · ${stats.frames} 份送达快照 · ${stats.events} 条送达事件`)
console.log(`本地异步决策  首领 ${stats.calls.boss}  灵宠 ${stats.calls.pet}  求援 ${stats.calls.pursuit}  复盘 ${stats.calls.review}  峰值并发 ${stats.peak}`)
for(const [label,a,b] of [['逐连接',0,3],['同房共享',1,2]]) {
  const times=runs[a].samples.concat(runs[b].samples).sort((x,y)=>x-y)
  const p=q=>times[Math.floor(q*times.length)].toFixed(3)
  const avg=times.reduce((sum,n)=>sum+n,0)/times.length
  console.log(`${label}  每轮快照编码 ${runs[a].encodes} 次  每步平均 ${avg.toFixed(3)} ms  P95 ${p(.95)} ms  P99 ${p(.99)} ms`)
}
