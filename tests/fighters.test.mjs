import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createFighters, createShade } from '../src/scene/fighters.js'

const setup = () => createFighters(appearance(defaultCharacter))
const idle = { action: 'idle', progress: 0 }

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

test('分身独立摆姿，透明材质不会改变小鬼本体', () => {
  const { toyol, update } = setup()
  const shade = createShade()
  update(idle, idle, 0)
  shade.update({ action: 'pounce', progress: .5 }, 0)
  const material = actor => actor.getObjectByName('body').children[0].material
  assert.ok(material(shade.actor).transparent && material(shade.actor).opacity < 1)
  assert.equal(material(toyol).transparent, false)
  assert.notEqual(shade.actor.getObjectByName('body').rotation.x, toyol.getObjectByName('body').rotation.x)
})
