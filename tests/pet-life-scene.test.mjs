import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createDuoBattle } from '../src/game/combat.ts'
import { PET_LIFE } from '../src/game/petLife.ts'
import { createBattleView } from '../src/scene/arena.js'
import { createSpirit } from '../src/scene/spirit.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await preloadStage(1)

const dt=1/60
const life=()=>({x:-1.3,z:3,hp:60,maxHp:60,action:'follow'})
const fx=actor=>actor.getObjectByName('petEffects')
const slots=(actor,style)=>{
  const g=fx(actor).geometry
  return Array.from({length:g.instanceCount},(_,i)=>i).filter(i=>g.attributes.style.getX(i)===style)
}

test('出击和拾取可被避险打断，转动镜头不改变战斗坐标，休养及归队可复用同一批特效',t=>{
  const camera=new PerspectiveCamera(52,1.6,.08,140)
  camera.position.set(0,4,10)
  const p={hp:100,x:0,z:2,yaw:0}
  for(const [job,name,move] of [['pendekar','tigerCub','pounce'],['healer','tapirCalf','stomp'],
    ['ranger','hornbill','dive'],['bomoh','moonMoth','dust']]){
    const pet=createSpirit(job),{actor}=pet
    t.after(()=>disposeModel(actor))
    const model=actor.getObjectByName(name)
    const state=p.petLife=life()
    const draw=(time,reduced=false)=>pet.update(p,null,camera,time+12,dt,reduced,time)
    draw(0)
    assert.equal(fx(actor),undefined)
    p.petAttack={move,id:1,progress:.31,x:1,z:-1}
    draw(.31)
    assert.ok(actor.position.y>.6)
    const mesh=fx(actor)
    Object.assign(state,{action:'evade',x:2.3,z:1.8})
    camera.lookAt(4,0,0)
    draw(.4)
    assert.deepEqual([actor.position.x,actor.position.z],[2.3,1.8])
    assert.equal(slots(actor,1).length,2)
    assert.ok(Math.abs(model.rotation.z)>.2)
    draw(.4,true)
    assert.equal(model.rotation.z,0)
    delete p.petAttack
    state.action='follow'
    p.petTarget={x:4,z:1,progress:1}
    draw(1)
    assert.equal(actor.position.x,4)
    Object.assign(state,{action:'retreat',hp:15,hitAt:1.2})
    draw(1.2)
    assert.equal(actor.position.x,2.3)
    assert.ok(model.scale.y<1 && slots(actor,0).length>0)
    delete p.petTarget
    const downAt=2
    Object.assign(state,{hp:0,action:'down',reviveAt:downAt+PET_LIFE.reviveDelay})
    draw(downAt)
    const bright=()=>slots(actor,1).filter(i=>mesh.geometry.attributes.tint.getW(i)>.5).length
    assert.equal(bright(),0)
    assert.ok(actor.position.y<.5 && model.scale.y<.6)
    assert.equal(slots(actor,2).length,1)
    draw(downAt+PET_LIFE.reviveDelay/2)
    assert.equal(bright(),slots(actor,1).length/2)
    Object.assign(state,{hp:30,action:'follow',revivedAt:state.reviveAt})
    draw(state.reviveAt)
    assert.ok(slots(actor,4).length>0)
    draw(state.reviveAt+1)
    assert.equal(fx(actor),mesh)
    assert.equal(mesh.visible,false)
    assert.equal(model.scale.y,1)
    pet.preview(0,false,4)
    assert.equal(model.rotation.x,0)
  }
})

test('援救连线从同职业搭档的飞行灵宠出发，按战斗时间消退，倒下的主人不再显示灵宠',t=>{
  const scene=new Scene(),camera=new PerspectiveCamera(52,1.6,.08,140)
  const outfit=appearance(defaultCharacter),s=createDuoBattle()
  const view=createBattleView(scene,camera,outfit,outfit)
  t.after(()=>disposeModel(scene))
  const own=scene.getObjectByName('spirit'),mate=scene.getObjectByName('partnerSpirit')
  s.player.petLife=Object.freeze({...life(),hp:28,aidAt:0,healAt:0})
  s.partner.petLife=Object.freeze({...life(),x:2})
  const draw=time=>view.update(s,0,time,dt,'active')
  draw(21)
  assert.equal(slots(own,7).length,1)
  const i=slots(own,1)[0]
  const {anchor,axis}=fx(own).geometry.attributes
  assert.ok(Math.abs(anchor.getX(i)-axis.getX(i)-mate.position.x)<1e-5)
  assert.ok(Math.abs(anchor.getY(i)-axis.getY(i)-mate.position.y)<1e-5)
  draw(28)
  assert.ok(fx(own).visible)
  s.partner.hp=0
  draw(29)
  assert.ok(!mate.visible && own.visible)
  assert.equal(slots(own,1).length,0)
  assert.equal(slots(own,7).length,1)
  s.time=1.3
  draw(30)
  assert.equal(fx(own).visible,false)
})
