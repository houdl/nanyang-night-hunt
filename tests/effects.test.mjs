import assert from 'node:assert/strict'
import test from 'node:test'
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createBattle } from '../src/game/combat.ts'
import { createBattleView } from '../src/scene/arena.js'
import { createImpacts } from '../src/scene/impacts.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await preloadStage(1)

test('连续命中只使用两套实例缓冲和一盏近光，过期和重试时立即熄灭', () => {
  const scene = new Scene()
  const fx = createImpacts(scene)
  const rays = scene.getObjectByName('impactRays')
  const shards = scene.getObjectByName('impactShards')
  const light = scene.getObjectByName('impactLight')
  const initial = [...scene.children]
  const matrix = new Matrix4()
  for (let i=0; i<30; i++) fx.burst({ x:i, z:0 }, 'shatter')
  fx.update(1/60)
  assert.deepEqual(scene.children, initial)
  for (const instance of [rays,shards]) {
    assert.equal(instance.count,instance.instanceMatrix.count)
    assert.ok(instance.instanceMatrix.array.every(Number.isFinite))
    assert.ok(instance.instanceColor.array.every(Number.isFinite))
  }
  rays.getMatrixAt(0,matrix)
  assert.equal(matrix.elements[12],29)
  assert.equal(light.position.x,29)
  assert.ok(light.intensity>0)
  fx.update(.81)
  assert.ok(!rays.visible && !shards.visible && light.intensity===0)
  fx.burst({x:1,z:-1},'guard')
  fx.update(.03)
  assert.ok(light.color.b > light.color.r)
  fx.reset()
  assert.equal(rays.count+shards.count+light.intensity,0)
})

test('减少动态效果时保留五个碎片提示，关闭爆闪和瞬时点光', () => {
  const scene = new Scene()
  const fx = createImpacts(scene,true)
  fx.burst({x:0,z:3},'hurt')
  fx.update(1/60)
  assert.equal(scene.getObjectByName('impactRays').visible,false)
  assert.equal(scene.getObjectByName('impactShards').count,5)
  assert.equal(scene.getObjectByName('impactLight').intensity,0)
})

test('剑光按时间消退，命中火花停在攻击者一侧，换场后无残影', () => {
  const scene = new Scene()
  const camera = new PerspectiveCamera(52,16/9,.08,140)
  const view = createBattleView(scene,camera,appearance(defaultCharacter))
  const state = createBattle()
  const trail = scene.getObjectByName('swordTrail')
  const rays = scene.getObjectByName('impactRays')
  Object.assign(state.player,{action:'attack',combo:2,z:-1,progress:.4})
  view.event({type:'hit',target:'boss'},state,1)
  const draw = t => view.update(state,0,t,1/60,'active')
  draw(1)
  const matrix = new Matrix4()
  rays.getMatrixAt(0,matrix)
  const point = new Vector3().setFromMatrixPosition(matrix)
  assert.ok(state.boss.z < point.z && point.z < state.player.z)
  state.boss.z -= 1.2
  state.player.action='idle'
  draw(1.1)
  rays.getMatrixAt(0,matrix)
  assert.equal(matrix.elements[14],point.z)
  assert.ok(trail.visible)
  draw(1.23)
  assert.ok(!trail.visible)
  state.player.action='attack'
  draw(1.3)
  assert.ok(trail.visible)
  view.reset()
  assert.ok(!trail.visible && !rays.visible)
})

test('首关退出时共享骨骼和实例缓冲各释放一次', () => {
  const scene = new Scene()
  const view = createBattleView(scene,new PerspectiveCamera(),appearance(defaultCharacter))
  view.update(createBattle({opening:true}),0,0,0,'ready')
  const skeletons = new Set(), calls = []
  scene.traverse(node => {
    if (node.isSkinnedMesh) skeletons.add(node.skeleton)
    if (node.isInstancedMesh) node.addEventListener('dispose',()=>calls.push(node))
  })
  assert.equal(skeletons.size,6) // 剑客、马来虎、小鬼和三道幻影
  for (const skeleton of skeletons) {
    skeleton.computeBoneTexture()
    skeleton.boneTexture.addEventListener('dispose',()=>calls.push(skeleton))
  }
  disposeModel(scene)
  assert.equal(calls.length, skeletons.size+scene.getObjectsByProperty('isInstancedMesh',true).length)
  assert.equal(new Set(calls).size,calls.length)
  for(const skeleton of skeletons) assert.equal(skeleton.boneTexture,null)
})
