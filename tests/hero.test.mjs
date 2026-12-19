import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Color, Vector3 } from 'three'
import { professions, defaultCharacter, appearance } from '../src/game/character.ts'
import { createHero, heroParts } from '../src/scene/hero.js'

test('每个职业都可生成有限坐标的三维模型，脚底贴近台面，武器在旋转范围内', () => {
  for (const job of professions) {
    const config = appearance({ ...defaultCharacter, profession: job.id, cloth: job.cloth })
    const model = createHero(config)
    const bounds = new Box3().setFromObject(model)
    assert.ok(!bounds.isEmpty(), job.name)
    assert.deepEqual(model.children.map(m => m.name).sort(), ['cloth', 'gem', 'metal'])
    assert.ok(model.getObjectByName('metal').material.metalness > 0)
    assert.ok(model.getObjectByName('gem').material.emissive.getHex() > 0)
    assert.ok(Math.abs(bounds.min.y) < .02 && bounds.max.y < 4.3, job.name)
    let triangles = 0
    const remaining = new Set([config.skin, config.cloth, config.weapon])
    const tint = new Color()
    for (const part of model.children) {
      const pos = part.geometry.getAttribute('position')
      const normal = part.geometry.getAttribute('normal')
      const color = part.geometry.getAttribute('color')
      triangles += pos.count / 3
      assert.ok(pos.count > 0 && pos.array.every(Number.isFinite))
      assert.equal(part.material.vertexColors, true)
      assert.equal(color.count, pos.count)
      assert.equal(normal.count, pos.count)
      for (let i = 0; i < pos.count; i++) {
        assert.ok(Math.hypot(pos.getX(i), pos.getZ(i)) < 1.93)
        assert.ok(Math.abs(Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)) - 1) < 1e-4)
        if (remaining.size) remaining.delete('#' + tint.fromBufferAttribute(color, i).getHexString())
      }
      part.geometry.dispose()
      part.material.dispose()
    }
    assert.equal(remaining.size, 0, job.name + ' 合批后仍应保留肤色、衣色与武器色')
    assert.ok(triangles < 10000, job.name + ' 静态人物面数过多')
  }
})

test('四职业武器随右手、靴子随脚踝，剑客刃尖与战斗光轨重合', () => {
  for (const job of professions) {
    const config = appearance({ ...defaultCharacter, profession: job.id, weapon: 3 })
    const parts = heroParts(config, job.id === 'pendekar')
    const hand = parts.filter(p => p.name === 'handR')
    assert.ok(hand.some(p => p.material.color.equals(new Color(config.weapon))), job.name)
    for (const side of ['L', 'R']) {
      const boots = parts.filter(p => p.name === 'foot' + side)
      assert.ok(boots.length > 0)
      assert.ok(boots.every(p => Math.sign(p.position.x) === (side === 'L' ? 1 : -1)))
    }
    if (job.id === 'pendekar') {
      const tip = new Vector3(-.69, 1.38, .31).add(new Vector3(-.908, 1.204, .119))
      const point = new Vector3()
      const matches = hand.some(p => {
        p.updateMatrix()
        const vertices = p.geometry.getAttribute('position')
        for (let i=0; i<vertices.count; i++) {
          point.fromBufferAttribute(vertices, i).applyMatrix4(p.matrix)
          if (point.distanceTo(tip) < 1e-5) return true
        }
        return false
      })
      assert.ok(matches)
    }
    for (const p of parts) p.geometry.dispose()
    for (const material of new Set(parts.map(p => p.material))) material.dispose()
  }
})
