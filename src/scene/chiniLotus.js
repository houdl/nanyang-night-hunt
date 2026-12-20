import * as T from 'three'

const {sin,cos,PI}=Math
const tau=2*PI

// 沿残门和石灯的间隙散布。右列依次为叶数、花数，花位顺着水岸拉开。
// 中轴线留给龙影与月光，近岸几片小叶连成片。
const drifts=[
  [-10.89,-8.63,10,3],[-12.92,-4.08,7,1],[-12.76,.94,6,2],
  [10.18,-9.14,8,2],[12.245,-6.14,6,1],[12.91,-2.39,8,2],
  [12.96,1.46,4,1],[-2.98,-14.51,5,1],[3.43,-13.36,3,0],
  [1.57,-17.39,4,1],[-10.46,8.17,5,1],[10.33,8.43,6,1],
  [-5.02,12.86,7,2],[2.44,13.48,8,2],[5.19,15.14,4,1],
]

const surfaceMotion=`
  uniform float level,clock,rage;
  float bob(float seed){
    return level+.017*sin(clock*1.24+seed)+.008*sin(clock*1.97-2.31*seed);
  }
`

function geometry(positions,indices,attributes){
  const geo=new T.BufferGeometry()
  if(indices)geo.setIndex(indices)
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  for(const [key,data,width] of attributes)geo.setAttribute(key,new T.Float32BufferAttribute(data,width))
  return geo
}

export function chiniLotus(level,clock,rage){
  const group=new T.Group()
  group.name='chiniLotus'
  const uniforms={level,clock,rage}
  const positions=[],colors=[],phases=[],indices=[]
  const surface=[],coord=[],quads=[],data=[]
  const sparks=[],kinds=[]
  let seed=1809
  // 相同的岸边位置和生长方向，换座或重开时不重新洗牌。
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  const range=(a,b)=>a+(b-a)*rand()
  const vertex=(x,y,z,phase,c,gain=1)=>{
    positions.push(x,y,z)
    phases.push(phase)
    colors.push(c.r*gain,c.g*gain,c.b*gain)
    return phases.length-1
  }
  const quad=(a,b,c,d)=>indices.push(a,b,c,a,c,d)
  function shade(x,z,r,flower,phase){
    const base=surface.length/3
    for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      surface.push(x,.009,z)
      coord.push(u,v)
      data.push(r,flower,phase)
    }
    quads.push(base,base+1,base+2,base,base+2,base+3)
  }
  function light(x,y,z,phase,r,fly){
    sparks.push(x,y,z)
    kinds.push(phase,r,fly)
  }

  const deep=new T.Color(0x06353a),edge=new T.Color(0x79b691)
  const leafColors=[0x19786c,0x368653,0x1a6460,0x2d7351,0x165b56].map(c=>new T.Color(c))
  function pad(x,z,r,angle){
    const phase=rand()*tau,spin=angle+rand()*tau
    const tip=range(.05,.16),stretch=range(.69,1.03),lift=range(.043,.089)
    const color=leafColors[Math.floor(rand()*leafColors.length)]
    const notch=range(.14,.47)
    const anchor=vertex(x,lift,z,phase,deep,.74)
    shade(x,z,r,0,phase)
    let prev
    for(let i=0;i<=14;i++){
      const a=spin+notch/2+i*(tau-notch)/14
      const size=r*(.962+.043*sin(4*a+phase)+.054*cos(3*a-phase))
      const dx=size*(cos(a)*cos(angle)-stretch*sin(a)*sin(angle))
      const dz=size*(cos(a)*sin(angle)+stretch*sin(a)*cos(angle))
      const wave=.53+.24*sin(4*a)+.17*cos(3*a-phase)+.14*cos(a+spin)
      const y=r*tip*wave
      const gain=.88+.18*cos(a-.61)+.12*sin(3.81*i)
      const p=vertex(x+.64*dx,lift+y*.22,z+.64*dz,phase,color,gain)
      const q=vertex(x+.95*dx,lift+y,z+.95*dz,phase,color,gain*.83)
      const lip=vertex(x+dx,lift+y+.013,z+dz,phase,edge,gain)
      if(prev){
        indices.push(anchor,prev[0],p)
        quad(prev[0],prev[1],q,p)
        quad(prev[1],prev[2],lip,q)
      }
      if(i%2){
        const a=vertex(x+.18*dx,lift+.002,z+.18*dz,phase,color)
        const b=vertex(x+.48*dx+.019*dz,lift+y*.19+.006,z+.48*dz-.019*dx,phase,edge,.89)
        indices.push(a,b,q)
      }
      prev=[p,q,lip]
    }
  }

  const white=new T.Color(0xfff9ea),gold=new T.Color(0xffb73a)
  const rose=new T.Color(0xf05981),silk=new T.Color(0xffb8bf),berry=new T.Color(0x932d59)
  // 宽瓣用两道弧形折面夹出中脊。外轮翻开，内轮直立，近花心逐渐转为暖白。
  function petal(x,z,a,phase,y,length,width,height,base,pink,tip,curve){
    const dx=cos(a),dz=sin(a)
    const gain=.88+.21*cos(a-.81)
    const point=(f,w,h,c,g=1)=>vertex(x+f*length*dx-w*width*dz,
      y+h*height,z+f*length*dz+w*width*dx,phase,c,gain*g)
    const root=point(0,0,0,base,.85)
    const left=point(.35,-.83,.38,pink,.88),mid=point(.31,0,.22,white)
    const right=point(.35,.83,.36,pink,.86)
    const l=point(.72,-1,.68,pink),ridge=point(.74,0,.55,white)
    const r=point(.78,.84,.65,pink)
    const end=point(1,curve,1,tip,1.13)
    indices.push(root,left,mid,root,mid,right,l,end,ridge,ridge,end,r)
    quad(left,l,ridge,mid)
    quad(mid,ridge,r,right)
  }
  function bloom(x,z,r,bud){
    const phase=rand()*tau
    const pink=rand()<.47?rose:silk
    const start=rand()*tau
    const y=.125+.066*r
    const heart=y+.193*r
    shade(x,z,r,1,phase)
    const base=vertex(x,.021,z,phase,deep)
    const center=vertex(x,heart+.035,z,phase,white,1.52)
    let previous
    for(let i=0;i<=9;i++){
      const a=tau*i/9
      const k=vertex(x+cos(a)*r*.218,heart,z+sin(a)*r*.218,phase,gold,1.51)
      if(i)indices.push(base,k,previous,center,previous,k)
      if(i&&!bud){
        // 一圈向外散开的金色雄蕊。每枝高度错开，避免花心成为一整块白斑。
        const h=heart+r*(.078+.029*cos(a*4+phase))
        const stalk=(d,w,y,c)=>vertex(x+r*(d*cos(a)-w*sin(a)),y,
          z+r*(d*sin(a)+w*cos(a)),phase,c,1.31)
        const l=stalk(.253,-.037,h,gold),m=stalk(.298,.002,h,silk)
        const n=stalk(.253,.037,h,gold),tip=stalk(.279,0,h+.031,white)
        indices.push(k,l,n,k,n,m,k,m,l,l,m,tip,m,n,tip,n,l,tip)
      }
      previous=k
    }
    const tiers=bud?[[6,.61,.347,.61]]:[[8,1,.39,.246],[7,.776,.351,.371],[5,.493,.265,.504]]
    for(const [n,reach,spread,lift] of tiers){
      for(let i=0;i<n;i++){
        const a=start+lift*3+i*tau/n+range(-.066,.066)
        const len=reach*range(.89,1.075)*r
        const h=lift*range(.867,1.064)*r
        petal(x+.097*r*cos(a),z+.097*r*sin(a),a,phase,y,len,r*spread,h,
          reach>.85?berry:gold,pink,pink===rose?rose:white,range(-.33,.31))
      }
    }
    light(x,heart+.045,z,phase,r,0)
  }

  for(const [cx,cz,pads,flowers] of drifts){
    const angle=Math.atan2(cz,cx)
    const at=(u,v)=>[cx+v*cos(angle)-u*sin(angle),cz+v*sin(angle)+u*cos(angle)]
    const span=1.21+.116*pads
    for(let i=0;i<pads;i++){
      const a=i*2.4+.54*angle
      const d=Math.sqrt((i+.23)/pads)
      const [x,z]=at(d*span*cos(a),d*1.264*sin(a))
      const r=(.983-.417*d)*range(.783,1.195)
      pad(x,z,r,a)
    }
    for(let i=0;i<flowers;i++){
      const u=[.03,-.59,.634][i]*span+range(-.22,.22)
      const [x,z]=at(u,range(-.574,.732))
      bloom(x,z,i===0?range(.68,.817):range(.453,.651),i>0&&rand()<.42)
    }
    for(let i=0;i<3;i++){
      const [x,z]=at(range(-span,span),range(.95,1.68))
      petal(x,z,rand()*tau,8+rand()*tau,.049,.28,.082,.042,rose,silk,white,.38)
    }
    for(let i=0;i<(pads>6?5:2);i++){
      const [x,z]=at(range(-span,span),range(-.912,.97))
      light(x,range(.329,.81),z,rand()*tau,range(.41,.79),1)
    }
  }

  const garden=new T.Mesh(geometry(positions,indices,[['color',colors,3],['phase',phases,1]]),
    new T.ShaderMaterial({
      uniforms,side:T.DoubleSide,vertexColors:true,
      vertexShader:surfaceMotion+`
        attribute float phase;
        varying vec3 tint;
        void main(){
          vec3 p=position;
          p.y+=bob(phase);
          if(phase>=8.)p.xz+=vec2(.21*sin(clock*.37+phase),.16*cos(clock*.39+phase));
          vec4 eye=modelViewMatrix*vec4(p,1.);
          tint=mix(color,color*vec3(1.,.69,.65),rage*.86);
          tint=mix(tint,vec3(.018,.094,.149),.49*smoothstep(21.,47.,-eye.z));
          gl_Position=projectionMatrix*eye;
        }`,
      fragmentShader:`
        varying vec3 tint;
        void main(){
          gl_FragColor=vec4(tint,1.);
          #include <colorspace_fragment>
        }`,
    }))
  garden.name='chiniBlossoms'

  // 叶下暗影贴住水面，镜头一侧的花影被细波切成断续亮纹。
  const glints=new T.Mesh(geometry(surface,quads,[['uv',coord,2],['params',data,3]]),
    new T.ShaderMaterial({
      uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
      vertexShader:surfaceMotion+`
        attribute vec3 params;
        varying vec2 offset;
        varying vec2 kind;
        void main(){
          vec2 front=normalize(cameraPosition.xz-position.xz+vec2(.0001));
          vec2 side=vec2(front.y,-front.x);
          offset=uv;
          kind=params.yz;
          vec3 p=position;
          p.y+=level;
          p.xz+=params.x*(side*uv.x*1.36+front*(uv.y*1.36+.67*params.y));
          gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
        }`,
      fragmentShader:`
        varying vec2 offset;
        varying vec2 kind;
        uniform float clock;
        void main(){
          float r=length(offset);
          float ring=exp(-abs(r-.81-.041*sin(clock*1.61+kind.y))*83.);
          float ripple=sin(33.*offset.y+sin(offset.x*9.+clock)+clock*2.2);
          float glint=exp(-6.*r*r)*(.33+.61*smoothstep(.1,.94,ripple));
          vec3 water=mix(vec3(.003,.022,.037),vec3(.29,.73,.67),ring);
          vec3 reflection=mix(vec3(.93,.254,.138),vec3(1.,.745,.397),ripple*.5+.5);
          float shade=(1.-smoothstep(.48,.84,r))*.61+.166*ring;
          gl_FragColor=vec4(mix(water,reflection,kind.x),mix(shade,.585*glint,kind.x));
          #include <colorspace_fragment>
        }`,
    }))
  glints.name='chiniLotusReflections'

  const lights=new T.Points(geometry(sparks,null,[['spark',kinds,3]]),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:surfaceMotion+`
      attribute vec3 spark;
      varying vec2 glow;
      void main(){
        float t=clock*.845+spark.x;
        vec3 p=position;
        p.y+=bob(spark.x);
        p+=spark.z*vec3(.364*sin(t),.168*cos(t*2.14),.311*sin(1.68*t));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        eye.z+=.115;
        glow=vec2(spark.z,mix(.624,.59+.37*cos(t*2.47),spark.z));
        gl_PointSize=clamp(spark.y*mix(1180.,514.,spark.z)/max(1.,-eye.z),1.,106.);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 glow;
      uniform float rage;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float d=dot(p,p);
        float core=exp(-d*331.);
        float halo=exp(-d*22.);
        vec3 ember=mix(vec3(1.,.664,.189),vec3(1.,.319,.096),rage);
        gl_FragColor=vec4(ember+core*.28,(core*1.45+halo*mix(.356,.216,glow.x))*glow.y);
      }`,
  }))
  lights.name='chiniLotusLights'
  group.add(garden,glints,lights)
  return group
}
