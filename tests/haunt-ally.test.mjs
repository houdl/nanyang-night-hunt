import test from 'node:test'
import assert from 'node:assert/strict'
import { createStiltBattle, stepDuoBattle, allyInput } from '../src/game/combat.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { bossDirector } from '../src/game/bossDirector.ts'
import { hauntNames, stiltMoves } from '../src/game/bossTactics.ts'
import { createPetGuide } from '../src/game/pet.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle={x:0,z:0,attack:false,counter:false,dodge:false,dash:false}
const step=(s,a=idle,b=idle)=>stepDuoBattle(s,[a,b],1/60)

test('飞头降能在施法中预选，最后一帧的命中会进入下一次观察',async()=>{
  for(const [choice,move] of stiltMoves.entries()) {
    const calls=[],brain=bossDirector(async data=>{calls.push(data);return choice})
    const s=createStiltBattle('pendekar','healer')
    s.stilts.tactic=choice
    for(let i=0;i<60*12 && calls.length<2;i++){
      step(s)
      brain.observe(s)
      if(i%6===0)await Promise.resolve()
    }
    assert.equal(calls.length,2)
    assert.deepEqual(calls[0].recent,[move])
    assert.deepEqual(calls[0].history.slice(2*choice,2*choice+2),[1,0])
    assert.deepEqual(calls[1].history.slice(2*choice,2*choice+2),[1,1])
    assert.equal(calls[1].pairGap,Math.round(Math.hypot(s.player.x-s.partner.x,s.player.z-s.partner.z)))
    brain.reset()
  }
})

test('模型始终给同一种战术时，搭档仍会互救、连闪、躲藏、引火和打断血祭',async()=>{
  for(const [choice,move] of stiltMoves.entries()) {
    const s=createStiltBattle('pendekar','healer')
    const calls=[],cleared=new Set(),hits=new Set()
    const brain=allyDirector(1,async data=>{calls.push(data);return choice})
    s.stilts.tactic=choice
    for(let i=0;i<60*100 && s.status==='playing';i++) {
      step(s,allyInput(s,0),brain.input(s))
      if(i%6===0)await Promise.resolve()
      for(const event of s.events){
        if(event.type==='hauntBreak')cleared.add(event.hauntMove)
        if(event.type==='hauntHit')hits.add(event.hauntMove)
      }
    }
    assert.equal(s.status,'won')
    assert.deepEqual(cleared,new Set(Object.keys(hauntNames)))
    for(const action of ['thread','wisps','ritual'])assert.ok(hits.has(action))
    assert.equal(calls[0].move,move)
    assert.equal(calls[0].aimed,false)
    assert.equal(calls[0].lit,true)
    assert.ok(calls.some(c=>c.aimed))
    brain.reset()
  }
})

test('独自生还时，两个席位的 AI 都能普攻解缚、折返点灯和打断回血',()=>{
  for(const seat of [0,1]) {
    const s=createStiltBattle()
    Object.assign(seat?s.player:s.partner,{hp:0,action:'dead'})
    const cleared=new Set()
    for(let i=0;i<60*150 && s.status==='playing';i++){
      step(s,allyInput(s,0),allyInput(s,1))
      for(const e of s.events) {
        if(e.type==='hauntBreak')cleared.add(e.hauntMove)
        if(e.type==='lamp')assert.equal(e.seat,seat)
      }
    }
    assert.equal(s.status,'won')
    assert.ok(cleared.has('thread') && cleared.has('ritual'))
  }
})

test('同一个血丝锁定的本机提示分清等待救援、割丝救人和自救',()=>{
  const s=createStiltBattle(),guide=createPetGuide({request:async()=>0})
  for(let i=0;i<180 && s.boss.action!=='pounce';i++)step(s)
  assert.equal(s.stilts.cast.move,'thread')
  assert.match(guide.read(s,false).text,/搭档能用普攻救你/)
  assert.match(guide.read(fromMySeat(structuredClone(s),1),true).text,/普攻割断血丝/)
  s.partner.hp=0
  assert.match(guide.read(s,true).text,/自救/)
  guide.dispose()
})
