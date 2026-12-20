import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createStiltBattle, STILTS } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { createBattleView } from '../src/scene/arena.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { INTRO } from '../src/scene/opening.js'

function setup(t,reduced=false) {
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const outfit=appearance(defaultCharacter)
  const view=createBattleView(scene,camera,outfit,outfit,reduced,false,0,true)
  const state=createStiltBattle()
  function draw(time,phase='active',yaw=0) {
    view.update(state,yaw,time,1/60,phase)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  const get=name=>scene.getObjectByName(name)
  return {state,get,draw,camera,view}
}

test('高脚屋木台没有盖住技能预警，场景和飞头降各部件限制在固定几何批次内', t=>{
  const {get,draw}=setup(t)
  draw(INTRO.end,'ready')
  const deck=get('teakJetty')
  deck.geometry.computeBoundingBox()
  assert.ok(deck.geometry.boundingBox.max.y<.01)
  assert.ok(get('stiltHouses').material.clippingPlanes.length===1)
  assert.ok(get('moonlitInlet'))
  assert.equal(get('bossToyol'),undefined)
  assert.equal(get('twinMark'),undefined)
  let triangles=0,draws=0
  for(const name of ['stiltHouses','teakJetty','penanggal','penanggalRobe','soulLamp']){
    get(name).traverse(m=>{
      if(!m.geometry)return
      for(const attr of Object.values(m.geometry.attributes))assert.ok(attr.array.every(Number.isFinite))
      triangles+=(m.geometry.index??m.geometry.attributes.position).count/3
      draws++
    })
  }
  assert.ok(triangles<30000)
  assert.ok(draws<=10)
})

test('开场头身分离，月印随视角和席位交换，点亮引魂灯后回返合体，再战复位', t=>{
  const {state,get,draw,view}=setup(t)
  const {boss,stilts:s}=state
  const head=get('penanggal'),face=get('penanggalMask'),body=get('penanggalRobe')
  const mark=get('moonSeal'),spark=get('lampSpark'),flame=get('soulFlame')
  draw(INTRO.arrival,'intro')
  assert.ok(!mark.visible)
  const first=face.position.y
  draw(INTRO.end,'ready')
  assert.ok(face.position.y>first+.5)
  assert.ok(mark.visible)
  assert.equal(mark.position.x,state.player.x)
  Object.assign(boss,{x:s.body.x-STILTS.lure-1,z:s.body.z+1})
  fromMySeat(state,1)
  draw(8)
  assert.ok(flame.visible)
  assert.equal(mark.position.x,state.partner.x)
  assert.equal(head.position.x,boss.x)
  assert.equal(body.position.x,s.body.x)
  assert.equal(get('soulLamp').position.x,s.lamp.x)
  s.light=.5
  draw(8.5)
  assert.ok(spark.visible)
  assert.equal(spark.position.x,(s.lamp.x+s.body.x)/2)
  Object.assign(s,{phase:'return',light:1})
  Object.assign(boss,{action:'flee',progress:.5})
  draw(9)
  assert.ok(!spark.visible && !mark.visible)
  s.phase='exposed'
  Object.assign(boss,{...s.body,action:'stunned',progress:.4})
  draw(10)
  assert.ok(!flame.visible)
  assert.equal(head.position.x,body.position.x)
  assert.equal(head.position.z,body.position.z)
  assert.ok(face.position.y<first)
  view.reset()
  Object.assign(state,createStiltBattle())
  draw(0,'ready')
  assert.ok(!spark.visible && !flame.visible && mark.visible)
})

test('双人分开引头和点灯时，横竖屏和转镜均能看到月印、灯架、躯体和砸地起跳', t=>{
  const {state,draw,view,camera}=setup(t,true)
  Object.assign(state.player,{x:-8,z:4})
  Object.assign(state.partner,{x:3,z:-2})
  Object.assign(state.boss,{x:-7,z:2.5,action:'windup',skill:'slam',targetX:-8,targetZ:4})
  for(const aspect of [16/9,9/19]){
    camera.aspect=aspect
    if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
    camera.updateProjectionMatrix()
    for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
      view.reset()
      draw(12,'active',yaw)
      for(const [actor,h] of [[state.boss,4.25],[state.player,3.35],[state.partner,2.66],
        [state.stilts.lamp,2.44],[state.stilts.body,2.6]]){
        const v=new Vector3(actor.x,h,actor.z).project(camera)
        assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1 && Math.abs(v.z)<1)
      }
    }
  }
})
