import test from 'node:test'
import assert from 'node:assert/strict'
import { allyInput, ALLEY, createAlleyBattle, stepDuoBattle } from '../src/game/combat.ts'
import { localBattle } from '../src/game/localBattle.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}

test('雨巷等领队拉绳，最后 0.3 秒才补拉。领队离绳时和双人托管均可提前拉',()=>{
  const warning={action:'windup',duration:ALLEY.windup,progress:1-.31/ALLEY.windup,
    x:0,z:-5,targetX:0,targetZ:5}
  // 分别覆盖开局远程守绳和交战中的常规拦截。
  for(const opening of [true,false]) {
    const s=localBattle('ranger','ai',2)
    Object.assign(s.boss,warning)
    if(!opening)s.boss.hp--
    assert.ok(!allyInput(s,1).interact)
    assert.ok(allyInput(s,0).interact)
    const away=structuredClone(s)
    away.player.z=0
    assert.ok(allyInput(away,1).interact)
    s.boss.progress=1-.29/ALLEY.windup
    stepDuoBattle(s,[idle,allyInput(s,1)],1/60)
    assert.equal(s.events.find(e=>e.type==='sand')?.seat,1)
  }
  const room=createAlleyBattle('ranger','bomoh')
  Object.assign(room.boss,warning)
  assert.ok(allyInput(room,1).interact)
})

test('珍尼湖倒影由领队辨认，搭档只回安全区，不追打真身。双人托管照常破幻',()=>{
  const s=localBattle('ranger','ai',4)
  Object.assign(s.lake,{phase:'dive',cycle:2,sequence:1})
  for(let i=0;i<60 && s.boss.action!=='windup';i++)stepDuoBattle(s,[idle,idle],1/60)
  assert.equal(s.lake.move,'mirror')
  s.boss.progress=.6
  assert.deepEqual(allyInput(s,1),idle)
  Object.assign(s.partner,{x:s.lake.radius+.5,z:0})
  const retreat=allyInput(s,1)
  assert.ok(retreat.x<0 && !retreat.z && !retreat.attack)
  Object.assign(s.partner,{x:s.boss.x+1,z:s.boss.z})
  Object.assign(s.player,{x:s.boss.x-1,z:s.boss.z})
  assert.deepEqual(allyInput(s,1),idle)
  assert.ok(allyInput(s,0).attack)
  const room=structuredClone(s)
  delete room.teamwork
  assert.ok(allyInput(room,1).attack)
  const pending=structuredClone(s)
  Object.assign(pending.partner,{action:'attack',combo:1,progress:.39,duration:.5,struck:false})
  for(let i=0;i<24;i++)stepDuoBattle(pending,[idle,idle],1/60)
  assert.equal(pending.lake.meter,0,'分身出现前起手的队友攻击不能代打真身')
  for(let i=0;i<60 && !s.lake.success;i++)
    stepDuoBattle(s,[allyInput(s,0),allyInput(s,1)],1/60)
  assert.ok(s.lake.success)
})
