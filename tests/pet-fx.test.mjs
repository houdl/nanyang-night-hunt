import test from 'node:test'
import assert from 'node:assert/strict'
import { Group, Matrix4, PerspectiveCamera, Vector3 } from 'three'
import { petImpactAt, petMoves, petSkills } from '../src/game/petCombat.ts'
import { createPetEffects } from '../src/scene/petEffects.js'
import { createSpirit } from '../src/scene/spirit.js'
import { disposeModel } from '../src/scene/surfaces.js'

const clip=(move,progress=0)=>({move,progress,id:1,bossId:0,x:1.5,z:-3,originX:-1,originZ:2,duration:petSkills[move].duration})
const instances=mesh=>Array.from({length:mesh.geometry.instanceCount},(_,i)=>i)
const slots=(mesh,style)=>instances(mesh).filter(i=>mesh.geometry.attributes.style.getX(i)===style)
const read=(mesh,key,index)=>new Vector3().fromBufferAttribute(mesh.geometry.attributes[key],index)

test('十二招各有不同的动作特效，只有出战才创建一批实例，反复施放和重置不增资源',()=>{
  const patterns=new Set()
  for(const [job,moves] of Object.entries(petMoves)){
    const {actor,update,preview,reset}=createSpirit(job)
    const camera=new PerspectiveCamera(52,1.8,.08,140)
    camera.position.set(0,4,9)
    camera.lookAt(0,0,0)
    const owner={job,hp:100,x:-1,z:2,yaw:Math.PI}
    const get=()=>actor.getObjectByName('petEffects')
    const draw=now=>update(owner,null,camera,now,1/60)
    preview(0,false,4)
    reset()
    draw(0)
    assert.equal(get(),undefined)
    let mesh
    for(const move of moves){
      const attack=clip(move)
      owner.petAttack=attack
      const pattern=[]
      for(let n=0;n<100;n++){
        attack.progress=n/100
        const spec=petSkills[move]
        for(let i=0;i<spec.damage.length;i++){
          if(attack.progress>=petImpactAt(spec,i))attack.hitMask|=1<<i
        }
        const before={...attack}
        draw(attack.duration*attack.progress)
        assert.deepEqual(attack,before)
        mesh??=get()
        assert.equal(get(),mesh)
        const data=mesh.geometry.attributes.anchor.data
        const count=mesh.geometry.instanceCount
        assert.ok(count<data.count,move)
        assert.equal(mesh.visible,count>0)
        assert.ok(data.array.subarray(0,count*data.stride).every(Number.isFinite))
        if(count){
          assert.equal(data.updateRanges[0].count,count*data.stride)
          assert.equal(mesh.material.depthWrite,false)
        }
        if(n%4===0)pattern.push(instances(mesh).map(i=>mesh.geometry.attributes.style.getX(i)).join(''))
      }
      patterns.add(pattern.join('/'))
      delete owner.petAttack
      draw(2)
      assert.equal(mesh.geometry.instanceCount,0)
      assert.equal(mesh.visible,false)
    }
    assert.equal(actor.getObjectsByProperty('name','petEffects').length,1)
    const disposed=new Set()
    for(const item of [mesh.geometry,mesh.material])item.addEventListener('dispose',()=>disposed.add(item))
    disposeModel(actor)
    assert.equal(disposed.size,2)
  }
  assert.equal(patterns.size,12)
})

test('月刃、飞羽和棘刺按实际命中时刻逐枚到达，出手后不随灵宠移位或缩放',t=>{
  for(const [job,move,kind] of [['ranger','feathers',5],['healer','thorns',6],['bomoh','crescent',2]]){
    const actor=new Group(),spec=petSkills[move]
    t.after(()=>disposeModel(actor))
    const fx=createPetEffects(actor,job)
    const frame=clip(move)
    const draw=u=>{
      frame.progress=u
      fx.update(frame,u,false)
      actor.updateMatrixWorld(true)
      return actor.getObjectByName('petEffects')
    }
    for(let i=0;i<spec.damage.length;i++){
      const at=petImpactAt(spec,i)
      actor.position.set(i-1,1.7,3)
      const mesh=draw(at-.2699)
      const launched=slots(mesh,kind)
      assert.equal(launched.length,i+1)
      const tail=read(mesh,'anchor',launched.at(-1))
      assert.ok(Math.hypot(tail.x-actor.position.x,tail.z-actor.position.z)<.01)
      actor.position.set(8,.4,-4)
      actor.rotation.y+=1.1
      actor.scale.setScalar(.27)
      draw(at-.24)
      assert.ok(read(mesh,'anchor',slots(mesh,kind).at(-1)).distanceTo(tail)<1.25)
      const identity=new Matrix4().elements
      assert.ok(mesh.matrixWorld.elements.every((v,k)=>Math.abs(v-identity[k])<1e-6))
    }
    const last=petImpactAt(spec,spec.damage.length-1)
    const mesh=draw(last-.0001)
    const tip=read(mesh,'anchor',slots(mesh,kind)[0])
    assert.ok(Math.hypot(tip.x-frame.x,tip.z-frame.z)<.01)
    draw(last)
    assert.equal(slots(mesh,kind).length,0)
    assert.equal(mesh.visible,false)
    frame.hitMask=1<<(spec.damage.length-1)
    draw(last+.001)
    assert.ok(slots(mesh,0).length>0)
    fx.reset()
    assert.equal(mesh.visible,false)
  }
})

test('四种冲击波贴合伤害半径，低动态不生成轨迹和散射，重复同一快照不闪动',t=>{
  for(const [job,move] of [['pendekar','roar'],['healer','stomp'],['bomoh','eclipse'],['ranger','gale']]){
    const actor=new Group(),spec=petSkills[move]
    t.after(()=>disposeModel(actor))
    const fx=createPetEffects(actor,job),frame=clip(move,petImpactAt(spec,0))
    frame.hitMask=1
    fx.update(frame,0,false)
    const mesh=actor.getObjectByName('petEffects')
    const full=mesh.geometry.instanceCount
    fx.update(frame,0,true)
    assert.ok(mesh.geometry.instanceCount<full)
    const data=mesh.geometry.attributes.anchor.data
    const old=data.array.slice()
    fx.update(frame,3.4,true)
    assert.deepEqual(data.array,old)
    const edges=slots(mesh,1)
    assert.ok(edges.length>=24)
    const radius=Math.max(...edges.map(i=>{
      const point=read(mesh,'anchor',i).sub(read(mesh,'axis',i))
      return Math.hypot(point.x-frame.x,point.z-frame.z)
    }))
    assert.ok(Math.abs(radius-spec.radius)<1e-5)
    fx.update(undefined,4)
    assert.ok(!mesh.visible)
  }
})

test('三羽只有第一击命中时，第二、第三击被挡均不重复显示命中闪光',t=>{
  const actor=new Group(),spec=petSkills.feathers
  t.after(()=>disposeModel(actor))
  const fx=createPetEffects(actor,'ranger')
  const frame={...clip('feathers'),hit:true,hitMask:1}
  const counts=[]
  for(let i=0;i<3;i++){
    frame.progress=petImpactAt(spec,i)+.1
    fx.update(frame,i,true)
    counts.push(slots(actor.getObjectByName('petEffects'),0).length)
  }
  assert.deepEqual(counts,[1,0,0])
})
