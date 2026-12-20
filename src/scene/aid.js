import * as T from 'three'
import { AID, aidEnd, inAidArea } from '../game/aid.ts'
import { groundRing, disposeModel } from './surfaces.js'
import { createPenanggalHead } from './penanggal.js'
import { hauntMark } from './hauntMarks.js'
import { createNagaHead, revealHunters } from './naga.js'
import { rays } from './nagaEffects.js'
import { groundMark } from './nagaSkills.js'
import { flare } from './nagaBreath.js'

const {sin}=Math
const {smoothstep,clamp}=T.MathUtils
const rose=0xff154e,foam=0x50ecff

// 预警使用与判定相同的矩形。潮头沿光带前进，到达栈桥尽头时整条路径同时结算。
function tide(root) {
  const u={progress:{value:0},span:{value:0},flash:{value:0}}
  const lane=groundMark(root,'aidLane',1,u,`
    uniform float progress,span,flash;
    void main() {
      if(length(world)>arena+.02)discard;
      float x=abs(p.x)*2.;
      float z=p.y+.5;
      float rim=line(x-.963,.025)+line((abs(p.y)-.5)*span+.04,.033);
      float foam=line(z-progress,.026);
      float arc=fract(z*span*.54+x*.31+.5)-.5;
      float arrows=line(arc,.036)*(1.-smoothstep(.49,.67,x));
      float charge=1.-smoothstep(progress-.06,progress+.03,z);
      vec3 sea=mix(vec3(.04,.14,.55),vec3(0.,.64,.88),charge);
      vec3 tint=mix(sea,vec3(.97,.26,.17),smoothstep(.74,.95,x));
      tint+=vec3(.44,.95,1.)*(arrows+foam+flash)+rim;
      gl_FragColor=vec4(tint,min(1.,.31+.14*charge+.27*flash+arrows+rim+.39*foam));
      #include <colorspace_fragment>
    }`)
  lane.renderOrder=2
  return (g,end,progress,flash)=>{
    lane.visible=!!end
    if(!end)return
    const dx=end.x-g.x,dz=end.z-g.z
    u.span.value=Math.hypot(dx,dz)
    u.progress.value=progress
    u.flash.value=flash
    lane.scale.set(2*AID.halfWidth,1,u.span.value)
    lane.position.set(g.x+dx/2,.086,g.z+dz/2)
    lane.rotation.y=Math.atan2(dx,dz)
  }
}

// 只标记站在危险区的猎人，准星中间留空，队友的金色菱形仍可辨认。
function dangerMark(root,seat) {
  const mark=new T.Mesh(new T.PlaneGeometry(.94,.94),new T.ShaderMaterial({
    depthTest:false,depthWrite:false,transparent:true,
    vertexShader:`
      varying vec2 p;
      void main() {
        p=uv*2.-1.;
        vec4 center=modelViewMatrix[3];
        center.xy+=position.xy*clamp(-center.z/12.,.72,2.);
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 p;
      void main() {
        float r=length(p),axis=min(abs(p.x),abs(p.y));
        float ring=max(abs(r-.64)-.072,.12-axis);
        float tick=max(abs(r-.75)-.21,axis-.048);
        float d=min(ring,tick);
        float aa=max(.015,fwidth(d));
        vec3 color=mix(vec3(1.,.94,.66),vec3(1.,.035,.008),smoothstep(-.04,.01,d));
        gl_FragColor=vec4(color,1.-smoothstep(.045,.045+aa,d));
        #include <colorspace_fragment>
      }`,
  }))
  mark.name='aidDanger'+seat
  mark.renderOrder=22
  root.add(mark)
  return (state,p,winding)=>{
    mark.visible=!!(winding && p?.hp && inAidArea(state,p))
    if(mark.visible)mark.position.set(p.x,2.66,p.z)
  }
}

// 血咒只在落点判伤。用短尾迹标明飞行方向，即使目标已经出圈也完整播放炸开的过程。
function bloodCurse(root,beam,fx,reduced) {
  const mark=hauntMark(root,'aidCurse',AID.radius,rose,'fang')
  const orb=flare(root,'aidBloodOrb')
  const a=new T.Vector3(),b=new T.Vector3(),end=new T.Vector3()
  let lastImpact
  return (c,mouth,time,t,charge,flash)=>{
    mark(c,t,charge+flash,charge)
    if(!c)return orb(mouth,0,0,rose,t)
    end.set(c.x,.17,c.z)
    const launch=c.at+AID.curse.launch
    if(time<launch)return orb(mouth,1.25,(time-c.at)/AID.curse.launch,rose,t)
    if(c.resolved || time>=c.hitAt) {
      if(lastImpact!==c.at) {
        lastImpact=c.at
        fx.burst(end,'land',rose)
      }
      orb(end,2.2,flash,rose,t)
      beam(a.set(c.x,3.1,c.z),end,.95,rose,.85*flash)
      return
    }
    // 沿抛物线越过场上角色，按战斗时钟定位，联机中途收到快照也能落在同一帧。
    const flight=(time-launch)/(c.hitAt-launch)
    const arc=(v,u)=>{
      v.lerpVectors(mouth,end,u)
      v.y+=6.8*u*(1-u)
    }
    arc(a,flight)
    orb(a,1.55,1.15,rose,t)
    if(reduced)return
    for(let i=1;i<=10;i++) {
      const u=Math.max(0,flight-i*.032)
      arc(b,u)
      const fade=1-i/11
      beam(a,b,.12+.48*fade,rose,.93*fade)
      if(u===0)break
      a.copy(b)
    }
  }
}

// 援军只带头部、门环和本次助战技能。不注册战斗席位，也不创建后续关卡的灯、躯体或湖面。
function apparition(scene,dragon,reduced,fx) {
  const root=new T.Group(),portal=new T.Group()
  const naga=dragon && createNagaHead(),ghost=!dragon && createPenanggalHead()
  const head=dragon?naga.head:ghost.model
  const reveal=revealHunters(head)
  const tint=dragon?foam:rose
  const halo=groundRing(dragon?1.34:1.01,tint)
  halo.rotation.x=0
  halo.position.set(0,0,-.45)
  portal.add(head,halo)
  root.name='aidGuest'
  root.add(portal)
  scene.add(root)
  const lane=dragon && tide(root)
  const spark=dragon && flare(root,'aidSpark')
  const warnSelf=dangerMark(root,0),warnMate=dangerMark(root,1)
  const {mesh,beam}=rays(root,dragon?1:10)
  mesh.name='aidRays'
  const curse=!dragon && bloodCurse(root,beam,fx,reduced)
  const mouth=new T.Vector3(),target=new T.Vector3()
  let wounds,pulse=-1
  function update(state) {
    const {aid:a,time}=state,g=a.guest,c=g.cast
    const winding=c && !c.resolved && time<c.hitAt
    warnSelf(state,state.player,winding)
    warnMate(state,state.partner,winding)
    const t=reduced?0:time
    const size=smoothstep(time-g.start,0,.47)*smoothstep(g.until-time,0,.42)
    const charge=c?clamp((time-c.at)/(c.hitAt-c.at),0,1):0
    const flash=c && (c.resolved || time>=c.hitAt) ? 1-smoothstep(time-c.hitAt,0,.35):0
    if(wounds!==undefined && wounds<a.wounds)pulse=time
    wounds=a.wounds
    const hit=1-smoothstep(time-pulse,0,.24)
    portal.position.set(g.x,(dragon?2.73:2.28)+.13*sin(3*t)+.18*charge,g.z)
    portal.rotation.y=g.yaw
    portal.scale.setScalar(Math.max(.001,size))
    halo.rotation.z=.43*t
    // 反噬只在援军自身的法环上闪金光，不向主将发射光束。
    halo.material.uniforms.tint.value.setHex(hit>0?0xffc664:tint)
    halo.material.uniforms.intensity.value=.76+.36*charge+hit
    head.scale.setScalar(dragon?.49:.86)
    head.rotation.set(.11-.19*charge+.37*flash,.05*sin(1.7*t),.072*sin(2.4*t))
    head.position.z=.22*flash
    if(dragon) {
      naga.jaw.rotation.x=.14+.32*charge+.19*flash
      naga.whiskers.forEach((w,i)=>w.rotation.x=.13*sin(3*t+i)-.29*charge)
    } else {
      if(c && !reduced) {
        const cast=1-smoothstep(Math.abs(time-c.at-AID.curse.launch),0,.26)
        head.position.z=.46*cast
        head.rotation.x+=.42*cast
      }
      ghost.silkMotion(t,.34+.39*flash,.15*sin(t*2.5))
      ghost.fire.emissive.setHex(rose)
      ghost.fire.emissiveIntensity=1+charge*1.63
    }
    reveal(state,null,t,charge,0,0)
    head.localToWorld(mouth.set(0,dragon?-.68:-.3,dragon?1.86:.63))
    mesh.count=0
    if(dragon) {
      const end=c && aidEnd(g,c)
      lane(g,end,charge,flash)
      spark(mouth,1.26,(charge*.57+flash)*size,tint,t)
      if(end && flash>0)beam(mouth,target.set(end.x,.17,end.z),1.18,tint,.91*flash)
    } else curse(c,mouth,time,t,charge,flash)
    mesh.visible=mesh.count>0
    if(mesh.visible)mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  }
  return {root,update,portal,tint}
}

export function aidEffects(scene,fx,reduced) {
  let actor
  return state=>{
    if(!state?.aid?.guest || state.status!=='playing') {
      if(!actor)return
      if(state)fx.burst(actor.portal.position,'shatter',actor.tint)
      actor.root.removeFromParent()
      disposeModel(actor.root)
      actor=undefined
      return
    }
    actor??=apparition(scene,state.aid.stage===3,reduced,fx)
    actor.update(state)
  }
}
