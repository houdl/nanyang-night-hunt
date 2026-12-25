import * as T from 'three'
import { arenaViewport } from './arenaViewport.js'
import { indexScenery } from './indexScenery.js'
import { stageAssets } from './stageAssets.js'
import { createSwordsman } from './hunter.js'
import { enchantments, openingCamera, openingPose, INTRO } from './opening.js'
import { contactShadow, disposeModel, groundRing, guardArc, guardShield } from './surfaces.js'
import { createImpacts } from './impacts.js'
import { bossReaction, breaksGuard, strikeMotion } from './strikeMotion.js'
import { createSpirit } from './spirit.js'
import { petFor } from '../game/petPlans.ts'
import { createProfessionEffects, spellColor } from './professionEffects.js'
import { AID } from '../game/aid.ts'
import { ALLEY, RULES, SKILLS, isAreaSkill, isMinyak } from '../game/combat.ts'

const { sin, cos, max, min, PI } = Math
const gold = 0xffdb81, jade = 0x68ffec, red = 0xff573f
const shadowColor = 0xbd74ff
// 首关双鬼的槽位序号对应战斗状态中的 targetBoss 和事件 bossId。
const twins = [
  { key:'boss', orb:'orb', variant:'gold', tint:0xffbd4a, danger:red, edge:0xff9470 },
  { key:'twin', orb:'twinOrb', variant:'violet', tint:0xcf95ff, danger:0xd02cff, edge:0xff9bfb },
]
const single = { key:'boss', orb:'orb', variant:'gold', tint:red, dropTint:jade, danger:red, edge:0xff9470 }
const support = twins.map(style=>({...style,tint:0x67dfff,dropTint:style.tint}))
const survivorStyle = {...twins[0],key:'twin',orb:'twinOrb'}
const flat = (color, opacity=1) => new T.MeshBasicMaterial({
  color, opacity, side:T.DoubleSide, transparent:true, depthWrite:false, fog:false,
})
function floor(group, geometry, color, y, opacity) {
  const mesh = new T.Mesh(geometry,flat(color,opacity))
  // 平面没有需要排序的前后两层，让双面预警只绘制一次。立体光柱仍保留双遍。
  mesh.material.forceSinglePass=true
  mesh.rotation.x = -PI/2
  mesh.position.y = y
  group.add(mesh)
  return mesh
}

// 预警的中心线与两端半圆共同覆盖战斗判定使用的整条路线。
function warning(scene,w=RULES.pounceWidth,oil=false,style,reduced=false) {
  const group = new T.Group()
  if(style)group.name=style.key+'Warning'
  const { danger, edge }=style ?? single
  scene.add(group)
  const body = floor(group,new T.PlaneGeometry(w,1),danger,.025,.42)
  const edges = [-1,1].map(side => {
    const rail = floor(group,new T.PlaneGeometry(.063,1),edge,.028)
    rail.position.x = side*w/2
    return rail
  })
  const ends = [0,PI].map(angle => floor(group,new T.CircleGeometry(w/2,24,angle,PI),danger,.024,.46))
  const arrow = new T.Shape([[0,-.39],[.6,.13],[.6,.31],[0,-.08],[-.6,.31],[-.6,.13]].map(([x,y])=>new T.Vector2(x,y)))
  const marks = new T.InstancedMesh(new T.ShapeGeometry(arrow).rotateX(-PI/2),flat(0xffe1ab),oil ? 6 : 3)
  const matrix = new T.Matrix4()
  marks.name='direction'
  marks.frustumCulled=false
  marks.instanceMatrix.setUsage(T.DynamicDrawUsage)
  marks.material.forceSinglePass=true
  group.add(marks)
  return b => {
    group.visible = !isAreaSkill(b?.skill) && (b?.action === 'windup' || b?.action === 'pounce')
    if (!group.visible) return
    const returning=oil && b.skill==='return'
    if(oil){
      const locked=returning || b.action==='pounce' || b.progress>=ALLEY.lockAt
      for(const part of [body,...ends]) part.material.color.setHex(returning ? 0xff5b18 : locked ? 0xff2736 : 0xb649fa)
      for(const rail of edges) rail.material.color.setHex(returning ? 0xffdb67 : locked ? 0xff967c : 0xe2aaff)
    }
    const dx=b.targetX-b.x, dz=b.targetZ-b.z, length=Math.hypot(dx,dz)
    group.position.set(b.x,0,b.z)
    group.rotation.y=Math.atan2(dx,dz)
    for (const part of [body,...edges]) {
      part.scale.y=length
      part.position.z=length/2
    }
    ends[1].position.z=length
    for(const part of [body,...ends]) part.material.opacity = b.action==='pounce' ? .78 : .33+.35*b.progress
    // 返冲从蓄力开始锁定，双箭头与普通滑行共用一批实例。
    marks.count=0
    for(let i=0;i<3 && length>1.1*i;i++){
      const z=(i+(reduced ? .5 : b.progress))*length/3
      marks.setMatrixAt(marks.count++,matrix.makeTranslation(0,.032,z))
      if(returning)marks.setMatrixAt(marks.count++,matrix.makeTranslation(0,.032,z-.48))
    }
    marks.instanceMatrix.needsUpdate=true
  }
}

function shadeActors(scene,reduced,createShade) {
  const slots = Array.from({length:3},()=>{
    const {actor,update} = createShade()
    const ring = groundRing(.49,jade)
    scene.add(ring)
    const predict = warning(scene,RULES.shadeWidth,false,undefined,reduced)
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
      // 双鬼共召三影，左右各分一只，中间的从两人交汇处跃出。
      const origin=state.twin ? (id===0 ? .5 : id===1 ? 0 : 1) : 0
      const start=state.boss, end=state.twin ?? start
      const x=T.MathUtils.lerp(T.MathUtils.lerp(start.x,end.x,origin),shade.x,t)
      const z=T.MathUtils.lerp(T.MathUtils.lerp(start.z,end.z,origin),shade.z,t)
      actor.position.set(x,1.3*sin(t*PI)+.045*(1+sin(time*4+id)),z)
      actor.rotation.y=shade.yaw+(1-t)*PI*2
      actor.scale.setScalar(.76*t)
      ring.position.set(x,.028,z)
      ring.scale.setScalar(t)
      update(shade,time)
    })
  }
}

function actorMark(scene, color) {
  const mark = new T.Group()
  const shadow=contactShadow(2.15,.017)
  const halo=groundRing(.69,color)
  mark.add(shadow,halo)
  scene.add(mark)
  return {mark,halo,shadow}
}

function playerEffects(scene, partner=false) {
  const color = partner ? gold : jade
  const {mark,halo,shadow} = actorMark(scene,color)
  const ward = guardShield(color)
  mark.add(ward)
  const glow = groundRing(.86,color)
  mark.add(glow)
  // 同色衣装时也能认出同伴。标记朝向镜头，不受角色转身和遮挡影响。
  const gem = partner && new T.Group()
  if (gem) {
    gem.name='partnerMarker'
    const edge = new T.Mesh(new T.RingGeometry(.145,.21,4),flat(0x332012))
    const face = new T.Mesh(new T.CircleGeometry(.15,4),flat(gold))
    edge.material.forceSinglePass=face.material.forceSinglePass=true
    edge.material.depthTest=face.material.depthTest=false
    edge.renderOrder=20
    face.renderOrder=21
    gem.add(edge,face)
    scene.add(gem)
  }
  return (p,pose,time,camera) => {
    mark.visible=!!p
    halo.visible=!pose || pose.split>.85
    if (gem) gem.visible=mark.visible && halo.visible
    if (!p) return
    mark.position.set(p.x,0,p.z)
    mark.rotation.y=p.yaw
    ward.visible=p.action==='guard'
    glow.visible=p.action==='dash'||p.action==='dodge'
    glow.scale.setScalar(.81+.73*p.progress)
    glow.material.uniforms.intensity.value=1-p.progress
    shadow.material.uniforms.strength.value=p.action==='dodge' ? 1-.56*sin(PI*p.progress) : 1
    ward.material.uniforms.phase.value=p.progress
    if (gem && gem.visible) {
      gem.position.set(p.x,(p.hp>0 ? 2.66 : 1.21)+sin(time*3.1)*.062,p.z)
      gem.quaternion.copy(camera.quaternion)
      gem.scale.setScalar(T.MathUtils.clamp(camera.position.distanceTo(gem.position)/12,.72,2))
    }
  }
}

function jumpHeight(b,oil=false) {
  if(oil || b.action!=='pounce')return 0
  const height=b.skill==='slam' ? 1.9 : isAreaSkill(b.skill) ? 0 : .38
  return height*sin(PI*b.progress)
}

function needsHeadroom(b) {
  return b.skill==='slam' && (b.action==='windup' || b.action==='pounce')
}

function bossEffects(scene, style, reduced, oil, createSkillEffects) {
  const telegraph=warning(scene,oil ? ALLEY.slideWidth : RULES.pounceWidth,oil,style,reduced)
  const area=createSkillEffects(scene,style,reduced,oil)
  const {mark,halo,shadow}=actorMark(scene,style.tint)
  mark.name=style.key+'Mark'
  const ward=!oil && guardShield(shadowColor,true)
  const guard=!oil && guardArc(SKILLS.clawHalf)
  if(ward){
    ward.name=style.key+'Ward'
    guard.name=style.key+'Guard'
    mark.add(ward,guard)
  }
  const rage=floor(mark,new T.RingGeometry(.79,.87,32),red,.06)
  const stun=floor(mark,new T.RingGeometry(.32,.38,16,1,0,5.3),gold,oil ? 2.25 : 1.89)
  const orb = new T.Group()
  const color=style.dropTint ?? style.tint
  orb.name=style.orb
  scene.add(orb)
  const core = new T.Mesh(new T.OctahedronGeometry(.34),flat(color))
  const beam = new T.Mesh(new T.CylinderGeometry(.056,.17,1.9,8),flat(color,.48))
  beam.position.y=.95
  orb.add(core,beam)
  floor(orb,new T.RingGeometry(.54,.61,32),color,.095)
  let escape
  return (b,ball,time,pose,size)=>{
    orb.visible=!!ball && !pose
    if(ball){
      orb.position.set(ball.x,0,ball.z)
      core.position.y=.79+sin(time*5)*.13
      core.rotation.y=time*3
    }
    const alive=b?.hp>0
    const channel=alive && !pose && b.action==='escape'
    if(channel && !escape){
      // 金色读条贴在小鬼脚下，地面青色法阵与伤害预警区分开。
      escape=floor(mark,new T.RingGeometry(.98,1.09,72,1,PI/2),gold,.075,1)
      escape.name=style.key+'Escape'
    }
    if(escape){
      escape.visible=channel && size>0
      if(escape.visible)escape.geometry.setDrawRange(0,6*Math.ceil(72*b.progress))
    }
    telegraph(!pose && alive ? b : null)
    area(!pose && alive ? b : null)
    if(ward)ward.visible=alive && !pose && b.ward>0
    if(guard){
      guard.visible=alive && !pose && b.action==='guard'
      if(guard.visible){
        const raise=T.MathUtils.smoothstep(b.progress,0,RULES.guardAt)
        guard.rotation.y=b.yaw
        guard.material.uniforms.raise.value=reduced && raise<1 ? .5 : raise
      }
    }
    mark.visible=!!b && size>0 && (!pose || pose.descent>0)
    if(!mark.visible)return
    mark.position.set(b.x,0,b.z)
    halo.visible=alive && (!pose || pose.split>.85)
    const lift=pose?.altitude ?? jumpHeight(b,oil)
    if(ward && ward.visible){
      ward.position.y=.94+lift
      ward.material.uniforms.phase.value=reduced ? .51 : (time*1.22)%1
    }
    shadow.material.uniforms.strength.value=size/(1+lift*1.9)
    shadow.scale.setScalar(1+lift*.23)
    rage.visible=b.enraged && alive && !channel && !pose
    stun.visible=b.action==='stunned' && alive
    stun.rotation.z=reduced ? 0 : time*6
  }
}

function targetMarker(scene,reduced) {
  const tag=new T.Mesh(new T.CircleGeometry(.153,3,PI/6),flat(gold))
  const edge=new T.Mesh(new T.RingGeometry(.149,.191,3,1,PI/6),flat(0x21102d))
  tag.name='bossTarget'
  tag.material.forceSinglePass=edge.material.forceSinglePass=true
  tag.renderOrder=edge.renderOrder=21
  tag.material.depthTest=edge.material.depthTest=false
  tag.add(edge)
  scene.add(tag)
  return (b,enemy,time,camera)=>{
    tag.visible=!!b
    if(!b)return
    tag.material.color.setHex(enemy.style.tint)
    const height=enemy.oil ? 2.63 : 2.24+jumpHeight(b)
    tag.position.set(b.x,height+(reduced ? 0 : .055*sin(time*5)),b.z)
    tag.quaternion.copy(camera.quaternion)
    tag.scale.setScalar(T.MathUtils.clamp(camera.position.distanceTo(tag.position)/11,.86,2))
  }
}

// 场景和相机仅消费战斗状态。画布和 WebGL 生命周期由 createArena 管理。
export function createBattleView(scene, camera, appearance, partnerOutfit, reduced=false, alley=false, seat=0, stilts=false,lake=false,wild=undefined) {
  const {createScenery,createWildBoss,createToyol,createShade,createSkillEffects,createMinyak,createOilEffects,
    createPenanggal,createNaga,lakeCamera,aidEffects,createGuestHead}=stageAssets(wild ?? (lake?4:stilts?3:alley?2:1))
  const market = createScenery(scene,reduced)
  const fog=wild && scene.fog.clone()
  indexScenery(market.props.geometry)
  const team = createSwordsman(appearance)
  const other = partnerOutfit && createSwordsman(partnerOutfit)
  const ownPet=petFor(appearance.job,partnerOutfit?.job,seat)
  const otherPet=partnerOutfit && petFor(partnerOutfit.job,appearance.job,1-seat)
  const spirit=createSpirit(ownPet,false,otherPet,alley)
  const companion=partnerOutfit && createSpirit(otherPet,true,ownPet,alley)
  // 援军会复用已阵亡小鬼的席位。模型、预警和油迹同生同灭，空位不预载另一种首领。
  const initial=other && !alley && !stilts && !lake && !wild ? twins : [single]
  const enemies=[]
  let showTarget
  function release(enemy){
    enemy.root.removeFromParent()
    disposeModel(enemy.root)
  }
  function occupy(i,style,minyak){
    const old=enemies[i]
    if(old?.style===style && !!old.oil===minyak)return
    if(old)release(old)
    const root=new T.Group()
    const model=wild ? createWildBoss(root,reduced) : lake ? createNaga(root,reduced,seat) : stilts ? createPenanggal(root,reduced) : minyak ? createMinyak(reduced) : createToyol(style.variant)
    if(!minyak && !stilts && !lake && !wild)model.actor.name=style.key+'Toyol'
    root.add(model.actor)
    const fx=wild || lake || stilts ? ()=>{} : bossEffects(root,style,reduced,minyak,createSkillEffects)
    const oil=minyak && createOilEffects(root,model.actor,reduced)
    enemies[i]={...model,root,style,fx,oil,defeatedAt:null,reaction:bossReaction(model,reduced)}
    scene.add(root)
    if(i===1)showTarget??=targetMarker(scene,reduced)
  }
  function syncEnemies(state){
    const count=state?.twin ? 2 : initial.length
    if(count<enemies.length)release(enemies.pop())
    for(let i=0;i<count;i++){
      const b=state?.[twins[i].key]
      const oil=b ? isMinyak(state,b) : alley
      const style=oil && !alley ? support[i] :
        i===1 && alley && b?.escapedFrom!==1 ? survivorStyle : initial[i] ?? twins[i]
      occupy(i,style,oil)
    }
  }
  syncEnemies()
  const selfFx = playerEffects(scene)
  const allyFx = other && playerEffects(scene,true)
  const fx = createImpacts(scene,reduced)
  const strikes = strikeMotion(reduced)
  const aid = (alley || stilts) && aidEffects(scene,fx,reduced,createGuestHead)
  const renderShades = !alley && !stilts && !lake && !wild && shadeActors(scene,reduced,createShade)
  const sword = (appearance.job ?? 'pendekar')==='pendekar' ? team : null
  const allySword = (partnerOutfit?.job ?? 'pendekar')==='pendekar' ? other : null
  // 命中事件先于这一帧的骨骼更新到达。等龙和剑一起摆好姿势再点亮火花。
  const bladeHits=[]
  const contact=new T.Vector3()
  function drawHunter(model,player,time,pose,seat) {
    model.hero.position.set(player.x,0,player.z)
    model.hero.rotation.y=player.yaw
    if(pose && player.hp)return model.update({...player,action:'draw',progress:pose.draw},time)
    let height
    const hit=bladeHits[seat]
    if(lake && player.job==='pendekar'){
      const cutting=player.action==='attack'||player.action==='counter'||player.action==='dash'
      if(cutting || hit)height=enemies[0].bladeTarget(player,contact).y
      if(hit){
        // 低帧率下也显示判定瞬间的刀锋；只改变绘制姿势，不回退战斗进度。
        if(cutting)player={...player,progress:.4}
        fx.strike(contact,player.job,hit.impact,undefined,hit.angle)
      }
    }
    model.update(seat ? player : strikes.pose(player,time),time,height)
  }
  const magic = enchantments(scene,sword,allySword,reduced,enemies,alley)
  const spells = (!sword || (other && !allySword)) && createProfessionEffects(scene,team,other,reduced,jumpHeight)
  let previousTime=0,departedAt,finaleAt
  const clip = new T.Plane()
  market.props.material.clippingPlanes=[clip]
  scene.add(team.hero,spirit.actor)
  if (other) {
    other.hero.name='partner'
    scene.add(other.hero,companion.actor)
  }
  const center=new T.Vector3()
  let distance=0, pitch=0
  function frame(p,b,yaw,dt,state,partner,live) {
    const formation=state.shades.length>0
    const others=live.filter(actor=>actor!==b)
    if(partner)others.push(partner)
    if(state.aid?.guest)others.push(state.aid.guest)
    if(stilts && state.stilts.phase!=='exposed') {
      const {body,lamp,cast}=state.stilts
      others.push(body,lamp)
      if(cast?.walker)others.push(cast.walker)
      if(cast?.fires)others.push(...cast.fires)
    }
    const search=state.grove?.phase==='chant'
    // 找真身时保持三处落点和玩家同时可见，镜头中心不会透露哪一个是真身。
    if(search)others.push(...state.grove.sites)
    const pouncing=state.ridge?.phase==='windup' || state.ridge?.phase==='pounce'
    if(pouncing)others.push({x:b.targetX,z:b.targetZ})
    const c=cos(yaw),s=sin(yaw)
    const halfX=(p.x-b.x)/2,halfZ=(p.z-b.z)/2
    const separation=Math.hypot(halfX,halfZ)
    let depth=Math.abs(halfX*s+halfZ*c)
    let side=Math.abs(halfX*c-halfZ*s)
    let x=(b.x+p.x)*.5, z=(b.z+p.z)*.5
    // 以当前锁定目标和本机为中心，将其余存活首领纳入横向和纵深范围。
    let far=max(p.x*s+p.z*c,b.x*s+b.z*c)
    for (const actor of others) {
      const dx=actor.x-x, dz=actor.z-z
      const u=dx*c-dz*s, v=dx*s+dz*c
      const limit=actor===partner && enemies.length===1 && !stilts ? 3.2 : Infinity
      const across=Math.sign(u)*min(limit,max(0,Math.abs(u)-side)*.5)
      const back=Math.sign(v)*min(limit,max(0,Math.abs(v)-depth)*.5)
      x+=across*c+back*s
      z+=back*c-across*s
      side+=Math.abs(across)
      depth+=Math.abs(back)
      far=max(far,actor.x*s+actor.z*c)
    }
    const close=max(0,1-separation/3.4)
    const ease=distance===0 ? 1 : 1-Math.exp(-dt*9)
    // 近战时抬高俯角，避免两人沿镜头方向重叠。横向拉开时按视场角缩放。
    const crowd=partner ? max(0,1-Math.hypot(partner.x-b.x,partner.z-b.z)/4) : 0
    const angle=search ? .66 : pouncing ? .75 :
      .407+close*.26+min(crowd,close)*.38+(formation ? .078 : 0)
    pitch=T.MathUtils.lerp(pitch,angle,ease)
    // 在起跳前就给砸地动作和锁定标记留出高度，避免近身时突然拉远。
    const headroom=wild ? 9.4 : stilts ? (state.stilts.cast?.move==='gaze'?11.9:9) :
      needsHeadroom(b)||others.some(needsHeadroom) ? 8.15 : 0
    side+=1.2
    const portrait=camera.aspect<.85
    const widthFactor=portrait && wild ? .438 : .39
    const fit=()=>max(headroom,(portrait && !wild?1.23:1)*max(6.2+1.52*separation,depth*cos(pitch)+side/(widthFactor*camera.aspect),
      depth*cos(pitch)+(1.13*cos(pitch)+depth*sin(pitch))/.328))
    const normal=fit()
    let target=normal
    // 闪现、绕圈预判和血咒的落点可能留在玩家身后，直到爆发结束都保留在构图中。
    function includeCircle(cx,cz,radius) {
      const dx=cx-x,dz=cz-z
      const u=dx*c-dz*s,v=dx*s+dz*c
      const left=min(-side,u-radius),right=max(side,u+radius)
      const front=min(-depth,v-radius),rear=max(depth,v+radius)
      const across=(left+right)/2,back=(front+rear)/2
      x+=across*c+back*s
      z+=back*c-across*s
      side=(right-left)/2
      depth=(rear-front)/2
      target=fit()
    }
    for(const boss of live) {
      if(boss.action!=='windup' && boss.action!=='pounce')continue
      const radius=live.length>1 && isMinyak(state,boss) && !isAreaSkill(boss.skill) ?
        ALLEY.slideWidth/2 : boss.skill==='blink' ? SKILLS.blinkRadius :
        boss.skill==='slam' && (boss.toyol?.predictedOrbit || boss.toyol?.response) ? SKILLS.slamRadius : 0
      if(radius)includeCircle(boss.targetX,boss.targetZ,radius)
    }
    if(state.grove?.phase==='gather' || state.grove?.phase==='burst')includeCircle(b.x,b.z,3.6)
    if(pouncing && state.ridge.strike===3)includeCircle(0,0,7.8)
    const curse=alley && state.aid?.guest?.cast
    if(curse) {
      includeCircle(curse.x,curse.z,AID.radius)
      far=max(far,curse.x*s+curse.z*c+AID.radius)
    }
    // 角色突然分开时照常保底；预警引起的拉远和回收都与构图中心同步平滑。
    distance=max(normal*.92,T.MathUtils.lerp(distance,target,ease))
    center.x=T.MathUtils.lerp(center.x,x,ease)
    center.y=T.MathUtils.lerp(center.y,1.5-close*.38-(formation ? .18 : 0),ease)
    center.z=T.MathUtils.lerp(center.z,z,ease)
    const back=distance*cos(pitch)
    camera.position.set(center.x+s*back,center.y+distance*sin(pitch),center.z+c*back)
    camera.lookAt(center)
    // 镜头越过场边时，裁掉前景中会挡住视线的屋顶、树木与摊位。
    clip.normal.set(-s,0,-c)
    clip.constant=far+1.65
  }
  function update(state,yaw,elapsed,dt,phase) {
    const time=strikes.clock(elapsed)
    const fxStep=time-strikes.clock(elapsed-dt)
    const {player:p,boss:b}=state
    syncEnemies(state)
    const ally=other && state.partner
    const intro=phase==='intro'
    const pose=intro ? openingPose(time) : null
    const departed=state.status==='escaped'
    if(departed)departedAt??=time
    else departedAt=undefined
    const vanish=departed ? T.MathUtils.smoothstep(time-departedAt,0,.55) : 0
    const idle=phase==='ready' || state.shades.length>0
    if (pose && (alley || stilts || lake || wild)) pose.altitude=0
    const live=[]
    for(const enemy of enemies){
      const {actor,style,oil}=enemy
      const boss=state[style.key]
      const withdrawn=oil && !alley && !boss?.hp
      const escaping=departed && !oil && boss?.hp>0
      if(oil && !alley && boss){
        if(enemy.present!==!!boss.hp && previousTime>0)fx.burst(boss,'oil',style.tint)
        enemy.present=!!boss.hp
      }
      if(!boss || boss.hp>0) enemy.defeatedAt=null
      // 联机快照可能在首只倒地后才到达。此时也要播放退场，再保留掉落物。
      else if(state.twin && state.status==='playing') enemy.defeatedAt ??= time
      const fade=enemy.defeatedAt===null ? 0 : T.MathUtils.smoothstep(time-enemy.defeatedAt,.62,1.1)
      const size=withdrawn ? 0 : 1-(escaping ? vanish : fade)
      actor.visible=!!boss && size>0 && (!intro || time>=INTRO.arrival)
      enemy.fx(boss,state[style.orb],time,pose,size)
      if(!boss)continue
      if(boss.hp>0) live.push(boss)
      actor.position.set(boss.x,pose?.altitude ?? 0,boss.z)
      actor.rotation.set(0,boss.yaw,0)
      enemy.reaction.restore()
      if(escaping && !reduced){
        actor.position.y=vanish*2.15
        actor.rotation.y+=vanish*PI
      }
      actor.scale.setScalar(max(.001,size))
      const motion=pose ? {...boss,action:'arrival',progress:pose.descent} :
        idle && boss.hp>0 ? {...boss,action:'idle'} : boss
      if(size>0) {
        enemy.update(motion,time,state,pose)
        enemy.reaction.apply(time,boss.hp>0)
      }
      if(oil){
        if(size>0)oil.update(motion,time,state)
        else oil.reset()
      }
    }
    drawHunter(team,p,time,pose,0)
    if (other) other.hero.visible=!!ally
    if (ally) drawHunter(other,ally,time,pose,1)
    bladeHits.length=0
    // 自己倒地后跟随存活的同伴，双方都倒地则保留本机视角。
    const survivor=ally?.hp>0 ? ally : null
    const focus=p.hp<=0 && survivor ? survivor : p
    const partner=focus===p ? survivor : null
    const preferred=state[(twins[focus.targetBoss] ?? twins[0]).key]
    const target=preferred?.hp>0 ? preferred : live[0] ?? preferred ?? b
    if(lake){
      if(state.status==='won' && state.lake.combined && !reduced)finaleAt??=time
      else finaleAt=undefined
      distance=lakeCamera(camera,center,clip,state,yaw,dt,distance,phase,finaleAt===undefined?undefined:time-finaleAt)
    }
    else if(state.grove?.phase==='chant')frame(focus,{x:0,z:0},yaw,dt,state,partner,[])
    else frame(focus,target,yaw,dt,state,partner,live)
    if(departed && !reduced){
      // 只在战斗已结算后推进镜头，不打扰玩家最后一击。
      const look=new T.Vector3(target.x,1+vanish,target.z)
      camera.position.lerp(look,.24*vanish)
      camera.lookAt(look.lerp(center,1-.68*vanish))
    }
    if (pose) {
      if(lake && time>=INTRO.arrival) {
        const pull=T.MathUtils.smoothstep(time,4.98,INTRO.end)
        const reach=max(7.5,4.92/camera.aspect)
        const emerge=T.MathUtils.smoothstep(pose.descent,0,.72)
        const near=T.MathUtils.smoothstep(emerge,.53,1)
        const eye=new T.Vector3(3.12-2.13*emerge,1.89+1.09*emerge,b.z+reach-4.1*(1-near))
        const look=new T.Vector3(camera.aspect<.85?0:.61,.72+2.94*emerge,b.z-11*(1-near))
        camera.position.copy(eye.lerp(camera.position,pull))
        camera.lookAt(look.lerp(center,pull))
      } else openingCamera(camera,center,time,pose,reduced,!!ally,state.twin,b)
      if(wild && time>=INTRO.arrival) {
        const pull=T.MathUtils.smoothstep(time,INTRO.split,INTRO.end)
        const eye=new T.Vector3(b.x+.8*(1-pose.descent),1.18+.66*pose.descent,b.z+max(4.1,2.4/camera.aspect))
        const look=new T.Vector3(b.x,1.54,b.z)
        camera.position.copy(eye.lerp(camera.position,pull))
        camera.lookAt(look.lerp(center,pull))
      }
      if(stilts && time>=INTRO.arrival){
        const pull=T.MathUtils.smoothstep(time,5.03,INTRO.end)
        // 月光下从合体姿势升起，先跟住飞头，再展开到双方和灯架。
        const eye=new T.Vector3(b.x+.79*(1-pose.descent),1.47+.39*pose.descent,b.z+Math.max(3.57,2.11/camera.aspect))
        const look=new T.Vector3(b.x,1.73+.82*T.MathUtils.smoothstep(pose.descent,.34,1),b.z)
        eye.lerp(camera.position,pull)
        eye.y+=1.6*sin(pull*PI)
        camera.position.copy(eye)
        camera.lookAt(look.lerp(center,pull))
      }
      if(alley && !state.twin && time>=INTRO.arrival){
        // 油鬼仔从石缝现身，镜头从地面向上抬，再交还双人战斗视角。
        const pull=T.MathUtils.smoothstep(time,4.95,INTRO.end)
        camera.position.y+=.54*(1-pull)
        camera.lookAt(new T.Vector3(.88*pose.descent,.69+.56*pose.descent,-3).lerp(center,pull))
      }
      if(time>=INTRO.sword && time<INTRO.arrival) clip.constant=70
      if(time>=INTRO.landing && previousTime<INTRO.landing) {
        for(const {style,oil} of enemies) {
          const boss=state[style.key]
          if(boss?.hp)fx.burst(boss,oil?'oil':'land',state.twin ? style.tint : undefined)
        }
      }
      if(time>=INTRO.slash && previousTime<INTRO.slash) {
        if (sword && p.hp) fx.burst(p,'draw')
        if (ally?.hp && allySword) fx.burst(ally,'draw')
      }
    }
    if(pose && time>=INTRO.sword && previousTime<INTRO.sword){
      spirit.reset()
      companion?.reset()
    }
    if (!intro && !departed && !state.lake?.combined) strikes.lens(camera,center,elapsed,lake)
    const inShot=!pose || time<INTRO.arrival
    spirit.update(inShot ? p : null,ally,camera,time,fxStep,reduced,state.time)
    companion?.update(inShot ? ally : null,p,camera,time,fxStep,reduced,state.time)
    previousTime=time
    if(renderShades) renderShades(state,time,pose)
    if(showTarget){
      const active=state.twin && !intro && !idle && target.hp>0 && state.status==='playing'
      showTarget(active ? target : null,enemies[target===state.twin ? 1 : 0],time,camera)
    }
    selfFx(p,pose,time,camera)
    if(allyFx)allyFx(ally,pose,time,camera)
    if(stilts)enemies[0].mark(state,camera,time,pose)
    if(aid)aid(state)
    if(spells)spells.update(state,time,pose)
    fx.update(fxStep)
    magic.update(state,time,intro,pose)
    // 竖屏纳入三影或石柱时会大幅后拉。让雾随镜头退后，保持场内角色、线索和地面预警清晰。
    if(fog) {
      const shift=max(0,camera.position.distanceTo(center)-15)
      scene.fog.near=fog.near+shift
      scene.fog.far=fog.far+shift
    }
    market.update(time,camera,pose?.omen ?? (state.shades.length ? .26 : 0),state.alley,state,pose)
  }
  function event(e,state,time){
    syncEnemies(state)
    const {type,target,seat=0,bossId=0,x=0,z=0,ability}=e
    const actor=seat===1 ? state.partner : state.player
    const enemy=enemies[bossId]
    const boss=enemy && state[enemy.style.key]
    if (boss && !state.lake?.combined) {
      strikes.contact(e,actor,boss,time)
      if (type==='won') {
        fx.burst({...boss,y:lake?2.86:stilts?1.86:1.05},'victory',gold)
      }
      if (breaksGuard(type,boss)) {
        enemy.reaction.strike('fracture',boss.yaw+PI,time)
        fx.burst({...boss,y:lake?2.45:stilts?1.78:wild?1.45:.84},'fracture',jade)
      }
    }
    if(spells)spells.event(e,time)
    if(type==='bolt')fx.burst({x,z},'bolt',spellColor.thunder)
    if(type==='burst')fx.burst({x,z},'bolt',spellColor.fire)
    if(type==='block'){
      if(!ability && !e.petMove && boss) {
        fx.burst({x:x+.85*sin(boss.yaw),z:z+.85*cos(boss.yaw),y:.82},'guard',gold)
      } else fx.burst({x,z,y:.95+(boss ? jumpHeight(boss,enemy.oil) : 0)},'guard',shadowColor)
    }
    if(type==='snare')fx.burst({x,z},'pickup',spellColor.net)
    if(type==='absorb' || type==='rally')fx.burst({x,z},'guard',spellColor.shield)
    if(type==='cast' && boss){
      if(e.skill==='blink' && !reduced && previousTime>0){
        // 事件在本帧绘制前送达，旧模型的位置仍是闪现起点。
        const from=enemy.actor.position
        if(Math.hypot(from.x-x,from.z-z)>.75)fx.burst({x:from.x,y:.76,z:from.z},'shatter',shadowColor)
      }
      fx.burst({x,z},enemy.oil?'oil':'land',enemy.oil ? 0xe478ff :
        enemy.style.variant==='violet' ? 0xd570ff : 0xffae48)
    }
    if(type==='illusion')fx.burst({x,z,y:1.4},'shatter',0xff7aaf)
    if(type==='interrupt')fx.burst({x,z,y:1.4},'fracture',jade)
    if(type==='lamp')fx.burst({x,z,y:1.5},'bolt',gold)
    if(type==='hauntHit')fx.burst({x,z,y:1.1},'cut',gold)
    if(type==='hauntBreak')fx.burst({x,z,y:1.94},'shatter',jade)
    if(type==='hauntHeal')fx.burst({...boss,y:2.4},'pickup',0xff275f)
    if(type==='collapse')fx.burst({x,z,y:1.1},'shatter',seat?gold:jade)
    if(type==='dragonPhase')fx.burst({...boss,y:2.5},'land',gold)
    if(type==='finish')fx.burst({...boss,y:1.5},'bolt',jade)
    if(type==='sand')fx.burst({x,z},'sand')
    if(type==='slip'){fx.burst({x,z},'sand');magic.breakAt({x,z},time)}
    if(type==='shatter')fx.burst({x,z},'shatter')
    if(type==='defeat' && boss) {
      enemy.defeatedAt=time
      fx.burst(boss,'shatter',enemy.style.tint)
    }
    if(type==='hit' && target==='boss' && boss){
      // 火花落在朝向攻击者的一侧，避免被小鬼的身体遮住。
      const {x,z}=boss
      const dx=(actor?.x ?? x)-x, dz=(actor?.z ?? z)-z
      const offset=.48/max(.48,Math.hypot(dx,dz))
      const point={x:x+dx*offset,z:z+dz*offset}
      const height=wild ? 1.45 : stilts ? 1.85 : lake ? 2.22 : .98+jumpHeight(boss,enemy.oil)
      if(e.impact && actor) {
        const angle=Math.atan2(-dx,-dz)
        const melee=lake && actor.job==='pendekar'
        enemy.reaction.strike(e.impact,angle,time,melee)
        if(melee)bladeHits[seat]={impact:e.impact,angle}
        else fx.strike({...point,y:height},actor.job,e.impact,spellColor[ability],angle)
      } else if(ability || e.petMove) {
        fx.burst({...point,y:height},'spell',e.petMove ? jade : spellColor[ability])
      } else fx.burst(point,'cut')
    }
    if(!actor)return
    if(type==='break')magic.breakAt(actor,time)
    if(type==='hit' && target==='player')fx.burst(actor,'hurt')
    if(type==='pickup')fx.burst(actor,type,state.twin ? enemy?.style.tint : undefined)
    if(type==='guard')fx.burst(actor,type)
  }
  function reset(){
    bladeHits.length=0
    distance=previousTime=0
    departedAt=finaleAt=undefined
    strikes.reset()
    fx.reset()
    if(aid)aid()
    magic.reset()
    spirit.reset()
    companion?.reset()
    if(spells)spells.reset()
    syncEnemies()
    if(showTarget)showTarget(null)
    for(const enemy of enemies){
      if(enemy.oil)enemy.oil.reset()
      enemy.defeatedAt=null
      enemy.reaction.reset()
      enemy.actor.rotation.set(0,0,0)
      enemy.actor.scale.setScalar(1)
      enemy.fx(null,null)
    }
  }
  return {update,event,reset}
}

/**
 * @param {HTMLCanvasElement} canvas
 * @param {ReturnType<typeof import('../game/character.ts').appearance>} appearance
 * @param {ReturnType<typeof import('../game/character.ts').appearance>} [partnerOutfit]
 * @param {import('../game/progress.ts').Stage} [stage]
 * @param {0|1} [seat]
 */
export function createArena(canvas, appearance, partnerOutfit = undefined, stage=1, seat=0) {
  const wild=stage===5 || stage===6 ? stage : undefined
  const renderer = new T.WebGLRenderer({canvas,antialias:true,powerPreference:'high-performance'})
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(52,1,.08,140)
  const {viewport,project,resize,adapt,renderScale}=arenaViewport(canvas,camera,renderer,wild?0:.06)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  const view=createBattleView(scene,camera,appearance,partnerOutfit,reduced,stage===2,seat,stage===3,stage===4,wild)
  renderer.localClippingEnabled=true
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  function draw(state,yaw,time,dt,phase) {
    adapt(dt,phase==='active' && !document.hidden)
    view.update(state,yaw,time,dt,phase)
    renderer.render(scene,camera)
  }
  function dispose(){
    observer.disconnect()
    disposeModel(scene)
    renderer.dispose()
    renderer.forceContextLoss()
  }
  return {draw,project,viewport,renderScale,event:view.event,dispose,reset:view.reset}
}
