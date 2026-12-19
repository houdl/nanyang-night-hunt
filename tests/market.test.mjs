import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Plane, Scene, Vector3 } from 'three'
import { createMarket } from '../src/scene/market.js'

function setup() {
  const scene = new Scene()
  const market = createMarket(scene)
  const floor = scene.getObjectByName('marketFloor')
  const glints = scene.children.find(m => m.geometry?.hasAttribute('spark'))
  return { scene, market, floor, glints }
}

test('地砖和湿面倒影共用单批次，所有镶嵌纹样低于战斗预警', () => {
  const { scene, floor } = setup()
  const meshes = scene.children.filter(m => m.isMesh)
  assert.ok(meshes.length <= 4)
  let triangles = 0
  for (const { geometry } of meshes) {
    triangles += (geometry.index ?? geometry.attributes.position).count / 3
    for (const attribute of Object.values(geometry.attributes)) {
      assert.ok(attribute.array.every(Number.isFinite))
      assert.equal(attribute.count,geometry.attributes.position.count)
    }
  }
  assert.ok(triangles < 44000)
  const { position, slab } = floor.geometry.attributes
  let stoneVertices = 0
  for (let i=0;i<position.count;i++) {
    assert.ok(position.getY(i) < .017)
    if (slab.getZ(i) > 0) {
      stoneVertices++
      assert.equal(position.getY(i),0)
      assert.ok(slab.getX(i) >= 0 && slab.getX(i) <= slab.getZ(i))
      assert.ok(slab.getW(i) >= 0 && slab.getW(i) <= 1)
    }
  }
  assert.ok(stoneVertices > 3000)
  assert.ok(floor.material.lights && floor.material.fog)
})

test('柱面倒影覆盖四周实际灯笼和窗户，离场时释放两张程序纹理', () => {
  const { floor, glints } = setup()
  const { position, spark } = glints.geometry.attributes
  const { grain, strip } = floor.material.uniforms
  const { data, width, height } = strip.value.image
  const quadrants = new Set()
  for (let i=0;i<position.count;i+=6) {
    if (spark.getZ(i) < 1) continue
    const x=position.getX(i), y=position.getY(i), z=position.getZ(i)
    const angle = Math.atan2(x,-z)/(2*Math.PI)+.5
    const u = Math.floor(width * angle) % width
    const v = Math.floor(height * (y/9) * 12.2/Math.hypot(x,z))
    assert.ok(data[v*width+u] > 128)
    quadrants.add(Math.floor(u*4/width))
  }
  assert.equal(quadrants.size,4)
  const disposed = new Set()
  for (const { value } of [grain,strip]) value.addEventListener('dispose', () => disposed.add(value))
  floor.material.dispose()
  assert.equal(disposed.size,2)
})

test('异变、退场与裁剪同步更新灯火和倒影，镜头切换后无旧裁剪残留', () => {
  const { scene, market, floor, glints } = setup()
  const camera = new PerspectiveCamera()
  const { omen, clock } = floor.material.uniforms
  const { cut } = glints.material.uniforms
  const mist = scene.fog.color.clone()
  const plane = new Plane(new Vector3(0,0,-1),6)
  market.props.material.clippingPlanes = [plane]
  camera.position.set(0,1.3,7.5)
  market.update(1,camera,1.1)
  assert.equal(omen.value,1)
  assert.equal(glints.material.uniforms.omen.value,omen.value)
  assert.equal(clock.value,1)
  assert.ok(!scene.fog.color.equals(mist))
  assert.deepEqual(cut.value.toArray(),[0,0,-1,6])
  market.props.material.clippingPlanes = null
  camera.position.set(0,6.15,10.8)
  market.update(2,camera)
  assert.deepEqual(cut.value.toArray(),[0,0,0,1])
  assert.equal(omen.value,0)
  assert.ok(scene.fog.color.equals(mist))
})
