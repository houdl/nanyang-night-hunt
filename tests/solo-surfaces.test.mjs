import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createLakeBattle, createStiltBattle, STILTS } from '../src/game/combat.ts'
import { createBattleView } from '../src/scene/arena.js'
import { preloadStage } from '../src/scene/stageAssets.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { stiltOrders } from '../src/ui/stiltHud.ts'
import { lakeOrders } from '../src/ui/lakeHud.ts'
import { battleLog } from '../src/game/battleLog.ts'

async function soloScene(t,s) {
  await preloadStage(s.lake?4:3)
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const view=createBattleView(scene,camera,appearance(defaultCharacter),undefined,false,false,0,!!s.stilts,!!s.lake)
  t.after(()=>disposeModel(scene))
  const get=name=>scene.getObjectByName(name)
  function draw(time,phase='active'){
    view.update(s,0,time,1/60,phase)
    scene.updateMatrixWorld()
    assert.ok(camera.position.toArray().every(Number.isFinite))
  }
  draw(1,'intro')
  draw(7,'ready')
  assert.equal(get('partner'),undefined)
  assert.equal(get('partnerSpirit'),undefined)
  return {get,draw}
}

test('独行高脚屋只标记自己，独自割丝、引开飞头和返回点灯',async t=>{
  const s=createStiltBattle('pendekar',null)
  const {draw,get}=await soloScene(t,s)
  const read=()=>stiltOrders(s,false,'攻击')
  assert.equal(read().mate,'')
  assert.equal(read().mine,'引开飞头')
  Object.assign(s.boss,{action:'pounce',progress:.2})
  s.stilts.cast={move:'thread',target:0,hits:0,goal:2}
  draw(8)
  assert.equal(read().mine,'自救')
  assert.match(read().hint,/按住 J/)
  assert.ok(get('moonSeal').visible)
  delete s.stilts.cast
  s.boss.z=s.stilts.body.z+STILTS.lure+.1
  draw(9)
  assert.match(read().hint,/折返灯架/)
  Object.assign(s.player,s.stilts.lamp)
  assert.ok(read().canLight)
  assert.match(read().hint,/按 F/)
})

test('独行珍尼湖在开场、浪墙、龙息和终结演出中只绘制一个猎人和一只灵宠',async t=>{
  const s=createLakeBattle('pendekar',null)
  const {draw,get}=await soloScene(t,s)
  Object.assign(s.boss,{action:'pounce',progress:.5,targetX:3,targetZ:4})
  Object.assign(s.lake,{move:'wave',gapX:-2.6})
  draw(8)
  assert.ok(get('nagaTide').visible)
  const mask=get('nagaTide').material.uniforms.hunters.value
  assert.ok(mask[0].equals(mask[1]))
  Object.assign(s.lake,{move:'breath',sweep:2.55,startYaw:0})
  draw(9)
  delete s.lake.move
  s.lake.phase='finish'
  const orders=lakeOrders(s,false,'攻击')
  assert.equal(orders.other,'')
  assert.match(orders.hint,/按 F 发动灵宠合击/)
  assert.ok(orders.can)
  s.status='won'
  Object.assign(s.lake,{combined:true,ready:[true,false]})
  Object.assign(s.boss,{hp:0,action:'dead'})
  draw(10,'ending')
  draw(10.4,'ending')
  assert.ok(get('nagaSpirit0').visible)
  assert.equal(get('nagaSpirit1'),undefined)
  const log=battleLog()
  s.events=[{type:'finish',target:'boss'}]
  log.observe(s)
  assert.equal(log.boss[0].name,'灵宠合击')
})
