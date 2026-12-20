import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createStiltBattle, allyInput, stepDuoBattle } from '../src/game/combat.ts'
import { hauntNames } from '../src/game/bossTactics.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { stiltOrders } from '../src/ui/stiltHud.ts'
import { enemyIntent, stiltStrategy } from '../src/ui/enemies.ts'
import { combatCues } from '../src/audio/cues.ts'

test('灯亮后照常显示每席的血丝救援、寄生闪避和血祭打断目标，手机操作不依赖键盘',()=>{
  const s=createStiltBattle()
  const cast=s.stilts.cast={move:'thread',target:0,goal:2,hits:1}
  s.stilts.light=1
  s.stilts.executing=0
  Object.assign(s.boss,{action:'pounce',duration:2,progress:.5})
  const read=(seat,touch=false)=>stiltOrders(fromMySeat(structuredClone(s),seat),touch,'普攻')
  assert.equal(read(0).mine,'被缚')
  assert.equal(read(0).mate,'救队友')
  assert.equal(read(1).mine,'救队友')
  assert.match(read(1).hint,/按住 J/)
  assert.match(read(1,true).hint,/长按普攻/)
  assert.match(enemyIntent(s,s.boss),/血丝缠绕.*1 \/ 2/)
  assert.match(stiltStrategy(s,false).note,/灯下反击.*血丝缠绕/)
  Object.assign(s.partner,{x:s.player.x+1,z:s.player.z})
  assert.equal(read(1).action,'attack')
  s.partner.hp=0
  assert.equal(read(0).mine,'自救')
  assert.equal(read(0).action,'attack')
  s.partner.hp=100
  cast.move='leech'
  assert.match(read(0).hint,/按空格/)
  assert.match(read(0,true).hint,/点按闪避/)
  assert.equal(read(0).action,'dodge')
  s.player.dodgeCd=.8
  assert.equal(read(0).action,undefined)
  assert.match(read(0).hint,/冷却/)
  cast.move='ritual'
  cast.goal=4
  assert.match(read(0).hint,/打断回血/)
  assert.match(read(1,true).hint,/长按普攻/)
  assert.match(enemyIntent(s,s.boss),/血祭重生.*1 \/ 4/)
})

test('凝视目标换席、石化计时、灯下避险与分头牵制分别给出走位提示',()=>{
  const s=createStiltBattle()
  const cast=s.stilts.cast={move:'gaze',target:1,goal:1.1,hits:.55}
  s.stilts.marked=1
  Object.assign(s.boss,{action:'pounce',duration:2,progress:.5,x:0,z:0})
  const read=(seat)=>stiltOrders(fromMySeat(structuredClone(s),seat),true,'普攻')
  Object.assign(s.partner,{x:0,z:4,yaw:Math.PI})
  assert.match(enemyIntent(s,s.boss),/石化 50%/)
  assert.equal(read(1).mine,'背对飞头')
  assert.ok(read(1).toward.z>s.partner.z)
  assert.equal(read(0).mate,read(1).mine)
  s.partner.yaw=0
  assert.equal(read(1).mine,'已避开')
  s.partner.stoneUntil=s.time+.8
  assert.match(read(1).hint,/石化中.*0.8/)
  delete s.partner.stoneUntil
  cast.move='night'
  Object.assign(s.player,s.stilts.lamp)
  assert.equal(read(0).mine,'留在灯下')
  assert.equal(read(1).mine,'奔向灯火')
  cast.move='walker'
  assert.equal(read(0).mine,'牵制行尸')
  assert.equal(read(1).mine,'引开飞头')
  Object.assign(cast,{move:'wisps',fires:[{x:1,z:2,seat:1}]})
  assert.equal(read(1).mine,'引鬼火')
  assert.notEqual(read(0).mine,'引鬼火')
})

test('实际对局中七招的名称、预警声和战报一致，重复快照不会重复记伤或重播音效',()=>{
  const s=createStiltBattle('ranger','pendekar')
  const log=battleLog(),sounds=[],names=new Set(),starts=[]
  const cue=combatCues(name=>sounds.push(name))
  for(let i=0;i<60*120 && s.status==='playing';i++){
    stepDuoBattle(s,[allyInput(s,0),allyInput(s,1)],1/60)
    const cast=s.stilts.cast
    const start=s.events.some(e=>e.type==='hauntCast')
    if(start) {
      names.add(cast.move)
      starts.push(cast.move)
      assert.ok(enemyIntent(s,s.boss).includes(hauntNames[cast.move]))
    }
    cue(s,0)
    log.observe(s)
    if(!s.events.some(e=>e.hauntMove))continue
    const size=sounds.length,rev=log.revision
    cue(structuredClone(s),0)
    log.observe(structuredClone(s))
    assert.equal(sounds.length,size)
    assert.equal(log.revision,rev)
  }
  assert.equal(s.status,'won')
  assert.deepEqual(names,new Set(Object.keys(hauntNames)))
  assert.deepEqual(sounds.filter(name=>name in hauntNames),starts)
  const moves=log.boss.filter(row=>Object.values(hauntNames).includes(row.name))
  assert.deepEqual(moves.map(row=>row.name).reverse(),starts.map(move=>hauntNames[move]))
  assert.ok(moves.every(row=>!['起手','生效'].includes(row.result)))
  assert.ok(moves.some(row=>row.result==='已断丝' && row.detail.includes('断丝 ×2')))
  assert.ok(moves.some(row=>row.result==='已打断' && row.detail.includes('破祭')))
  assert.ok(!log.boss.some(row=>/坠影重砸|裂月爪|噬灵环|扑击/.test(row.name)))
})
