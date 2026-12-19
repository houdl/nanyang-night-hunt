import test from 'node:test'
import assert from 'node:assert/strict'
import { professions } from '../src/game/character.ts'
import { createBattle, KITS, stepBattle } from '../src/game/combat.ts'
import { actionList, guide, symbols } from '../src/ui/skills.ts'

test('四职业的技能键位、名称、消耗和冷却对应实战配置，图标各自独立', () => {
  const icons = new Set()
  for (const { id } of professions) {
    const kit = KITS[id]
    const skills = actionList(id, kit)
    assert.ok(symbols[id])
    assert.deepEqual(skills.map(s => [s.action, s.key, s.name, s.cost, s.cd]), [
      ['attack', 'J', kit.attack, 0, 0],
      ['counter', 'Q', kit.q, kit.qCost, kit.qCd],
      ['dash', 'E', kit.e, kit.eCost, kit.eCd],
    ])
    for (const { icon, tip } of skills) {
      assert.ok(icon && tip)
      assert.ok(!icons.has(icon))
      icons.add(icon)
    }
  }
})

test('独行开场按职业引导出招，剑客单次踏影，远程按住普攻，都能在出生点无伤破阵', () => {
  for (const { id } of professions) {
    const battle = createBattle({ opening: true, job: id })
    const { opening } = guide(id, KITS[id], false)
    const action = actionList(id, KITS[id]).find(s => opening.includes(s.key + ' ' + s.name))
    assert.equal(action?.key, id === 'pendekar' ? 'E' : 'J')
    for (let i = 0; i < 120 && battle.shades.length; i++) {
      stepBattle(battle, {
        x: 0, z: 0, dodge: false, counter: false,
        dash: action.key === 'E' && !i, attack: action.key === 'J',
      }, 1 / 60)
    }
    assert.equal(battle.shattered, 3, id)
    assert.equal(battle.player.hp, battle.player.maxHp, id)
  }
})

test('触控提示使用技能名，非剑客不提示格挡或突进，四职业都可以拉绳铺沙', () => {
  for (const { id } of professions) {
    const keys = guide(id, KITS[id], false)
    const touch = guide(id, KITS[id], true)
    assert.match(keys.sand, /F/)
    assert.match(touch.sand, /拉绳铺沙/)
    assert.doesNotMatch(Object.values(touch).join(''), /[EQJF]|空格/)
    if (id !== 'pendekar') {
      assert.doesNotMatch([...Object.values(keys), ...Object.values(touch)].join(''), /回锋|格挡|踏影|突进|连斩/)
    }
  }
})
