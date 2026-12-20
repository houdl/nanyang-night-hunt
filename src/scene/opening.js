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

export function openingCamera(camera, target, t, pose, reduced=false, duo=false, twin, boss) {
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
  } else if(twin) {
    // 双鬼共用一次落地。窄屏需退到剑客背后，先抬高机位以免被前景遮住。
    const pull=smoothstep(t,5,INTRO.end)
    // 追击时小鬼从巷口侧面出现，主镜头需对准两位首领之间，而非巷道中央。
    const x=boss ? (boss.x+twin.x)/2 : 0
    const z=boss ? (boss.z+twin.z)/2 : twin.z
    const reach=Math.max(3.74,(Math.abs(twin.x-x)+1.22)/(.42*camera.aspect))
    const lift=Math.max(0,reach-5)*.67
    const jolt=reduced ? 0 : Math.max(0,1-Math.abs(t-INTRO.landing-.1)*6)
    eye.set(x+.42*(1-pose.descent),1.18+lift+.74*pose.altitude+jolt*.056*sin(t*67),z+reach)
    eye.lerp(camera.position,pull)
    eye.y+=sin(PI*pull)*1.71
    look.set(x,1.03+pose.altitude,z).lerp(target,pull)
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

// 按经过的秒数衰减，不同刷新率的 Mac 上拖尾寿命一致。
// 取样来自握柄和刃尖两根挂点，UV 横向描述刀锋，纵向由时间确定。
function swordTrail(team, reduced) {
  const count=36
  const geometry=new T.BufferGeometry()
  const points=new T.BufferAttribute(new Float32Array(count*6),3).setUsage(T.DynamicDrawUsage)
  const stamps=new T.BufferAttribute(new Float32Array(count*2),1).setUsage(T.DynamicDrawUsage)
  const indices=[]
  for(let i=2;i<count*2;i+=2) indices.push(i-2,i-1,i,i,i-1,i+1)
  geometry.setIndex(indices)
  geometry.setAttribute('position',points)
  geometry.setAttribute('stamp',stamps)
  const surface=new T.ShaderMaterial({
    transparent:true, blending:T.AdditiveBlending, side:T.DoubleSide, depthWrite:false,
    uniforms:{now:{value:0},life:{value:reduced ? .087 : .22},force:{value:1}},
    vertexShader:`
      attribute float stamp;
      uniform float now, life;
      varying float age, blade;
      void main(){
        age = max(0., (now-stamp)/life);
        blade = float(gl_VertexID % 2);
        gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float force;
      varying float age, blade;
      void main() {
        float tail = 1.-smoothstep(.015,1.,age);
        float d = abs(blade-.81+.12*age);
        float width = .032+fwidth(blade)*.42;
        float edge = 1.-smoothstep(.0,width,d);
        float inner = 1.-smoothstep(.0,width*.75,abs(blade-.56+.22*age));
        float body = exp(-d*(5.+6.*age));
        float silk = smoothstep(.04,.74,blade)*smoothstep(.05,.4,tail);
        vec3 light = vec3(1.,.43,.044) * (.65*body+.21*silk+.36*inner);
        light += vec3(1.,.89,.53) * (edge+.19*body);
        gl_FragColor = vec4(light*force,tail*(1.-smoothstep(.89,1.,blade)));
      }`,
  })
  surface.forceSinglePass=true
  const mesh=new T.Mesh(geometry,surface)
  mesh.frustumCulled=false
  const tip=new T.Vector3(), base=new T.Vector3()
  let last=-Infinity
  function update(time,active,strong) {
    if(active) {
      team.bladeTip.getWorldPosition(tip)
      team.bladeBase.getWorldPosition(base)
      tip.lerp(base,strong ? -.65 : -.33)
      const newStroke=time-last>.12 || time<last
      if(!newStroke){
        points.array.copyWithin(6,0,-6)
        stamps.array.copyWithin(2,0,-2)
      }
      for(let i=0;i<(newStroke ? count : 1);i++){
        points.setXYZ(2*i,base.x,base.y,base.z)
        points.setXYZ(2*i+1,tip.x,tip.y,tip.z)
        stamps.setX(2*i,time)
        stamps.setX(2*i+1,time)
      }
      points.needsUpdate=stamps.needsUpdate=true
      surface.uniforms.force.value=reduced ? .51 : strong ? 1.42 : 1
      last=time
    }
    surface.uniforms.now.value=time
    mesh.visible=time>=last && time-last<surface.uniforms.life.value
  }
  return {mesh,update,reset(){last=-Infinity;mesh.visible=false}}
}

// 同一批实例绘制沿螺旋聚拢的萤火。
function embers() {
  const count=115
  const geometry=new T.PlaneGeometry(.18,.18)
  const mesh=new T.InstancedMesh(geometry,new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 coord;
      varying vec3 tint;
      void main(){
        coord = uv*2.-1.;
        tint = instanceColor;
        vec4 center = modelViewMatrix * instanceMatrix[3];
        // 面片始终面向镜头，局部的旋转和缩放保留萤火的摆动。
        center.xy += mat2(instanceMatrix)*position.xy;
        gl_Position = projectionMatrix*center;
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying vec3 tint;
      void main(){
        vec2 p = abs(coord);
        float d = p.x+p.y;
        float spark = 1.-smoothstep(.11,.22+fwidth(d)*.4,d);
        float halo = .54*exp(-5.6*dot(p,p));
        gl_FragColor = vec4(tint*(spark+halo)+vec3(.43*spark),1.);
      }`,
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
      dot.scale.set(size,size*1.82,size)
      dot.rotation.z=sin(a)*.5
      dot.updateMatrix()
      mesh.setMatrixAt(i,dot.matrix)
    }
    mesh.instanceMatrix.needsUpdate=true
  }
  return { mesh,update }
}

export function enchantments(scene,team,partner,reduced,enemies,alley) {
  const auras=[]
  function aura(key,multi){
    const sigil=seal(multi ? 4.86 : 6.8,0xffffff)
    const flash=seal(multi ? 5.1 : 7.8,0xffffff)
    const motes=embers()
    sigil.name=key+'Sigil'
    flash.name=key+'Flash'
    scene.add(sigil,flash,motes.mesh)
    return {sigil,flash,motes}
  }
  const trail=team && swordTrail(team,reduced)
  const partnerTrail=partner && swordTrail(partner,reduced)
  const light=new T.PointLight(0x7affcb,0,6,2)
  scene.add(light)
  if (trail) {
    trail.mesh.name='swordTrail'
    scene.add(trail.mesh)
  }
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
    reset() {
      breakTime=-Infinity
      if(trail)trail.reset()
      if(partnerTrail)partnerTrail.reset()
      light.intensity=0
      for(const {sigil,flash,motes} of auras) sigil.visible=flash.visible=motes.mesh.visible=false
    },
    update(state,time,intro,pose) {
      const {player:p,shades,partner:ally}=state
      const hit=time-breakTime
      const landing=pose ? time-INTRO.landing : -1
      const impact=landing>=0 && landing<.83 ? landing : hit
      const pulse=(1-smoothstep(impact,0,.83))*(reduced ? .5 : 1)
      const slash=(trail && p.hp || partnerTrail && ally?.hp) && pose && pose.draw>.285 && pose.draw<.65
      function sweep(ribbon,actor) {
        const slashAction = actor.action==='attack' || actor.action==='counter'
        const movingBlade = actor.action==='dash' || (slashAction && actor.progress>.16 && actor.progress<.69)
        const strong = !intro && (actor.action==='counter' || actor.action==='dash' || actor.combo===3)
        ribbon.update(time,actor.hp>0 && (slash || (!intro && movingBlade)),strong)
      }
      if (trail) sweep(trail,p)
      if (partnerTrail) {
        if (!ally) partnerTrail.reset()
        else sweep(partnerTrail,ally)
      }
      let power=0, sourceX=0, sourceZ=0
      const multi=enemies.length>1
      for(let i=0;i<enemies.length;i++){
        const enemy=enemies[i]
        const {key,tint}=enemy.style
        const {sigil,flash,motes}=auras[i]??=aura(key,multi)
        const b=state[key]
        if(!b){
          sigil.visible=flash.visible=motes.mesh.visible=false
          continue
        }
        const escape=b.hp>0 && b.action==='escape'
        const magic=pose ? pose.omen*(enemy.oil ? .58 : 1) : escape ? .49+.49*b.progress :
          shades.length ? .46 : b.action==='stunned' ? .39 : 0
        sigil.visible=magic>0
        sigil.position.set(b.x,.021,b.z)
        sigil.material.uniforms.tint.value.setHex(escape ? 0x53ffe5 : multi ? tint : alley ? 0xc054ef : 0x50ffcd)
        sigil.rotation.z=reduced ? 0 : escape ? -b.progress*3.6 : -time*.24
        sigil.material.uniforms.strength.value=magic*(.94+.11*sin(time*6))
        sigil.scale.setScalar(.72+.27*magic)
        // 每个落地点各自闪光，三影破阵只在最后击破的玩家身边触发一次。
        const strength=intro || key==='boss' ? pulse : 0
        flash.visible=strength>0
        if(flash.visible) {
          flash.material.uniforms.tint.value.setHex(multi ? tint : 0xffbd4f)
          flash.position.set(intro ? b.x : x,.048,intro ? b.z : z)
          flash.rotation.z=reduced ? 0 : impact*1.4
          flash.material.uniforms.strength.value=strength*1.5
          flash.scale.setScalar(reduced ? .77 : .15+1.35*(1-strength**4))
        }
        motes.mesh.position.set(b.x,0,b.z)
        motes.update(time,reduced ? 0 : magic+strength*.67)
        sourceX+=magic*b.x
        sourceZ+=magic*b.z
        power+=magic
      }
      if(!multi && auras[1])auras[1].sigil.visible=auras[1].flash.visible=auras[1].motes.mesh.visible=false
      const bright=slash||hit<.65
      light.color.setHex(bright ? 0xffbb55 : alley ? 0xbd66ff : 0x4affa7)
      if (slash) light.position.set(partnerTrail && ally?.hp ? trail && p.hp ? (p.x+ally.x)*.5 : ally.x : p.x,1.7,p.z-1)
      else if (bright) light.position.set(x,1.7,z-1)
      else if(power>0)light.position.set(sourceX/power,1.7,sourceZ/power+1.2)
      light.intensity=Math.min(1,power)*2.9+(reduced ? 0 : pulse*5.2)+(slash?1.65:0)
    },
  }
}
