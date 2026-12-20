import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'
import { LAKE } from '../game/lake.ts'

const {sin,cos,PI}=Math
const {smoothstep,lerp}=T.MathUtils
const ice=0x89eaff,iris=0xa174ff,jade=0x42ffcc,foam=0xbbffff

// 纹样用局部米制坐标绘制，场边裁切始终使用世界坐标。低机位下远端细线按像素宽度抗锯齿。
export function groundMark(root,name,size,uniforms,fragment) {
  const mesh=new T.Mesh(new T.PlaneGeometry(size,size).rotateX(-PI/2),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 p,world;
      void main(){
        p=position.xz;
        world=(modelMatrix*vec4(position,1.)).xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p,world;
      const float arena=${ARENA_RADIUS.toFixed(2)};
      float line(float d,float w){
        float aa=max(.004,.6*fwidth(d));
        return 1.-smoothstep(w-aa,w+aa,abs(d));
      }
    `+fragment,
  }))
  mesh.name=name
  mesh.visible=false
  mesh.position.y=.079
  mesh.renderOrder=1
  root.add(mesh)
  return mesh
}

// 浪墙和火焰共用流动噪声。猎人周围的淡出区域按相机投影计算，旋转镜头后仍然可见。
export const fluidSurface=`
  uniform vec3 hunters[2];
  float reveal(vec3 hunter){
    vec3 c=(viewMatrix*vec4(hunter,1.)).xyz;
    vec3 d=eye*(c.z/min(-.01,eye.z))-c;
    return smoothstep(.44,1.24,length(d.xy*vec2(1.,.68)));
  }
  float hash(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1431,.1187,.1193));
    q+=dot(q,q.yzx+31.7);
    return fract((q.x+q.y)*q.z);
  }
  float ripple(vec2 p){
    vec2 i=floor(p),v=fract(p);
    v=v*v*(3.-2.*v);
    return mix(mix(hash(i),hash(i+vec2(1.,0.)),v.x),
               mix(hash(i+vec2(0.,1.)),hash(i+1.),v.x),v.y);
  }
`

// 深渊内圈冒出赤金色涡沿，外圈的水纹与浮沫顺同一条螺旋线往下沉。
function whirlpool(root,beam,reduced) {
  const {vortexRadius,pullRadius}=LAKE
  const uniforms={vortexRadius:{value:vortexRadius},pullRadius:{value:pullRadius},
    clock:{value:0},charge:{value:0},release:{value:0}}
  const spiral=`
    uniform float vortexRadius,pullRadius,clock,charge,release;
    float turn(float r){return clock*1.58-2.32*log(1.+r);}
  `
  const pool=groundMark(root,'nagaVortex',pullRadius*2+.2,uniforms,spiral+`
    void main(){
      float r=length(p);
      if(r>pullRadius+.08 || length(world)>arena+.2)discard;
      float a=atan(p.y,p.x);
      float v=a-turn(r);
      float depth=clamp(r/vortexRadius,.0,1.);
      float whitecap=sin(4.*v+.16*sin(9.*v+clock*2.));
      float streak=sin(17.*v+2.1*whitecap+r*2.2+clock*3.);
      float spin=smoothstep(.14,1.,whitecap)*(.6+.4*streak);
      float tide=sin(4.3*r+clock*6.7-a*3.+1.4*whitecap);
      float surge=smoothstep(.86,1.,tide);
      float edge=line(r-pullRadius+.052,.035);
      float current=1.-smoothstep(vortexRadius,pullRadius,r);
      vec3 blue=mix(vec3(.006,.051,.2),vec3(.021,.58,.77),spin);
      blue+=vec3(.47,.86,1.)*(surge*spin+.64*edge);
      float alpha=(.085+.28*spin+.22*current+.27*surge*current+.61*edge)*(.73+.27*charge);
      float inset=vortexRadius-r;
      float core=smoothstep(-.034,.034,inset);
      float glow=exp(-abs(inset)*3.1);
      float rim=line(inset-.07,.07);
      float fill=line(inset-vortexRadius*(1.-charge),.037)*(1.-release);
      float falls=depth*depth*(.24+.61*spin+.4*surge);
      vec3 dark=vec3(.006,.001,.034)+vec3(.59,.016,.135)*falls;
      dark+=vec3(.59,.038,.012)*glow+vec3(1.,.71,.24)*(rim+.66*fill);
      vec3 color=mix(blue,dark,core);
      gl_FragColor=vec4(color,mix(alpha,.91+.08*rim,core));
      #include <colorspace_fragment>
    }`)
  // 水带沿四道旋臂拱起，接近黑色涡眼时回落，始终留出猎人的上半身。
  const curls=new T.InstancedMesh(new T.PlaneGeometry(1,1,4,56),new T.ShaderMaterial({
    uniforms,transparent:true,side:T.DoubleSide,depthWrite:false,forceSinglePass:true,
    vertexShader:spiral+`
      varying vec2 flow;
      void main(){
        float f=uv.y,h=uv.x,i=float(gl_InstanceID);
        float r=mix(.19,1.23*vortexRadius,f);
        float a=turn(r)+1.5707963*i-.35+.32*h;
        float surge=sin(3.14159*f)*(.86+.2*sin(f*13.+i+clock*3.));
        float rise=.32*charge+.71*release;
        float y=.09+h*surge*rise*(1.+.17*sin(32.*f-clock*4.+i));
        vec3 loc=vec3(cos(a)*r,y,sin(a)*r);
        flow=vec2(f,h);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(loc,1.);
      }`,
    fragmentShader:spiral+`
      varying vec2 flow;
      void main(){
        float f=flow.x,h=flow.y;
        float ripple=sin(f*31.+clock*5.+h*9.);
        float froth=smoothstep(.82,1.02,h+.076*ripple);
        float vein=.5+.5*sin(17.*h+1.7*ripple+clock*3.);
        vec3 col=mix(vec3(.19,.011,.46),vec3(.012,.45,.65),f);
        col=mix(col,vec3(.78,1.,1.),froth);
        gl_FragColor=vec4(col,sin(f*3.14159)*(.19+.2*vein+.48*froth)*charge);
        #include <colorspace_fragment>
      }`,
  }),4)
  curls.name='nagaVortexCrest'
  curls.visible=false
  curls.frustumCulled=false
  curls.renderOrder=2
  root.add(curls)
  const a=new T.Vector3(),b=new T.Vector3()
  return (boss,t,active)=>{
    pool.visible=active
    curls.visible=active && !reduced
    if(!active)return
    const launch=boss.action==='pounce'
    const charge=launch?1:.25+.75*boss.progress
    pool.position.set(boss.targetX,.079,boss.targetZ)
    curls.position.copy(pool.position)
    uniforms.charge.value=charge
    uniforms.release.value=launch?1:0
    uniforms.clock.value=t
    if(reduced)return
    for(let i=0;i<96;i++){
      const f=(i*.618+t*.46)%1
      const point=(out,age)=>{
        const r=lerp(pullRadius,.34,age)
        const angle=t*1.58-2.32*Math.log1p(r)+i*2.4
        const lift=.17+charge*(.19+.17*sin(i*5.1))*sin(age*PI)
        return out.set(boss.targetX+r*cos(angle),lift,boss.targetZ+r*sin(angle))
      }
      point(a,f)
      if(Math.hypot(a.x,a.z)>ARENA_RADIUS)continue
      point(b,Math.min(1,f+(i%3?.012:.043)))
      beam(a,b,i%3?.117:.27,f>.75?iris:foam,charge*.63*sin(f*PI))
    }
  }
}

// 脚下倒计时与拉开方向分开表达。紫色外圈随剩余时间缩短，双箭头始终背向队友。
function lightning(root,beam,reduced) {
  const uniforms={progress:{value:0},tension:{value:0},clock:{value:0}}
  const rings=[0,1].map(i=>groundMark(root,'nagaChain'+i,5.1,uniforms,`
    uniform float progress,tension,clock;
    void main(){
      float r=length(p),a=atan(p.x,p.y);
      float left=1.-smoothstep(1.-progress,1.016-progress,fract(a/6.2831853));
      float band=line(r-1.07,.067);
      float ticks=line(r-.857,.044)*step(.65,fract(a*3.81972));
      float v=abs(p.x);
      float slide=.12*sin(clock*5.);
      float d=p.y+v*.76-slide;
      float arrow=(line(d-1.58,.109)+line(d-1.98,.115))*(1.-smoothstep(.47,.59,v));
      float glow=exp(-abs(r-1.05)*4.);
      vec3 tint=mix(vec3(.42,.107,1.),vec3(1.,.044,.16),progress*progress);
      vec3 color=tint*(.41+.9*glow)+vec3(.68,.72,1.)*(left*band+ticks);
      color+=mix(vec3(.29,.91,1.),vec3(.47,1.,.56),tension)*arrow;
      gl_FragColor=vec4(color,min(1.,.42*glow+.76*left*band+.78*ticks+.98*arrow));
      #include <colorspace_fragment>
    }`))
  const a=new T.Vector3(),b=new T.Vector3(),tip=new T.Vector3()
  return (state,t,active)=>{
    const {player,partner,boss,lake}=state
    for(const ring of rings)ring.visible=false
    if(!active || !partner)return
    const launch=boss.action==='pounce'
    const pair=player.hp && partner.hp
    const d=Math.hypot(partner.x-player.x,partner.z-player.z)
    if(!launch && (!pair || d>=LAKE.linkDistance))return
    if(lake.success && !pair)return
    const f=boss.progress
    const tension=Math.min(1,d/LAKE.linkDistance)
    const yaw=Math.atan2(partner.x-player.x,partner.z-player.z)
    uniforms.tension.value=tension
    uniforms.progress.value=f
    uniforms.clock.value=t
    // 拉紧时浮在上方的主链逐步绷直。断链两端向各自猎人缩回，间隙从中点开始扩大。
    const snapped=launch && lake.success
    const fade=launch?1-smoothstep(f,.16,1):1
    const strength=fade*(reduced?.48:.87)
    const retract=snapped?.09+.91*(1-(1-f)**3):0
    const color=snapped?jade:f>.76 && !launch?0xff99d8:ice
    // 释放后两人仍能跑动，给两个落点各预留 80 束光。
    const steps=T.MathUtils.clamp(Math.ceil(d*2.5),6,24)
    for(let i=0;i<2;i++){
      const p=i?partner:player
      const ring=rings[i]
      ring.visible=!launch
      ring.position.set(p.x,.09,p.z)
      ring.rotation.y=yaw+(i?0:PI)
      const reach=(1-retract)*.5
      for(let j=0;j<(reduced?1:3);j++){
        a.set(p.x,1.16,p.z)
        for(let k=1;k<=steps;k++){
          const at=i?1-reach*k/steps:reach*k/steps
          const phase=at*PI*5+j*PI-t*7
          const curl=sin(at*PI)
          const jitter=sin(at*143+sin(t*8)*3+j)
          const offset=curl*((j?.225*cos(phase):0)+.096*jitter)
          b.set(lerp(player.x,partner.x,at)+cos(yaw)*offset,
            1.16+curl*(1.04-.68*tension+.124*sin(197*at+t*8)+(j?.24*sin(phase):0)),
            lerp(player.z,partner.z,at)-sin(yaw)*offset)
          beam(a,b,j?.15:.32,j?iris:color,strength*(j?.65:1))
          if(j===0)beam(a,b,1.04,snapped?jade:iris,strength*.147)
          a.copy(b)
        }
        if(!j)tip.copy(a)
      }
      if(!launch || reduced)continue
      if(!snapped)strike(p,i,f,strength,beam)
      // 破链时只在两个断端迸出青色碎光，未能分开时则在两人脚下炸开。
      else for(let k=0;k<21;k++){
        const angle=k*2.4
        const r=(.21+f*1.76)*(.62+.32*sin(k*6.71))
        const spark=(v,out)=>out.set(tip.x+v*cos(angle),tip.y+v*sin(k*3.35),tip.z+v*sin(angle))
        beam(spark(r*.56,a),spark(r,b),.162,jade,strength)
      }
    }
  }
}

// 雷击只在分离失败后出现。主干和分叉从同一组节点生长，落点固定在两名猎人脚下。
function strike(point,i,f,strength,beam) {
  const seed=i*5.31+f*2.77
  const arc=(x,z,y)=>({x:point.x+x,z:point.z+z,y})
  let prev=arc(0,0,.14)
  for(let j=1;j<=18;j++){
    const h=j/18
    const jitter=.18+.35*sin(h*PI)
    const x=(i?1:-1)*h*1.26+jitter*sin(j*9.735+seed),z=jitter*cos(j*5.37+seed)-h*.73
    const next=arc(x,z,lerp(.14,10,h))
    beam(prev,next,.66*(1-h*.39),ice,strength)
    beam(prev,next,1.56,iris,.145*strength)
    if(j%4===1) {
      let last=next
      const dir=sin(seed+j*3.71)*PI
      for(let k=1;k<=4;k++) {
        const fork=arc(x+k*.38*cos(dir)+.15*sin(7*k+j),z+k*.38*sin(dir),next.y-.11*k*k)
        if(fork.y<.16)break
        beam(last,fork,.29-k*.037,iris,strength*.65)
        last=fork
      }
    }
    prev=next
  }
  for(let j=0;j<24;j++){
    const a=2.4*j,r=(.13+2*f)*(.69+.26*sin(j*5.2))
    const foot=arc(.27*r*cos(a),.27*r*sin(a),.08)
    const spark=arc(r*cos(a),r*sin(a),.22+f*(1-f)*(3+2*sin(j*13.1)))
    beam(foot,spark,.22,ice,strength)
  }
}

export function nagaSkills(root,beam,reduced=false) {
  const storm=lightning(root,beam,reduced)
  const vortex=whirlpool(root,beam,reduced)
  return (state,clock,attack)=>{
    storm(state,clock,attack==='storm')
    vortex(state.boss,clock,attack==='vortex')
  }
}
