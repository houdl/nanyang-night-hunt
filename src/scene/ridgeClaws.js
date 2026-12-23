import * as T from 'three'
import { RIDGE } from '../game/ridge.ts'

const {PI}=Math

// 与碰撞检测相同的胶囊。即使目标与虎人重叠，预警仍显示两端的圆形范围。
function path(){
  const length={value:0},lock={value:0},progress={value:0},clock={value:0}
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1).rotateX(-PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{reach:length,halfWidth:{value:RIDGE.width/2},lock,progress,clock},
    vertexShader:`
      varying vec2 p;
      uniform float halfWidth,reach;
      void main(){
        p=position.xz*vec2(2.*halfWidth,reach+2.*halfWidth);
        p.y+=.5*reach;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p.x,0.,p.y,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float halfWidth,reach,lock,progress,clock;
      void main(){
        float d=length(vec2(p.x,p.y-clamp(p.y,0.,reach)));
        float edge=halfWidth-d;
        if(edge<0.)discard;
        float arrow=abs(fract((p.y+.47*abs(p.x)-clock*2.5)*.54)-.5);
        float mark=(1.-smoothstep(.046,.066,arrow))*(1.-smoothstep(.47,.58,abs(p.x)))*step(.0,p.y)*step(p.y,reach);
        float trim=(1.-smoothstep(.059,.093,edge))+.48*exp(-edge*8.);
        vec3 fill=mix(vec3(.47,.057,.73),vec3(1.,.034,.008),lock);
        vec3 bright=mix(vec3(1.,.48,.97),vec3(1.,.58,.14),lock);
        gl_FragColor=vec4(mix(fill,bright,trim)+mark,.32+.38*progress+trim+mark);
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='tigerPounce'
  mesh.frustumCulled=false
  mesh.renderOrder=-2
  return {mesh,update(b,time){
    const dx=b.targetX-b.x,dz=b.targetZ-b.z
    mesh.position.set(b.x,.038,b.z)
    mesh.rotation.y=Math.atan2(dx,dz)
    length.value=Math.hypot(dx,dz)
    lock.value=+(b.action==='pounce'||b.progress>=RIDGE.lockAt)
    progress.value=b.action==='pounce'?1:b.progress
    clock.value=time
  }}
}

// 三道爪痕悬在目标头顶，第三扑瞄准石柱时外圈转金；撞柱后在虎人头顶留下星晕。
function omen(){
  const mark=new T.Mesh(new T.PlaneGeometry(1,1),new T.ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:false,
    uniforms:{strike:{value:1},aimed:{value:0},stun:{value:0},clock:{value:0}},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=2.*position.xy;
        vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
        center.xy+=position.xy*clamp(-center.z*.062,.69,1.8);
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float strike,aimed,stun,clock;
      void main(){
        float r=length(p);
        vec3 gold=vec3(1.,.72,.19);
        if(stun>.5){
          vec2 v=vec2(p.x,p.y*2.);
          float a=atan(v.y,v.x)+clock*2.2;
          float star=abs(length(v)-.68)+.38*abs(sin(a*1.5));
          float alpha=(1.-smoothstep(.17,.28,star))+.65*exp(-abs(length(v)-.68)*19.);
          gl_FragColor=vec4(gold*1.25,alpha);
        }else{
          vec3 glow=mix(vec3(1.,.18,.045),gold,aimed);
          vec3 fill=mix(vec3(.072,.018,.056),glow,smoothstep(.69,.76,r));
          for(int i=0;i<3;i++){
            float f=float(i)-1.;
            float v=p.y+.055*f;
            float w=max(0.,1.-3.4*v*v);
            float d=abs(p.x-.31*f-.32*v+.29*v*v);
            float alpha=(1.-smoothstep(.062*w,.113*w+.013,d))*step(.01,w);
            fill=mix(fill,strike>float(i)?gold*1.24:vec3(.36,.16,.24),alpha);
          }
          gl_FragColor=vec4(fill,1.-smoothstep(.79,.96,r));
        }
        #include <colorspace_fragment>
      }`,
  }))
  mark.name='ridgeClaws'
  mark.renderOrder=24
  return mark
}

export function createClaws(root,reduced){
  const route=path(),mark=omen()
  const wave=new T.Mesh(new T.RingGeometry(.67,1,44),new T.MeshBasicMaterial({
    color:0xffdb8e,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  }))
  wave.rotation.x=-PI/2
  wave.name='ridgeShock'
  root.add(route.mesh,mark,wave)
  return (b,state,time,pose,flash)=>{
    const {phase,pillar,strike}=state.ridge
    const active=!pose && state.status==='playing' && b.hp>0
    const stunned=phase==='exposed'
    route.mesh.visible=active && (phase==='windup'||phase==='pounce')
    if(route.mesh.visible)route.update(b,time)
    mark.visible=active && (phase==='windup'||stunned)
    if(mark.visible){
      const p=stunned?b:b.targetSeat?state.partner:state.player
      if(stunned)mark.position.set(p.x+Math.sin(b.yaw),2.43,p.z+Math.cos(b.yaw))
      else mark.position.set(p.x,3.11,p.z)
      const u=mark.material.uniforms
      u.strike.value=strike
      u.aimed.value=+(pillar!==null)
      u.stun.value=+stunned
      u.clock.value=time
    }
    wave.visible=active&&!reduced&&(flash>.04 || (stunned && b.progress<.16))
    if(wave.visible){
      const f=stunned?b.progress/.16:b.progress
      wave.position.set(b.x,.065,b.z)
      wave.material.opacity=stunned?1-f:flash*.76
      wave.scale.setScalar(.93+2.65*f)
    }
  }
}
