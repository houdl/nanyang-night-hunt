import test from 'node:test'
import assert from 'node:assert/strict'
import { Bone, Box3, Skeleton, SkinnedMesh, Vector3 } from 'three'
import { appearance, defaultCharacter, professions } from '../src/game/character.ts'
import { createFighters, createShade, createSwordsman } from '../src/scene/fighters.js'

const setup = () => createFighters(appearance(defaultCharacter))
const idle = { action: 'idle', progress: 0 }

test('四种职业各自共用一套蒙皮骨骼，顶点权重归一，呼吸时脚底贴近台面', () => {
  for (const job of professions) {
    const outfit = appearance({ ...defaultCharacter, profession: job.id, cloth: job.cloth })
    const { hero, update } = createSwordsman(outfit, false)
    const meshes = hero.getObjectsByProperty('isMesh', true)
    assert.ok(meshes.length > 0 && meshes.length <= 3)
    const { skeleton } = meshes[0]
    assert.ok(skeleton instanceof Skeleton && skeleton.bones.every(b => b instanceof Bone))
    let mixed = 0
    for (const mesh of meshes) {
      assert.ok(mesh instanceof SkinnedMesh && mesh.skeleton === skeleton)
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes
      assert.equal(skinIndex.count, position.count)
      assert.equal(skinWeight.count, position.count)
      assert.ok(skinIndex.array.every(i => i < skeleton.bones.length))
      assert.ok(skinWeight.array.every(w => w >= 0 && w <= 1))
      for (let i = 0; i < skinWeight.count; i++) {
        const w = skinWeight.getX(i)
        assert.ok(Math.abs(w + skinWeight.getY(i) + skinWeight.getZ(i) + skinWeight.getW(i) - 1) < 1e-6)
        if (w > 0 && w < 1) mixed++
      }
    }
    assert.ok(mixed > 0)
    const chest = skeleton.getBoneByName('body')
    update(idle, 0)
    const rest = chest.position.y
    update(idle, .6)
    assert.ok(chest.position.y > rest)
    const bounds = new Box3().setFromObject(hero, true)
    assert.ok(Math.abs(bounds.min.y) < .02 && bounds.max.y < 4.3)
  }
})

test('头巾尾带受连续骨骼驱动，奔跑时相对后脑向后扬，左右脚轮流承重', () => {
  const { hero, update } = setup()
  const cloth = hero.getObjectByName('cloth')
  const { skeleton } = cloth
  const { skinIndex, skinWeight } = cloth.geometry.attributes
  const end = skeleton.getBoneByName('ribbon4')
  const id = skeleton.bones.indexOf(end)
  let vertex = -1
  for (let i = 0; i < skinIndex.count; i++) {
    if (skinIndex.getY(i) === id && skinWeight.getY(i) === .5) {
      assert.equal(skeleton.bones[skinIndex.getX(i)], end.parent)
      vertex = i
      break
    }
  }
  assert.ok(vertex >= 0)
  const head = skeleton.getBoneByName('head')
  const tail = () => head.worldToLocal(cloth.localToWorld(cloth.getVertexPosition(vertex, new Vector3())))
  update(idle, idle, 0)
  const resting = tail()
  for (const [phase, support, swing] of [[0,'footR','footL'], [Math.PI,'footL','footR']]) {
    update({ action: 'run', progress: 0 }, idle, phase/13.2)
    const footY = name => skeleton.getBoneByName(name).getWorldPosition(new Vector3()).y
    assert.ok(Math.abs(footY(support)-.17*.59) < .001)
    assert.ok(footY(swing) > footY(support) + .24)
    assert.ok(tail().z < resting.z - .3)
  }
})

test('小鬼蓄力张口，受击短暂后仰后恢复，位移和眼睛材质保持独立', () => {
  const { toyol, update } = setup()
  const jaw = toyol.getObjectByName('jaw')
  const eyes = toyol.getObjectByName('eyeLight').material
  const head = toyol.getObjectByName('head')
  update(idle, { ...idle, hp: 100 }, 0)
  const closed = jaw.scale.y
  const energy = eyes.emissiveIntensity
  update(idle, { action:'windup', progress:.9, hp:100 }, .9)
  assert.ok(jaw.scale.y > closed+.25 && eyes.emissiveIntensity > energy)
  update(idle, { ...idle, hp: 90 }, 1)
  const struck = head.rotation.x
  update(idle, { ...idle, hp: 90 }, 1.3)
  assert.ok(head.rotation.x > struck + .17)
  assert.equal(eyes.emissiveIntensity, energy)
  assert.deepEqual(toyol.position.toArray(), [0, 0, 0])
})

test('战斗关节动画保持外层位置与朝向，重试时可从倒地恢复站立', () => {
  const { hero, toyol, update } = setup()
  hero.position.set(3, 0, 4)
  hero.rotation.y = Math.PI
  toyol.position.set(-3, 0, -4)
  const height = actor => new Box3().setFromObject(actor, true).getSize(new Vector3()).y
  update(idle, idle, 0)
  const standing = [height(hero), height(toyol)]
  assert.ok(Math.abs(standing[0] - 2.25) < .05 && Math.abs(standing[1] - 1.85) < .1)
  const dead = { action: 'dead', progress: 0 }
  update(dead, dead, 1)
  update(dead, dead, 1.6)
  assert.ok(height(hero) < 1.2 && height(toyol) < 1.2)
  update(idle, idle, 0)
  assert.deepEqual([height(hero), height(toyol)], standing)
  assert.deepEqual(hero.position.toArray(), [3, 0, 4])
  assert.deepEqual(toyol.position.toArray(), [-3, 0, -4])
  assert.equal(hero.rotation.y, Math.PI)
})

test('三连斩和反击在判定时刻挥剑至正前方，翻滚和扑击不会明显穿地', () => {
  const { hero, toyol, update, bladeTip } = setup()
  for (const combo of [1, 2, 3, 0]) {
    update({ action: combo ? 'attack' : 'counter', combo, progress: .4 }, idle, 1)
    const tip = bladeTip.getWorldPosition(new Vector3())
    assert.ok(Math.abs(tip.x) < .22 && tip.z > 1.4 && tip.y > .9)
  }
  for (let i = 0; i <= 20; i++) {
    const progress = i / 20
    update({ action: 'dodge', progress }, { action: 'pounce', progress }, 2 + progress)
    for (const actor of [hero, toyol]) assert.ok(new Box3().setFromObject(actor, true).min.y > -.06)
  }
})

test('握柄和刃尖按拔剑动作随身移动，亮相后恢复待机，小鬼落地缓冲时贴地', () => {
  const { hero, toyol, bladeBase, bladeTip, update } = setup()
  const position = point => point.getWorldPosition(new Vector3())
  const draw = progress => {
    update({ action: 'draw', progress }, { action: 'arrival', progress }, progress)
    const length = position(bladeTip).distanceTo(position(bladeBase))
    assert.ok(Math.abs(length - .69) < .01)
    return position(bladeTip)
  }
  const hidden = draw(0)
  assert.ok(hidden.x > .5 && hidden.y < .5)
  const impact = draw(.4)
  assert.ok(Math.abs(new Box3().setFromObject(toyol, true).min.y) < .01)
  const raised = position(toyol.getObjectByName('head')).y
  assert.ok(draw(.42).distanceTo(impact) > .5)
  const opened = draw(.5)
  assert.ok(opened.x < -1.3 && opened.y > 1.4)
  assert.ok(position(toyol.getObjectByName('head')).y < raised - .2)
  for (let i = 50; i <= 75; i++) {
    draw(i / 100)
    assert.ok(Math.abs(new Box3().setFromObject(toyol, true).min.y) < .04)
  }
  hero.position.set(4, 0, -2)
  hero.rotation.y = Math.PI / 2
  const final = draw(1)
  update(idle, idle, 1)
  assert.ok(final.distanceTo(position(bladeTip)) < 1e-6)
})

test('剑尖沿蒙皮后的木鞘中心线抽出，脱离鞘口后才转腕', () => {
  const { hero, bladeTip, update } = setup()
  const metal = hero.getObjectByName('metal')
  const vertices = metal.geometry.attributes.position
  function capCenter(target) {
    const pos = new Vector3()
    for (let i = 0; i < vertices.count; i++) {
      if (pos.fromBufferAttribute(vertices, i).distanceTo(target) < 1e-5) return i
    }
    assert.fail('未找到剑鞘金属端面的中心点')
  }
  const mouth = capCenter(new Vector3(.328, 1.259, .276))
  const end = capCenter(new Vector3(1.206, .54, .04))
  const point = i => metal.localToWorld(metal.getVertexPosition(i, new Vector3()))
  let depth = Infinity
  for (const progress of [0, .13, .16, .2, .24, .26, .29]) {
    update({ action: 'draw', progress }, idle, progress)
    const from = point(mouth)
    const axis = point(end).sub(from).normalize()
    const delta = bladeTip.getWorldPosition(new Vector3()).sub(from)
    assert.ok(delta.dot(axis) < depth)
    depth = delta.dot(axis)
    assert.ok(delta.addScaledVector(axis, -depth).length() < .003)
  }
  assert.ok(depth < 0)
})

test('小鬼与分身各用三个刚性蒙皮批次，透明材质不会改变本体或遮住瞳孔', () => {
  const { toyol, update } = setup()
  const shade = createShade()
  update(idle, idle, 0)
  shade.update({ action: 'pounce', progress: .5 }, 0)
  const skin = actor => actor.getObjectByName('toyolSkin')
  for (const actor of [toyol, shade.actor]) {
    const batches = actor.getObjectsByProperty('isMesh', true)
    assert.equal(batches.length, 3)
    for (const mesh of batches) {
      assert.ok(mesh.isSkinnedMesh && mesh.skeleton === skin(actor).skeleton)
      const { skinIndex, skinWeight } = mesh.geometry.attributes
      assert.ok(skinIndex.array.every(i => i < mesh.skeleton.bones.length))
      assert.ok(skinWeight.array.every((w,i) => w === (i%4 ? 0 : 1)))
    }
    const eyes = actor.getObjectByName('eyeLight').material
    const gem = actor.getObjectByName('bagLight').material
    assert.notEqual(eyes, gem)
    assert.ok(!eyes.transparent && eyes.depthWrite && eyes.emissiveIntensity > 0)
  }
  const body = skin(shade.actor).material
  assert.ok(body.transparent && body.opacity > .8 && body.opacity < 1)
  assert.equal(skin(toyol).material.transparent, false)
  assert.notEqual(skin(toyol).skeleton, skin(shade.actor).skeleton)
  assert.notEqual(shade.actor.getObjectByName('body').rotation.x, toyol.getObjectByName('body').rotation.x)
})
