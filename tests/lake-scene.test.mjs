import test from 'node:test'
import assert from 'node:assert/strict'
import { Line3,Matrix4,PerspectiveCamera,Scene,Triangle,Vector3 } from 'three'
import { appearance,defaultCharacter } from '../src/game/character.ts'
import { createLakeBattle,LAKE,allyInput,stepBattle,stepDuoBattle } from '../src/game/combat.ts'
import { coilRadius,trackDragonCast } from '../src/game/lake.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { createBattleView } from '../src/scene/arena.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { INTRO } from '../src/scene/opening.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await preloadStage(4)

function setup(t,reduced=false,solo=false) {
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const look=appearance(defaultCharacter)
  const view=createBattleView(scene,camera,look,solo?undefined:look,reduced,false,0,false,true)
  const state=solo?createLakeBattle('pendekar',null):createLakeBattle()
  function draw(time,phase='active',yaw=0){
    view.update(state,yaw,time,1/60,phase)
    scene.updateMatrixWorld()
    camera.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  return {state,camera,view,draw,get:name=>scene.getObjectByName(name)}
}

// 从渲染缓冲读取真正画出来的刀光和闪光，避免只测数值上已扣血。
function contact(get,trail='swordTrail') {
  const points=get(trail).geometry.attributes.position
  const blade=new Line3(new Vector3().fromBufferAttribute(points,0),new Vector3().fromBufferAttribute(points,1))
  const m=new Matrix4()
  get('impactRays').getMatrixAt(0,m)
  const hit=new Vector3().setFromMatrixPosition(m)
  const jaw=get('nagaJaw').children[0],tri=new Triangle(),near=new Vector3()
  const local=jaw.worldToLocal(hit.clone())
  const positions=jaw.geometry.attributes.position
  let gap=Infinity
  for(let i=0;i<positions.count;i+=3) {
    tri.setFromAttributeAndIndices(positions,i,i+1,i+2)
    gap=Math.min(gap,tri.closestPointToPoint(local,near).distanceTo(local))
  }
  return {hit,gap,miss:blade.closestPointToPoint(hit,true,near).distanceTo(hit)}
}

test('剑客在追击停止距离及射程边缘连斩，三刀的火花均贴着刀光和龙颚',t=>{
  const {state:s,view,draw,get}=setup(t,false,true)
  for(const [dx,dz] of [[0,2.2],[0,2.45],[2.45,0],[-2.2,0],[0,-2.2],[0,1.25],[0,2.46]]){
    view.reset()
    Object.assign(s,createLakeBattle('pendekar',null))
    Object.assign(s.boss,{action:'recover',duration:4})
    Object.assign(s.player,{x:s.boss.x+dx,z:s.boss.z+dz})
    const hits=[]
    for(let i=1;i<=80 && hits.length<3;i++){
      stepBattle(s,{attack:true,x:0,z:0,counter:false,dash:false,dodge:false},1/60)
      for(const e of s.events)view.event(e,s,i/60)
      draw(i/60)
      if(!s.events.some(e=>e.type==='hit' && e.impact))continue
      const {gap,miss}=contact(get)
      hits.push(s.player.combo)
      assert.ok(gap<.08 && miss<.20,JSON.stringify({dx,dz,hits,gap,miss}))
    }
    const distance=Math.hypot(dx,dz)
    assert.deepEqual(hits,distance<=2.45?[1,2,3]:[])
    if(distance>2.45)assert.equal(get('impactRays').visible,false)
  }
})

test('队友持剑与本机踏影使用各自的命中姿势，重试不保留待画的火花',t=>{
  const {state:s,view,draw,get}=setup(t)
  const hit={type:'hit',target:'boss',impact:'heavy',amount:24}
  for(const seat of [0,1]){
    view.reset()
    const [p,other]=seat?[s.partner,s.player]:[s.player,s.partner]
    Object.assign(other,{x:4,z:4,action:'idle'})
    Object.assign(p,{x:0,z:s.boss.z+(seat?2.2:1.25),yaw:Math.PI,action:seat?'attack':'dash',combo:3,progress:.49})
    const before=structuredClone(s)
    view.event({...hit,seat},s,1)
    draw(1)
    const {gap,miss}=contact(get,seat?'partnerTrail':'swordTrail')
    assert.ok(gap<.08 && miss<.22,JSON.stringify({seat,gap,miss}))
    assert.deepEqual(s,before)
    const tilt=get('nagaSkull').rotation.x
    draw(1.044)
    assert.ok(get('nagaSkull').rotation.x<tilt-.1)
    view.event({...hit,seat},s,2)
    view.reset()
    draw(0)
    assert.equal(get('impactRays').visible,false)
  }
})

test('盘龙和灭世的剑击打在逆鳞及地面龙珠投影，不能飞到远处的龙头',t=>{
  const {state:s,view,draw,get}=setup(t,false,true)
  for(const [move,name] of [['coil','nagaWeakScale'],['doom','nagaProjection']]){
    Object.assign(s.lake,{move,phase:'rage',goal:100,meter:12,coilAngle:1.3})
    Object.assign(s.boss,{action:'windup',progress:.57})
    trackDragonCast(s,11)
    Object.assign(s.player,{x:s.boss.x,z:s.boss.z+1.7,yaw:Math.PI,action:'attack',combo:1,progress:.4})
    view.event({type:'hit',target:'boss',impact:'light',amount:10},s,1)
    draw(1)
    assert.ok(contact(get).hit.distanceTo(get(name).position)<1e-5)
  }
})

test('巨龙从湖底登场，颈背、下颌与龙须独立动画。固定批次数，特效和圆台高度分离',t=>{
  const {draw,get}=setup(t)
  draw(INTRO.arrival,'intro')
  const head=get('nagaSkull'),spine=get('nagaSpine'),jaw=get('nagaJaw')
  assert.ok(head.position.y<0 && head.position.z<-9)
  assert.equal(get('nagaScale0'),undefined)
  const previous=spine.instanceMatrix.array.slice()
  const angle=jaw.rotation.x
  draw(INTRO.landing+.55,'intro')
  assert.ok(head.position.y>2)
  assert.notEqual(angle,jaw.rotation.x)
  assert.ok(previous.some((x,i)=>x!==spine.instanceMatrix.array[i]))
  assert.equal(head.getObjectsByProperty('name','nagaWhisker').length,2)
  draw(INTRO.end,'ready')
  assert.equal(get('dragonShield'),undefined)
  assert.equal(get('bossToyol'),undefined)
  assert.equal(get('penanggal'),undefined)
  assert.ok(get('chiniWater').position.y<0)
  const stone=get('lotusCourt').geometry
  stone.computeBoundingBox()
  assert.ok(stone.boundingBox.max.y<.01)
  let triangles=0,calls=0
  get('naga').traverse(node=>{
    if(!node.geometry)return
    const geo=node.geometry
    for(const attr of Object.values(geo.attributes))assert.ok(attr.array.every(Number.isFinite))
    triangles+=(geo.index??geo.attributes.position).count/3*(node.isInstancedMesh?node.count:1)
    calls++
  })
  assert.ok(calls<=12,calls)
  assert.ok(triangles<31000)
})

test('分身与真身共用龙首模型，换席位仍只有真身有倒影，识破后两道假影消散',t=>{
  const {draw,get,state:s}=setup(t)
  const b=s.boss,h=s.lake
  Object.assign(b,{x:5.2,z:-1.5,action:'windup',progress:.8,targetX:2,targetZ:1})
  Object.assign(h,{phase:'dive',shades:[{x:-5.2,z:-1.5},{x:0,z:-2.4}],move:'mirror'})
  const real=get('nagaSkull'),reflection=get('nagaReflection'),pool=get('nagaMirrorPool')
  for(const seat of [0,1]) {
    fromMySeat(s,seat)
    draw(seat+.4)
    assert.ok(!get('nagaSpine').visible)
    for(const [i,point] of h.shades.entries()){
      const shade=get('nagaShade'+i)
      assert.ok(shade.visible)
      assert.equal(shade.position.x,point.x)
      assert.equal(shade.position.z,point.z)
      assert.equal(shade.position.y,real.position.y)
      assert.equal(shade.children[0].geometry,real.children[0].geometry)
      assert.deepEqual(shade.scale,real.scale)
      assert.ok(shade.rotation.equals(real.rotation))
    }
    assert.ok(pool.visible && reflection.visible)
    assert.equal(reflection.geometry,real.children[0].geometry)
    assert.equal(reflection.position.x,b.x)
    assert.equal(reflection.position.z,b.z)
    assert.equal(pool.material.uniforms.reach.value,LAKE.mirrorReach)
  }
  Object.assign(b,{action:'pounce',progress:.26})
  h.success=true
  draw(2)
  assert.ok(get('nagaShade0').visible && !reflection.visible && !pool.visible)
  assert.ok(get('nagaShade0').scale.x<real.scale.x)
  b.progress=.95
  draw(2.53)
  assert.ok(!get('nagaShade0').visible && !get('nagaShade1').visible)
  assert.ok(get('nagaSpine').visible)
})

test('弱鳞和龙珠投影显示真实伤害进度，打断保留最后半径并释放碎光，收招后清空',t=>{
  const {draw,get,state}=setup(t)
  const b=state.boss,h=state.lake
  const ring=get('nagaCoil'),scale=get('nagaWeakScale'),orb=get('nagaDoomPearl')
  const echo=get('nagaProjection'),shards=get('nagaPearlShards'),shock=get('nagaShock')
  for(const move of ['coil','doom']){
    const coil=move==='coil'
    Object.assign(h,{move,phase:'rage',goal:coil?86:120,meter:0,coilAngle:2.1})
    Object.assign(b,{action:'windup',progress:.03,x:1.7,z:-.8})
    trackDragonCast(state,11)
    draw(.1)
    const initial=orb.scale.x
    b.progress=.56
    h.meter=h.goal/2
    trackDragonCast(state,11)
    draw(2.8)
    assert.equal(ring.visible,coil)
    assert.equal(scale.visible,coil)
    assert.equal(orb.visible,!coil)
    assert.equal(echo.visible,!coil)
    const mark=coil?scale:echo
    assert.equal(mark.position.x,b.x)
    assert.equal(mark.position.z,b.z)
    assert.equal(mark.material.uniforms.meter.value,.5)
    const radius=coilRadius(state)
    if(coil)assert.equal(ring.material.uniforms.radius.value,radius)
    else assert.ok(orb.scale.x>initial && orb.position.y>echo.position.y)
    Object.assign(b,{action:'pounce',progress:.37})
    h.success=true
    draw(3.1)
    assert.ok(shards.visible && shock.visible)
    assert.equal(shock.material.uniforms.success.value,1)
    if(coil)assert.ok(Math.abs(ring.material.uniforms.radius.value-radius)<.001)
    b.action='recover'
    delete h.move
    delete h.success
    draw(3.7)
    for(const mesh of [ring,scale,orb,echo,shards,shock])assert.ok(!mesh.visible)
  }
})

test('减少动态效果时仍显示真实倒影、收束边界与投影，省去碎鳞和飞溅',t=>{
  const {draw,get,state:s}=setup(t,true)
  Object.assign(s.boss,{action:'windup',progress:.4})
  Object.assign(s.lake,{move:'mirror',shades:[{x:-5,z:-1},{x:5,z:-1}]})
  draw(1)
  assert.ok(get('nagaReflection').visible)
  Object.assign(s.lake,{move:'coil',coilAngle:.65})
  trackDragonCast(s,11)
  draw(2)
  assert.ok(get('nagaCoil').visible && get('nagaWeakScale').visible)
  assert.equal(get('nagaCoil').material.uniforms.clock.value,0)
  s.lake.move='doom'
  draw(3)
  assert.ok(get('nagaProjection').visible)
  s.boss.action='pounce'
  draw(4)
  assert.ok(!get('nagaPearlShards').visible && !get('chiniSpray').visible)
})

test('横竖屏转镜后，两名猎人、龙首在视锥内',t=>{
  const {state,view,camera,draw}=setup(t,true)
  Object.assign(state.player,{x:9,z:-3})
  Object.assign(state.partner,{x:-3,z:-9})
  for(const aspect of [16/9,9/19]){
    camera.aspect=aspect
    if(aspect<.85)camera.setViewOffset(aspect,1,0,.06,aspect,1)
    camera.updateProjectionMatrix()
    for(let i=0;i<16;i++){
      view.reset()
      draw(12,'active',i*Math.PI/8)
      for(const obj of [state.player,state.partner,state.boss]){
        for(const y of [0,obj===state.boss?5.5:2.66]){
          const p=new Vector3(obj.x,y,obj.z).project(camera)
          assert.ok(Math.abs(p.x)<1 && Math.abs(p.y)<1 && Math.abs(p.z)<1)
        }
      }
    }
  }
})

test('最后一成血仍按战斗视角施法，等待合击时不向真身连线',t=>{
  const {state:s,view,camera,draw,get}=setup(t)
  const {boss:b,lake:h}=s
  Object.assign(b,{action:'windup',progress:.6,enraged:true,hp:220})
  Object.assign(h,{phase:'rage',move:'wave',gapX:-2.6})
  draw(2)
  const eye=camera.position.clone(),head=get('nagaSkull').position.clone()
  view.reset()
  Object.assign(h,{phase:'finish',ready:[true,false]})
  draw(2)
  assert.ok(camera.position.distanceTo(eye)<1e-6)
  assert.ok(get('nagaSkull').position.distanceTo(head)<1e-6)
  assert.ok(get('nagaTide').visible && get('nagaTideLane').visible)
  assert.ok(get('nagaSeal0').visible && !get('nagaSeal1').visible)
  Object.assign(h,{move:'mirror',shades:[{x:-5.2,z:-1.5},{x:5.2,z:-1.5}]})
  Object.assign(b,{x:0,z:-2.4})
  draw(3)
  assert.ok(get('nagaReflection').visible && get('nagaShade0').visible)
  assert.ok(!get('nagaRays').visible && !get('nagaTide').visible)
})

test('一人已响应时仍可普通击杀，巨龙短暂沉落，镜头和灵宠不进入合击演出',t=>{
  const {state:s,view,camera,draw,get}=setup(t)
  Object.assign(s.lake,{phase:'finish',cycle:4,ready:[false,true]})
  Object.assign(s.boss,{hp:1,enraged:true,action:'recover',progress:0,duration:1})
  Object.assign(s.player,{x:s.boss.x,z:s.boss.z+1.9})
  const idle={x:0,z:0,attack:false,counter:false,dash:false,dodge:false}
  draw(0)
  assert.ok(get('nagaSeal1').visible)
  for(let i=1;i<=40 && s.status==='playing';i++){
    stepDuoBattle(s,[{...idle,attack:true},idle],1/60)
    for(const event of s.events)view.event(event,s,i/60)
    draw(i/60)
  }
  assert.equal(s.status,'won')
  assert.ok(!s.lake.combined)
  assert.ok(!s.events.some(event=>event.type==='finish'))
  const eye=camera.position.clone()
  for(const elapsed of [.42,.81,1.79]){
    draw(s.time+elapsed,'settled')
    assert.ok(camera.position.distanceTo(eye)<.25)
    for(const id of ['nagaSpirit0','nagaSpirit1','nagaSeal0','nagaSeal1','nagaRays','nagaLotus','nagaImpact','nagaPearl']){
      assert.ok(!get(id)?.visible,id)
    }
  }
  assert.ok(get('naga').scale.x<.2)
})

test('整场联手追击、终结合击、巨龙退场与再战复位',t=>{
  const {state,view,get,draw}=setup(t)
  let n=0
  while(state.status==='playing'&&n++<7200){
    const first=allyInput(state,0)
    if(state.lake.phase==='finish')first.interact=true
    stepDuoBattle(state,[first,allyInput(state,1)],1/60)
    for(const e of state.events)view.event(e,state,n/60)
    if(n%7===0)draw(n/60)
  }
  assert.equal(state.status,'won')
  assert.equal(state.lake.combined,true)
  draw(n/60,'ending')
  draw(n/60+.42,'ending')
  assert.ok(get('nagaRays').count>=63)
  draw(n/60+1.83,'ending')
  assert.ok(get('naga').scale.x<.2)
  view.reset()
  Object.assign(state,createLakeBattle())
  draw(0,'ready')
  assert.equal(get('naga').scale.x,1)
  assert.ok(get('nagaSpine').visible)
  assert.ok(!get('nagaSpirit0').visible)
  assert.equal(get('dragonShield'),undefined)
})
