import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createStiltBattle, STILTS, allyInput, stepDuoBattle } from '../src/game/combat.ts'
import { HAUNT, hauntAttacks } from '../src/game/haunt.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { createBattleView } from '../src/scene/arena.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { INTRO } from '../src/scene/opening.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await preloadStage(3)

function setup(t,reduced=false) {
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const outfit=appearance(defaultCharacter)
  const view=createBattleView(scene,camera,outfit,outfit,reduced,false,0,true)
  const state=createStiltBattle()
  function draw(time,phase='active',yaw=0) {
    view.update(state,yaw,time,1/60,phase)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  const get=name=>scene.getObjectByName(name)
  return {state,get,draw,camera,view}
}

test('高脚屋木台没有盖住技能预警，场景和飞头降各部件限制在固定几何批次内', t=>{
  const {get,draw}=setup(t)
  draw(INTRO.end,'ready')
  const deck=get('teakJetty')
  deck.geometry.computeBoundingBox()
  assert.ok(deck.geometry.boundingBox.max.y<.01)
  assert.ok(get('stiltHouses').material.clippingPlanes.length===1)
  assert.ok(get('moonlitInlet'))
  assert.equal(get('bossToyol'),undefined)
  assert.equal(get('bossWarning'),undefined)
  assert.equal(get('twinMark'),undefined)
  let triangles=0,draws=0
  for(const name of ['stiltHouses','teakJetty','penanggal','penanggalRobe','soulLamp']){
    get(name).traverse(m=>{
      if(!m.geometry)return
      for(const attr of Object.values(m.geometry.attributes))assert.ok(attr.array.every(Number.isFinite))
      triangles+=(m.geometry.index??m.geometry.attributes.position).count/3
      draws++
    })
  }
  assert.ok(triangles<30000)
  assert.ok(draws<=10)
})

test('开场头身分离，月印随视角和席位交换，点亮引魂灯后回返合体，再战复位', t=>{
  const {state,get,draw,view}=setup(t)
  const {boss,stilts:s}=state
  const head=get('penanggal'),face=get('penanggalMask'),body=get('penanggalRobe')
  const mark=get('moonSeal'),spark=get('lampSpark'),flame=get('soulFlame')
  draw(INTRO.arrival,'intro')
  assert.ok(!mark.visible)
  const first=face.position.y
  draw(INTRO.end,'ready')
  assert.ok(face.position.y>first+.5)
  assert.ok(mark.visible)
  assert.equal(mark.position.x,state.player.x)
  Object.assign(boss,{x:s.body.x-STILTS.lure-1,z:s.body.z+1})
  fromMySeat(state,1)
  draw(8)
  assert.ok(flame.visible)
  assert.equal(mark.position.x,state.partner.x)
  assert.equal(head.position.x,boss.x)
  assert.equal(body.position.x,s.body.x)
  assert.equal(get('soulLamp').position.x,s.lamp.x)
  s.light=.5
  draw(8.5)
  assert.ok(spark.visible)
  assert.equal(spark.position.x,(s.lamp.x+s.body.x)/2)
  Object.assign(s,{phase:'return',light:1})
  Object.assign(boss,{action:'flee',progress:.5})
  draw(9)
  assert.ok(!spark.visible && !mark.visible)
  s.phase='exposed'
  Object.assign(boss,{...s.body,action:'stunned',progress:.4})
  draw(10)
  assert.ok(!flame.visible)
  assert.equal(head.position.x,body.position.x)
  assert.equal(head.position.z,body.position.z)
  assert.ok(face.position.y<first)
  view.reset()
  Object.assign(state,createStiltBattle())
  draw(0,'ready')
  assert.ok(!spark.visible && !flame.visible && mark.visible)
})

test('双人分开引头和点灯时，横竖屏和转镜均能看到月印、灯架、躯体和摄魂眼', t=>{
  const {state,draw,view,camera}=setup(t,true)
  Object.assign(state.player,{x:-8,z:4})
  Object.assign(state.partner,{x:3,z:-2})
  Object.assign(state.boss,{x:-7,z:2.5,action:'windup',progress:.97})
  state.stilts.cast={move:'gaze',target:0,hits:0,goal:HAUNT.stoneTime}
  for(const aspect of [16/9,9/19]){
    camera.aspect=aspect
    if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
    camera.updateProjectionMatrix()
    for(const yaw of [0,Math.PI/2,Math.PI,Math.PI*1.5]){
      view.reset()
      draw(12,'active',yaw)
      for(const [actor,h] of [[state.boss,4.64],[state.player,3.35],[state.partner,2.66],
        [state.stilts.lamp,2.44],[state.stilts.body,2.6]]){
        const v=new Vector3(actor.x,h,actor.z).project(camera)
        assert.ok(Math.abs(v.x)<1 && Math.abs(v.y)<1 && Math.abs(v.z)<1)
      }
    }
  }
})

test('七种妖术按全程实战快照绘制，碰撞半径匹配战斗模拟，失衡后无残留', t=>{
  const {state,get,draw,view}=setup(t)
  Object.assign(state,createStiltBattle('pendekar','healer'))
  const moves=new Set()
  function marker(name,at,radius) {
    const mesh=get(name)
    assert.ok(mesh.visible,name)
    assert.equal(mesh.position.x,at.x)
    assert.equal(mesh.position.z,at.z)
    assert.equal(mesh.geometry.parameters.width,2.36*radius)
  }
  for(let i=0;i<60*120 && state.status==='playing';i++){
    stepDuoBattle(state,[allyInput(state,0),allyInput(state,1)],1/60)
    const {boss:b,stilts:h}=state
    const c=h.cast
    if(!c && i%30)continue
    if(c && i%12!==0 && !state.events.length)continue
    draw(state.time)
    const fx=get('penanggalHaunt')
    const parts=fx.children.filter(m=>m.visible)
    if(!c){
      if(h.phase==='exposed')assert.equal(parts.length,0)
      continue
    }
    if(b.action!=='pounce')continue
    const p=c.target?state.partner:state.player
    moves.add(c.move)
    assert.ok(parts.length>0 && parts.length<=8)
    for(const m of parts){
      if(m.isInstancedMesh){
        assert.ok(m.count>0 && m.count<=m.instanceMatrix.count)
        assert.ok(m.instanceMatrix.array.every(Number.isFinite))
      }
      if(m.name==='hauntSilk'){
        assert.ok(m.geometry.drawRange.count<=m.geometry.index.count)
        for(const a of Object.values(m.geometry.attributes))assert.ok(a.array.every(Number.isFinite))
      }
    }
    if(c.move==='thread'||c.move==='leech')marker('hauntTarget',p,1.04)
    if(c.move==='leech')assert.ok(get('penanggalMask').position.y>2.5)
    if(c.move==='gaze')assert.ok(get('hauntEye').visible)
    if(c.move==='night'){
      marker('hauntSafeLight',h.lamp,HAUNT.lightRadius)
      assert.ok(get('hauntProcession').count>0)
      assert.ok(get('teakJetty').material.uniforms.night.value>0)
    }
    if(c.move==='walker'){
      const robe=get('penanggalRobe')
      assert.equal(robe.position.x,c.walker.x)
      assert.equal(robe.position.z,c.walker.z)
      assert.equal(robe.rotation.y,c.walker.yaw)
      if(b.progress<.5){
        marker('hauntHeadReach',b,HAUNT.headRadius)
        marker('hauntBodyReach',c.walker,HAUNT.walkerRadius)
      }
    }
    if(c.move==='wisps'){
      assert.equal(get('hauntWisps').count,c.fires.length)
      for(const f of c.fires)marker('hauntFire'+f.id,f,HAUNT.fireRadius)
      marker('hauntReboundBody',h.body,HAUNT.reflectRadius)
    }
    if(c.move==='ritual')marker('hauntAltar',h.body,2.74)
  }
  assert.deepEqual(moves,new Set(Object.keys(hauntAttacks)))
  view.reset()
  Object.assign(state,createStiltBattle())
  draw(0,'ready')
  assert.ok(get('penanggalHaunt').children.every(m=>!m.visible))
  assert.equal(get('teakJetty').material.uniforms.night.value,0)
})

test('减少动态效果时仍有血丝和视线提示。客席交换和转身避开凝视可见，石壳只在石化期间保留', t=>{
  const {state:s,get,draw}=setup(t,true)
  Object.assign(s.boss,{x:0,z:3,action:'pounce',progress:.42})
  Object.assign(s.partner,{x:4,z:3,yaw:-Math.PI/2})
  s.stilts.cast={move:'thread',target:1,hits:0,goal:2}
  fromMySeat(s,1)
  draw(4)
  assert.equal(get('hauntTarget').position.x,s.player.x)
  const silk=get('hauntSilk').geometry
  const fixed=silk.attributes.position.array.slice()
  draw(9)
  assert.deepEqual(silk.attributes.position.array,fixed)
  s.stilts.cast={move:'gaze',target:0,hits:.5,goal:1.1}
  draw(10)
  assert.equal(get('hauntEye').material.uniforms.open.value,1)
  assert.ok(get('hauntSilk').visible)
  s.player.yaw=Math.PI/2
  draw(11)
  assert.ok(get('hauntEye').material.uniforms.open.value<.25)
  assert.ok(get('hauntSilk').geometry.attributes.style.getY(0)<.5)
  delete s.stilts.cast
  s.player.stoneUntil=s.time+1.25
  draw(12)
  assert.ok(get('hauntShards').visible)
  s.time+=1.25
  draw(13)
  assert.ok(!get('hauntShards').visible)
})
