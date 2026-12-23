import * as T from 'three'
import { ARENA_RADIUS } from '../game/arenaBounds.ts'
import { RIDGE } from '../game/ridge.ts'
import { groundRing } from './surfaces.js'

const {sin,cos,PI}=Math
const tau=PI*2
const noise=`
  float hash(vec2 v){
    vec3 p=fract(v.xyx*vec3(.1031,.1030,.0973));
    p+=dot(p,p.yzx+33.33);
    return fract((p.x+p.y)*p.z);
  }
  float noise(vec2 p){
    vec2 i=floor(p), f=fract(p);
    f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }`

function moonrise(clock){
  const sky=new T.Mesh(new T.SphereGeometry(1,24,16),new T.ShaderMaterial({
    uniforms:{clock},side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*position,1.)).xyww;
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform float clock;
      ${noise}
      void main(){
        vec3 d=normalize(ray);
        vec2 p=vec2(atan(d.x,-d.z),d.y);
        vec3 mist=vec3(.095,.342,.415);
        vec3 col=mix(vec3(.009,.012,.087),mist,exp(-max(0.,p.y)*8.));
        float m=length(d-normalize(vec3(.235,.127,-1.)));
        vec3 cream=vec3(1.,.80,.46);
        col+=cream*(.33*exp(-m*7.)+.15*exp(-abs(m-.091)*134.));
        col+=step(.97,hash(floor(p*98.)))*(1.-smoothstep(.03,.18,length(fract(p*98.)-.5)));
        float crater=noise(p*41.)*.17+noise(p*131.)*.09;
        col=mix(col,cream*(1.19-crater),1.-smoothstep(.085,.087,m));
        vec2 drift=p*vec2(6.,53.)+clock*.018;
        float cloud=smoothstep(.61,1.23,noise(drift)+.35*noise(drift*3.));
        col=mix(col,vec3(.44,.55,.74),cloud*.42);
        // 远山在月轮下留出鞍部，靠近镜头的一层压到云海下方。
        for(int i=0;i<4;i++){
          float n=float(i);
          vec2 uv=vec2(p.x*(5.+2.*n),13.54*n);
          float peak=noise(uv)+noise(uv*3.)*.34+noise(uv*11.)*.15+noise(uv*48.)*.065;
          float ridge=peak*(.045+.16*smoothstep(.0,.37,abs(p.x-.21)))-.073*n;
          vec3 shade=mix(vec3(.026,.079,.169),vec3(.004,.016,.059),n/3.);
          shade=mix(shade,mist,.29-.075*n+.14*smoothstep(.0,.12,ridge-p.y));
          col=mix(col,shade,1.-smoothstep(ridge-.003,ridge,p.y));
        }
        float haze=noise(p*vec2(4.1,28.)+clock*.011)+.35*noise(p*vec2(23.,62.));
        col=mix(col,vec3(.24,.39,.63),.44*smoothstep(.4,1.31,haze)*(1.-smoothstep(-.16,.012,p.y)));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`,
  }))
  sky.name='ridgeMoon'
  sky.frustumCulled=false
  sky.renderOrder=8
  return sky
}

function trail() {
  // 镜头升高后前景的竹木会被裁掉。路面向外接一段不参与裁切的下坡，逐渐隐入山雾。
  const lip=ARENA_RADIUS+1
  const surface=new T.RingGeometry(0,lip*3,108,18).rotateX(-PI/2)
  const position=surface.attributes.position
  for(let i=0;i<position.count;i++){
    const slope=Math.max(0,Math.hypot(position.getX(i),position.getZ(i))-lip)
    position.setY(i,-.14*slope-1.3*(1-Math.exp(-.22*slope)))
  }
  const ground=new T.Mesh(surface,new T.ShaderMaterial({
    transparent:true,
    uniforms:{edge:{value:ARENA_RADIUS},stones:{value:RIDGE.pillars.map(({x,z})=>new T.Vector2(x,z))}},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float edge;
      uniform vec2 stones[${RIDGE.pillars.length}];
      ${noise}
      float line(float d,float w){
        float aa=max(.002,.63*fwidth(d));
        return 1.-smoothstep(w-aa,w+aa,abs(d));
      }
      void main(){
        float r=length(p), a=atan(p.x,p.y);
        float grain=noise(p*8.)+.34*noise(p*33.);
        float moss=noise(p*.81)+.38*grain;
        vec2 path=p+vec2(.6*sin(.32*p.y),0.)+.053*(grain-.66);
        vec2 slab=path*vec2(.57,1.08);
        slab.x+=hash(vec2(12.,floor(slab.y)));
        vec2 uv=(.5-abs(fract(slab)-.5))*vec2(1.75,.926);
        float gap=min(min(uv.x,uv.y),.66*(uv.x+uv.y)-.073);
        float wear=(.71+.37*hash(floor(slab))+.26*grain);
        vec3 rock=vec3(.074,.135,.177)*wear;
        rock*=1.-.62*line(gap,.017);
        rock+=vec3(.058,.089,.112)*line(gap-.033,.011);
        float verge=smoothstep(2.6,5.2,abs(path.x)+moss*1.86);
        vec3 earth=mix(vec3(.038,.047,.07),vec3(.145,.117,.111),grain);
        earth=mix(earth,vec3(.017,.125,.088)*grain,smoothstep(.59,1.34,moss));
        vec3 col=mix(rock,earth,verge*.91);
        col*=.57+.45*noise(p*.3)+.14*grain;
        // 路面嵌铜的缠枝边与石柱底座，外侧成对山灯照亮路沿。
        float hem=line(r-edge,.035)+line(r-edge+.31,.019);
        hem+=line(r-edge+.16+.108*cos(48.*a),.015);
        float shade=1.;
        for(int i=0;i<${RIDGE.pillars.length};i++){
          float d=distance(p,stones[i]);
          hem+=line(d-1.04,.025)+line(d-1.19,.015);
          shade*=.34+.66*smoothstep(.3,1.53,d);
        }
        float lamp=max(0.,-cos(12.*a));
        col+=vec3(.91,.27,.039)*pow(lamp,7.)*exp(-abs(r-edge-.61)*1.08)*grain;
        col=mix(col,vec3(.66,.415,.14)*wear,min(1.,hem)*.81);
        float outer=smoothstep(edge+.45,edge+4.1,r);
        float cloud=noise(p*.24)+.24*noise(p*.78);
        vec3 haze=vec3(.021,.049,.086)*(.63+.47*cloud);
        haze+=vec3(.034,.071,.116)*smoothstep(edge+3.,edge+11.,r)*cloud;
        float opacity=1.-smoothstep(edge+10.,edge+23.,r+2.*cloud);
        gl_FragColor=vec4(mix(col*shade,haze,outer),opacity);
        #include <colorspace_fragment>
      }`,
  }))
  ground.name='ridgeTrail'
  ground.renderOrder=-20
  return ground
}

// 林木、石壁、泥阶和灯龛沿环形山路分布，全部合成一个顶点色网格。
function masonry(name) {
  const positions=[],colors=[],paint=new T.Color()
  let x=0,z=0
  function place(a,d){x=sin(a)*d;z=cos(a)*d}
  function face(tint,light,a,b,c,d){
    paint.setHex(tint).multiplyScalar(light)
    for(const [u,y,v] of d?[a,b,c,a,c,d]:[a,b,c]){
      positions.push(x+u,y,z+v)
      colors.push(paint.r,paint.g,paint.b)
    }
  }
  function stone(tint,y,h,r,end=r,sides=8,lean=0){
    const low=a=>[r*sin(a),y,r*cos(a)]
    const high=a=>[end*sin(a)+lean,y+h,end*cos(a)]
    for(let i=0;i<sides;i++){
      const a=tau*i/sides,b=a+tau/sides
      face(tint,.74+.31*cos(a+1.23),low(a),low(b),high(b),high(a))
      if(end)face(tint,1.3,high(a),high(b),[lean,y+h,0])
    }
  }
  function finish(){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
    mesh.name=name
    return mesh
  }
  return {face,place,stone,finish}
}

function forest(){
  const {face,stone,place,finish}=masonry('ridgeForest')
  let seed=5977
  function random(){ seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296 }
  function leaves(y,spread,tint,count){
    for(let j=0;j<count;j++){
      const a=j*2.4, length=spread*(.59+random()*.41)
      const p=(t,w)=>[length*(sin(a)*t+cos(a)*w),y+length*(t*(1.21-.98*t)-Math.abs(w)*.68),length*(cos(a)*t-sin(a)*w)]
      for(const s of [-1,1])for(let k=0;k<4;k++){
        const start=k*.25
        face(tint,.74+.32*s+.14*random(),p(start,0),p(start+.25,0),p(start+.25,.128*s*sin((start+.25)*PI)),p(start,.128*s*sin(start*PI)))
      }
    }
  }
  // 第三扑镜头拉高时，树根和平台下方能看见逐层向云海收窄的山脊。
  for(let i=0;i<84;i++){
    const a=i*tau/84
    const path=Math.abs(sin(a))<.29
    place(a,13.24+random())
    stone(0x284152,-4.3,path?4.21:4.7+random()*.54,1.78,1.12,6,.36*sin(i))
    if(path)continue
    place(a,12.12+random())
    leaves(.05,1.28,i%3===0?0x268578:0x164e58,8)
    if(Math.abs(sin(a))<.5 && cos(a)<0)continue
    for(let j=0;j<2;j++){
      const h=4.5+random()*6.8
      const azimuth=a+random()*.077,dist=15+random()*4
      place(azimuth,dist-.89)
      stone(0x1b3444,-11.8,10.31,1.11,2.32+random()*.83,6)
      place(azimuth,dist)
      stone(0x133441,-2,h,.21,.077,5)
      for(let k=0;k<4;k++)stone(0x276360,k*1.12,.066,.16,.157,5)
      leaves(h-2,2.06+random()*1.06,0x134153,7)
      leaves(h*.51,1.22,0x195361,4)
    }
  }
  for(let i=0;i<12;i++){
    place((i+.5)*tau/12,ARENA_RADIUS+.63)
    stone(0x24313f,0,.48,.38,.19)
    stone(0xb57637,.48,.1,.34)
    stone(0xffbb52,.58,.54,.242)
    stone(0xffeca2,.72,.23,.25)
    stone(0x1d2336,1.12,.2,.415,.11)
    stone(0xe4a64f,1.32,.15,.102,0)
  }
  return finish()
}

function pillars(scene){
  const {stone,face,finish}=masonry('moonPillar')
  const r=RIDGE.pillarRadius
  const gold=0xf9b556,blue=0x3f6273,slate=0x202f49
  stone(slate,0,.2,r,r*.9)
  stone(gold,.2,.072,r*.9)
  stone(blue,.272,.15,r*.91,r*.64)
  stone(slate,.422,.98,r*.64,r*.59)
  stone(gold,.48,.075,r*.68)
  stone(gold,1.31,.08,r*.65)
  stone(blue,1.39,.21,r*.69,r*.85)
  stone(gold,1.6,.065,r*.87)
  stone(slate,1.665,.12,r*.86,r*.59)
  stone(0xffc46b,1.785,.11,r*.37,r*.26)
  stone(0xffef9a,1.895,.26,r*.26,0)
  for(let j=0;j<8;j++){
    const a=(j+.5)*PI/4
    const p=(u,h,d)=>[sin(a)*d+u*cos(a),h,cos(a)*d-u*sin(a)]
    for(const k of [1,.62]){
      const d=r*(.65-.043*k)
      face(k===1?gold:0x3ea7a0,1,p(-.139*k,.942,d),p(0,.942-.32*k,d),p(.139*k,.942,d),p(0,.942+.32*k,d))
    }
  }
  const base=finish()
  const columns=RIDGE.pillars.map(({x,z},i)=>{
    const mesh=i===0?base:new T.Mesh(base.geometry,base.material.clone())
    mesh.name='moonPillar'+i
    mesh.position.set(x,0,z)
    mesh.material.transparent=true
    mesh.material.forceSinglePass=true
    scene.add(mesh)
    return mesh
  })
  const aim=groundRing(1.29,0xffdf64)
  aim.name='ridgeAim'
  scene.add(aim)
  return (state,camera,time)=>{
    const {phase,pillar,strike}=state.ridge
    const align=strike===3 && (phase==='windup'||phase==='pounce'||phase==='exposed') && state.status==='playing'
    aim.visible=false
    columns.forEach((mesh,i)=>{
      const targeted=align && i===pillar
      const {x,z}=mesh.position
      mesh.material.color.setScalar(targeted?2.1+.42*sin(10*time):align?1.48:1)
      if(targeted){
        aim.visible=true
        aim.position.set(x,.066,z)
        aim.scale.setScalar(1+.083*sin(10*time))
      }
      // 石柱挡在猎人和相机之间时淡化柱身，仍保留地面的碰撞边界。
      const eye=camera.position
      let opacity=T.MathUtils.smoothstep(Math.hypot(eye.x-x,eye.z-z),.51,2.09)
      for(const p of [state.player,state.partner,state.boss]){
        if(!p?.hp)continue
        const dx=eye.x-p.x,dz=eye.z-p.z
        const u=((x-p.x)*dx+(z-p.z)*dz)/Math.max(.001,dx*dx+dz*dz)
        if(u<=0 || u>=1 || 1+(eye.y-1)*u>3.45)continue
        const d=Math.hypot(p.x+dx*u-x,p.z+dz*u-z)
        opacity=Math.min(opacity,.19+.81*T.MathUtils.smoothstep(d,.51,1.39))
      }
      mesh.material.opacity=opacity
      mesh.material.depthWrite=opacity>.91
    })
  }
}

export function createScenery(scene,reduced=false){
  const props=forest(),clock={value:0}
  const key=new T.DirectionalLight(0xffdfb4,2.14)
  key.position.set(-4,6,5)
  const rim=new T.DirectionalLight(0x85ebff,3.18)
  rim.position.set(1,3,-6)
  scene.background=new T.Color(0x102b46)
  scene.fog=new T.Fog(0x264462,17,50)
  scene.add(new T.HemisphereLight(0xd1ddff,0x967caf,1.68),key,rim,moonrise(clock),props,trail())
  const updateStones=pillars(scene)
  return {props,update(time,camera,omen,alley,state){
    clock.value=reduced?0:time
    updateStones(state,camera,clock.value)
  }}
}
