import * as T from 'three'
import { contactShadow } from './surfaces.js'
import { nagaEffects } from './nagaEffects.js'
import { coilPose, nagaMyth } from './nagaMyth.js'
import { createNagaHead, carve, gold, teal, emerald, deep, mint, coral } from './nagaHead.js'
import { revealHunters } from './apparitionEffects.js'
import { RULES } from '../game/rules.ts'
export { createNagaHead, revealHunters }

const {sin,cos,PI}=Math
const {lerp,smoothstep,clamp}=T.MathUtils

// 同一节鳞甲沿脊椎实例化。腹板、两排菱鳞、背棘随切线转向，粗细向尾尖收束。
function coils() {
  const {oval,rod,leaf,finish}=carve('nagaScute')
  oval(deep,0,0,0,1,.96,.876)
  oval(mint,0,-.49,.024,.829,.51,.759)
  rod(gold,[-.67,-.74,.28],[0,-.936,.36],.083,.098)
  rod(gold,[0,-.936,.36],[.67,-.74,.28],.098,.083)
  for(const s of [-1,1]) {
    for(let j=0;j<3;j++) {
      const a=j*.62-.18,x=s*cos(a),y=sin(a)
      leaf([teal,emerald,teal][j],x*.93,y*.93,.022,.213,.48,.679).rotation.z=s*a
      leaf(j===1?gold:mint,x*1.048,y*1.048,.065,.097,.122,.326).rotation.z=s*a
    }
  }
  rod(coral,[0,.783,.26],[0,1.73,-.434],.391,.009,5)
  rod(gold,[0,1.19,.214],[0,1.733,-.416],.178,0,5)
  const mesh=finish().children[0]
  const segments=new T.InstancedMesh(mesh.geometry,mesh.material,44)
  segments.name='nagaSpine'
  segments.instanceMatrix.setUsage(T.DynamicDrawUsage)
  segments.frustumCulled=false
  const guide=Array.from({length:9},()=>new T.Vector3())
  const line=new T.CatmullRomCurve3(guide)
  const pos=new T.Vector3(),prev=new T.Vector3(),next=new T.Vector3()
  const node=new T.Object3D()
  function update(t,skull,dive,emerge,lift,fall,coil,breathYaw) {
    // 从颈部折回湖里，远处第二段破水成拱形。坐标相对龙首在地面的投影。
    const sway=sin(t*1.32)
    guide[0].copy(skull)
    guide[0].x-=.62*sin(breathYaw)
    guide[0].z-=.62*cos(breathYaw)
    guide[1].set(1.636+.4*sway,3.42+.52*cos(t*1.1)-dive*1.66,-2.61)
    guide[2].set(4.642+.57*cos(t),3.48+.42*sway-dive*1.39,-4.63)
    guide[3].set(7.45+.33*sway,1.92+.59*cos(t*1.28),-7.78)
    guide[4].set(6.75,-3,-11)
    guide[5].set(-3,-3,-13)
    guide[6].set(-6.82,1.81+.54*sway,-9.76)
    guide[7].set(-10.63-sway,2.31+.49*cos(t),-8.38)
    guide[8].set(-13.41,-1.65,-5.53)
    for(let i=1;i<guide.length;i++){
      const delay=(i-1)/7
      // 转头喷火时只带动颈部的第一段，躯干仍留在水里。
      if(i===1){
        guide[i].x-=1.56*sin(breathYaw)
        guide[i].z+=1.56*(1-cos(breathYaw))
      }
      guide[i].y+=lift*(1-delay)**2+.19*sin(2.31*t-delay*7.8)
      guide[i].y-=9.3*(1-emerge)+7*smoothstep(fall,delay*.53,1)
      guide[i].z-=Math.max(0,1-i/4)*11*(1-smoothstep(emerge,.53,1))
    }
    // 绕场时直接按圆弧采样，避免曲线两端在龙首下方切入安全区。
    // 收招时在水下换回双拱，避免整条龙从猎人身上横扫过去。
    function sample(u,point) {
      line.getPoint(u,point)
      if(!coil)return
      const {x,z,r,angle,amount}=coil
      const a=angle+u*PI*2
      const neck=1-smoothstep(u,0,.18)
      const y=lerp(.48+.21*sin(3*a-t*2.6),skull.y,neck)
      point.x=lerp(point.x,r*cos(a)-x,amount)
      point.z=lerp(point.z,r*sin(a)-z,amount)
      point.y=lerp(point.y,y,amount)-sin(PI*amount)*7*(1-neck)
    }
    const count=segments.instanceMatrix.count
    for(let i=0;i<count;i++) {
      const u=i/count
      sample(u,pos)
      sample(Math.min(1,u+1/count),next)
      if(i===0)prev.copy(pos).sub(next).add(pos)
      else sample(u-1/count,prev)
      const taper=coil ? 1-coil.amount*(.18+.18*smoothstep(u,.1,.55)) : 1
      const radius=taper*(1-.54*smoothstep(u,.53,1))*(1+.063*sin(t*1.9-i*.32))
      node.position.copy(pos)
      node.lookAt(prev)
      node.scale.set(radius,radius,Math.max(radius,next.distanceTo(pos)*1.148))
      node.updateMatrix()
      segments.setMatrixAt(i,node.matrix)
    }
    segments.instanceMatrix.needsUpdate=true
  }
  return {segments,update}
}

function mist() {
  const mesh=new T.Mesh(new T.SphereGeometry(3.12,36,22),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{clock:{value:0},power:{value:1}},
    vertexShader:`
      varying vec2 p;
      varying float rim;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        p=uv;
        rim=1.-max(0.,dot(normalMatrix*normal,normalize(-v.xyz)));
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float rim;
      uniform float clock,power;
      void main(){
        vec2 d=vec2(24.,11.)*p+vec2(clock*.39,0.);
        d.x+=.5*mod(floor(d.y),2.);
        float arc=abs(length(fract(d)-vec2(.5,.69))-.49);
        float scales=(1.-smoothstep(.016,.055,arc))*.24;
        float surge=pow(.5+.5*sin(p.y*25.-clock*4.),7.);
        vec3 color=vec3(.01,.753,1.)*(scales*rim+rim*rim*(.61+surge));
        gl_FragColor=vec4(color,power);
      }`,
  }))
  mesh.name='nagaMist'
  return mesh
}

// 两眼和额珠的光晕固定在骨架上。瞳孔处保留深色，充能的高光沿眉骨延伸。
function ignis() {
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    uniforms:{power:{value:0},rage:{value:0}},
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 p;
      varying float crest;
      void main(){
        p=2.*position.xy;
        crest=gl_InstanceID==2?1.:0.;
        float s=gl_InstanceID==0?-1.:1.;
        vec3 at=vec3(.68*s,.316,1.155);
        if(crest>.5)at=vec3(0.,1.051,1.184);
        vec4 anchor=modelViewMatrix*vec4(at,1.);
        anchor.xy+=vec2(1.16*p.x,.71*p.y+.17*s*p.x*(1.-crest));
        gl_Position=projectionMatrix*anchor;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float crest;
      uniform float power,rage;
      void main(){
        float spot=exp(-6.4*dot(p,p));
        float ray=exp(-abs(p.y)*39.-abs(p.x)*2.6);
        float flare=exp(-abs(p.x)*55.-abs(p.y)*4.9)*crest;
        float pupil=mix(smoothstep(.011,.064,abs(p.x)),1.,crest);
        vec3 gems=mix(vec3(1.,.46,.084),vec3(.04,.85,1.),crest);
        gems=mix(gems,vec3(1.,.074,.012),rage);
        gl_FragColor=vec4(gems*(.49*spot+.63*ray+flare),power*pupil);
      }`,
  }),3)
  mesh.name='nagaGaze'
  mesh.frustumCulled=false
  return mesh
}

export function createNaga(root,reduced=false,seat=0) {
  const actor=new T.Group(),body=coils()
  const {head,jaw,whiskers,eyes}=createNagaHead()
  actor.name='naga'
  const shadow=contactShadow(8,.013)
  const mask=mist(),gaze=ignis()
  head.add(gaze)
  actor.add(head,body.segments,mask)
  root.add(shadow,actor)
  const plates=head.children[0].material
  const reveal=revealHunters(actor)
  const myth=nagaMyth(root,head,revealHunters,reduced)
  const effects=nagaEffects(root,head,reduced,seat)
  const scale=root.getObjectByName('nagaWeakScale'),projection=root.getObjectByName('nagaProjection')
  const edge=new T.Vector3()
  // 在下颌的局部空间取迎向猎人的金色边缘，随张嘴、侧转和受击一起移动。
  function jawPoint(player,out) {
    const yaw=Math.atan2(player.x-actor.position.x,player.z-actor.position.z)-head.rotation.y
    const angle=Math.atan2(sin(yaw)/.802,cos(yaw)/1.084)
    return jaw.localToWorld(out.set(.76*sin(angle),-.33,.782+1.02*cos(angle)))
  }
  function bladeTarget(player,out) {
    if(scale.visible)return out.copy(scale.position)
    if(projection.visible)return out.copy(projection.position)
    return jawPoint(player,out)
  }
  let hp=0,lastHit=-10,death
  function update(b,time,state,pose) {
    const combined=state.status==='won' && state.lake.combined
    const move=!pose && (b.action==='windup'||b.action==='pounce') && state.lake.move
    const t=reduced ? 0 : time
    const rise=pose ? smoothstep(pose.descent,0,.72) : 1
    if(!b.hp)death??=time
    else death=undefined
    // 普通击杀在结算前收身沉入水下，合击为两道灵体的冲锋留出完整退场时间。
    const age=death===undefined?0:(time-death)*(combined?1:2.5)
    const fall=smoothstep(age,.59,1.79)
    if(b.hp<hp)lastHit=time
    if(b.hp>hp || lastHit>time)lastHit=-10
    hp=b.hp
    const hit=(reduced?.15:1)*(1-smoothstep(time-lastHit,0,.17))
    const releasing=b.action==='pounce'
    const p=clamp(b.progress||0,0,1)
    const launch=releasing?sin(PI*p):0
    const wind=b.action==='windup'?p:0
    const charge=releasing?1-smoothstep(p,0,.65):wind
    const coil=move==='coil'?coilPose(state):null
    const mirror=move==='mirror'?(releasing?1-smoothstep(p,.14,1):1):0
    const hover=move==='doom'?(releasing?1-smoothstep(p,.06,.79):smoothstep(wind,0,.49)):0
    const recoil=combined?smoothstep(age,0,.51)*(1-smoothstep(age,.54,1.26)):0
    const rest=combined?.62:0
    const breath=move==='breath'
    // 剑客接近时压低下颌。逆鳞、分身、腾空及合击各有独立目标和演出。
    const range=p=>p?.hp && p.job==='pendekar'?Math.hypot(p.x-b.x,p.z-b.z):Infinity
    const near=range(state.partner)<range(state.player)?state.partner:state.player
    const gap=range(near)
    const close=pose || combined || coil || mirror || move==='doom' ? 0 :
      (1-smoothstep(gap,RULES.attackRange,4.6))*(1-smoothstep(age,.04,.55))
    const roar=pose ? sin(pose.descent*PI) : Math.max(breath && releasing ? 1 : launch,charge*.83,rest,recoil)
    const aim=move?(releasing?1-smoothstep(p,.45,1):smoothstep(wind,0,.47)):0
    const turn=clamp(Math.atan2(b.targetX-b.x,b.targetZ-b.z),-1.06,1.06)
    actor.rotation.y=0
    actor.scale.setScalar(age>1.81?.001:1)
    const drift=-.19+.157*sin(t*1.38)
    const target=breath ? b.yaw : mirror ? lerp(drift,.04*sin(t*1.38),mirror) :
      coil ? lerp(drift,-PI/2-coil.angle,coil.amount) : lerp(drift,turn,aim*(1-hover))
    const y=3.59+.15*cos(t*1.82)+.33*roar+.54*sin(rise*PI)-rest
    const lift=hover*3.78-.19*launch
    const lunge=1-smoothstep(rise,.53,1)
    head.position.set(.28*sin(t*1.92)-.45*sin(target),y+lift-9.45*(1-rise)-5.61*fall+1.7*recoil,
      -1.035+.21*launch-lunge*11-.67*recoil)
    if(breath) {
      head.position.x=-1.03*sin(target)
      head.position.z=-1.03*cos(target)
    }
    if(coil) {
      head.position.x=lerp(head.position.x,coil.r*cos(coil.angle)-b.x,coil.amount)
      head.position.z=lerp(head.position.z,coil.r*sin(coil.angle)-b.z,coil.amount)
      head.position.y-=.35*coil.amount
    }
    head.position.x*=1-mirror
    head.position.z*=1-mirror
    head.position.y-=.47*mirror
    head.scale.setScalar(1-.17*mirror)
    if(close)head.position.y=lerp(head.position.y,(breath?3.36:2.94)+.06*cos(t*1.82)+.22*roar,close)
    const pitch=.029+.057*sin(t*1.3)-.13*charge+(breath?.32:0)
    head.rotation.set(lerp(pitch,breath?.30:.12,close)-.11*hit*(1-close)-.49*recoil+.58*fall+
      .61*hover+.21*mirror+(coil?.amount??0)*.28,target,
      .075*sin(2*t)+.079*hit-.71*fall,'YXZ')
    jaw.rotation.x=.137+.061*cos(t*2.54)+(breath||pose||hover ? .359 : .194)*roar+.109*hit
    // 刀抬得越高，水平伸出的距离越短。用颈部前探或后收来补偿，避免踏影后穿脸。
    // 龙息保留原本的扇形瞄准线，猎人穿过中心时逐渐松开跟随。
    if(close && !breath){
      head.position.x=lerp(head.position.x,-.94*sin(target),close)
      head.position.z=lerp(head.position.z,-.94*cos(target),close)
      jawPoint(near,edge)
      const reach=clamp(1.32-.4*(edge.y-1.65),1,1.35)
      const step=clamp(Math.hypot(near.x-edge.x,near.z-edge.z)-reach,-.82,.59)
      const shift=close*step/Math.max(gap,1)
      head.position.x+=(near.x-b.x)*shift
      head.position.z+=(near.z-b.z)*shift
    }
    whiskers.forEach((w,i)=>w.rotation.set(.139*sin(t*3.2+i)-.28*roar,.19*sin(t*2.5+i),.111*sin(t*2.2+i)))
    eyes.color.setHex(b.enraged?0xff502b:0xffdf4f).multiplyScalar(1.37+roar)
    gaze.material.uniforms.power.value=(.36+.44*roar)*(1-fall)
    gaze.material.uniforms.rage.value=b.enraged?1:0
    plates.emissive.setRGB(.29*hit+.063*roar,.079*hit,.048*hit)
    // 灭世时的水幕留在高处，地面的龙珠投影仍然可以攻击。
    mask.position.copy(head.position)
    mask.visible=hover>0
    mask.material.uniforms.clock.value=t
    mask.material.uniforms.power.value=.54*hover
    body.segments.visible=mirror<1
    if(body.segments.visible)body.update(t,head.position,rest,rise*(1-mirror),lift*.72,fall,coil,breath?target:0)
    shadow.position.set(b.x,.013,b.z-.51)
    shadow.visible=actor.visible && !mirror && !coil
    shadow.material.uniforms.strength.value=(1-fall)*rise*(.69-.37*hover)
    reveal(state,pose,t,roar,b.enraged?1:0,smoothstep(age,.48,1.75))
    myth(state,move,t,roar,coil)
    effects(state,time,pose)
  }
  return {actor,update,head,bladeTarget}
}
