import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera,Scene,Vector3 } from 'three'
import { appearance,defaultCharacter } from '../src/game/character.ts'
import { createGroveBattle } from '../src/game/combat.ts'
import { GROVE,groveOpening } from '../src/game/grove.ts'
import { createBattleView } from '../src/scene/arena.js'
import { preloadStage } from '../src/scene/stageAssets.js'
import { disposeModel } from '../src/scene/surfaces.js'

await preloadStage(5)

function setup(t,reduced=false) {
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const view=createBattleView(scene,camera,appearance(defaultCharacter),undefined,reduced,false,0,false,false,5)
  const state=createGroveBattle()
  const get=name=>scene.getObjectByName(name)
  function draw(time=7,yaw=0,phase='active'){
    view.update(state,yaw,time,1/60,phase)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  return {camera,view,state,draw,get,scene}
}

test('芭蕉林轮换真身时逆风叶跟随落点，横竖屏转镜均能看到三道身影',t=>{
  const {camera,view,state,draw,get,scene}=setup(t)
  const leaves=get('counterwind'),petals=get('phantomPetals')
  draw(4,0,'intro')
  assert.ok(!leaves.visible && !petals.visible)
  assert.equal(get('bananaGrove').material.clippingPlanes.length,1)
  for(const aspect of [16/9,9/19]){
    camera.aspect=aspect
    camera.updateProjectionMatrix()
    for(let cycle=1;cycle<=6;cycle++){
      const g=state.grove=groveOpening(cycle)
      const real=g.sites[g.real]
      Object.assign(state.boss,real,{progress:.48})
      for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
        view.reset()
        draw(8,yaw)
        let count=0
        scene.traverseVisible(m=>{if(m.name==='groveChant')count++})
        assert.equal(count,3)
        for(const p of g.sites)for(const y of [0,3.25]){
          const v=new Vector3(p.x,y,p.z)
          assert.ok(-v.clone().applyMatrix4(camera.matrixWorldInverse).z<scene.fog.far-10)
          v.project(camera)
          assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1)
        }
      }
      assert.ok(leaves.visible && petals.visible)
      for(let i=0;i<leaves.count;i++){
        const p=new Vector3().fromArray(leaves.instanceMatrix.array,i*16+12)
        assert.ok(Math.hypot(real.x-p.x,real.z-p.z)<2.1)
      }
      for(let i=0;i<petals.count;i++){
        const p=new Vector3().fromArray(petals.instanceMatrix.array,i*16+12)
        assert.ok(Math.hypot(real.x-p.x,real.z-p.z)>4.5)
      }
    }
  }
})

test('减少动态效果时保留辨认线索，未打断的禁区、打断后的安全圈和重试互不残留',t=>{
  const {view,state,draw,get}=setup(t,true)
  const g=state.grove
  const u=get('groveClearing').material.uniforms
  draw()
  const leaves=get('counterwind'),petals=get('phantomPetals')
  const before=leaves.instanceMatrix.array.slice()
  draw(8)
  assert.deepEqual(leaves.instanceMatrix.array,before)
  g.phase='gather'
  draw(9)
  assert.ok(!leaves.visible && !petals.visible)
  assert.equal(u.refuge.value.x,state.boss.x)
  assert.equal(u.refuge.value.y,state.boss.z)
  assert.equal(u.outer.value,GROVE.safeRadius)
  assert.equal(u.inner.value,GROVE.innerRadius)
  g.broken=true
  draw(10)
  assert.ok(u.warn.value>0)
  assert.equal(u.inner.value,0)
  g.phase='burst'
  draw(11)
  assert.equal(u.burst.value,1)
  g.phase='exposed'
  draw(12)
  assert.equal(u.warn.value,0)
  assert.equal(u.burst.value,0)
  view.reset()
  Object.assign(state,createGroveBattle())
  draw(0,0,'ready')
  assert.ok(leaves.visible && petals.visible)
  assert.equal(u.warn.value,0)
})
