import assert from 'node:assert/strict'
import test from 'node:test'
import {createDuoBattle,stepDuoBattle} from '../src/game/combat.ts'

const idle={x:0,z:0}
const q={...idle,counter:true}
const e={...idle,dash:true}

function advance(s,frames,first=idle,second=idle) {
  for(let i=0;i<frames;i++)stepDuoBattle(s,[first,second],1/60)
}

test('药师施放后有空档，双药师可错开施放，分别计算治疗和护盾冷却',()=>{
  const s=createDuoBattle('healer','healer')
  s.shades=[]
  for(const b of [s.boss,s.twin])Object.assign(b,{action:'recover',duration:30})
  const {player:p,partner:ally}=s
  p.hp=ally.hp=30
  p.energy=ally.energy=100

  advance(s,1,q)
  assert.equal(p.counterCd,10)
  advance(s,59)
  advance(s,1,e)
  assert.equal(p.dashCd,12)
  advance(s,6*60-1)
  assert.equal(s.fields.length,0)
  for(const member of [p,ally])assert.deepEqual([member.hp,member.shield],[60,0])

  // 第一名药师的两个技能都在冷却，第二人可以接力。
  advance(s,60,q,q)
  advance(s,60,e,e)
  assert.equal(p.energy,45)
  assert.equal(ally.energy,45)
  assert.ok(p.counterCd>0 && p.dashCd>0)
  for(const member of [p,ally])assert.equal(member.shield,28)
  advance(s,3*60)
  for(const member of [p,ally])assert.equal(member.hp,90)
  assert.equal(p.counterCd,0)
  assert.ok(p.dashCd>0 && ally.counterCd>0 && ally.dashCd>0)
})
