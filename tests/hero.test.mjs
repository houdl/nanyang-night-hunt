import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3 } from 'three'
import { professions, defaultCharacter, appearance } from '../src/game/character.ts'
import { createHero } from '../src/scene/hero.js'

test('每个职业都可生成有限坐标的三维模型，脚底贴近台面，武器在旋转范围内', () => {
  for (const job of professions) {
    const config = appearance({ ...defaultCharacter, profession: job.id, cloth: job.cloth })
    const model = createHero(config)
    const bounds = new Box3().setFromObject(model)
    assert.ok(model.children.length > 0 && !bounds.isEmpty(), job.name)
    assert.ok(Math.abs(bounds.min.y) < .02 && bounds.max.y < 4.3, job.name)
    for (const part of model.children) {
      const pos = part.geometry.getAttribute('position')
      assert.ok(pos.count > 0 && pos.array.every(Number.isFinite))
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Math.hypot(pos.getX(i), pos.getZ(i)) < 1.93)
      }
      part.geometry.dispose()
      part.material.dispose()
    }
  }
})
