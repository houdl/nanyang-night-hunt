import test from 'node:test'
import assert from 'node:assert/strict'
import { createStiltBattle, stepDuoBattle, STILTS } from '../src/game/combat.ts'
import { HAUNT, hauntAttacks, seesGaze } from '../src/game/haunt.ts'
import { fromMySeat, tweenBattle } from '../src/game/duo.ts'

const idle={x:0,z:0,attack:false,dodge:false,dash:false,counter:false}
const attack={...idle,attack:true}
const tick=(s,a=idle,b=idle)=>stepDuoBattle(s,[a,b],1/60)
const has=(s,key)=>s.events.some(e=>e.type===key)
function drive(s,done,step=tick,n=500){
  for(let i=0;i<n && !done();i++)step(s)
  assert.ok(done(),JSON.stringify([s.time,s.stilts.cast,s.status]))
}
function cast(move){
  const s=createStiltBattle('pendekar','pendekar')
  const h=s.stilts
  const prev=['thread','walker','gaze','night','wisps','leech','ritual']
  h.seen=prev.slice(0,prev.indexOf(move))
  if(move==='ritual') {
    s.boss.hp=401
    h.hpFloor=301
  }
  drive(s,()=>s.boss.action==='pounce')
  assert.equal(h.cast.move,move)
  return s
}

test('血丝定身阻止走位、翻滚与突进，搭档必须靠近才能普攻解围，倒地后可自救',()=>{
  const s=cast('thread'),p=s.player,q=s.partner
  const {x,z}=p
  Object.assign(q,{x:8,z:0})
  for(let i=0;i<36;i++)tick(s,{...idle,x:1,dash:true,dodge:true},attack)
  assert.equal(s.stilts.cast.hits,0)
  assert.deepEqual([p.x,p.z,p.energy],[x,z,70])
  const solo=structuredClone(s)
  solo.partner.hp=0
  drive(s,()=>has(s,'hauntBreak'),v=>{Object.assign(q,{x:x+1.7,z});tick(v,idle,attack)})
  drive(solo,()=>has(solo,'hauntBreak'),v=>tick(v,attack))
  assert.equal(s.player.hp,100)
  assert.equal(s.boss.hp,STILTS.bossHp)
  assert.equal(solo.player.hp,100)
  const missed=cast('thread')
  drive(missed,()=>has(missed,'hauntFail'))
  assert.equal(missed.player.hp,100-hauntAttacks.thread.damage)
})

test('寄生贴身吸血，盾吸收不回血，两次独立闪避才能挣脱',()=>{
  const s=cast('leech'),b=s.boss,p=s.player
  b.hp-=40
  const shield=structuredClone(s)
  shield.player.shield=50
  shield.player.shieldTime=6
  drive(shield,()=>!shield.stilts.cast)
  assert.equal(shield.boss.hp,b.hp)
  drive(s,()=>has(s,'hauntHeal'))
  assert.equal(b.hp,b.maxHp-40+HAUNT.drainHeal)
  assert.equal(p.hp,p.maxHp-hauntAttacks.leech.damage)
  assert.deepEqual([b.x,b.z],[p.x,p.z])
  const roll={...idle,dodge:true,x:1}
  drive(s,()=>p.action==='dodge',v=>tick(v,roll))
  for(let i=0;i<25;i++)tick(s,roll)
  assert.equal(s.stilts.cast.hits,1)
  drive(s,()=>has(s,'hauntBreak'),v=>tick(v,roll))
  assert.equal(p.action,'dodge')
})

test('凝视只石化直视目标，背对飞头或灯架在视线中间都安全',()=>{
  const s=cast('gaze')
  const away=structuredClone(s)
  drive(away,()=>has(away,'hauntBreak'),v=>tick(v,{...idle,z:1}))
  assert.equal(away.player.hp,100)
  const cover=structuredClone(s)
  Object.assign(cover.player,{x:6,z:-2,yaw:-Math.PI/2})
  Object.assign(cover.boss,{x:0,z:-2})
  assert.equal(seesGaze(cover,cover.player),false)
  drive(cover,()=>has(cover,'hauntBreak'))
  assert.equal(cover.player.hp,100)
  drive(s,()=>has(s,'hauntFail'))
  assert.ok(s.player.stoneUntil>s.time+1)
  assert.equal(s.partner.hp,100)
  const x=s.player.x
  for(let i=0;i<35;i++)tick(s,{...idle,x:1})
  assert.equal(s.player.x,x)
})

test('夜行逐次检查灯光，以猎人实时位置判定，进灯后不再受伤',()=>{
  const s=cast('night')
  const {lamp}=s.stilts
  Object.assign(s.partner,lamp)
  drive(s,()=>s.player.hp<100)
  const hp=s.player.hp
  Object.assign(s.player,{x:lamp.x+1.9,z:lamp.z})
  drive(s,()=>!s.stilts.cast)
  assert.equal(s.player.hp,hp)
  assert.equal(s.partner.hp,100)
})

test('行尸和飞头分路追击，躯体归位不改变灯架或魂位',()=>{
  const s=cast('walker')
  const {walker}=s.stilts.cast,home={...s.stilts.body}
  Object.assign(s.partner,{x:3,z:-2})
  Object.assign(s.player,{x:-3,z:4})
  for(let i=0;i<55;i++)tick(s)
  assert.ok(walker.x>2 && s.boss.x<0)
  assert.ok(s.partner.hp<100 && s.player.hp<100)
  drive(s,()=>!s.stilts.cast)
  assert.deepEqual(s.stilts.body,home)
  assert.ok(Math.hypot(walker.x-home.x,walker.z-home.z)<.01)
})

test('鬼火按追踪席位移动，撞躯体反噬、撞人扣血。重连、客席、插值保留每团火的身份',()=>{
  const s=cast('wisps'),c=s.stilts.cast
  const guest=fromMySeat(structuredClone(s),1)
  assert.equal(guest.stilts.cast.target,1-c.target)
  assert.deepEqual(guest.stilts.cast.fires.map(f=>f.seat),c.fires.map(f=>1-f.seat))
  assert.deepEqual(fromMySeat(guest,1).stilts,s.stilts)
  Object.assign(c.fires[0],s.stilts.body)
  Object.assign(c.fires[1],{x:8,z:1})
  Object.assign(c.fires[2],{x:-8,z:0})
  const first=structuredClone(s)
  tick(s)
  assert.ok(has(s,'hauntHit'))
  assert.equal(s.boss.hp,STILTS.bossHp-16)
  assert.equal(s.events.find(e=>e.type==='hit' && e.target==='boss').impact,undefined)
  assert.deepEqual(c.fires.map(f=>f.id),[1,2])
  const view=tweenBattle(first,s,.5)
  assert.equal(view.stilts.cast.fires[0].x,(8+c.fires[0].x)/2)
  Object.assign(s.partner,{x:8,z:1})
  tick(s)
  assert.equal(s.partner.hp,100-hauntAttacks.wisps.damage)
  const replay=JSON.parse(JSON.stringify(s))
  drive(s,()=>!s.stilts.cast,v=>{tick(v);tick(replay)})
  assert.deepEqual(replay,s)
})

test('血祭每局只发动一次，四次普攻能破祭，剩一人只需两击，放任读条会回血',()=>{
  const s=cast('ritual')
  const solo=structuredClone(s),fail=structuredClone(s)
  solo.partner.hp=0
  for(const v of [s,solo]){
    Object.assign(v.player,{x:0,z:v.stilts.body.z+1.7})
    let hits=0
    drive(v,()=>has(v,'hauntBreak'),r=>{
      tick(r,attack)
      if(has(r,'hauntHit'))hits++
    })
    assert.equal(hits,v===s?4:2)
    assert.equal(v.boss.hp,401)
    drive(v,()=>!!v.stilts.cast)
    assert.notEqual(v.stilts.cast.move,'ritual')
  }
  drive(fail,()=>has(fail,'hauntHeal'))
  assert.equal(fail.boss.hp,401+HAUNT.ritualHeal)
  assert.equal(fail.boss.hp-fail.stilts.hpFloor,100)
})
