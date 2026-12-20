import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera,Plane,Scene,Vector3 } from 'three'
import { createChini,lakeCamera } from '../src/scene/chini.js'
import { ARENA_RADIUS,createLakeBattle,LAKE } from '../src/game/combat.ts'
import { lakeSector } from '../src/game/lake.ts'
import { disposeModel } from '../src/scene/surfaces.js'

function setup(t,reduced=false) {
  const scene=new Scene()
  const lake=createChini(scene,reduced)
  const state=createLakeBattle()
  const get=name=>scene.getObjectByName(name)
  const wave=get('chiniBreaker'),spray=get('chiniSpray'),shadow=get('chiniUndertow')
  const floor=get('lotusCourt')
  t.after(()=>disposeModel(scene))
  return {get,state,wave,spray,shadow,floor,water:get('chiniWater'),rain:get('chiniRain'),
    uniforms:wave.material.uniforms,ground:floor.material.uniforms,
    draw:(time,pose=null)=>lake.update(time,null,0,null,state,pose)}
}

test('潜龙影先于双层浪峰出现，破水冲击随后消散',t=>{
  const {draw,wave,spray,shadow,uniforms}=setup(t)
  draw(2,{descent:0})
  assert.ok(shadow.visible && !wave.visible)
  draw(3.9,{descent:.34})
  assert.ok(wave.visible && spray.visible)
  assert.ok(uniforms.eruption.value>0 && uniforms.eruption.value<1)
  assert.ok(wave.geometry.index.count/3<14000)
  assert.ok(spray.geometry.attributes.position.count<=1600)
  assert.deepEqual(uniforms.origin.value.toArray(),[0,-14.7])
  for(const mesh of [wave,spray]){
    assert.equal(mesh.material.uniforms,uniforms)
    for(const a of Object.values(mesh.geometry.attributes))assert.ok(a.array.every(Number.isFinite))
  }
  draw(5.4,{descent:1})
  assert.ok(!shadow.visible && !spray.visible && !wave.visible)
  draw(7)
  assert.ok(!wave.visible)
})

test('龙魂、龙鳞和灭世从判定位置破水，快照中途接入和暂停时保持浪峰进度',t=>{
  const {draw,wave,spray,shadow,state,uniforms}=setup(t)
  for(const [i,move] of ['mirror','coil','doom'].entries()){
    state.time=10*i+1
    state.lake.move=move
    Object.assign(state.boss,{x:i+1,z:-3,action:'windup',progress:.6,targetX:4-i,targetZ:-2})
    draw(state.time)
    assert.ok(!shadow.visible && !spray.visible && !wave.visible)
    state.time+=.72
    Object.assign(state.boss,{action:'pounce',duration:.8,progress:.27})
    draw(state.time)
    assert.ok(wave.visible && spray.visible && !shadow.visible)
    assert.deepEqual(uniforms.origin.value.toArray(),[i+1,-3])
    const power=uniforms.power.value
    state.lake.success=true
    draw(state.time+8)
    assert.equal(uniforms.eruption.value,.27)
    assert.ok(uniforms.power.value<power)
    delete state.lake.success
    state.boss.action='recover'
    state.time+=.84
    draw(state.time)
    assert.ok(!wave.visible && !spray.visible)
  }
})

test('挣脱雷链、打断龙珠可避开落雷的强闪光',t=>{
  const {draw,ground,state}=setup(t)
  for(const move of ['storm','doom']){
    Object.assign(state.lake,{move,phase:'rage',success:false})
    Object.assign(state.boss,{action:'pounce',progress:.08})
    draw(2.2)
    assert.ok(ground.flash.value>.6)
    state.lake.success=true
    draw(.44/.81) // 狂暴背景闪电恰在峰值，也不应被误读成命中。
    assert.equal(ground.flash.value,0)
  }
})

test('地板外缘与战斗扇区一一对应，预裂、崩塌、重连、再战使用相同地形',t=>{
  const {draw,state,floor,ground}=setup(t)
  const {position,chip}=floor.geometry.attributes
  const seen=new Set()
  for(let i=0;i<position.count;i+=3){
    const sector=chip.getX(i)
    if(sector<0 || position.getY(i)+position.getY(i+1)+position.getY(i+2)<0)continue
    const p=new Vector3()
    for(let j=i;j<i+3;j++)p.add(new Vector3().fromBufferAttribute(position,j))
    assert.equal(lakeSector(p),sector)
    seen.add(sector)
  }
  assert.equal(seen.size,LAKE.sectors)
  state.lake.broken=[0,4]
  state.lake.cracking=9
  draw(state.time=6)
  assert.equal(ground.cracking.value,9)
  assert.equal(ground.falls.value[0],1)
  assert.equal(ground.falls.value[4],1)
  state.lake.broken.push(9)
  delete state.lake.cracking
  draw(state.time=7)
  assert.equal(ground.cracking.value,-1)
  draw(state.time=7.4)
  assert.ok(ground.falls.value[9]>0 && ground.falls.value[9]<1)
  draw(state.time=8)
  assert.equal(ground.falls.value[9],1)
  Object.assign(state,createLakeBattle())
  draw(0)
  assert.ok(ground.falls.value.every(v=>v===0))
})

test('湖岸与睡莲分批绘制，倒影仅采样渔灯，花叶随水位涨落',t=>{
  const {draw,get,water,state}=setup(t)
  const shore=get('chiniShore'),lotus=get('chiniLotus')
  assert.ok(shore.isMesh && shore.geometry.attributes.position.count/3<22000)
  assert.equal(lotus.children.length,3)
  for(const mesh of [shore,...lotus.children]){
    for(const attr of Object.values(mesh.geometry.attributes))assert.ok(attr.array.every(Number.isFinite))
  }
  const lamps=water.material.uniforms.lamps.value
  assert.equal(lamps.length,7*3)
  assert.ok(lamps.every(Number.isFinite))
  const level=get('chiniBlossoms').material.uniforms.level
  draw(0)
  const start=level.value
  assert.equal(start,water.position.y)
  Object.assign(state.lake,{phase:'rage',radius:LAKE.minRadius})
  draw(4)
  assert.ok(level.value>start)
  assert.equal(level.value,water.position.y)
  state.status='won'
  draw(5)
  draw(7)
  assert.equal(level.value,water.position.y)
  assert.ok(level.value<-.7)
})

test('狂暴时水位上升并同步危险半径，胜利后雨停，再战恢复',t=>{
  const {draw,state,ground,water,rain}=setup(t)
  draw(0)
  const start=water.position.y
  assert.equal(ground.radius.value,ARENA_RADIUS)
  assert.ok(!rain.visible)
  state.lake.phase='dive'
  draw(1)
  assert.ok(rain.visible)
  state.lake.phase='rage'
  state.lake.radius=LAKE.minRadius
  draw(3)
  assert.ok(water.position.y>start && water.position.y<0)
  assert.equal(ground.radius.value,LAKE.minRadius)
  assert.equal(ground.rage.value,1)
  state.status='won'
  draw(5)
  draw(7)
  assert.equal(ground.clear.value,1)
  assert.equal(ground.rage.value,0)
  assert.equal(ground.radius.value,ARENA_RADIUS)
  assert.ok(water.position.y<-.7)
  assert.ok(!rain.visible)
  Object.assign(state,createLakeBattle())
  draw(0)
  assert.equal(ground.clear.value,0)
  assert.equal(ground.rage.value,0)
  assert.ok(!rain.visible)
})

test('降动态模式不显示飞溅、雨丝和闪电，崩塌即时呈现',t=>{
  const {draw,wave,spray,rain,ground,state}=setup(t,true)
  draw(3.9,{descent:.5})
  assert.ok(!wave.visible && !spray.visible && !rain.visible)
  state.lake.broken.push(3)
  Object.assign(state.boss,{action:'pounce',progress:.5})
  state.lake.move='storm'
  draw(7)
  assert.equal(ground.falls.value[3],1)
  assert.equal(ground.clock.value,0)
  assert.equal(ground.flash.value,0)
})

test('灭世时转镜，龙角、猎人与投影仍在横竖屏视锥内',()=>{
  const state=createLakeBattle()
  Object.assign(state.player,{x:9,z:-3})
  Object.assign(state.partner,{x:-3,z:-9})
  Object.assign(state.boss,{x:3,z:4.5,action:'windup',progress:.67,targetX:-4,targetZ:3})
  state.lake.move='doom'
  for(const aspect of [16/9,9/19]){
    const camera=new PerspectiveCamera(52,aspect,.08,140)
    if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
    for(let i=0;i<16;i++){
      lakeCamera(camera,new Vector3(),new Plane(),state,i*Math.PI/8,.016,0,'active')
      camera.updateMatrixWorld()
      for(const obj of [state.player,state.partner,state.boss]){
        for(const y of [0,obj===state.boss?10.84:2.66]){
          const p=new Vector3(obj.x,y,obj.z).project(camera)
          assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1)
        }
      }
    }
  }
})

test('三种真身席位都取同一镜头，横竖屏转到侧面也能看到三颗龙首',()=>{
  const state=createLakeBattle()
  const heads=[{x:-5.2,z:-1.5},{x:0,z:-2.4},{x:5.2,z:-1.5}]
  Object.assign(state.boss,{action:'windup',progress:.37})
  for(const aspect of [16/9,9/19]){
    const camera=new PerspectiveCamera(52,aspect,.08,140)
    if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
    for(let i=0;i<16;i++){
      let previous
      for(const point of heads){
        Object.assign(state.boss,point)
        Object.assign(state.lake,{move:'mirror',shades:heads.filter(candidate=>candidate!==point)})
        lakeCamera(camera,new Vector3(),new Plane(),state,i*Math.PI/8,.016,0,'active')
        camera.updateMatrixWorld()
        if(previous)assert.ok(camera.position.distanceTo(previous)<.0001)
        previous=camera.position.clone()
        for(const {x,z} of heads){
          for(const y of [0,5.78])for(const offset of [-1.92,1.92]){
            const p=new Vector3(x+offset,y,z).project(camera)
            assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1)
          }
        }
      }
    }
  }
})
