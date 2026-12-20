import * as T from 'three'
import { LAKE,coilRadius } from '../game/lake.ts'
import { nagaPearl,nagaScale } from './nagaMythPearl.js'

const {PI,cos}=Math
const {smoothstep}=T.MathUtils

// 收招可在击破的任意一帧开始。此时判定已结束，用停下的鳞片坐标保留最后的半径。
export function coilPose(state) {
  const {boss:b,lake:h}=state
  const winding=b.action==='windup'
  return {
    x:b.x,z:b.z,
    r:winding?coilRadius(state):Math.hypot(b.x,b.z),
    angle:-PI/2+(cos(h.coilAngle??0)<0?.76:-.76),
    amount:winding?1:1-smoothstep(b.progress,.21,.94),
  }
}

// 两道龙魂共用真身的网格。只分离需要消散的材质，使猎人的透视遮罩和碎光都随龙魂移动。
function doubles(root,head,revealHunters) {
  const twins=new T.Group(),paints=new Map()
  const copies=[head.clone(),head.clone()]
  for(const [index,copy] of copies.entries()){
    copy.name='nagaShade'+index
    copy.traverse(part=>{
      if(part!==copy && part.name)part.name=copy.name+part.name
      const mat=part.material
      if(!mat || mat.transparent)return
      if(!paints.has(mat))paints.set(mat,mat.clone())
      part.material=paints.get(mat)
    })
    twins.add(copy)
  }
  const reveal=revealHunters(twins)
  root.add(twins)
  return (state,active,time,roar)=>{
    const {boss:b,lake:h}=state
    const age=b.action==='pounce'?smoothstep(b.progress,0,.73):0
    twins.visible=!!active && age<1
    for(const [i,copy] of copies.entries()) {
      const shade=h.shades?.[i]
      copy.visible=twins.visible && !!shade
      if(!copy.visible)continue
      copy.position.set(shade.x,head.position.y-.77*age,shade.z)
      copy.rotation.copy(head.rotation)
      copy.scale.setScalar(.83-.23*age)
      // 下颌、须、眼焰的挂点与真身一致。眼焰没有不透明材质的消散着色器。
      copy.children.forEach((part,j)=>{
        part.quaternion.copy(head.children[j].quaternion)
        if(part.isInstancedMesh)part.visible=age<.17
      })
    }
    if(twins.visible)reveal(state,false,time,roar,b.enraged?1:0,age)
  }
}

const floorVertex=`
  varying vec2 p;
  void main(){
    p=position.xz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }`

// 把同一颗龙首的彩色顶点沿视线压在水面上。角尖朝向近岸，口鼻在远端。
// 不需要第二台相机或反射纹理，任意方位都能从波纹中认出金角和两侧的鳍片。
function mirrorPool(root,head,uniforms) {
  const r=LAKE.mirrorReach
  const pool=new T.Mesh(new T.PlaneGeometry(2*r+.6,2*r+.6).rotateX(-PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,vertexShader:floorVertex,
    fragmentShader:`
      varying vec2 p;
      uniform float clock,reach;
      void main(){
        float d=length(p);
        float a=atan(p.y,p.x);
        float wave=d+.066*sin(a*7.+clock*2.)+.031*cos(a*11.-clock*1.7);
        float t=wave-clock*1.42;
        float crest=pow(.5+.5*sin(9.*t),6.);
        float light=pow(.5+.5*sin(3.*a+clock*1.9+.5*sin(a*18.)),4.);
        float line=exp(-abs(d-reach)*34.);
        float rim=exp(-abs(wave-reach+.32)*23.);
        float water=1.-smoothstep(reach-.45,reach,d);
        vec3 c=vec3(.004,.034,.104)+vec3(.0,.29,.47)*(crest*.33+light*.26);
        c+=vec3(.12,1.,.9)*((.41+light)*rim+.77*line);
        gl_FragColor=vec4(c,.91*water+.91*line+.47*rim);
        #include <colorspace_fragment>
      }`,
  }))
  pool.name='nagaMirrorPool'
  pool.renderOrder=-2
  const reflection=new T.Mesh(head.children[0].geometry,new T.ShaderMaterial({
    uniforms,vertexColors:true,side:T.BackSide,
    vertexShader:`
      uniform float clock;
      varying vec3 pigment;
      varying float row;
      void main(){
        vec2 right=vec2(viewMatrix[0].x,viewMatrix[2].x);
        vec2 toward=vec2(-right.y,right.x);
        row=position.y+.34-.11*position.z;
        float wave=.035*sin(24.*row-clock*4.)+.034*sin(9.*row+clock*2.);
        vec2 offset=right*(.94*position.x+wave)+toward*row;
        vec3 p=modelMatrix[3].xyz+vec3(offset.x,position.z*.009,offset.y);
        pigment=color.rgb;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 pigment;
      varying float row;
      uniform float clock;
      void main(){
        float water=sin(row*43.+1.8*sin(row*16.-clock*2.)+clock);
        float glint=pow(.5+.5*water,5.);
        if(water<-.95)discard;
        vec3 c=mix(pigment*1.58,vec3(.01,.84,1.),.28);
        c+=vec3(.46,1.,.91)*glint*.76;
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }))
  reflection.name='nagaReflection'
  reflection.frustumCulled=false
  root.add(pool,reflection)
  return (b,active)=>{
    pool.visible=reflection.visible=active
    if(!active)return
    pool.position.set(b.x,.035,b.z)
    reflection.position.set(b.x,.066,b.z)
  }
}

// 圈外灼热的箭纹向内推，收束的亮边与判定线重合。打断时保留最后一圈的碎光。
function perimeter(root,uniforms) {
  const mesh=new T.Mesh(new T.CircleGeometry(11.6,96).rotateX(-PI/2),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,vertexShader:floorVertex,
    fragmentShader:`
      varying vec2 p;
      uniform float clock,radius,release,success;
      void main(){
        float d=length(p);
        float edge=d-radius;
        float a=atan(p.y,p.x);
        float lane=abs(fract(a*5.72958+.5)-.5);
        float mark=fract((edge-.82*lane+clock*1.56)*.67);
        float chevron=(1.-smoothstep(.046,.104,abs(mark-.5)))*(1.-smoothstep(.23,.37,lane));
        float inner=exp(-abs(edge+.22)*34.);
        float line=exp(-abs(edge)*18.);
        float red=smoothstep(-.05,.08,edge)*(1.-smoothstep(10.97,11.55,d));
        float ember=.54+.46*cos(a*13.+clock*2.);
        vec3 fire=vec3(.91,.036,.005)+chevron*vec3(.09,.26,.034);
        vec3 c=mix(fire,vec3(1.,.67,.28),clamp(line+inner,0.,1.));
        c=mix(c,vec3(.32,1.,.85),success);
        float alpha=red*(.26+.11*ember+.37*chevron)+.65*inner+.85*line;
        gl_FragColor=vec4(c,clamp(alpha,0.,1.)*(1.-release));
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='nagaCoil'
  mesh.position.y=.054
  mesh.renderOrder=-1
  root.add(mesh)
  return mesh
}

export function nagaMyth(root,head,revealHunters,reduced) {
  const uniforms={
    clock:{value:0},charge:{value:0},meter:{value:0},release:{value:0},success:{value:0},
    reach:{value:LAKE.mirrorReach},radius:{value:0},
  }
  const mirror=doubles(root,head,revealHunters)
  const reflect=mirrorPool(root,head,uniforms)
  const ring=perimeter(root,uniforms)
  const scale=nagaScale(root,uniforms)
  const pearl=nagaPearl(root,uniforms,reduced)
  return (state,move,time,roar,coil)=>{
    const {boss:b,lake:h}=state
    const launch=b.action==='pounce'
    const active=state.status==='playing' && move
    uniforms.clock.value=time
    uniforms.charge.value=launch?1:b.progress
    uniforms.meter.value=h.goal?Math.min(1,(h.meter??0)/h.goal):0
    uniforms.release.value=launch?b.progress:0
    uniforms.success.value=h.success?1:0
    uniforms.radius.value=coil?.r??0
    mirror(state,active==='mirror',time,roar)
    reflect(b,active==='mirror' && !launch)
    ring.visible=active==='coil'
    scale(b,ring.visible)
    pearl(b,active==='doom',active==='mirror',ring.visible)
  }
}
