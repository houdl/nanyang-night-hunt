import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'
import { LAKE } from '../game/lake.ts'
import { chiniShore } from './chiniShore.js'
import { chiniLotus } from './chiniLotus.js'
import { nagaWave } from './nagaWave.js'
import { coilPose } from './nagaMyth.js'

const {PI,sin,cos}=Math

const noise=`
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.189,.139,.097));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float pattern(vec2 p){
  vec2 q=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(q),hash(q+vec2(1.,0.)),f.x),mix(hash(q+vec2(0.,1.)),hash(q+1.),f.x),f.y);
}`

function sky(weather) {
  const sky=new T.Mesh(new T.SphereGeometry(1,20,16),new T.ShaderMaterial({
    uniforms:weather,side:T.BackSide,depthWrite:false,
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=(projectionMatrix*vec4(mat3(viewMatrix)*ray,1.)).xyww;
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform float clock,flash,rage,clear;
      uniform vec3 moon;
      `+noise+`
      void main(){
        vec3 d=normalize(ray);
        float a=atan(d.x,-d.z);
        float h=max(d.y,0.);
        // 将色带压在天水相接处，远山在薄雾里逐层转青。狂暴时保留清晰的月轮。
        vec3 horizon=mix(vec3(.057,.341,.405),vec3(.18,.605,.57),clear);
        horizon=mix(horizon,vec3(.647,.134,.096),rage);
        vec3 high=mix(vec3(.002,.014,.056),vec3(.065,.009,.061),rage);
        vec3 c=mix(high,horizon,exp(-h*9.));
        float m=length(d-normalize(moon));
        vec3 silver=mix(vec3(.38,.84,.81),vec3(1.,.34,.15),rage);
        c+=silver*(.91*exp(-m*6.7)+.047*exp(-abs(m-.143)*146.));
        vec2 sky=vec2(a,d.y);
        vec2 field=sky*114.;
        float speck=hash(floor(field));
        float dots=1.-smoothstep(.026,.144,length(fract(field)-.5));
        c+=vec3(1.,.83,.52)*dots*step(.953,speck)*(.69+.31*sin(clock*1.16+154.*speck));
        vec2 uv=sky*vec2(6.,41.)+clock*vec2(.027,.012);
        float cloud=pattern(uv)*.71+.28*pattern(uv*2.81-clock*.04)+.098*pattern(uv*6.);
        vec3 moonlight=mix(vec3(1.,.895,.606),vec3(1.,.397,.183),rage);
        float disc=1.-smoothstep(.078,.080,m);
        float crater=pattern(d.xy*53.)*.093+pattern(d.xy*174.)*.06;
        c=mix(c,moonlight*(1.11-crater),disc);
        c+=moonlight*exp(-abs(m-.079)*49.)*.184;
        float bank=smoothstep(.577,.997,cloud)*(.58+.3*rage)*(1.-.32*clear);
        c=mix(c,mix(high,silver,.201+flash*.35),bank);
        c+=silver*exp(-abs(cloud-.686)*47.)*.101;
        // 双生雷暴及灭世落下时，闪电从天顶延伸到云层。
        float path=a-.582+.069*pattern(vec2(h*69.,.45))+.033*sin(h*39.);
        float bolt=min(abs(path),abs(path+.55*(h-.23))+.29*max(0.,h-.23));
        bolt=min(bolt,abs(path-.64*(h-.16))+.28*max(0.,h-.16));
        c+=vec3(.59,.81,1.)*flash*(exp(-bolt*382.)*3.16+1.47*exp(-bolt*42.)+.32*bank);
        for(int i=0;i<3;i++){
          float f=float(i);
          vec2 uvR=vec2(a*(6.2+f*2.57),f*16.321+.78);
          float profile=pattern(uvR)+.379*pattern(uvR*2.55)+.13*pattern(uvR*7.84);
          float gap=.24+.76*smoothstep(.0,.36,min(abs(a+.396),abs(a)));
          float ridge=.005+gap*(.185-.055*f)*profile+.013*pattern(uvR*35.);
          vec3 base=mix(vec3(.008,.09,.139),vec3(.158,.017,.052),rage);
          vec3 mist=mix(base*.24,horizon,(.32-.145*f)+.22*exp(-h*44.));
          mist+=silver*exp(-abs(ridge-h)*40.)*.037;
          c=mix(c,mist,1.-smoothstep(ridge-.002,ridge,d.y));
        }
        c+=silver*.063*exp(-abs(d.y)*47.);
        // 补齐远岸到湖面网格之间的薄雾倒影，天际线随涟漪轻微变化。
        if(d.y<0.){
          float shimmer=pattern(sky*vec2(163.,1154.)+clock*.39);
          float moonRay=exp(-abs(a+.406+(shimmer-.5)*.16)*17.);
          vec3 distant=mix(vec3(.016,.134,.156),vec3(.171,.048,.056),rage);
          c=mix(c,distant+silver*.089*(shimmer-.5),smoothstep(.0,.047,-d.y));
          c+=moonlight*moonRay*(.041+.35*pow(shimmer,8.));
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }))
  sky.name='chiniSky'
  sky.frustumCulled=false
  sky.renderOrder=8
  return sky
}

const floorVertex=`
  varying vec2 p;
  void main(){
    p=position.xz;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
  }
`
const edge=`
  float line(float d,float w){
    float aa=max(.003,.57*fwidth(d));
    return 1.-smoothstep(w-aa,w+aa,abs(d));
  }
`

// 水面波峰沿两个方向移动。竖直光带追随水波分裂为月色与石灯的倒影。
function water(weather,glow) {
  const mesh=new T.Mesh(new T.CircleGeometry(88,96).rotateX(-PI/2),new T.ShaderMaterial({
    uniforms:{...weather,lamps:{value:new Float32Array(glow)}},vertexShader:floorVertex,
    fragmentShader:`
      varying vec2 p;
      uniform float clock,flash,rage,clear;
      uniform float falls[`+LAKE.sectors+`];
      uniform vec3 lamps[`+glow.length/3+`];
      `+noise+`
      void main(){
        float r=length(p);
        float a=atan(p.x,-p.y);
        vec2 d=normalize(p-cameraPosition.xz);
        float swell=pattern(p*.58+clock*vec2(-.23,.26));
        vec2 ripple=p*vec2(.74,5.7)+vec2(clock*.32,clock*1.53+swell*2.2);
        float w=pattern(ripple)+.45*pattern(ripple*2.4-clock*1.88);
        float crest=smoothstep(.91,1.37,w);
        float shimmer=pattern(ripple*vec2(.44,2.7)+vec2(0.,-clock*.53));
        float band=pow(abs(sin(1.54*w+shimmer+clock*.23)),8.);
        float thread=exp(-abs(w-.8-.11*shimmer)*16.);
        vec3 water=mix(vec3(.001,.042,.066),vec3(.012,.207,.211),swell)*(.47+.57*w+.2*band);
        float glint=abs(d.x+.397+(w-.71)*.42+(shimmer-.5)*.18)+max(0.,d.y);
        water+=vec3(.37,.73,.78)*exp(-glint*6.1)*(.229+crest*.87+.23*thread);
        water+=vec3(.992,.829,.514)*exp(-glint*24.)*(.22+smoothstep(.64,.93,shimmer)*1.6);
        water+=vec3(.018,.29,.34)*(.5+.52*swell)*thread;
        water+=vec3(.021,.084,.21)*flash;
        water=mix(water,water*vec3(.73,.32,.56)+vec3(.36,.044,.019)*(.51*w+exp(-glint*9.)+crest*.63),rage);
        float foam=abs(r-12.9+.44*sin(17.*a+1.69*clock)+1.31*w);
        float eddy=length(p+vec2(0.,14.7));
        float wake=sin(eddy*4.3+1.84*swell-4.7*clock)*.5+.5;
        water+=vec3(.044,.58,.68)*(exp(-foam*1.41)+wake*wake*.67*exp(-eddy*.16))*(.59+.8*crest);
        // 各艘木舟的灯光只在船身前方形成短倒影，浪峰会横向扯断光斑。
        if(r>11. && r<29.){
          float fire=0.;
          for(int i=0;i<`+glow.length/3+`;i++){
            vec2 offset=lamps[i].xz-p;
            float across=dot(offset,vec2(-d.y,d.x))+(w-.68)*.85;
            float along=dot(offset,d);
            float trail=smoothstep(-.23,.33,along)*(1.-smoothstep(.38,5.15,along));
            fire+=trail*exp(-abs(across)*3.06);
          }
          water+=vec3(1.,.347,.051)*fire*(.19+1.23*shimmer*shimmer);
        }
        // 断口的竖壁溅起白沫，局部水色区分缺口和可走的石板。
        if(r<11.85){
          float sector=fract(atan(p.y,p.x)/6.2831853)*`+LAKE.sectors+`.;
          float fall=falls[int(min(sector,`+LAKE.sectors+`.-.001))];
          float bank=min(abs(r-`+LAKE.innerRadius+`),abs(fract(sector+.5)-.5)*4.84);
          float froth=exp(-bank*1.8)*(.48+.42*sin(17.*bank+clock*5.+w*3.));
          float splash=sin(fall*3.14159);
          water+=vec3(.12,.57,.76)*(smoothstep(.87,1.42,w)+froth+splash)*fall;
          water+=vec3(.72,.085,.024)*fall*exp(-bank*4.)*(1.-clear);
        }
        gl_FragColor=vec4(mix(water,mix(vec3(.016,.134,.156),vec3(.171,.048,.056),rage),smoothstep(33.,88.,r)*.86),1.);
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='chiniWater'
  mesh.position.y=-.84
  return mesh
}

// 每个外圈扇区由八块独立石板组成。内圈保持完整，断口位置直接取自战斗判定。
function templeFloor(weather) {
  const points=[],chips=[]
  const {sectors,innerRadius}=LAKE
  const n=sectors*8
  for(let j=0;j<n;j++) {
    const sector=Math.floor(j/8)
    const a=j*2*PI/n,b=(j+1)*2*PI/n
    const point=(t,r)=>[cos(t)*r,0,sin(t)*r]
    const low=([x,,z])=>[x,-1.53,z]
    const edge=t=>ARENA_RADIUS+.24+.82*(1-Math.abs(sin(t*2)))+.21*cos(j*1.52)
    const A=point(a,innerRadius),B=point(b,innerRadius)
    const C=point(a,edge(a)),D=point(b,edge(b))
    function face(piece,...vertices){
      for(const v of vertices){
        points.push(...v)
        chips.push(piece,piece<0?0:sin(j*37.81)*.48+.5)
      }
    }
    function wall(piece,a,b){
      face(piece,a,b,low(a),b,low(b),low(a))
    }
    face(-1,[0,0,0],B,A)
    wall(-1,A,B)
    face(sector,A,B,D,A,D,C)
    wall(sector,A,C)
    wall(sector,B,D)
    wall(sector,C,D)
    wall(sector,B,A)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(points,3))
  geometry.setAttribute('chip',new T.Float32BufferAttribute(chips,2))
  const {falls}=weather,cracking={value:-1}
  const mesh=new T.Mesh(geometry,new T.ShaderMaterial({
    side:T.DoubleSide,
    uniforms:{...weather,cracking},
    vertexShader:`
      attribute vec2 chip;
      uniform float falls[`+sectors+`];
      uniform float cracking;
      varying vec2 p;
      varying float sinking,warning,altitude;
      void main(){
        p=position.xz;
        altitude=position.y;
        vec3 v=position;
        warning=0.;
        sinking=0.;
        if(chip.x>=0.){
          warning=1.-step(.5,abs(chip.x-cracking));
          float t=falls[int(chip.x)];
          float age=clamp(t*1.36-chip.y*.36,0.,1.);
          float tilt=sin(age*3.14159);
          float edge=length(p)-`+innerRadius+`;
          v.y+=tilt*(chip.y*1.87-.43-edge*chip.y*.73)-3.61*age*age;
          v.xz+=p*age*chip.y*.095+vec2(p.y,-p.x)*tilt*chip.y*.051;
          sinking=t;
        }
        gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float sinking,warning,altitude;
        uniform float clock,flash,rage,radius,clear;
      `+noise+edge+`
      void main(){
        float r=length(p);
        float angle=atan(p.y,p.x);
        float turn=angle/6.2831853;
        // 石环分为同心的弧形板，外圈石缝对齐十二个可崩落扇区。
        float tier=floor((r+.1)/1.875);
        float cuts=tier<1.?1.:tier<2.?12.:tier<3.?18.:tier<4.?24.:36.;
        float spoke=abs(fract(turn*cuts+mod(tier,2.)*.5+.5)-.5)*6.2831853*r/cuts;
        float radial=abs(fract((r+.1)/1.875+.5)-.5)*1.875;
        float joint=min(radial,tier==0.?1.:spoke);
        float grain=pattern(p*3.2)*.65+pattern(p*16.)*.35;
        float stone=pattern(p*.57+pattern(p*1.8)*.55);
        float block=.89+.206*hash(vec2(tier,floor(turn*cuts+mod(tier,2.)*.5)))+.25*grain;
        vec3 c=mix(vec3(.008,.038,.076),vec3(.029,.103,.135),stone)*block;
        c*=1.-.71*line(joint,.016+grain*.012);
        c+=vec3(.076,.116,.116)*line(joint-.046,.009)*grain;
        // 中央花冠、两轮错开的莲瓣、边缘菱形铜嵌条。花瓣沿径向越过石缝。
        float blade=abs(fract(turn*12.+.5)-.5)*2.;
        float blade2=1.-blade;
        float petal=abs((r-3.89)*.355)+blade*blade*.69+blade*.267;
        float bud=abs((r-2.67)*.494)+blade2*blade2*.809+blade2*.229;
        float cell=abs(fract(turn*60.+.5)-.5)*2.;
        float jewel=abs(r-7.07)*3.78+cell;
        float gold=line(petal-1.,.007)+.44*line(petal-.93,.004);
        gold+=.78*line(bud-1.,.007)+.46*line(bud-.91,.005);
        gold+=line(jewel-.78,.125)+line(abs(r-7.055)-.317,.023);
        gold+=line(abs(r-1.14)-.066,.022)+line(r-.819,.024);
        gold+=line(abs(r-10.52)-.123,.021)+.74*line(r-9.96,.014);
        gold+=line(abs(r-9.069)*1.34+blade*1.075-.99,.048);
        float gild=clamp(gold,0.,1.)*(.39+.55*grain);
        c=mix(c,vec3(.673,.388,.1)*block,gild);
        c+=vec3(.0,.193,.16)*exp(-abs(petal-.86)*4.)*.54;
        c+=vec3(.053,.39,.368)*line(r-7.409,.026);
        float reflection=pattern(p*vec2(.69,5.)+vec2(0.,clock*.36));
        vec2 eye=normalize(p-cameraPosition.xz);
        float gleam=exp(-abs(eye.x+.397+(reflection-.5)*.28)*8.);
        c+=vec3(.17,.32,.36)*(gleam+.69*flash)*grain*(.42+reflection);
        c+=vec3(.17,.32,.35)*smoothstep(.57,1.,reflection)*(.37+.93*gleam);
        c+=vec3(.49,.093,.039)*rage*(.098+reflection*.24)*smoothstep(1.,10.9,r);
        c*=1.-smoothstep(.0,1.2,-altitude)*.88;
        // 裂纹只出现在即将崩解的地块，危险边界与战斗半径逐帧一致。
        float alert=max(warning,smoothstep(.01,.17,sinking));
        if(alert>.0){
          float vein=abs(pattern(p*2.3+grain*.84)-.49);
          float heat=.68+.29*cos(clock*7.);
          c+=vec3(1.,.154,.015)*heat*alert*(.38+1.47*line(vein,.035)+.74*line(joint,.041));
        }
        float depth=r-radius;
        if(depth>-.31){
          vec2 flow=p+p/r*clock*1.44;
          float flood=pattern(flow*1.9+grain*.79)+.41*pattern(flow*8.1);
          float crest=sin(depth*12.+flood*4.+clock*5.2);
          vec3 wash=mix(vec3(.005,.032,.097),vec3(.021,.29,.353),flood*.8);
          float foam=smoothstep(1.12,1.55,flood+crest*.37);
          c=mix(c,wash+vec3(.27,.69,.78)*foam,smoothstep(-.04,.18,depth)*.89);
          vec3 hazard=mix(vec3(.84,.47,.096),vec3(1.,.12,.028),rage);
          c+=hazard*(line(depth,.059)+.51*exp(-abs(depth)*8.))*(1.-clear);
        }
        gl_FragColor=vec4(c,1.);
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='lotusCourt'
  const started=[]
  let previous
  function update(h,time,reduced){
    cracking.value=h.cracking??-1
    for(let i=0;i<sectors;i++){
      if(!h.broken.includes(i)){
        started[i]=undefined
        falls.value[i]=0
      }else{
        // 断线重连直接显示已缺失的石板，暂停时不继续推进落石。
        if(previous===undefined||time<previous||reduced)started[i]=time-1
        started[i]??=time
        falls.value[i]=Math.min(1,(time-started[i])/.91)
      }
    }
    previous=time
  }
  return {mesh,update}
}

function lights(positions,clock,clip) {
  const geo=new T.BufferGeometry()
  const count=positions.length/3
  for(let i=0;i<121;i++) {
    const a=i*5.9,r=2+7*(1+sin(i*57.78))
    positions.push(r*cos(a),.23+7*(1+sin(i*2.41)),r*sin(a))
  }
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  const mesh=new T.Points(geo,new T.ShaderMaterial({
    uniforms:{count:{value:count},clock,clip},transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      uniform float clock;
      uniform int count;
      uniform vec4 clip;
      varying vec3 tint;
      void main(){
        bool lantern=gl_VertexID<count;
        vec3 p=position;
        float twinkle=.55+.45*sin(clock*1.78+position.x*35.);
        if(!lantern)p+=vec3(.29*sin(clock+position.z),twinkle*1.8,.34*twinkle);
        tint=lantern ? vec3(1.,.44,.095)*(.66+.14*twinkle) : vec3(1.,.789,.218)*twinkle;
        tint*=smoothstep(.0,.75,dot(clip,vec4(p,1.)));
        vec4 v=modelViewMatrix*vec4(p,1.);
        v.z+=lantern?.17:0.;
        gl_Position=projectionMatrix*v;
        gl_PointSize=clamp((lantern?1340.:85.)/max(1.,-v.z),1.,159.);
      }`,
    fragmentShader:`
      varying vec3 tint;
      void main(){
        vec2 p=gl_PointCoord-.5;
        gl_FragColor=vec4(tint,exp(-23.*dot(p,p)));
      }`,
  }))
  return mesh
}



// 雨丝使用单批线段，近镜头或贴地时减淡，避免遮挡角色。
function squall(weather) {
  const seeds=[]
  for(let j=1;j<=1620;j++){
    const x=(j*.61803399%1-.5)*49,z=(j*.75487766%1-.5)*49,y=j*.41421356%1
    seeds.push(x,y,z,x,y,z)
  }
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
  const rain=new T.LineSegments(geometry,new T.ShaderMaterial({
    uniforms:weather,transparent:true,depthWrite:false,
    vertexShader:`
      uniform float clock,rage,clear,flash;
      varying float alpha;
      void main(){
        float end=mod(float(gl_VertexID),2.);
        float speed=fract(position.y*37.);
        float t=fract(position.y+clock*(.98+speed*.46));
        vec3 p=vec3(position.x+4.*t,15.-16.*t,position.z+1.6*t);
        p+=end*vec3(.13,-.49-.27*speed,.054);
        vec4 eye=modelViewMatrix*vec4(p,1.);
        alpha=smoothstep(4.,13.,-eye.z)*(.019+.11*end+.08*rage+.13*flash)*(1.-clear);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){ gl_FragColor=vec4(.68,.88,1.,alpha); }`,
  }))
  rain.name='chiniRain'
  rain.frustumCulled=false
  return rain
}


export function createChini(scene,reduced) {
  const clock={value:0},flash={value:0},rage={value:0},clear={value:0},radius={value:ARENA_RADIUS}
  const moon={value:new T.Vector3()}
  const weather={clock,flash,rage,clear,radius,moon,falls:{value:new Float32Array(LAKE.sectors)}}
  const clip={value:new T.Vector4(0,0,0,1)},level={value:-.84}
  const wave=nagaWave(scene,reduced,clock,noise,level)
  const {props,glow}=chiniShore()
  const ground=templeFloor(weather),lake=water(weather,glow),rain=squall(weather)
  const key=new T.DirectionalLight(0xffe2bb,1.84)
  key.position.set(-5,8,6)
  const rim=new T.DirectionalLight(0x86ebff,3.03)
  rim.position.set(4,3,-6)
  const blue=new T.Color(0x86ebff),red=new T.Color(0xff7836)
  const mist=new T.Color(0x184759),ash=new T.Color(0x922425)
  scene.background=new T.Color(0x13213d)
  scene.fog=new T.Fog(mist,27,66)
  scene.add(key,rim,new T.HemisphereLight(0xccedff,0x9569a5,1.26),props,
    sky(weather),lake,ground.mesh,rain,lights(glow,clock,clip),chiniLotus(level,clock,rage))
  let dawn
  return {
    props,
    update(time,camera,omen,alley,state,pose) {
      const t=clock.value=reduced?0:time
      const h=state.lake
      if(state.status==='won')dawn??=time
      else dawn=undefined
      clear.value=dawn===undefined?0:reduced?1:T.MathUtils.smoothstep(time-dawn,.35,1.61)
      moon.value.set(-.406,dawn===undefined ? .107 : .149,-.94)
      radius.value=T.MathUtils.lerp(h.radius,ARENA_RADIUS,clear.value)
      const flood=T.MathUtils.smoothstep(ARENA_RADIUS-radius.value,0,ARENA_RADIUS-LAKE.minRadius)
      rage.value=(h.phase==='rage'||h.phase==='finish')?(1-clear.value)*(.71+flood*.29):0
      const b=state.boss
      const storm=h.move==='storm',doom=h.move==='doom'
      const flashPeak=Math.max(0,cos(t*.81-.44))**93
      const bolt=(storm||doom) && !h.success && b.action==='pounce'
      const lightning=bolt ? (1-T.MathUtils.smoothstep(b.progress,0,.74))*(doom?1:.74):0
      const gathering=(storm||doom) && b.action==='windup' ? b.progress**3*.3:0
      const interrupted=(storm||doom) && h.success
      flash.value=reduced||interrupted?0:Math.max(lightning,gathering,flashPeak*.71*rage.value)*(1-clear.value)
      rain.visible=!reduced && (h.phase!=='hunt' || h.move==='storm') && clear.value<1
      rim.intensity=2.45+flash.value*1.29
      rim.color.copy(blue).lerp(red,rage.value)
      scene.fog.color.copy(mist).lerp(ash,rage.value)
      lake.position.y=level.value=-.84+.73*flood+.052*sin(2.34*t)
      ground.update(h,state.time,reduced)
      wave(state,pose)
      const plane=props.material.clippingPlanes?.[0]
      if(plane)clip.value.copy(plane.normal).setW(plane.constant)
    },
  }
}

export function lakeCamera(camera,center,clip,state,yaw,dt,distance,phase,finaleAge) {
  const {player:p,partner,boss:b,lake:h}=state
  // 双方都已响应，战斗计时已经停止。切到三分之四侧面跟住后仰，碎鳞散开时退回湖面全景。
  if(finaleAge!==undefined) {
    const rise=T.MathUtils.smoothstep(finaleAge,0,.5)
    const spread=T.MathUtils.smoothstep(finaleAge,.43,1.92)
    // 模型的颈部落在龙首后方，收尾时脸转回正面，无须沿最后一次攻击朝向旋转。
    const angle=-.41+.14*rise+.49*spread
    const reach=Math.max(9.62-rise*1.26+spread*6.94,(4.54+2.13*spread)/camera.aspect)
    const recoil=.21*sin(Math.PI*T.MathUtils.smoothstep(finaleAge,.42,.7))
    camera.position.set(b.x+sin(angle)*reach,3.47+rise*.51+spread*1.66+recoil,b.z+cos(angle)*reach)
    camera.lookAt(b.x,2.17+1.44*rise-.86*spread,b.z+.21)
    clip.normal.set(-sin(angle),0,-cos(angle))
    clip.constant=b.x*sin(angle)+b.z*cos(angle)+6.7
    return reach
  }
  const s=sin(yaw),c=cos(yaw)
  const launch=b.action==='pounce'
  const move=(b.action==='windup' || launch) && h.move
  const coil=move==='coil' && coilPose(state)
  const mirror=move==='mirror' && h.shades && (!launch || b.progress<.73)
  const lift=move==='doom'?(launch?1-T.MathUtils.smoothstep(b.progress,.06,.79):
    T.MathUtils.smoothstep(b.progress,0,.49)):0
  const pitch=coil?.49:mirror?.34+.27*Math.abs(s):move==='wave'||move==='vortex'?.31:.238
  const sp=sin(pitch),cp=cos(pitch)
  // 取三颗头的质心，镜头不会因真身席位不同而泄题。盘绕时对准湖心而非移动中的逆鳞。
  const players=[p,partner].filter(v=>v?.hp>0)
  const look=new T.Vector3(b.x,2.47+1.84*lift,b.z)
  if(mirror){
    for(const point of h.shades){
      look.x+=point.x
      look.z+=point.z
    }
    look.x/=1+h.shades.length
    look.z/=1+h.shades.length
  }else if(coil){
    look.x=look.z=0
    look.y=1.66
  }
  const bias=coil?.11:mirror?.24:.53,originX=look.x,originZ=look.z
  for(const a of players){
    look.x+=bias*(a.x-originX)/players.length
    look.z+=bias*(a.z-originZ)/players.length
  }
  const ease=distance?1-Math.exp(-dt*6):1
  center.lerp(look,ease)
  let fit=12.6,far=-Infinity
  function frame(actor,y,radius){
    const dx=actor.x-center.x,dz=actor.z-center.z
    const side=dx*c-dz*s
    const deep=dx*s+dz*c
    const height=y-center.y
    const across=Math.abs(side)+radius
    const vertical=Math.abs(height*cp-deep*sp)+sp*radius
    const z=deep*cp+height*sp
    fit=Math.max(fit,z+across/(.39*camera.aspect),z+vertical/.39)
    far=Math.max(far,actor.x*s+actor.z*c)
  }
  for(const a of players){
    frame(a,0,.41)
    frame(a,2.61,.41)
  }
  if(mirror) {
    for(const point of [b,...h.shades]){
      frame(point,5.84,2.28)
      frame(point,0,2.32)
    }
  }else if(coil){
    const r=coil.r
    for(let i=0;i<16;i++){
      const a=i*PI/8
      frame({x:r*cos(a),z:r*sin(a)},.1,.74)
    }
    frame({x:r*cos(coil.angle),z:r*sin(coil.angle)},6.3,2.1)
    frame(b,launch?6.3:3.4,1.28)
  }else{
    frame(b,6.24+4.27*lift,1.12)
    frame(b,0,.59)
    if(camera.aspect>1.1)frame(b,1.6,4.92)
    if(move==='vortex')frame({x:b.targetX,z:b.targetZ},.1,LAKE.vortexRadius)
    if(move==='wave')for(const a of players)frame({x:h.gapX,z:a.z},.1,LAKE.gapHalf)
  }
  if(camera.aspect<.85)fit*=1.068
  distance=Math.max(fit*.91,T.MathUtils.lerp(distance,fit,ease))
  // 到达下一阶段时沿当前轨迹缓动，避免突然俯冲。
  const y=center.y+distance*sp
  camera.position.set(center.x+s*distance*cp,phase==='intro'||ease===1?y:T.MathUtils.lerp(camera.position.y,y,ease),center.z+c*distance*cp)
  camera.lookAt(center)
  clip.normal.set(-s,0,-c)
  clip.constant=far+1.65
  return distance
}
