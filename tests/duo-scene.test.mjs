import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { createBattleView } from '../src/scene/arena.js'
import { INTRO } from '../src/scene/opening.js'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createBattle, createDuoBattle } from '../src/game/combat.ts'

function setup(duo = true) {
  const scene = new Scene(), camera = new PerspectiveCamera(52, 16/9, .08, 140)
  const outfit = appearance(defaultCharacter)
  const partner = duo ? appearance({ ...defaultCharacter, cloth: 2, skin: 4, weapon: 1 }) : undefined
  const view = createBattleView(scene, camera, outfit, partner)
  const state = duo ? createDuoBattle() : createBattle()
  function draw(time, phase = 'active', yaw = 0) {
    view.update(state, yaw, time, 1/60, phase)
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
  }
  return { scene, camera, view, state, draw }
}

test('横屏与竖屏开场保持两名剑客同框，两人同步出剑', () => {
  const { scene, camera, view, state, draw } = setup()
  const blades = scene.children.filter(actor => actor.getObjectByName('handR'))
  assert.equal(blades.length, 2)
  for (const aspect of [16/9, 4/3, 9/19]) {
    view.reset()
    camera.aspect = aspect
    if (aspect < .85) camera.setViewOffset(aspect, 1, 0, .06, aspect, 1)
    camera.updateProjectionMatrix()
    for (const t of [0, INTRO.sword, INTRO.slash, INTRO.arrival - .05, INTRO.end]) {
      draw(t, 'intro')
      for (const actor of [state.player, state.partner]) {
        for (const y of [0, 2.27]) {
          const v = new Vector3(actor.x, y, actor.z).project(camera)
          assert.ok(Math.abs(v.x) < 1 && Math.abs(v.y) < .88 && Math.abs(v.z) < 1)
        }
      }
      const hands = blades.map(actor => actor.getObjectByName('handR').getWorldPosition(new Vector3()))
      const gap = state.partner.x - state.player.x
      assert.ok(Math.abs(hands[0].distanceTo(hands[1]) - gap) < 1e-6)
      assert.equal(scene.getObjectByName('partnerTrail').visible, t === INTRO.slash)
    }
  }
})

test('同伴独立移动出手，标记、伤害和破阵跟随同伴，倒地后切观察视角', () => {
  const { scene, camera, view, state, draw } = setup()
  state.shades = []
  const ally = state.partner
  Object.assign(ally, { x: 2, z: 1, yaw: .6, action: 'attack', combo: 1, progress: .4 })
  view.event({ type: 'hit', target: 'player', seat: 1 }, state, 1)
  view.event({ type: 'break', target: 'boss', seat: 1 }, state, 1)
  draw(1)
  const model = scene.getObjectByName('partner')
  const marker = scene.getObjectByName('partnerMarker')
  assert.deepEqual(model.position.toArray(), [2, 0, 1])
  assert.ok(marker.visible && marker.position.y > 2.4 && marker.position.x === 2 && marker.position.z === 1)
  assert.ok(scene.getObjectByName('partnerTrail').visible)
  const sparks = scene.getObjectByName('impactRays')
  assert.ok(sparks.visible && sparks.count === 12)
  const matrix = new Matrix4()
  sparks.getMatrixAt(0, matrix)
  assert.equal(matrix.elements[12], 2)
  assert.ok(scene.children.some(m => m.material?.isShaderMaterial && m.visible && m.position.x === 2 && m.position.z === 1))
  Object.assign(state.player, { action: 'dead', hp: 0, x: -10, z: 0 })
  ally.action = 'idle'
  view.reset()
  draw(1.4)
  assert.equal(camera.position.x, (ally.x + state.boss.x)/2)
  assert.equal(scene.getObjectByName('partnerTrail').visible, false)
  state.partner = undefined
  draw(1.5)
  assert.ok(!marker.visible && !model.visible)
})

test('单人场景不分配第二名剑客、标记或额外剑光', () => {
  const { scene, draw } = setup(false)
  draw(0)
  assert.equal(scene.children.filter(actor => actor.getObjectByName('handR')).length, 1)
  for (const name of ['partner', 'partnerMarker', 'partnerTrail']) assert.equal(scene.getObjectByName(name), undefined)
})
