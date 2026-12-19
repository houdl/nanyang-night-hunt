import * as T from 'three'
import { ALLEY } from '../game/combat.ts'
import { lettering, shops } from './alleySigns.js'
import { rainSky, rainStreet, shower } from './alleyRain.js'

const {PI,sin,cos} = Math
const brass=0xc78e53, iron=0x262437, teak=0x552d37, cream=0xdba777, porcelain=0x89abae

// 一幢店屋的局部 +Z 朝街。店招、灯罩、雕花和墙体一次合批，只有可拉动的机关独立。
function masonry() {
  const points=[], colors=[], lights=[], palette=new Map()
  let x=0,z=0,c=1,s=0
  function place(u,v,angle) {
    x=u;z=v;c=cos(angle);s=sin(angle)
  }
  function pigment(hue) {
    if(!palette.has(hue)) palette.set(hue,new T.Color(hue))
    return palette.get(hue)
  }
  function lamp(u,y,v,size,hue) {
    lights.push({x:x+c*u+s*v,y,z:z-s*u+c*v,size,color:pigment(hue)})
  }
  function face(hue,gain,...corners) {
    const color=pigment(hue)
    for(const i of corners.length===3?[0,1,2]:[0,1,2,0,2,3]) {
      const [u,y,v]=corners[i]
      points.push(x+c*u+s*v,y,z-s*u+c*v)
      colors.push(color.r*gain,color.g*gain,color.b*gain)
    }
  }
  function panel(hue,u,y,v,w,h,gain=1) {
    const l=u-w/2,r=u+w/2,b=y-h/2,t=y+h/2
    face(hue,gain,[l,b,v],[r,b,v],[r,t,v],[l,t,v])
  }
  function box(hue,u,y,v,w,h,d) {
    const l=u-w/2,r=u+w/2,b=y-h/2,t=y+h/2,a=v-d/2,f=v+d/2
    panel(hue,u,y,f,w,h)
    panel(hue,u,y,a,w,h,.48)
    face(hue,.78,[l,b,a],[l,b,f],[l,t,f],[l,t,a])
    face(hue,.53,[r,b,a],[r,b,f],[r,t,f],[r,t,a])
    face(hue,1.14,[l,t,a],[r,t,a],[r,t,f],[l,t,f])
    face(hue,.31,[l,b,a],[r,b,a],[r,b,f],[l,b,f])
  }
  function lathe(hue,u,v,profile,n=8) {
    const point=(i,[y,r])=>[u+r*sin(i*2*PI/n),y,v+r*cos(i*2*PI/n)]
    for(let i=0;i<n;i++) {
      const gain=.79+.24*cos((i+.84)*2*PI/n)
      for(let j=1;j<profile.length;j++) {
        const a=profile[j-1],b=profile[j]
        face(hue,gain,point(i,a),point(i+1,a),point(i+1,b),point(i,b))
      }
    }
  }
  function line(hue,a,b,t) {
    const [u,y,v]=a,[q,h,k]=b
    const angle=Math.atan2(h-y,q-u), dx=t*sin(angle), dy=t*cos(angle)
    face(hue,1,[u-dx,y+dy,v],[u+dx,y-dy,v],[q+dx,h-dy,k],[q-dx,h+dy,k])
    face(hue,.8,[u,y,v+t],[u,y,v-t],[q,h,k-t],[q,h,k+t])
  }
  function mesh(name) {
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const model = new T.Mesh(geometry,new T.MeshBasicMaterial({side:T.DoubleSide,vertexColors:true}))
    model.name=name
    return model
  }
  // 店内灯光只烘焙到这家店的顶点。保留招牌本身的亮度，柱脚和檐下逐渐变暗。
  let first=0, lightStart=0
  function illuminate() {
    for(let i=first;i<points.length;i+=3) {
      if(Math.max(colors[i],colors[i+1],colors[i+2])>.8) continue
      const x=points[i],y=points[i+1],z=points[i+2]
      const shade=.45+.28*T.MathUtils.smoothstep(y,0,2.6)
      const sky=T.MathUtils.smoothstep(y,3.8,7)
      colors[i]*=shade
      colors[i+1]*=shade
      colors[i+2]=colors[i+2]*shade+.034*sky
      for(let j=lightStart;j<lights.length;j++) {
        const light=lights[j]
        const d=(x-light.x)**2+(y-light.y)**2+(z-light.z)**2
        if(d>10) continue
        const bounce=.21*light.size/(1+1.89*d)
        colors[i]+=bounce*light.color.r
        colors[i+1]+=bounce*light.color.g
        colors[i+2]+=bounce*light.color.b
      }
    }
    first=points.length
    lightStart=lights.length
  }
  return {place,face,panel,box,lathe,line,lamp,lights,mesh,illuminate}
}

function oldTown() {
  const {place,face,panel,box,lathe,line,lamp,lights,mesh,illuminate}=masonry()

  function lantern(x,y,z,size) {
    const bands=(hue,...rings)=>lathe(hue,x,z,rings.map(([v,r])=>[y+v*size,r*size]))
    bands(0xbe202d,[-.4,.18],[-.24,.343],[.24,.343],[.4,.18])
    bands(0xff5031,[-.235,.344],[-.078,.389],[.074,.389],[.235,.344])
    bands(0xffb044,[-.037,.394],[.037,.394])
    bands(brass,[.4,.192],[.48,.192])
    bands(brass,[-.48,.192],[-.4,.192])
    bands(0xde3a25,[-.86,.099],[-.48,.025])
    lamp(x,y,z,1.47*size,0xff4623)
  }

  function streetlamp() {
    lathe(iron,0,0,[[0,.23],[.21,.23],[.34,.156],[.75,.092],[3.45,.058]])
    for(const y of [.25,.76,2.78,3.15]) lathe(brass,0,0,[[y,.114],[y+.062,.114]])
    line(iron,[-.45,3.44,0],[.45,3.44,0],.062)
    for(const sign of [-1,1]) {
      const x=sign*.43
      line(brass,[0,3,0],[x,3.41,0],.035)
      lathe(iron,x,0,[[3.44,.11],[3.61,.185]],6)
      lathe(0xffdd9c,x,0,[[3.61,.181],[4.07,.259]],6)
      lathe(iron,x,0,[[4.07,.322],[4.214,.132],[4.38,0]],6)
      for(const k of [-1,1]) line(iron,[x+.098*k,3.6,.16],[x+.13*k,4.072,.225],.015)
      lamp(x,3.84,0,2.23,0xffbb62)
    }
  }

  function arch(x,r,y,z) {
    const point=(i,d)=>[x+(r+d)*cos(i*PI/12),y+(.69+d)*sin(i*PI/12),z]
    for(let i=0;i<12;i++) {
      const a=point(i,0), b=point(i+1,0)
      face(porcelain,.66,a,b,[b[0],y+1,z],[a[0],y+1,z])
      const border=(j)=>{const [u,v]=point(j,.114); return [u,v,z+.029]}
      face(i===5 || i===6 ? brass:cream,.9,[a[0],a[1],z+.029],[b[0],b[1],z+.029],border(i+1),border(i))
      face(teak,.46,a,b,[b[0],b[1],z-.46],[a[0],a[1],z-.46])
    }
  }

  function shutters(x,y,lit) {
    panel(iron,x,y,-.362,1.56,2.19)
    panel(lit?0xffbc78:0x40517a,x,y,-.34,1.31,1.98)
    for(const sign of [-1,1]) {
      const u=x+sign*(lit?.60:.355)
      panel(0x233345,u,y,-.32,.589,1.92)
      for(let i=-4;i<=4;i++) panel(0x43646c,u,y+i*.193,-.311,.51,.126,1-.044*i)
      panel(cream,x+sign*.76,y,-.306,.092,2.12,.83)
    }
    box(porcelain,x,y-1.1,-.327,1.79,.149,.34)
    panel(teak,x,y,-.29,.085,2.12)
    panel(teak,x,y+.23,-.28,1.49,.074)
    if(lit) lamp(x,y,-.26,1.64,0xff9746)
  }

  // 青花瓷缸、散尾葵与廊下的咖啡桌。
  function sidewalk(side,wall) {
    const x=side*1.73
    lathe(0x315c78,x,0,[[.16,.19],[.52,.306],[.64,.299]])
    for(const y of [.501,.633]) lathe(0xb3d0c9,x,0,[[y,.326],[y+.043,.322]])
    for(let i=0;i<12;i++) {
      const a=i*2.4,h=.51+(i%5)*.143
      const leaf=(d,b,w)=>[x+cos(a)*d+sin(a)*w,.59+b*h,sin(a)*d*.69-cos(a)*w]
      for(const sign of [-1,1]) {
        face(sign>0 ? 0x2f806a:0x194854,1,leaf(0,0,0),leaf(.29,.95,.084*sign),leaf(.59,.79,0),leaf(.26,.763,0))
      }
    }
    const desk=-side*1.25
    box(teak,desk,.561,-.412,1.479,.789,.645)
    box(cream,desk,.956,-.407,1.583,.102,.702)
    panel(wall,desk,.562,-.079,1.376,.614)
    for(const j of [-1,0,1]) {
      const u=desk+j*.414
      face(brass,1,[u-.173,.56,-.071],[u,.77,-.071],[u+.173,.56,-.071],[u,.35,-.071])
      lathe(porcelain,u,-.375,[[1.01,.12],[1.205,.152],[1.227,0]],6)
      lathe(brass,u,-.375,[[1.152,.149],[1.188,.159]],6)
    }
  }

  function facade(w,index,distant) {
    const [name,subtitle,neon]=shops[index%shops.length]
    const wall=[0x8e6675,0x497887,0xb78462,0x557e78][index%4]
    const h=7.81+(index%3)*.42
    // 五脚基下有一整排内退的木门、花砖、挑檐与路面台阶。
    box(0x454254,0,.08,-.88,w,.16,2.67)
    box(0x322537,0,2,-3.12,w,4,2.49)
    panel(0x78433a,0,1.88,-1.862,w-.37,3.42)
    for(let i=-3;i<=3;i++) {
      const u=i*w/8
      panel(iron,u,1.77,-1.82,w*.117,3.07)
      panel((i+index)%3 ? 0xd68857 : 0x733f38,u,2.03,-1.79,w*.097,1.77)
      panel(teak,u,1.99,-1.78,w*.107,.093)
      panel(0x73424a,u,.696,-1.78,w*.092,.696)
    }
    lamp(0,2,-1.49,2.08,0xff8b30)
    for(const sign of [-1,1]) {
      const x=sign*(w/2-.144)
      box(porcelain,x,1.95,0,.294,3.83,.47)
      box(wall,x,.72,0,.31,1.32,.49)
      for(const y of [.261,1.29,2.942]) box(cream,x,y,0,.392,.16,.58)
      box(iron,x,3.134,0,.54,.23,.592)
    }
    arch(0,w/2-.3,3.03,.181)
    box(wall,0,h/2+1.9,-2.31,w,h-3.8,3.85)
    for(const y of [4.14,h-.27,h]) box(porcelain,0,y,-.266,w+.036,.171,.58)
    for(const sign of [-1,1]) {
      const x=sign*w*.216
      shutters(x,5.825,(index+sign+3)%3!==0)
      panel(cream,sign*(w/2-.23),5.96,-.34,.169,3.28,.87)
      if(!distant) {
        box(iron,x,5.36,.086,1.94,.079,.094)
        for(let i=-3;i<=3;i++) box(brass,x+i*.259,5.06,.086,.035,.62,.049)
      }
    }
    // 带冠花的女儿墙，背后压着两层瓦檐。
    box(wall,0,h+.24,-.48,w*.72,.497,.44)
    box(porcelain,0,h+.494,-.447,w*.76,.1,.559)
    face(wall,1,[-w*.32,h+.52,-.428],[0,h+1.295,-.428],[w*.32,h+.52,-.428])
    for(const sign of [-1,1]) {
      line(cream,[0,h+1.295,-.39],[w*.32*sign,h+.5,-.39],.058)
      lathe(porcelain,sign*(w*.5-.23),-.32,[[h,.129],[h+.34,.129],[h+.56,0]],6)
    }
    for(let i=-4;i<=4;i++) panel(iron,i*w*.068,h+.288,-.244,w*.041,.204)
    face(0x572f45,.98,[-w/2,h-.2,-.54],[w/2,h-.2,-.54],[w/2,h+1.26,-4.67],[-w/2,h+1.26,-4.67])

    // 门楣书中文店名，下面一行是马来文品类。垂直霓虹招牌与墙面齐向街口。
    box(iron,0,3.8,.337,3.74,.966,.226)
    for(const y of [3.36,4.24]) panel(brass,0,y,.456,3.68,.054)
    lettering(face,name,0xffce7e,0,3.904,.468,.526)
    lettering(face,subtitle,neon,0,3.501,.47,.142)
    lamp(0,3.85,.52,1.36,neon)
    const side=index%2 ? -1:1
    if(!distant) {
      const x=side*(w/2-.513)
      box(teak,x,5.53,.345,1.026,3.104,.396)
      panel(iron,x,5.53,.556,.956,3.01)
      for(const offset of [-1,1]) {
        panel(neon,x+.448*offset,5.53,.574,.031,2.96)
        panel(neon,x,5.53+1.47*offset,.574,.92,.036)
      }
      lettering(face,name.slice(2),neon,x,5.53,.598,.711,true)
      lamp(x,5.56,.674,2.42,neon)
      sidewalk(side,wall)
    }
    for(const sign of [-1,1]) {
      const x=sign*(w/2-.759)
      line(iron,[x,3.66,.28],[x,3.15,.28],.023)
      lantern(x,2.745,.28,.879)
    }
    if(!distant) {
      for(let i=-4;i<=4;i++) {
        const x=i*w*.092, d=w*.046, tone=i%2 ? wall:0xdeb287
        face(tone,.91,[x-d,3.2,-1.74],[x+d,3.2,-1.74],[x+d,2.67,-.653],[x-d,2.67,-.653])
        panel(tone,x,2.559,-.65,2*d,.226,.78)
        face(tone,.76,[x-d,2.45,-.65],[x+d,2.45,-.65],[x,2.351,-.65])
      }
    }
    illuminate()
  }

  for(const side of [-1,1]) {
    const offset=side>0 ? 1:0
    for(let i=-1;i<=1;i++) {
      place(side*11.95,i*5.51,-side*PI/2)
      facade(5.5,i+2+offset,false)
    }
    for(const end of [-1,1]) {
      place(side*8.44,end*10.48,Math.atan2(-side*8.44,-end*10.48))
      facade(7.18,offset+(end===1 ? 2:0),false)
      place(side*10.83,end*6.58,side*end*.51)
      streetlamp()
      place(side*4.96,end*12.59,0)
      streetlamp()
      for(let i=0;i<3;i++) {
        place(side*5.82,end*(15.85+i*5.56),-side*PI/2)
        facade(5.56,i+2*offset+1,i>0)
      }
    }
  }

  for(const end of [-1,1]) {
    place(0,18.63*end,end===1 ? PI:0)
    const cord=i=>[i*1.41,5.86-.97*cos(i*PI/8),0]
    for(let i=-4;i<4;i++) {
      line(iron,cord(i),cord(i+1),.023)
      if(i%2) lantern(cord(i)[0],cord(i)[1]-.296,0,.64)
    }
    // 纵深中的廊道和窗火逐渐没入蓝紫色雾气。
    for(const sign of [-1,1]) {
      for(let j=0;j<3;j++) {
        const u=sign*(5.9+j*.27)
        box(iron,u,3,-(13+j*3),2.7,6+j*.53,3.3)
        for(let k=0;k<3;k++) panel(0xff8f58,u,1.4+k*1.56,-(11.32+j*3),1.65,.378)
      }
      for(let i=0;i<3;i++) {
        const u=sign*(3.75+i*.49)
        box(iron,u,1.62,-(7+i*3.41),.094,3.23,.094)
        lamp(u,3.33,-(7+i*3.41),1.84,0xff9a46)
        box(0xffc574,u,3.33,-(7+i*3.41),.36,.51,.343)
      }
    }
  }
  return {props:mesh('alleyShophouses'),lights}
}

// 低矮的麻袋、铜箍木座和拉环，左右两座共用几何，拉下的一侧先下沉再回弹。
function sandbags() {
  const {lathe,box,line,mesh}=masonry()
  lathe(iron,0,0,[[.013,.417],[.084,.421],[.124,.36],[.135,0]],12)
  lathe(brass,0,0,[[.078,.427],[.125,.429]],12)
  lathe(0xc3823f,0,0,[[.124,.263],[.19,.346],[.38,.298],[.537,.117],[.67,.176],[.689,0]],10)
  lathe(0x8b2e25,0,0,[[.294,.331],[.389,.306]],10)
  for(const h of [.479,.518,.557]) lathe(0xffd98e,0,0,[[h,.19],[h+.032,.175]],10)
  for(const sign of [-1,1]) {
    box(0x7d4327,sign*.298,.527,-.119,.081,.791,.125)
    box(brass,sign*.298,.659,-.119,.1,.072,.135)
    line(0xffdc87,[sign*.267,.86,-.116],[sign*.072,.54,.21],.032)
  }
  box(brass,0,.882,-.119,.721,.126,.157)
  const ring=i=>[.19*cos(i*PI/8),.739+.19*sin(i*PI/8),.206]
  for(let i=0;i<16;i++) line(0xffea86,ring(i),ring(i+1),.043)
  const left=mesh('leftSandbag')
  const right=left.clone()
  right.material=left.material.clone()
  right.name='rightSandbag'
  left.position.set(-ALLEY.ropeX,0,ALLEY.ropeZ)
  right.position.set(ALLEY.ropeX,0,ALLEY.ropeZ)
  return [left,right]
}

export function createAlley(scene,reduced=false) {
  let seed=102044
  const random=()=>(seed=seed*16807%2147483647)/2147483647
  const clock={value:0}, lift={value:0}, omen={value:0}
  const cut={value:new T.Vector4(0,0,0,1)}
  const trap={value:new T.Vector2(0,1)}
  const {props,lights}=oldTown()
  const bags=sandbags()
  const warm=new T.Color(0xffd5b2), cool=new T.Color(0xb3b9ff)
  const backdrop=new T.Color(0x434c83), bruise=new T.Color(0x33254c)
  const key=new T.DirectionalLight(warm,2.7)
  key.position.set(-6,7,4)
  const rim=new T.DirectionalLight(0x79caff,3.73)
  rim.position.set(4,4,-8)
  scene.background=backdrop.clone()
  scene.fog=new T.Fog(backdrop,15,46)
  scene.add(new T.HemisphereLight(0xe0e7ff,0x9680ae,1.43),key,rim,
    props,rainStreet(lights,random,clock,omen,trap),...bags,
    rainSky(clock,lift,omen),shower(lights,random,clock,cut,reduced))
  return {
    props,
    update(time,camera,intensity=0,alley) {
      clock.value=reduced ? 0:time
      omen.value=T.MathUtils.clamp(intensity,0,1)
      lift.value=T.MathUtils.clamp((6-camera.position.y)*.058,0,.317)
      scene.fog.color.lerpColors(backdrop,bruise,omen.value)
      key.color.lerpColors(warm,cool,omen.value)
      const plane=props.material.clippingPlanes?.[0]
      if(plane) cut.value.copy(plane.normal).setW(plane.constant)
      else cut.value.set(0,0,0,1)
      const cooldown=alley?.cooldown ?? 0
      trap.value.set(T.MathUtils.clamp((alley?.sand ?? 0)/ALLEY.sandTime,0,1),
        1-T.MathUtils.clamp(cooldown/ALLEY.cooldown,0,1))
      for(const bag of bags) {
        const pulled=alley?.ropeX===bag.position.x && !reduced
        const down=pulled ? T.MathUtils.smoothstep(cooldown,ALLEY.cooldown-.39,ALLEY.cooldown):0
        bag.scale.y=1-.36*down
        const glow=cooldown>0 ? .45+.17*trap.value.y : 1.22+.13*sin(clock.value*3.)
        bag.material.color.setRGB(glow,glow,glow)
      }
    },
  }
}
