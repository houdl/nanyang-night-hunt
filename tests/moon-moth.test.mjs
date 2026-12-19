import test from 'node:test'
import assert from 'node:assert/strict'
import { Box3, Vector3 } from 'three'
import { createMoonMoth } from '../src/scene/moonMoth.js'
import { disposeModel } from '../src/scene/surfaces.js'

test('月蛾共用双翼几何体，保留长尾、发光触角和营地所需的尺寸', t=>{
  const {model}=createMoonMoth()
  t.after(()=>disposeModel(model))
  const meshes=model.getObjectsByProperty('isMesh',true)
  assert.equal(meshes.length,5)
  assert.ok(meshes.reduce((sum,m)=>sum+m.geometry.attributes.position.count/3,0)<2000)
  const left=model.getObjectByName('mothWingL'),right=model.getObjectByName('mothWingR')
  assert.equal(left.geometry,right.geometry)
  assert.ok(model.getObjectByName('mothLights').material.emissive.getHex()>0)
  for(const {geometry} of meshes){
    const {position,normal,color}=geometry.attributes
    assert.equal(position.count,color.count)
    assert.ok(position.array.every(Number.isFinite))
    for(let i=0;i<normal.count;i++)assert.ok(Math.abs(new Vector3().fromBufferAttribute(normal,i).length()-1)<1e-5)
  }
  const size=new Box3().setFromObject(model,true).getSize(new Vector3())
  assert.ok(size.x>1.60 && size.x<1.78 && size.y>1.1 && size.z>1.20 && size.z<1.43)
})

test('双翼镜像振动、飘尾滞后，减弱动态时静止，俯冲只影响内部姿态', t=>{
  const {model,animate}=createMoonMoth()
  t.after(()=>disposeModel(model))
  const left=model.getObjectByName('mothWingL'),right=model.getObjectByName('mothWingR')
  const body=model.getObjectByName('mothBody')
  model.position.set(1,1.4,3)
  model.rotation.y=.91
  model.scale.setScalar(.5)
  model.updateMatrix()
  const root=model.matrix.clone()
  const pose=()=>{
    model.updateMatrixWorld()
    return model.getObjectsByProperty('isMesh',true).map(m=>[
      ...m.matrixWorld.toArray(),...(m.morphTargetInfluences ?? []),m.material.emissiveIntensity,
    ])
  }
  animate(0,false)
  const angle=left.rotation.y,flex=left.morphTargetInfluences[0]
  animate(.15,false,1)
  assert.equal(left.rotation.y,-right.rotation.y)
  assert.notEqual(left.rotation.y,angle)
  assert.notEqual(left.morphTargetInfluences[0],flex)
  assert.equal(left.morphTargetInfluences[0],right.morphTargetInfluences[0])
  animate(1,true)
  const still=pose(),pitch=body.rotation.x
  animate(8,true,1)
  assert.deepEqual(pose(),still)
  animate(9,false,1,1)
  assert.ok(body.rotation.x>pitch)
  model.updateMatrix()
  assert.deepEqual(model.matrix,root)
})
