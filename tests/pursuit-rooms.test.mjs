import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { createRooms } from '../server/rooms.mjs'
import { KITS } from '../src/game/combat.ts'
import { PURSUIT } from '../src/game/pursuit.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}

// 只使用两端收到的战斗快照发按键。先各打近敌，援军出现后转火，剩下的小鬼濒危时停手。
function keys(s,p) {
  const nearest=p.targetBoss===1?s.twin:s.boss
  const oil=[s.boss,s.twin].find(b=>b.hp && b.kind==='minyak')
  const b=oil??nearest
  if(!p.hp || (!oil && !(s.boss.hp && s.twin.hp) && b.hp<=b.maxHp*PURSUIT.escapeHp))return idle
  const dx=b.x-p.x,dz=b.z-p.z,d=Math.hypot(dx,dz)
  const sword=p.job==='pendekar'
  const follow=d>(b!==nearest ? 0.6 : sword ? 1.5 : KITS[p.job].range-1)
  const danger=nearest.action==='windup' && nearest.progress>.77
  return {
    x:follow?dx/d:0,z:follow?dz/d:0,attack:b===nearest,
    dodge:!sword && danger && !p.dodgeCd,
    counter:!p.counterCd && (sword?danger:!s.shades.length),
    dash:!p.dashCd && (sword?(s.time===0 || d>3):!s.shades.length),
  }
}

async function chase() {
  let now=0
  const calls=[]
  const planner=async()=>undefined
  planner.pursuit=async(o,signal,report)=>{
    calls.push(o.decision)
    report({source:'model',total:11})
    return 1
  }
  const rooms=createRooms({now:()=>now,planner})
  function peer() {
    return {
      send(packet) {
        const m=structuredClone(packet)
        if(m.type==='frame') {
          this.state=m.state
          if(m.state.status==='escaped')this.escaped=m.state
        } else if(m.type==='error')assert.fail(m.message)
        else this[m.type]=m
      },
      command(type,data) {rooms.receive(this,{type,round:this.room?.round,...data})},
      input(seq,input) {this.command('input',{seq,input:{...idle,...input}})},
      disconnect() {rooms.disconnect(this)},
    }
  }
  function tick(frames=3) {
    for(let i=0;i<frames;i++) {
      now+=1000/60
      rooms.tick()
    }
  }
  const a=peer(),b=peer()
  a.command('create',{stage:1,pursuit:true,character:{profession:'pendekar'}})
  b.command('join',{code:a.seat.code,character:{profession:'ranger'}})
  a.command('start')
  a.command('ready')
  b.command('ready')
  assert.ok(a.room.pursuit && b.room.pursuit)
  for(let i=0;i<20*60 && a.room.stage===1 && a.room.phase!=='settled';i++) {
    a.input(i,keys(a.state,a.state.player))
    b.input(i,keys(b.state,b.state.partner))
    tick()
    await flush()
  }
  assert.deepEqual([a.room.stage,a.room.phase,a.room.round],[2,'intro',2])
  assert.deepEqual(b.room,a.room)
  return {a,b,peer,tick,calls}
}

test('联战求援、同意与逃脱只由房间各询问一次，两个席位自动追入同一雨巷',async()=>{
  const {a,b,calls}=await chase()
  assert.deepEqual(calls,['call','answer','escape'])
  const first=a.escaped,entry=a.state
  assert.equal(first.status,'escaped')
  assert.deepEqual(first,b.escaped)
  assert.deepEqual(entry,b.state)
  assert.equal(first.agentUsage.boss.total,33)
  assert.equal(entry.agentUsage.boss.total,33)
  assert.equal(entry.agentUsage.boss.pending,0)
  assert.equal(entry.pursuit.firstTime,first.time)
  assert.ok(first.pursuit.wounds>0 && first.pursuit.wounds<=entry.boss.maxHp*PURSUIT.injuryCap)
  assert.equal(entry.boss.hp,entry.boss.maxHp-first.pursuit.wounds)
  const survivor=[first.boss,first.twin].filter(b=>b.hp)
  assert.equal(survivor.length,1)
  assert.equal(entry.twin.hp,survivor[0].hp)
  assert.deepEqual([entry.boss.kind,entry.twin.kind],['minyak','toyol'])
  for(const key of ['player','partner']) {
    const p=first[key]
    assert.equal(entry[key].job,p.job)
    assert.equal(entry[key].hp,p.hp ? Math.min(p.maxHp,p.hp+p.maxHp*.5) : 0)
  }
})

test('转场中已准备的席位离线仍会暂停，重连与雨巷再战不会重复结算补给或伤势',async()=>{
  const {a,b,peer,tick}=await chase()
  const entry=a.state
  const {code,token}=b.seat
  b.command('ready')
  b.disconnect()
  a.command('ready')
  a.input(1,{x:1})
  tick(600)
  assert.equal(a.room.phase,'intro')
  assert.deepEqual(a.state,entry)
  const back=peer()
  back.command('resume',{code,token})
  assert.equal(back.seat.seat,1)
  assert.deepEqual(back.state,entry)
  back.command('ready',{round:1})
  assert.equal(a.room.phase,'intro')
  back.command('ready')
  assert.equal(a.room.phase,'ready')
  a.command('input',{round:1,seq:100,input:{...idle,x:1}})
  tick()
  assert.equal(a.room.phase,'ready')
  a.input(2,{x:1})
  tick(60*60)
  assert.equal(a.state.status,'lost')
  a.command('retry')
  back.command('retry',{round:1})
  assert.equal(a.room.phase,'settled')
  back.command('retry')
  assert.deepEqual([a.room.round,a.room.stage,a.room.phase],[3,2,'ready'])
  assert.deepEqual(a.state,entry)
  assert.deepEqual(back.state,entry)
})

test('逃入雨巷的转场期间重连超时应关闭房间',async()=>{
  const {a,b,tick}=await chase()
  b.disconnect()
  tick(30*60+1)
  assert.match(a.closed.message,/重连/)
})
