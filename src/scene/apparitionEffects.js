import * as T from 'three'
import { ARENA_RADIUS } from '../game/combat.ts'

// 援军和终章共用的光效。保持独立，避免施放血咒或潮息时引入整套龙招。
// 沿视线推算猎人从脚踝到头顶的胶囊轮廓。只切掉挡在身前的部分，
// 两人叠站时取两道轮廓的并集。内部完全透明，边缘用抗锯齿采样渐隐。
export function revealHunters(actor) {
  const hunters=[new T.Vector3(),new T.Vector3()]
  // 时间、蓄力、狂暴和退场进度共用一组参数。脱落边缘沿分节脊椎后退。
  const pulse=new T.Vector4()
  actor.traverse(mesh=>{
    const mat=mesh.material
    if(!mat || mat.transparent)return
    mat.alphaToCoverage=true
    mat.onBeforeCompile=shader=>{
      shader.uniforms.hunters={value:hunters}
      shader.uniforms.nagaPulse={value:pulse}
      shader.vertexShader=`
        varying vec3 nagaPoint;
        varying vec4 nagaCoord;
      `+shader.vertexShader.replace(
        '#include <project_vertex>',`
        #include <project_vertex>
        nagaPoint=mvPosition.xyz;
        nagaCoord=vec4(position,0.);
        #ifdef USE_INSTANCING
          nagaCoord.w=float(gl_InstanceID);
        #endif
      `)
      shader.fragmentShader=`
        varying vec3 nagaPoint;
        varying vec4 nagaCoord;
        uniform vec4 nagaPulse;
        uniform vec3 hunters[2];
        float hunterMask(vec3 actor,vec3 ray,float depth){
          if(actor.y<0.)return 1.;
          vec3 foot=(viewMatrix*vec4(actor,1.)).xyz;
          vec3 axis=viewMatrix[1].xyz*1.94;
          vec3 a=foot-dot(foot,ray)*ray;
          vec3 d=axis-dot(axis,ray)*ray;
          float along=clamp(-dot(a,d)/max(dot(d,d),.00001),0.,1.);
          float front=dot(foot+axis*along,ray)-depth;
          float mask=smoothstep(.53,.99,length(a+d*along));
          return mix(1.,mask,smoothstep(-.16,.21,front));
        }
      `+shader.fragmentShader.replace('#include <clipping_planes_fragment>',`
        #include <clipping_planes_fragment>
        vec3 toward=normalize(nagaPoint);
        float depthN=length(nagaPoint);
        float coverage=min(hunterMask(hunters[0],toward,depthN),hunterMask(hunters[1],toward,depthN));
        if(coverage<.04)discard;
      `).replace('#include <opaque_fragment>',`
        float energy=nagaPulse.y;
        float rage=nagaPulse.z;
        float fragmentAge=nagaPulse.w;
        #ifdef STANDARD
          vec3 scaleLight=mix(vec3(.04,.72,.71),vec3(1.,.144,.018),rage);
          float edge=pow(1.-abs(dot(normal,toward)),2.);
          float wave=.5+.5*cos(nagaCoord.w*.586+nagaCoord.z*1.17-nagaPulse.x*3.28);
          float flow=wave*wave*wave*wave;
          float hue=smoothstep(.04,.64,diffuseColor.g-diffuseColor.r*.83);
          float glint=smoothstep(.09,.46,diffuseColor.r-diffuseColor.b);
          outgoingLight=mix(outgoingLight,outgoingLight*vec3(1.12,.235,.125)+vec3(.47,.037,.006),
            rage*clamp(.09+.93*hue,.0,1.));
          outgoingLight+=scaleLight*(edge*.116+flow*hue*(.109+.19*energy)+hue*rage*.34);
          outgoingLight+=vec3(1.,.54,.09)*glint*(.064+.15*energy+.26*flow);
          outgoingLight+=vec3(1.,.146,.017)*rage*.36*edge;
        #endif
        if(fragmentAge>0.){
          vec3 cell=floor(nagaCoord.xyz*4.45);
          float grain=fract(sin(dot(cell,vec3(12.4,41.2,27.8)))*91.);
          float remaining=.154+.085*clamp(nagaCoord.y,-.77,1.95)+.44*grain+nagaCoord.w*.0035-fragmentAge;
          if(remaining<.0)discard;
          outgoingLight+=vec3(1.,.48,.043)*(.046+1.26*exp(-remaining*12.));
        }
        #include <opaque_fragment>
        gl_FragColor.a*=coverage;
      `)
    }
  })
  return (state,pose,t,roar,rage,dissolve)=>{
    pulse.set(t,roar,rage,dissolve)
    const set=(v,p)=>p?.hp && !pose ? v.set(p.x,.18,p.z) : v.set(0,-1000,0)
    set(hunters[0],state.player)
    set(hunters[1],state.partner)
  }
}

// 一个实例批次承载预警蓄力、火焰、闪电、旋涡和合击光束。
// 光芯以世界空间线段为中心向视平面展开，让竖直、横向与斜向的光线宽度一致。
export function rays(group,capacity=384) {
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,side:T.DoubleSide,
    vertexShader:`
      varying vec2 v;
      varying vec3 tint;
      void main(){
        vec4 mid=modelViewMatrix*instanceMatrix[3];
        vec3 delta=mat3(modelViewMatrix)*instanceMatrix[1].xyz;
        float width=length(instanceMatrix[0].xyz);
        vec2 axis=delta.xy/max(.0001,length(delta.xy));
        vec2 side=vec2(axis.y,-axis.x);
        mid.xyz+=delta*position.y;
        mid.xy+=width*(side*position.x+axis*position.y*.37);
        v=position.xy*2.;
        tint=instanceColor;
        gl_Position=projectionMatrix*mid;
      }`,
    fragmentShader:`
      varying vec2 v;
      varying vec3 tint;
      void main(){
        float d=abs(v.x);
        float hot=exp(-12.*d);
        float flame=exp(-4.*d)*(1.-smoothstep(.71,1.,d));
        gl_FragColor=vec4(tint*(hot+flame)+.87*hot*max(tint.x,tint.y),1.-smoothstep(.72,1.,abs(v.y)));
      }`,
  }),capacity)
  mesh.material.forceSinglePass=true
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  mesh.frustumCulled=false
  mesh.renderOrder=3
  mesh.name='nagaRays'
  group.add(mesh)
  const m=new T.Matrix4(),color=new T.Color()
  function beam(a,b,w,tint,power) {
    if(mesh.count>=mesh.instanceMatrix.count)return
    m.makeScale(w,1,1)
    m.elements[4]=b.x-a.x
    m.elements[5]=b.y-a.y
    m.elements[6]=b.z-a.z
    m.setPosition((a.x+b.x)*.5,(a.y+b.y)*.5,(a.z+b.z)*.5)
    mesh.setMatrixAt(mesh.count,m)
    mesh.setColorAt(mesh.count++,color.setHex(tint).multiplyScalar(power))
  }
  return {mesh,beam}
}

// 发光的火种和终结技命中点都跟随关节，不依赖单一机位或屏幕后处理。
export function flare(root,name) {
  const uniforms={tint:{value:new T.Color()},power:{value:1},radius:{value:1},clock:{value:0}}
  const mesh=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,uniforms,
    vertexShader:`
      uniform float radius;
      varying vec2 p;
      void main(){
        p=position.xy;
        vec4 center=modelViewMatrix*vec4(0.,0.,0.,1.);
        center.xy+=radius*p;
        gl_Position=projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 p;
      uniform vec3 tint;
      uniform float power,clock;
      void main(){
        float r=length(p);
        float a=atan(p.y,p.x);
        float w=.19+.012*sin(a*5.+clock*8.)+.008*sin(a*8.-clock*5.);
        float spark=exp(-abs(r-w)*93.);
        float core=1.-smoothstep(.048,w,r);
        float flare=exp(-abs(p.y)*87.-abs(p.x)*3.7);
        float corona=exp(-r*4.4)*(.88+.26*pow(abs(cos(a*7.+clock)),4.));
        gl_FragColor=vec4(tint*(spark*.58+corona*1.68+flare)+vec3(core),power*(1.-smoothstep(.74,1.,r)));
      }`,
  }))
  mesh.name=name
  mesh.frustumCulled=false
  mesh.renderOrder=4
  mesh.visible=false
  root.add(mesh)
  return (point,radius,power,tint,t)=>{
    mesh.visible=power>.005
    if(!mesh.visible)return
    mesh.position.copy(point)
    uniforms.radius.value=radius
    uniforms.tint.value.setHex(tint)
    uniforms.power.value=power
    uniforms.clock.value=t
  }
}

// 纹样用局部米制坐标绘制，场边裁切始终使用世界坐标。低机位下远端细线按像素宽度抗锯齿。
export function groundMark(root,name,size,uniforms,fragment) {
  const mesh=new T.Mesh(new T.PlaneGeometry(size,size).rotateX(-Math.PI/2),new T.ShaderMaterial({
    uniforms,transparent:true,depthWrite:false,
    vertexShader:`
      varying vec2 p,world;
      void main(){
        p=position.xz;
        world=(modelMatrix*vec4(position,1.)).xz;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p,world;
      const float arena=${ARENA_RADIUS.toFixed(2)};
      float line(float d,float w){
        float aa=max(.004,.6*fwidth(d));
        return 1.-smoothstep(w-aa,w+aa,abs(d));
      }
    `+fragment,
  }))
  mesh.name=name
  mesh.visible=false
  mesh.position.y=.079
  mesh.renderOrder=1
  root.add(mesh)
  return mesh
}
