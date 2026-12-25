import test from 'node:test'
import assert from 'node:assert/strict'
import { allyDirector } from '../src/game/allyDirector.ts'
import { allyInput, stepDuoBattle } from '../src/game/combat.ts'
import { groveSafe } from '../src/game/grove.ts'
import { localBattle } from '../src/game/localBattle.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}

test('吟唱快结束时，搭档的位置和操作仍不透露哪一个是真身',()=>{
  const s=localBattle('ranger','ai',5)
  s.boss.progress=.9
  Object.assign(s.partner,s.grove.sites[0])
  const choices=s.grove.sites.map((site,index)=>{
    s.grove.real=index
    Object.assign(s.boss,site)
    return allyInput(s,1)
  })
  for(const choice of choices) {
    assert.deepEqual(choice,choices[0])
    assert.equal(choice.attack,false)
  }
})

test('玩家错过打断时队友仍会躲进亮环，下一轮继续留给玩家辨认',()=>{
  const s=localBattle('pendekar','ai',5),brain=allyDirector(1)
  for(let i=0;i<60*18 && s.grove.cycle<=2;i++) {
    stepDuoBattle(s,[idle,brain.input(s,idle)],1/60)
    assert.equal(s.grove.broken,false)
    if(s.grove.phase==='burst')assert.ok(groveSafe(s.grove,s.partner))
  }
  assert.equal(s.grove.cycle,3)
  assert.equal(s.partner.hp,s.partner.maxHp)
  assert.equal(s.boss.hp,s.boss.maxHp)
})

test('玩家辨出真身后，搭档进圈并参与输出',()=>{
  const s=localBattle('ranger','ai',5),brain=allyDirector(1)
  const interrupts=[]
  let contributed=false
  for(let i=0;i<60*12 && s.grove.cycle===1;i++) {
    const keys=allyInput(s,0)
    stepDuoBattle(s,[keys,brain.input(s,keys)],1/60)
    for(const e of s.events) {
      if(e.type==='interrupt')interrupts.push(e.seat)
      if(e.type==='hit' && e.target==='boss' && e.seat===1 && e.impact)contributed=true
    }
  }
  assert.deepEqual(interrupts,[0])
  assert.equal(s.partner.hp,s.partner.maxHp)
  assert.ok(contributed)
})
