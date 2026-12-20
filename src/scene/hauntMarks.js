import * as T from 'three'

// 各种咒印共用局部坐标。外圈半径来自战斗规则，内侧花瓣与刻度只用来读进度。
const lineShader=`
  float line(float d,float width) {
    float aa=max(.002,.65*fwidth(d));
    return 1.-smoothstep(width-aa,width+aa,abs(d));
  }
  float disc(float r,float size){
    float aa=max(.002,.65*fwidth(r));
    return 1.-smoothstep(size-aa,size+aa,r);
  }
`
export function hauntMark(group,name,radius,tint,style='seal'){
  const geometry=new T.PlaneGeometry(2.36*radius,2.36*radius).rotateX(-Math.PI/2)
  const material=new T.ShaderMaterial({
    depthWrite:false,transparent:true,
    uniforms:{tint:{value:new T.Color(tint)},clock:{value:0},power:{value:0},progress:{value:0}},
    defines:{[style.toUpperCase()]:1},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=(uv*2.-1.)*1.18;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float clock,power,progress;
      uniform vec3 tint;
      ${lineShader}
      void main(){
        float r=length(p),a=atan(p.x,p.y);
        float ring=line(r-1.,.013);
        float filigree=0.;
        float fill=.18*disc(r,1.);
        float inner=0.;
        #ifdef SAFE
          float bloom=.5+.5*cos(a*12.);
          float petal=.52+.29*pow(bloom,.45);
          filigree=line(r-petal,.008)+.74*line(r-petal*.77,.006);
          inner=line(r-.934,.005)+line(r-.9,.006)*smoothstep(.5,.75,bloom);
          fill+=.29*exp(-abs(r-.91)*4.)+.10*disc(r,.88)*bloom;
        #elif defined(ALTAR)
          float facet=abs(fract(3.8197186*a-clock*.13+.5)-.5);
          filigree=line(abs(r-.87)+facet*.19-.069,.008);
          float weave=cos(6.*a+clock*.74);
          inner=line(r-.613+.18*weave,.013)+line(r-.613-.18*weave,.008);
          inner+=line(r-.79,.006)+line(r-.35,.013);
          fill+=.35*disc(r,.95);
        #elif defined(FANG)
          float tooth=abs(fract(a*1.909859+.5)-.5);
          float jagged=r-.952+.26*tooth;
          filigree=line(jagged,.018);
          fill+=.31*disc(r,1.)*smoothstep(.42,.91,r);
        #else
          float facet=abs(fract(1.27324*a+.5)-.5);
          filigree=line(abs(r-.838)+facet*.37-.105,.018);
        #endif
        float meter=step(abs(.5*a)/3.141593,progress*.5)*line(r-1.062,.018);
        float glow=exp(-17.*abs(r-1.));
        vec3 col=tint*(.43+.58*power+.86*glow+inner)+vec3(.98,.81,.55)*(.81*ring+.42*filigree+meter);
        float alpha=fill+glow*.35+ring+.86*filigree+.88*inner+meter;
        gl_FragColor=vec4(col,min(1.,alpha)*(.62+.38*power));
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new T.Mesh(geometry,material)
  mesh.position.y=.07
  mesh.name=name
  mesh.renderOrder=2
  group.add(mesh)
  return (at,t,charge=1,progress=0,color=tint)=>{
    mesh.visible=!!at
    if(!at)return
    mesh.position.x=at.x
    mesh.position.z=at.z
    material.uniforms.clock.value=t
    material.uniforms.power.value=charge
    material.uniforms.progress.value=progress
    material.uniforms.tint.value.setHex(color)
  }
}

// 眼纹正对镜头，避免被飞头的朝向遮住。外睫向内闭合时，目标已避开视线。
export function moonEye(group) {
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,
    uniforms:{open:{value:0},petrified:{value:0}},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=position.xy*2.;
        vec4 eye=modelViewMatrix[3];
        eye.xy+=position.xy*vec2(3.46,2.12);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform float open,petrified;
      ${lineShader}
      void main(){
        vec2 v=p*vec2(1.,.613);
        float r=length(v);
        float a=atan(v.x,v.y);
        float lid=abs(v.y)-(.048+.205*open)*(1.-abs(v.x*v.x)*2.38);
        float iris=disc(r,.203);
        float pupil=disc(abs(v.x)+abs(v.y)*.42,.081);
        float shine=disc(length(v-vec2(.048,.049)),.029);
        float light=line(lid,.018)*disc(abs(v.x),.667);
        float lash=line(abs(v.y)+.21*pow(abs(v.x)*1.505,2.)-.37,.011)*disc(abs(v.x),.69);
        float detail=line(r-.443,.007)*disc(abs(v.x),.53);
        float ray=smoothstep(.65,1.,cos(24.*a))*line(r-.43,.062);
        float gem=disc(abs(v.x)+.4*abs(abs(v.y)-.45),.046);
        vec3 irisColor=mix(vec3(.11,.91,1.),vec3(1.,.14,.01),open);
        vec3 ink=vec3(.04,.002,.096);
        vec3 gold=vec3(1.,.68,.084);
        vec3 col=mix(ink,irisColor,iris*(1.-pupil))+.44*iris*pow(max(.0,cos(28.*a)),4.)*(1.-pupil);
        col+=vec3(1.)*(shine+.67*line(r-.183,.018));
        col=mix(ink,col,disc(lid,0.));
        col+=gold*(light+lash+detail+gem+ray)+vec3(.79,.04,.56)*exp(-17.*abs(lid));
        col+=vec3(.63,.011,.081)*petrified*iris*(1.-pupil);
        float alpha=disc(lid,.025)+.82*exp(-9.*abs(lid))+lash+detail+gem+.73*ray;
        gl_FragColor=vec4(col,min(alpha,1.)*disc(abs(v.x),.764));
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(),material)
  mesh.name='hauntEye'
  mesh.renderOrder=4
  group.add(mesh)
  return (at,open,stone)=>{
    mesh.visible=!!at
    if(!at)return
    mesh.position.copy(at)
    material.uniforms.open.value=open
    material.uniforms.petrified.value=stone
  }
}

// 幽魂长尾与追魂鬼火各用一个实例批次。鬼火携带亮芯与鬼面，夜行中的幽魂更暗且无碰撞体。
export function apparitions(group,fire) {
  const material=new T.ShaderMaterial({
    uniforms:{clock:{value:0}},transparent:true,depthWrite:false,
    defines:fire?{WISP:1}:{},
    vertexShader:`
      varying vec2 p;
      varying float shade,phase;
      void main(){
        p=position.xy*2.;
        shade=instanceMatrix[2].z;
        phase=float(gl_InstanceID)*2.4;
        vec4 center=modelViewMatrix*instanceMatrix[3];
        center.xy+=vec2(instanceMatrix[0].x,instanceMatrix[1].y)*position.xy;
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float shade,phase;
      uniform float clock;
      ${lineShader}
      void main() {
        float t=clock*4.2+phase;
        vec2 v=p;
        #ifdef WISP
          float h=v.y+.26;
          v.x+=smoothstep(.09,1.06,h)*(.24*sin(7.*h-t)+.099*cos(13.*h-t*1.24));
          float r=length(vec2(v.x,h*1.36));
          float flame=r-.37-.048*sin(10.*v.x+t+v.y*6.);
          float tails=abs(v.x)-.288+.23*h+.076*cos(h*8.+t+11.*v.x);
          flame=min(flame,max(tails,-h));
          float edge=1.-smoothstep(.13,.98,h);
          float mask=(.61*disc(flame,.027)+.39*exp(-7.*abs(flame)))*edge;
          float core=disc(r,.262);
          float eye=disc(length(vec2(abs(v.x)-.108,h-.132*abs(v.x))*vec2(.77,1.42)),.061);
          vec3 col=mix(vec3(.014,.48,.82),vec3(.095,1.,.55),disc(flame,-.058));
          col+=core*vec3(.94,1.,.78);
          col=mix(col,vec3(.039,.01,.138),eye);
          float halo=exp(-3.4*r);
          gl_FragColor=vec4(col,min(1.,mask+halo*.88)*shade);
        #else
          float h=.36-v.y;
          v.x+=smoothstep(.1,1.25,h)*(.24*sin(7.*h-t)+.13*cos(t+11.*h));
          float face=length(vec2(v.x,h*1.39));
          float skull=disc(face,.409);
          float eye=disc(length(vec2(abs(v.x)-.14,h+.24*abs(v.x)) * vec2(.98,1.79)),.084);
          float mouth=disc(length(vec2(v.x,(h-.172)*.78)),.084);
          float veil=abs(v.x)-.384-.146*sin(7.*h+phase)+.24*h;
          float ragged=h+.12*sin(17.*v.x+t);
          float ghost=disc(max(veil,.006-h),.025)*(1.-smoothstep(.32,1.28,ragged));
          vec3 col=mix(vec3(.069,.011,.19),vec3(.62,.39,.86),skull*(1.-mouth));
          col+=vec3(.93,.21,.15)*eye;
          gl_FragColor=vec4(col,min(1.,skull+ghost+.37*exp(-2.17*face))*shade);
        #endif
        gl_FragColor.a*=1.-smoothstep(.79,.997,max(abs(p.x),abs(p.y)));
        #include <colorspace_fragment>
      }`,
  })
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),material,fire?3:24)
  mesh.name=fire?'hauntWisps':'hauntProcession'
  mesh.renderOrder=4
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled=false
  group.add(mesh)
  const m=new T.Matrix4()
  return {
    start(t) {
      mesh.count=0
      mesh.visible=false
      material.uniforms.clock.value=t
    },
    place(x,y,z,w,h,alpha){
      m.makeScale(w,h,alpha).setPosition(x,y,z)
      mesh.setMatrixAt(mesh.count++,m)
      mesh.visible=true
      mesh.instanceMatrix.needsUpdate=true
    },
  }
}
