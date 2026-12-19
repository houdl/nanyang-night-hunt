import * as T from 'three'

const {sin, cos, max, PI} = Math
const capacity = 6, rays = 12, shards = 18
// 宽度、持续时间与轨迹随动作区分。坐标在触发瞬间固定，命中后不会追着目标跑。
const styles = {
  sand:    { color:0xffbe64, life:.72, scale:1.28, height:.18 },
  oil:     { color:0xc07cff, life:.52, scale:1.21, height:.21 },
  spell:   { color:0x79efe1, life:.35, scale:.72, height:.98 },
  bolt:    { color:0x69adff, life:.46, scale:1.45, height:.22 },
  cut:     { color:0xffac36, life:.39, scale:1, height:1.02 },
  strong:  { color:0xff9226, life:.55, scale:1.38, height:.98 },
  draw:    { color:0xffbe4c, life:.5, scale:.75, height:1.22 },
  hurt:    { color:0xff4629, life:.4, scale:.83, height:1.1 },
  shatter: { color:0x24ffd9, life:.73, scale:1.23, height:.67 },
  land:    { color:0x51ffb2, life:.6, scale:1.46, height:.14 },
  guard:   { color:0x78f4ff, life:.46, scale:1.05, height:1.12 },
  pickup:  { color:0x47ffbf, life:.59, scale:.69, height:.48 },
}

// 一个朝向镜头的亮芯和十一条放射火线。沿相机平面投射粒子速度，
// 不管玩家如何旋转镜头，光线头尾都顺着飞行方向。
function streaks() {
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false, blending:T.AdditiveBlending,
    vertexShader: `
      varying vec2 p;
      varying vec3 tint;
      varying float core;
      void main() {
        p = uv*2.-1.;
        tint = instanceColor;
        core = float(gl_InstanceID % ${rays} == 0);
        vec4 center = modelViewMatrix*instanceMatrix[3];
        vec2 axis = (mat3(modelViewMatrix)*instanceMatrix[1].xyz).xy;
        float len = max(length(axis),.00001);
        float width = length(instanceMatrix[0].xyz);
        vec2 right = vec2(axis.y,-axis.x)/len;
        if(core>.5){
          center.xy += p*width;
          center.z += .36;
        }else{
          center.xy += p.x*right*width+p.y*axis;
        }
        gl_Position = projectionMatrix*center;
      }`,
    fragmentShader: `
      varying vec2 p;
      varying vec3 tint;
      varying float core;
      void main(){
        vec2 d = abs(p);
        float hot, glow;
        if(core>.5) {
          float r = dot(d,d);
          float crossLight = exp(-46.*d.x-5.*d.y)+exp(-78.*d.y-3.*d.x);
          glow = .66*exp(-5.*r)+crossLight;
          hot = exp(-40.*r)+.62*crossLight;
        } else {
          float point = abs(p.y-.22);
          glow = (1.-d.y)*exp(-4.*d.x);
          hot = 1.-smoothstep(.02,.24+fwidth(d.x)*.5,d.x+.18*point);
          hot *= 1.-smoothstep(.23,1.,d.y);
        }
        gl_FragColor = vec4(tint*(1.46*glow+.98*hot)+vec3(.34*hot*max(tint.r,tint.g)),1.);
      }`,
  })
  return new T.InstancedMesh(new T.PlaneGeometry(), material, capacity*rays)
}

export function createImpacts(scene, reduced=false) {
  const glow=streaks()
  const flecks=new T.InstancedMesh(new T.OctahedronGeometry(),new T.MeshBasicMaterial({
    transparent:true, blending:T.AdditiveBlending, depthWrite:false,
  }),capacity*shards)
  const lamp=new T.PointLight(0xffffff,0,3.8,2)
  lamp.name='impactLight'
  glow.name='impactRays'
  flecks.name='impactShards'
  for (const mesh of [glow,flecks]) {
    mesh.count=0
    mesh.visible=false
    mesh.frustumCulled=false
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.setColorAt(0,new T.Color())
    mesh.instanceColor.setUsage(T.DynamicDrawUsage)
  }
  scene.add(flecks,glow,lamp)
  const effects=[]
  const dot=new T.Object3D(), tint=new T.Color(), direction=new T.Vector3(), up=new T.Vector3(0,1,0)

  function burst({x,y,z},kind,color=styles[kind].color) {
    const style=styles[kind]
    if(effects.length===capacity) effects.shift()
    effects.push({ x,z,kind,age:0,style,height:y ?? style.height,color:new T.Color(color) })
  }
  function add(mesh) {
    dot.updateMatrix()
    mesh.setMatrixAt(mesh.count,dot.matrix)
    mesh.setColorAt(mesh.count++,tint)
  }
  function update(dt) {
    glow.count=flecks.count=0
    lamp.intensity=0
    for(let n=effects.length-1;n>=0;n--){
      const fx=effects[n]
      const {x,z,color,style,kind,height}=fx
      const {life,scale}=style
      const t=fx.age+=dt/life
      if(t>=1) { effects.splice(n,1); continue }
      const fade=1-t
      const power=reduced ? 0 : 2.35*scale*fade**5
      if(power>lamp.intensity){
        lamp.position.set(x,height+.64,z+.34)
        lamp.color.copy(color)
        lamp.intensity=power
      }
      const rising=kind==='pickup'||kind==='shatter'
      const radius=scale*(reduced ? .34 : 1)
      if(!reduced && t<.59) {
        const flash=(1-t/.59)**2
        dot.position.set(x,height,z)
        dot.scale.setScalar(radius*(.65+.7*t))
        dot.quaternion.identity()
        tint.copy(color).multiplyScalar(flash)
        add(glow)
        for(let i=1;i<rays;i++){
          const a=i*2.4+x+z, speed=.71+.14*(i%5)
          const r=radius*speed*(.11+2.39*t)
          direction.set(sin(a),kind==='land' ? .18+.04*i : .27+sin(i*4)*.9,cos(a)).normalize()
          dot.position.set(x,height,z).addScaledVector(direction,r)
          dot.quaternion.setFromUnitVectors(up,direction)
          dot.scale.set(radius*.074*fade,radius*(.17+.065*(i%4))*fade,1)
          tint.copy(color).multiplyScalar(1.28*flash)
          add(glow)
        }
      }
      for(let i=0;i<(reduced ? 5 : shards);i++){
        const a=i*2.4+x-z
        const r=radius*(.46+.17*(i%7))*(1-fade**3)
        const y=height+radius*t*(.61+.59*(i%6)+(rising ? 1.35 : 0)-t*(rising ? 1.9 : 3.75))
        if(y<.025) continue
        const w=(.014+.008*(i%4))*fade*radius
        dot.position.set(x+sin(a)*r,y,z+cos(a)*r)
        dot.scale.set(w,w*(rising ? 2.3 : 3.8),w)
        dot.rotation.set(cos(a)*1.1+t*PI,a,-sin(a)*1.05+t*3)
        tint.copy(color).multiplyScalar(fade*(i%3 ? 1.13 : .66))
        add(flecks)
      }
    }
    for(const mesh of [glow,flecks]){
      mesh.visible=mesh.count>0
      if(!mesh.visible) continue
      mesh.instanceMatrix.needsUpdate=mesh.instanceColor.needsUpdate=true
    }
  }
  return {burst,update,reset(){effects.length=0;update(0)}}
}
