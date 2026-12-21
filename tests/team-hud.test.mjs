import test from 'node:test'
import assert from 'node:assert/strict'
import { AID, updateAid } from '../src/game/aid.ts'
import { createAlleyBattle, createStiltBattle, stepDuoBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { aidNotice } from '../src/ui/aidHud.ts'
import { stiltOrders } from '../src/ui/stiltHud.ts'

const stages=[createAlleyBattle,createStiltBattle]
const read=(s,seat,touch=false)=>aidNotice(fromMySeat(structuredClone(s),seat),touch)

function warning(make,follow=true) {
  const s=make()
  Object.assign(s.player,{x:0,z:3})
  Object.assign(s.partner,s.stilts?.lamp??{x:-2.6,z:4})
  if(s.stilts) {
    Object.assign(s.boss,{action:'windup',x:4,z:4})
    s.stilts.cast={move:'gaze',target:0,hits:0,goal:1.1}
  } else s.alley.pools=[{x:6,z:3,until:31}]
  const g=s.aid.guest={x:0,z:-6,start:20,until:30,casts:follow?2:1,firstSeat:1,
    joint:{plan:'relay',source:'本地'}}
  s.time=g.start+(follow?AID.followAt:(s.alley?AID.curse:AID.tide).starts[1])
  updateAid(s,assert.fail)
  assert.equal(!!g.cast.follow,follow)
  s.time=g.cast.hitAt-.84
  return s
}

test('第二发先分配守绳或守灯，不让机关提示盖过普通攻击的躲避倒计时',()=>{
  for(const make of stages) {
    const s=warning(make,false)
    const target=read(s,0),helper=read(s,1)
    assert.equal(target.danger,true)
    assert.match(target.tip,s.alley?/血咒 0.9 秒.*离开圆圈/:/潮息 0.9 秒.*立刻横移/)
    assert.match(helper.name,s.alley?/瞄准队友.*你守绳/:/瞄准队友.*你点灯/)
    assert.match(helper.tip,s.alley?/留在圈外/:/避开直线/)
    assert.match(target.hint,s.alley?/走出血咒圈/:/横移/)
    assert.doesNotMatch(helper.tip,/追击|打断|按 F/)
    s.time=s.aid.guest.cast.hitAt
    updateAid(s,()=>{})
    assert.match(read(s,1).name,/防追击/)
    assert.match(read(s,1).tip,/反噬/)
  }
})

test('危险区内只有能立即打断追击时才亮起机关按钮，常规攻击始终提示躲避',()=>{
  for(const make of stages)for(const follow of [false,true]) {
    const s=warning(make,follow)
    const {x,z}=s.partner
    Object.assign(s.aid.guest.cast,{x,z})
    s.player.hp=0 // 上一席刚倒地，月印还没更新。
    const self=read(s,1)
    assert.equal(self.danger,true)
    assert.equal(!!self.ready,follow)
    if(follow)assert.match(self.hint,/按 F .*打断追击/)
    else assert.match(self.tip,s.alley?/离开圆圈/:/横移/)
  }
})

test('高脚屋点灯分工替换日常机关提示，飞头妖术仍有独立的走位指令',()=>{
  const s=fromMySeat(warning(createStiltBattle),1)
  const hint=()=>stiltOrders(s,true,'普攻',aidNotice(s,true).hint).hint
  assert.match(hint(),/点按引魂灯.*打断追击/)
  s.stilts.cast.target=0
  assert.match(hint(),/背对飞头/)
  Object.assign(s.boss,s.stilts.body)
  s.stilts.cast={move:'walker',target:1}
  s.partner.x=-6
  assert.match(read(s,1).name,/引开飞头/)
  assert.doesNotMatch(read(s,0).tip,/按 F/)
})

test('失衡结束前两席按下一轮月印提前走位，灯架解锁后照常提示点灯',()=>{
  const s=warning(createStiltBattle,false)
  const orders=seat=>{
    const client=fromMySeat(structuredClone(s),seat)
    return stiltOrders(client,false,'普攻',aidNotice(client)?.hint)
  }
  assert.match(orders(1).hint,/按 F 点亮引魂灯/)
  delete s.stilts.cast
  delete s.aid.guest.cast
  Object.assign(s.stilts,{phase:'exposed',light:1})
  Object.assign(s.boss,{action:'stunned',duration:4.5,progress:.7})
  assert.equal(orders(0).mine,'集火')
  assert.match(orders(1).hint,/破绽/)
  s.boss.progress=.9
  const lamp=orders(0),lure=orders(1)
  assert.equal(lamp.mine,'下轮守灯')
  assert.equal(lure.mine,'下轮引开飞头')
  assert.equal(lamp.mate,lure.mine)
  assert.equal(lure.mate,lamp.mine)
  assert.match(lamp.hint,/换印.*灯架/)
  assert.match(lure.hint,/换印.*引开飞头/)
  assert.match(read(s,1).tip,/下轮引开飞头/)
})

test('追击时只给能打断的一席操作提示，触屏与键盘分开，撤离后仍能看清是谁打断',()=>{
  for(const make of stages) {
    const s=warning(make)
    const target=read(s,0),helper=read(s,1),touch=read(s,1,true)
    assert.match(target.tip,s.alley?/追击 0.9 秒.*离开圆圈/:/追击 0.9 秒.*立刻横移/)
    assert.ok(!target.ready)
    assert.equal(helper.ready,true)
    assert.match(helper.name,/瞄准队友.*可打断/)
    assert.match(helper.tip,s.alley?/追击 0.9 秒.*按 F 拉绳/:/追击 0.9 秒.*按 F 点灯/)
    assert.match(touch.tip,s.alley?/点按拉绳/:/点按引魂灯/)
    assert.doesNotMatch(touch.tip,/F/)
    stepDuoBattle(s,[{x:0,z:0},{x:0,z:0,interact:true}],1/60)
    for(const seat of [0,1]) {
      const result=read(s,seat)
      assert.match(result.name,/追击中断/)
      assert.match(result.tip,seat?/^你/:/^队友/)
      assert.ok(!result.ready)
    }
    s.aid.guest.until=s.time
    updateAid(s,assert.fail)
    assert.match(read(s,1).tip,/^你/)
    s.time+=2
    assert.equal(read(s,1),undefined)
  }
})

test('补沙、来不及引离、倒地和受缚时不催促操作机关',()=>{
  for(const make of stages) {
    const s=warning(make)
    if(s.alley)s.alley.cooldown=3
    else Object.assign(s.boss,s.stilts.body)
    assert.doesNotMatch(read(s,1).tip,/按 F/)
    assert.doesNotMatch(read(s,1).name,/打断|守绳|守灯/)
    if(s.stilts) {
      Object.assign(s.boss,{x:4,z:4,action:'pounce'})
      s.stilts.cast={move:'thread',target:1}
      assert.match(read(s,1).tip,/血丝缠身/)
    } else s.alley.cooldown=0
    s.partner.hp=0
    assert.match(read(s,1).tip,/已倒地/)
  }
})
