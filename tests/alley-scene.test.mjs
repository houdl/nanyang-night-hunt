import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Plane, Scene, Vector3 } from 'three'
import { ALLEY, ARENA_RADIUS, createAlleyBattle, stepDuoBattle } from '../src/game/combat.ts'
import { createAlley } from '../src/scene/alley.js'
import { disposeModel } from '../src/scene/surfaces.js'

function setup(reduced=false) {
  const scene=new Scene()
  const camera=new PerspectiveCamera(52,16/9,.08,140)
  camera.position.set(0,6.15,10.8)
  const alley=createAlley(scene,reduced)
  const floor=scene.getObjectByName('alleyStreet')
  const rain=scene.getObjectByName('alleyRain')
  const bags=['leftSandbag','rightSandbag'].map(name=>scene.getObjectByName(name))
  return {scene,camera,alley,floor,rain,bags}
}

test('骑楼、路灯和花盆都在战斗半径外，路面始终低于油迹与预警',()=>{
  const {scene,alley,floor,bags}=setup()
  const meshes=scene.children.filter(m=>m.isMesh)
  assert.ok(meshes.length<=6)
  let triangles=0
  for (const {geometry} of meshes) {
    triangles+=(geometry.index ?? geometry.attributes.position).count/3
    for(const attr of Object.values(geometry.attributes)) {
      assert.equal(attr.count,geometry.attributes.position.count)
      assert.ok(attr.array.every(Number.isFinite))
    }
  }
  assert.ok(triangles<45000)
  const pos=alley.props.geometry.attributes.position
  for(let i=0;i<pos.count;i++) assert.ok(Math.hypot(pos.getX(i),pos.getZ(i))>ARENA_RADIUS)
  floor.geometry.computeBoundingBox()
  assert.ok(floor.geometry.boundingBox.max.y<.014)
  assert.equal(floor.material.uniforms.reach.value,ALLEY.reach)
  assert.equal(floor.material.uniforms.radius.value,ALLEY.sandRadius)
  assert.deepEqual(floor.material.uniforms.ropes.value.toArray(),[ALLEY.ropeX,ALLEY.ropeZ])
  for(const [index,bag] of bags.entries()) {
    assert.deepEqual(bag.position.toArray(),[(2*index-1)*ALLEY.ropeX,0,ALLEY.ropeZ])
    bag.geometry.computeBoundingBox()
    assert.ok(bag.geometry.boundingBox.max.y<1)
  }
})

test('双方均可拉绳，仅触发侧回弹，滑倒消耗沙地后仍保留共同冷却',()=>{
  const {alley,camera,floor,bags}=setup()
  const trap=floor.material.uniforms.trap.value
  const idle={x:0,z:0,attack:false,counter:false,dodge:false,dash:false}
  for(const seat of [0,1]) {
    const state=createAlleyBattle()
    const draw=()=>alley.update(state.time,camera,0,state.alley)
    draw()
    assert.deepEqual(trap.toArray(),[0,1])
    const inputs=[idle,idle]
    inputs[seat]={...idle,interact:true}
    stepDuoBattle(state,inputs,1/60)
    draw()
    assert.deepEqual(trap.toArray(),[1,0])
    assert.ok(bags[seat].scale.y<1)
    assert.equal(bags[1-seat].scale.y,1)
    assert.equal(bags[0].material.color.r,bags[1].material.color.r)
    Object.assign(state.boss,{action:'pounce',x:0,z:-ALLEY.sandRadius-.05,targetX:0,targetZ:5})
    stepDuoBattle(state,[idle,idle],1/60)
    draw()
    assert.equal(state.boss.action,'stunned')
    assert.equal(trap.x,0)
    assert.ok(trap.y>0 && trap.y<1)
    alley.update(0,camera)
    assert.deepEqual(trap.toArray(),[0,1])
    assert.ok(bags.every(bag=>bag.scale.y===1 && bag.material.color.r>1))
  }
})

test('镜头遮挡同步裁掉灯光，退出关卡时释放路面积水和霓虹贴图',()=>{
  const {scene,alley,camera,rain,floor}=setup()
  const clip=new Plane(new Vector3(0,0,-1),5.2)
  alley.props.material.clippingPlanes=[clip]
  const {cut,clock}=rain.material.uniforms
  alley.update(1,camera,1)
  assert.deepEqual(cut.value.toArray(),[0,0,-1,5.2])
  assert.equal(floor.material.uniforms.omen.value,1)
  assert.equal(clock.value,1)
  alley.props.material.clippingPlanes=null
  alley.update(2,camera)
  assert.deepEqual(cut.value.toArray(),[0,0,0,1])
  assert.equal(floor.material.uniforms.omen.value,0)
  const disposed=new Set()
  for (const key of ['strip','grain']) {
    const tex=floor.material.uniforms[key].value
    assert.ok(tex.image.data.some(Boolean))
    tex.addEventListener('dispose',()=>disposed.add(key))
  }
  disposeModel(scene)
  assert.equal(disposed.size,2)
})

test('减弱动态效果时不生成飘雨，机关与沙地判定照常显示',()=>{
  const {alley,camera,rain,floor,bags}=setup(true)
  const corners=rain.geometry.attributes.corner
  for(let i=0;i<corners.count;i++) assert.ok(corners.getZ(i)>0)
  alley.update(2,camera,0,{sand:ALLEY.sandTime,cooldown:ALLEY.cooldown,ropeX:ALLEY.ropeX})
  assert.equal(rain.material.uniforms.clock.value,0)
  assert.ok(bags.every(b=>b.scale.y===1))
  assert.deepEqual(floor.material.uniforms.trap.value.toArray(),[1,0])
})
