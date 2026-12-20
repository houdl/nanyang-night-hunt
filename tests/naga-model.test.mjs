import test from 'node:test'
import assert from 'node:assert/strict'
import { Group,Matrix4,Vector3 } from 'three'
import { coilRadius,trackDragonCast } from '../src/game/lake.ts'
import { createLakeBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { createNaga } from '../src/scene/naga.js'
import { disposeModel } from '../src/scene/surfaces.js'

function model(t,reduced=false) {
  const root=new Group(),s=createLakeBattle()
  const {head,actor,update}=createNaga(root,reduced)
  const draw=time=>{
    actor.position.set(s.boss.x,0,s.boss.z)
    update(s.boss,time,s,null)
    root.updateMatrixWorld()
  }
  t.after(()=>disposeModel(root))
  draw(0)
  return {s,head,actor,draw,get:name=>actor.getObjectByName(name)}
}

test('初版金角、颊鳍和两条独立龙须配合 44 节弧形脊椎，换席位保持姿势',t=>{
  const {actor,get,s,draw}=model(t)
  assert.equal(get('nagaClaw'),undefined)
  assert.equal(get('nagaSkull').getObjectsByProperty('name','nagaWhisker').length,2)
  const spine=get('nagaSpine')
  assert.equal(spine.count,44)
  const first=spine.instanceMatrix.array.slice()
  fromMySeat(s,1)
  draw(0)
  assert.deepEqual(spine.instanceMatrix.array,first)
  draw(.8)
  assert.equal(actor.scale.x,1)
  assert.ok(spine.instanceMatrix.array.every(Number.isFinite))
  assert.notDeepEqual(spine.instanceMatrix.array,first)
})

test('龙息从预警到扫射末帧跟随真实朝向，龙口始终落在扇形中线上',t=>{
  const {actor,get,s,head,draw}=model(t)
  const jaw=get('nagaJaw'),b=s.boss
  Object.assign(s.lake,{move:'breath',origin:{x:b.x,z:b.z},startYaw:-2.77,sweep:2.55})
  for(const action of ['windup','pounce'])for(const progress of [0,.3,.7,1]){
    Object.assign(b,{action,progress})
    trackDragonCast(s,11)
    actor.rotation.y=b.yaw
    draw(1+progress)
    assert.equal(actor.rotation.y,0)
    assert.equal(head.rotation.y,b.yaw)
    if(action==='pounce')assert.ok(jaw.rotation.x>.35)
    const mouth=head.localToWorld(new Vector3(0,-.683,1.861))
    const drift=(mouth.x-b.x)*Math.cos(b.yaw)-(mouth.z-b.z)*Math.sin(b.yaw)
    assert.ok(Math.abs(drift)<.08)
    assert.ok(get('nagaSpine').instanceMatrix.array.every(Number.isFinite))
  }
})

test('盘绕时颈部离开逆鳞，身躯沿实际半径闭合，提前打断后沉回湖中',t=>{
  const {s,head,get,draw}=model(t)
  const b=s.boss,spine=get('nagaSpine'),matrix=new Matrix4(),pos=new Vector3()
  Object.assign(s.lake,{move:'coil',coilAngle:1.34,goal:86,meter:0})
  for(const progress of [0,.35,.94]){
    Object.assign(b,{action:'windup',progress})
    trackDragonCast(s,11)
    draw(progress*5)
    const r=coilRadius(s)
    assert.ok(Math.hypot(head.position.x,head.position.z)>3)
    for(let i=0;i<spine.count;i++){
      spine.getMatrixAt(i,matrix)
      const world=spine.localToWorld(pos.setFromMatrixPosition(matrix))
      assert.ok(Math.abs(Math.hypot(world.x,world.z)-r)<.001)
    }
  }
  const before=spine.instanceMatrix.array.slice()
  Object.assign(b,{action:'pounce',progress:0})
  s.lake.success=true
  draw(4.7)
  assert.ok(Math.abs(before[12]-spine.instanceMatrix.array[12])<.01)
  b.progress=1
  draw(5.5)
  assert.ok(Math.hypot(head.position.x,head.position.z)<1.7)
})

test('灭世时巨龙腾空，水幕随龙首移动，回落后解除',t=>{
  const {s,head,get,draw}=model(t)
  const rest=head.position.y,mist=get('nagaMist')
  Object.assign(s.lake,{move:'doom',goal:120,meter:0})
  Object.assign(s.boss,{action:'windup',progress:.61})
  draw(3)
  assert.ok(head.position.y>rest+3 && mist.visible)
  assert.deepEqual(mist.position,head.position)
  Object.assign(s.boss,{action:'pounce',progress:1})
  draw(3.8)
  assert.ok(Math.abs(head.position.y-rest)<.5 && !mist.visible)
})

test('动态龙须和脊椎复用缓冲区。减少动态模式冻结空闲摆动，仍能看出狂暴',t=>{
  for(const reduced of [false,true]){
    const {s,get,draw}=model(t,reduced)
    const beard=get('nagaWhisker').rotation.clone()
    const spine=get('nagaSpine').instanceMatrix
    const previous=spine.array.slice()
    draw(.77)
    assert.equal(get('nagaWhisker').rotation.equals(beard),reduced)
    assert.equal(spine.array.some((v,i)=>v!==previous[i]),!reduced)
    const gaze=get('nagaGaze').material.uniforms
    assert.equal(gaze.rage.value,0)
    s.boss.enraged=true
    draw(1)
    assert.equal(gaze.rage.value,1)
    assert.equal(get('nagaSpine').instanceMatrix,spine)
  }
})

test('身躯与下颌的遮挡掩模跟随两名猎人的脚点，队友退出战斗时仅释放自己的掩模',t=>{
  const {get,s,draw}=model(t)
  const masks=['nagaSpine','nagaJaw','nagaSkull'].map(name=>{
    const part=get(name)
    const material=part.material??part.children[0].material
    assert.ok(material.alphaToCoverage)
    const shader={uniforms:{},vertexShader:'',fragmentShader:''}
    material.onBeforeCompile(shader)
    return shader.uniforms.hunters.value
  })
  Object.assign(s.player,{x:-1,z:2})
  Object.assign(s.partner,{x:-1.4,z:2})
  draw(1)
  for(const [a,b] of masks) {
    assert.equal(a.x,s.player.x)
    assert.equal(b.x,s.partner.x)
    assert.ok(a.y<.5 && a.y>0 && a.y===b.y)
  }
  s.partner.hp=0
  draw(2)
  for(const [a,b] of masks)assert.ok(a.y>0 && b.y<0)
})

test('终结时龙首先后仰，再沉落消散。合击生效时保留身躯尺寸，重开恢复模型',t=>{
  const {s,actor,head,draw,get}=model(t)
  s.lake.phase='finish'
  s.lake.ready=[true,true]
  s.lake.combined=true
  s.status='won'
  Object.assign(s.boss,{hp:0,action:'dead'})
  const mouth=()=>head.localToWorld(new Vector3(0,-.683,1.861))
  draw(2)
  const initial=mouth()
  draw(2.46)
  assert.ok(mouth().y>initial.y+1)
  assert.equal(actor.scale.x,1)
  draw(3.36)
  assert.ok(mouth().y<initial.y)
  assert.equal(actor.scale.x,1)
  draw(3.83)
  assert.ok(actor.scale.x<.2)
  assert.equal(get('nagaGaze').material.uniforms.power.value,0)
  Object.assign(s,createLakeBattle())
  draw(0)
  assert.equal(actor.scale.x,1)
  assert.ok(get('nagaGaze').material.uniforms.power.value>0)
})
