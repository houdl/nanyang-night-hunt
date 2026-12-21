import test from 'node:test'
import assert from 'node:assert/strict'
import { Matrix4, Object3D, PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { CHARGE, createDuoBattle, stepDuoBattle } from '../src/game/combat.ts'
import { createBattleView } from '../src/scene/arena.js'
import { INTRO } from '../src/scene/opening.js'
import { createProfessionEffects } from '../src/scene/professionEffects.js'
import { sprite } from '../src/scene/professionBatches.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await preloadStage(1)

const outfit=profession=>appearance({...defaultCharacter,profession})
const params=(mesh,i)=>mesh.geometry.attributes.params.getX(i)
const slots=mesh=>Array.from({length:mesh.count},(_,i)=>i)
function position(mesh,i=0){
  const matrix=new Matrix4()
  mesh.getMatrixAt(i,matrix)
  return new Vector3().setFromMatrixPosition(matrix)
}
function fixture(t,one,two) {
  const scene=new Scene(), camera=new PerspectiveCamera(52,16/9,.08,140)
  const view=createBattleView(scene,camera,outfit(one),outfit(two))
  const state=createDuoBattle(one,two)
  state.shades=[]
  const draw=(time,phase='active')=>view.update(state,0,time,1/60,phase)
  t.after(()=>disposeModel(scene))
  return {view,state,draw,get:name=>scene.getObjectByName(name)}
}

test('混合职业开场和出手按各自武器挂点发光，只有剑客分配剑光',t=>{
  const {view,state,draw,get}=fixture(t,'ranger','pendekar')
  draw(INTRO.slash,'intro')
  assert.equal(get('swordTrail'),undefined)
  assert.ok(get('partnerTrail').visible)
  const sparks=get('allySparks')
  assert.ok(sparks.visible && position(sparks).y>1)
  view.reset()
  assert.ok(!sparks.visible && !get('partnerTrail').visible)
  for(const p of [state.player,state.partner])Object.assign(p,{action:'attack',progress:.4})
  draw(1)
  assert.ok(sparks.visible && get('partnerTrail').visible)
  const tip=position(sparks)
  state.player.x+=2
  draw(1)
  assert.ok(Math.abs(position(sparks).x-tip.x-2)<1e-5)
  state.player.action='idle'
  draw(1.1)
  assert.ok(!sparks.visible)
})

test('缚阵、回春雾、引雷和双人叶盾跟随战斗判定，只有实际落雷帧产生雷柱',t=>{
  const {view,state,draw,get}=fixture(t,'bomoh','healer')
  const ground=get('allyFields'), sparks=get('allySparks'), wards=get('leafShields')
  assert.ok(!get('swordTrail') && !get('partnerTrail'))
  state.player.hp=state.partner.hp=72
  const effects=new Set()
  const tallest=()=>Math.max(...slots(sparks).map(i=>position(sparks,i).y))
  for(let i=1;i<=120;i++){
    const input={x:0,z:0,counter:i<30,dash:i>=30}
    stepDuoBattle(state,[input,input],1/60)
    for(const e of state.events){
      view.event(e,state,state.time)
      effects.add(e.ability ?? e.type)
    }
    draw(state.time)
    assert.equal(ground.count,state.fields.length)
    for(const [index,f] of state.fields.entries()) {
      const center=position(ground,index)
      assert.ok(Math.abs(center.x-f.x)<1e-5 && Math.abs(center.z-f.z)<1e-5)
      assert.ok(ground.renderOrder<get('bossSkill').getObjectByName('slam').renderOrder)
      const matrix=new Matrix4()
      ground.getMatrixAt(index,matrix)
      assert.ok(Math.abs(matrix.elements[0]-f.radius)<1e-5)
    }
    if(state.events.some(e=>e.type==='heal')) {
      assert.ok(slots(sparks).some(i=>params(sparks,i)===sprite.heal))
    }
    if(state.fields.some(f=>f.kind==='thunder')){
      assert.equal(wards.count,2)
      assert.ok(tallest()<3)
    }
    if(state.events.some(e=>e.type==='bolt'))assert.ok(tallest()>8)
  }
  for(const key of ['bind','mist','thunder','shield','heal','bolt'])assert.ok(effects.has(key),key)
  assert.ok(tallest()<3)
  assert.ok(sparks.instanceMatrix.array.every(Number.isFinite))
  view.reset()
  assert.ok(!ground.visible && !wards.visible && !sparks.visible)
})

test('两席的火符、药弹、吹箭和追踪箭离手后独立寻踪，命中后仅存活目标保留弱点标记',()=>{
  const scene=new Scene()
  const models=[0,1].map(()=>({bladeTip:new Object3D()}))
  const fx=createProfessionEffects(scene,...models,false,()=>0)
  const state=createDuoBattle('bomoh','ranger')
  const sparks=scene.getObjectByName('allySparks')
  for(const kinds of [['fire','dart'],['herb','seeker']]){
    state.shots=kinds.map((kind,seat)=>{
      const x=seat ? 2 : -2
      models[seat].bladeTip.position.set(x,1.5,3)
      return {kind,id:seat,seat,fromX:x,fromZ:4,x,z:4,progress:0}
    })
    fx.update(state,0)
    const centers=()=>slots(sparks).filter(i=>params(sparks,i)===sprite.orb && sparks.geometry.attributes.params.getY(i)===1)
    assert.equal(centers().length,2)
    for(const [i,slot] of centers().entries())assert.ok(position(sparks,slot).equals(models[i].bladeTip.position))
    for(const model of models)model.bladeTip.position.set(8,3,2)
    for(const s of state.shots)Object.assign(s,{progress:.5,x:s.x+.5,z:1})
    fx.update(state,.1)
    assert.equal(centers().length,2)
    for(const [i,slot] of centers().entries()){
      const point=position(sparks,slot)
      assert.equal(point.x,state.shots[i].x)
      assert.equal(point.z,.5)
    }
    fx.reset()
  }
  state.shots=[]
  state.twin.mark=4
  fx.update(state,.2)
  assert.equal(sparks.count,1)
  assert.equal(params(sparks,0),sprite.mark)
  assert.ok(Math.abs(position(sparks).x-state.twin.x)<1e-6)
  state.twin.hp=0
  fx.update(state,.3)
  assert.ok(!sparks.visible)
  disposeModel(scene)
})

test('咒师蓄力压杖与真实释放时刻同步，爆发环使用战斗半径并及时消散',t=>{
  const {view,state,draw,get}=fixture(t,'bomoh','pendekar')
  const sparks=get('allySparks')
  Object.assign(state.player,{action:'attack',charged:true,combo:3,progress:.4})
  draw(.1)
  const raised=position(sparks)
  assert.ok(slots(sparks).some(i=>params(sparks,i)===sprite.charm))
  state.player.progress=CHARGE.release
  draw(.3)
  const pushed=position(sparks)
  assert.ok(pushed.z<raised.z-.6 && pushed.y<raised.y-.5)
  state.player.action='idle'
  view.event({type:'burst',x:2,z:-2,ability:'fire',target:'boss'},state,1)
  draw(1)
  assert.ok(get('impactRays').visible)
  const matrix=new Matrix4()
  sparks.getMatrixAt(0,matrix)
  const start=position(sparks).sub(new Vector3().setFromMatrixColumn(matrix,1))
  assert.ok(Math.abs(Math.hypot(start.x-2,start.z+2)-CHARGE.radius)<1e-6)
  draw(1.5)
  assert.equal(sparks.visible,false)
})

test('毒箭和中毒目标可辨认，毒雾与回春雾使用不同图案，多团共存且减少动画时保持静止',()=>{
  for(const reduced of [true,false]){
    const scene=new Scene(),state=createDuoBattle('ranger','healer')
    const fx=createProfessionEffects(scene,null,null,reduced,()=>0)
    const sparks=scene.getObjectByName('allySparks'), ground=scene.getObjectByName('allyFields')
    const bubbles=()=>slots(sparks).filter(i=>params(sparks,i)===sprite.bubble)
    state.shots=[{id:1,kind:'dart',combo:3,seat:0,fromX:1,fromZ:2,x:1,z:1,progress:.2}]
    fx.update(state,0)
    assert.ok(bubbles().length>0)
    state.shots=[]
    state.twin.poison=3
    fx.update(state,.1)
    assert.ok(bubbles().length>0)
    for(const slot of bubbles())assert.ok(Math.abs(position(sparks,slot).x-state.twin.x)<.61)
    const before=sparks.instanceMatrix.array.slice()
    fx.update(state,.2)
    if(reduced)assert.deepEqual(before,sparks.instanceMatrix.array)
    state.twin.poison=0
    state.fields=Array.from({length:5},(_,id)=>({id,kind:id ? 'venom' : 'mist',x:id,z:1,
      duration:3,remaining:2,radius:id ? 2.3 : 4.6}))
    fx.update(state,.3)
    assert.equal(ground.count,5)
    assert.notEqual(params(ground,0),params(ground,1))
    assert.equal(bubbles().length>0,!reduced)
    assert.ok(ground.geometry.attributes.params.array.every(Number.isFinite))
    fx.reset()
    assert.ok(!ground.visible && !sparks.visible)
    disposeModel(scene)
  }
})

test('重连快照直接恢复地阵、减速和护盾，减少动态时不重播事件，退出释放三批实例',()=>{
  const scene=new Scene(), state=createDuoBattle('healer','ranger')
  const fx=createProfessionEffects(scene,null,null,true,()=>0)
  state.fields=[{id:1,kind:'net',seat:1,radius:1.85,x:-1,z:2,duration:4.5,remaining:2}]
  state.boss.slow=.15
  Object.assign(state.partner,{shield:14,shieldTime:2})
  const [ground,sparks,wards]=['allyFields','allySparks','leafShields'].map(name=>scene.getObjectByName(name))
  fx.update(state,1)
  assert.deepEqual([ground.count,wards.count],[1,1])
  const held=sparks.instanceMatrix.array.slice(), count=sparks.count
  fx.update(state,1.4)
  assert.deepEqual(sparks.instanceMatrix.array,held)
  for(const type of ['snare','absorb','bolt'])fx.event({type,x:1,z:1},1.4)
  fx.update(state,1.5)
  assert.ok(sparks.count>count && sparks.count<sparks.instanceMatrix.count)
  fx.update(state,2.4)
  assert.equal(sparks.count,count)
  state.partner.shield=0
  state.boss.slow=0
  state.fields=[]
  fx.update(state,2.5)
  const disposed=[]
  for(const mesh of [sparks,wards,ground]){
    assert.ok(!mesh.visible)
    for(const item of [mesh,mesh.geometry,mesh.material])item.addEventListener('dispose',()=>disposed.push(item))
  }
  disposeModel(scene)
  assert.equal(disposed.length,9)
  assert.equal(new Set(disposed).size,9)
})

test('同一席位连射的两支箭分别记录挂点，终结帧不会留下命中的箭和已到期的阵',()=>{
  const scene=new Scene(), state=createDuoBattle('ranger','bomoh')
  const bladeTip=new Object3D()
  const fx=createProfessionEffects(scene,{bladeTip},null,true,()=>0)
  const sparks=scene.getObjectByName('allySparks')
  const dart={id:1,seat:0,kind:'dart',fromX:0,fromZ:4,x:0,z:2.5,progress:.25}
  bladeTip.position.set(0,1.2,2)
  state.shots=[dart]
  fx.update(state,0)
  bladeTip.position.z=2.6
  Object.assign(dart,{progress:.75,z:-.5})
  state.shots.push({...dart,id:2,kind:'seeker',progress:0,z:4})
  fx.update(state,.04)
  bladeTip.position.z=4
  fx.update(state,.08)
  const heads=slots(sparks).filter(i=>params(sparks,i)===sprite.orb)
  assert.equal(heads.length,2)
  assert.ok(Math.abs(position(sparks,heads[0]).z+1)<1e-5)
  assert.ok(Math.abs(position(sparks,heads[1]).z-2.6)<1e-5)
  state.status='won'
  for(const s of state.shots)s.progress=1
  state.fields=[{kind:'thunder',remaining:0,duration:.75,x:0,z:0,radius:3.35}]
  fx.update(state,.3)
  assert.ok(!sparks.visible && !scene.getObjectByName('allyFields').visible)
  disposeModel(scene)
})
