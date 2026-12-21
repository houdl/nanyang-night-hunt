import assert from 'node:assert/strict'
import test from 'node:test'
import { Color, Matrix4, Scene, Vector3 } from 'three'
import { createImpacts } from '../src/scene/impacts.js'

const point={x:1,y:1.2,z:2}
function setup(reduced=false) {
  const scene=new Scene()
  const fx=createImpacts(scene,reduced)
  const rays=scene.getObjectByName('impactRays')
  const shards=scene.getObjectByName('impactShards')
  const light=scene.getObjectByName('impactLight')
  const motifs=()=>Array.from(rays.geometry.getAttribute('motif').array.subarray(0,rays.count))
  return {scene,fx,rays,shards,light,motifs}
}

test('刀痕、符印、箭簇与六叶各有独立轮廓，重击扩环，暴击保留职业色与金色亮芯',()=>{
  const {fx,rays,light,motifs}=setup()
  const shapes=new Set()
  const core=new Color(), ink=new Color()
  for(const [job,parts] of [['pendekar',1],['bomoh',1],['ranger',3],['healer',6]]) {
    fx.reset()
    fx.strike(point,job,'light')
    fx.update(.04)
    const shape=motifs()[1]
    shapes.add(shape)
    assert.equal(motifs().filter(k=>k===shape).length,parts)
    const lightPower=light.intensity
    fx.reset()
    fx.strike(point,job,'heavy')
    fx.update(.04)
    const wave=motifs()[1]
    assert.notEqual(wave,shape)
    assert.equal(motifs()[2],shape)
    assert.ok(light.intensity>lightPower)
    fx.reset()
    fx.strike(point,job,'critical',0x1177ee)
    fx.update(.04)
    assert.equal(motifs()[1],wave)
    rays.getColorAt(0,core)
    rays.getColorAt(2,ink)
    assert.ok(core.r>core.g && core.g>core.b && ink.b>ink.r)
    assert.equal(motifs()[2],shape)
  }
  assert.equal(shapes.size,4)
})

test('箭簇沿出手方向穿过命中点，命中后目标走位不会拖拽箭簇',()=>{
  const {fx,rays}=setup()
  const matrix=new Matrix4()
  for (const sign of [-1,1]) {
    const target={...point}
    fx.reset()
    fx.strike(target,'ranger','light',undefined,sign*Math.PI/2)
    target.z+=4
    for (const [dt,side] of [[.02,-1],[.14,1]]) {
      fx.update(dt)
      rays.getMatrixAt(2,matrix)
      const pos=new Vector3().setFromMatrixPosition(matrix)
      assert.equal(Math.sign(pos.x-point.x),sign*side)
      assert.equal(pos.z,point.z)
    }
  }
})

test('破防、终结和双人连续命中共用固定缓冲，移除旧特效不影响终结双环',()=>{
  const {scene,fx,rays,shards,motifs}=setup()
  assert.equal(scene.children.filter(node=>node.isInstancedMesh).length,2)
  const buffers=[rays.instanceMatrix,shards.instanceMatrix,rays.geometry.getAttribute('motif')]
  for(let i=0;i<40;i++)fx.strike(point,'healer','critical')
  fx.burst(point,'fracture')
  fx.burst(point,'victory')
  fx.update(.18)
  const wave=motifs()[1]
  assert.equal(motifs()[2],wave)
  assert.equal(motifs().length,buffers[2].count)
  assert.ok(shards.count<=buffers[1].count)
  fx.update(.48)
  assert.equal(motifs().filter(k=>k===wave).length,2)
  assert.equal(rays.instanceMatrix,buffers[0])
  assert.equal(shards.instanceMatrix,buffers[1])
  assert.equal(rays.geometry.getAttribute('motif'),buffers[2])
  fx.update(.17)
  assert.equal(rays.count+shards.count,0)
})

test('减少动态效果下的暴击、破防和终结只保留近处碎片，重试后无残留',()=>{
  const {fx,rays,shards,light}=setup(true)
  fx.strike(point,'bomoh','critical')
  fx.burst(point,'fracture')
  fx.burst(point,'victory')
  fx.update(.05)
  assert.equal(shards.count,15)
  assert.equal(rays.count+light.intensity,0)
  fx.reset()
  assert.equal(shards.count,0)
})
