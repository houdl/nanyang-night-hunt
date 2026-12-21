import test from 'node:test'
import assert from 'node:assert/strict'
import { PerspectiveCamera, Raycaster, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { ALLEY, RULES, SKILLS as S, createDuoBattle, createAlleyBattle, inOil, inSkillArea } from '../src/game/combat.ts'
import { createBattleView } from '../src/scene/arena.js'
import { createSkillEffects } from '../src/scene/skillEffects.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { preloadStage } from '../src/scene/stageAssets.js'

await Promise.all([1,2].map(preloadStage))

function setup(t,alley=false,reduced=false) {
  const scene=new Scene(), camera=new PerspectiveCamera(52,16/9,.08,140)
  const outfit=appearance(defaultCharacter)
  const view=createBattleView(scene,camera,outfit,outfit,reduced,alley)
  const state=alley ? createAlleyBattle() : createDuoBattle()
  state.shades=[]
  const draw=()=>{
    view.update(state,0,1,1/60,'active')
    camera.updateMatrixWorld()
    scene.updateMatrixWorld()
  }
  t.after(()=>disposeModel(scene))
  return {state,view,draw,camera,get:name=>scene.getObjectByName(name)}
}

test('预警网格与战斗判定一致，包括空心环、扇形两边、三道油浪之间的安全区',()=>{
  const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0))
  const polar=(r,a)=>[r*Math.sin(a),r*Math.cos(a)]
  const radial=r=>[polar(r-.01,.74),polar(r+.01,.74)]
  const probes={
    slam:[[0,0],...radial(S.slamRadius)],
    blink:[[0,0],...radial(S.blinkRadius)],
    curse:[[0,0],...radial(S.curseInner),...radial(S.curseOuter)],
    claws:[[0,-2],[0,2],...radial(S.clawRange),...[-1,1].flatMap(sign=>
      [polar(3,sign*(S.clawHalf-.01)),polar(3,sign*(S.clawHalf+.01))])],
    spin:[[0,0],...radial(S.spinRadius)],
    jets:[-S.jetOffset,0,S.jetOffset].flatMap(x=>[
      [x,-.01],[x,.01],[x,S.jetLength-.01],[x,S.jetLength+.01],
      ...[-1,1].flatMap(sign=>[[x+sign*(S.jetWidth/2-.01),3],[x+sign*(S.jetWidth/2+.01),3]]),
    ]),
  }
  for(const alley of [true,false]) {
    const scene=new Scene()
    const update=createSkillEffects(scene,{key:'boss'},false,alley)
    for (const [skill,samples] of Object.entries(probes)) {
      if(alley!==['jets','spin'].includes(skill))continue
      const b={x:-3,z:-4,yaw:.81,targetX:-1,targetZ:2,skill,action:'windup',progress:.59}
      update(b)
      scene.updateMatrixWorld()
      const zone=scene.getObjectByName(skill)
      assert.ok(zone.visible && zone.parent.visible)
      for (const [u,v] of samples) {
        const point=skill==='slam' || skill==='blink'
        const x=(point?b.targetX:b.x)+Math.cos(b.yaw)*u+Math.sin(b.yaw)*v
        const z=(point?b.targetZ:b.z)+Math.cos(b.yaw)*v-Math.sin(b.yaw)*u
        ray.ray.origin.set(x,2,z)
        const visible=ray.intersectObject(zone,false).length>0
        assert.equal(visible,inSkillArea(b,{x,z}),[skill,u,v].join(' '))
      }
    }
    disposeModel(scene)
  }
})

test('正面金弧跟随小鬼朝向，双鬼分别抬臂，减弱动态时保留格挡生效提示',t=>{
  for(const reduced of [false,true]) {
    const {state,view,draw,get}=setup(t,false,reduced)
    const b=state.twin, guard=get('twinGuard')
    const raise=()=>guard.material.uniforms.raise.value
    Object.assign(b,{action:'guard',progress:.1,yaw:.76})
    draw()
    assert.ok(guard.visible && !get('bossGuard').visible && !get('twinWard').visible)
    const before=raise()
    b.progress=.3
    draw()
    assert.equal(before===raise(),reduced)
    assert.ok(raise()<1)
    b.progress=RULES.guardAt
    draw()
    assert.equal(raise(),1)
    const origin=new Vector3(b.x,.82,b.z)
    for(const dir of [-1,1])for(const offset of [-.01,.01]) {
      const angle=b.yaw+dir*(S.clawHalf+offset)
      const ray=new Raycaster(origin,new Vector3(Math.sin(angle),0,Math.cos(angle)))
      assert.equal(ray.intersectObject(guard).length>0,offset<0)
    }
    Object.assign(b,{action:'windup',skill:'claws',progress:0})
    view.event({type:'block',target:'boss',bossId:1,x:b.x,z:b.z},state,1)
    draw()
    assert.ok(!guard.visible && get('twinSkill').visible && get('impactShards').visible)
    if(!reduced)assert.equal(get('impactLight').color.getHex(),0xffdb81)
    b.action='guard'
    draw()
    view.reset()
    assert.ok(!guard.visible)
  }
})

test('闪现眼纹固定在落点，原地消散并在目标处现身，暗影护盾独立于队伍职业',t=>{
  const {state,view,draw,get}=setup(t)
  assert.equal(get('oilPools'),undefined)
  assert.equal(get('oilFeint'),undefined)
  const b=state.twin, zone=get('twinSkill'), ward=get('twinWard')
  Object.assign(b,{skill:'blink',action:'windup',targetX:2,targetZ:4,progress:.28,ward:1})
  draw()
  assert.ok(ward.visible && !get('bossWard').visible)
  assert.ok(!get('twinWarning').visible && zone.visible && zone.getObjectByName('blink').visible)
  const material=zone.getObjectByName('blink').material
  assert.equal(material.uniforms.outerRadius.value,S.blinkRadius)
  assert.equal(material.uniforms.release.value,-1)
  assert.deepEqual(zone.position.toArray(),[2,0,4])
  b.x+=1
  b.yaw+=.4
  b.progress=.91
  draw()
  assert.deepEqual(zone.position.toArray(),[2,0,4])
  const ribbon=zone.getObjectByName('ribbons').geometry.attributes.position
  const windup=ribbon.array.slice()
  Object.assign(b,{action:'pounce',x:2,z:4,progress:.05})
  view.event({type:'cast',skill:'blink',bossId:1,x:2,z:4},state,1)
  draw()
  assert.ok(get('impactRays').count>=24)
  assert.equal(material.uniforms.release.value,.05)
  assert.notDeepEqual(ribbon.array,windup)
  assert.ok(ribbon.array.every(Number.isFinite))
  b.action='recover'
  draw()
  assert.ok(!zone.visible)
  view.reset()
  view.event({type:'block',bossId:1,x:2,z:4,ability:'dart'},state,2)
  draw()
  assert.ok(get('impactRays').visible && ward.visible)
  assert.equal(get('impactLight').color.getHex(),0xbd74ff)
  b.ward=0
  draw()
  assert.ok(!ward.visible)
})

test('减速区与判定同心同径，按战斗时间消退，减弱动态时保留边界和计时',t=>{
  for (const reduced of [false,true]) {
    const {state,view,draw,get}=setup(t,true,reduced)
    const pools=get('oilPools'), trail=get('oilTrail')
    const ray=new Raycaster(new Vector3(),new Vector3(0,-1,0))
    assert.equal(pools.instanceMatrix.count,ALLEY.maxPools)
    assert.ok(trail.renderOrder<pools.renderOrder && pools.renderOrder<get('bossWarning').renderOrder)
    state.time=7
    state.alley.pools=[-5,0,5].map((x,i)=>({x,z:2,until:state.time+ALLEY.poolTime*(1-i/4)}))
    draw()
    assert.ok(pools.visible && pools.count===3)
    assert.equal(pools.material.uniforms.clock.value,reduced?0:1)
    for (const [i,pool] of state.alley.pools.entries()) {
      assert.equal(pools.geometry.attributes.flow.getX(i),1-i/4)
      for (const offset of [-.01,.01]) {
        const point={x:pool.x+ALLEY.poolRadius+offset,z:pool.z}
        ray.ray.origin.set(point.x,2,point.z)
        assert.equal(ray.intersectObject(pools,false).length>0,inOil(state,point))
      }
    }
    state.time=state.alley.pools[2].until
    draw()
    assert.equal(pools.count,2)
    assert.equal(pools.geometry.attributes.flow.getX(0),.5)
    const saved=state.alley.pools
    delete state.alley.pools
    draw()
    assert.ok(!pools.visible && pools.count===0)
    state.alley.pools=saved
    draw()
    assert.ok(pools.visible)
    view.reset()
    assert.ok(!pools.visible && pools.count===0)
  }
})

test('蓝影随去程同步滑行，只给本体画伤害预警，回程、受阻和重置时撤去虚影',t=>{
  const {state,view,draw,get}=setup(t,true)
  const b=state.boss, echo=get('oilFeint'), real=get('orangMinyak')
  const path={x:3,z:-4,targetX:3,targetZ:6}
  Object.assign(b,{x:0,z:-4,targetX:0,targetZ:6,yaw:0,action:'windup',skill:'rush',progress:.8,feint:path})
  draw()
  assert.ok(echo.visible)
  assert.deepEqual(echo.position.toArray(),[3,0,-4])
  assert.ok(!echo.getObjectByName('direction') && get('bossWarning').visible)
  const glass=echo.children.find(node=>node.isMesh)
  assert.ok(glass.material.transparent && glass.material.opacity<.5 && !glass.material.depthWrite)
  assert.equal(glass.geometry,real.getObjectByName('oil').geometry)
  for (const progress of [.2,.5,.9]) {
    Object.assign(b,{action:'pounce',progress,z:-4+10*progress})
    draw()
    assert.equal(echo.rotation.y,0)
    assert.deepEqual(echo.position.toArray(),[3,0,b.z])
    assert.deepEqual(get('bossWarning').position.toArray(),[0,0,b.z])
    const vertex=mesh=>mesh.localToWorld(mesh.getVertexPosition(3,new Vector3()))
    const delta=vertex(glass).sub(vertex(real.getObjectByName('oil')))
    assert.ok(delta.distanceTo(new Vector3(3,0,0))<1e-5)
  }
  for (const [action,skill] of [['windup','return'],['recover','rush'],['stunned','rush']]) {
    Object.assign(b,{action,skill})
    draw()
    assert.ok(!echo.visible)
  }
  b.action='windup'
  draw()
  assert.ok(echo.visible)
  view.reset()
  assert.ok(!echo.visible)
})

test('双鬼蓄力各自着色，跃砸落地才爆发，近身起跳不裁掉锁定标记',t=>{
  const {state,view,draw,get,camera}=setup(t)
  const {boss,twin,player}=state
  Object.assign(player,{x:0,z:0,targetBoss:0})
  Object.assign(boss,{x:0,z:-3,skill:'slam',action:'windup',targetX:0,targetZ:0,progress:.6})
  Object.assign(twin,{x:3,z:-2,skill:'curse',action:'windup',progress:.22})
  draw()
  const landing=get('bossSkill'), ring=get('twinSkill')
  assert.ok(landing.visible && ring.visible)
  assert.ok(!get('bossWarning').visible && !get('twinWarning').visible)
  assert.deepEqual(landing.position.toArray(),[0,0,0])
  assert.deepEqual(ring.position.toArray(),[3,0,-2])
  const effects=landing.getObjectByName('slam').material.uniforms
  assert.ok(!effects.tip.value.equals(ring.getObjectByName('curse').material.uniforms.tip.value))
  Object.assign(twin,{hp:0,action:'dead'})
  state.partner.hp=0
  Object.assign(boss,{action:'pounce',x:0,z:-1.5,progress:.5})
  view.reset()
  draw()
  assert.equal(effects.release.value,-1)
  assert.ok(!ring.visible && landing.visible)
  assert.ok(get('bossTarget').position.y>4)
  assert.ok(get('bossTarget').position.clone().project(camera).y<.9)
  Object.assign(boss,{action:'recover',x:0,z:0,progress:.1,duration:1.18})
  view.event({type:'cast',skill:'slam',target:'boss',bossId:0,x:0,z:0},state,1)
  draw()
  assert.ok(effects.release.value>0 && get('impactRays').visible)
  const position=landing.getObjectByName('ribbons').geometry.attributes.position
  assert.ok(position.array.every(Number.isFinite))
  const previous=position.array.slice()
  boss.progress=.23
  draw()
  assert.notDeepEqual(position.array,previous)
  boss.progress=.6
  draw()
  assert.ok(!landing.visible)
  Object.assign(boss,{action:'pounce',skill:'claws',progress:.28})
  draw()
  assert.ok(landing.visible && landing.getObjectByName('claws').visible)
  assert.ok(effects.release.value>0 && !get('bossWarning').visible)
  view.reset()
  assert.ok(!landing.visible && !ring.visible && !get('impactRays').visible)
})

test('油鬼仔范围技停用滑行预警，返冲全程显示双箭头且脚下阴影贴地',t=>{
  const {state,draw,get}=setup(t,true)
  assert.equal(get('bossGuard'),undefined)
  const b=state.boss, line=get('bossWarning'), area=get('bossSkill')
  const arrows=line.getObjectByName('direction')
  const color=()=>line.children[0].material.color.getHex()
  for(const skill of ['spin','jets']) {
    Object.assign(b,{skill,action:'pounce',progress:.45})
    draw()
    assert.ok(area.visible && area.getObjectByName(skill).visible && !line.visible)
    assert.ok(area.getObjectByName('ribbons').geometry.attributes.position.array.every(Number.isFinite))
  }
  Object.assign(b,{skill:'rush',action:'windup',progress:.1,targetX:0,targetZ:7})
  draw()
  assert.ok(line.visible && !area.visible)
  assert.equal(arrows.count,3)
  const early=color()
  b.progress=ALLEY.lockAt
  draw()
  const locked=color()
  assert.notEqual(early,locked)
  Object.assign(b,{skill:'return',progress:0})
  draw()
  const returning=color()
  assert.ok(returning!==locked && returning!==early)
  assert.equal(arrows.count,6)
  Object.assign(b,{action:'pounce',progress:.5})
  draw()
  assert.equal(color(),returning)
  const shadow=get('bossMark').children[0]
  assert.equal(shadow.material.uniforms.strength.value,1)
  assert.equal(shadow.scale.x,1)
})

test('减少动态效果时保留范围，取消扫动与立体飘带，共用的着色器只释放一次',()=>{
  const scene=new Scene()
  const update=createSkillEffects(scene,{key:'boss'},true,false)
  const group=scene.getObjectByName('bossSkill')
  const zone=group.getObjectByName('curse')
  const b={skill:'curse',x:1,z:2,yaw:.7,action:'windup',progress:.1}
  update(b)
  assert.equal(group.getObjectByName('ribbons'),undefined)
  assert.ok(group.visible && zone.visible)
  const charge=zone.material.uniforms.charge.value
  update({...b,progress:.91})
  assert.equal(zone.material.uniforms.charge.value,charge)
  let disposals=0
  zone.material.addEventListener('dispose',()=>disposals++)
  disposeModel(scene)
  assert.equal(disposals,1)
})
