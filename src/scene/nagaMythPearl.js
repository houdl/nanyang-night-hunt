import * as T from 'three'

const {smoothstep}=T.MathUtils
const planeVertex=`
  varying vec2 p;
  void main(){
    p=position.xy;
    vec4 center=modelViewMatrix[3];
    center.xy+=p*length(modelMatrix[0].xyz);
    gl_Position=projectionMatrix*center;
  }`

function emblem(root,name,uniforms,fragmentShader) {
  const mesh=new T.Mesh(new T.PlaneGeometry(4,4),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,vertexShader:planeVertex,
    fragmentShader:`
      varying vec2 p;
      uniform float clock,charge,meter,success,release;
      const vec3 gold=vec3(1.,.62,.12);
      const vec3 mint=vec3(.33,1.,.91);
      const vec3 pearl=vec3(1.,.98,.79);
      float line(float d,float width){
        float aa=max(.003,.64*fwidth(d));
        return 1.-smoothstep(width-aa,width+aa,abs(d));
      }
      // 从正上方开始顺时针填满细金环，伤害达到门槛时整圈点亮。
      float gauge(float r,float angle){
        float arc=step(fract(angle*.159155+1.),meter);
        float dots=pow(max(0.,cos(12.*angle)),12.);
        return line(r-1.13,.032)*(.22+.78*arc)+.65*dots*line(r-1.225,.033);
      }
    `+fragmentShader,
  }))
  mesh.name=name
  mesh.renderOrder=2
  root.add(mesh)
  return mesh
}

export function nagaScale(root,uniforms) {
  const scale=emblem(root,'nagaWeakScale',uniforms,`
    void main(){
      float d=length(p);
      float a=atan(p.x,p.y);
      vec2 q=vec2(abs(p.x),p.y);
      // 逆生的龙鳞，三重片缘、金脊、两侧压暗的玉面与环形高光。
      float arc=max(q.x*1.08+abs(q.y+.13)*.72-.77,abs(q.y)-.95);
      arc=max(arc,length(vec2(q.x,q.y+.08))-.85);
      float edge=line(arc,.035)+.63*line(arc+.084,.016);
      float keel=exp(-q.x*34.);
      float comb=abs(fract((q.y+q.x*.87)*2.1+clock*.31)-.5);
      float shimmer=pow(.5+.5*cos(5.*q.y-3.*clock+q.x*3.),4.);
      float fire=pow(clamp(1.-d,0.,1.),1.86);
      float glint=exp(-q.x*13.)+exp(-abs(p.y-.07)*43.);
      float glimmer=(1.-smoothstep(1.2,2.,d))*(.24+glint*.33);
      vec3 face=mix(vec3(.02,.22,.235),vec3(.09,.76,.78),step(.0,p.x));
      face+=mint*(.58*shimmer+keel+.48*exp(-comb*9.))+pearl*fire;
      face=mix(face,gold,clamp(edge,0.,1.));
      float ring=gauge(d,a);
      vec3 c=mix(gold,face,1.-smoothstep(.0,.027,arc));
      c+=pearl*(glint*.28+ring);
      float alpha=max(1.-smoothstep(.0,.035,arc),max(glimmer,ring));
      gl_FragColor=vec4(c,alpha*(1.-smoothstep(.0,.29,release)));
      #include <colorspace_fragment>
    }`)
  return (b,active)=>{
    scale.visible=active
    if(!active)return
    scale.position.set(b.x,2.04+.08*Math.sin(uniforms.clock.value*3.1),b.z)
    scale.scale.setScalar(.89+.07*uniforms.meter.value)
  }
}

const orb=`
  uniform float echo;
  void main(){
    float d=length(p),a=atan(p.x,p.y);
    float h=sqrt(max(0.,1.-d*d));
    float t=clock*(.91+charge);
    float belt=a*4.-t*1.9+2.6*h+sin(a*6.+1.7*t)*.44;
    float storm=sin(belt+sin(belt*2.-t+.64*sin(a*9.+t)*h));
    float flare=sin(a*13.+t)*.44+cos(a*19.-t*3.)*.24+.16*sin(a*27.+t*2.);
    float corona=exp(-abs(d-1.+.06*flare)*6.3);
    float wave=sin(d*18.-t*4.+storm*2.+flare);
    float crest=pow(.5+.5*wave,5.);
    float stream=pow(.5+.5*storm,5.);
    float edge=exp(-abs(d-.977)*45.);
    vec3 hot=mix(vec3(1.,.109,.012),vec3(.06,.95,1.),echo);
    vec3 heart=mix(vec3(.12,.001,.042),vec3(.004,.079,.16),echo);
    vec3 sphere=heart+hot*(.64*stream+.34*crest+.52*(1.-h));
    sphere+=gold*.27*pow(stream,4.)+pearl*edge;
    float shine=exp(-5.*length(p+vec2(.28,-.35)));
    sphere+=pearl*(.68*shine+.81*exp(-20.*abs(d-.33-.04*storm)));
    float ray=exp(-27.*abs(p.y))*(1.-smoothstep(.34,2.,d));
    float halo=corona*(.61+crest*.77)+ray*.75;
    vec3 c=mix(sphere,hot*(1.+halo),smoothstep(.95,1.04,d));
    float core=(1.-smoothstep(.98,1.04,d));
    float ring=gauge(d,a)*echo;
    c+=pearl*(ring+.56*ray)+gold*edge;
    float fade=1.-smoothstep(.0,.21,release);
    gl_FragColor=vec4(c,clamp(max(core*(.94-.13*echo),halo)+ring,0.,1.)*fade);
    #include <colorspace_fragment>
  }`

// 螺旋光丝从地面投影汇入半空中的龙珠。细带使用同一个网格，绕轴错开半周。
function filaments(root,uniforms) {
  const geo=new T.PlaneGeometry(1,1,1,56)
  const mesh=new T.InstancedMesh(geo,new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,side:T.DoubleSide,blending:T.AdditiveBlending,
    vertexShader:`
      uniform float clock,altitude,charge;
      varying float glow;
      void main(){
        float n=float(gl_InstanceID);
        float h=uv.y,t=clock*2.6;
        float a=3.141593*n+6.283185*h+t;
        float lane=step(1.5,n);
        float r=.54+.72*sin(h*3.141593)+.27*lane+.14*position.x;
        glow=.38+.36*charge+.27*sin(17.*h-t*3.);
        vec3 v=vec3(cos(a)*r,h*altitude,sin(a)*r);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(v,1.);
      }`,
    fragmentShader:`
      varying float glow;
      void main(){gl_FragColor=vec4(1.,.56,.16,glow);}`,
  }),4)
  mesh.name='nagaPearlThreads'
  mesh.material.forceSinglePass=true
  mesh.frustumCulled=false
  root.add(mesh)
  return mesh
}

// 同一批碎鳞随施法向龙珠收拢，打断时沿抛物线四散，灭世落下时变成灼热的碎火。
function sparks(root,uniforms) {
  const mesh=new T.InstancedMesh(new T.OctahedronGeometry(),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      uniform float clock,release,success,altitude,charge,launch;
      varying vec4 tint;
      void main(){
        float i=float(gl_InstanceID)+1.;
        float u=fract(i*.61803399);
        float v=fract(i*.75487766);
        float t=launch>.5?release:fract(.47*clock+u);
        float angle=i*2.39996;
        float r,y;
        if(launch>.5) {
          r=.29+t*(1.46+v*6.2)*mix(1.56,1.,success);
          y=altitude*(1.-t)+t*(1.-t)*(2.+u*12.);
        }else{
          r=.32+(1.-t)*(1.4+v*5.1);
          y=.14+t*altitude;
          angle+=clock*.53+t*2.2;
        }
        vec2 dir=vec2(cos(angle),sin(angle));
        vec3 p=vec3(dir.x*r,y,dir.y*r);
        vec3 chip=position*vec3(.033,.14,.056)*(1.+v)*(1.+launch);
        p.xz+=chip.x*vec2(-dir.y,dir.x)+chip.y*dir;
        p.y+=chip.z+chip.y*(.45-u);
        vec3 c=mix(vec3(1.,.32+.44*u,.057),vec3(.35,1.,.87),success);
        tint=vec4(c,launch>.5?1.-t*t:sin(t*3.14159)*(.33+.64*charge));
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec4 tint;
      void main(){gl_FragColor=tint;}`,
  }),128)
  mesh.name='nagaPearlShards'
  mesh.frustumCulled=false
  root.add(mesh)
  return mesh
}

function pulse(root,uniforms) {
  const mesh=new T.Mesh(new T.CircleGeometry(18,96).rotateX(-Math.PI/2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float clock,success,release,launch;
      void main(){
        float d=length(p);
        float a=atan(p.y,p.x);
        float t=launch>.5?release:0.;
        float shock=d-1.44-t*(2.-t)*mix(15.,5.,success);
        float height=sin(a*21.+clock*4.)+.49*cos(a*38.-clock*6.);
        float crest=exp(-abs(shock+.36*t*height)*3.);
        float ring=exp(-abs(shock)*24.);
        float trail=exp(-abs(shock)*.57)*step(shock,0.);
        float lotus=abs(fract(a*1.909859+.5)-.5)*2.;
        float line=abs(abs(d-1.56)+lotus*.48-.58);
        float petal=exp(-line*28.)*(1.-launch);
        vec3 aura=mix(vec3(1.,.11,.01),vec3(.043,.93,.83),success);
        vec3 c=aura+vec3(.91,.81,.54)*(ring+petal+.33*crest);
        float alpha=ring+crest+.8*petal+trail*(.62+.11*height);
        gl_FragColor=vec4(c,clamp(alpha,0.,1.)*(1.-t*t));
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='nagaShock'
  mesh.renderOrder=1
  root.add(mesh)
  return mesh
}

export function nagaPearl(root,shared,reduced) {
  const uniforms={...shared,altitude:{value:0},launch:{value:0}}
  const orbMesh=emblem(root,'nagaDoomPearl',{...uniforms,echo:{value:0}},orb)
  const echo=emblem(root,'nagaProjection',{...uniforms,echo:{value:1}},orb)
  const threads=filaments(root,uniforms),chips=sparks(root,uniforms),ring=pulse(root,uniforms)
  return (b,doom,mirror,coil)=>{
    const launch=b.action==='pounce'
    const burst=launch && (doom||mirror||coil)
    const energy=doom && (!launch || b.progress<.21)
    const active=(doom||coil) && !launch
    orbMesh.visible=echo.visible=energy
    threads.visible=doom && !launch
    ring.visible=active || burst
    chips.visible=!reduced && (burst || doom)
    if(!ring.visible)return
    uniforms.launch.value=launch?1:0
    const p=uniforms.charge.value
    const altitude=uniforms.altitude.value=doom?2.02+2.28*smoothstep(p,0,.48):coil?2.04:3.36
    orbMesh.position.set(b.x,altitude,b.z)
    orbMesh.scale.setScalar(.36+1.19*p)
    echo.position.set(b.x,.93,b.z)
    echo.scale.setScalar(.72+.13*p)
    threads.position.set(b.x,0,b.z)
    chips.position.set(b.x,0,b.z)
    ring.position.set(b.x,.084,b.z)
    ring.scale.setScalar(launch?1:.92)
  }
}
