import * as T from 'three'
import { pulse } from './petMotion.js'

const {sin,cos}=Math
const ink=0x361e52, plum=0x6b4392, lilac=0xd3a3ff, silk=0xfff1d1
const jade=0x48d9b2, mint=0xa1ffde, gold=0xffb539, moon=0xffed8b

// 胸口为原点，面朝 +Z。跟随、悬停和缩放由外层灵宠控制器处理。
export function createMoonMoth() {
  const model=new T.Group()
  model.name='moonMoth'
  const velvet=new T.MeshStandardMaterial({
    vertexColors:true,flatShading:true,roughness:.81,side:T.DoubleSide,
  })
  const solids=[new T.OctahedronGeometry(),new T.IcosahedronGeometry(),new T.IcosahedronGeometry(1,1)]
  const positions=[],colors=[],color=new T.Color()
  function vertex(tint,x,y,z){
    positions.push(x,y,z)
    color.setHex(tint)
    colors.push(color.r,color.g,color.b)
  }
  function ball(tint,x,y,z,w,h,d,level=1,roll=0){
    const v=solids[level].attributes.position,c=cos(roll),s=sin(roll)
    for(let i=0;i<v.count;i++){
      const a=v.getX(i)*w,b=v.getY(i)*h
      vertex(tint,x+c*a-s*b,y+s*a+c*b,z+v.getZ(i)*d)
    }
  }
  function mesh(name,material=velvet){
    const geometry=new T.BufferGeometry()
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3))
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
    geometry.computeVertexNormals()
    positions.length=colors.length=0
    const part=new T.Mesh(geometry,material)
    part.name=name
    return part
  }
  function strip(a,b,tint){
    for(let i=0;i<a.length;i++){
      const j=(i+1)%a.length
      const c=Array.isArray(tint)?tint[i]:tint
      for(const v of [a[i],a[j],b[j],b[j],b[i],a[i]]) vertex(c,...v)
    }
  }

  // 腹部逐节收窄，披肩和小爪在正面，背部保留一枚菱形月石。
  ball(ink,0,-.037,0,.152,.183,.166,2)
  ball(plum,0,-.133,-.165,.136,.119,.156)
  ball(gold,0,-.169,-.234,.112,.088,.131)
  ball(ink,0,-.206,-.316,.092,.081,.127)
  ball(mint,0,-.104,-.277,.058,.076,.054,0)
  ball(jade,0,-.03,.163,.067,.097,.034,0)
  for(const s of [-1,1]){
    ball(silk,s*.122,-.026,.06,.105,.08,.121,1,-s*.44)
    ball(0xffc98c,s*.077,-.126,.123,.039,.058,.036,1,-s*.35)
  }
  const body=mesh('mothBody')
  model.add(body)

  ball(silk,0,0,0,.199,.181,.184,2)
  // 贴着圆额弯曲的月牙，月角向上。
  const crescent=(i,r)=>{
    const a=Math.PI*(i/8-.5),x=.048*sin(a),y=.119-r*cos(a)
    return [x,y,.168-.62*(y-.092)-.13*Math.abs(x)]
  }
  for(let i=0;i<8;i++){
    const a=crescent(i,.052),b=crescent(i+1,.052),c=crescent(i+1,.028),d=crescent(i,.028)
    if(i!==7) for(const p of [a,b,c]) vertex(gold,...p)
    if(i!==0) for(const p of [a,c,d]) vertex(gold,...p)
  }
  for(const s of [-1,1]){
    ball(ink,s*.012,-.064,.171,.016,.007,.007,0,s*.35)
    ball(0xea8c8a,s*.124,-.042,.125,.036,.02,.025)
    ball(0x271934,s*.083,.006,.156,.05,.068,.032,2)
    ball(0xa95d44,s*.086,-.024,.18,.03,.022,.009)
    ball(0xffffff,s*.083-.009,.031,.184,.016,.018,.011)
    ball(mint,s*.126,.121,-.04,.059,.099,.066,1,-s*.63)
    // 上翘的触须从绒毛中伸出，顶端的触角灯与前额月标分开着色。
    let last
    for(let i=0;i<=5;i++){
      const t=i/5,x=s*(.079+.058*t+.124*t*t),y=.116+.39*t-.168*t*t,z=.064+.028*t
      const r=.014-.005*t
      const ring=[[x+r,y-r,z],[x,y,z+r],[x-r,y+r,z],[x,y,z-r]]
      if(last) strip(last,ring,i<4 ? ink : gold)
      last=ring
    }
  }
  const head=mesh('mothHead')
  head.position.set(0,.119,.133)
  body.add(head)
  for(const s of [-1,1]){
    ball(moon,s*.261,.338,.092,.04,.049,.041,1,-s*.64)
    ball(silk,s*.261,.338,.092,.012,.073,.014,0)
    ball(silk,s*.261,.338,.092,.064,.012,.014,0)
  }
  const lights=mesh('mothLights',new T.MeshStandardMaterial({
    vertexColors:true,flatShading:true,emissive:0xffd25f,
  }))
  head.add(lights)
  solids.forEach(solid=>solid.dispose())

  // 从翅缘向眼纹逐圈收拢。翅膜两面微微隆起，正面看营地、背面看战斗都能看到金色眼纹。
  function lobe(points,cx,cy,z,r,angle,tints){
    for(const side of [-1,1]){
      const ring=(scale,depth)=>points.map(([x,y])=>[cx+(x-cx)*scale,cy+(y-cy)*scale,z+side*depth])
      const circle=(radius,depth)=>points.map((_,i)=>{
        const a=angle-i*Math.PI*2/points.length
        return [cx+radius*cos(a),cy+radius*sin(a),z+side*depth]
      })
      const border=ring(.86,.018), outer=circle(r,.044), iris=circle(r*.79,.048)
      const pupil=circle(r*.48,.053)
      strip(ring(1,0),border,ink)
      strip(border,outer,tints)
      strip(outer,iris,plum)
      strip(iris,pupil,gold)
      for(let i=0;i<points.length;i++){
        for(const v of [pupil[i],pupil[(i+1)%points.length],[cx,cy,z+side*.058]]) vertex(ink,...v)
      }
      ball(moon,cx,cy,z+side*.058,r*.19,r*.35,.009,0)
    }
  }
  lobe([[.015,.014],[.125,.205],[.351,.404],[.6,.515],[.788,.551],
    [.812,.412],[.757,.195],[.664,.046],[.554,.02],[.457,-.045],[.235,-.064],[.092,-.047]],
    .473,.202,0,.142,3.17,[jade,mint,mint,0xc6ffde,lilac,mint,jade,0x32bdab,jade,mint,jade,0x1fa295])
  lobe([[.01,.024],[.28,.05],[.572,.031],[.627,-.093],[.568,-.247],
    [.47,-.296],[.394,-.387],[.284,-.36],[.163,-.287],[.072,-.181]],
    .365,-.182,-.103,.092,2.36,[plum,lilac,mint,lilac,0xe5bbff,lilac,0xb689ef,lilac,0xc194ef,plum])

  // 后翅延伸成有折脊的双飘尾，首尾的宽度和弧度均不同。
  let previous
  for(const [x,y,z,w] of [[.37,-.275,-.105,.075],[.35,-.444,-.152,.057],
    [.39,-.579,-.187,.05],[.46,-.674,-.21,.056],[.535,-.782,-.255,.08],
    [.565,-.897,-.308,.074],[.528,-.978,-.367,.045],[.447,-1.045,-.397,.003]]){
    const h=Math.min(.018,w*.4)
    const ring=[[x-w,y,z],[x-w*.7,y,z+h],[x+w*.7,y,z+h],[x+w,y,z],
      [x+w*.7,y,z-h],[x-w*.7,y,z-h]]
    const tint=y<-.91 ? gold : y<-.68 ? mint : lilac
    if(previous)strip(previous,ring,[ink,tint,ink,ink,tint,ink])
    previous=ring
  }
  const left=mesh('mothWingL')
  const geometry=left.geometry, v=geometry.attributes.position
  const flex=new T.BufferAttribute(new Float32Array(v.count*3),3)
  for(let i=0;i<v.count;i++){
    const tail=T.MathUtils.smoothstep(-v.getY(i),.36,1)
    const tip=T.MathUtils.smoothstep(v.getX(i),.32,.81)
    flex.setXYZ(i,.084*tail,.046*tail,.108*tail+.081*tip)
  }
  geometry.morphTargetsRelative=true
  geometry.morphAttributes.position=[flex]
  left.updateMorphTargets()
  const right=left.clone()
  right.name='mothWingR'
  left.position.set(.052,0,-.065)
  right.position.set(-.052,0,-.065)
  right.scale.x=-1
  body.add(left,right)

  function animate(time,reduced=false,speed=0,dive=0,attack){
    const t=reduced?0:time
    const phase=9*t+.35*sin(2.1*t),beat=sin(phase)
    const a=attack?.progress ?? 0,move=attack?.move
    const blade=move==='crescent'?pulse(a,.23,.12):0
    const dust=move==='dust'?pulse(a,.5,.072)+pulse(a,.62,.072)+pulse(a,.74,.072):0
    const charge=move==='eclipse'?pulse(a,.32,.21):0
    const burst=move==='eclipse'?pulse(a,.56,.15):0
    const spread=.19+.41*dive+(.32+.12*speed)*beat+.69*blade+.57*dust+.86*charge-.56*burst
    body.rotation.set(.35*dive-.03*beat+.48*burst-.34*charge+.35*dust,0,.58*blade)
    head.rotation.set(.19*dive-.06+.043*sin(2.4*t)+.24*(dust+blade),attack?0:.14*sin(1.7*t),.093*sin(2*t))
    const tilt=.053*beat+.28*charge-.41*burst
    left.rotation.set(.48,spread,tilt)
    right.rotation.set(.48,-spread,-tilt)
    left.morphTargetInfluences[0]=right.morphTargetInfluences[0]=reduced?0:cos(phase)
    lights.material.emissiveIntensity=.84+.21*sin(3.7*t)+.5*dive+2*(blade+dust+charge+burst)
  }
  animate(0,true)
  return {model,animate}
}
