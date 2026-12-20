import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'
import { HAUNT } from '../game/haunt.ts'

const { PI, cos, sin }=Math
const tau=2*PI
const rim=ARENA_RADIUS+.35

// 浮台之外的高脚屋、挑檐、栏杆、木桩和棕榈合成一套顶点色几何。
// 沿圆周旋转局部坐标，+Z 一律指向场地中心。
function village() {
  const points=[], colors=[], halos=[], sizes=[], palette=new Map()
  let x=0,z=0,s=0,c=1
  function place(angle,distance) {
    c=cos(angle); s=sin(angle)
    x=-distance*s; z=-distance*c
  }
  function face(tint,gain,a,b,d,e) {
    if(!palette.has(tint))palette.set(tint,new T.Color(tint))
    const color=palette.get(tint)
    for(const [u,y,v] of e ? [a,b,d,a,d,e] : [a,b,d]) {
      points.push(x+u*c+v*s,y,z-u*s+v*c)
      colors.push(color.r*gain,color.g*gain,color.b*gain)
    }
  }
  function box(color,u,h,v,w,height,depth,light=1) {
    const a=u-w/2,b=u+w/2,y=h-height/2,t=y+height,j=v-depth/2,k=j+depth
    face(color,light,[a,y,k],[b,y,k],[b,t,k],[a,t,k])
    face(color,.56*light,[a,y,j],[b,y,j],[b,t,j],[a,t,j])
    face(color,.42*light,[a,y,j],[a,y,k],[a,t,k],[a,t,j])
    face(color,.74*light,[b,y,j],[b,y,k],[b,t,k],[b,t,j])
    face(color,1.26*light,[a,t,j],[b,t,j],[b,t,k],[a,t,k])
  }
  function glow(u,y,v,size) {
    halos.push(x+u*c+v*s,y,z-u*s+v*c)
    sizes.push(size)
  }
  const wood=0x583435, eaves=0xc1804c, bamboo=0x96503a, lamp=0xffb45b
  function house(i) {
    const hue=[0x815263,0x336075,0x5c4856][i%3]
    const roof=[0x416384,0x843e51,0x19606a][i%3]
    const high=3.35+.35*(i%3)
    // 独立木桩，底层透出水面。码头接窄梯与长廊。
    for(let j=-2;j<=2;j++) {
      for(const v of [-2,1.55]) box(wood,j*1.45,-.32,v,.22,2.99,.22)
      box(wood,j*1.45,(high+.81)/2,1.55,.145,high-.81,.15)
      box(eaves,j*1.45,1.58,1.55,.2,.13,.21)
    }
    box(wood,0,.84,-.26,6.39,.31,4.26)
    box(eaves,0,.96,1.86,6.4,.084,.12)
    for(let j=0;j<6;j++)box(bamboo,0,.83-j*.174,2.04+j*.288,1.49,.105,.307)
    box(hue,0,(high+1)/2,-.92,5.8,high-1,3.15)
    box(wood,0,1.89,.672,1.28,1.8,.09)
    for(const k of [-1,1]) {
      box(eaves,k*.64,1.89,.736,.089,1.8,.09)
      box(lamp,k*.24,2.27,.74,.36,.79,.036,.76)
      box(bamboo,k*1.945,1.58,1.66,2.26,.115,.13)
      for(let j=0;j<9;j++) box(eaves,k*(.895+j*.265),1.28,1.65,.062,.51,.062)
      for(const u of [1.26,2.26]){
        box(wood,k*u,2.17,.69,.991,1.734,.061)
        const lit=i+u<=9 || k>0
        box(lamp,k*u,2.17,.751,.76,1.43,.04,lit ? 1 : .12)
        box(wood,k*u,2.17,.78,.074,1.48,.048)
        for(let j=0;j<4;j++)box(bamboo,k*u,1.62+.38*j,.78,.81,.043,.05)
        if(lit)glow(k*u,2.17,.795,1.66)
      }
      // 屋顶双坡，脊线向端头挑起；山墙中嵌入通花菱纹。
      face(hue,.86,[0,high+2,1],[0,high,1],[k*3,high,1])
      for(let j=0;j<12;j++) {
        const side=n=>k*n*.302, top=n=>high+2.28-n*.21
        const tile=(n,v)=>[side(n),top(n)+.11*v,v]
        face(roof,.77+.27*(j%2),tile(j,-3),tile(j,2.2),tile(j+1,2.2),tile(j+1,-3))
        face(eaves,1,tile(j,2.2),tile(j+1,2.2),[side(j+1),top(j+1)+.099,2.2],[side(j),top(j)+.099,2.2])
        face(wood,.9,[side(j),top(j)+.099,2.2],[side(j+1),top(j+1)+.099,2.2],[side(j+.5),top(j)-.232,2.2])
      }
      for(let j=1;j<=4;j++) {
        const u=j*.467*k,y=high+1.495-.321*j
        face(eaves,1,[u-.17,y,1.02],[u,y+.15,1.02],[u+.17,y,1.02],[u,y-.15,1.02])
      }
      const l=k*2.67
      box(wood,l,high-.36,2.22,.32,.95,.32)
      box(lamp,l,high-.36,2.22,.36,.66,.36,1.3)
      glow(l,high-.36,2.42,2.04)
    }
    box(eaves,0,high,1.89,6.7,.14,.18)
    box(wood,0,high+.64,1.023,.78,.78,.06)
    face(lamp,1,[-.31,high+.64,1.07],[0,high+.96,1.07],[.31,high+.64,1.07],[0,high+.32,1.07])
    box(eaves,0,high+2.31,2.2,.122,.94,.121)
  }
  function palm(h) {
    const tone=0x09505a
    const point=(j,theta)=>[.5*sin(j*.52)+.14*cos(theta),-1.4+h*j/6,.14*sin(theta)]
    for(let j=0;j<6;j++)for(let k=0;k<6;k++){
      const a=k*PI/3,b=a+PI/3
      face(0x503037,.84+.36*sin(a),point(j,a),point(j+1,a),point(j+1,b),point(j,b))
    }
    for(let j=0;j<10;j++) {
      const a=j*2.4, len=2.6+.61*cos(j*4)
      const leaf=(d,w)=>[d*len*cos(a)-w*sin(a),h-1.4+sin(d*PI)*.85-d*(.89+.7*sin(j*3))-.63*Math.abs(w),d*len*sin(a)+w*cos(a)]
      for(const sign of [-1,1])for(let k=0;k<8;k++) {
        const d=k/8,edge=sign*(.12+.26*sin(d*PI))
        face(tone,.65+sign*.24+.11*sin(k),leaf(d,0),leaf(d+.125,0),leaf(d+.16,edge*.84),leaf(d+.09,edge))
      }
    }
  }
  for(let i=0;i<12;i++){
    place((i+.5)*tau/12,18.2+(i%3)*1.25)
    house(i)
    if(i%3!==0) {
      place(i*tau/12,20.2)
      palm(7.1+1.15*sin(i*1.77))
    }
  }
  // 灯柱间留出四条栈桥，靠水一侧以一圈金钉勾出可行走范围。
  for(let i=0;i<32;i++) {
    place(i*tau/32,rim+.27)
    if(i%8===0) {
      for(let j=0;j<17;j++)box(wood,0,-.17-.018*j,-.39*j,1.88,.155,.38)
      continue
    }
    box(wood,0,-.36,0,.215,2.55,.216)
    for(const y of [.05,.71])box(eaves,0,y,0,.262,.115,.262)
    if(i%2===1) {
      box(lamp,0,1.055,0,.27,.47,.27)
      box(bamboo,0,1.33,0,.38,.099,.38)
      glow(0,1.06,0,1.29)
    }
    if(i%8!==7) {
      place((i+.5)*tau/32,rim+.219)
      box(wood,0,.55,0,2.29,.126,.119)
    }
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const props=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  props.name='stiltHouses'
  const bulbs=new T.BufferGeometry()
  bulbs.setAttribute('position',new T.Float32BufferAttribute(halos,3))
  bulbs.setAttribute('size',new T.Float32BufferAttribute(sizes,1))
  return {props,bulbs}
}

const random=`
  float hash(vec2 p) {
    vec3 a=fract(p.xyx*vec3(.1031,.103,.0973));
    a+=dot(a,a.yzx+33.33);
    return fract((a.x+a.y)*a.z);
  }
  float noise(vec2 p) {
    vec2 q=floor(p),f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(hash(q),hash(q+vec2(1,0)),f.x),mix(hash(q+vec2(0,1)),hash(q+1.),f.x),f.y);
  }
`

// 湖面与天空共用一张远景，视线和水面相交处用波纹折射月影与沿岸灯光。
function inlet(clock,omen,night) {
  const sky=new T.Mesh(new T.SphereGeometry(1,24,16),new T.ShaderMaterial({
    uniforms:{clock,omen,night},side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 direction;
      void main(){
        direction=position;
        gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
      }`,
    fragmentShader:`
      uniform float clock,omen,night;
      varying vec3 direction;
      ${random}
      void main(){
        vec3 d=normalize(direction);
        float a=atan(d.x,-d.z);
        vec3 moon=normalize(vec3(-.03,.139,-1.));
        vec3 sky=vec3(.004,.009,.063);
        vec3 mist=mix(vec3(.043,.328,.408),vec3(.237,.144,.35),omen);
        float t=clock*.31;
        vec3 col;
        if(d.y<0.){
          vec2 p=cameraPosition.xz-d.xz*(cameraPosition.y+1.35)/d.y;
          // 地平线附近每像素跨过多道细波，压低高频扰动和反光，避免眩光碎成盐粒。
          float nearWater=1.-smoothstep(.085,.51,length(fwidth(p)));
          float wave=noise(p*vec2(1.7,14.)+vec2(t,2.*t));
          float fine=noise(p*vec2(6.,41.)-t);
          wave=mix(.5,wave,nearWater);
          fine=mix(.5,fine,nearWater*nearWater);
          float offset=(wave-.5)*.11+(fine-.5)*.043;
          float banks=atan(p.x,-p.y)+offset;
          float glint=smoothstep(.32,.82,wave+.22*fine);
          float gold=pow(max(0.,-cos(12.*banks)),10.)*glint;
          float silver=exp(-abs(a+.03+offset)*12.)*glint;
          col=vec3(.008,.067,.101)*(.76+.58*wave)+.088*mist;
          col+=(vec3(1.,.358,.081)*gold*.43+vec3(.34,.76,1.)*silver*.57)*(.112+.888*nearWater);
          col=mix(col,mist*.43,smoothstep(-.062,0.,d.y));
        }else {
          float h=d.y,dist=length(d-moon);
          col=mix(mist,sky,smoothstep(.0,.49,h));
          vec2 p=vec2(a,h);
          float thin=noise(p*vec2(4.,52.)+t*.12)+.3*noise(p*vec2(17.,117.)+t*.38);
          col+=vec3(.13,.11,.27)*smoothstep(.67,1.2,thin);
          float star=hash(floor(p*117.));
          col+=smoothstep(.97,1.,star)*(1.-smoothstep(.0,.148,length(fract(p*117.)-.5)));
          col+=vec3(.39,.78,1.)*(.64*exp(-dist*8.)+.24*exp(-abs(dist-.084)*129.));
          float clouds=noise(d.xy*95.)*.18+smoothstep(.67,1.16,thin)*.27;
          vec3 pearl=vec3(.96,1.,.931)-vec3(.41,.14,.15)*clouds;
          col=mix(col,pearl,1.-smoothstep(.077,.078,dist));
          float ridge=.048+.019*sin(a*14.)+.013*sin(a*45.)+.004*sin(a*212.);
          if(h<ridge)col=mist*.46;
          if(h<.026+.009*sin(a*21.)+.003*sin(a*117.))col=mist*.19;
        }
        gl_FragColor=vec4(col*mix(vec3(1.),vec3(.18,.038,.28),night),1.);
        #include <colorspace_fragment>
      }`,
  }))
  sky.name='moonlitInlet'
  sky.frustumCulled=false
  sky.renderOrder=10
  return sky
}

// 柚木板缝、木节、铆钉和黄铜嵌花在地面坐标生成。顶部始终在 y=0，不遮挡技能预警。
function pier(omen,night,refuge) {
  const deck=new T.Mesh(new T.CircleGeometry(rim,96).rotateX(-PI/2),new T.ShaderMaterial({
    uniforms:{omen,night,refuge},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float omen,night;
      uniform vec2 refuge;
      varying vec2 p;
      ${random}
      float line(float d,float w) {
        float aa=max(.003,fwidth(d)*.67);
        return 1.-smoothstep(w-aa,w+aa,abs(d));
      }
      void main(){
        float r=length(p), a=atan(p.x,p.y);
        float row=floor(p.y*1.98);
        vec2 board=vec2(p.x*.245+hash(vec2(row,2.)),p.y*1.98);
        vec2 uv=fract(board);
        float variant=hash(floor(board));
        float grain=noise(vec2(p.x*.74,p.y*42.)+variant*23.);
        grain+=noise(vec2(p.x*2.5,p.y*106.)+.51*grain)*.45;
        vec2 edge=min(uv,1.-uv)*vec2(4.082,.505);
        float gap=min(edge.x,edge.y);
        float nails=length(edge-vec2(.119,.097));
        float wear=.72+.47*variant+.26*grain;
        vec3 wood=mix(vec3(.121,.065,.075),vec3(.152,.088,.070),variant)*wear;
        wood*=1.-.62*line(gap,.009)-.31*line(nails,.019);
        wood+=.136*line(gap-.02,.004)*vec3(.67,.53,.56);
        float gold=line(r-10.78,.041)+line(r-11.08,.024)+line(r-4.56,.031)+line(r-4.69,.017);
        float petal=cos(8.*a);
        gold+=line(r-2.43-1.57*petal,.024)+line(r-2.11+1.62*petal,.018);
        gold+=line(r-3.95-.39*cos(16.*a),.023);
        float braid=abs(fract(a*10.185916+.5)-.5);
        gold+=line(abs(r-10.48)+braid*.59-.218,.017);
        wood=mix(wood,vec3(.55,.289,.087)*wear,.55*min(1.,gold));
        vec3 view=normalize(cameraPosition-vec3(p.x,0.,p.y));
        float glint=pow(max(0.,dot(view,normalize(vec3(0.,.47,1.)))),12.);
        vec3 col=wood*vec3(.59,.65,.84)+vec3(.014,.057,.089)*wear;
        col+=vec3(.08,.147,.23)*glint*grain;
        float glow=exp(-abs(r-11.5)*.53)*(.47+.43*cos(16.*a+3.14159));
        col+=vec3(.68,.201,.038)*glow*wear;
        col=mix(col,col*vec3(.73,.58,1.31),omen);
        float d=length(p-refuge);
        float sheltered=1.-smoothstep(${HAUNT.lightRadius}-.17,${HAUNT.lightRadius}+.14,d);
        vec3 dark=col*vec3(.071,.044,.143)+vec3(.013,.002,.036)*wear;
        vec3 lit=col+vec3(.72,.29,.031)*exp(-d*.57);
        col=mix(col,mix(dark,lit,sheltered),night);
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  }))
  deck.name='teakJetty'
  return deck
}

export function createStiltVillage(scene,reduced=false) {
  const {props,bulbs}=village()
  const night={value:0},refuge={value:new T.Vector2()}
  const clock={value:0},omen={value:0},cut={value:new T.Vector4(0,0,0,1)}
  const lights=new T.Points(bulbs,new T.ShaderMaterial({
    uniforms:{clock,cut,night},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform float clock,night;
      uniform vec4 cut;
      attribute float size;
      varying float power;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        power=(1.-night)*smoothstep(0.,.63,dot(cut,vec4(position,1.)))*(.49+.046*sin(clock*4.+position.x*7.));
        gl_PointSize=clamp(1200.*size/max(1.,-p.z),1.,128.);
        p.z+=.25;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying float power;
      void main(){
        float r=2.*length(gl_PointCoord-.5);
        gl_FragColor=vec4(vec3(1.,.412,.079),power*exp(-4.7*r*r)*(1.-smoothstep(.63,1.,r)));
      }`,
  }))
  const key=new T.DirectionalLight(0xffdfc1,2.49)
  key.position.set(-6,7,5)
  const rimLight=new T.DirectionalLight(0x7fdcff,3.38)
  rimLight.position.set(2,5,-7)
  scene.fog=new T.Fog(0x125369,15,47)
  scene.background=new T.Color(0x12263d)
  const fill=new T.HemisphereLight(0xd1dbff,0x9a83b8,1.58)
  scene.add(fill,key,rimLight,props,inlet(clock,omen,night),pier(omen,night,refuge),lights)
  return {
    props,
    update(time,camera,intensity,alley,state) {
      clock.value=reduced ? 0 : time
      omen.value=intensity
      const {stilts:s,boss:b}=state
      const amount=s.cast?.move==='night' && state.status==='playing' ?
        (b.action==='windup'?T.MathUtils.smoothstep(b.progress,0,.94):1-T.MathUtils.smoothstep(b.progress,.94,1)):0
      night.value=amount
      refuge.value.set(s.lamp.x,s.lamp.z)
      props.material.color.setRGB(1-.906*amount,1-.955*amount,1-.79*amount)
      key.intensity=2.49-1.78*amount
      fill.intensity=1.58-.88*amount
      rimLight.color.setRGB(.212+.112*amount,.716-.642*amount,1)
      scene.fog.color.setRGB(.006-.003*amount,.087-.082*amount,.141-.08*amount)
      const plane=props.material.clippingPlanes?.[0]
      if(plane)cut.value.copy(plane.normal).setW(plane.constant)
    },
  }
}
