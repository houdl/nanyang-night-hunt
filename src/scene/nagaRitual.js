import * as T from 'three'
import { flare } from './nagaBreath.js'
import { createSpiritModel } from './spirit.js'
import { petFor } from '../game/petPlans.ts'

const {PI,sin,cos}=Math
const {smoothstep}=T.MathUtils
const jade=0x19ffe2,gold=0xffac27,ivory=0xfff6cb

// 印纹沿湖心莲花的八条轴展开。脚下两枚小印分别表示两名猎人是否已经响应。
function seal(root,id) {
  const uniforms={tint:{value:new T.Color()},power:{value:0},clock:{value:0}}
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2).rotateX(-PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform vec3 tint;
      uniform float power,clock;
      float ink(float d){
        float aa=max(.0035,.65*fwidth(d));
        return (1.-smoothstep(.0,aa+.004,abs(d)))*min(1.,.009/aa);
      }
      void main(){
        float r=length(p),a=atan(p.y,p.x)+clock*.14;
        float k=abs(fract(a*5.092958+.5)-.5);
        float petal=cos(8.*a);
        float leaves=ink(r-.51-.223*petal)+ink(r-.453-.19*petal);
        float weave=ink(abs(r-.822)+k*.28-.077);
        float rim=ink(r-.765)+ink(r-.93)+ink(r-.91);
        float glow=exp(-abs(r-.796)*12.)*(.24+.13*cos(8.*a));
        gl_FragColor=vec4(tint*(glow+.67*weave+.5*leaves+.7*rim),power);
      }`,
  }))
  mesh.name='nagaSeal'+id
  mesh.renderOrder=1
  mesh.visible=false
  root.add(mesh)
  return (point,size,power,tint,clock)=>{
    mesh.visible=power>.004
    if(!mesh.visible)return
    mesh.position.set(point.x,.096,point.z)
    mesh.scale.setScalar(size)
    uniforms.power.value=power
    uniforms.tint.value.setHex(tint)
    uniforms.clock.value=clock
  }
}

// 按球面分布的方向和独立初速散开，碎鳞绕自身长轴翻转并在重力下落回湖面。
function fragments(root) {
  const mesh=new T.InstancedMesh(new T.OctahedronGeometry(),new T.MeshStandardMaterial({
    roughness:.28,metalness:.39,emissive:0x142322,flatShading:true,
  }),144)
  root.add(mesh)
  mesh.name='nagaShards'
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const node=new T.Object3D(),color=new T.Color()
  return (origin,age,final)=>{
    const life=final?1.58:.76
    mesh.visible=age>=0 && age<life
    if(!mesh.visible)return
    mesh.count=0
    const f=age/life
    const count=final?144:68
    for(let i=0;i<count;i++){
      const a=2.39996*i, h=1-(i+.5)*2/count, flat=Math.sqrt(1-h*h)
      const speed=1+.34*sin(73.73*i)
      const d=final?(.35+7*speed*(1-(1-f)**3)):2.88+f*3.46*speed
      const r=d*flat
      const y=origin.y+d*h*(final?.58:.91)+(final?9:3)*f*(1-f)-6*f*f
      if(y<.03)continue
      node.position.set(origin.x+sin(a)*r,y,origin.z+cos(a)*r)
      const w=(final?.104:.159)*(.42+.61*speed)*(1-smoothstep(f,.26,1))
      node.scale.set(w,w*(i%5===0?3.1:1.65),.32*w)
      node.rotation.set(a+age*3*speed,6*age+2*i,age*7-a)
      node.updateMatrix()
      mesh.setMatrixAt(mesh.count,node.matrix)
      mesh.setColorAt(mesh.count++,color.setHex(i%5===0?ivory:i%3===0||final&&i%2===0?gold:jade))
    }
    mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  }
}

function braid(source,target,tint,t,power,beam,reduced) {
  const count=reduced?1:3
  const cur=new T.Vector3(),last=new T.Vector3()
  for(let j=0;j<count;j++) {
    last.copy(source)
    for(let k=1;k<=23;k++){
      const f=k/23
      const r=sin(f*PI), angle=PI*(7*f+j)-t*8.2
      cur.copy(source).lerp(target,f)
      cur.y+=r*(.56+(j?.36*sin(angle):0))
      if(j)cur.x+=.43*r*cos(angle)
      if(j)cur.z+=.43*r*sin(angle)
      beam(last,cur,j?.158:.48+.35*power,tint,(j?.46:.7)*power)
      last.copy(cur)
    }
  }
}

// 退场时龙珠从碎鳞之间升起，湖面莲花由内向外绽开。整朵花共用一份顶点色几何。
function lotus(root) {
  const geo=new T.PlaneGeometry(1,1,8,12)
  const pos=geo.attributes.position,uv=geo.attributes.uv
  const colors=[]
  for(let i=0;i<pos.count;i++){
    const x=uv.getX(i)*2-1,y=uv.getY(i)
    const bow=sin(y*PI)
    pos.setXYZ(i,x*bow*.315,-.21*bow+x*x*bow*.14,y)
    const edge=smoothstep(Math.abs(x),.76,1)+smoothstep(y,.8,1)
    colors.push(.017+.6*edge,.23+.63*edge,.29+.16*edge)
  }
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false,
    blending:T.AdditiveBlending,side:T.DoubleSide,forceSinglePass:true})
  const bloom=new T.InstancedMesh(geo,mat,24)
  bloom.name='nagaLotus'
  bloom.frustumCulled=false
  bloom.instanceMatrix.setUsage(T.DynamicDrawUsage)
  const petal=new T.Object3D()
  const pearl=flare(root,'nagaPearl')
  const at=new T.Vector3()
  root.add(bloom)
  return (boss,age)=>{
    const lift=smoothstep(age,.92,1.72)
    bloom.visible=lift>0
    if(!bloom.visible){pearl(null,0,0);return}
    bloom.position.set(boss.x,.16,boss.z)
    bloom.scale.setScalar(lift)
    mat.opacity=.29*lift
    for(let i=0;i<24;i++){
      const inner=i>=12
      petal.rotation.set(-1.32+lift*(inner ? .64 : 1.04),i*PI/6+(inner?.262:0),0,'YXZ')
      petal.scale.setScalar(inner?1.46:2.43)
      petal.updateMatrix()
      bloom.setMatrixAt(i,petal.matrix)
    }
    bloom.instanceMatrix.needsUpdate=true
    pearl(at.set(boss.x,1.32+.79*lift,boss.z),1.45,1.13*lift,gold,age)
  }
}

const forms={
  pendekar:{tint:0xff8224,move:'roar',size:1.82},
  healer:{tint:0x33ffb0,move:'ram',size:1.94},
  bomoh:{tint:0xc586ff,move:'dust',size:1.78},
  ranger:{tint:0x23daff,move:'dive',size:1.85},
}

// 终结镜头的灵体使用各自的骨骼和羽翼动画。只在合击时创建，重开仍可复用。
function apparition(root,side) {
  let spirit,paints
  const point=new T.Vector3()
  return (kind,boss,age,beam,mouth)=>{
    if(spirit)spirit.model.visible=false
    if(!kind || age>1.09)return
    const {tint,move,size}=forms[kind]
    if(!spirit){
      spirit=createSpiritModel(kind)
      const model=spirit.model
      model.name='nagaSpirit'+side
      model.userData.kind=kind
      paints=new Set()
      model.traverse(o=>{if(o.material)paints.add(o.material)})
      for(const m of paints) {
        m.transparent=true
        m.forceSinglePass=true
        m.emissive?.setHex(tint).multiplyScalar(.32)
      }
      root.add(model)
    }
    const {model,animate}=spirit
    const attack=smoothstep(age,0,.79)
    const fade=smoothstep(age,0,.15)*(1-smoothstep(age,.61,1.09))
    if(fade<=0)return
    model.visible=true
    for(const m of paints)m.opacity=.87*fade
    const theta=-.31,dir=side===0?-1:1
    const across=dir*(4.37-1.34*attack),depth=1.58-.64*attack
    const flying=kind==='ranger'||kind==='bomoh'
    const y=(flying?2.84:1.17)+sin(attack*PI)*.68
    point.set(boss.x+cos(theta)*across+sin(theta)*depth,y,boss.z-sin(theta)*across+cos(theta)*depth)
    model.position.copy(point)
    model.rotation.y=theta-dir*1.07
    model.scale.setScalar(size*(.56+.44*fade))
    animate(age,false,0,attack*.53,{move,progress:attack})
    if(!flying)point.y+=1.2
    beam(point,mouth,.67,tint,fade*.79)
  }
}

export function nagaRitual(root,beam,reduced,seat) {
  const spirits=[0,1].map(i=>apparition(root,i))
  const glyphs=[0,1,2].map(i=>seal(root,i))
  const bloom=lotus(root)
  const glow=flare(root,'nagaImpact')
  const shatter=fragments(root)
  const source=new T.Vector3(),origin=new T.Vector3(),a=new T.Vector3(),b=new T.Vector3()
  let phase,changed,victory,prev=0
  return (s,time,pose,mouth)=>{
    const {boss,lake:h}=s
    const t=reduced?0:time
    const win=s.status==='won' && h.combined
    const finish=h.phase==='finish' && !pose
    if(time<prev || pose || h.phase==='hunt')changed=victory=undefined
    else if(phase && phase!==h.phase)changed=time
    phase=h.phase
    prev=time
    if(win)victory??=time
    else victory=undefined
    const age=win?time-victory:0
    bloom(boss,reduced?0:age)
    const breakAge=changed===undefined || finish || s.status!=='playing' ? -1 : time-changed
    const burst=win?age-.43:breakAge
    origin.set(boss.x,win?2.6:3.35,boss.z-.56)
    shatter(origin,reduced?-1:burst,win)
    const spread=burst<0?0:1-(1-Math.min(1,burst/(win?1.65:.65)))**2
    const show=burst>=0 && spread<1
    const light=show?(1-spread)*(win?1:.47):0
    const after=win && !reduced?smoothstep(age,1.08,1.71):0
    glyphs[2](boss,after ? 3.36 : 2.7+spread*(win?8:4.8),
      reduced?0:after ? .73*after : light,win?gold:jade,t)
    const charge=win?smoothstep(age,0,.39)*(1-smoothstep(age,.43,.85)):0
    const strength=win?1-smoothstep(age,.42,.75):.36
    glow(mouth,2.75+charge*2.44,(charge*.51+light*.24)*(reduced?.17:1),gold,t)
    for(let i=0;i<2;i++){
      const p=i?s.partner:s.player
      const active=finish && (s.status==='playing'||win) && p?.hp && h.ready[i]
      const tint=i===0?jade:gold
      // 等待响应时只保留脚边小印。提前连到龙口会遮住技能预警，还会泄露分身真伪。
      glyphs[i](p,win?2.18+charge*.69:1.06,active?strength:0,tint,t)
      const type=active?petFor(p.job,(i?s.player:s.partner)?.job,i?1-seat:seat):undefined
      spirits[i](win && !reduced ? type : undefined,boss,age,beam,mouth)
      if(!win || !active || strength<=0)continue
      source.set(p.x,1.28,p.z)
      braid(source,mouth,forms[type].tint,t,strength,beam,reduced)
      if(p.petLife?.hp) {
        source.set(p.petLife.x,type==='ranger'||type==='bomoh'?1.48:.46,p.petLife.z)
        beam(source,mouth,.68*strength,tint,.85*strength)
      }
    }
    if(after>0) {
      // 从下坠的碎片里回收金色光点。
      for(let i=0;i<44;i++) {
        const f=(i*.618+age*.69)%1,angle=i*2.4+f*1.36
        const r=.5+(1-f)*2.6
        a.set(boss.x+r*cos(angle),.21+f*3.86,boss.z+r*sin(angle))
        b.copy(a).y+=.108
        beam(a,b,.156,i%3?gold:ivory,after*sin(PI*f))
      }
    }
    if(!win || reduced || age<.34 || age>1.79)return
    // 冲击点先闪出金色裂隙，随后碎片越过光线，在水面留下扩张的莲纹。
    const f=smoothstep(age,.34,1.79)
    for(let j=0;j<86;j++){
      const angle=2.4*j
      const r=(4.6+2.53*sin(j*6.07))*(.14+Math.sqrt(f))
      const point=(v,out)=>out.set(origin.x+cos(angle)*v,origin.y+v*sin(j*3.1)*.71,origin.z+sin(angle)*v)
      beam(point(r*(.21+f*.72),a),point(r,b),.27+.26*sin(j)**2,j%3?gold:jade,(1-f)*.76)
    }
  }
}
