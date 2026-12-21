import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, PerspectiveCamera, Scene, Vector3 } from 'three'
import { createBattleView } from '../src/scene/arena.js'
import { INTRO } from '../src/scene/opening.js'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { SKILLS, createBattle, createDuoBattle, createAlleyBattle } from '../src/game/combat.ts'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await Promise.all([1,2].map(preloadStage))

function setup(duo = true, alley = false) {
  const scene = new Scene(), camera = new PerspectiveCamera(52, 16/9, .08, 140)
  const outfit = appearance(defaultCharacter)
  const partner = duo ? appearance({ ...defaultCharacter, cloth: 2, skin: 4, weapon: 1 }) : undefined
  const view = createBattleView(scene, camera, outfit, partner, false, alley)
  const state = alley ? createAlleyBattle() : duo ? createDuoBattle() : createBattle()
  function draw(time, phase = 'active', yaw = 0) {
    view.update(state, yaw, time, 1/60, phase)
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
  }
  return { scene, camera, view, state, draw }
}

test('横屏与竖屏开场保持两名剑客同框，两人同步出剑', () => {
  const { scene, camera, view, state, draw } = setup()
  const blades = scene.children.filter(actor => actor.getObjectByName('handR'))
  assert.equal(blades.length, 2)
  for (const aspect of [16/9, 4/3, 9/19]) {
    view.reset()
    camera.aspect = aspect
    if (aspect < .85) camera.setViewOffset(aspect, 1, 0, .06, aspect, 1)
    camera.updateProjectionMatrix()
    for (const t of [0, INTRO.sword, INTRO.slash, INTRO.arrival - .05, INTRO.end]) {
      draw(t, 'intro')
      for (const actor of [state.player, state.partner]) {
        for (const y of [0, 2.27]) {
          const v = new Vector3(actor.x, y, actor.z).project(camera)
          assert.ok(Math.abs(v.x) < 1 && Math.abs(v.y) < .88 && Math.abs(v.z) < 1)
        }
      }
      const hands = blades.map(actor => actor.getObjectByName('handR').getWorldPosition(new Vector3()))
      const gap = state.partner.x - state.player.x
      assert.ok(Math.abs(hands[0].distanceTo(hands[1]) - gap) < 1e-6)
      assert.equal(scene.getObjectByName('partnerTrail').visible, t === INTRO.slash)
    }
  }
})

test('同伴独立移动出手，标记、伤害和破阵跟随同伴，倒地后切观察视角', () => {
  const { scene, camera, view, state, draw } = setup()
  state.shades = []
  const ally = state.partner
  Object.assign(ally, { x: 2, z: 1, yaw: .6, action: 'attack', combo: 1, progress: .4 })
  view.event({ type: 'hit', target: 'player', seat: 1 }, state, 1)
  view.event({ type: 'break', target: 'boss', seat: 1 }, state, 1)
  draw(1)
  const model = scene.getObjectByName('partner')
  const marker = scene.getObjectByName('partnerMarker')
  assert.deepEqual(model.position.toArray(), [2, 0, 1])
  assert.ok(marker.visible && marker.position.y > 2.4 && marker.position.x === 2 && marker.position.z === 1)
  assert.ok(scene.getObjectByName('partnerTrail').visible)
  const sparks = scene.getObjectByName('impactRays')
  assert.ok(sparks.visible && sparks.count === 12)
  const matrix = new Matrix4()
  sparks.getMatrixAt(0, matrix)
  assert.equal(matrix.elements[12], 2)
  assert.ok(scene.children.some(m => m.material?.isShaderMaterial && m.visible && m.position.x === 2 && m.position.z === 1))
  Object.assign(state.player, { action: 'dead', hp: 0, x: -10, z: 0 })
  ally.action = 'idle'
  view.reset()
  draw(1.4)
  assert.equal(camera.position.x, (ally.x + state.boss.x)/2)
  assert.equal(scene.getObjectByName('partnerTrail').visible, false)
  state.partner = undefined
  draw(1.5)
  assert.ok(!marker.visible && !model.visible)
})

test('单人场景只创建一名剑客与一道格挡弧，离场时释放弧面和材质', () => {
  const { scene, state, draw } = setup(false)
  state.boss.action='guard'
  draw(0)
  assert.equal(scene.children.filter(actor => actor.getObjectByName('handR')).length, 1)
  for (const name of ['partner', 'partnerMarker', 'partnerTrail', 'twinGuard']) assert.equal(scene.getObjectByName(name), undefined)
  const arc = scene.getObjectByName('bossGuard')
  assert.ok(arc.visible)
  let disposed = 0
  for (const resource of [arc.geometry, arc.material]) resource.addEventListener('dispose', () => disposed++)
  disposeModel(scene)
  assert.equal(disposed, 2)
})

test('闪现封路与绕圈重砸平滑纳入整个落点，横竖屏、转镜和未锁定的紫瞳均可预判', t => {
  for(const [duo,aspect,yaw,skill] of [
    [false,16/9,0,'blink'],[false,9/19,Math.PI/2,'blink'],
    [false,9/19,0,'slam'],[true,16/9,-Math.PI/4,'slam'],
  ]) {
    const {scene,camera,state,draw}=setup(duo)
    t.after(()=>disposeModel(scene))
    state.shades=[]
    Object.assign(state.player,{x:0,z:4.4,targetBoss:0})
    Object.assign(state.boss,{x:duo?-1:0,z:3})
    const b=state.twin??state.boss
    Object.assign(b,{x:0,z:3,targetX:0,targetZ:8.4})
    camera.aspect=aspect
    if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
    camera.updateProjectionMatrix()
    const frame=i=>draw(6.65+i/60,'active',yaw)
    frame(0)
    const normal=camera.position.clone()
    Object.assign(b,{action:'windup',skill,toyol:skill==='slam'?{predictedOrbit:true}:undefined})
    frame(1)
    const first=camera.position.distanceTo(normal)
    for(let i=2;i<=12;i++)frame(i)
    assert.ok(first>0 && first<camera.position.distanceTo(normal)*.5,'第一帧不能直接跳到最远处')
    const radius=skill==='blink'?SKILLS.blinkRadius:SKILLS.slamRadius
    for(let i=0;i<32;i++) {
      const angle=i*Math.PI/16
      const point=new Vector3(b.targetX+radius*Math.sin(angle),0,b.targetZ+radius*Math.cos(angle))
      const v=point.project(camera)
      assert.ok(Math.abs(v.x)<.9 && Math.abs(v.y)<.9 && Math.abs(v.z)<1,
        [skill,aspect,yaw,i,v.x,v.y].join(' '))
    }
    b.action='recover'
    for(let i=13;i<=103;i++)frame(i)
    assert.ok(camera.position.distanceTo(normal)<.0001,'预警结束后应回归原构图')
  }
})

test('双鬼各自着色，横竖屏开场同框落地，两座法阵只召唤三影', () => {
  const { scene, camera, view, state, draw } = setup()
  const get = name => scene.getObjectByName(name)
  const main=get('bossToyol'), twin=get('twinToyol')
  const eyes=actor=>actor.getObjectByName('eyeLight')
  draw(0,'ready')
  assert.notEqual(eyes(main).material.emissive.getHex(),eyes(twin).material.emissive.getHex())
  assert.notEqual(eyes(main).skeleton,eyes(twin).skeleton)
  assert.equal(scene.getObjectsByProperty('name','toyolSkin').length,5)
  for (const aspect of [16/9, 4/3, 9/19]) {
    view.reset()
    camera.aspect = aspect
    if (aspect < .85) camera.setViewOffset(aspect, 1, 0, .06, aspect, 1)
    camera.updateProjectionMatrix()
    draw(INTRO.arrival-.02,'intro')
    assert.ok(!main.visible && !twin.visible)
    for (const t of [INTRO.arrival, INTRO.landing-.12, INTRO.landing, INTRO.split, INTRO.end]) {
      draw(t,'intro')
      for(const key of ['boss','twin']){
        const actor=get(key+'Toyol'), sigil=get(key+'Sigil')
        assert.ok(actor.visible && sigil.visible)
        assert.equal(actor.position.x,state[key].x)
        assert.equal(sigil.position.x,state[key].x)
        assert.equal(sigil.position.z,state[key].z)
        if(t===INTRO.landing){
          assert.ok(actor.position.y<1e-6)
          const flash=get(key+'Flash')
          assert.ok(flash.visible && flash.position.x===state[key].x)
        }
        for (const side of [-1,1]) {
          const v=actor.position.clone().add(new Vector3(.74*side,1.3,0)).project(camera)
          assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1 && Math.abs(v.z)<1)
        }
      }
    }
  }
  const skeletons=[eyes(main).skeleton,eyes(twin).skeleton]
  for (const skeleton of skeletons) skeleton.computeBoneTexture()
  disposeModel(scene)
  assert.ok(skeletons.every(skeleton=>skeleton.boneTexture===null))
})

test('预警和能量球分别跟随对应首领，锁定、受击与失衡可以切换到紫瞳',()=>{
  const { scene, state, view, draw } = setup()
  state.shades=[]
  const get=name=>scene.getObjectByName(name)
  Object.assign(state.boss,{x:-3,z:-2,action:'windup',progress:.6,targetX:-3,targetZ:3})
  Object.assign(state.twin,{x:4,z:-1,action:'windup',progress:.35,targetX:1,targetZ:3})
  state.orb={x:-4,z:1}
  state.twinOrb={x:2,z:2}
  state.player.targetBoss=1
  view.event({type:'hit',target:'boss',bossId:1},state,1)
  draw(1)
  for (const key of ['boss','twin']) {
    const warning=get(key+'Warning'), b=state[key]
    assert.equal(warning.visible,true)
    assert.deepEqual(warning.position.toArray(),[b.x,0,b.z])
    assert.equal(warning.rotation.y,Math.atan2(b.targetX-b.x,b.targetZ-b.z))
    assert.deepEqual(get(key+'Mark').position.toArray(),[b.x,0,b.z])
  }
  assert.deepEqual(get('orb').position.toArray(),[-4,0,1])
  assert.deepEqual(get('twinOrb').position.toArray(),[2,0,2])
  assert.notEqual(get('bossWarning').children[0].material.color.getHex(),get('twinWarning').children[0].material.color.getHex())
  const arrow=get('bossTarget')
  assert.ok(arrow.visible && arrow.position.x===4 && arrow.material.color.getHex()===0xcf95ff)
  const matrix=new Matrix4()
  get('impactRays').getMatrixAt(0,matrix)
  assert.ok(Math.abs(matrix.elements[12]-4)<.5)
  state.twin.action='stunned'
  state.player.targetBoss=0
  state.orb=null
  draw(1.2)
  assert.ok(get('bossWarning').visible && !get('twinWarning').visible)
  assert.ok(get('twinSigil').visible && !get('bossSigil').visible)
  assert.ok(!get('orb').visible && get('twinOrb').visible)
  assert.ok(arrow.position.x===-3 && arrow.material.color.getHex()===0xffbd4a)
  disposeModel(scene)
})

test('首只倒地后移除旧预警，保留掉落物，镜头转向存活首领，重置后两只都能再次登场',()=>{
  const { scene, camera, state, view, draw } = setup()
  state.shades=[]
  const get=name=>scene.getObjectByName(name)
  Object.assign(state.boss,{ x:-9,hp:0,action:'dead' })
  Object.assign(state.twin,{ x:2,action:'windup' })
  state.orb={x:-9,z:state.boss.z}
  view.event({type:'defeat',target:'boss',bossId:0},state,1)
  draw(1)
  assert.ok(get('bossToyol').visible && !get('bossWarning').visible)
  assert.ok(get('twinWarning').visible && get('bossTarget').position.x===2)
  const matrix=new Matrix4()
  get('impactRays').getMatrixAt(0,matrix)
  assert.equal(matrix.elements[12],-9)
  draw(2.3)
  assert.ok(!get('bossToyol').visible && !get('bossMark').visible && get('orb').visible)
  assert.equal(camera.position.x,(state.player.x+state.twin.x)*.5)
  view.reset()
  assert.ok(!get('orb').visible && !get('bossTarget').visible && !get('impactRays').visible)
  Object.assign(state,createDuoBattle())
  draw(0,'ready')
  assert.ok(get('bossToyol').visible && get('twinToyol').visible)
  assert.equal(get('bossToyol').scale.x,1)
  assert.equal(get('bossToyol').getObjectByName('hips').rotation.x,0)
  disposeModel(scene)
})

test('单人首关和雨后巷道不分配紫瞳模型与特效',()=>{
  for(const alley of [false,true]){
    const { scene,draw }=setup(alley,alley)
    draw(0,'ready')
    for(const name of ['twinToyol','twinMark','twinWarning','twinOrb','twinSigil','bossTarget']){
      assert.equal(scene.getObjectByName(name),undefined)
    }
    assert.equal(scene.getObjectsByProperty('name','toyolSkin').length,alley ? 0 : 4)
    disposeModel(scene)
  }
})
