import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from 'three'
import { createLakeBattle,LAKE,lakeDanger } from '../src/game/combat.ts'
import { waveZ } from '../src/game/lake.ts'
import { nagaEffects } from '../src/scene/nagaEffects.js'
import { disposeModel } from '../src/scene/surfaces.js'

function fixture(t,reduced=false) {
  const state=createLakeBattle(),root=new Group(),head=new Group()
  const {boss:b,lake:h}=state
  head.position.set(b.x,3.5,b.z)
  root.add(head)
  Object.assign(h,{origin:{x:b.x,z:b.z},gapX:2.6,sweep:2.55})
  Object.assign(b,{targetX:-3.6,targetZ:1})
  Object.assign(state.player,{x:-2,z:2})
  Object.assign(state.partner,{x:2,z:2})
  const update=nagaEffects(root,head,reduced)
  const find=name=>root.getObjectByName(name)
  const rays=find('nagaRays')
  const draw=(move,action,progress,time=3,pose)=>{
    h.move=move
    Object.assign(b,{action,progress})
    update(state,time,pose)
    return rays.instanceMatrix.array.slice(0,rays.count*16)
  }
  t.after(()=>disposeModel(root))
  return {draw,state,root,find,rays,b,h}
}

test('滔天巨浪从场外升起，两翼之间没有跨过缺口的三角形，地面提示追随判定和碎岸',t=>{
  const {draw,state,find,b,h}=fixture(t)
  const wall=find('nagaTide'),spray=find('nagaTideSpray'),lane=find('nagaTideLane')
  const u=lane.material.uniforms
  const {index,attributes}=wall.geometry
  assert.ok(index.count/3<10000 && spray.geometry.attributes.position.count<900)
  for(let i=0;i<index.count;i+=3){
    const side=j=>attributes.position.getX(index.getX(i+j))
    assert.equal(side(0),side(1))
    assert.equal(side(1),side(2))
  }
  h.broken=[4,8]
  h.radius=8.7
  for(const gapX of [-2.6,2.6]){
    h.gapX=gapX
    draw('wave','windup',.73)
    assert.ok(wall.visible && spray.visible && lane.visible)
    assert.ok(u.power.value>0 && u.power.value<1)
    assert.equal(wall.position.z,waveZ(b))
    assert.equal(u.radius.value,h.radius)
    assert.equal(u.broken.value[4],1)
    assert.equal(u.broken.value[5],0)
    for(const p of [0,.2,.49,.83,1]){
      draw('wave','pounce',p)
      assert.equal(wall.position.x,gapX)
      assert.equal(wall.position.z,waveZ(b))
      assert.ok(spray.position.equals(wall.position))
      assert.equal(u.gapX.value,gapX)
      assert.equal(u.gapHalf.value,LAKE.gapHalf)
      assert.equal(u.waveHalf.value,LAKE.waveHalf)
      assert.equal(u.waveZ.value,wall.position.z)
      const x=gapX+u.gapHalf.value,z=u.waveZ.value+u.waveHalf.value
      assert.equal(lakeDanger(state,{x:x-.01,z:z-.01}),false)
      assert.equal(lakeDanger(state,{x:x+.01,z:z-.01}),true)
      assert.equal(lakeDanger(state,{x:x+.01,z:z+.01}),false)
    }
  }
  h.broken=[]
  draw('wave','windup',.3)
  assert.ok(u.broken.value.every(v=>!v))
})

test('雷链连接两人，箭头背离对方。拉断只放碎光，失败时两处落雷',t=>{
  const {draw,state,h,find,rays}=fixture(t)
  const p=state.player,q=state.partner
  const left=find('nagaChain0'),right=find('nagaChain1')
  draw('storm','windup',.28)
  assert.ok(rays.visible && left.visible && right.visible)
  const u=left.material.uniforms
  assert.equal(u.progress.value,.28)
  assert.equal(u.tension.value,4/LAKE.linkDistance)
  assert.ok(Math.sin(left.rotation.y)<0 && Math.sin(right.rotation.y)>0)
  q.x=p.x+LAKE.linkDistance-.01
  draw('storm','windup',.95)
  assert.equal(right.position.x,q.x)
  assert.equal(u.progress.value,.95)
  assert.ok(u.tension.value>.99)
  q.x=p.x+LAKE.linkDistance
  draw('storm','windup',.95)
  assert.ok(!rays.visible && !left.visible && !right.visible)
  h.success=true
  // 矩阵的第 2 列为光束方向，第 4 列为中心位置。
  const snap=draw('storm','pounce',.27)
  assert.ok(snap.length>0)
  assert.ok(snap.every((v,i)=>i%16!==13 || v<4))
  h.success=false
  q.x=1
  const hit=draw('storm','pounce',.27)
  assert.ok(!left.visible && !right.visible)
  for(const player of [p,q]){
    assert.ok(hit.some((v,i)=>i%16===13 && v>7 && Math.abs(hit[i-1]-player.x)<1.8))
  }
  q.hp=0
  delete h.success
  draw('storm','windup',.66)
  assert.ok(!left.visible && !right.visible && !rays.visible)
})

test('深渊漩涡区分牵引范围和伤害内圈，持续到收招前一帧',t=>{
  const {draw,state,b,find,rays}=fixture(t)
  const pool=find('nagaVortex'),curls=find('nagaVortexCrest')
  const u=pool.material.uniforms
  draw('vortex','windup',.3)
  assert.equal(u.vortexRadius.value,LAKE.vortexRadius)
  assert.equal(u.pullRadius.value,LAKE.pullRadius)
  assert.equal(u.release.value,0)
  assert.ok(u.charge.value>0 && u.charge.value<1)
  const start=pool.position.clone()
  state.player.x+=3
  draw('vortex','pounce',.999)
  assert.ok(pool.visible && curls.visible && rays.visible)
  assert.equal(pool.position.x,b.targetX)
  assert.equal(pool.position.z,b.targetZ)
  assert.ok(pool.position.equals(start) && curls.position.equals(start))
  assert.equal(u.charge.value,1)
  assert.equal(u.release.value,1)
  assert.ok(!lakeDanger(state,{x:b.targetX+u.pullRadius.value-.1,z:b.targetZ}))
  assert.ok(lakeDanger(state,{x:b.targetX+u.vortexRadius.value-.1,z:b.targetZ}))
})

test('最终狂暴四招互斥，收招、入场和结算清空，低动态模式保留移动判定且冻结纹样',t=>{
  for(const reduced of [false,true]){
    const {state,root,draw,find,rays}=fixture(t,reduced)
    Object.assign(state.lake,{phase:'finish',ready:[true,false]})
    const marks={wave:'nagaTideLane',breath:'nagaBreathCone',storm:'nagaChain0',vortex:'nagaVortex'}
    const initial=root.children.length
    for(const [move,name] of Object.entries(marks)){
      for(const action of ['windup','pounce']){
        for(const p of [0,.19,.57,.83,1]){
          const matrix=draw(move,action,p)
          assert.equal(root.children.length,initial)
          assert.ok(rays.count<rays.instanceMatrix.count)
          assert.ok(matrix.every(Number.isFinite))
          assert.ok(rays.instanceColor?.array.every(Number.isFinite)??!rays.visible)
          for(const id of Object.values(marks)){
            assert.equal(find(id).visible,id===name && (move!=='storm'||action==='windup'))
          }
          if(reduced){
            assert.deepEqual(draw(move,action,p,17),matrix)
            assert.equal(find(name).material.uniforms.clock.value,0)
            assert.ok(!find('nagaTideSpray').visible && !find('nagaVortexCrest').visible)
          }
        }
      }
    }
    for(const [action,pose,status] of [['recover',null,'playing'],['pounce',{},'playing'],['windup',null,'won']]){
      state.status=status
      assert.equal(draw('vortex',action,.4,3,pose).length,0)
      for(const id of [...Object.values(marks),'nagaRays','nagaTide','nagaFlame','nagaVortexCrest']){
        assert.ok(!find(id).visible,id)
      }
    }
  }
})
