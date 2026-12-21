import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { AID, aidEnd, updateAid } from '../src/game/aid.ts'
import { createAlleyBattle, createStiltBattle } from '../src/game/combat.ts'
import { createBattleView } from '../src/scene/arena.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await Promise.all([2,3].map(preloadStage))

function setup(t,stage,reduced=false) {
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const outfit=appearance(defaultCharacter)
  const view=createBattleView(scene,camera,outfit,outfit,reduced,stage===2,0,stage===3)
  const s=stage===2?createAlleyBattle():createStiltBattle()
  const get=name=>scene.getObjectByName(name)
  const draw=(time,yaw=0)=>{
    s.time=time
    view.update(s,yaw,time,1/60,'active')
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  draw(AID.callAt)
  assert.equal(get('aidGuest'),undefined)
  s.aid.question={kind:'answer',bossId:0,until:s.time+1,answer:true,source:'local'}
  s.aid.called=true
  updateAid(s)
  const g=s.aid.guest
  draw(g.start+.1)
  s.time=g.start+1
  updateAid(s)
  assert.ok(g.cast)
  draw((g.cast.at+g.cast.hitAt)/2)
  return {s,g,get,draw,camera,view}
}

test('雨巷血咒按模拟锁定圆心与半径，反噬不连线，咒击只落在圈内',t=>{
  const {s,g,get,draw}=setup(t,2)
  assert.ok(get('penanggalMask') && get('orangMinyak'))
  assert.equal(get('penanggalRobe'),undefined)
  const c=g.cast,seal=get('aidCurse'),rays=get('aidRays'),orb=get('aidBloodOrb')
  assert.equal(seal.geometry.parameters.width,2.36*AID.radius)
  assert.ok(Math.abs(seal.material.uniforms.progress.value-.5)<1e-6)
  const p=c.seat?s.partner:s.player
  const danger=get('aidDanger'+c.seat)
  assert.ok(danger.visible)
  assert.deepEqual(danger.position.toArray(),[p.x,2.66,p.z])
  const away=()=>Math.hypot(orb.position.x-c.x,orb.position.z-c.z)
  const midway=away()
  assert.ok(orb.visible && orb.position.y>2 && midway>1)
  assert.ok(rays.count>1)
  draw(c.at+.15)
  assert.ok(away()>midway)
  assert.equal(rays.count,0)
  p.x+=3
  s.aid.wounds=14
  draw(c.hitAt-.4)
  assert.equal(seal.position.x,c.x)
  assert.equal(seal.position.z,c.z)
  assert.ok(away()<midway)
  assert.equal(danger.visible,false)
  draw(c.hitAt+.09)
  assert.equal(away(),0)
  assert.ok(get('impactRays').count>0)
  assert.equal(rays.count,1)
  const m=rays.instanceMatrix.array
  assert.ok(Math.abs(m[12]-c.x)<1e-6 && Math.abs(m[14]-c.z)<1e-6)
  assert.equal(m[4],0)
  assert.equal(m[6],0)
  delete g.cast
  draw(c.hitAt+.4)
  assert.ok(!seal.visible && !rays.visible && !orb.visible)
  let released=0
  seal.material.addEventListener('dispose',()=>released++)
  delete s.aid.guest
  draw(c.hitAt+.5)
  assert.equal(released,1)
  assert.equal(get('aidGuest'),undefined)
  assert.ok(get('orangMinyak').visible)
})

test('两人离开血咒预警后，横竖屏转动镜头仍可见原落点和飞行球',t=>{
  const {s,g,get,draw,camera,view}=setup(t,2)
  Object.assign(g.cast,{x:3,z:7})
  Object.assign(s.player,{x:-3,z:-2})
  Object.assign(s.partner,{x:1,z:-3})
  for(const ratio of [16/9,9/19]) {
    camera.aspect=ratio
    camera.updateProjectionMatrix()
    for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
      view.reset()
      draw(g.cast.hitAt-.4,yaw)
      for(const point of [get('aidBloodOrb').position,get('aidCurse').position]) {
        const v=point.clone().project(camera)
        assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<.85)
      }
    }
  }
})

test('减少动态时血咒保留飞行球和落点，省去拖尾，重复快照只炸开一次',t=>{
  const {g,get,draw}=setup(t,2,true)
  assert.ok(get('aidBloodOrb').visible && get('aidCurse').visible)
  assert.equal(get('aidRays').visible,false)
  draw(g.cast.hitAt+.01)
  const shards=get('impactShards')
  assert.ok(shards.count>0)
  const count=shards.count
  draw(g.cast.hitAt+.01)
  assert.equal(shards.count,count)
})

test('高脚屋潮息使用平头矩形，预警从龙影铺至场边，横竖屏和减少动态模式可见，再战时完全卸载',t=>{
  const {s,g,get,draw,camera,view}=setup(t,3,true)
  const c=g.cast,end=aidEnd(g,c)
  assert.ok(get('nagaSkull') && get('penanggal'))
  assert.equal(get('nagaSpine'),undefined)
  const lane=get('aidLane')
  assert.ok(lane.visible)
  s.aid.wounds=12
  draw(c.hitAt-.4)
  assert.equal(get('aidRays').count,0)
  assert.ok(get('aidDanger'+c.seat).visible)
  assert.equal(lane.scale.x,2*AID.halfWidth)
  for(const [z,p] of [[-.5,g],[.5,end]]) {
    const v=lane.localToWorld(new Vector3(0,0,z))
    assert.ok(Math.hypot(v.x-p.x,v.z-p.z)<1e-6)
  }
  for(const ratio of [16/9,9/19]) {
    camera.aspect=ratio
    camera.updateProjectionMatrix()
    for(const yaw of [0,Math.PI/2,Math.PI,-Math.PI/2]) {
      view.reset()
      draw(c.hitAt-.2,yaw)
      for(const p of [s.player,s.partner,s.stilts.lamp,g]) {
        const v=new Vector3(p.x,p===g?2.73:1,p.z).project(camera)
        assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1)
      }
    }
  }
  draw(c.hitAt+.08)
  assert.equal(get('aidRays').count,1)
  assert.equal(get('aidDanger'+c.seat).visible,false)
  view.reset()
  assert.equal(get('aidGuest'),undefined)
  assert.ok(get('penanggal'))
})
