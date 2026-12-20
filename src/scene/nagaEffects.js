import * as T from 'three'
import { nagaTide } from './nagaTide.js'
import { nagaSkills } from './nagaSkills.js'
import { nagaBreath } from './nagaBreath.js'
import { nagaRitual } from './nagaRitual.js'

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

export function nagaEffects(root,head,reduced=false,seat=0) {
  const {mesh,beam}=rays(root)
  const skills=nagaSkills(root,beam,reduced)
  const tide=nagaTide(root,reduced)
  const breath=nagaBreath(root,beam,reduced)
  const ritual=nagaRitual(root,beam,reduced,seat)
  const mouth=new T.Vector3()
  return (state,time,pose)=>{
    const {lake:h,boss:b}=state
    const casting=b.action==='windup' || b.action==='pounce'
    const attack=!pose && state.status==='playing' && casting && h.move
    const clock=reduced?0:time
    mesh.count=0
    head.localToWorld(mouth.set(0,-.683,1.861))
    tide(state,clock,attack==='wave')
    breath(state,mouth,clock,attack==='breath' && !h.success)
    skills(state,clock,attack)
    ritual(state,time,pose,mouth)
    mesh.visible=mesh.count>0
    if(mesh.visible)mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
  }
}
