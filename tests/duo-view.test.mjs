import test from 'node:test'
import assert from 'node:assert/strict'
import { createDuoBattle, createStiltBattle, createLakeBattle } from '../src/game/combat.ts'
import { fromMySeat, readInvitation, roomInvitation, tweenBattle } from '../src/game/duo.ts'

test('邀请链接保留关卡和六位房间码，剥离凭证，联战只适用于夜市',()=>{
  const code='435067',origin='https://game.example'
  for(const stage of [1,2,3,4]) {
    const room={stage,token:'private',pursuit:true}
    const url=roomInvitation(origin,code,room)
    assert.equal(url,origin+'/?room='+code+(stage===1?'&pursuit=1':'&stage='+stage))
    const params=new URL(url).searchParams
    params.set('pursuit','1')
    assert.deepEqual(readInvitation(params),{stage,code,pursuit:stage===1})
  }
  assert.equal(roomInvitation(origin,code,{stage:1}),origin+'/?room='+code)
  assert.equal(readInvitation(new URLSearchParams('room=12345&stage=4')),undefined)
  assert.deepEqual(readInvitation(new URLSearchParams('room='+code+'&stage=40')),{stage:1,code,pursuit:false})
})

test('客席换算灭世命中和合击响应，碎岸、分身和整趟累计贡献按原顺序保持一致',()=>{
  const s=createLakeBattle('healer','pendekar')
  s.lake.broken=[3,7]
  s.lake.contributed=[true,false]
  s.lake.shades=[{x:-3,z:4},{x:3,z:-4}]
  s.lake.ready=[false,true]
  s.tour={times:[19,40,52],players:[{damage:123},{damage:231}]}
  for(const seat of [0,1]) {
    s.events=[{type:'resonate',target:'boss',seat}]
    const host=fromMySeat(structuredClone(s),0)
    const guest=fromMySeat(structuredClone(s),1)
    assert.deepEqual(host,s)
    assert.deepEqual(guest.lake,{...host.lake,ready:[true,false],contributed:[false,true]})
    assert.deepEqual(guest.tour,host.tour)
    assert.deepEqual(guest.events,[{...s.events[0],seat:1-seat}])
  }
})

test('两端以自身为主角显示受击、锁定与能量球，看到相同的 Boss 和全队结果', () => {
  const state = createDuoBattle()
  state.partner.hp = 62
  state.boss.targetSeat = 1
  state.boss.stolenSeat = 0
  state.orb = { seat:0, x:1, z:2, amount:20, readyAt:2 }
  state.twin.targetSeat = 0
  state.twin.stolenSeat = 1
  state.twinOrb = { seat:1, x:3, z:1, amount:35, readyAt:3 }
  state.events = [
    {type:'hit',target:'player',seat:1,amount:15},
    {type:'guard',target:'player',seat:0,bossId:1},
    {type:'won',target:'boss'},
  ]
  const host = fromMySeat(structuredClone(state),0)
  const guest = fromMySeat(structuredClone(state),1)
  assert.deepEqual(host, state)
  assert.equal(guest.player.hp,62)
  assert.deepEqual(guest.partner,host.player)
  assert.equal(guest.boss.hp,host.boss.hp)
  assert.equal(guest.boss.targetSeat,0)
  assert.equal(guest.boss.stolenSeat,1)
  assert.equal(guest.orb.seat,1)
  assert.equal(guest.twin.targetSeat,1)
  assert.equal(guest.twin.stolenSeat,0)
  assert.equal(guest.twinOrb.seat,0)
  assert.equal(guest.events[1].bossId,1)
  assert.equal(guest.player.targetBoss,host.partner.targetBoss)
  assert.equal(guest.twin.x,host.twin.x)
  assert.deepEqual(guest.events.map(e=>e.seat),[0,1,undefined])
})

test('高脚屋月印与首领锁定一起换算，客席能看到自己的点灯事件，灯与躯体位置一致',()=>{
  const s=createStiltBattle('bomoh','ranger')
  for(const marked of [0,1]) {
    s.stilts.marked=s.boss.targetSeat=marked
    s.stilts.light=.4
    s.events=[{type:'lamp',target:'player',seat:1-marked,...s.stilts.lamp}]
    const host=fromMySeat(structuredClone(s),0)
    const guest=fromMySeat(structuredClone(s),1)
    assert.deepEqual(host,s)
    assert.deepEqual(guest.stilts,{...host.stilts,marked:1-marked})
    assert.equal(guest.stilts.marked,guest.boss.targetSeat)
    assert.deepEqual(guest.events,[{...s.events[0],seat:marked}])
  }
})

test('插值沿最短方向旋转，已破幻影不重现，数值只取新快照', () => {
  const before = createDuoBattle()
  before.player.yaw=Math.PI-.1
  const after=structuredClone(before)
  after.player.yaw=-Math.PI+.1
  after.partner.x+=4
  after.boss.hp-=40
  after.twin.z+=2
  after.twin.hp-=30
  after.shades.shift()
  after.shades[0].x+=2
  const mid=tweenBattle(before,after,.5)
  assert.equal(mid.partner.x,before.partner.x+2)
  assert.ok(Math.abs(mid.player.yaw-Math.PI)<1e-8)
  assert.equal(mid.boss.hp,after.boss.hp)
  assert.equal(mid.twin.z,before.twin.z+1)
  assert.equal(mid.twin.hp,after.twin.hp)
  assert.equal(mid.shades.length,2)
  assert.equal(mid.shades[0].x,before.shades[1].x+1)
  assert.equal(tweenBattle(before,after,2),after)
})

test('客席交换职业、技能事件、弹体与阵的归属，保持首领编号与世界坐标',()=>{
  const state=createDuoBattle('bomoh','ranger')
  state.twin.mark=3
  state.shots=[
    {id:1,kind:'fire',seat:0,bossId:0,x:-2,z:1,progress:.25},
    {id:2,kind:'seeker',seat:1,bossId:1,x:2,z:-1,progress:.75},
  ]
  state.fields=[
    {id:3,kind:'bind',seat:0,x:-2,z:-3,remaining:1.5},
    {id:4,kind:'net',seat:1,x:2,z:3,remaining:4},
  ]
  state.events=[
    {type:'ability',ability:'seeker',seat:1,bossId:1},
    {type:'hit',ability:'bind',seat:0,bossId:1,amount:4},
  ]
  const host=fromMySeat(structuredClone(state),0)
  const guest=fromMySeat(structuredClone(state),1)
  assert.deepEqual(host,state)
  assert.deepEqual([guest.player.job,guest.partner.job],['ranger','bomoh'])
  assert.equal(guest.twin.mark,3)
  for(const key of ['shots','fields','events']){
    assert.deepEqual(guest[key],host[key].map(effect=>({...effect,seat:1-effect.seat})))
  }
})

test('飞行插值按弹体编号匹配，已命中弹体不重现，新发射的箭和场地状态直接采用新快照',()=>{
  const before=createDuoBattle('bomoh','ranger')
  before.shots=[
    {id:1,seat:0,kind:'fire',bossId:0,x:0,z:-2,progress:.88},
    {id:2,seat:1,kind:'dart',bossId:1,x:2,z:3,progress:.25},
  ]
  before.fields=[{id:3,kind:'thunder',seat:0,remaining:.02}]
  const after=structuredClone(before)
  after.shots=[
    {...before.shots[1],x:4,z:-1,progress:.75},
    {id:4,seat:1,kind:'seeker',bossId:1,x:5,z:2,progress:.1},
  ]
  after.fields=[{id:5,kind:'net',seat:1,remaining:4.2}]
  after.events=[{type:'bolt',seat:0,target:'boss',x:1,z:-2}]
  after.twin.mark=5
  for(const seat of [0,1]){
    const previous=fromMySeat(structuredClone(before),seat)
    const next=fromMySeat(structuredClone(after),seat)
    const mid=tweenBattle(previous,next,.5)
    assert.deepEqual(mid.shots,[
      {id:2,kind:'dart',seat:1-seat,bossId:1,x:3,z:1,progress:.5},
      next.shots[1],
    ])
    assert.deepEqual(mid.fields,next.fields)
    assert.deepEqual(mid.events,next.events)
    assert.equal(mid.twin.mark,5)
    assert.equal(next.shots[0].progress,.75)
  }
})
