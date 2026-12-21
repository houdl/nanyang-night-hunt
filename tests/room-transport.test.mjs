import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { createRooms } from '../server/rooms.mjs'

test('双席异步选招期间每份战况和用量只编码一次，保留所有事件，私有消息仍单发',async()=>{
  let now=0
  const encoded=[]
  const choose=async (_,signal,receipt)=>{
    await flush()
    if(signal.aborted)return
    receipt({source:'model',input:10,output:1})
    return 1
  }
  const rooms=createRooms({
    now:()=>now,planner:Object.assign(choose,{boss:choose,order:choose}),
    encode(packet) {
      const text=JSON.stringify(packet)
      if(['frame','usage'].includes(packet.type))encoded.push(text)
      return text
    },
  })
  function peer() {
    return {
      packets:[],
      send(packet,text) {
        if(packet.type==='seat') {
          assert.equal(text,undefined)
          this.seat=packet
        }
        if(!['frame','usage'].includes(packet.type))return
        assert.equal(text,JSON.stringify(packet))
        this.packets.push(text)
      },
      sendToRoom(type,fields) { return rooms.receive(this,{type,...fields}) },
    }
  }
  const a=peer(),b=peer()
  const character={profession:'ranger'}
  a.sendToRoom('create',{character})
  b.sendToRoom('join',{code:a.seat.code,character})
  assert.notEqual(a.seat.token,b.seat.token)
  a.sendToRoom('start')
  for(const p of [a,b])p.sendToRoom('ready')
  const before=a.packets.length
  for(let seq=0;seq<240;seq++) {
    const input={x:0,z:0,attack:true,dodge:false,counter:false,dash:false}
    for(const p of [a,b])p.sendToRoom('input',{seq,input})
    for(let tick=0;tick<3;tick++) {
      now+=1000/60
      rooms.tick()
    }
    await flush()
  }
  await flush()
  assert.deepEqual(a.packets,encoded)
  assert.deepEqual(b.packets,encoded)
  const stream=encoded.slice(before).map(JSON.parse)
  const frames=stream.filter(p=>p.type==='frame')
  const usages=stream.filter(p=>p.type==='usage')
  assert.equal(frames.length,240)
  // 紫瞳的首套计划还没起手，不为同一个空档抢发新请求。
  assert.equal(frames[199].state.twin.plan.step,0)
  assert.equal(frames[199].state.agentUsage.boss.calls,2)
  assert.ok(frames.some(f=>f.state.events.some(e=>e.type==='hit')))
  assert.ok(usages.some(p=>p.meter.boss.pending===2))
  assert.equal(usages.at(-1).meter.boss.pending,0)
  assert.equal(usages.at(-1).meter.boss.calls,3)
  assert.equal(usages.at(-1).meter.pet.calls,2)
  assert.deepEqual(frames.at(-1).state.agentUsage,usages.at(-1).meter)
})
