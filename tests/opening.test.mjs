import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Vector3 } from 'three'
import { INTRO, openingCamera, openingPose } from '../src/scene/opening.js'

test('出剑、落地和幻影出现与开场动作对齐', () => {
  assert.ok(Math.abs(openingPose(INTRO.slash).draw - .42) < 1e-6)
  assert.ok(openingPose(INTRO.landing - .05).altitude > 0)
  const landing = openingPose(INTRO.landing)
  assert.ok(Math.abs(landing.descent - .4) < 1e-6)
  assert.ok(landing.altitude < 1e-6)
  assert.equal(openingPose(INTRO.split).split, 0)
  const end = openingPose(INTRO.end)
  assert.equal(end.split, 1)
  assert.equal(end.altitude, 0)
  assert.ok(Math.abs(end.omen - .26) < 1e-6)
})

test('横竖屏开场拉远后都回到战斗镜头，位置和朝向连续', () => {
  for (const aspect of [16/10, 9/19]) {
    const camera = new PerspectiveCamera(52, aspect)
    const eye = new Vector3(0, 6.7, 10.8)
    const target = new Vector3(0, 1.32, .5)
    const direction = target.clone().sub(eye).normalize()
    for (const t of [INTRO.end - .001, INTRO.end]) {
      camera.position.copy(eye)
      openingCamera(camera, target, t, openingPose(t))
      assert.ok(camera.position.distanceTo(eye) < .0001)
      assert.ok(camera.getWorldDirection(new Vector3()).distanceTo(direction) < .0001)
    }
  }
})
