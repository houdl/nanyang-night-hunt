import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { ALLEY, RULES, createAlleyBattle, createPursuitAlley, createPursuitBattle } from '../src/game/combat.ts'
import { updatePursuit, withdraw } from '../src/game/pursuit.ts'
import { PET_LIFE } from '../src/game/petLife.ts'
import { createBattleView } from '../src/scene/arena.js'
import { INTRO } from '../src/scene/opening.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await Promise.all([1,2].map(preloadStage))

const names=['boss','twin']
function setup(t,s,reduced=false){
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const outfit=player=>appearance({...defaultCharacter,profession:player.job})
  const view=createBattleView(scene,camera,outfit(s.player),s.partner && outfit(s.partner),reduced,!!s.alley)
  const draw=(time,phase='active')=>{
    view.update(s,0,time,1/60,phase)
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  return {scene,camera,view,draw,get:name=>scene.getObjectByName(name)}
}

function firstStage(id,solo=false){
  const s=createPursuitBattle('pendekar',solo ? undefined : 'ranger')
  s.shades=[]
  if(s.twin)Object.assign(s[names[1-id]],{hp:0,action:'dead'})
  s.time=32
  return s
}

test('夜市单人增援和双人任一空位均切换为油鬼仔，撤离清空油迹和预警，重试恢复原模型',t=>{
  for(const [id,solo] of [[0,true],[0,false],[1,false]]){
    const s=firstStage(id,solo)
    const {get,scene,draw,view}=setup(t,s)
    const ghost=names[id], slot=names[1-id]
    draw(1)
    const actor=get(ghost+'Toyol')
    const old=get(slot+'Toyol')?.getObjectByName('eyeLight').skeleton
    old?.computeBoneTexture()
    assert.equal(get('orangMinyak'),undefined)
    s.pursuit.question={kind:'answer',bossId:id,until:33,answer:true,source:'local'}
    updatePursuit(s,()=>createAlleyBattle().boss)
    Object.assign(s[slot],{action:'windup',progress:.61,targetX:0,targetZ:4})
    Object.assign(s[ghost],{action:'windup',progress:.56})
    s.player.targetBoss=1-id
    // 新快照的事件先于 draw 到达时也要命中正确的席位。
    view.event({type:'hit',target:'boss',bossId:1-id},s,1.2)
    draw(1.2)
    if(old)assert.equal(old.boneTexture,null)
    assert.equal(get(ghost+'Toyol'),actor)
    assert.equal(get(slot+'Toyol'),undefined)
    assert.equal(get(slot+'Guard'),undefined)
    assert.ok(get('orangMinyak').visible && get(slot+'Warning').visible)
    assert.equal(get(slot+'Warning').children[0].geometry.parameters.width,ALLEY.slideWidth)
    assert.equal(get(ghost+'Warning').children[0].geometry.parameters.width,RULES.pounceWidth)
    assert.equal(get('bossTarget').position.x,s[slot].x)
    assert.ok(!get('oilPools').visible)
    Object.assign(s[slot],{action:'pounce',progress:.15})
    draw(1.35)
    s[slot].x+=.8
    draw(1.41)
    assert.equal(scene.getObjectsByProperty('name','orangMinyak').length,1)
    assert.equal(get('orangMinyak').position.x,s[slot].x)
    withdraw(s)
    draw(1.42)
    for(const key of ['orangMinyak','oilWake','oilTrail',slot+'Warning',slot+'Mark']){
      assert.equal(get(key).visible,false,key)
    }
    assert.equal(get('bossTarget').position.x,s[ghost].x)
    view.reset()
    assert.equal(get('orangMinyak'),undefined)
    assert.equal(!!get(slot+'Toyol'),!solo)
  }
})

test('逃脱读条跟随模拟进度，失衡立即中止，只有成功逃脱才收束镜头和模型',t=>{
  const s=firstStage(0,true),{view,draw,get,camera}=setup(t,s)
  const b=s.boss
  Object.assign(b,{hp:60,action:'escape',progress:.5})
  draw(5)
  const actor=get('bossToyol'),ring=get('bossEscape')
  assert.ok(ring.visible && get('bossSigil').visible)
  assert.equal(ring.geometry.drawRange.count,ring.geometry.index.count/2)
  assert.ok(Math.abs(actor.getObjectByName('head').rotation.y)>.2)
  draw(7)
  assert.equal(ring.geometry.drawRange.count,ring.geometry.index.count/2)
  b.action='stunned'
  draw(7.1)
  assert.ok(!ring.visible && actor.visible)
  assert.equal(actor.scale.x,1)
  Object.assign(b,{action:'escape',progress:1})
  s.status='escaped'
  draw(8,'ending')
  const distance=camera.position.distanceTo(actor.position)
  draw(8.3,'ending')
  assert.ok(actor.position.y>0 && actor.scale.x<1)
  assert.ok(camera.position.distanceTo(actor.position)<distance)
  draw(8.8,'ending')
  assert.ok(!actor.visible && !get('bossMark').visible)
  view.reset()
  s.status='playing'
  b.action='chase'
  draw(0,'ready')
  assert.equal(actor.scale.x,1)
  assert.ok(!ring.visible && !get('bossSigil').visible)
})

test('雨巷追击保留逃跑小鬼的外观，横竖屏开场同框，两套范围预警和锁定相互独立',t=>{
  for(const id of [0,1]){
    const first=firstStage(id)
    first[names[id]].hp=58
    first.status='escaped'
    const s=createPursuitAlley(first)
    const {view,get,draw,camera}=setup(t,s)
    draw(0,'ready')
    assert.equal(get('spirit').position.z,s.player.z+PET_LIFE.alleyZ)
    assert.equal(get('partnerSpirit').position.z,s.partner.z+PET_LIFE.alleyZ)
    for(const aspect of [16/9,9/19]){
      view.reset()
      camera.aspect=aspect
      if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
      camera.updateProjectionMatrix()
      for(const time of [INTRO.arrival,INTRO.landing,4.75,INTRO.split,INTRO.end]){
        draw(time,'intro')
        for(const name of ['orangMinyak','twinToyol']){
          const actor=get(name)
          assert.ok(actor.visible)
          for(const side of [-1,1]){
            const v=actor.position.clone().add(new Vector3(side*.89,1.23,0)).project(camera)
            assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1 && Math.abs(v.z)<1)
          }
        }
      }
    }
    Object.assign(s.boss,{action:'windup',skill:'jets',progress:.5})
    Object.assign(s.twin,{action:'windup',skill:'slam',progress:.5,targetX:2,targetZ:3})
    s.player.targetBoss=1
    draw(7)
    assert.ok(get('bossSkill').getObjectByName('jets').visible)
    assert.ok(get('twinSkill').getObjectByName('slam').visible)
    assert.ok(!get('bossWarning').visible && !get('twinWarning').visible)
    assert.equal(get('bossTarget').material.color.getHex(),id ? 0xcf95ff : 0xffbd4a)
    assert.equal(get('bossTarget').position.x,s.twin.x)
    Object.assign(s.twin,{action:'pounce',progress:.5})
    draw(7.5)
    assert.ok(get('bossTarget').position.y>4)
    Object.assign(s.boss,{action:'dead',hp:0})
    draw(8)
    draw(9.3)
    assert.ok(!get('orangMinyak').visible && get('twinToyol').visible)
  }
})
