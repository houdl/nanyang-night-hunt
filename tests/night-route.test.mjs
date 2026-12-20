import { test } from 'node:test'
import assert from 'node:assert/strict'
import { nightRoute } from '../src/game/nightRoute.ts'
import { archipelago } from '../src/scene/chart.js'

test('四关地图全部开放，雨巷、高脚屋和珍尼湖均可携 AI', () => {
  assert.deepEqual(nightRoute.map(({ name, boss, stage }) => [name, boss, stage]), [
    ['村口夜市', '小鬼', 1],
    ['雨后巷道', '油鬼仔', 2],
    ['高脚屋', '飞头降', 3],
    ['珍尼湖', '珍尼湖巨龙', 4],
  ])
  assert.ok(nightRoute.slice(1).every(stop => stop.slots==='双人 · 可带 AI 伙伴'))
})

test('每个地图坐标都落在有地标的岛上，海图没有多余的岛屿', t => {
  const mesh = archipelago()
  t.after(() => {
    mesh.geometry.dispose()
    mesh.material.dispose()
  })
  const vertices = mesh.geometry.getAttribute('position')
  const peaks = nightRoute.map(() => 0)
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i)
    const index = nightRoute.findIndex(({ island: [cx, cz, rx, rz] }) =>
      Math.hypot((x - cx) / rx, (z - cz) / rz) < 1.6)
    assert.notEqual(index, -1)
    peaks[index] = Math.max(peaks[index], vertices.getY(i))
  }
  for (const [i, stop] of nightRoute.entries()) assert.ok(peaks[i] > 0.6, stop.name)
})
