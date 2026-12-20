import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Matrix4, Scene, Vector3 } from 'three'
import { createMinyak, createOilEffects, createOilTrail } from '../src/scene/minyak.js'
import { disposeModel } from '../src/scene/surfaces.js'

const idle = { action:'idle', x:0, z:0, yaw:0, hp:1000, progress:0 }
const bounds = actor => new Box3().setFromObject(actor,true)

test('油鬼仔的油面、纹饰和亮眼共用骨架，外层朝向与位置归战场控制', () => {
  const { actor, update } = createMinyak()
  actor.position.set(-2,0,3)
  actor.rotation.y = Math.PI/3
  update(idle,0)
  const box = bounds(actor)
  assert.ok(Math.abs(box.min.y)<.02 && box.max.y>2.25 && box.max.y<2.45)
  const meshes = actor.getObjectsByProperty('isMesh',true)
  assert.equal(meshes.length,3)
  const { skeleton } = meshes[0]
  let triangles=0
  for (const mesh of meshes) {
    assert.ok(mesh.isSkinnedMesh && mesh.skeleton===skeleton)
    const {position,skinIndex,skinWeight} = mesh.geometry.attributes
    triangles += position.count/3
    assert.equal(skinWeight.count,position.count)
    assert.ok(skinIndex.array.every(i=>i<skeleton.bones.length))
    assert.ok(skinWeight.array.every((w,i)=>w===(i%4?0:1)))
  }
  assert.ok(triangles<9000)
  assert.ok(actor.getObjectByName('ember').material.emissiveIntensity>0)
  assert.deepEqual(actor.position.toArray(),[-2,0,3])
  assert.equal(actor.rotation.y,Math.PI/3)
  disposeModel(actor)
})

test('从油影中现身，蓄力伏低，滑行贴地，撞沙翻倒再起身', () => {
  const { actor, update } = createMinyak()
  function pose(action,progress) {
    update({ ...idle, action, progress },progress)
    return bounds(actor)
  }
  assert.ok(pose('arrival',0).max.y<0)
  assert.ok(pose('arrival',.4).max.y>1)
  assert.ok(pose('arrival',1).max.y>2.25)
  assert.ok(pose('windup',.75).max.y<2)
  for (let i=0;i<=16;i++) {
    const box=pose('pounce',i/16)
    assert.ok(Math.abs(box.min.y)<.035 && box.max.y<1.86)
  }
  assert.ok(pose('stunned',.42).max.y<1.5)
  assert.ok(actor.getObjectByName('hips').rotation.x< -1.3)
  update({ ...idle,action:'stunned',progress:.46,hp:970 },.46)
  assert.ok(bounds(actor).min.y>-.05)
  assert.ok(pose('stunned',1).max.y>2.25)
  disposeModel(actor)
})

test('受击、狂暴、阵亡与重新开局会切换表情和油光', () => {
  const { actor, update } = createMinyak()
  const oil=actor.getObjectByName('oil').material
  const fire=actor.getObjectByName('ember').material
  update(idle,0)
  const normal=fire.emissive.getHex()
  update({ ...idle,hp:960 },.5)
  assert.ok(oil.emissiveIntensity>.3)
  update({ ...idle,hp:260,enraged:true },1)
  assert.notEqual(fire.emissive.getHex(),normal)
  const dead={ ...idle,hp:0,action:'dead' }
  update(dead,1.2)
  update(dead,1.9)
  assert.ok(bounds(actor).max.y<1.3)
  assert.equal(fire.emissiveIntensity,0)
  update(idle,0)
  assert.ok(bounds(actor).max.y>2.25)
  assert.equal(fire.emissive.getHex(),normal)
  disposeModel(actor)
})

test('油膜区分减伤和破绽，狂暴三段的眼焰逐段变化，减弱动态时冻结反光',()=>{
  const {actor,update}=createMinyak(true)
  const oil=actor.getObjectByName('oil').material
  const fire=actor.getObjectByName('ember').material
  const shader={uniforms:{},fragmentShader:'#include <opaque_fragment>'}
  oil.onBeforeCompile(shader)
  const {oilClock,oilStrength}=shader.uniforms
  const colors=new Set()
  for (const frenzy of [1,2,3]) {
    update({...idle,action:'windup',enraged:true,frenzy},frenzy)
    colors.add(fire.emissive.getHex())
    assert.ok(oilStrength.value>0)
    assert.equal(oilClock.value,0)
  }
  assert.equal(colors.size,3)
  update({...idle,hp:95},4)
  assert.ok(oil.emissive.b>oil.emissive.r)
  update({...idle,hp:85,action:'recover'},5)
  assert.ok(oil.emissive.b<oil.emissive.r && oilStrength.value===0)
  update({...idle,hp:85,action:'stunned'},6)
  assert.equal(oilStrength.value,0)
  disposeModel(actor)
})

test('倒影复用本体几何，退出雨巷同步释放骨骼纹理、倒影材质和油污实例',()=>{
  const scene=new Scene()
  const {actor}=createMinyak()
  scene.add(actor)
  const effects=createOilEffects(scene,actor,true)
  const echo=scene.getObjectByName('oilFeint'), pools=scene.getObjectByName('oilPools')
  const glass=echo.children.find(node=>node.isMesh)
  const resources=[glass.geometry,glass.material,pools,pools.material,pools.geometry]
  let disposed=0
  for (const item of resources) item.addEventListener('dispose',()=>disposed++)
  glass.skeleton.computeBoneTexture()
  effects.update({...idle,action:'pounce'},1,{time:0})
  assert.equal(scene.getObjectByName('oilTrail').material.uniforms.clock.value,0)
  assert.equal(scene.getObjectByName('oilWake').visible,false)
  disposeModel(scene)
  assert.equal(disposed,resources.length)
  assert.equal(glass.skeleton.boneTexture,null)
})

test('油迹按路程补间并留在原位，掠影先消散，重试清空两批实例', () => {
  const scene=new Scene()
  const { update, reset }=createOilTrail(scene)
  const slick=scene.getObjectByName('oilTrail'), wake=scene.getObjectByName('oilWake')
  assert.equal(scene.children.length,2)
  assert.ok(!slick.visible && !wake.visible)
  update({ ...idle,action:'arrival',progress:.4 },.6)
  assert.equal(slick.count,1)
  const dash={...idle,action:'pounce',yaw:Math.PI/2}
  update(dash,1)
  update({ ...dash,x:4 },1.15)
  assert.ok(slick.count>=8 && wake.count>0)
  const at=i=>{
    const matrix=new Matrix4()
    slick.getMatrixAt(i,matrix)
    return new Vector3().setFromMatrixPosition(matrix)
  }
  assert.ok(at(0).x===0 && at(slick.count-1).x===4)
  update({ ...idle,action:'recover',x:4 },1.2)
  update({ ...idle,x:9 },1.42)
  assert.ok(!wake.visible && slick.visible && at(0).x===0)
  update(idle,2.5)
  assert.ok(!wake.visible && !slick.visible)
  for (let i=0;i<180;i++) {
    update({ ...dash,x:i*.72 },3+i/120)
    assert.ok(slick.count<=slick.instanceMatrix.count && wake.count<=wake.instanceMatrix.count)
  }
  reset()
  assert.ok(!wake.visible && !slick.visible && slick.count===0 && wake.count===0)
  update(idle,0)
  assert.equal(slick.count,0)
  disposeModel(scene)
})
