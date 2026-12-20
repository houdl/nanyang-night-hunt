import * as T from 'three'

const {PI,sin,cos}=Math
const tau=2*PI

// 湖心正前方保留一段水道。前景只有系泊的木舟，岛上树冠按离岸距离分层。
export function chiniShore(){
  const positions=[],colors=[],glow=[]
  const palette=new Map()
  let seed=67139
  const random=()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    return seed/4294967296
  }
  const offset=([x,y,z],dx,dy,dz)=>[x+dx,y+dy,z+dz]
  function face(tint,light,...points){
    if(!palette.has(tint))palette.set(tint,new T.Color(tint))
    const c=palette.get(tint)
    const vertex=p=>{
      positions.push(...p)
      colors.push(c.r*light,c.g*light,c.b*light)
    }
    for(let i=2;i<points.length;i++){
      vertex(points[0]);vertex(points[i-1]);vertex(points[i])
    }
  }
  // 斜干、竹竿和船桨都沿端点连线取横截面。
  function stem(a,b,lo,hi,tint,n=5) {
    const dir=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize()
    const ref=Math.abs(dir.y)>.98?new T.Vector3(0,0,1):new T.Vector3(0,1,0)
    const side=new T.Vector3().crossVectors(dir,ref).normalize()
    const up=new T.Vector3().crossVectors(dir,side)
    const circle=(p,r,t)=>{
      const u=cos(t)*r,v=sin(t)*r
      return offset(p,side.x*u+up.x*v,side.y*u+up.y*v,side.z*u+up.z*v)
    }
    for(let j=0;j<n;j++){
      const t=j*tau/n,w=(j+1)*tau/n
      face(tint,.51+.46*Math.max(0,cos(t-.92)),circle(a,lo,t),circle(a,lo,w),circle(b,hi,w),circle(b,hi,t))
    }
  }
  // 一圈不规则侧壁和向光的顶面拼出陆地、礁岩、雨林树冠。
  function mound(p,xr,height,zr,tint,n=7){
    const ring=[]
    const top=offset(p,(random()-.5)*xr*.44,height,(random()-.5)*zr*.46)
    for(let i=0;i<n;i++){
      const r=.74+random()*.37,a=i*tau/n
      ring.push(offset(p,xr*r*cos(a),height*(.37+.34*random()),zr*r*sin(a)))
    }
    for(let i=0;i<n;i++){
      const a=ring[i],b=ring[(i+1)%n]
      face(tint,.53+random()*.53,top,a,b)
      face(tint,.16+random()*.27,offset(p,0,-.33*height,0),b,a)
    }
  }
  // 叶片沿抛物线弯垂，尖端切成不等距的羽叶，留出月色透过的缺口。
  function frond(p,a,length,lift,droop,tint,palm){
    const dx=cos(a),dz=sin(a),width=length*(palm ? .13 : .205)
    const tip=(t,lateral,sag)=>offset(p,
      length*dx*t-dz*lateral,lift*t-droop*t*t-sag,length*dz*t+dx*lateral)
    const steps=palm?6:3
    for(let j=0;j<steps;j++){
      const t=j/steps,u=(j+1)/steps
      const low=tip(t,0,0),high=tip(u,0,0)
      const w=width*sin(PI*(t+u)*.5)*(.87+.26*random())
      for(const s of [-1,1]){
        const bright=(s===1 ? .71 : .42)+random()*.29
        const rim=tip(Math.min(1,t+.073),s*w,w*.41)
        const outer=tip(Math.min(1,u+.056),s*w*.82,w*.62)
        face(tint,bright,low,high,outer,rim)
        if(palm && j>0 && j<steps-1){
          const edge=tip(Math.min(1,u+.071+random()*.092),s*w*1.19,w*1.34)
          face(tint,bright*.73,rim,edge,outer)
        }
      }
    }
  }
  function palm(x,y,z,height,lean,tilt){
    const start=[x,y,z]
    const center=t=>offset(start,lean*t*(1.43-.43*t),height*t,tilt*t+.31*sin(t*PI))
    for(let i=0;i<6;i++){
      const a=i/6,b=(i+1)/6
      stem(center(a),center(b),.245-.126*a,.224-.12*b,i%2?0x153534:0x163036,6)
    }
    const crown=center(1)
    const spread=Math.min(height*.57,3.83)
    mound(crown,.52,.49,.5,0x0a2829,6)
    const angle=random()*tau
    for(let j=0;j<10;j++){
      const r=spread*(.71+random()*.37)
      const lift=j<7 ? .64+.46*random() : 1.58+.24*random()
      frond(crown,angle+j*2.4,r,r*lift,r*(lift+(j<7 ? .21+random()*.35 : -.46)),j%3?0x10443b:0x20625a,true)
    }
  }
  function vines(branch,height){
    for(let j=0;j<4;j++){
      const p=offset(branch,.37*j,0,.19*sin(j))
      const length=height*(.37+random()*.59)
      let last=p
      for(let k=1;k<=4;k++){
        const tip=offset(p,.19*sin(k+j),-length*k*.25,.12*cos(j*k))
        const left=k%2?-.18:.18
        face(0x092929,1,last,offset(last,.062,0,.036),offset(tip,.05,0,.028),tip)
        face(0x135044,.9,last,offset(last,left,-.26,.04),offset(last,.015,-.4,.05))
        last=tip
      }
    }
  }
  const stone=0x183741,fern=0x185348
  function island(x,z,width,depth,scale,trees) {
    const p=[x,-1.64,z]
    mound(p,width*1.08,3.43,depth,stone,12)
    mound(p,width,3.92,depth*.96,0x103735,12)
    const angle=Math.atan2(z,x),dx=cos(angle),dz=sin(angle)
    for(let j=0;j<14;j++){
      const t=2*random()-1,drift=depth*(random()-.26)
      const px=x-dz*width*t*.73+dx*drift,pz=z+dx*width*t*.73+dz*drift
      const h=(.81+.51*random())*(1.11-.51*Math.abs(t))*scale
      const base=[px,-.31,pz]
      const r=h*.57
      const tint=j%2?0x0a373e:0x0c3038
      mound(base,r,h,r*.81,tint)
      const branch=offset(base,0,h*.41,0)
      for(let k=0;k<4;k++){
        const a=random()*tau
        const patch=offset(branch,.36*r*cos(a),0,.36*r*sin(a))
        mound(patch,r*.62,h*(.39+random()*.38),r*.51,k%2?0x13534a:0x0a4542,6)
      }
      if(j%4===0)vines(offset(branch,-dx*r*.72,h*.24,-dz*r*.72),h*.72)
    }
    for(let j=0;j<20;j++){
      const a=angle+PI+(random()-.5)*3.66
      const r=.73+.28*random()
      const rock=[x+width*cos(a)*r,-1.43,z+depth*sin(a)*r]
      mound(rock,.84+random()*1.82,1.77+1.18*random(),1.33,j%4?stone:0x102d33,6)
      if(j%3===0){
        const base=offset(rock,0,1.42,0)
        for(let k=0;k<7;k++)frond(base,k*2.43,.6+random(),1.87+random(),.64+random(),k%2?fern:0x2b7764,false)
      }
    }
    for(const [a,b,h,l,t] of trees)palm(x+a,.21,z+b,h,l,t)
  }
  // 近岸留出月亮的方向，远岸的树冠随雾衰减。
  island(-27.7,-22,9.4,7.9,4.51,[[-1,-1,10.4,-3,1],[3,2,9.34,1.05,1.2],[5,2,6.76,1.59,3]])
  island(24.7,-26,10.3,8.3,5.87,[[-4,3,9.91,-4.73,2.94],[-3,2,7.13,-2.4,.18],[.5,2,11.74,.75,-2.61],[4,1,8.13,2.8,1]])
  island(30.6,-1.2,7.69,10.4,4.3,[[-4,0,8.8,-2.71,2.41],[-3,3,5.96,-1,-3]])
  island(-32.7,6.5,10.7,9.8,5.6,[[6,-3,9.14,2.61,-2.7],[4,-2,6.5,2.6,-3]])
  island(14,31,14,9.5,5.2,[[-6,-4,7.21,-2,-3],[1,-4,9.59,3,-3.6],[3,-4,5.91,2.36,-2.43]])
  island(-19,34,10.3,9.3,3.76,[[3,-5,7.7,2.7,-1]])

  const amber=0xff9d27,brass=0x8f5f2a,wood=0x563730,black=0x12212a
  function lamp(p,r) {
    const foot=offset(p,0,-1.46*r,0),top=offset(p,0,1.46*r,0)
    const rim=offset(p,0,1.17*r,0)
    stem(foot,offset(p,0,-1.04*r,0),r*.62,r,brass,6)
    stem(offset(p,0,-1.04*r,0),rim,r,r,amber,6)
    stem(offset(p,0,-.74*r,0),offset(p,0,.69*r,0),1.045*r,1.045*r,0xffefac,6)
    stem(rim,top,r*1.29,r*.57,wood,6)
    glow.push(...p)
  }
  // 木舟的船头和船尾都上翘。船帮嵌入赭红饰条，竹篷用弯肋撑起。
  function perahu(x,z,yaw,scale,canopy){
    const at=(u,h,v=0)=>[x+scale*(u*cos(yaw)-v*sin(yaw)),h*scale,z+scale*(u*sin(yaw)+v*cos(yaw))]
    const point=(t,s,h,inset=1)=>{
      const side=.74*(1-Math.pow(Math.abs(t),2.15))
      return at(2.86*t,h+.48*t**4+.12*t,s*side*inset)
    }
    for(let j=0;j<10;j++){
      const t=j/5-1,u=t+.2
      for(const s of [-1,1]){
        face(black,1,point(t,s,-1.43,.14),point(t,s,-.27,.88),point(u,s,-.27,.88),point(u,s,-1.43,.14))
        face(0x20343c,.91,point(t,s,-.27,.88),point(t,s,.11),point(u,s,.11),point(u,s,-.27,.88))
        face(0x974029,.8,point(t,s,.11),point(t,s,.19),point(u,s,.19),point(u,s,.11))
        face(brass,1,point(t,s,.19),point(t,s,.23),point(u,s,.23),point(u,s,.19))
        face(0x1f1c28,1,point(t,s,.23),point(u,s,.23),point(u,s,.08,.84),point(t,s,.08,.84))
      }
      face(wood,.51,point(t,1,.08,.84),point(t,-1,.08,.84),point(u,-1,.08,.84),point(u,1,.08,.84))
    }
    for(const s of [-1,1]){
      stem(at(s*2.79,.42),at(s*2.97,s===1?1.02:.86),.076,.036,wood)
      stem(at(-.82*s,.2,-.71),at(-.82*s,.2,.71),.098,.098,wood,4)
    }
    stem(at(1.17,.27,.55),at(1.39,1.86,.55),.047,.029,wood)
    stem(at(1.31,1.83,.55),at(1.97,1.81,.55),.041,.04,brass)
    stem(at(1.81,1.81,.55),at(1.81,1.55,.55),.018,.018,black,3)
    lamp(at(1.81,1.29,.55),.18*scale)
    stem(at(-1.23,.34,-.41),at(-.57,-.14,1.32),.041,.041,brass)
    stem(at(-.57,-.14,1.32),at(-.21,-.69,2.19),.063,.167,wood,4)
    if(!canopy)return
    const arch=(u,t)=>at(u,.26+1.04*sin(t),.73*cos(t))
    for(let i=0;i<9;i++){
      const a=PI*i/9,b=PI*(i+1)/9
      face(i%2?0x635541:0x90704f,.36+.29*sin(a),arch(-1.38,a),arch(-1.34,b),arch(.41,b),arch(.43,a))
      for(const u of [-1.38,-.52,.42])stem(arch(u,a),arch(u,b),.041,.041,0x422d30,4)
    }
  }
  perahu(-11.6,-18.6,.31,.94,true)
  perahu(13.3,-16.7,-.39,1.11,false)
  perahu(20,6.52,1.28,.87,true)
  perahu(-16,15.2,-.84,.9,false)
  // 岸边少量竹竿悬挂渔火，照出散落的小渔网。
  function net(x,z,angle,height){
    const far=[x+cos(angle)*3.14,height-.53,z+sin(angle)*3.14]
    const tip=[x,height,z]
    for(const p of [tip,far])stem([p[0]-.21,-1.6,p[2]],p,.071,.048,wood)
    lamp(offset(tip,.04,-.32,.08),.184)
    const cord=t=>offset(tip,(far[0]-x)*t,-.42-t*.53-.53*sin(t*PI),(far[2]-z)*t)
    for(let i=0;i<6;i++){
      const p=cord(i/6),q=cord((i+1)/6)
      stem(p,q,.026,.026,brass,3)
      stem(p,offset(q,0,-1.76,0),.019,.019,black,3)
    }
  }
  net(16.7,-18.8,.21,1.44)
  net(-16.3,-12.63,-1.31,1.18)
  net(3,24.2,.98,1.68)

  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const props=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  props.name='chiniShore'
  return {props,glow}
}
