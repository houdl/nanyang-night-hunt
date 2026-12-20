import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'
import { LAKE } from '../game/lake.ts'
import { groundMark,fluidSurface } from './nagaSkills.js'

const {sin,cos,PI}=Math
const {smoothstep}=T.MathUtils

// 沿龙口到落点建立局部坐标，火柱在靠近地面时压扁，外焰、火心和火星有不同的流速。
function plume() {
  const uniforms={width:{value:1},hunters:{value:[new T.Vector3(),new T.Vector3()]},start:{value:new T.Vector3()},end:{value:new T.Vector3()},clock:{value:0},power:{value:0}}
  const mesh=new T.Mesh(new T.PlaneGeometry(1,1,32,48),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,uniforms,
    vertexShader:`
      uniform vec3 start,end;
      uniform float clock,width;
      varying vec3 stream;
      varying float edge;
      varying vec3 eye;
      void main(){
        float s=uv.y;
        vec3 axis=end-start;
        vec3 side=normalize(vec3(axis.z+.0001,0.,-axis.x));
        vec3 top=normalize(cross(axis,side));
        float a=uv.x*6.2831853;
        vec2 d=vec2(cos(a),sin(a));
        float w=sin(a*4.+s*21.-clock*13.)*.11+sin(a*7.-s*47.+clock*21.)*.079;
        float r=mix(.24,width,s)*(.88+w+.12*cos(s*34.-clock*18.));
        vec3 p=mix(start,end,s);
        p.y-=.75*sin(s*3.14159);
        p+=side*(d.x*r+.07*sin(s*16.-clock*11.))+top*d.y*min(1.,r*.87);
        edge=abs(dot(normalize(cameraPosition-p),side*d.x+top*d.y));
        stream=vec3(d,s);
        eye=(viewMatrix*vec4(p,1.)).xyz;
        gl_Position=projectionMatrix*vec4(eye,1.);
      }`,
    fragmentShader:`
      uniform float clock,power;
      varying vec3 stream;
      varying float edge;
      varying vec3 eye;
      ${fluidSurface}
      void main(){
        float s=stream.z;
        vec2 q=stream.xy*3.1+vec2(1.4*s,9.*s-clock*5.8);
        float swirl=ripple(q+ripple(q*2.1+clock*.72));
        float heat=.46*swirl+.31*ripple(q*2.64-clock)+.23*ripple(q*5.8);
        float a=heat+.68*edge-.36*s+.29*exp(-s*5.);
        vec3 ember=mix(vec3(.79,.093,.018),vec3(1.,.395,.033),smoothstep(.29,.72,a));
        vec3 fire=mix(ember,vec3(1.,.867,.223),smoothstep(.63,.94,a));
        fire=mix(fire,vec3(1.,1.,.94),smoothstep(.92,1.21,a));
        float alpha=smoothstep(.36,.72,a)*power*(1.-smoothstep(.8,1.,s));
        float visible=min(reveal(hunters[0]),reveal(hunters[1]));
        gl_FragColor=vec4(fire,alpha*mix(.115,.91,visible));
      }`,
  }))
  mesh.name='nagaFlame'
  mesh.renderOrder=2
  mesh.material.forceSinglePass=true
  mesh.frustumCulled=false
  return mesh
}

// 发光的火种和终结技命中点都跟随关节，不依赖单一机位或屏幕后处理。
export function flare(root,name) {
  const uniforms={tint:{value:new T.Color()},power:{value:1},radius:{value:1},clock:{value:0}}
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms,
    vertexShader:`
      uniform float radius;
      varying vec2 p;
      void main(){
        p=position.xy;
        vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
        center.xy+=radius*p;
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform vec3 tint;
      uniform float power,clock;
      void main(){
        float r=length(p);
        float a=atan(p.y,p.x);
        float w=.19+.012*sin(a*5.+clock*8.)+.008*sin(a*8.-clock*5.);
        float spark=exp(-abs(r-w)*93.);
        float core=1.-smoothstep(.048,w,r);
        float flare=exp(-abs(p.y)*87.-abs(p.x)*3.7);
        float corona=exp(-r*4.4)*(.88+.26*pow(abs(cos(a*7.+clock)),4.));
        gl_FragColor=vec4(tint*(spark*.58+corona*1.68+flare)+vec3(core),power*(1.-smoothstep(.74,1.,r)));
      }`,
  }))
  mesh.name=name
  mesh.frustumCulled=false
  mesh.renderOrder=4
  mesh.visible=false
  root.add(mesh)
  return (point,radius,power,tint,t)=>{
    mesh.visible=power>.005
    if(!mesh.visible)return
    mesh.position.copy(point)
    uniforms.radius.value=radius
    uniforms.tint.value.setHex(tint)
    uniforms.power.value=power
    uniforms.clock.value=t
  }
}

// 扇面只标出当前的伤害角。金箭头沿剩余扫角排布，跟随朝向转动，最后一刻收短。
function breathCone(root,u) {
  return groundMark(root,'nagaBreathCone',4*ARENA_RADIUS,u,`
    uniform float breathHalf,sweep,progress,release,clock,arc;
    void main(){
      if(length(world)>arena)discard;
      float a=atan(p.x,p.y);
      float v=a*sign(sweep);
      float r=length(p);
      float d=(breathHalf-abs(a))*r;
      float aa=max(.008,.62*fwidth(d));
      float hit=smoothstep(-aa,aa,d);
      float rim=line(d-.065,.065);
      float path=sin(r*4.2-1.74*cos(a*16.)-clock*7.);
      float flare=smoothstep(.79,1.,path);
      float charge=mix(progress,1.,release);
      vec3 base=mix(vec3(.57,.008,.012),vec3(1.,.124,.015),charge);
      vec3 heat=base+vec3(.42,.24,.047)*flare+vec3(.37,.77,.34)*rim;
      float alpha=hit*(.31+.23*charge+.21*flare+.4*rim);
      float s=abs(sweep);
      float inset=abs(r-arc);
      float strip=line(inset,.046)*step(breathHalf,v)*step(v,s);
      float arrow=0.;
      for(int i=0;i<4;i++){
        float along=(s-v)*arc-float(i)*1.47;
        if(v>breathHalf && along>-.14 && along<.75)
          arrow+=line(along-inset*1.24,.128)*(1.-smoothstep(.39,.54,inset));
      }
      float trail=max(.7*strip,arrow);
      heat=mix(heat,vec3(1.,.79,.19),trail);
      gl_FragColor=vec4(heat,min(1.,alpha+trail));
      #include <colorspace_fragment>
    }`)
}

export function nagaBreath(root,beam,reduced) {
  const mark={breathHalf:{value:LAKE.breathHalf},sweep:{value:0},arc:{value:0},
    clock:{value:0},progress:{value:0},release:{value:0}}
  const cone=breathCone(root,mark)
  const flame=plume()
  const glow=flare(root,'nagaFireball')
  const lamp=new T.PointLight(0xff6216,0,6,1.5)
  lamp.name='nagaFireLight'
  root.add(flame,lamp)
  const u=flame.material.uniforms
  const a=new T.Vector3(),b=new T.Vector3(),end=u.end.value,start=u.start.value
  return (state,mouth,t,active)=>{
    const {boss,lake}=state
    const launch=boss.action==='pounce'
    cone.visible=active
    flame.visible=active && launch
    if(!active){glow(null,0,0);lamp.intensity=0;return}
    const origin=lake.origin??boss
    cone.position.set(origin.x,.079,origin.z)
    cone.rotation.y=boss.yaw
    mark.arc.value=Math.min(4.75,ARENA_RADIUS-Math.hypot(origin.x,origin.z)-.6)
    mark.sweep.value=(lake.sweep??0)*(launch?1-boss.progress:1)
    mark.clock.value=t
    mark.progress.value=boss.progress
    mark.release.value=launch?1:0
    const power=launch?1:.26+.74*smoothstep(boss.progress,0,.89)
    lamp.intensity=power*(reduced?1.34:launch?7.8:4.9)
    end.set(boss.targetX,.52,boss.targetZ)
    u.width.value=Math.tan(LAKE.breathHalf)*Math.hypot(end.x-origin.x,end.z-origin.z)
    start.copy(mouth).lerp(end,Math.min(.25,.36/Math.max(.1,mouth.distanceTo(end))))
    lamp.position.copy(start)
    glow(start,(launch?2.47:2.87)*(.29+.71*power),power,0xff7e21,t)
    if(!launch) {
      // 火星逆向汇聚，临近释放时贴近口部收束。
      const n=reduced?8:42
      for(let i=0;i<n;i++) {
        const f=(i*.618+t*1.14)%1
        const angle=i*2.4+t*3.6
        const point=(v,out)=>{
          const r=(1-v)*(1.8+.45*sin(i*3.15))+.3
          return out.set(cos(angle+v)*r,sin(angle+v)*r,.64*sin(i*29)*r).add(start)
        }
        beam(point(f,a),point(f+.11,b),.064+.17*f,i%3?0xff7119:0xffdd67,power*sin(PI*f))
      }
      return
    }
    u.hunters.value[0].set(state.player.x,1.23,state.player.z)
    u.hunters.value[1].set(state.partner.x,1.23,state.partner.z)
    u.clock.value=t
    u.power.value=power*(reduced?.59:.93)
    const dx=end.x-start.x,dz=end.z-start.z,length=Math.hypot(dx,dz)||1
    const n=reduced?14:84
    for(let j=0;j<n;j++){
      const f=(j*.618+t*1.84)%1,angle=j*2.4+t*4
      const side=cos(angle)*(.84+.19*sin(j*4.79))
      const point=(v,out)=>{
        const r=.29+u.width.value*v
        out.copy(start).lerp(end,v)
        out.x+=side*r*dz/length
        out.z-=side*r*dx/length
        out.y=Math.max(.14,out.y+(.37+sin(angle))*Math.min(r,1.52))
        return out
      }
      beam(point(f,a),point(Math.min(1,f+(j%3?.021:.098)),b),j%3?.116:.356,j%3?0xffbd35:0xff520e,power*.91*sin(PI*f))
    }
  }
}
