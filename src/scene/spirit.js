import * as T from 'three'
import { createLandSpirit } from './landSpirit.js'
import { createMoonMoth } from './moonMoth.js'
import { contactShadow } from './surfaces.js'
import { afterglow, createPetMotion, detour, pulse } from './petMotion.js'
import { createPetEffects } from './petEffects.js'
import { PET_LIFE } from '../game/petSkills.ts'

const {sin,cos,PI}=Math
const {smoothstep,clamp}=T.MathUtils
const ink=0x10172b, navy=0x243453, silk=0xfff6d6, gold=0xffbd34

// 头、躯干、两翼和发光尾羽各一批。羽毛截面保留隆起的羽轴，镜头从上方俯视也能看见折光。
function createHornbill() {
  const color=0x22edac
  const plumage=new T.MeshStandardMaterial({vertexColors:true,flatShading:true,roughness:.65,side:T.DoubleSide})
  const stone=new T.Color()
  const solids=[0,1].map(level=>new T.IcosahedronGeometry(1,level))
  const positions=[], tints=[]
  function vertex(tint,x,y,z) {
    positions.push(x,y,z)
    stone.setHex(tint)
    tints.push(stone.r,stone.g,stone.b)
  }
  function ball(tint,x,y,z,w,h,d,level=0,angle=0) {
    const v=solids[level].attributes.position
    const c=cos(angle),s=sin(angle)
    for(let i=0;i<v.count;i++){
      const dx=v.getX(i)*w,dz=v.getZ(i)*d
      vertex(tint,x+c*dx+s*dz,y+v.getY(i)*h,z+c*dz-s*dx)
    }
  }
  function span(tint,from,to) {
    for(let i=0;i<from.length;i++) {
      const j=(i+1)%from.length
      for(const p of [from[i],from[j],to[j],to[j],to[i],from[i]])vertex(tint,...p)
    }
  }
  // 吻部沿 +Z 生长，上喙下弯，橘红色盔突在前端反向翘起。
  function bill(rows) {
    let last
    for(const [z,y,w,h,tint] of rows){
      const ring=Array.from({length:8},(_,i)=>[w*cos(i*PI/4),y+h*sin(i*PI/4),z])
      if(last)span(tint,last,ring)
      last=ring
    }
  }
  function vane(start,end,width,base,tip=base,band=.71) {
    const [x,y,z]=start, dx=end[0]-x,dy=end[1]-y,dz=end[2]-z
    const w=width/Math.hypot(dx,dz)
    function section(t,scale) {
      const a=x+dx*t,b=y+dy*t+.023*sin(t*PI),c=z+dz*t
      const u=dz*w*scale,v=-dx*w*scale
      return [[a+u,b,c+v],[a,b+.024*scale,c],[a-u,b,c-v],[a,b-.016*scale,c]]
    }
    const middle=section(band,.95)
    span(base,section(0,.46),middle)
    span(tip,middle,section(1,.08))
  }
  function mesh(name,material=plumage) {
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(tints,3))
    geometry.computeVertexNormals()
    positions.length=tints.length=0
    const part=new T.Mesh(geometry,material)
    part.name=name
    return part
  }
  ball(ink,0,.068,.014,.214,.209,.211,1)
  for(const side of [-1,1]){
    const eye=(tint,x,y,z,r,h,d)=>ball(tint,side*x,y,z,r,h,d,tint===gold ? 1 : 0,-side*.53)
    eye(0xf6891e,.166,.104,.113,.036,.088,.091)
    eye(gold,.183,.11,.123,.034,.071,.075)
    eye(0x150d21,.206,.114,.139,.018,.049,.05)
    ball(0xffffff,side*.22,.135,.153,.012,.016,.016)
    vane([side*.067,.206,.041],[side*.197,.334,-.451],.072,0x00a878,0x8effa6)
    vane([side*.092,.16,.043],[side*.18,.178,-.35],.041,0x007b72,0xffce59)
  }
  vane([0,.23,.071],[0,.409,-.544],.08,0x1ad39b,0xccff72)
  bill([[.115,.011,.127,.071],[.223,-.017,.117,.059,0xf59d33],
    [.396,-.024,.074,.034,0xe5801a],[.505,-.054,.009,.007,0x663122]])
  bill([[.116,.065,.132,.103],[.245,.058,.137,.079,0xffbc38],
    [.383,.044,.081,.058,0xffe27a],[.47,.014,.043,.039,0xffce47],[.52,-.051,.005,.006,0x572620]])
  bill([[-.031,.23,.049,.037],[.087,.219,.104,.094,0xf36c21],
    [.209,.193,.085,.092,0xff9b14],[.306,.21,.063,.067,0xff781b],
    [.381,.279,.04,.047,0xf65418],[.414,.36,.005,.007,0xce3318]])
  const head=mesh('hornbillHead')
  head.position.set(0,.131,.127)

  ball(ink,0,0,0,.195,.202,.286,1)
  ball(silk,0,-.093,.034,.162,.128,.216,1)
  ball(gold,0,.071,.124,.185,.051,.168,1)
  for(let i=-2;i<=2;i++){
    const end=[i*.088,-.22+.012*Math.abs(i),-.66+.051*Math.abs(i)]
    vane([i*.032,-.042,-.135],end,.07,i%2 ? navy : ink,silk,.59)
  }
  for(const s of [-1,1]) {
    ball(0xfbb145,s*.075,-.188,-.057,.038,.059,.04)
    ball(0xb16124,s*.075,-.215,-.09,.044,.028,.068)
  }
  const body=mesh('hornbillBody')

  ball(navy,.151,0,-.025,.233,.073,.174,1,.17)
  for(let i=0;i<7;i++){
    const x=.688-.051*i-.004*i*i
    vane([.155-.017*i,.009,.095-.042*i],[x,.012-.02*i,.096-.088*i],
      .07,i%2 ? ink : 0x1a2942,i<5 ? silk : 0xd8eaf3,.69+.018*i)
  }
  for(let i=0;i<5;i++){
    vane([.035,.032,.102-.054*i],[.428-i*.054,.051-.008*i,.078-.087*i],
      .064,ink,i%2 ? 0x385577 : navy)
  }
  const left=mesh('hornbillWingL')
  // 外侧长羽的振幅滞后于肩部，内侧短羽始终贴住翼根。
  const geometry=left.geometry
  const points=geometry.attributes.position
  const flex=new T.BufferAttribute(new Float32Array(points.count*3),3)
  for(let i=0;i<points.count;i++) {
    const weight=smoothstep(points.getX(i),.16,.714)
    flex.setXYZ(i,0,.199*weight,-.061*weight)
  }
  geometry.morphTargetsRelative=true
  geometry.morphAttributes.position=[flex]
  left.updateMorphTargets()
  left.position.set(.116,.042,0)
  const right=left.clone()
  right.name='hornbillWingR'
  right.position.x=-left.position.x
  right.scale.x=-1
  vane([0,-.044,-.208],[0,-.221,-.846],.044,color,silk)
  for(const s of [-1,1])for(const z of [-.53,-.64]){
    vane([0,-.135,z],[s*.164,-.26,z-.159],.044,color,silk)
  }
  ball(color,0,.034,.294,.055,.077,.042)
  const plume=mesh('spiritPlume',new T.MeshStandardMaterial({
    flatShading:true,vertexColors:true,emissive:color,emissiveIntensity:.84,side:T.DoubleSide,
  }))
  body.add(head,left,right,plume)
  for(const solid of solids)solid.dispose()
  const model=new T.Group()
  model.name='hornbill'
  model.add(body)
  function animate(time,reduced,speed,dive,attack) {
    const t=reduced ? 0 : time
    const phase=15*t+.38*sin(4*t)
    const beat=reduced ? .31 : sin(phase)
    const a=attack?.progress ?? 0,move=attack?.move
    const fold=move==='dive' ? pulse(a,.43,.19) : 0
    const peck=move==='dive' ? pulse(a,.5,.09) : 0
    const flap=move==='feathers' ? pulse(a,.23,.064)+pulse(a,.35,.064)+pulse(a,.47,.064) : 0
    const sweep=move==='gale' ? pulse(a,.56,.17) : 0
    const spread=.18+.79*beat*(1-fold)-.54*fold-.49*flap-.86*sweep
    body.position.y=reduced ? 0 : .081*sin(t*3.1)-.027*beat
    body.rotation.set(.061+.45*dive-.067*beat+.08*speed+.72*fold-.33*flap+.45*sweep,
      0,move==='gale' ? .57*sin((a-.56)*16)*sweep : 0)
    head.rotation.set(-.049+.16*dive+.036*sin(3.5*t)+.39*peck,
      attack ? 0 : .21*sin(1.84*t),.051*sin(t*2.34))
    left.rotation.set(.096,.16-.13*beat+1.02*fold-.3*flap,spread,'YZX')
    right.rotation.set(.096,-left.rotation.y,-spread,'YZX')
    left.morphTargetInfluences[0]=right.morphTargetInfluences[0]=reduced ? 0 : -cos(phase)
    plume.material.emissiveIntensity=.84+.17*sin(t*4)+.35*dive+1.1*(flap+peck+sweep)
  }
  return {model,animate}
}

// 仅营地的地面灵宠需要侧台。顶面、底座和两道金线在同一个旋转体里绘制。
function perch() {
  const base=0x182f39,top=0x31504e,trim=0xe7b765
  const rings=[
    [.72,-.27,base],[.78,-.22,base],[.78,-.16,base],[.78,-.151,trim],
    [.78,-.133,trim],[.78,-.126,base],[.76,-.024,base],[.733,0,top],
    [.687,0,top],[.684,0,trim],[.659,0,trim],[.657,0,top],[0,0,top],
  ]
  const shape=new T.LatheGeometry(rings.map(([r,y])=>new T.Vector2(r,y)),32)
  const colors=new T.BufferAttribute(new Float32Array(shape.attributes.position.count*3),3)
  const tint=new T.Color()
  for(let i=0;i<colors.count;i++){
    tint.setHex(rings[i%rings.length][2])
    colors.setXYZ(i,tint.r,tint.g,tint.b)
  }
  shape.setAttribute('color',colors)
  const step=new T.Mesh(shape,new T.MeshStandardMaterial({vertexColors:true,flatShading:true}))
  step.name='spiritPerch'
  return step
}

// 图鉴与战斗复用模型和动画，图鉴无需创建跟随状态与营地展台。
export function createSpiritModel(job) {
  if(job==='bomoh')return createMoonMoth()
  if(job==='ranger')return createHornbill()
  return createLandSpirit(job)
}

export function createSpirit(job='pendekar',partner=false,allyJob,alley=false) {
  const actor=new T.Group()
  actor.name=partner ? 'partnerSpirit' : 'spirit'
  actor.visible=false
  const moth=job==='bomoh',land=!moth && job!=='ranger'
  const {model,animate}=createSpiritModel(job)
  actor.add(model)
  const motion=createPetMotion(land)
  const effects=createPetEffects(actor,job,allyJob)
  const shade=land && contactShadow(1.63,.035)
  if(shade)actor.add(shade)
  const home=new T.Vector3(),launch=new T.Vector3(),axis=new T.Vector3()
  const before=new T.Vector3(),bend=new T.Vector3()
  const relative=new T.Vector3(),inverse=new T.Quaternion()
  const offset=partner ? 2.37 : 0
  let side=partner ? 1 : -1,fetching=false,returning=1,lastProgress=0,stand,attackId
  function reset() {
    actor.visible=false
    model.scale.setScalar(1)
    model.rotation.set(0,0,0)
    effects.reset()
    attackId=undefined
    side=partner ? 1 : -1
    fetching=false
    returning=1
    lastProgress=0
  }
  function update(p,ally,camera,time,dt,reduced=false,battleTime=time) {
    if(!p?.hp){reset();return}
    if(stand)stand.visible=false
    const clock=time+offset
    // 镜头侧向是随行的横轴，画面边缘留出一只翅膀的宽度，并避免在阈值附近反复换边。
    axis.set(1,0,0).applyQuaternion(camera.quaternion)
    relative.set(p.x,land ? .26 : 1.44,p.z).sub(camera.position)
      .applyQuaternion(inverse.copy(camera.quaternion).invert())
    const ndc=relative.x*camera.projectionMatrix.elements[0]/Math.max(.1,-relative.z)
    const separation=ally?.hp ? (p.x-ally.x)*axis.x+(p.z-ally.z)*axis.z : 0
    if(Math.abs(ndc)>.68)side=-Math.sign(ndc)
    else if(Math.abs(ndc)<.53 && Math.abs(separation)>.58)side=Math.sign(separation)
    const narrow=camera.aspect<.85
    const fresh=!actor.visible
    actor.visible=true
    actor.scale.setScalar((narrow ? .43 : .54)*clamp(-relative.z/6,.61,1))
    const life=p.petLife
    const resting=life?.action==='down',evading=life?.action==='evade',retreating=life?.action==='retreat'
    const busy=resting || evading || retreating
    const target=busy ? null : p.petTarget
    const attack=busy || target ? undefined : p.petAttack
    if(life)home.set(life.x,land ? 0 : resting ? .39 : 1.44,life.z)
    else if(alley && battleTime===0){
      // 等待首个输入时还没有模拟坐标，按固定出生点左右分开，避开拉绳柱。
      home.set(p.x+Math.sign(p.x)*PET_LIFE.homeX,land ? 0 : 1.44,p.z+PET_LIFE.alleyZ)
    }else {
      // 开场镜头与没有灵宠坐标的旧快照按镜头构图待命。
      const roam=reduced ? 0 : smoothstep(time,1.2,2.3)
      const margin=(.84-ndc*side)*Math.max(.1,-relative.z)/camera.projectionMatrix.elements[0]
      const width=side*Math.min((narrow ? 1.08 : 1.38)+roam*.22*sin(clock*1.88),Math.max(.73,margin))
      const back=(land ? -.15 : .05)+roam*.46*sin(clock*1.53)
      home.set(p.x+width*axis.x-back*axis.z,land ? 0 : 1.44,p.z+width*axis.z+back*axis.x)
    }
    const pos=actor.position
    before.copy(pos)
    let dive=0,facing=0
    if(busy){
      // 撤退和侧闪打断未结束的拾球与进攻，不再沿旧轨迹返航。
      fetching=false
      attackId=undefined
      returning=1
      lastProgress=0
      pos.copy(home)
      dive=resting ? 1 : evading ? .53 : .32
    }else if(target){
      attackId=undefined
      const t=clamp(target.progress,0,1)
      if(!fetching || t<lastProgress){
        launch.copy(fresh ? home : pos)
        if(land)detour(launch,target,p,bend)
      }
      fetching=true
      lastProgress=t
      dive=smoothstep(t,.4,1)
      const f=smoothstep(t,0,1)
      pos.set(target.x,land ? 0 : .84,target.z).lerp(launch,1-f)
      if(land)pos.addScaledVector(bend,sin(PI*f))
      else if(!reduced)pos.y+=.27*sin(PI*t)
    }else if(attack) {
      if(attackId!==attack.id)motion.begin(fresh ? home : pos,p,attack)
      fetching=false
      attackId=attack.id
      lastProgress=0
      returning=1
      facing=motion.place(pos,attack,p,home,reduced)
    }else{
      if(fetching || attackId!==undefined){
        // 完整出击已自行返航。拾球与中途取消才需要另起一条回程弧线。
        returning=fetching || pos.distanceToSquared(home)>.25 ? 0 : 1
        attackId=undefined
        launch.copy(pos)
        fetching=false
        if(land && !life)detour(launch,home,p,bend)
      }
      returning=Math.min(1,returning+dt/.42)
      dive=smoothstep(lastProgress,.4,1)*(1-smoothstep(returning,0,.67))
      if(life){
        // 模拟已给出返程路线，拾球后只补飞行高度。
        pos.copy(home)
        if(!land && returning<1)pos.y=T.MathUtils.lerp(launch.y,home.y,smoothstep(returning,0,1))
      }else if(fresh)pos.copy(home)
      else if(returning<1) {
        const f=smoothstep(returning,0,1)
        pos.lerpVectors(launch,home,f)
        if(land)pos.addScaledVector(bend,sin(PI*f))
        else if(!reduced)pos.y+=.17*sin(PI*returning)
      }else pos.lerp(home,1-Math.exp(-dt*(land ? 10 : 14)))
    }
    const dx=pos.x-before.x,dz=pos.z-before.z
    const speed=fresh || !dt ? 0 : Math.min(1,Math.hypot(dx,dz)/(5.3*dt))
    const cameraYaw=Math.atan2(-axis.z,axis.x)
    let yaw=land ? p.yaw+side*.49 : cameraYaw+(moth ? PI+side*.29 : -side*1.95)
    if(target)yaw=Math.atan2(target.x-launch.x,target.z-launch.z)
    if(attack && attack.progress<.75)yaw=facing
    else if((land || attack || busy) && speed>.17)yaw=Math.atan2(dx,dz)
    const delta=yaw-actor.rotation.y
    actor.rotation.y+=Math.atan2(sin(delta),cos(delta))*(fresh ? 1 : 1-Math.exp(-dt*(attack ? 24 : 16)))
    if(shade) {
      shade.position.y=.035-pos.y/actor.scale.y
      shade.material.uniforms.strength.value=1/(1+pos.y*2.5)
    }
    const still=reduced || resting
    const hit=still ? 0 : afterglow(battleTime,life?.hitAt,.32)
    const waking=still ? 0 : afterglow(battleTime,life?.revivedAt,.48)
    const spread=resting ? .78 : 1+.12*hit-.22*waking
    model.scale.set(spread,resting ? .57 : 1-.23*hit-.43*waking,spread)
    model.rotation.x=-.22*hit
    model.rotation.z=still ? 0 : evading ? side*.25 : moth ? .096*sin(clock*2.03) : 0
    if(moth)model.position.y=still ? 0 : .11*sin(clock*3.67)
    animate(clock,still,speed,dive,still ? undefined : attack)
    effects.update(attack,battleTime,reduced,life,ally)
  }
  function preview(time,reduced,halfWidth) {
    reset()
    actor.visible=true
    const scale=clamp((halfWidth-3.3)*.22+.61,.61,.93)
    if(land){
      shade.position.y=.035
      shade.material.uniforms.strength.value=1
      if(!stand){stand=perch(); actor.add(stand)}
      stand.visible=true
      const size=halfWidth<3 ? .70 : Math.min(.84,scale-.04)
      actor.scale.setScalar(size)
      actor.position.set(-clamp(.46*halfWidth-.79*size-.04,1.08,1.32),.035,.49)
      actor.rotation.y=.64
    }else{
      // 月蛾正面展开双翼，犀鸟偏转露出盔突与眼睛。左边给职业列表留出空间。
      const size=moth ? scale*.87 : scale
      actor.scale.setScalar(size)
      actor.position.set(-clamp(.46*halfWidth-.88*size-.042,halfWidth<3 ? 1.22 : 1.11,1.47),2.19,.11)
      actor.rotation.y=moth ? .29 : 1.03
      if(moth)model.position.y=reduced ? 0 : .096*sin(time*3.67)
    }
    animate(time,reduced,0,0)
  }
  return {actor,update,reset,preview}
}
