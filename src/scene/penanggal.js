import * as T from 'three'
import { assembleOutfit, makeBones } from './skinning.js'
import { groundRing, contactShadow } from './surfaces.js'
import { lampUnlocked, STILTS } from '../game/stilts.ts'
import { penanggalHaunt } from './penanggalHaunt.js'

const {PI,sin,cos}=Math
const {lerp,smoothstep}=T.MathUtils
const ink=0x1b1434,hair=0x35194c,wine=0x923361,rose=0xe9446e,pearl=0xd4ebed,
  gold=0xf8b762,brass=0xbb6541,indigo=0x402a68,teal=0x176776,jade=0x7dffeb

// 每个独立部位只保留一批着色面和一批自发光面。几何都在模型绑定空间生成。
function costume(name,anchors) {
  const model=new T.Group(),parts=[],paints=new Map()
  model.name=name
  function add(tint,geometry,x,y,z,joint='root'){
    if(!paints.has(tint))paints.set(tint,new T.MeshStandardMaterial({
      color:tint,flatShading:true,roughness:.59,name:tint===jade?'fire':'silk',
      emissive:tint===jade ? jade : 0,
    }))
    const piece=new T.Mesh(geometry,paints.get(tint))
    piece.name=joint
    piece.position.set(x,y,z)
    parts.push(piece)
    return piece
  }
  function oval(tint,x,y,z,a,b=a,c=a,joint) {
    const mesh=add(tint,new T.IcosahedronGeometry(1,1),x,y,z,joint)
    mesh.scale.set(a,b,c)
    return mesh
  }
  function band(tint,y,r1,r2,h,depth=1,joint) {
    const mesh=add(tint,new T.CylinderGeometry(r2,r1,h,16),0,y,0,joint)
    mesh.scale.z=depth
    return mesh
  }
  function jewel(tint,x,y,z,w,h=w,d=w,joint) {
    const mesh=add(tint,new T.OctahedronGeometry(),x,y,z,joint)
    mesh.scale.set(w,h,d)
    return mesh
  }
  function rod(tint,a,b,r1,r2=r1,joint) {
    const v=new T.Vector3(...b), start=new T.Vector3(...a)
    const mid=start.clone().lerp(v,.5)
    const mesh=add(tint,new T.CylinderGeometry(r2,r1,v.distanceTo(start),7),mid.x,mid.y,mid.z,joint)
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.sub(start).normalize())
    return mesh
  }
  function finish() {
    const joints=anchors && makeBones(model,anchors)
    assembleOutfit(model,parts,{joints})
    for(const material of paints.values())material.dispose()
    for(const part of parts)part.geometry.dispose()
    return {model,joints,fire:model.getObjectByName('fire').material,silk:model.getObjectByName('silk').material}
  }
  return {oval,band,jewel,rod,finish}
}

function mask() {
  const {oval,jewel,rod,finish}=costume('penanggalMask')
  oval(ink,0,.08,-.119,.703,.722,.652)
  oval(pearl,0,-.039,.148,.587,.626,.53)
  oval(hair,0,.416,-.068,.645,.46,.62)
  oval(ink,0,.664,-.248,.33,.312,.33)
  // 发冠、簪花、倒挂金耳坠。短刘海在额间为月石让开位置。
  for(const k of [-1,1]){
    oval(hair,k*.474,.322,.371,.154,.445,.213).rotation.z=k*.52
    oval(ink,k*.535,.117,.259,.136,.51,.263).rotation.z=k*.12
    oval(hair,k*.587,-.09,.048,.136,.541,.22).rotation.z=-k*.18
    rod(gold,[0,.349,.624],[k*.487,.583,.366],.046,.024)
    for(let i=0;i<3;i++){
      const angle=.56+i*.406
      const x=k*.562*sin(angle),y=.624-.198*i,z=.561*cos(angle)
      jewel(gold,x,y,z,.085,.291,.079).rotation.z=-k*angle*.7
      jewel(jade,x,y,z+.074,.05,.115,.061).rotation.z=-k*angle*.7
    }
    for(let i=0;i<5;i++){
      const angle=i*PI*.4
      jewel(i%2===0 ? rose : wine,k*.622+.1*sin(angle),.275+.1*cos(angle),.333,.072,.124,.091).rotation.z=-angle
    }
    jewel(gold,k*.622,.275,.424,.063,.066,.041)
    rod(gold,[k*.603,.143,.285],[k*.65,-.428,.363],.015,.022)
    jewel(gold,k*.65,-.416,.362,.081,.173,.069)
    jewel(jade,k*.65,-.457,.396,.065,.114,.055)
    oval(ink,k*.225,-.035,.59,.201,.131,.071).rotation.z=k*.215
    oval(jade,k*.218,-.051,.626,.145,.082,.053).rotation.z=k*.24
    oval(ink,k*.204,-.049,.682,.033,.074,.011)
    rod(ink,[k*.076,.072,.664],[k*.398,.231,.474],.033,.012)
    jewel(rose,k*.316,-.251,.551,.032,.097,.022).rotation.x=.44
    rod(ink,[0,-.353,.588],[k*.18,-.286,.546],.033,.009)
    jewel(0xfde6ae,k*.104,-.355,.579,.029,.067,.032)
  }
  jewel(gold,0,.553,.595,.151,.389,.095)
  jewel(wine,0,.481,.683,.109,.259,.061)
  jewel(jade,0,.459,.738,.063,.145,.036)
  jewel(gold,0,.157,.654,.035,.064,.032)
  jewel(pearl,0,-.183,.67,.042,.051,.032)
  // 追击背影也能看清发簪和月石。
  for(const k of [-1,1]) {
    rod(gold,[0,.376,-.744],[k*.463,.577,-.401],.025,.017)
    rod(wine,[0,.354,-.733],[k*.457,.254,-.609],.043,.022)
  }
  jewel(gold,0,.361,-.725,.149,.257,.099)
  jewel(jade,0,.361,-.797,.089,.149,.066)
  return finish()
}

function robe() {
  const {oval,jewel,band,rod,finish}=costume('penanggalRobe',{
    root:[null,0,0,0], torso:['root',0,.86,0],
    left:['torso',.327,1.336,0],right:['torso',-.327,1.336,0],
  })
  band(indigo,.47,.544,.261,.915,.78)
  for(const [y,r] of [[.076,.541],[.223,.496],[.859,.302]])band(gold,y,r,r,.038,.81)
  band(wine,.15,.541,.496,.102,.804)
  for(let i=0;i<16;i++){
    const a=i*PI/8
    jewel(i%2?gold:rose,.448*sin(a),.405,.366*cos(a),.057,.135,.056).rotation.z=.29*sin(a)
  }
  band(teal,1.117,.248,.406,.524,.702,'torso')
  band(gold,.978,.305,.338,.065,.76,'torso')
  band(ink,1.424,.339,.202,.113,.741,'torso')
  band(brass,1.469,.26,.202,.068,.892,'torso')
  band(jade,1.503,.185,.174,.022,.884,'torso')
  for(const sign of [-1,1]){
    const side=sign===1?'left':'right'
    for(const k of [-1,1]){
      rod(wine,[sign*.311,1.427,.136*k],[0,1.117,.234*k],.059,.069,'torso')
      rod(gold,[sign*.313,1.458,.146*k],[0,1.179,.272*k],.02,.022,'torso')
      jewel(gold,0,1.193,.264*k,.105,.155,.076,'torso')
      jewel(jade,0,1.193,.332*k,.062,.091,.051,'torso')
    }
    oval(indigo,sign*.364,1.31,0,.189,.174,.202,side)
    const along=t=>[sign*(.34+t*.396),1.337-t*.546,t*.192]
    rod(indigo,along(0),along(1),.133,.259,side)
    rod(wine,along(.68),along(.96),.222,.264,side)
    for(const t of [.64,.94])rod(gold,along(t),along(t+.052),.158+t*.146,.168+t*.131,side)
    oval(pearl,...along(1.06),.087,.116,.084,side)
    for(let i=-1;i<=1;i++)rod(pearl,[sign*(.775+.043*i),.736,.223],[sign*(.801+.069*i),.554+.04*i,.281],.029,.006,side)
  }
  return finish()
}

function lantern() {
  const {band,jewel,rod,finish}=costume('soulLamp')
  for(const [h,a,b] of [[.089,.481,.424],[.244,.32,.213],[1.147,.184,.357],[1.893,.39,.223]])band(brass,h,a,b,.175)
  band(ink,.666,.157,.109,.84)
  for(const h of [.362,.787,.852,1.035])band(gold,h,.169,.169,.055)
  jewel(gold,0,2.028,0,.153,.265,.146)
  band(jade,1.544,.245,.295,.648)
  for(const y of [1.212,1.849])band(gold,y,.401,.401,.057)
  for(let i=0;i<6;i++){
    const x=sin(i*PI/3),z=cos(i*PI/3)
    rod(ink,[x*.287,1.237,z*.287],[x*.339,1.827,z*.339],.036)
    jewel(gold,x*.341,1.533,z*.341,.051,.128,.051)
  }
  return finish()
}

// 两侧发绺和悬在下颌的引魂缎共用顶点缓冲，随疾飞、蓄力和回身改变张力。
function streamers() {
  const geometry=new T.BufferGeometry(), indices=[], colors=[]
  const rows=15, locks=11
  const pos=new T.BufferAttribute(new Float32Array(locks*rows*6),3).setUsage(T.DynamicDrawUsage)
  const color=new T.Color(),end=new T.Color()
  for(let i=0;i<locks;i++){
    const a=i<7?hair:i<9?rose:jade,b=i<7?0x973688:i<9?0xff8788:0x3c91eb
    for(let n=0;n<rows;n++){
      color.setHex(a).lerp(end.setHex(b),n/rows)
      colors.push(color.r,color.g,color.b,color.r*.41,color.g*.51,color.b*.61)
      const j=(i*rows+n)*2
      if(n)indices.push(j-2,j-1,j,j,j-1,j+1)
    }
  }
  geometry.setAttribute('position',pos)
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setIndex(indices)
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
  mesh.frustumCulled=false
  mesh.name='penanggalStreamers'
  function update(time,flight,bend) {
    for(let i=0;i<locks;i++){
      const dark=i<7,side=dark ? (i-3)/3 : i%2 ? -1:1
      const length=dark ? 1.21+.31*cos(i*4.2):i<9?1.71:1.46
      for(let n=0;n<rows;n++){
        const f=n/(rows-1), lag=time*4.26-f*6.82+i*1.56
        const w=(dark ? .192:i<9 ? .071 : .045)*(1-f**3)
        const x=side*(dark ? .542 : .126)+f*(side*.348+.214*sin(lag)+bend*f)
        const y=(dark ? .099 : -.368)-f*length*(.89-.548*flight)+.245*f*cos(lag)
        const z=(dark?-.446+.126*Math.abs(side):0)-length*f*(flight+.24)+.131*sin(lag)*f
        const twist=.43*sin(lag)+.42*side
        const j=2*(i*rows+n)
        pos.setXYZ(j,x-w,y-w*twist,z-w*side)
        pos.setXYZ(j+1,x+w,y+w*twist,z+w*side)
      }
    }
    pos.needsUpdate=true
  }
  return {mesh,update}
}

function moonSeal() {
  const seal=new T.Mesh(new T.PlaneGeometry(.87,.87),new T.ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:false,
    vertexShader:`
      varying vec2 p;
      void main(){
        p=uv*2.-1.;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 p;
      void main(){
        float d=length(p);
        float crescent=max(length(p)-.61,.533-length(p-vec2(.214,.135)));
        float gem=abs(p.x-.258)+.67*abs(p.y-.19)-.126;
        float line=1.-smoothstep(.01,.056,min(gem,crescent));
        float ring=1.-smoothstep(.017,.058,abs(d-.785));
        vec3 col=mix(vec3(.111,.043,.24),vec3(1.,.804,.966),line)+vec3(.862,.398,1.)*ring;
        gl_FragColor=vec4(col,1.-smoothstep(.825,.99,d));
      }`,
  }))
  seal.name='moonSeal'
  seal.renderOrder=23
  return seal
}

// 魂火从领口升起。两端不用依赖屏幕文字就能定位需要返回的躯体。
function soulFlame() {
  const mesh=new T.Mesh(new T.PlaneGeometry(1.49,2.68),new T.ShaderMaterial({
    transparent:true,blending:T.AdditiveBlending,depthWrite:false,
    uniforms:{time:{value:0},power:{value:0}},
    vertexShader:`
      varying vec2 p;
      void main(){
        p=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float time,power;
      varying vec2 p;
      void main(){
        float h=p.y, x=p.x-.5;
        float fade=smoothstep(.01,.26,h)*(1.-smoothstep(.48,1.,h));
        float flow=sin(13.*h-time*4.)*.071;
        float mist=exp(-25.*x*x)*fade;
        float flame=exp(-15.*abs(x-flow))*fade;
        float twine=abs(abs(x)-.22-.104*cos(9.*h-time*2.));
        float spark=1.-smoothstep(.007,.034,twine);
        float gem=abs(x)+.64*abs(h-.594);
        float mark=1.-smoothstep(.0,.021,abs(gem-.094));
        vec3 color=vec3(.02,.89,.86)*(.42*mist+.94*flame+.63*spark*fade);
        color+=vec3(.59,1.,.94)*(mark+.96*exp(-43.*gem));
        gl_FragColor=vec4(color,power);
      }`,
  }))
  mesh.name='soulFlame'
  return mesh
}

export function createPenanggalHead() {
  const head=mask(),silk=streamers()
  head.model.add(silk.mesh)
  return {...head,silkMotion:silk.update}
}

export function createPenanggal(root,reduced=false) {
  const actor=new T.Group(),head=createPenanggalHead(),body=robe(),lamp=lantern()
  actor.name='penanggal'
  actor.add(head.model)
  const halo=groundRing(STILTS.reach,gold),shade=contactShadow(2.65,.013)
  const moon=moonSeal(),flame=soulFlame()
  const ring=groundRing(.762,0xbe8cff)
  const shadow=contactShadow(2.14,.018)
  const omen=groundRing(.68,rose)
  const haunt=penanggalHaunt(root,head.model,reduced)
  const star=new T.Mesh(new T.OctahedronGeometry(.16),new T.MeshBasicMaterial({color:0xfff099}))
  star.name='lampSpark'
  const light=new T.PointLight(0xffbd53,0,4)
  const aura=new T.Mesh(new T.RingGeometry(.891,.953,48,1,PI/2),new T.MeshBasicMaterial({
    color:0xffe891,transparent:true,opacity:.91,depthWrite:false,side:T.DoubleSide,
  }))
  aura.rotation.x=-PI/2
  aura.name='lampMeter'
  root.add(body.model,lamp.model,moon,flame,halo,ring,shade,star,light,aura,shadow,omen)
  let hp=0,lastHit=-10,death
  function update(b,time,state,pose) {
    const s=state.stilts
    const t=reduced ? 0:time
    const returning=s.phase==='return',down=s.phase==='exposed'
    const dead=b.hp<=0
    if(dead)death??=time
    else death=undefined
    const fade=dead ? smoothstep(time-death,0,.66):0
    if(b.hp<hp)lastHit=time
    if(b.hp>hp || lastHit>time)lastHit=-10
    hp=b.hp
    const hit=1-smoothstep(time-lastHit,0,.15)
    const strike=b.action==='pounce'?sin(b.progress*PI):0
    const charge=b.action==='windup'?b.progress:0
    const detached=smoothstep(Math.hypot(b.x-s.body.x,b.z-s.body.z),.45,2.39)
    const split=pose ? smoothstep(pose.descent,.34,1) : 1
    const joined=down ? 1 : returning ? smoothstep(b.progress,.63,1) : 1-split
    const bow=down ? smoothstep(b.progress,0,.12)*(1-smoothstep(b.progress,.86,1)):0
    const lift=returning ? .91*sin(b.progress*PI):.974*(1-detached)
    const cast=s.cast,move=cast?.move,active=b.action==='pounce'
    const attached=move==='leech' && active
    const ritual=move==='ritual',walker=cast?.walker
    const lunge=walker && active ? smoothstep(.17-Math.abs((cast.pulse??.9)-b.progress*b.duration),0,.17):0
    const rise=move==='night'?.81:ritual?1.04:move==='gaze'?.31:move==='thread'?.42:-.23
    head.model.position.y=lerp(1.75+.151*sin(t*3.28)+lift+charge*.47+strike*rise-.47*lunge,
      2.011-.308*bow,joined)+.215*sin(split*PI)
    if(attached)head.model.position.y=2.77+.127*cos(t*7.2)
    head.model.position.z=bow*.41
    head.model.rotation.set(.07+.14*strike+.436*bow-.169*charge-.094*hit+(attached?.45:0)+.48*lunge,
      move==='night'?-.44*strike:0,.117*sin(t*2.65)+.17*hit+.31*charge)
    head.model.scale.setScalar((1-.85*fade)*(.875+.125*split))
    if(returning)actor.rotation.y=lerp(b.yaw,0,smoothstep(b.progress,.57,1))+(reduced ? 0 : Math.PI*2*b.progress)
    if(down)actor.rotation.y=0
    head.fire.emissive.setHex(attached || ritual || move==='thread' ? 0xff296a : b.enraged ? 0xff656a : jade)
    head.fire.emissiveIntensity=.91+charge*2.66+.264*sin(t*4)
    head.silk.emissive.setRGB(hit*.41+charge*.13,.021,.042+charge*.17)
    head.silkMotion(t,(1-joined)*(returning ? .97 : .63+strike*.26),.13*sin(t*2.61)+strike*.49)
    const legs=walker??s.body
    const stride=walker && active ? sin(t*10.63):0
    body.model.position.set(legs.x,.081*Math.abs(stride),legs.z)
    body.model.rotation.y=walker?.yaw??0
    const j=body.joints
    j.torso.rotation.x=walker?.19+.43*lunge:.49*bow
    j.torso.rotation.y=stride*.153
    j.left.rotation.z=walker?.11:.29+.151*sin(t*1.7)+.91*(1-joined)
    j.right.rotation.z=-j.left.rotation.z
    j.left.rotation.x=walker?-1.33+.16*stride-.29*lunge:0
    j.right.rotation.x=walker?-1.33-.16*stride-.29*lunge:0
    body.model.scale.setScalar(1-.976*fade)
    body.silk.emissive.setRGB(hit*joined*.56+(ritual?.36:walker?.14:0),.022,.05)
    shadow.visible=omen.visible=!dead && !pose
    shadow.position.set(b.x,.018,b.z)
    omen.position.set(b.x,.045,b.z)
    omen.material.uniforms.tint.value.setHex(down?gold:b.enraged?0xff5019:rose)
    ring.position.set(s.body.x,.051,s.body.z)
    shade.position.set(legs.x,.013,legs.z)
    ring.visible=!down && !pose && !dead && (detached>.01 || !!walker)
    shade.visible=ring.visible
    flame.visible=ring.visible && !ritual
    flame.position.set(legs.x,2.217,legs.z)
    flame.material.uniforms.time.value=t
    flame.material.uniforms.power.value=walker ? 1.51 : detached*(.84+s.light)
    const open=lampUnlocked(state)
    const {x,z}=s.lamp
    const level=s.light
    lamp.model.position.set(x,0,z)
    lamp.fire.color.setHex(level ? 0xffec89 : open ? 0xffc753 : 0xb27356)
    lamp.fire.emissive.copy(lamp.fire.color)
    lamp.fire.emissiveIntensity=level ? 2.5 : open ? .9+.24*sin(t*5):.21
    halo.position.set(x,.052,z)
    halo.visible=!pose && !dead && s.phase==='hunt' && move!=='night'
    halo.material.uniforms.intensity.value=open ? .91+.24*sin(t*4) : .54
    aura.position.set(x,.062,z)
    aura.visible=!dead && level>0 && s.phase==='hunt'
    star.visible=aura.visible && level<1
    aura.geometry.setDrawRange(0,6*Math.ceil(48*level))
    star.position.set(lerp(x,s.body.x,level),1.49+sin(level*PI),lerp(z,s.body.z,level))
    if(star.visible)light.position.copy(star.position)
    else light.position.set(x,1.62,z)
    light.intensity=move==='night'?24:level ? 6.9 : open ? 2.7:.46
    haunt(state,time,pose)
  }
  function mark(state,camera,time,pose) {
    flame.quaternion.copy(camera.quaternion)
    const {marked,phase}=state.stilts
    const player=marked===0 ? state.player : state.partner
    moon.visible=!!player?.hp && !pose && phase==='hunt' && state.status==='playing'
    if(!moon.visible)return
    const height=state.stilts.cast?.move==='leech'?4.03:3.172
    moon.position.set(player.x,height+(reduced ? 0:.072*sin(time*3)),player.z)
    moon.quaternion.copy(camera.quaternion)
    moon.scale.setScalar(T.MathUtils.clamp(camera.position.distanceTo(moon.position)/14,.87,1.62))
  }
  return {actor,update,mark}
}
