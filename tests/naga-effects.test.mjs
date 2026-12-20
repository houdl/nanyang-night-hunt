import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Plane, Scene, Vector3 } from 'three'
import { ARENA_RADIUS,createLakeBattle,LAKE,lakeDanger } from '../src/game/combat.ts'
import { trackDragonCast } from '../src/game/lake.ts'
import { createNaga } from '../src/scene/naga.js'
import { lakeCamera } from '../src/scene/chini.js'
import { disposeModel } from '../src/scene/surfaces.js'

function fixture(t,reduced=false) {
  const root=new Scene(),state=createLakeBattle('ranger','bomoh')
  const model=createNaga(root,reduced)
  model.actor.position.set(state.boss.x,0,state.boss.z)
  const get=id=>root.getObjectByName(id)
  const draw=time=>model.update(state.boss,time,state,null)
  draw(0)
  t.after(()=>disposeModel(root))
  return {get,draw,state}
}

test('焚湖龙息按判定扇面横扫，箭头随扫角收短，火柱一直连到场边',t=>{
  const {get,draw,state:s}=fixture(t)
  const flame=get('nagaFlame'),core=get('nagaFireball'),lamp=get('nagaFireLight')
  const cone=get('nagaBreathCone'),u=flame.material.uniforms,w=cone.material.uniforms
  const {boss:b,lake:h}=s
  for(const sweep of [-2.55,2.55]){
    Object.assign(h,{move:'breath',origin:{x:b.x,z:b.z},startYaw:-sweep*.45,sweep})
    Object.assign(b,{action:'windup',progress:.78})
    trackDragonCast(s,ARENA_RADIUS)
    draw(1)
    assert.ok(core.visible && lamp.intensity>0 && !flame.visible && cone.visible)
    assert.equal(w.sweep.value,sweep)
    assert.equal(cone.rotation.y,h.startYaw)
    const initial=core.position.clone()
    for(const progress of [.02,.44,.99]){
      Object.assign(b,{action:'pounce',progress})
      trackDragonCast(s,ARENA_RADIUS)
      draw(1+progress*2.6)
      assert.ok(flame.visible && u.power.value>.5)
      assert.ok(core.position.distanceTo(initial)>.12)
      assert.ok(core.position.equals(u.start.value))
      assert.deepEqual(u.end.value.toArray(),[b.targetX,.52,b.targetZ])
      assert.equal(cone.position.x,h.origin.x)
      assert.equal(cone.position.z,h.origin.z)
      assert.equal(cone.rotation.y,b.yaw)
      assert.equal(w.breathHalf.value,LAKE.breathHalf)
      assert.equal(w.sweep.value,sweep*(1-progress))
      const len=Math.hypot(b.x-b.targetX,b.z-b.targetZ)
      assert.equal(u.width.value,len*Math.tan(w.breathHalf.value))
      for(const sign of [-1,1]){
        const a=cone.rotation.y+w.breathHalf.value+sign*.002
        assert.equal(lakeDanger(s,{x:b.x+Math.sin(a),z:b.z+Math.cos(a)}),sign<0)
      }
    }
  }
  s.partner.x=4.5
  s.player.z=-1.3
  draw(4)
  assert.equal(u.hunters.value[0].z,s.player.z)
  assert.equal(u.hunters.value[1].x,s.partner.x)
  h.success=true
  draw(4.1)
  assert.ok(!flame.visible && !core.visible && !cone.visible && lamp.intensity===0)
  assert.ok(!get('nagaRays').visible)
})

test('转阶段碎片和双人合击各自只播放一次，再战清空特效',t=>{
  const {get,draw,state:s}=fixture(t)
  s.lake.phase='hunt'
  draw(4)
  s.lake.phase='dive'
  draw(4.2)
  const shards=get('nagaShards')
  assert.ok(shards.visible && shards.count>0)
  draw(5.1)
  assert.ok(!shards.visible)
  s.lake.phase='finish'
  s.lake.ready[1]=true
  draw(9)
  assert.ok(!get('nagaSeal0').visible && get('nagaSeal1').visible)
  assert.ok(get('nagaSeal1').scale.x<1.2 && !get('nagaRays').visible)
  s.lake.ready[0]=true
  s.lake.combined=true
  s.status='won'
  s.boss.hp=0
  draw(10)
  draw(10.48)
  assert.ok(get('nagaSeal0').visible && get('nagaImpact').visible)
  assert.equal(get('nagaSpirit0').userData.kind,'ranger')
  assert.equal(get('nagaSpirit1').userData.kind,'bomoh')
  assert.ok(get('nagaSpirit0').visible && get('nagaSpirit1').visible)
  assert.ok(shards.visible && shards.count<=shards.instanceMatrix.count)
  assert.ok(get('nagaRays').count<get('nagaRays').instanceMatrix.count)
  draw(11.79)
  assert.ok(get('nagaLotus').visible && get('nagaPearl').visible)
  assert.ok(get('nagaLotus').instanceMatrix.array.every(Number.isFinite))
  Object.assign(s,createLakeBattle())
  draw(0)
  for(const id of ['nagaSpirit0','nagaSpirit1','nagaSeal0','nagaSeal1','nagaSeal2','nagaImpact','nagaShards','nagaLotus','nagaPearl','nagaRays']){
    assert.ok(!get(id).visible,id)
  }
})

test('减少动态效果时保留法印分工，省去碎鳞、退场光点和莲花',t=>{
  const {get,draw,state:s}=fixture(t,true)
  s.lake.phase='finish'
  s.lake.ready=[true,true]
  s.lake.combined=true
  s.status='won'
  s.boss.hp=0
  draw(3)
  assert.ok(get('nagaSeal0').visible)
  for(const time of [3.52,4.62]){
    draw(time)
    for(const id of ['nagaShards','nagaLotus','nagaPearl','nagaSeal2'])assert.ok(!get(id).visible)
  }
})

test('终结镜头对准龙首，再退回全景，横竖屏均可见',()=>{
  const s=createLakeBattle(),b=s.boss
  const camera=new PerspectiveCamera(52,16/9,.08,140)
  for(const aspect of [16/9,9/19]){
    camera.aspect=aspect
    camera.updateProjectionMatrix()
    let reach
    for(const age of [0,.42,.83,1.87]){
      const d=lakeCamera(camera,new Vector3(),new Plane(),s,1.2,1/60,0,'ending',age)
      if(age===.42)reach=d
      if(age===1.87)assert.ok(d>reach)
      camera.updateMatrixWorld()
      const center=new Vector3(b.x,age<1?3.13:1.7,b.z).project(camera)
      assert.ok(Math.abs(center.x)<.6 && Math.abs(center.y)<.73)
    }
  }
})
