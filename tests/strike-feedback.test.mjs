import assert from 'node:assert/strict'
import test from 'node:test'
import { Group, Scene } from 'three'
import { createImpacts } from '../src/scene/impacts.js'
import { bossReaction } from '../src/scene/strikeMotion.js'
import { combatCues } from '../src/audio/cues.ts'
import { createRidgeBattle } from '../src/game/combat.ts'

test('重击、暴击与破防使用三种轮廓，沿用普通命中的粒子预算',()=>{
  const scene=new Scene(),effects=createImpacts(scene)
  const rays=scene.getObjectByName('impactRays')
  const point={x:0,y:1,z:0}
  function shapes(kind){
    effects.reset()
    if(kind==='fracture')effects.burst(point,kind)
    else effects.strike(point,'bomoh',kind)
    effects.update(.09)
    return Array.from(rays.geometry.getAttribute('motif').array.slice(0,rays.count))
  }
  const base=shapes('light'),heavy=shapes('heavy'),critical=shapes('critical'),fracture=shapes('fracture')
  const detail=new Set()
  for(const parts of [heavy,critical,fracture]){
    assert.equal(parts.length,base.length)
    const unique=new Set(parts.filter(k=>!base.includes(k) && k!==heavy[1]))
    assert.equal(unique.size,1)
    detail.add(...unique)
  }
  assert.equal(detail.size,3)
})

test('破防后仰强于暴击，紧随的轻击不抢动作，回弹后归位，减少动态时不旋转',()=>{
  function kick(kind,reduced=false){
    const actor=new Group()
    const reaction=bossReaction({actor},reduced)
    reaction.strike(kind,0,1)
    reaction.strike('light',Math.PI,1.03)
    function angle(age){
      actor.rotation.set(0,0,0)
      reaction.apply(1+age,true)
      return actor.rotation.x
    }
    return angle
  }
  const broken=kick('fracture')
  assert.ok(kick('heavy')(.06)>0)
  assert.ok(broken(.06)>kick('critical')(.06))
  assert.ok(broken(.28)<0)
  assert.equal(broken(.36),0)
  assert.equal(kick('fracture',true)(.06),0)
})

test('藤网拦截成功进入失衡时才播碎裂声，重复快照保持安静',()=>{
  const s=createRidgeBattle('ranger')
  const sounds=[],cue=combatCues(id=>sounds.push(id))
  s.events=[{type:'snare',target:'boss'}]
  s.time=1
  s.boss.action='recover'
  cue(s,0)
  assert.deepEqual(sounds,['vines'])
  s.time=2
  s.boss.action='stunned'
  cue(s,0)
  cue(structuredClone(s),0)
  assert.deepEqual(sounds,['vines','vines','fracture'])
})
