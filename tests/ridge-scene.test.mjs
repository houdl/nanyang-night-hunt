import test from 'node:test'
import assert from 'node:assert/strict'
import { Scene, PerspectiveCamera, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { ARENA_RADIUS } from '../src/game/arenaBounds.ts'
import { createRidgeBattle } from '../src/game/combat.ts'
import { RIDGE } from '../src/game/ridge.ts'
import { createBattleView } from '../src/scene/arena.js'
import { preloadStage } from '../src/scene/stageAssets.js'
import { disposeModel } from '../src/scene/surfaces.js'

await preloadStage(6)

function setup(t,reduced=false){
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const outfit=appearance(defaultCharacter)
  const view=createBattleView(scene,camera,outfit,outfit,reduced,false,0,false,false,6)
  const state=createRidgeBattle('pendekar','healer')
  const get=name=>scene.getObjectByName(name)
  const draw=(time,mode='active')=>view.update(state,0,time,1/60,mode)
  t.after(()=>disposeModel(scene))
  return {get,draw,state,view,camera,scene}
}

test('第三扑从追踪到扑出，竖屏可以看清六根石柱，远端不被雾遮住',t=>{
  const {scene,camera,state,draw,view}=setup(t)
  camera.aspect=9/19
  camera.updateProjectionMatrix()
  Object.assign(state.ridge,{strike:3,pillar:0})
  Object.assign(state.boss,{targetX:0,targetZ:6.2,progress:.7})
  for(const phase of ['windup','pounce']) {
    state.ridge.phase=state.boss.action=phase
    view.reset()
    draw(10)
    camera.updateMatrixWorld()
    for(const {x,z} of RIDGE.pillars) {
      const v=new Vector3(x,1,z)
      assert.ok(-v.clone().applyMatrix4(camera.matrixWorldInverse).z<scene.fog.far-10)
      v.project(camera)
      assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1)
    }
  }
})

test('月下山径场景合批，战斗前化形，预警与石柱匹配战斗坐标',t=>{
  const {get,draw,state}=setup(t)
  draw(4.5,'intro')
  const form=get('harimauSkin')
  assert.ok(form.getObjectByName('hips').scale.x<.01)
  assert.ok(form.getObjectByName('human').scale.x>.99)
  assert.equal(get('ridgeForest').material.clippingPlanes.length,1)
  const trail=get('ridgeTrail')
  trail.geometry.computeBoundingBox()
  const {max,min}=trail.geometry.boundingBox
  assert.ok(max.x>2*ARENA_RADIUS && min.y<0 && max.y<.001)
  assert.equal(trail.material.clippingPlanes,null)
  assert.equal(get('bossToyol'),undefined)
  RIDGE.pillars.forEach(({x,z},i)=>{
    assert.deepEqual(get('moonPillar'+i).position.toArray(),[x,0,z])
  })
  state.boss.progress=1
  draw(8)
  assert.equal(form.getObjectByName('hips').scale.x,1)
  assert.ok(form.getObjectByName('human').scale.x<.01)
  const meshes=form.children.filter(child=>child.isSkinnedMesh)
  assert.equal(meshes.length,2)
  assert.equal(meshes[0].skeleton,meshes[1].skeleton)
  assert.equal(get('tigerPounce').visible,false)
})

test('减少动态效果时仍显示三扑方向、锁定、目标爪痕和撞柱失衡，再战清空',t=>{
  const {get,draw,state,view}=setup(t,true)
  const b=state.boss,r=state.ridge
  const lane=get('tigerPounce'),mark=get('ridgeClaws'),aim=get('ridgeAim')
  r.phase='windup'
  Object.assign(b,{action:'windup',targetSeat:1,targetX:1,targetZ:5})
  for(const strike of [1,2,3]){
    r.strike=strike
    r.pillar=strike===3?0:null
    b.progress=RIDGE.lockAt-.01
    draw(10)
    assert.ok(lane.visible && mark.visible)
    assert.equal(mark.position.x,state.partner.x)
    assert.equal(mark.material.uniforms.strike.value,strike)
    assert.equal(lane.material.uniforms.halfWidth.value,RIDGE.width/2)
    assert.equal(lane.material.uniforms.reach.value,Math.hypot(b.targetX-b.x,b.targetZ-b.z))
    assert.equal(lane.material.uniforms.lock.value,0)
    assert.equal(aim.visible,strike===3)
    b.progress=RIDGE.lockAt
    draw(11)
    assert.equal(lane.material.uniforms.lock.value,1)
    assert.equal(lane.material.uniforms.clock.value,0)
  }
  assert.equal(aim.position.z,RIDGE.pillars[0].z)
  r.phase='pounce'
  Object.assign(b,{action:'pounce',progress:.5})
  draw(12)
  assert.ok(get('harimauSkin').position.y>0)
  r.phase='exposed'
  Object.assign(b,{action:'stunned',progress:.03})
  draw(13)
  assert.ok(mark.visible && !lane.visible && !get('ridgeShock').visible)
  assert.equal(mark.material.uniforms.stun.value,1)
  view.reset()
  Object.assign(state,createRidgeBattle('pendekar','healer'))
  draw(0,'ready')
  assert.ok(!mark.visible && !lane.visible && !aim.visible)
})
