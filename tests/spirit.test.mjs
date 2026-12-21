import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createAlleyBattle, createBattle, createDuoBattle, stepBattle } from '../src/game/combat.ts'
import { createBattleView } from '../src/scene/arena.js'
import { createSpirit } from '../src/scene/spirit.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await Promise.all([1,2].map(preloadStage))

const dt=1/60
const outfit=profession=>appearance({...defaultCharacter,profession})

const species={pendekar:'tigerCub',healer:'tapirCalf',bomoh:'moonMoth',ranger:'hornbill'}

test('四职业模型独立，营地飞行灵宠在肩侧、地面灵宠站在侧台，释放共享几何体和骨骼各一次',()=>{
  for(const [id,name] of Object.entries(species)){
    const pet=createSpirit(id),root=pet.actor
    const get=name=>root.getObjectByName(name)
    const model=get(name)
    assert.ok(model)
    const land=id==='pendekar'||id==='healer'
    assert.equal(get('spiritPerch'),undefined)
    for(const width of [1.93,3.52,4.69]){
      const box=new Box3()
      for(let i=0;i<12;i++) {
        pet.preview(i*.043,false,width)
        root.updateMatrixWorld(true)
        box.expandByObject(model,true)
      }
      assert.ok(box.min.x>-(width<3 ? width : width*.465) && box.max.x<-.55,id)
      if(land){
        const step=new Box3().setFromObject(get('spiritPerch'),true)
        assert.ok(Math.abs(step.max.y-box.min.y)<.02)
        assert.ok(step.max.y>0 && step.max.y<.08)
        assert.ok(box.max.y<1.08)
      }else{
        assert.equal(get('spiritPerch'),undefined)
        assert.ok(box.min.y>1.45 && box.max.y<3.2)
      }
    }
    const parts=root.getObjectsByProperty('isMesh',true)
    const resources=new Set(parts.flatMap(m=>[m.geometry,m.material]))
    const calls=[]
    assert.ok(parts.length<=5)
    const triangles=parts.reduce((n,m)=>n+(m.geometry.index?.count ?? m.geometry.attributes.position.count)/3,0)
    assert.ok(triangles<(land ? 4500 : 2000))
    if(!land){
      const wing=id==='ranger' ? 'hornbillWing' : 'mothWing'
      assert.equal(get(wing+'L').geometry,get(wing+'R').geometry)
    }
    for(const part of parts){
      if(part.skeleton){
        part.skeleton.computeBoneTexture()
        resources.add(part.skeleton.boneTexture)
      }
      for(const attr of Object.values(part.geometry.attributes))assert.ok(attr.array.every(Number.isFinite))
    }
    for(const item of resources)item.addEventListener('dispose',()=>calls.push(item))
    disposeModel(root)
    assert.equal(calls.length,resources.size)
    assert.equal(new Set(calls).size,resources.size)
  }
})

test('振翅时两侧镜像、翼尖滞后，减少动态时静止悬停但仍跟随主人',()=>{
  const bird=createSpirit('ranger')
  const {actor}=bird, left=actor.getObjectByName('hornbillWingL'),right=actor.getObjectByName('hornbillWingR')
  const owner=createBattle({job:'ranger'}).player
  const camera=new PerspectiveCamera(52,16/9,.08,140)
  camera.position.set(0,5,11)
  camera.lookAt(0,1,0)
  const draw=(time,reduced=false)=>bird.update(owner,null,camera,time,dt,reduced)
  draw(0)
  const start=left.rotation.z, flex=left.morphTargetInfluences[0]
  draw(.1)
  assert.equal(left.rotation.z,-right.rotation.z)
  assert.notEqual(left.rotation.z,start)
  assert.notEqual(left.morphTargetInfluences[0],flex)
  draw(1,true)
  const pose=()=>actor.getObjectsByProperty('isMesh',true).map(m=>{
    m.updateWorldMatrix(true,false)
    return m.matrixWorld.toArray()
  })
  const still=pose()
  draw(5,true)
  assert.deepEqual(pose(),still)
  const x=actor.position.x
  owner.x+=2
  draw(6,true)
  assert.ok(actor.position.x>x && actor.position.x<x+2)
  disposeModel(actor)
})

test('单人实战按模拟进度俯冲到球上，拾取后在半秒内平滑返航，不修改战斗状态',t=>{
  const state=createBattle({job:'bomoh'}),scene=new Scene()
  const view=createBattleView(scene,new PerspectiveCamera(52,16/9,.08,140),outfit('bomoh'))
  t.after(()=>disposeModel(scene))
  const spirit=scene.getObjectByName('spirit')
  assert.equal(scene.getObjectByName('partnerSpirit'),undefined)
  const draw=()=>view.update(state,0,state.time,dt,'active')
  const orb={x:2.5,z:4,amount:20,readyAt:0}
  // 第一次模拟后才有战斗内的灵宠站位，开场镜头用的是另一套构图。
  stepBattle(state,{x:0,z:0,attack:false,dodge:false,counter:false,dash:false},dt)
  state.orb=orb
  draw()
  const home=spirit.position.clone()
  const goal=new Vector3(orb.x,.84,orb.z)
  const old=home.clone()
  let payments=0
  for(let i=1;i<=63;i++){
    stepBattle(state,{x:0,z:0,attack:false,dodge:false,counter:false,dash:false},dt)
    const snapshot=structuredClone(state)
    draw()
    assert.deepEqual(state,snapshot)
    assert.ok(spirit.position.distanceTo(old)<.26)
    old.copy(spirit.position)
    if(i===32)assert.ok(spirit.position.distanceTo(goal)<.05)
    if(i===33)assert.ok(!state.petTarget && spirit.position.distanceTo(goal)<.1)
    payments+=state.events.filter(e=>e.type==='pickup').length
  }
  assert.equal(payments,1)
  assert.ok(spirit.position.distanceTo(home)<.025)
  view.reset()
  assert.ok(!spirit.visible)
})

test('两关双方各有一只灵宠，客席或托管角色单独追球、倒地与重试互不干扰',t=>{
  for(const battle of [createDuoBattle,createAlleyBattle]){
    const state=battle('pendekar','healer'), scene=new Scene()
    const camera=new PerspectiveCamera(52,.6,.08,140)
    const view=createBattleView(scene,camera,outfit('pendekar'),outfit('healer'),true,!!state.alley)
    t.after(()=>disposeModel(scene))
    const draw=()=>view.update(state,0,2,dt,'active')
    draw()
    const a=scene.getObjectByName('spirit'),b=scene.getObjectByName('partnerSpirit')
    assert.ok(a.visible && b.visible)
    assert.ok(a.position.x<state.player.x && b.position.x>state.partner.x)
    assert.ok(a.scale.x<=.43 && b.scale.x<=.43)
    const held=a.position.clone()
    state.partner.petTarget={key:'orb',x:1.8,z:2,progress:1}
    draw()
    assert.ok(held.equals(a.position))
    assert.ok(b.position.distanceTo(new Vector3(1.8,0,2))<1e-6)
    state.partner.hp=0
    draw()
    assert.ok(a.visible && !b.visible)
    view.reset()
    assert.ok(!a.visible && !b.visible)
  }
})

test('马来虎和马来貘沿弧线绕开主人贴地追球，取球后转身跑回身侧',()=>{
  for(const job of ['pendekar','healer']){
    const pet=createSpirit(job), p=createBattle({job}).player
    const camera=new PerspectiveCamera(52,16/9,.08,140)
    camera.position.set(0,5,11)
    camera.lookAt(0,1,0)
    const {actor}=pet
    const draw=i=>pet.update(p,null,camera,i*dt,dt,false)
    draw(0)
    const home=actor.position.clone()
    const start=actor.rotation.y
    for(let i=1;i<=64;i++){
      if(i<=33)p.petTarget={key:'orb',x:p.x+2,z:p.z,progress:i/33}
      else delete p.petTarget
      draw(i)
      assert.equal(actor.position.y,0)
      assert.ok(Math.hypot(p.x-actor.position.x,p.z-actor.position.z)>.51)
      if(i===33){
        assert.ok(actor.position.distanceTo(new Vector3(p.x+2,0,p.z))<1e-6)
        assert.ok(Math.abs(actor.rotation.y-start)>.4)
      }
    }
    assert.ok(actor.position.distanceTo(home)<.02)
    assert.equal(actor.getObjectByName('spiritPerch'),undefined)
    disposeModel(actor)
  }
})

test('联机同职业两端看到相同的主人和灵宠配对，主客视角交换时也不会错位',t=>{
  for(const seat of [0,1]){
    const scene=new Scene()
    const view=createBattleView(scene,new PerspectiveCamera(52,16/9,.08,140),
      outfit('pendekar'),outfit('pendekar'),false,false,seat)
    t.after(()=>disposeModel(scene))
    const state=createDuoBattle()
    view.update(state,0,0,dt,'active')
    const own=scene.getObjectByName('spirit'), ally=scene.getObjectByName('partnerSpirit')
    assert.ok(own.getObjectByName(seat ? 'hornbill' : 'tigerCub'))
    assert.ok(ally.getObjectByName(seat ? 'tigerCub' : 'hornbill'))
  }
})
