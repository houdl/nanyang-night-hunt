import * as T from 'three'
import { assembleOutfit } from './skinning.js'
import { contactShadow } from './surfaces.js'
import { nagaEffects } from './nagaEffects.js'
import { coilPose, nagaMyth } from './nagaMyth.js'

const {sin,cos,PI}=Math
const {lerp,smoothstep,clamp}=T.MathUtils
const gold=0xffc058,light=0xffecab,bronze=0xa65c29,ink=0x102046,
  teal=0x067c78,emerald=0x0ebca7,deep=0x084058,mint=0x86eed3,
  wine=0x640f31,coral=0xff572b,pearl=0xffffe1

// 在头骨的本地坐标里搭出角、颊鳍与咬合面。下颌和两条须独立绕各自的关节摆动。
function carve(name) {
  const paints=new Map(),parts=[]
  function add(geometry,tint,x,y,z) {
    if(!paints.has(tint))paints.set(tint,new T.MeshStandardMaterial({
      color:tint,roughness:.402,metalness:.161,flatShading:true,name:'scales',
    }))
    const mesh=new T.Mesh(geometry,paints.get(tint))
    mesh.position.set(x,y,z)
    parts.push(mesh)
    return mesh
  }
  function oval(tint,x,y,z,rx,ry,rz) {
    const part=add(new T.IcosahedronGeometry(1,1),tint,x,y,z)
    part.scale.set(rx,ry,rz)
    return part
  }
  function leaf(tint,x,y,z,rx,ry,rz) {
    const part=add(new T.OctahedronGeometry(),tint,x,y,z)
    part.scale.set(rx,ry,rz)
    return part
  }
  function rod(tint,a,b,ra,rb=ra,n=7) {
    const v=new T.Vector3(...b),p=new T.Vector3(...a)
    const mid=p.clone().lerp(v,.5)
    const mesh=add(new T.CylinderGeometry(rb,ra,v.distanceTo(p),n),tint,mid.x,mid.y,mid.z)
    mesh.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),v.sub(p).normalize())
  }
  function branch(tint,...nodes) {
    for(let i=1;i<nodes.length;i++)rod(Array.isArray(tint)?tint[i-1]:tint,nodes[i-1],nodes[i],nodes[i-1][3],nodes[i][3])
  }
  function finish() {
    const model=assembleOutfit(new T.Group(),parts)
    model.name=name
    for(const part of parts)part.geometry.dispose()
    for(const mat of paints.values())mat.dispose()
    return model
  }
  return {oval,rod,leaf,branch,finish}
}

function skull() {
  const {oval,leaf,branch,rod,finish}=carve('nagaSkull')
  oval(deep,0,0,-.2,1.25,1.06,1.36)
  oval(teal,0,.23,.08,1.17,.96,1.15)
  oval(emerald,0,.43,.01,1.13,.76,1.05)
  oval(ink,0,-.25,1.08,.824,.39,1.12)
  oval(wine,0,-.51,1.11,.77,.14,1.05)
  oval(teal,0,-.09,1.08,.81,.465,1.13)
  oval(mint,0,-.24,1.73,.828,.317,.586)
  oval(emerald,0,-.012,1.695,.777,.356,.58)
  // 额前杏仁形宝石和层叠的镀金火冠。
  for(let i=0;i<4;i++){
    const z=1.53-i*.24
    leaf(i===3?gold:mint,0,.29+i*.136,z,.37-i*.028,.175,.312)
  }
  leaf(bronze,0,1.04,.48,.473,.99,.41).rotation.x=-.47
  leaf(gold,0,1.1,.53,.447,1,.401).rotation.x=-.46
  leaf(coral,0,1.05,.773,.31,.748,.256).rotation.x=-.42
  leaf(light,0,1.01,.934,.192,.523,.182).rotation.x=-.42
  leaf(emerald,0,1.01,.988,.163,.408,.166).rotation.x=-.42
  for(const s of [-1,1]) {
    // 向后分叉的角，较低的一支沿着颊骨向外长。
    branch([bronze,gold,light],[s*.68,.72,-.27,.316],[s*1.28,1.4,-.76,.224],
      [s*1.7,1.835,-1.21,.116],[s*1.85,2.39,-1.57,0])
    branch(gold,[s*1.27,1.35,-.78,.152],[s*1.94,1.487,-1.18,.092],[s*2.31,1.9,-1.42,0])
    branch(light,[s*1.56,1.68,-1.05,.104],[s*1.37,2.163,-1.32,0])
    rod(gold,[s*.704,.871,-.29],[s*.84,1.07,-.446],.37,.316,10)
    // 珊瑚色鳍片之间露出蓝黑的骨脊。鳍尖向外张开，保留额角轮廓。
    for(let i=0;i<7;i++){
      const a=i*.41+.26,rx=1.63+.22*cos(2*i)
      const base=[s*(.66+.23*sin(a)),.46*cos(a),-.148]
      const tip=[s*(.74+rx*sin(a)),1.54*cos(a),-.66-.34*sin(a)]
      const middle=[s*(.75+.76*sin(a)),.92*cos(a),-.31]
      rod(i%2?deep:wine,base,tip,.466,0,5)
      rod(i%2?emerald:coral,middle,[tip[0],tip[1]+.22,tip[2]+.17],.287,0,5)
      rod(i%2?mint:gold,[middle[0],middle[1],-.12],[tip[0],tip[1]+.265,tip[2]+.157],.101,0,4)
    }
    oval(deep,s*.877,-.06,.38,.489,.58,.734)
    for(let i=0;i<3;i++){
      leaf(i===1?emerald:teal,s*(1.14-.059*i),-.07-i*.244,.58,.591,.29,.34)
        .rotation.set(0,s*.53,-s*.23)
      branch(gold,[s*.72,-.041-.225*i,1.04,.073],[s*1.169,-.063-.229*i,.851,.064],
        [s*(1.78-.104*i),.11-.149*i,.31,.006])
    }
    oval(ink,s*.711,.36,.809,.495,.235,.297).rotation.z=s*.33
    // 前倾的眉骨遮住一部分眼球，使正面与侧面都能看到眼神。
    branch([deep,deep],[s*.176,.314,1.105,.11],[s*.715,.61,1.016,.197],[s*1.574,.92,.21,.022])
    branch([gold,gold,light],[s*.18,.44,1.147,.078],[s*.71,.736,1.004,.16],
      [s*1.26,.914,.624,.11],[s*1.59,1.292,.114,0])
    leaf(emerald,s*.66,.822,.68,.237,.526,.305).rotation.z=-s*.6
    oval(gold,s*.414,.093,2.034,.321,.205,.217).rotation.z=s*.42
    oval(ink,s*.414,.122,2.118,.19,.132,.174).rotation.z=s*.42
    branch(gold,[s*.55,-.385,2.069,.142],[s*.877,-.34,1.56,.118],[s*.891,-.42,.664,.069])
    for(let i=0;i<4;i++){
      const x=s*(i===0?.518:.683), z=1.999-.319*i
      const length=i===0?.565:.267
      rod(pearl,[x,-.414,z],[x*1.055,-.414-length,z-.111],i===0?.133:.097,.008)
    }
    oval(gold,s*.838,-.244,1.83,.147,.164,.134)
  }
  return finish()
}

function lowerJaw(){
  const {oval,rod,leaf,finish}=carve('nagaJaw')
  oval(gold,0,-.236,.782,.802,.276,1.084)
  oval(mint,0,-.316,.767,.774,.252,1.05)
  oval(wine,0,-.06,.814,.709,.211,.976)
  oval(coral,0,.036,.91,.473,.132,.79)
  for(const s of [-1,1]) {
    leaf(emerald,s*.332,-.468,.578,.184,.496,.34).rotation.z=-s*.41
    for(let j=0;j<4;j++)rod(pearl,[s*.599,-.132,.596+.274*j],[s*.659,.206,.64+.266*j],.11,.009)
  }
  return finish()
}

function whisker(s) {
  const {branch,finish}=carve('nagaWhisker')
  // 保留原来六段龙须的末端和配色，增加弧线采样让近景的弯折更连贯。
  const knots=[[0,0,0,.094],[s*.649,-.242,.255,.071],[s*1.17,-.09,.36,.052],
    [s*1.849,.284,.157,.046],[s*2.34,.354,-.218,.041],[s*2.7,.226,-.56,.027],[s*2.88,.43,-.954,0]]
  const path=new T.CatmullRomCurve3(knots.map(([x,y,z])=>new T.Vector3(x,y,z)))
  const colors=[bronze,gold,light,gold,coral,coral]
  const steps=3
  const nodes=path.getPoints(colors.length*steps).map((p,i)=>{
    const j=Math.min(colors.length-1,Math.floor(i/steps))
    return [p.x,p.y,p.z,lerp(knots[j][3],knots[j+1][3],i/steps-j)]
  })
  branch(colors.flatMap(c=>Array(steps).fill(c)),...nodes)
  const strand=finish()
  strand.position.set(s*.81,-.237,1.796)
  return strand
}

// 同一节鳞甲沿脊椎实例化。腹板、两排菱鳞、背棘随切线转向，粗细向尾尖收束。
function coils() {
  const {oval,rod,leaf,finish}=carve('nagaScute')
  oval(deep,0,0,0,1,.96,.876)
  oval(mint,0,-.49,.024,.829,.51,.759)
  rod(gold,[-.67,-.74,.28],[0,-.936,.36],.083,.098)
  rod(gold,[0,-.936,.36],[.67,-.74,.28],.098,.083)
  for(const s of [-1,1]) {
    for(let j=0;j<3;j++) {
      const a=j*.62-.18,x=s*cos(a),y=sin(a)
      leaf([teal,emerald,teal][j],x*.93,y*.93,.022,.213,.48,.679).rotation.z=s*a
      leaf(j===1?gold:mint,x*1.048,y*1.048,.065,.097,.122,.326).rotation.z=s*a
    }
  }
  rod(coral,[0,.783,.26],[0,1.73,-.434],.391,.009,5)
  rod(gold,[0,1.19,.214],[0,1.733,-.416],.178,0,5)
  const mesh=finish().children[0]
  const segments=new T.InstancedMesh(mesh.geometry,mesh.material,44)
  segments.name='nagaSpine'
  segments.instanceMatrix.setUsage(T.DynamicDrawUsage)
  segments.frustumCulled=false
  const guide=Array.from({length:9},()=>new T.Vector3())
  const line=new T.CatmullRomCurve3(guide)
  const pos=new T.Vector3(),prev=new T.Vector3(),next=new T.Vector3()
  const node=new T.Object3D()
  function update(t,skull,dive,emerge,lift,fall,coil,breathYaw) {
    // 从颈部折回湖里，远处第二段破水成拱形。坐标相对龙首在地面的投影。
    const sway=sin(t*1.32)
    guide[0].copy(skull)
    guide[0].x-=.62*sin(breathYaw)
    guide[0].z-=.62*cos(breathYaw)
    guide[1].set(1.636+.4*sway,3.42+.52*cos(t*1.1)-dive*1.66,-2.61)
    guide[2].set(4.642+.57*cos(t),3.48+.42*sway-dive*1.39,-4.63)
    guide[3].set(7.45+.33*sway,1.92+.59*cos(t*1.28),-7.78)
    guide[4].set(6.75,-3,-11)
    guide[5].set(-3,-3,-13)
    guide[6].set(-6.82,1.81+.54*sway,-9.76)
    guide[7].set(-10.63-sway,2.31+.49*cos(t),-8.38)
    guide[8].set(-13.41,-1.65,-5.53)
    for(let i=1;i<guide.length;i++){
      const delay=(i-1)/7
      // 转头喷火时只带动颈部的第一段，躯干仍留在水里。
      if(i===1){
        guide[i].x-=1.56*sin(breathYaw)
        guide[i].z+=1.56*(1-cos(breathYaw))
      }
      guide[i].y+=lift*(1-delay)**2+.19*sin(2.31*t-delay*7.8)
      guide[i].y-=9.3*(1-emerge)+7*smoothstep(fall,delay*.53,1)
      guide[i].z-=Math.max(0,1-i/4)*11*(1-smoothstep(emerge,.53,1))
    }
    // 绕场时直接按圆弧采样，避免曲线两端在龙首下方切入安全区。
    // 收招时在水下换回双拱，避免整条龙从猎人身上横扫过去。
    function sample(u,point) {
      line.getPoint(u,point)
      if(!coil)return
      const {x,z,r,angle,amount}=coil
      const a=angle+u*PI*2
      const neck=1-smoothstep(u,0,.18)
      const y=lerp(.48+.21*sin(3*a-t*2.6),skull.y,neck)
      point.x=lerp(point.x,r*cos(a)-x,amount)
      point.z=lerp(point.z,r*sin(a)-z,amount)
      point.y=lerp(point.y,y,amount)-sin(PI*amount)*7*(1-neck)
    }
    const count=segments.instanceMatrix.count
    for(let i=0;i<count;i++) {
      const u=i/count
      sample(u,pos)
      sample(Math.min(1,u+1/count),next)
      if(i===0)prev.copy(pos).sub(next).add(pos)
      else sample(u-1/count,prev)
      const taper=coil ? 1-coil.amount*(.18+.18*smoothstep(u,.1,.55)) : 1
      const radius=taper*(1-.54*smoothstep(u,.53,1))*(1+.063*sin(t*1.9-i*.32))
      node.position.copy(pos)
      node.lookAt(prev)
      node.scale.set(radius,radius,Math.max(radius,next.distanceTo(pos)*1.148))
      node.updateMatrix()
      segments.setMatrixAt(i,node.matrix)
    }
    segments.instanceMatrix.needsUpdate=true
  }
  return {segments,update}
}

function mist() {
  const mesh=new T.Mesh(new T.SphereGeometry(3.12,36,22),new T.ShaderMaterial({
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    uniforms:{clock:{value:0},power:{value:1}},
    vertexShader:`
      varying vec2 p;
      varying float rim;
      void main(){
        vec4 v=modelViewMatrix*vec4(position,1.);
        p=uv;
        rim=1.-max(0.,dot(normalMatrix*normal,normalize(-v.xyz)));
        gl_Position=projectionMatrix*v;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float rim;
      uniform float clock,power;
      void main(){
        vec2 d=vec2(24.,11.)*p+vec2(clock*.39,0.);
        d.x+=.5*mod(floor(d.y),2.);
        float arc=abs(length(fract(d)-vec2(.5,.69))-.49);
        float scales=(1.-smoothstep(.016,.055,arc))*.24;
        float surge=pow(.5+.5*sin(p.y*25.-clock*4.),7.);
        vec3 color=vec3(.01,.753,1.)*(scales*rim+rim*rim*(.61+surge));
        gl_FragColor=vec4(color,power);
      }`,
  }))
  mesh.name='nagaMist'
  return mesh
}

// 两眼和额珠的光晕固定在骨架上。瞳孔处保留深色，充能的高光沿眉骨延伸。
function ignis() {
  const mesh=new T.InstancedMesh(new T.PlaneGeometry(),new T.ShaderMaterial({
    uniforms:{power:{value:0},rage:{value:0}},
    transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 p;
      varying float crest;
      void main(){
        p=2.*position.xy;
        crest=gl_InstanceID==2?1.:0.;
        float s=gl_InstanceID==0?-1.:1.;
        vec3 at=vec3(.68*s,.316,1.155);
        if(crest>.5)at=vec3(0.,1.051,1.184);
        vec4 anchor=modelViewMatrix*vec4(at,1.);
        anchor.xy+=vec2(1.16*p.x,.71*p.y+.17*s*p.x*(1.-crest));
        gl_Position=projectionMatrix*anchor;
      }`,
    fragmentShader:`
      varying vec2 p;
      varying float crest;
      uniform float power,rage;
      void main(){
        float spot=exp(-6.4*dot(p,p));
        float ray=exp(-abs(p.y)*39.-abs(p.x)*2.6);
        float flare=exp(-abs(p.x)*55.-abs(p.y)*4.9)*crest;
        float pupil=mix(smoothstep(.011,.064,abs(p.x)),1.,crest);
        vec3 gems=mix(vec3(1.,.46,.084),vec3(.04,.85,1.),crest);
        gems=mix(gems,vec3(1.,.074,.012),rage);
        gl_FragColor=vec4(gems*(.49*spot+.63*ray+flare),power*pupil);
      }`,
  }),3)
  mesh.name='nagaGaze'
  mesh.frustumCulled=false
  return mesh
}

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

export function createNagaHead() {
  const head=skull(),jaw=lowerJaw()
  const eyes=new T.MeshBasicMaterial({color:0xffea67})
  const pupils=new T.MeshBasicMaterial({color:0x270627})
  const whiskers=[]
  for(const s of [-1,1]){
    const side=whisker(s)
    const eye=new T.Mesh(new T.IcosahedronGeometry(1,1),eyes)
    const pupil=new T.Mesh(new T.OctahedronGeometry(),pupils)
    eye.scale.set(.339,.132,.124)
    eye.position.set(s*.69,.313,1.041)
    eye.rotation.z=s*.38
    pupil.position.set(s*.663,.31,1.151)
    pupil.scale.set(.047,.113,.027)
    whiskers.push(side)
    head.add(eye,pupil,side)
  }
  const hinge={x:0,y:-.385,z:.328}
  jaw.position.copy(hinge)
  head.add(jaw)
  return {head,jaw,whiskers,eyes}
}

export function createNaga(root,reduced=false,seat=0) {
  const actor=new T.Group(),body=coils()
  const {head,jaw,whiskers,eyes}=createNagaHead()
  actor.name='naga'
  const shadow=contactShadow(8,.013)
  const mask=mist(),gaze=ignis()
  head.add(gaze)
  actor.add(head,body.segments,mask)
  root.add(shadow,actor)
  const plates=head.children[0].material
  const reveal=revealHunters(actor)
  const myth=nagaMyth(root,head,revealHunters,reduced)
  const effects=nagaEffects(root,head,reduced,seat)
  let hp=0,lastHit=-10,death
  function update(b,time,state,pose) {
    const combined=state.status==='won' && state.lake.combined
    const move=!pose && (b.action==='windup'||b.action==='pounce') && state.lake.move
    const t=reduced ? 0 : time
    const rise=pose ? smoothstep(pose.descent,0,.72) : 1
    if(!b.hp)death??=time
    else death=undefined
    // 普通击杀在结算前收身沉入水下，合击为两道灵体的冲锋留出完整退场时间。
    const age=death===undefined?0:(time-death)*(combined?1:2.5)
    const fall=smoothstep(age,.59,1.79)
    if(b.hp<hp)lastHit=time
    if(b.hp>hp || lastHit>time)lastHit=-10
    hp=b.hp
    const hit=(reduced?.15:1)*(1-smoothstep(time-lastHit,0,.17))
    const releasing=b.action==='pounce'
    const p=clamp(b.progress||0,0,1)
    const launch=releasing?sin(PI*p):0
    const wind=b.action==='windup'?p:0
    const charge=releasing?1-smoothstep(p,0,.65):wind
    const coil=move==='coil'?coilPose(state):null
    const mirror=move==='mirror'?(releasing?1-smoothstep(p,.14,1):1):0
    const hover=move==='doom'?(releasing?1-smoothstep(p,.06,.79):smoothstep(wind,0,.49)):0
    const recoil=combined?smoothstep(age,0,.51)*(1-smoothstep(age,.54,1.26)):0
    const rest=combined?.62:0
    const breath=move==='breath'
    const roar=pose ? sin(pose.descent*PI) : Math.max(breath && releasing ? 1 : launch,charge*.83,rest,recoil)
    const aim=move?(releasing?1-smoothstep(p,.45,1):smoothstep(wind,0,.47)):0
    const turn=clamp(Math.atan2(b.targetX-b.x,b.targetZ-b.z),-1.06,1.06)
    actor.rotation.y=0
    actor.scale.setScalar(age>1.81?.001:1)
    const drift=-.19+.157*sin(t*1.38)
    const target=breath ? b.yaw : mirror ? lerp(drift,.04*sin(t*1.38),mirror) :
      coil ? lerp(drift,-PI/2-coil.angle,coil.amount) : lerp(drift,turn,aim*(1-hover))
    const y=3.59+.15*cos(t*1.82)+.33*roar+.54*sin(rise*PI)-rest
    const lift=hover*3.78-.19*launch
    const lunge=1-smoothstep(rise,.53,1)
    head.position.set(.28*sin(t*1.92)-.45*sin(target),y+lift-9.45*(1-rise)-5.61*fall+1.7*recoil,
      -1.035+.21*launch-lunge*11-.67*recoil)
    if(breath) {
      head.position.x=-1.03*sin(target)
      head.position.z=-1.03*cos(target)
    }
    if(coil) {
      head.position.x=lerp(head.position.x,coil.r*cos(coil.angle)-b.x,coil.amount)
      head.position.z=lerp(head.position.z,coil.r*sin(coil.angle)-b.z,coil.amount)
      head.position.y-=.35*coil.amount
    }
    head.position.x*=1-mirror
    head.position.z*=1-mirror
    head.position.y-=.47*mirror
    head.scale.setScalar(1-.17*mirror)
    head.rotation.set(.029+.057*sin(t*1.3)-.13*charge-.11*hit-.49*recoil+.58*fall+
      (breath?.32:0)+.61*hover+.21*mirror+(coil?.amount??0)*.28,target,
      .075*sin(2*t)+.079*hit-.71*fall,'YXZ')
    jaw.rotation.x=.137+.061*cos(t*2.54)+(breath||pose||hover ? .359 : .194)*roar+.109*hit
    whiskers.forEach((w,i)=>w.rotation.set(.139*sin(t*3.2+i)-.28*roar,.19*sin(t*2.5+i),.111*sin(t*2.2+i)))
    eyes.color.setHex(b.enraged?0xff502b:0xffdf4f).multiplyScalar(1.37+roar)
    gaze.material.uniforms.power.value=(.36+.44*roar)*(1-fall)
    gaze.material.uniforms.rage.value=b.enraged?1:0
    plates.emissive.setRGB(.29*hit+.063*roar,.079*hit,.048*hit)
    // 灭世时的水幕留在高处，地面的龙珠投影仍然可以攻击。
    mask.position.copy(head.position)
    mask.visible=hover>0
    mask.material.uniforms.clock.value=t
    mask.material.uniforms.power.value=.54*hover
    body.segments.visible=mirror<1
    if(body.segments.visible)body.update(t,head.position,rest,rise*(1-mirror),lift*.72,fall,coil,breath?target:0)
    shadow.position.set(b.x,.013,b.z-.51)
    shadow.visible=actor.visible && !mirror && !coil
    shadow.material.uniforms.strength.value=(1-fall)*rise*(.69-.37*hover)
    reveal(state,pose,t,roar,b.enraged?1:0,smoothstep(age,.48,1.75))
    myth(state,move,t,roar,coil)
    effects(state,time,pose)
  }
  return {actor,update,head}
}
