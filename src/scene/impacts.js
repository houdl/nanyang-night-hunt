import * as T from 'three'

const {sin, cos, max, PI} = Math
const capacity = 6, rays = 12, shards = 18
const glyph = { spark:0, flash:1, slash:2, seal:3, dart:4, leaf:5, wave:6, heavy:7, critical:8, fracture:9 }
const gold = 0xffc338
const palette = { pendekar:0xffac36, bomoh:0xff7723, ranger:0x4af8ef, healer:0x9df954 }
// 宽度、持续时间与轨迹随动作区分。坐标在触发瞬间固定，命中后不会追着目标跑。
const styles = {
  sand:    { color:0xffbe64, life:.72, scale:1.28, height:.18 },
  oil:     { color:0xc07cff, life:.52, scale:1.21, height:.21 },
  spell:   { color:0x79efe1, life:.35, scale:.72, height:.98 },
  bolt:    { color:0x69adff, life:.46, scale:1.45, height:.22 },
  cut:     { color:0xffac36, life:.39, scale:1, height:1.02 },
  strong:  { color:0xff9226, life:.55, scale:1.38, height:.98 },
  draw:    { color:0xffbe4c, life:.5, scale:.75, height:1.22 },
  hurt:    { color:0xff4629, life:.4, scale:.83, height:1.1 },
  shatter: { color:0x24ffd9, life:.73, scale:1.23, height:.67 },
  land:    { color:0x51ffb2, life:.6, scale:1.46, height:.14 },
  guard:   { color:0x78f4ff, life:.46, scale:1.05, height:1.12 },
  pickup:  { color:0x47ffbf, life:.59, scale:.69, height:.48 },
  light:   { life:.38, scale:.81, height:1 },
  heavy:   { life:.52, scale:1.12, height:1 },
  critical:{ life:.54, scale:1.23, height:1 },
  fracture:{ color:0x59ffdf, life:.65, scale:1.33, height:1 },
  victory: { color:gold, life:.82, scale:1.57, height:1.16 },
}

// 职业印记、破空线和冲击环共用同一批面片。环沿地平面展开，
// 符印始终面向镜头，其余沿攻击与碎片速度在镜头平面上的投影延伸。
// 刀痕有最小投影宽度，侧面镜头与刀锋重合时两道斩击仍在命中点交叉。
function streaks() {
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    vertexShader: `
      varying vec2 p;
      varying vec3 tint;
      attribute float motif;
      flat varying float shape;
      void main() {
        p = uv*2.-1.;
        tint = instanceColor;
        shape = motif;
        vec4 center = modelViewMatrix*instanceMatrix[3];
        vec2 axis = (mat3(modelViewMatrix)*instanceMatrix[1].xyz).xy;
        if(motif==${glyph.slash}.) {
          axis.x=max(abs(axis.x),.7*length(instanceMatrix[1].xyz));
          axis.y=mix(axis.y,instanceMatrix[1].y,.75);
        }
        float len = max(length(axis),.00001);
        float width = length(instanceMatrix[0].xyz);
        vec2 right = vec2(axis.y,-axis.x)/len;
        if(motif==${glyph.wave}.) {
          center.xyz += mat3(modelViewMatrix)*(p.x*instanceMatrix[0].xyz+p.y*instanceMatrix[1].xyz);
        } else if(motif==${glyph.flash}. || motif==${glyph.seal}. || motif>=${glyph.heavy}.) {
          center.xy += mat2(instanceMatrix[0].xy,instanceMatrix[1].xy)*p;
          center.z += .36;
        }else{
          center.xy += p.x*right*width+p.y*axis;
          if(motif!=${glyph.spark}.)center.z+=.22;
        }
        gl_Position = projectionMatrix*center;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec3 tint;
      flat varying float shape;
      void main(){
        vec2 d = abs(p);
        float hot, glow;
        if(shape==${glyph.flash}.) {
          float r = dot(d,d);
          float crossLight = exp(-46.*d.x-5.*d.y)+exp(-78.*d.y-3.*d.x);
          glow = .66*exp(-5.*r)+crossLight;
          hot = exp(-40.*r)+.62*crossLight;
        } else if(shape==${glyph.slash}.) {
          float cut=abs(p.x+.65*abs(p.y-.09)-.13);
          float tip=1.-d.y*d.y;
          glow=exp(-4.6*cut)*tip;
          hot=(1.-smoothstep(.015,.2*tip+.04,cut))*tip;
        } else if(shape==${glyph.seal}.) {
          float diamond=(d.x+d.y)*.7071;
          float edge=min(abs(max(d.x,d.y)-.6),abs(diamond-.6));
          edge=min(edge,abs(length(p)-.91));
          glow=.48*exp(-20.*edge);
          hot=.66*(1.-smoothstep(.006,.029+fwidth(edge),edge));
        } else if(shape==${glyph.dart}.) {
          float tip=abs(d.x-2.*(.87-p.y));
          float barb=min(d.x,tip);
          glow=exp(-5.*barb)*(1.-d.y*d.y);
          hot=(1.-smoothstep(.04,.22,barb))*(1.-smoothstep(.44,1.,d.y));
        } else if(shape==${glyph.leaf}.) {
          float spread=1.-p.y*p.y;
          float vein=abs(p.x+.22*spread);
          glow=.68*(1.-smoothstep(.46*spread,.75*spread+.06,vein));
          hot=.78*spread*(1.-smoothstep(.016,.15,vein));
        } else if(shape==${glyph.wave}.) {
          float rim=abs(length(p)-.93);
          glow=.42*exp(-38.*rim);
          hot=.8*(1.-smoothstep(.003,.013+.65*fwidth(rim),rim));
        } else if(shape>=${glyph.heavy}.) {
          // 重击留下对向弧，暴击是金色四芒，破防则像一圈崩开的碎甲。
          float r=length(p), edge, mask;
          if(shape==${glyph.critical}.){
            float star=max(d.x,d.y)+3.6*min(d.x,d.y);
            edge=abs(star-.93);
            mask=smoothstep(.2,.57,r);
          }else if(shape==${glyph.fracture}.){
            float a=atan(p.y,p.x+.00001)*1.90986;
            float split=fract(a);
            edge=abs(r-.68-.083*cos(floor(a)*2.4)-.13*split);
            mask=smoothstep(.03,.17,split)*(1.-smoothstep(.69,.99,split));
          }else{
            edge=abs(r-.81);
            mask=smoothstep(.29,.71,d.x);
          }
          glow=mask*.48*exp(-24.*edge);
          hot=mask*(1.-smoothstep(.014,.04+.72*fwidth(edge),edge));
        } else {
          float point = abs(p.y-.22);
          glow = (1.-d.y)*exp(-4.*d.x);
          hot = 1.-smoothstep(.02,.24+fwidth(d.x)*.5,d.x+.18*point);
          hot *= 1.-smoothstep(.23,1.,d.y);
        }
        gl_FragColor = vec4(tint*(1.46*glow+.98*hot)+vec3(.34*hot*max(tint.r,tint.g)),1.);
      }`,
  })
  const plane = new T.PlaneGeometry()
  plane.setAttribute('motif',new T.InstancedBufferAttribute(new Uint8Array(capacity*rays),1).setUsage(T.DynamicDrawUsage))
  return new T.InstancedMesh(plane, material, capacity*rays)
}

export function createImpacts(scene, reduced=false) {
  const glow=streaks()
  const flecks=new T.InstancedMesh(new T.OctahedronGeometry(),new T.MeshBasicMaterial({
    transparent:true, blending:T.AdditiveBlending, depthWrite:false,
  }),capacity*shards)
  const lamp=new T.PointLight(0xffffff,0,3.8,2)
  lamp.name='impactLight'
  glow.name='impactRays'
  flecks.name='impactShards'
  const meshes=[glow,flecks]
  const motif=glow.geometry.getAttribute('motif')
  for (const mesh of meshes) {
    mesh.count=0
    mesh.visible=false
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.setColorAt(0,new T.Color())
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  }
  scene.add(flecks,glow,lamp)
  const effects=Array.from({length:capacity},()=>({color:new T.Color()}))
  let count=0
  const amber=new T.Color(gold)
  const dot=new T.Object3D(), tint=new T.Color(), direction=new T.Vector3(), up=new T.Vector3(0,1,0)

  // 维持时间顺序。画面最满时优先让出最老的一次命中，所有颜色和姿态对象复用。
  function retire(index) {
    const slot=effects[index]
    count--
    for(let i=index;i<count;i++)effects[i]=effects[i+1]
    effects[count]=slot
  }
  function burst({x,y,z},kind,color=styles[kind].color,job,angle=0) {
    if(count===capacity)retire(0)
    const slot=effects[count++]
    slot.kind=kind
    slot.style=styles[kind]
    slot.job=job
    slot.angle=angle
    slot.x=x
    slot.z=z
    slot.height=y ?? slot.style.height
    slot.age=0
    slot.color.set(color)
  }
  function strike(point,job='pendekar',impact='light',color=palette[job],angle=0) {
    burst(point,impact,color,job,angle)
  }
  function add(mesh,shape=glyph.spark) {
    dot.updateMatrix()
    if(mesh===glow)motif.setX(mesh.count,shape)
    mesh.setMatrixAt(mesh.count,dot.matrix)
    mesh.setColorAt(mesh.count++,tint)
  }
  function stroke(shape,x,y,z,width,length) {
    dot.position.set(x,y,z)
    dot.quaternion.setFromUnitVectors(up,direction)
    dot.scale.set(width,length,1)
    add(glow,shape)
  }
  // 从同一命中点长出刀痕、火印、追踪箭或草叶。返回本次已占用的面片数。
  function signature(fx,radius,t,power) {
    const {x,z,height:y,angle,job,color,kind}=fx
    const sx=sin(angle),sz=cos(angle)
    const length=radius*(1-(1-t)**5*.54)
    tint.copy(color).multiplyScalar(power)
    if(job==='pendekar') {
      direction.set(sz,.71,-sx).normalize()
      stroke(glyph.slash,x,y,z,radius*.19,length*1.29)
      if(kind==='light')return 1
      direction.set(sz,-.83,-sx).normalize()
      stroke(glyph.slash,x,y,z,radius*.12,length)
      return 2
    }
    if(job==='bomoh') {
      dot.position.set(x,y,z)
      dot.rotation.set(0,0,.32+t*.88)
      dot.scale.setScalar(length*.92)
      add(glow,glyph.seal)
      return 1
    }
    if(job==='ranger') {
      const travel=radius*(1.48*t-.37)
      for(let i=-1;i<=1;i++) {
        const forward=travel-(i ? .24*radius : 0)
        const side=i*radius*(.12+.3*t)
        direction.set(sx+.18*i*sz,.19*i,sz-.18*i*sx).normalize()
        stroke(glyph.dart,x+sx*forward+sz*side,y+side,z+sz*forward-sx*side,
          radius*(i ? .087 : .16),radius*(i ? .58 : 1.04))
      }
      return 3
    }
    if(job==='healer') {
      for(let i=0;i<6;i++) {
        const a=i*PI/3+.86*t, side=cos(a), lift=sin(a), depth=i%2 ? .42 : -.16
        direction.set(sz*side+sx*depth,lift,-sx*side+sz*depth).normalize()
        const r=length*(.43+.32*t)
        stroke(glyph.leaf,x+direction.x*r,y+direction.y*r,z+direction.z*r,
          .185*radius,.36*length)
      }
      return 6
    }
    return 0
  }
  function ring(x,y,z,size) {
    dot.position.set(x,y,z)
    dot.rotation.set(-PI/2,0,0)
    dot.scale.setScalar(size)
    add(glow,glyph.wave)
  }
  function update(dt) {
    glow.count=flecks.count=0
    lamp.intensity=0
    for(let n=count-1;n>=0;n--){
      const fx=effects[n]
      const {x,z,color,style,kind,height,job,angle}=fx
      const {life,scale}=style
      const t=fx.age+=dt/life
      if(t>=1) { retire(n); continue }
      const fade=1-t
      const debris=kind==='fracture'||kind==='victory'
      const gilded=kind==='critical'||kind==='victory'
      const wave=debris||kind==='heavy'||kind==='critical'
      const power=reduced ? 0 : 2.35*scale*fade**5
      if(power>lamp.intensity){
        lamp.position.set(x,height+.64,z+.34)
        lamp.color.copy(gilded ? amber : color)
        lamp.intensity=power
      }
      const rising=kind==='pickup'||kind==='shatter'||kind==='victory'||job==='bomoh'
      const radius=scale*(reduced ? .34 : 1)
      const duration=debris ? .84 : job ? .72 : .59
      if(!reduced && t<duration) {
        const energy=1-t/duration, flash=energy*energy
        dot.position.set(x,height,z)
        dot.scale.setScalar(radius*((job ? .48 : .65)+.7*t))
        dot.quaternion.identity()
        tint.copy(gilded ? amber : color).multiplyScalar(flash)
        add(glow,glyph.flash)
        let used=1
        if(wave) {
          tint.copy(gilded ? amber : color).multiplyScalar(energy*(debris ? 1.1 : .75))
          ring(x,debris ? .13 : height*.72,z,radius*(.28+1.33*(1-fade**4)))
          used++
          if(kind==='victory' && t>.16) {
            tint.copy(color).lerp(amber,.57).multiplyScalar(.88*energy)
            ring(x,.16+height*(t-.16),z,radius*(.25+1.36*(1-(1.16-t)**3)))
            used++
          }
        }
        if(job)used+=signature(fx,radius,t,energy)
        // 从原有火花里分出一张面片，晚于接触亮芯展开，近战和俯视都能看清轮廓。
        if(kind==='heavy'||kind==='critical'||kind==='fracture'){
          const spread=1-energy**3
          dot.position.set(x,height,z)
          dot.rotation.set(0,0,kind==='critical'?.39-.26*spread:kind==='fracture'?.38*spread:.25)
          dot.scale.setScalar(radius*(.47+spread*(kind==='fracture'?1.14:.88)))
          tint.copy(gilded?amber:color).multiplyScalar(Math.min(1,t*12)*energy)
          add(glow,glyph[kind])
          used++
        }
        for(let i=used;i<rays;i++){
          const a=i*2.4+x+z, speed=.71+.14*(i%5)
          const r=radius*speed*(.11+2.39*t)
          direction.set(sin(a),kind==='land' ? .18+.04*i : .27+sin(i*4)*.9,cos(a)).normalize()
          tint.copy(gilded && i%2 ? amber : color).multiplyScalar((job ? .82 : 1.28)*flash)
          stroke(glyph.spark,x+direction.x*r,height+direction.y*r,z+direction.z*r,
            radius*.074*fade,radius*(.17+.065*(i%4))*fade)
        }
      }
      for(let i=0;i<(reduced ? 5 : shards);i++){
        const a=job==='ranger' ? angle+.73*sin(i*2.4) : i*2.4+x-z
        const r=radius*(.46+.17*(i%7))*(1-fade**3)
        const y=height+radius*t*(.61+.59*(i%6)+(rising ? 1.35 : 0)-t*(rising ? 1.9 : 3.75))
        if(y<.025) continue
        const w=(.014+.008*(i%4))*fade*radius*(debris ? 2.2 : 1)
        dot.position.set(x+sin(a)*r,y,z+cos(a)*r)
        dot.scale.set(w,w*(debris ? 1.35+.41*(i%5) : rising ? 2.3 : 3.8),debris ? w*.52 : w)
        dot.rotation.set(cos(a)*1.1+t*PI,a,-sin(a)*1.05+t*3)
        tint.copy(gilded && i%2 ? amber : color).multiplyScalar(fade*(i%3 ? 1.13 : .66))
        add(flecks)
      }
    }
    if(glow.count)motif.needsUpdate=true
    for(const mesh of meshes){
      mesh.visible=mesh.count>0
      if(!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
    }
  }
  return {burst,strike,update,reset(){count=0;update(0)}}
}
