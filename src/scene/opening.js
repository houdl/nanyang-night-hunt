import * as T from 'three'

const {sin, cos, PI} = Math
const {lerp, smoothstep, clamp} = T.MathUtils

// 三个镜头与战斗镜头共用一套世界坐标和角色，时间单位为秒。
export const INTRO = {
  sword: 1.92, slash: 2.55, arrival: 3.42, landing: 4.02,
  split: 5.18, end: 6.65,
}

export function openingPose(time) {
  const draw = clamp((time-INTRO.sword)/1.5,0,1)
  const descent = clamp((time-INTRO.arrival)/1.5,0,1)
  const fall = Math.min(1,descent/.4)
  return {
    draw, descent,
    altitude: 3.9*(1-fall*fall),
    split: smoothstep(time,INTRO.split,6.12),
    omen: smoothstep(time,.88,3.55)*(1-.74*smoothstep(time,5.5,INTRO.end)),
  }
}

export function openingCamera(camera, target, t, pose, reduced=false, duo=false) {
  const narrow = camera.aspect < .9
  const space = narrow ? 1.36 : 1
  const eye = new T.Vector3(), look = new T.Vector3()
  if (duo && t<INTRO.arrival) {
    // 同框容纳两人和右侧挥开的剑刃，竖屏按较窄的水平视场后退。
    const wide = Math.max(4.42, 2.73 / (.42*camera.aspect))
    if (t<INTRO.sword) {
      const f=t/INTRO.sword
      // 横屏将双人构图移至右侧，给左边的关卡题字留出空间。
      const focus=narrow ? 0 : -1.64
      eye.set(focus-.65+.61*f,1.6+.39*f,4+wide+.48+.86*(1-f))
      look.set(focus,1.18,3)
    } else {
      const angle=lerp(.32,-.14,pose.draw)
      const reach=wide+.58-.51*sin(PI*pose.draw)
      eye.set(sin(angle)*reach,1.47-.49*pose.draw,4-cos(angle)*reach)
      look.set(.15,1.16,4)
    }
  } else if(t<INTRO.sword) {
    const f = t/INTRO.sword
    eye.set(-1.65+f*.92,1.29+.23*f,4+space*(4.08-.8*f))
    look.set(narrow ? .96-.62*f : -1.45,narrow ? 1.1 : 1.4,-.3)
  } else if(t<INTRO.arrival) {
    const angle = lerp(.81,-.14,pose.draw)
    const reach = (3.46-.36*sin(PI*pose.draw))*space
    eye.set(sin(angle)*reach,1.23-.45*pose.draw,4-cos(angle)*reach)
    look.set(0,1.16,4)
  } else {
    const pull = smoothstep(t,5,INTRO.end)
    const x = 1.37 - 1.28*smoothstep(t,INTRO.arrival,5.25)
    const jolt = reduced ? 0 : Math.max(0,1-Math.abs(t-INTRO.landing-.1)*6)
    eye.set(x,1.17-.34*pose.descent + jolt*.061*sin(t*67),-3+3.49*space)
    // 后退时提前抬升，避免穿过剑客背部。
    eye.lerp(camera.position,pull)
    eye.y += sin(PI*pull)*1.8
    eye.x += sin(PI*pull)*1.5
    look.set(narrow ? 0 : .69*smoothstep(t,3.86,4.44),1.05+.56*pose.altitude,-3)
    look.lerp(target,pull)
  }
  camera.position.copy(eye)
  camera.lookAt(look)
}

// 通过极坐标绘制层叠的花瓣、金线和菱纹，远近缩放都不需要外部贴图。
function seal(size, color) {
  const mat=new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    uniforms:{tint:{value:new T.Color(color)},strength:{value:0}},
    vertexShader:`
      varying vec2 coord;
      void main(){
        coord=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 coord;
      uniform vec3 tint;
      uniform float strength;
      float line(float d) {
        return 1.-smoothstep(.002,.005+fwidth(d)*.55,abs(d));
      }
      void main(){
        float r=length(coord);
        if(r>1.) discard;
        float a=atan(coord.y,coord.x);
        float sector=abs(fract(a*1.90986+.5)-.5);
        float rim=abs(r-.79);
        float band=line(r-.72)+line(r-.87)+line(r-.89);
        float weave=line(rim+sector*.24-.06);
        float flower=line(r-.43-.21*cos(8.*a))+line(r-.46-.20*cos(8.*a));
        float star=line(abs(r-.58)+sector*.86-.33);
        float glow=.21*exp(-rim*11.)+.18*(1.-r);
        float power=(.72*band+.55*weave+.54*flower+.62*star+glow)*strength;
        gl_FragColor=vec4(tint*1.24,power);
      }`,
  })
  const mesh=new T.Mesh(new T.PlaneGeometry(size,size),mat)
  mesh.rotation.x=-PI/2
  return mesh
}

// 取真实手部挂点，沿刀身与剑尖的扫掠路径绘制金色剑光。
function swordTrail(team) {
  const count=18
  const geometry=new T.BufferGeometry()
  const points=new T.BufferAttribute(new Float32Array(count*6),3)
  const colors=[], indices=[]
  for(let i=0;i<count;i++) {
    const hot=(1-i/count)**2
    colors.push(.32*hot,.072*hot,.005*hot,hot,hot*.71,hot*.15)
    const j=i*2
    if(i>0) indices.push(j-2,j-1,j,j,j-1,j+1)
  }
  geometry.setIndex(indices)
  geometry.setAttribute('position',points)
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  const surface=new T.MeshBasicMaterial({
    vertexColors:true,transparent:true,blending:T.AdditiveBlending,side:T.DoubleSide,depthWrite:false,
  })
  const mesh=new T.Mesh(geometry,surface)
  mesh.frustumCulled=false
  const tip=new T.Vector3(), base=new T.Vector3()
  let last=-Infinity
  function update(time,active) {
    if(active) {
      team.bladeTip.getWorldPosition(tip)
      team.bladeBase.getWorldPosition(base)
      tip.lerp(base,-.42)
      if(time-last>.19 || time<last) {
        for(let i=0;i<count;i++){
          points.setXYZ(2*i,base.x,base.y,base.z)
          points.setXYZ(2*i+1,tip.x,tip.y,tip.z)
        }
      } else {
        points.array.copyWithin(6,0,-6)
        points.setXYZ(0,base.x,base.y,base.z)
        points.setXYZ(1,tip.x,tip.y,tip.z)
      }
      points.needsUpdate=true
      last=time
    }
    mesh.visible=time>=last && time-last<.15
    surface.opacity=1-smoothstep(time-last,0,.15)
  }
  return {mesh,update,reset(){last=-Infinity}}
}

// 同一批实例绘制沿螺旋聚拢的萤火。
function embers() {
  const count=115
  const geometry=new T.OctahedronGeometry(.032)
  const mesh=new T.InstancedMesh(geometry,new T.MeshBasicMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
  }),count)
  mesh.frustumCulled=false
  const dot=new T.Object3D()
  const gold=new T.Color(0xffba48), green=new T.Color(0x57ffe4)
  for(let i=0;i<count;i++)mesh.setColorAt(i,i%4===0 ? gold : green)
  function update(time,force) {
    mesh.visible=force>0
    if(!mesh.visible)return
    for(let i=0;i<count;i++) {
      const k=(i*.618+time*(.4+.06*(i%5)))%1
      const a=2.4*i+time*(1+i%3)*.55
      const r=(.55+(i%9)*.27)*(1-k*.62)
      dot.position.set(sin(a)*r,k*(1.36+i%5*.38),cos(a)*r)
      const size=force*sin(k*PI)*(.43+.29*(i%4))
      dot.scale.set(size,size*2.45,size)
      dot.rotation.z=sin(a)*.5
      dot.updateMatrix()
      mesh.setMatrixAt(i,dot.matrix)
    }
    mesh.instanceMatrix.needsUpdate=true
  }
  return { mesh,update }
}

export function enchantments(scene,team,partner) {
  const sigil=seal(6.8,0x50ffcd)
  const flash=seal(7.8,0xffbd4f)
  const motes=embers()
  const trail=swordTrail(team)
  const partnerTrail=partner && swordTrail(partner)
  const light=new T.PointLight(0x7affcb,0,6,2)
  scene.add(sigil,flash,motes.mesh,trail.mesh,light)
  if (partnerTrail) {
    partnerTrail.mesh.name='partnerTrail'
    scene.add(partnerTrail.mesh)
  }
  let breakTime=-Infinity, x=0,z=0
  return {
    breakAt(p,time) {
      breakTime=time
      x=p.x
      z=p.z
    },
    reset() { breakTime=-Infinity;trail.reset();partnerTrail?.reset() },
    update(state,time,intro,pose) {
      const {player:p,boss:b,shades,partner:ally}=state
      const magic=pose ? pose.omen : (shades.length ? .46 : b.action==='stunned' ? .39 : 0)
      const hit=time-breakTime
      const landing=pose ? time-INTRO.landing : -1
      const impact=landing>=0 && landing<.83 ? landing : hit
      const pulse=1-smoothstep(impact,0,.83)
      const slash=pose && pose.draw>.22 && pose.draw<.65
      const movingBlade = actor => slash || (!intro && ['attack','counter','dash'].includes(actor.action) && actor.progress<.8)
      trail.update(time,movingBlade(p))
      if (partnerTrail) {
        if (!ally) partnerTrail.reset()
        partnerTrail.update(time,ally && movingBlade(ally))
      }
      sigil.visible=magic>0
      sigil.position.set(b.x,.021,b.z)
      sigil.rotation.z=-time*.24
      sigil.material.uniforms.strength.value=magic*(.94+.11*sin(time*6))
      sigil.scale.setScalar(.72+.27*magic)
      flash.visible=pulse>0
      if(flash.visible) {
        flash.position.set(intro ? b.x : x,.048,intro ? b.z : z)
        flash.rotation.z=impact*1.4
        flash.material.uniforms.strength.value=pulse*1.5
        flash.scale.setScalar(.15+1.35*(1-pulse**4))
      }
      motes.mesh.position.set(b.x,0,b.z)
      motes.update(time,magic+pulse*.67)
      const bright=slash||hit<.65
      light.color.setHex(bright?0xffbb55:0x4affa7)
      if (slash) light.position.set(ally ? (p.x+ally.x)*.5 : p.x,1.7,p.z-1)
      else if (bright) light.position.set(x,1.7,z-1)
      else light.position.set(b.x,1.7,b.z+1.2)
      light.intensity=magic*3.5+pulse*6+(slash?3:0)
    },
  }
}
