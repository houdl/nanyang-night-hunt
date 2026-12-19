import { test } from 'node:test'
import assert from 'node:assert/strict'
import { appearance, defaultCharacter, palettes, professions, restore } from '../src/game/character.ts'

test('损坏的存档、未知职业和越界值均可恢复', () => {
  for (const raw of [null, 'bad json', 'null', '{"profession":"ghost","skin":-1,"weapon":8,"cloth":"2"}']) {
    assert.deepEqual(restore(raw), defaultCharacter)
  }
  assert.deepEqual(restore('{"profession":"ranger","skin":1,"cloth":2.5}'),
    { profession: 'ranger', skin: 1, cloth: 1, weapon: 0 })
})

test('四个职业的所有外观组合可以序列化并还原', () => {
  assert.equal(new Set(professions.map(job => job.id)).size, 4)
  for (const job of professions) {
    assert.ok(palettes.cloth[job.cloth])
    for (const cloth of palettes.cloth.keys())
      for (const skin of palettes.skin.keys())
        for (const weapon of palettes.weapon.keys()) {
          const character = { profession: job.id, cloth, skin, weapon }
          const saved = restore(JSON.stringify(character))
          assert.deepEqual(saved, character)
          assert.deepEqual(appearance(saved), {
            job: job.id, cloth: palettes.cloth[cloth][1], skin: palettes.skin[skin][1], weapon: palettes.weapon[weapon][1]
          })
        }
  }
})
