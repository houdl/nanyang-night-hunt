import * as T from 'three'
import { ARENA_RADIUS } from '../game/arenaBounds.ts'
import { GROVE } from '../game/grove.ts'

const { PI, sin, cos } = Math
const tau = 2*PI

// 蕉叶两翼沿叶脊下垂，外缘裂开。林冠和真身旁的逆风叶使用同一种叶形。
function foliage() {
  const positions=[], colors=[], palette=new Map()
  function face(tint,gain,a,b,c,d) {
    if(!palette.has(tint))palette.set(tint,new T.Color(tint))
    const col=palette.get(tint)
    for(const point of d ? [a,b,c,a,c,d] : [a,b,c]){
      positions.push(...point)
      colors.push(col.r*gain,col.g*gain,col.b*gain)
    }
  }
  function leaf(x,y,z,a,length,lift,tint,gain,rib,rows=6) {
    const dx=cos(a),dz=sin(a)
    function at(f,w,vein=false) {
      const width=w*length*.192
      return [x+dx*f*length-dz*width,
        y+f*lift+length*.271*sin(PI*f)+(vein ? .007 : -.43*Math.abs(width)),z+dz*f*length+dx*width]
    }
    for(let j=0;j<rows;j++){
      const u=j/rows,v=(j+1)/rows
      const width=f=>sin(PI*f)**.61
      for(const k of [-1,1]){
        const crack=j>0 && (j+k)%3===0 ? .039 : 0
        face(tint,gain*(.74+.18*k+.124*sin(4*j+a)),at(u,0),at(v,0),
          at(v+.059,width(v)*k),at(u+.059+crack,width(u)*k))
      }
      if(rib)face(rib,gain,at(u,-.045,true),at(u,.045,true),at(v,.045,true),at(v,-.045,true))
    }
  }
  function build() {
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    return geometry
  }
  return {face,leaf,build}
}

export function windLeaves() {
  const {leaf,build}=foliage()
  leaf(0,0,0,0,1.49,.36,0x4eff96,1.28,0xf2ff98,9)
  return build()
}

function forest() {
  const {face,leaf,build}=foliage()
  const lights=[],sizes=[]
  let seed=510
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
  function stem(tint,x,z,h,y,base,tip,lean=0) {
    const p=(angle,height,r,shift)=>[x+r*sin(angle)+shift,height,z+r*cos(angle)]
    for(let j=0;j<6;j++){
      const a=j*PI/3,b=a+PI/3
      face(tint,.76+.34*sin(a+.35),p(a,h,base,0),p(b,h,base,0),p(b,y,tip,lean),p(a,y,tip,lean))
    }
  }
  for(let i=0;i<54;i++){
    const a=tau*i/54+.085*rand(),d=13+(i%2)*6+rand()*3.5
    const x=sin(a)*d,z=cos(a)*d,h=3+rand()*2.63+(i%2)*2.5
    const k=rand()-.5
    stem(0x345258,x,z,-.3,h,.36,.16,k)
    for(let j=0;j<8;j++){
      const angle=2.4*j+a
      const tall=j<=1
      leaf(x+k,h-.28*rand(),z,angle,tall?1.58:2.6+rand()*1.15,tall?2.64:rand()*2.83-2.12,
        [0x116358,0x247666,0x16535d,0x3d865b][j%4],.62+.63*rand(),i%2?null:0x78ac79,i%2?4:6)
    }
    if(i%4===0){
      // 弯垂的花序与蕉蕾。
      const u=x+k-sin(a)*.74,v=z-cos(a)*.74
      stem(0x69914c,u,v,h-1.91,h+.19,.034,.084)
      for(let j=0;j<3;j++)for(let n=0;n<7;n++){
        const angle=tau*n/7+j*.4
        const y=h-1-j*.22,r=.23-.036*j
        stem(0xb5af4b,u+r*cos(angle),v+r*sin(angle),y,y+.31,.067,.09,.108*cos(angle))
      }
      stem(0xce3656,u,v,h-2.24,h-1.67,.012,.225)
      stem(0xff8078,u,v,h-1.68,h-1.5,.233,.054)
    }
  }
  for(let i=0;i<104;i++){
    const a=i*tau/104,d=11.66+rand()*1.81,x=d*sin(a),z=d*cos(a)
    for(let j=0;j<5;j++)leaf(x,0,z,a+j*2.4,.61+rand()*.85,.22+rand()*1.03,
      i%5===0?0x897e4a:0x197966,.55+rand()*.59,null,3)
    const distance=.56+.51*rand()
    lights.push(x*distance,rand()*3.29+.16,z*distance)
    sizes.push(.12+.19*rand())
    // 林下的小芭蕉高低相叠，间或露出火红的蝎尾蕉。
    if(i%2){
      for(let j=0;j<6;j++)leaf(1.35*x,.07,1.35*z,a+j*2.41,1.14+rand()*1.46,
        1.18+rand()*3.05,0x16514c,.36+rand()*.55,null,3)
    }else if(i%4===0){
      const h=.51+.74*rand()
      stem(0x807138,x,z,.11,h+.34,.041,.024)
      for(let j=0;j<4;j++) {
        const side=j%2?1:-1
        const y=h+j*.121
        face(j%2?0xf26936:0xfa3152,1,[x,y,z],[x+.34*side,y+.23,z+.22*side],
          [x+.13*side,y+.178,z+.071*side],[x,y+.12,z])
      }
    }
  }
  // 远处的树干在蓝雾中显出层次，共用场景的裁切面。
  for(let i=0;i<122;i++){
    const a=i*tau/122,d=22+rand()*11
    stem(i%2?0x092a33:0x0e2430,d*sin(a),d*cos(a),0,10+rand()*10,.35+.56*rand(),.17,rand()*5-2.5)
  }
  for(let i=0;i<16;i++){
    const a=(i+.5)*tau/16,x=sin(a)*11.67,z=cos(a)*11.67
    // 石灯照亮场地边界和林下矮丛。
    for(const parts of [[0x506077,0,.21,.54,.39],[0x263649,.21,.71,.36,.24],
      [0x986447,.71,.85,.24,.412],[0xffc352,.85,1.31,.22,.24],
      [0xfff1aa,1,1.15,.24,.25],[0x68344c,1.31,1.61,.47,.13],[0xffaf44,1.61,1.83,.13,.008]]){
      const [c,...dims]=parts
      stem(c,x,z,...dims)
    }
    lights.push(x,1.11,z)
    sizes.push(1.98)
  }
  const props=new T.Mesh(build(),new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  props.name='bananaGrove'
  const specks=new T.BufferGeometry()
  specks.setAttribute('position',new T.Float32BufferAttribute(lights,3))
  specks.setAttribute('size',new T.Float32BufferAttribute(sizes,1))
  return {props,specks}
}

function fireflies(specks,clock,cut) {
  return new T.Points(specks,new T.ShaderMaterial({
    uniforms:{clock,cut},transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    vertexShader:`
      uniform vec4 cut;
      uniform float clock;
      attribute float size;
      varying float power;
      void main(){
        float t=clock+position.x*1.93+position.z;
        float fly=1.-step(1.,size);
        vec3 p=position+.37*fly*vec3(cos(t),sin(t*1.24),cos(t*.81));
        vec4 eye=modelViewMatrix*vec4(p,1.);
        power=smoothstep(0.,.59,dot(cut,vec4(p,1.)))*(.6+fly*(-.26+.24*sin(t*1.7)));
        gl_PointSize=clamp(920.*size/max(1.,-eye.z),1.,120.);
        eye.z+=.28;
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float power;
      void main(){
        vec2 p=gl_PointCoord-.5;
        float r=dot(p,p);
        float core=exp(-390.*r);
        gl_FragColor=vec4(vec3(1.,.524,.092)+core,power*(exp(-18.*r)+core));
      }`,
  }))
}

// 石块纹理、树影、灯火和爆发范围都投在地表，避免大块透明预警挡住角色和技能。
function clearing(uniforms) {
  const ground=new T.Mesh(new T.CircleGeometry(45,96).rotateX(-PI/2),new T.ShaderMaterial({
    uniforms,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform vec2 refuge,phantoms[2];
      uniform float clock,warn,outer,inner,burst,wave,fogShift;
      float hash(vec2 p){
        vec3 q=fract(p.xyx*vec3(.1013,.1763,.1157));
        q+=dot(q,q.yzx+19.51);
        return fract((q.x+q.y)*q.z);
      }
      float noise(vec2 uv){
        vec2 q=floor(uv),f=fract(uv);
        f=f*f*(3.-2.*f);
        return mix(mix(hash(q),hash(q+vec2(1,0)),f.x),mix(hash(q+vec2(0,1)),hash(q+1.),f.x),f.y);
      }
      float edge(float d,float width){
        float aa=max(.004,fwidth(d)*.6);
        return 1.-smoothstep(width-aa,width+aa,abs(d));
      }
      void main(){
        float r=length(p),a=atan(p.x,p.y),rim=${ARENA_RADIUS.toFixed(1)};
        float grain=noise(18.*p),moss=noise(p*.87)+.4*noise(p*3.1);
        vec2 uv=p*.756;
        uv.x+=.5*mod(floor(uv.y),2.);
        uv+=.007*grain;
        vec2 gap=abs(fract(uv)-.5);
        float seam=.5-max(gap.x,gap.y);
        float mottled=.58+hash(floor(uv))*.22+.29*grain+.28*moss;
        vec3 rock=mix(vec3(.043,.063,.106),vec3(.014,.089,.064),smoothstep(.84,1.28,moss))*mottled;
        rock*=1.-.61*edge(seam,.011)+.19*edge(seam-.021,.007);
        float shade=noise(p*.55+clock*.047)+.28*noise(2.1*p);
        rock*=.63+.49*smoothstep(.21,.92,shade);
        float braid=abs(fract(a*10.185916+.5)-.5);
        float gold=edge(r-rim,.045)+edge(r-rim+.57,.031)+edge(abs(r-rim+.293)+braid*.54-.227,.022);
        float blossom=edge(r-1.54-1.12*sin(5.*a),.021)+edge(r-1.69-1.14*sin(5.*a),.018)+edge(r-3.15,.022);
        vec3 col=mix(rock,vec3(.65,.352,.088)*mottled,clamp(gold*.71+.32*blossom,0.,1.));
        col*=1.-.69*smoothstep(rim,rim+2.,r);
        col+=vec3(.52,.168,.031)*pow(.5-.5*cos(a*16.),3.)*exp(-abs(r-11.67)*.91);
        if(warn>0.){
          float d=length(p-refuge);
          float safe=step(d,outer)*step(inner,d);
          float d1=length(p-phantoms[0]),d2=length(p-phantoms[1]);
          float pulse=.28+.09*(cos(d1*4.-clock*6.)+cos(d2*4.-clock*6.))+burst*.58;
          vec3 curse=vec3(.66,.017,.083)*pulse;
          // 两道冲击波都在安全边界消散，站在圈内的猎人脚下不会出现红色伤害预警。
          float front=min(abs(d1-wave),abs(d2-wave));
          curse+=vec3(1.,.32,.29)*burst*exp(-front*3.);
          vec3 light=vec3(.036,.38,.259)*(.54+.37*exp(-abs(outer-d)));
          col+=warn*mix(curse,light,safe)*(1.-smoothstep(rim,rim+.4,r));
          col+=warn*vec3(.55,1.,.83)*edge(d-outer,.047);
          if(inner>0.)col+=warn*vec3(1.,.247,.107)*edge(d-inner,.055);
        }
        float fog=smoothstep(18.,51.,length(cameraPosition-vec3(p.x,0.,p.y))-fogShift);
        float fade=smoothstep(12.,29.,r);
        gl_FragColor=vec4(mix(col,vec3(.011,.051,.088),max(fog,fade)),1.);
        #include <colorspace_fragment>
      }`,
  }))
  ground.name='groveClearing'
  return ground
}

export function createScenery(scene,reduced=false) {
  const {props,specks}=forest()
  const fogShift={value:0}
  const cut={value:new T.Vector4(0,0,0,1)}
  const clock={value:0},refuge={value:new T.Vector2()},warn={value:0},inner={value:0},burst={value:0}
  const phantoms={value:[new T.Vector2(),new T.Vector2()]},wave={value:0}
  const key=new T.DirectionalLight(0xffddb6,2.23)
  const rim=new T.DirectionalLight(0x8efcea,3.15)
  key.position.set(-5,7,4)
  rim.position.set(1,4,-6)
  scene.background=new T.Color(0x173f54)
  scene.fog=new T.Fog(0x27617b,16,44)
  scene.add(key,rim,new T.HemisphereLight(0xcaefff,0xac6a95,1.52),props,
    clearing({clock,fogShift,refuge,phantoms,warn,outer:{value:GROVE.safeRadius},inner,burst,wave}),fireflies(specks,clock,cut))
  return {
    props,
    update(time,camera,omen,alley,state,pose) {
      const {boss:b,grove:g}=state
      fogShift.value=scene.fog.near-16
      clock.value=reduced ? 0 : time
      refuge.value.set(b.x,b.z)
      for(let i=0;i<2;i++){
        const site=g.sites[(g.real+i+1)%3]
        phantoms.value[i].set(site.x,site.z)
      }
      const active=!pose && state.status==='playing'
      burst.value=active && g.phase==='burst' ? 1 : 0
      wave.value=reduced ? 1.1 : 1.1+16*b.progress
      warn.value=burst.value || (active && g.phase==='gather' ? .65+.35*b.progress : 0)
      inner.value=warn.value && !g.broken ? GROVE.innerRadius : 0
      const clip=props.material.clippingPlanes?.[0]
      if(clip)cut.value.copy(clip.normal).setW(clip.constant)
    },
  }
}
