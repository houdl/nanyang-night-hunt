import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { createLandSpirit } from '../src/scene/landSpirit.js'
import { disposeModel } from '../src/scene/surfaces.js'

const jobs=['pendekar','healer']
const paws=['foreLPaw','foreRPaw','hindLPaw','hindRPaw']
const position=(model,name)=>model.getObjectByName(name).getWorldPosition(new Vector3())
const bounds=model=>new Box3().setFromObject(model,true)

test('幼虎和小貘各用一张蒙皮网格，朝前站立，几何、材质和骨架均可释放',()=>{
  for(const job of jobs){
    const {model}=createLandSpirit(job)
    const meshes=model.getObjectsByProperty('isMesh',true)
    assert.equal(meshes.length,1)
    const [{geometry,material,skeleton}]=meshes
    assert.ok(geometry.attributes.position.count/3<3500)
    for(const attr of Object.values(geometry.attributes)) assert.ok(attr.array.every(Number.isFinite))
    const size=bounds(model).getSize(new Vector3())
    assert.ok(size.x<.8 && size.y>1.03 && size.y<1.1 && size.z<1.9)
    assert.ok(position(model,'head').z>0 && position(model,'tail').z<0)
    const disposed=[]
    skeleton.computeBoneTexture()
    for(const item of [geometry,material,skeleton.boneTexture]) item.addEventListener('dispose',()=>disposed.push(item))
    disposeModel(model)
    assert.equal(disposed.length,3)
    assert.equal(new Set(disposed).size,3)
  }
})

test('幼虎成对起步，小貘对角小跑，四脚交替落地，拾取时虎伸前爪而貘俯身卷鼻',t=>{
  for(const job of jobs){
    const {model,animate}=createLandSpirit(job)
    t.after(()=>disposeModel(model))
    const tiger=job==='pendekar'
    const origin=position(model,'foreLPaw')
    const strides=new Set()
    for(let frame=0;frame<30;frame++){
      animate(frame/60,false,1,0)
      const raised=paws.map(name=>position(model,name).y>origin.y+.04 ? '1':'0')
      strides.add(raised.join(''))
      assert.ok(Math.abs(bounds(model).min.y)<1e-5)
    }
    for(const phase of tiger ? ['1100','0011'] : ['1001','0110']) assert.ok(strides.has(phase))
    animate(0,false,0,1)
    assert.ok(Math.abs(bounds(model).min.y)<1e-5)
    const reach=position(model,'foreLPaw').z-origin.z
    if(tiger) assert.ok(reach>.1)
    else {
      assert.ok(Math.abs(reach)<1e-5)
      assert.ok(model.getObjectByName('snout').rotation.x>.2)
      assert.ok(position(model,'snout').y<.45)
    }
  }
})

test('减少动态时保持静姿，拾取结束后可复位且不改变跟随层变换',t=>{
  for(const job of jobs){
    const {model,animate}=createLandSpirit(job)
    t.after(()=>disposeModel(model))
    model.position.set(3,.2,-4)
    model.rotation.y=.6
    model.scale.setScalar(.5)
    model.updateMatrix()
    const outer=model.matrix.clone()
    const pose=()=>{
      model.updateMatrixWorld()
      return model.getObjectsByProperty('isBone',true).map(b=>b.matrixWorld.toArray())
    }
    animate(.3,true,1,0)
    const still=pose()
    animate(9,true,1,0)
    assert.deepEqual(pose(),still)
    animate(.3,false,1,1)
    assert.notDeepEqual(pose(),still)
    assert.ok(model.matrix.equals(outer))
    animate(0,false,0,0)
    assert.deepEqual(pose(),still)
  }
})
