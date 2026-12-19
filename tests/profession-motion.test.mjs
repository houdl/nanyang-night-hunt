import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Line3, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createSwordsman } from '../src/scene/fighters.js'

const jobs = ['bomoh','ranger','healer']
const outfit = profession => appearance({ ...defaultCharacter, profession, cloth:2, skin:4, weapon:3 })
const world = object => object.getWorldPosition(new Vector3())

test('远程职业保留选角页的装束、武器和配色，三连击在 40% 时向正前方施放', () => {
  for (const job of jobs) {
    const { hero, bladeTip, update } = createSwordsman(outfit(job))
    const preview = createSwordsman(outfit(job),false).hero
    const meshes = hero.getObjectsByProperty('isSkinnedMesh',true)
    assert.equal(meshes.length,3)
    for (const mesh of meshes) {
      const selected = preview.getObjectByName(mesh.name)
      for (const key of ['position','color']) {
        const actual = mesh.geometry.attributes[key].array
        const expected = selected.geometry.attributes[key].array
        assert.ok(actual.length === expected.length && actual.every((n,i) => n === expected[i]),job)
      }
    }
    const releases = []
    for (const combo of [1,2,3]) {
      update({ job, action:'attack', progress:.4, combo },1)
      const tip = world(bladeTip)
      assert.ok(Math.abs(tip.x)<.2 && tip.y>.85 && tip.z>.8,job)
      assert.ok(releases.every(previous => previous.distanceTo(tip)>.035),job)
      releases.push(tip)
    }
  }
})

test('游侠举筒换握时吹嘴贴住面罩，左手托筒，普通吹箭和追踪箭都朝角色前方', () => {
  const { hero, bladeTip, bladeBase, update } = createSwordsman(outfit('ranger'))
  hero.position.set(2,0,-4)
  hero.rotation.y = Math.PI*.63
  const forward = hero.getWorldDirection(new Vector3())
  for (const action of ['attack','castE']) {
    update({ job:'ranger', action, combo:2, progress:.4 },.4)
    const tube = new Line3(world(bladeBase),world(bladeTip))
    const mouth = hero.getObjectByName('head').localToWorld(new Vector3(0,.143,.56))
    const left = world(hero.getObjectByName('handL'))
    assert.ok(tube.start.distanceTo(mouth)<.025)
    assert.ok(tube.closestPointToPoint(left,true,new Vector3()).distanceTo(left)<.09)
    assert.ok(tube.delta(new Vector3()).normalize().dot(forward)>.98)
  }
})

test('开场、普攻与两种技能各有姿势，连续切招和中断后关节及武器复位', () => {
  for (const job of jobs) {
    const { hero, bladeTip, update } = createSwordsman(outfit(job))
    const bones = hero.getObjectsByProperty('isBone',true)
    const pose = () => bones.flatMap(b => b.matrixWorld.toArray())
    const set = (action,progress) => update({ job, action, progress, combo:1 },.4)
    set('idle',0)
    const rest = pose()
    const signatures = []
    for (const action of ['draw','attack','castQ','castE']) {
      let last = world(bladeTip)
      for (let i=0; i<=100; i++) {
        set(action,i/100)
        const tip = world(bladeTip)
        assert.ok(tip.distanceTo(last)<.15,job+' '+action+' '+i)
        last = tip
        if (i === (action==='draw' ? 42 : 40)) {
          assert.ok(signatures.every(p => p.distanceTo(tip)>.1),job+' '+action)
          signatures.push(tip)
          assert.ok(Math.abs(new Box3().setFromObject(hero,true).min.y)<.025)
        }
      }
      assert.ok(pose().every((x,i) => Math.abs(x-rest[i])<1e-6),job+' '+action)
      set(action,.4)
      set('hurt',.25)
      set('idle',0)
      assert.deepEqual(pose(),rest)
    }
  }
})
