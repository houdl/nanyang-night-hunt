import * as T from 'three'
import { petImpactAt, petSkills } from '../game/petCombat.ts'
import { PET_LIFE } from '../game/petLife.ts'
import { afterglow } from './petMotion.js'

const {sin,cos,PI}=Math, tau=2*PI
const {clamp,smoothstep,lerp}=T.MathUtils
const palette={
  pendekar:[0xff751c,0xffce48], bomoh:[0xb47dff,0xffedaf],
  ranger:[0x25f4bf,0xfaff8e], healer:[0xff6197,0x9dffa9],
}
const star=0, stroke=1, moon=2, scratch=3, petal=4, feather=5, thorn=6, cross=7

// 每只灵宠只在首次出手时分配一批四边形。线段的端点随场景投影，
// 飞羽、月刃和爪痕始终向镜头展开，以免近战俯视时变成一条细线。
function effectsBatch(actor) {
  const capacity=128
  const geometry=new T.InstancedBufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute([-1,-1,0, 1,-1,0, 1,1,0, -1,1,0],3))
  geometry.setIndex([0,1,2,0,2,3])
  const data=new T.InstancedInterleavedBuffer(new Float32Array(capacity*13),13)
  data.setUsage(T.DynamicDrawUsage)
  const slot=(key,size,start)=>geometry.setAttribute(key,new T.InterleavedBufferAttribute(data,size,start))
  slot('anchor',3,0)
  slot('axis',3,3)
  slot('style',3,6)
  slot('tint',4,9)
  const material=new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    vertexShader:`
      attribute vec3 anchor, axis, style;
      attribute vec4 tint;
      varying vec4 ink;
      varying float shape;
      varying vec2 p;
      void main() {
        p=position.xy;
        ink=tint;
        shape=style.x;
        vec4 point=modelViewMatrix*vec4(anchor,1.);
        if(shape==1.){
          vec3 v=mat3(modelViewMatrix)*axis;
          vec2 across=vec2(v.y,-v.x)/max(.00001,length(v.xy));
          point.xyz+=v*p.y;
          point.xy+=across*style.y*p.x;
        }else{
          vec2 up=axis.xy;
          if(style.z<0.){
            vec2 tangent=(mat3(modelViewMatrix)*axis).xy;
            up=(length(tangent)>.0001 ? normalize(tangent) : vec2(0.,-1.))*length(axis);
          }
          point.xy+=mat2(up.y,-up.x,up.x,up.y)*(vec2(style.y,1.)*p);
        }
        point.z+=max(0.,style.z);
        gl_Position=projectionMatrix*point;
      }`,
    fragmentShader:`
      varying vec4 ink;
      varying float shape;
      varying vec2 p;
      void main(){
        vec2 d=abs(p);
        float glow,core;
        if(shape<.5){
          float ray=exp(-35.*min(d.x,d.y)-4.*max(d.x,d.y));
          core=exp(-32.*dot(p,p))+.94*ray;
          glow=exp(-5.*dot(p,p))+.46*ray;
        }else if(shape<1.5){
          core=1.-smoothstep(.02,.19+.42*fwidth(p.x),d.x);
          glow=exp(-4.8*d.x);
        }else if(shape<2.5){
          float r=length(p);
          float inner=length(p-vec2(.304,.14));
          core=1.-smoothstep(.005,.076,max(r-.74,.662-inner));
          glow=exp(-14.*abs(r-.754));
        }else if(shape<3.5){
          float bend=abs(p.x-.87*p.y*p.y+.46);
          float w=1.-p.y*p.y;
          core=1.-smoothstep(.08,.23,bend+.23*p.y*p.y);
          glow=w*exp(-3.*bend);
        }else if(shape>6.5){
          float edge=max(min(d.x,d.y)-.24,max(d.x,d.y)-.73);
          core=1.-smoothstep(-.04,.08,edge);
          glow=exp(-6.*max(edge,0.));
        }else{
          float w=1.-p.y*p.y;
          float rib=abs(p.x-.24*w);
          float barb=shape<4.5 ? .61*w : shape<5.5 ?
            (.7-.15*step(.69,fract(5.*p.y-.8*rib)))*w : .62*(1.-abs(p.y+.33-p.y*.33));
          glow=.86*(1.-smoothstep(barb-.1,barb+.04,rib));
          core=.85*glow*(1.-smoothstep(0.,.19,rib));
        }
        float fade=shape==1. ? 1. : 1.-smoothstep(.84,1.,max(d.x,d.y));
        gl_FragColor=vec4(ink.rgb*(glow+.47*core)+vec3(.45*core),fade*ink.a);
      }`,
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.name='petEffects'
  mesh.matrixAutoUpdate=mesh.frustumCulled=false
  mesh.renderOrder=2
  actor.add(mesh)
  const paint=new T.Color()
  let count=0
  function push(kind,x,y,z,dx,dy,dz,width,bias,color,alpha) {
    if(alpha<=0 || count===capacity)return
    const a=data.array, i=count++*data.stride
    a[i]=x; a[i+1]=y; a[i+2]=z
    a[i+3]=dx; a[i+4]=dy; a[i+5]=dz
    a[i+6]=kind; a[i+7]=width; a[i+8]=bias
    paint.setHex(color).toArray(a,i+9)
    a[i+12]=alpha
  }
  function mote(kind,x,y,z,w,h,color,alpha,angle=0,bias=0) {
    push(kind,x,y,z,sin(angle)*h,cos(angle)*h,0,w/h,bias,color,alpha)
  }
  function beam(a,b,width,color,alpha) {
    push(stroke,(a.x+b.x)/2,(a.y+b.y)/2,(a.z+b.z)/2,
      (b.x-a.x)/2,(b.y-a.y)/2,(b.z-a.z)/2,width,0,color,alpha)
  }
  function dart(kind,a,b,color,alpha) {
    const scale=.36/Math.max(.0001,a.distanceTo(b))
    push(kind,a.x,a.y,a.z,(b.x-a.x)*scale,(b.y-a.y)*scale,(b.z-a.z)*scale,
      kind===feather ? .46 : .59,-1,color,alpha)
  }
  function finish(){
    geometry.instanceCount=count
    mesh.visible=count>0
    if(!count)return
    // 抵消灵宠自身的朝向、位移和缩放。出手后飞弹的起点和地面冲击波不再随宠物移动。
    actor.updateMatrix()
    mesh.matrix.copy(actor.matrix).invert()
    mesh.matrixWorldNeedsUpdate=true
    data.clearUpdateRanges()
    data.addUpdateRange(0,count*data.stride)
    data.needsUpdate=true
    count=0
  }
  return {mote,beam,dart,finish}
}

export function createPetEffects(actor,job,allyJob) {
  const [color,accent]=palette[job]
  const land=job==='pendekar'||job==='healer'
  const aidHeight=allyJob==='ranger'||allyJob==='bomoh' ? 1.44 : .36
  const source=new T.Vector3(), a=new T.Vector3(), b=new T.Vector3()
  const shots=Array.from({length:3},()=>new T.Vector3())
  const trail=Array.from({length:10},()=>new T.Vector3())
  let batch, id, previous=-1, lastTrail=-1, length=0
  function reset(){
    id=undefined
    previous=lastTrail=-1
    length=0
    batch?.finish()
  }

  function rush(t,move) {
    if(t>.68)return
    if(t-lastTrail>.015 && t<.5){
      lastTrail=t
      length=Math.min(length+1,trail.length)
      for(let i=length-1;i>0;i--)trail[i].copy(trail[i-1])
      trail[0].copy(source)
    }
    const power=smoothstep(t,0,.21)*(1-smoothstep(t,.48,.68))
    for(let i=1;i<length;i++){
      const taper=1-i/trail.length
      batch.beam(trail[i-1],trail[i],.21*taper,color,.84*taper*power)
      if(move==='pounce'){
        const angle=i*1.07+t*16
        const pos=trail[i]
        batch.mote(star,pos.x+.17*cos(angle),pos.y+.17*sin(angle),pos.z,
          .11,.21,accent,taper*power,angle)
      }
    }
    const wing=move==='dive', leaf=move==='ram'
    if(!wing&&!leaf)return
    for(const side of [-1,1]){
      const yaw=actor.rotation.y
      a.copy(source)
      b.set(a.x+side*cos(yaw)*.64-sin(yaw)*.44,a.y+(wing ? .24 : .09),a.z-side*sin(yaw)*.64-cos(yaw)*.44)
      batch.beam(a,b,.09,accent,.64*power)
      batch.mote(wing?feather:petal,b.x,b.y,b.z,.12,.31,color,.81*power,-side*.69)
    }
  }

  function projectile(attack,i,at,reduced){
    const t=attack.progress, start=at-.27
    if(t<start || t>=at)return
    const from=shots[i], crescent=attack.move==='crescent', arrow=attack.move==='feathers'
    if(previous<start)from.copy(source)
    const heading=Math.atan2(attack.x-from.x,attack.z-from.z)
    const bend=reduced ? 0 : crescent ? .43 : arrow ? (i-1)*.65 : i ? .61 : -.61
    const u=(t-start)/.27
    const arc=reduced ? 0 : arrow ? .2 : crescent ? .44 : .58
    function point(out,k){
      const wave=sin(PI*k)
      out.set(lerp(from.x,attack.x,k)+cos(heading)*bend*wave,
        lerp(from.y,.99,k)+arc*wave,lerp(from.z,attack.z,k)-sin(heading)*bend*wave)
    }
    point(a,u)
    const opacity=reduced ? .62 : 1
    if(crescent)batch.mote(moon,a.x,a.y,a.z,.43,.43,color,opacity,reduced ? 0 : -.7+2*u)
    else{
      point(b,u+.02)
      batch.dart(arrow?feather:thorn,a,b,color,opacity)
    }
    if(reduced)return
    batch.mote(star,a.x,a.y,a.z,.25,.25,accent,.46)
    for(let j=1;j<=8 && u>.044*(j-1);j++){
      point(b,Math.max(0,u-.044*j))
      batch.beam(a,b,(crescent ? .15 : .096)*(1-.08*j),color,1-.1*j)
      a.copy(b)
    }
  }

  // 声波、旋风、花冠与月蚀使用相同的判定半径，只有一圈极薄的亮边靠近地面。
  function wave(attack,spec,t,reduced) {
    const {x,z,move}=attack
    const first=petImpactAt(spec,0)
    if(t<first-.21 || t>=.93)return
    const k=clamp((t-first+.21)/.58,0,1)
    const fade=smoothstep(k,0,.32)*(1-smoothstep(k,.43,1))
    const r=spec.radius, altitude=.15
    if(move==='dust'){
      const n=reduced ? 7 : 29
      for(let j=0;j<n;j++){
        const f=reduced ? .64 : (k*1.48+j*.618)%1
        const angle=j*2.4
        const radius=r*(.32+.52*f)
        const size=.073+.019*(j%4)
        batch.mote(j%3?star:petal,x+sin(angle)*radius,2.28-2.1*f,z+cos(angle)*radius,
          size,size*1.47,j%3?accent:color,sin(PI*f)*fade,angle)
      }
      return
    }
    if(move==='eclipse'){
      const h=reduced ? 2.1 : 2.7-.6*k
      batch.mote(moon,x,h,z,.71,.71,accent,fade,-.95)
      if(!reduced){
        a.set(x,altitude,z)
        b.set(x,h,z)
        batch.beam(a,b,.27,color,fade)
      }
    }
    const wind=move==='gale', flower=move==='stomp', roar=move==='roar'
    const loops=reduced ? 1 : wind || roar ? 3 : 1
    for(let j=0;j<loops;j++){
      const radius=r*(reduced ? 1 : .3+.7*smoothstep(t,first-.21+j*.044,first+j*.071))
      const steps=flower?48:24
      for(let n=0;n<=steps;n++){
        const u=n/steps, spin=reduced ? 0 : 4*k
        const angle=u*tau+(wind ? spin+j*tau/3 : 0)
        const dist=radius*(wind ? 1-.66*u : flower ? .74+.26*cos(angle*8) : 1)
        const height=wind ? 1.51*u : roar ? j*.24 : 0
        b.set(x+dist*sin(angle),altitude+height,z+dist*cos(angle))
        if(n)batch.beam(a,b,.081,j===1?accent:color,fade*(wind ? sin(PI*u) : .68))
        if(!reduced && wind && n%7===4){
          batch.mote(feather,b.x,b.y,b.z,.075,.32,accent,.85*fade,1.43)
        }
        if(!reduced && flower && n%6===0 && n!==steps){
          batch.mote(petal,b.x,.33+.36*sin(k*PI),b.z,.16,.28,accent,fade,sin(angle)*.8)
        }
        a.copy(b)
      }
    }
  }

  function strike(attack,reduced){
    const {x,z,move,progress:t}=attack
    const spec=petSkills[move]
    const charge=smoothstep(t,0,.17)*(1-smoothstep(t,.28,.5))
    batch.mote(star,source.x,source.y,source.z,.58,.58,color,charge*(reduced ? .36 : .62),0,.15)
    if(spec.kind==='area')wave(attack,spec,t,reduced)
    if(!reduced && spec.kind==='contact')rush(t,move)
    for(let i=0;i<spec.damage.length;i++){
      const at=petImpactAt(spec,i), age=t-at
      if(spec.kind==='projectile')projectile(attack,i,at,reduced)
      if(move==='claw' && age>=-.07 && age<.19){
        const opacity=smoothstep(age,-.07,0)*(1-smoothstep(age,.044,.19))
        const dir=i===0 ? 1 : -1
        for(let j=reduced?0:-1;j<=(reduced?0:1);j++){
          batch.mote(scratch,x,.92+j*.175,z,.23,.92,j?color:accent,opacity,dir*.98,.63)
        }
      }
      // 逐段读取服务端命中位，后续飞羽被盾挡住或扑空时不补闪光。
      if(!(attack.hitMask & (1<<i)) || age<0 || age>.214)continue
      const power=1-age/.214
      batch.mote(star,x,.86,z,.78,.76,accent,power*(reduced ? .38 : .76),.1,.58)
      if(reduced)continue
      for(let j=0;j<9;j++){
        const angle=j*2.4+i*.72
        const r=.41+(1-power)*(.68+.13*(j%4))
        const y=.73+.37*sin(j*5)+.41*(1-power)
        const size=.084+.067*power
        batch.mote(move==='ram' || move==='stomp' ? petal : star,
          x+r*cos(angle),y,z+r*sin(angle),size,size*1.6,j%3 ? color : accent,power,angle)
      }
    }
    previous=t
  }

  // 防护、休养与出击共享同一批几何体。休养环逐段点亮，时间完全取自战斗快照。
  function lifeEffects(life,ally,time,reduced){
    const {x,y,z}=source
    const resting=life.action==='down'
    const hit=afterglow(time,life.hitAt,.35),aid=afterglow(time,life.aidAt,1.05)
    const heal=Math.max(aid,afterglow(time,life.healAt,.84))
    const wake=afterglow(time,life.revivedAt,.87)
    if(life.action==='follow' && !hit && !heal && !wake)return
    batch??=effectsBatch(actor)
    const mint=0x37ffc4,amber=0xffb535,cyan=0x57cfff
    if(resting || life.action==='retreat'){
      const elapsed=life.reviveAt==null ? 0 : 1-(life.reviveAt-time)/PET_LIFE.reviveDelay
      for(let i=0;i<=24;i++){
        const angle=tau*i/24
        b.set(x+.53*sin(angle),.07,z-.53*cos(angle))
        if(i)batch.beam(a,b,.078,resting ? cyan : amber,resting && i/24>elapsed ? .18 : .82)
        a.copy(b)
      }
      if(resting){
        batch.mote(moon,x,y+.49,z,.28,.28,0xffde83,.97,-.45)
        return
      }
    }
    if(life.action==='evade'){
      const yaw=actor.rotation.y,dx=sin(yaw),dz=cos(yaw)
      for(const sign of [-1,1]){
        a.set(x+sign*.35*dz,y,z-sign*.35*dx)
        b.set(a.x-.92*dx,y+.14,a.z-.92*dz)
        batch.beam(a,b,.1,cyan,.94)
        if(!reduced)batch.mote(feather,b.x,b.y,b.z,.1,.22,cyan,.84,sign*1.1)
      }
    }
    if(hit)batch.mote(star,x,y,z,.83,.73,0xff462b,hit*(reduced ? .55 : 1),.74,.42)
    if(heal){
      batch.mote(cross,x,y+.55+(reduced ? 0 : .44*(1-heal)),z,.24,.24,mint,heal,0,.28)
      const from=ally?.petLife
      if(aid && ally?.hp && from?.hp){
        // 援救时光点沿两宠之间的弧线流向受援者。
        for(let i=0;i<=12;i++){
          const u=i/12
          b.set(lerp(from.x,x,u),lerp(aidHeight,y,u)+.72*sin(PI*u),lerp(from.z,z,u))
          if(i)batch.beam(a,b,.07,mint,.56*aid)
          if(!reduced && Math.round(12*(1-aid))===i)batch.mote(star,b.x,b.y,b.z,.4,.4,accent,aid)
          a.copy(b)
        }
      }
    }
    if(wake){
      const rise=reduced ? .4 : 1-wake
      for(let i=0;i<8;i++){
        const angle=tau*i/8, r=.38+.32*rise
        batch.mote(petal,x+r*sin(angle),y+.73*rise,z+r*cos(angle),.15,.32,
          i%2 ? accent : mint,wake,.66*sin(angle))
      }
    }
  }

  function update(attack,time,reduced=false,life,ally){
    const active=attack && attack.progress<1
    if(id!==undefined && (!active || attack.id!==id || attack.progress<previous))reset()
    source.copy(actor.position)
    if(land)source.y+=.36
    if(active){
      id=attack.id
      batch??=effectsBatch(actor)
      strike(attack,reduced)
    }
    if(life)lifeEffects(life,ally,time,reduced)
    batch?.finish()
  }
  return {update,reset}
}
