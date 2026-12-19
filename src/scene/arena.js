import * as T from 'three'
import { createMarket } from './market.js'
import { createFighters, createShade } from './fighters.js'
import { enchantments, openingCamera, openingPose, INTRO } from './opening.js'
import { RULES } from '../game/combat.ts'

const { sin, cos, max, min, PI } = Math
const gold = 0xffdb81, jade = 0x68ffec, red = 0xff573f
const flat = (color, opacity=1) => new T.MeshBasicMaterial({
  color, opacity, side:T.DoubleSide, transparent:true, depthWrite:false, fog:false,
})
function floor(group, geometry, color, y, opacity) {
  const mesh = new T.Mesh(geometry,flat(color,opacity))
  mesh.rotation.x = -PI/2
  mesh.position.y = y
  group.add(mesh)
  return mesh
}

// 预警的中心线与两端半圆共同覆盖战斗判定使用的整条路线。
function warning(scene,w=RULES.pounceWidth) {
  const group = new T.Group()
  scene.add(group)
  const body = floor(group,new T.PlaneGeometry(w,1),red,.025,.42)
  const edges = [-1,1].map(side => {
    const rail = floor(group,new T.PlaneGeometry(.063,1),0xff9470,.028)
    rail.position.x = side*w/2
    return rail
  })
  const ends = [0,PI].map(angle => floor(group,new T.CircleGeometry(w/2,24,angle,PI),red,.024,.46))
  const arrow = new T.Shape([[0,-.39],[.6,.13],[.6,.31],[0,-.08],[-.6,.31],[-.6,.13]].map(([x,y])=>new T.Vector2(x,y)))
  const marks = [0,1,2].map(()=>floor(group,new T.ShapeGeometry(arrow),0xffe1ab,.032))
  return b => {
    group.visible = b?.action === 'windup' || b?.action === 'pounce'
    if (!group.visible) return
    const dx=b.targetX-b.x, dz=b.targetZ-b.z, length=Math.hypot(dx,dz)
    group.position.set(b.x,0,b.z)
    group.rotation.y=Math.atan2(dx,dz)
    for (const part of [body,...edges]) {
      part.scale.y=length
      part.position.z=length/2
    }
    ends[1].position.z=length
    for(const part of [body,...ends]) part.material.opacity = b.action==='pounce' ? .78 : .33+.35*b.progress
    marks.forEach((mark,i)=>{
      mark.position.z=(i+b.progress)*length/3
      mark.visible=length > 1.1*i
    })
  }
}

function shadeActors(scene) {
  const slots = Array.from({length:3},()=>{
    const {actor,update} = createShade()
    const ring = floor(scene, new T.RingGeometry(.46,.51,32),jade,.034,.8)
    const predict = warning(scene,RULES.shadeWidth)
    scene.add(actor)
    return {actor,update,ring,predict}
  })
  return (state,time,pose) => {
    slots.forEach(({actor,update,ring,predict},id)=>{
      const shade=state.shades.find(s=>s.id===id)
      const t=pose ? T.MathUtils.smoothstep(pose.split,id*.075,.85+id*.075) : 1
      actor.visible=ring.visible=!!shade && t>0
      predict(shade)
      if(!actor.visible)return
      const x=T.MathUtils.lerp(state.boss.x,shade.x,t)
      const z=T.MathUtils.lerp(state.boss.z,shade.z,t)
      actor.position.set(x,1.3*sin(t*PI)+.045*(1+sin(time*4+id)),z)
      actor.rotation.y=shade.yaw+(1-t)*PI*2
      actor.scale.setScalar(.76*t)
      ring.position.set(x,.028,z)
      ring.scale.setScalar(t)
      update(shade,time)
    })
  }
}

function effects(scene) {
  const telegraph = warning(scene)
  const playerMark = new T.Group(), bossMark = new T.Group()
  const halos = [playerMark,bossMark].map(group => {
    floor(group,new T.CircleGeometry(.69,32),0x040d17,.017,.57)
    scene.add(group)
    return floor(group,new T.RingGeometry(.67,.715,44),group===playerMark ? jade : red,.04,.9)
  })
  const strike = floor(playerMark,new T.RingGeometry(1.21,1.43,30,1,-2.76,2.45),gold,.91)
  const ward = new T.Mesh(new T.IcosahedronGeometry(1.23,1),flat(jade,.25))
  ward.position.y=1.08
  playerMark.add(ward)
  const glow = floor(playerMark,new T.RingGeometry(.81,.91,40),jade,.06)
  const rage = floor(bossMark,new T.RingGeometry(.79,.87,32),red,.06)
  const stun = floor(bossMark,new T.RingGeometry(.32,.38,16,1,0,5.3),gold,1.89)
  const orb = new T.Group()
  scene.add(orb)
  const core = new T.Mesh(new T.OctahedronGeometry(.34),flat(jade))
  const beam = new T.Mesh(new T.CylinderGeometry(.056,.17,1.9,8),flat(jade,.48))
  beam.position.y=.95
  orb.add(core,beam)
  floor(orb,new T.RingGeometry(.54,.61,32),jade,.095)
  const sparks = new T.InstancedMesh(new T.OctahedronGeometry(.065),flat(0xffffff),48)
  sparks.frustumCulled=false
  sparks.count=0
  scene.add(sparks)
  const dummy=new T.Object3D()
  const bursts=[]
  function burst(actor, color) {
    bursts.push({x:actor.x, z:actor.z, age:0, color:new T.Color(color)})
    if (bursts.length>4) bursts.shift()
  }
  function update({player:p,boss:b,orb:ball}, time, dt, pose) {
    for (const halo of halos) halo.visible=!pose || pose.split>.85
    bossMark.visible=!pose || pose.descent>=.4
    telegraph(b)
    playerMark.position.set(p.x,0,p.z)
    playerMark.rotation.y=p.yaw
    bossMark.position.set(b.x,0,b.z)
    rage.visible=b.enraged && b.hp>0
    stun.visible=b.action==='stunned'
    bossMark.rotation.y=time*6
    ward.visible=p.action==='guard'
    glow.visible=p.action==='dash'||p.action==='dodge'
    glow.scale.setScalar(1+p.progress)
    strike.visible=['attack','counter','dash'].includes(p.action) && p.progress>=.16 && p.progress<.81
    strike.material.opacity=max(0,1-Math.abs(.39-p.progress)*2.3)
    strike.rotation.z=(p.combo===2?1:-1)*(p.progress-.42)*3.3
    strike.scale.setScalar(p.action==='counter'?1.45:1)
    orb.visible=!!ball
    if(ball){
      orb.position.set(ball.x,0,ball.z)
      core.position.y=.79+sin(time*5)*.13
      core.rotation.y=time*3
    }
    sparks.count=0
    for(let j=bursts.length-1;j>=0;j--){
      const fx=bursts[j]
      fx.age+=dt/.39
      if(fx.age>=1){bursts.splice(j,1);continue}
      for(let i=0;i<12;i++){
        const a=i*2.4,t=fx.age
        dummy.position.set(fx.x+sin(a)*t*1.55,1+t*(1+i%5)-t*t*2.3,fx.z+cos(a)*t*1.55)
        dummy.scale.set(1-t,(1-t)*2.6,1-t)
        dummy.rotation.z=a
        dummy.updateMatrix()
        sparks.setMatrixAt(sparks.count,dummy.matrix)
        sparks.setColorAt(sparks.count++,fx.color)
      }
    }
    sparks.instanceMatrix.needsUpdate=true
    if (sparks.instanceColor) sparks.instanceColor.needsUpdate=true
  }
  return {burst,update,reset(){bursts.length=0}}
}

export function createArena(canvas, appearance) {
  const renderer = new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(52,1,.08,140)
  const market = createMarket(scene)
  const team = createFighters(appearance)
  const fx = effects(scene)
  const renderShades = shadeActors(scene)
  const magic = enchantments(scene,team)
  let previousTime=0
  const clip = new T.Plane()
  renderer.localClippingEnabled=true
  market.props.material.clippingPlanes=[clip]
  scene.add(team.hero,team.toyol)
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w||!h)return
    camera.aspect=w/h
    if (camera.aspect<.85) camera.setViewOffset(w,h,0,.06*h,w,h)
    else camera.clearViewOffset()
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(min(devicePixelRatio,1.6,Math.sqrt(2600000/(w*h))))
    renderer.setSize(w,h,false)
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  const center=new T.Vector3(), projected=new T.Vector3()
  let distance=0, pitch=0
  function frame(p,b,yaw,dt,formation) {
    const c=cos(yaw),s=sin(yaw)
    const halfX=(p.x-b.x)/2,halfZ=(p.z-b.z)/2
    const separation=Math.hypot(halfX,halfZ)
    const depth=Math.abs(halfX*s+halfZ*c)
    const side=Math.abs(halfX*c-halfZ*s)
    const close=max(0,1-separation/3.4)
    const ease=distance===0 ? 1 : 1-Math.exp(-dt*9)
    // 近战时抬高俯角，避免两人沿镜头方向重叠。横向拉开时按视场角缩放。
    pitch=T.MathUtils.lerp(pitch,.407+close*.26+(formation ? .078 : 0),ease)
    const target=(camera.aspect<.85?1.23:1)*max(6.2+1.52*separation,depth*cos(pitch)+(side+1.2)/(.39*camera.aspect),
      depth*cos(pitch)+(1.13*cos(pitch)+depth*sin(pitch))/.328)
    distance=max(target*.92,T.MathUtils.lerp(distance,target,ease))
    center.x=T.MathUtils.lerp(center.x,(b.x+p.x)*.5,ease)
    center.y=T.MathUtils.lerp(center.y,1.5-close*.38-(formation ? .18 : 0),ease)
    center.z=T.MathUtils.lerp(center.z,(b.z+p.z)*.5,ease)
    const back=distance*cos(pitch)
    camera.position.set(center.x+s*back,center.y+distance*sin(pitch),center.z+c*back)
    camera.lookAt(center)
    // 镜头越过场边时，裁掉前景中会挡住视线的屋顶、树木与摊位。
    clip.normal.set(-s,0,-c)
    clip.constant=max(p.x*s+p.z*c,b.x*s+b.z*c)+1.65
  }
  function draw(state,yaw,time,dt,phase) {
    const {player:p,boss:b}=state
    const intro=phase==='intro'
    const pose=intro ? openingPose(time) : null
    team.hero.position.set(p.x,0,p.z)
    team.hero.rotation.y=p.yaw
    team.toyol.visible=!intro || time>=INTRO.arrival
    team.toyol.position.set(b.x,pose?.altitude ?? 0,b.z)
    team.toyol.rotation.y=b.yaw
    const idle=phase==='ready' || state.shades.length>0
    const hero=pose ? {...p,action:'draw',progress:pose.draw} : p
    const boss=pose ? {...b,action:'arrival',progress:pose.descent} : idle ? {...b,action:'idle'} : b
    team.update(hero,boss,time)
    frame(p,b,yaw,dt,state.shades.length>0)
    if (pose) {
      openingCamera(camera,center,time,pose)
      if(time>=INTRO.sword && time<INTRO.arrival) clip.constant=70
      if(time>=INTRO.landing && previousTime<INTRO.landing) fx.burst(b,jade)
      if(time>=INTRO.slash && previousTime<INTRO.slash) fx.burst(p,gold)
    }
    previousTime=time
    renderShades(state,time,pose)
    fx.update(state,time,dt,pose)
    magic.update(state,time,intro,pose)
    market.update(time,camera,pose?.omen ?? (state.shades.length ? .26 : 0))
    renderer.render(scene,camera)
  }
  function project({x,z},height){
    projected.set(x,height,z).project(camera)
    return [(projected.x+1)*.5*canvas.clientWidth,(1-projected.y)*.5*canvas.clientHeight]
  }
  function event({type,target,x=0,z=0},state,time){
    if(type==='shatter')fx.burst({x,z},jade)
    if(type==='break')magic.breakAt(state.player,time)
    if(type==='hit')fx.burst(state[target],target==='player'?red:gold)
    if(type==='pickup'||type==='guard')fx.burst(state.player,jade)
  }
  function dispose(){
    observer.disconnect()
    const resources=new Set()
    scene.traverse(obj=>{
      if(obj.geometry)resources.add(obj.geometry)
      if(obj.material)resources.add(obj.material)
      if(obj.isInstancedMesh)resources.add(obj)
    })
    resources.forEach(resource=>resource.dispose())
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return {draw,project,event,dispose,reset(){distance=previousTime=0;fx.reset();magic.reset()}}
}
