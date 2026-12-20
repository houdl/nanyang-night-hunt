import * as T from 'three'
import { AID, aidEnd } from '../game/aid.ts'
import { groundRing, disposeModel } from './surfaces.js'
import { createPenanggalHead } from './penanggal.js'
import { hauntMark } from './hauntMarks.js'
import { createNagaHead, revealHunters } from './naga.js'
import { rays } from './nagaEffects.js'
import { groundMark } from './nagaSkills.js'
import { flare } from './nagaBreath.js'

const {sin,PI}=Math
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

// 援军只带头部、门环和本次助战技能。不注册战斗席位，也不创建后续关卡的灯、躯体或湖面。
function apparition(scene,dragon,reduced) {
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
  const curse=!dragon && hauntMark(root,'aidCurse',AID.radius,rose,'fang')
  const spark=flare(root,'aidSpark')
  const {mesh,beam}=rays(root,4)
  mesh.name='aidRays'
  const mouth=new T.Vector3(),target=new T.Vector3(),tip=new T.Vector3()
  const link=new T.Vector3()
  let wounds,pulse=-1
  function update(state) {
    const {aid:a,time,boss}=state,g=a.guest,c=g.cast
    const t=reduced?0:time
    const size=smoothstep(time-g.start,0,.47)*smoothstep(g.until-time,0,.42)
    const charge=c?clamp((time-c.at)/(c.hitAt-c.at),0,1):0
    const flash=c && time>=c.hitAt ? 1-smoothstep(time-c.hitAt,0,.35):0
    if(wounds!==undefined && wounds<a.wounds)pulse=time
    wounds=a.wounds
    const hit=1-smoothstep(time-pulse,0,.24)
    portal.position.set(g.x,(dragon?2.73:2.28)+.13*sin(3*t)+.18*charge,g.z)
    portal.rotation.y=g.yaw
    portal.scale.setScalar(Math.max(.001,size))
    halo.rotation.z=.43*t
    halo.material.uniforms.intensity.value=.76+.36*charge+hit
    head.scale.setScalar(dragon?.49:.86)
    head.rotation.set(.11-.19*charge+.37*flash,.05*sin(1.7*t),.072*sin(2.4*t))
    head.position.z=.22*flash
    if(dragon) {
      naga.jaw.rotation.x=.14+.32*charge+.19*flash
      naga.whiskers.forEach((w,i)=>w.rotation.x=.13*sin(3*t+i)-.29*charge)
    } else {
      ghost.silkMotion(t,.34+.39*flash,.15*sin(t*2.5))
      ghost.fire.emissive.setHex(rose)
      ghost.fire.emissiveIntensity=1+charge*1.63
    }
    reveal(state,null,t,charge,0,0)
    const end=c && (dragon?aidEnd(g,c):c)
    if(dragon)lane(g,end,charge,flash)
    else curse(c,t,charge+flash,charge)
    head.localToWorld(mouth.set(0,dragon?-.68:-.3,dragon?1.86:.63))
    spark(mouth,dragon?1.26:.86,(charge*.57+hit*.37+flash)*size,tint,t)
    // 反噬时亮起从主将通往援军的金线。受击和危险区使用模拟秒数，暂停或重连不重播。
    mesh.count=0
    if(hit>0)beam(link.set(boss.x,1.58,boss.z),portal.position,.19,0xffc664,.63*hit)
    if(end && flash>0) {
      target.set(end.x,.17,end.z)
      beam(mouth,target,dragon?1.18:.49,tint,.91*flash)
      if(!dragon)beam(target,tip.set(end.x,3.1,end.z),.95,tint,.68*flash)
    }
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
    actor??=apparition(scene,state.aid.stage===3,reduced)
    actor.update(state)
  }
}
