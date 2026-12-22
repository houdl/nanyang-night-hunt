import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'
import { LAKE, waveZ } from '../game/lake.ts'
import { groundMark,fluidSurface } from './nagaSkills.js'

// 两侧各一张连续曲面，浪背从负 Z 抬起，浪舌越过浪尖后朝正 Z 翻卷。
// 缺口处断开索引，水面和飞沫都不会跨过安全通道。
function wallGeometry() {
  const section=[
    [-1,0],[-.83,.12],[-.58,.36],[-.46,.65],[-.41,.78],[-.28,.89],
    [-.08,.97],[.18,1],[.48,.97],[.73,.88],[.87,.73],[.72,.65],
    [.54,.68],[.46,.77],[.31,.79],[.18,.69],[.16,.49],[.28,.28],[.54,.1],[1,0],
  ]
  const pos=[],uv=[],indices=[]
  const slices=120,stride=section.length
  for(const side of [-1,1]){
    for(let i=0;i<=slices;i++){
      for(const [j,[z,y]] of section.entries()){
        const k=pos.length/3
        pos.push(side,y,z)
        uv.push(i/slices,j/(stride-1))
        if(i && j)indices.push(k-1,k-stride-1,k,k,k-stride-1,k-stride)
      }
    }
  }
  const geo=new T.BufferGeometry()
  geo.setIndex(indices)
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  return geo
}

const surge=`
  uniform float gapX,gapHalf,waveHalf,span,clock,power;
  float across(float side,float u){return side*mix(gapHalf,span-side*gapX,u);}
  float height(float x){
    float a=x+.36*sin(x*1.79+clock*2.16);
    float swell=.37*sin(1.56*a-clock*2.4)+.23*cos(3.91*x+clock*3.13);
    float spikes=pow(.5+.5*sin(5.4*a-3.1*clock),4.);
    float rim=mix(.38,1.,smoothstep(.0,.87,abs(x)-gapHalf));
    return (2.47+swell+.51*spikes+.12*sin(x*13.-5.*clock))*power*rim;
  }
`

function wall(uniforms) {
  const mesh=new T.Mesh(wallGeometry(),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
    vertexShader:surge+`
      varying vec3 flow,eye;
      void main(){
        float x=across(position.x,uv.x);
        float z=waveHalf*position.z*(.93+.07*sin(3.64*x-clock*4.));
        vec3 point=vec3(x,position.y*height(x),z);
        flow=vec3(x,uv.y,position.y);
        eye=(modelViewMatrix*vec4(point,1.)).xyz;
        gl_Position=projectionMatrix*vec4(eye,1.);
      }`,
    fragmentShader:`
      varying vec3 flow,eye;
      uniform float clock,power,gapHalf;
      ${fluidSurface}
      void main(){
        vec2 q=vec2(flow.x*1.36,flow.y*7.-clock*1.71);
        float roll=ripple(q+vec2(.24,-.13)*clock);
        float veins=ripple(q*3.+roll*1.6)+.53*ripple(q*7.+roll*2.2-clock);
        float crest=1.-smoothstep(.09,.275,abs(flow.y-.423));
        float lip=exp(-abs(abs(flow.x)-gapHalf)*8.);
        float lace=smoothstep(1.18,1.57,veins+.66*crest+.75*lip);
        float glint=pow(.5+.5*sin(flow.y*64.+roll*6.-clock*7.),8.);
        vec3 deep=vec3(.004,.049,.23),shallow=vec3(.013,.61,.7);
        vec3 tint=mix(deep,shallow,clamp(.53*flow.z+.34*roll+.4*glint,0.,1.));
        tint+=vec3(.11,.37,.42)*crest+vec3(.08,.66,.45)*lip;
        tint=mix(tint,vec3(.87,1.,1.),lace);
        float mask=min(reveal(hunters[0]),reveal(hunters[1]));
        float fog=smoothstep(.8,4.8,-eye.z)*smoothstep(.0,.12,flow.z);
        float alpha=(.25+.48*lace+.19*crest+.07*glint)*power;
        gl_FragColor=vec4(tint,alpha*mix(.13,1.,mask)*fog);
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='nagaTide'
  mesh.frustumCulled=false
  mesh.renderOrder=2
  return mesh
}

function spray(uniforms) {
  const geo=new T.BufferGeometry(),seeds=[]
  for(let i=0;i<768;i++)seeds.push(i%2?1:-1,i*.618034%1,i*.754877%1)
  geo.setAttribute('position',new T.Float32BufferAttribute(seeds,3))
  const mesh=new T.Points(geo,new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:surge+`
      varying float alpha;
      void main(){
        float f=fract(position.z+clock*1.48);
        float x=across(position.x,position.y);
        float leap=fract(91.7*position.z);
        float y=height(x)*(.96-.54*f*f)+f*(1.-f)*leap*4.;
        vec3 point=vec3(x,y,waveHalf*(.27+f*(.36+leap)));
        vec4 eye=modelViewMatrix*vec4(point,1.);
        alpha=power*sin(f*3.14159)*smoothstep(2.7,7.6,-eye.z);
        gl_Position=projectionMatrix*eye;
        gl_PointSize=clamp((21.+leap*leap*97.)*alpha/max(1.,-eye.z),1.,12.);
      }`,
    fragmentShader:`
      varying float alpha;
      void main(){
        float d=length((gl_PointCoord-.5)*vec2(1.36,.87));
        gl_FragColor=vec4(vec3(.81,.99,1.),alpha*(1.-smoothstep(.14,.51,d)));
      }`,
  }))
  mesh.name='nagaTideSpray'
  mesh.frustumCulled=false
  mesh.renderOrder=3
  return mesh
}

// 地面只把尚未过浪且未淹没的缺口标成青色，红带随伤害判定移动。
export function nagaTide(root,reduced) {
  const broken=new Float32Array(LAKE.sectors)
  const uniforms={
    gapX:{value:0},gapHalf:{value:LAKE.gapHalf},waveZ:{value:0},waveHalf:{value:LAKE.waveHalf},
    span:{value:ARENA_RADIUS+1.4},clock:{value:0},power:{value:1},radius:{value:ARENA_RADIUS},
    broken:{value:broken},hunters:{value:[new T.Vector3(),new T.Vector3()]},
  }
  const lane=groundMark(root,'nagaTideLane',2*ARENA_RADIUS,uniforms,`
    uniform float gapX,gapHalf,waveZ,waveHalf,clock,power,radius;
    uniform float broken[${LAKE.sectors}];
    void main(){
      float r=length(world),z=world.y-waveZ;
      if(r>arena || z < -waveHalf)discard;
      float x=abs(world.x-gapX);
      float d=x-gapHalf;
      float warning=smoothstep(-.018,.018,d);
      float dangerBand=1.-smoothstep(waveHalf-.07,waveHalf,abs(z));
      float fold=abs(fract((world.y+.31*x-clock*2.)*.51)-.5);
      float pulse=line(fold-.19,.028);
      float rim=line(d,.052)+.46*line(d+.16,.019);
      float glow=exp(-abs(d)*3.8);
      float tile=abs(fract(world.y*.45+.5)-.5);
      float chevron=line(x-.79-tile*1.6-.14*sin(clock*4.),.072)*(1.-smoothstep(.19,.27,tile));
      vec3 safe=vec3(.004,.45,.34)+vec3(.11,.64,.62)*glow+vec3(.61,1.,.92)*(rim+chevron);
      vec3 danger=mix(vec3(.48,.015,.032),vec3(1.,.14,.031),dangerBand+.22*pulse);
      float sector=fract(atan(world.y,world.x)/6.2831853)*${LAKE.sectors}.;
      bool flooded=r>radius || (r>${LAKE.innerRadius} && broken[int(min(sector,${LAKE.sectors}.-.001))]>.5);
      float alpha=mix(.27+.4*glow+.67*chevron,.074+.12*power+.17*pulse+.67*dangerBand,warning);
      if(flooded && d<=0.)discard;
      vec3 color=mix(safe,danger,warning);
      color+=vec3(.73,1.,.92)*rim;
      gl_FragColor=vec4(color,min(1.,alpha+.74*rim)*smoothstep(-waveHalf,.04,z));
      #include <colorspace_fragment>
    }`)
  const body=wall(uniforms),foam=spray(uniforms)
  root.add(body,foam)
  return (state,t,active)=>{
    body.visible=lane.visible=active
    foam.visible=active && !reduced
    if(!active)return
    const {boss,lake,player,partner=player}=state
    const x=lake.gapX??0,z=waveZ(boss)
    body.position.set(x,.07,z)
    foam.position.copy(body.position)
    uniforms.waveZ.value=z
    uniforms.gapX.value=x
    uniforms.radius.value=lake.radius
    uniforms.power.value=boss.action==='windup'?.43+.57*boss.progress:1
    uniforms.clock.value=t
    broken.fill(0)
    for(const id of lake.broken)broken[id]=1
    uniforms.hunters.value[0].set(player.x,1.16,player.z)
    uniforms.hunters.value[1].set(partner.x,1.16,partner.z)
  }
}
