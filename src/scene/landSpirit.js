import * as T from 'three'
import { assembleOutfit, makeBones } from './skinning.js'
import { leap, pulse } from './petMotion.js'

const { sin, cos, PI } = Math
const ink=0x221724, navy=0x182239, slate=0x364662, cream=0xfff5d9, amber=0xff9325
const gold=0xffcb4d, ruby=0xe33222, rose=0xff6291, jade=0x118775
const hip=.47, center=-.13, segment=.218

// 体色和花纹都烘到顶点中。眼睛、耳朵、爪和尾巴只需一套骨骼与一次绘制。
function build(tiger) {
  const model=new T.Group()
  model.name=tiger ? 'tigerCub' : 'tapirCalf'
  const anchors={
    trunk:[null,0,hip,center], head:['trunk',0,.56,.205],
    tail:['trunk',0,.52,-.54],
  }
  const legs=[], parts=[], paints=new Map()
  const solids=[new T.IcosahedronGeometry(1),new T.SphereGeometry(1,8,4),new T.IcosahedronGeometry(1,1)]
  function add(joint,color,geometry,x=0,y=0,z=0) {
    if(!paints.has(color)) paints.set(color,new T.MeshStandardMaterial({color,flatShading:true,roughness:.68}))
    const piece=new T.Mesh(geometry,paints.get(color))
    piece.name=joint
    piece.position.set(x,y,z)
    parts.push(piece)
    return piece
  }
  function oval(joint,color,x,y,z,w,h=w,d=w,detail=0) {
    const piece=add(joint,color,solids[detail].clone(),x,y,z)
    piece.scale.set(w,h,d)
    return piece.rotation
  }
  function taper(joint,color,a,b,r,end=r) {
    const start=new T.Vector3(...a), axis=new T.Vector3(...b).sub(start)
    const pos=start.addScaledVector(axis,.5)
    const piece=add(joint,color,new T.CylinderGeometry(end,r,axis.length(),7),pos.x,pos.y,pos.z)
    piece.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize())
  }
  function strip(joint,color,a,b) {
    const xyz=[]
    for(let i=0;i<a.length-1;i++) xyz.push(...a[i],...b[i],...a[i+1],...a[i+1],...b[i],...b[i+1])
    const geo=new T.BufferGeometry()
    geo.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
    geo.computeVertexNormals()
    add(joint,color,geo)
  }

  // 前后连续的横截面让貘的白鞍与黑臀自然衔接，虎纹则在两肋收成尖角。
  const fur=tiger ? amber : navy
  let last
  function ring(z,w,h,color,notch=0) {
    const row=[]
    for(let i=0;i<=16;i++){
      const angle=i*PI/8
      row.push([w*sin(angle),hip+h*cos(angle),z+notch*Math.min(.68,(1-cos(angle))*.5)])
    }
    if(last) strip('trunk',color,last,row)
    last=row
  }
  ring(-.68,0,0)
  ring(-.61,.182,.188,fur)
  ring(-.5,.235,.247,fur)
  if(tiger){
    for(const z of [-.441,-.254,-.067]){
      ring(z,.254,.254,amber,.085)
      ring(z+.083,.254,.254,ink,-.035)
    }
  }else{
    ring(-.391,.272,.281,navy,.052)
    ring(-.22,.275,.282,cream)
    ring(.018,.256,.258,cream,-.095)
  }
  ring(.174,.24,.235,fur)
  ring(.29,.185,.184,fur)
  ring(.36,0,0,fur)

  const face=(...args)=>oval('head',...args)
  const body=(...args)=>oval('trunk',...args)
  const hz=tiger ? .396 : .322
  face(fur,0,.704,hz,.347,.298,.301,2)
  for(const s of [-1,1]){
    const ear=s<0?'earR':'earL'
    anchors[ear]=['head',s*.218,.875,hz-.055]
    oval(ear,tiger ? ink : cream,s*.236,.934,hz-.058,.11,.137,.081,1).z=-s*.32
    oval(ear,tiger ? amber : navy,s*.237,.93,hz-.035,.099,.118,.081,1).z=-s*.32
    oval(ear,tiger ? 0xffb798 : 0xc68a9a,s*.236,.936,hz+.015,.064,.079,.034).z=-s*.32
    // 眼眶沿着脸颊向外转，保留四分之三侧视的眼神和高光。
    const eye=(c,x,y,z,w,h,d,detail)=>{
      const rot=face(c,s*x,y,hz+z,w,h,d,detail)
      rot.y=s*.46
      return rot
    }
    eye(tiger ? ink : slate,.163,.705,.263,.081,.1,.038,1)
    eye(tiger ? gold : 0x85e8cc,.164,.697,.28,.066,.079,.032,1)
    eye(0x120e1e,.168,.71,.293,.055,.069,.033,2)
    eye(0xffffff,.159,.741,.323,.023,.024,.015)
    if(tiger){
      face(cream,s*.232,.589,.554,.127,.104,.108,1).z=s*.39
      face(cream,s*.077,.591,.668,.114,.079,.088,1)
      eye(cream,.187,.816,.227,.082,.028,.036)
      eye(ink,.287,.747,.15,.066,.027,.055).z=s*.23
      eye(ink,.292,.68,.135,.064,.023,.052).z=-s*.24
      face(ink,s*.143,.875,.243,.039,.113,.058).x=.92
      oval(ear,cream,s*.238,.945,hz-.13,.055,.044,.023)
      for(const dx of [.085,.132]) face(ink,dx*s,.587,.747-(dx-.085)*.31,.011)
    }else{
      eye(rose,.223,.601,.19,.054,.022,.031)
      eye(cream,.171,.824,.229,.046,.023,.025)
    }
  }

  if(tiger){
    face(ink,0,.628,.751,.061,.042,.037)
    face(0xc54e42,0,.64,.767,.044,.02,.026)
    face(ink,0,.537,.692,.051,.038,.023)
    face(rose,0,.522,.712,.034,.029,.019)
    // 额心的王字纹，白胸、朱红系带和两侧的金色护肩。
    face(ink,0,.898,.618,.035,.129,.036,2).x=-.77
    face(ink,0,.917,.25,.051,.135,.041).x=.87
    for(const [y,z,w] of [[.836,.666,.113],[.898,.622,.092],[.953,.555,.142]]){
      face(ink,0,y,z,w,.024,.027)
    }
    body(cream,0,.362,.18,.172,.176,.192,1)
    body(ruby,0,.534,.174,.281,.254,.12,1)
    for(const s of [-1,1]){
      body(0x9c4d22,.211*s,.563,.113,.11,.155,.151,1)
      body(gold,.222*s,.583,.11,.113,.142,.144,1)
      body(0xffac23,.278*s,.606,.114,.069,.09,.104)
      body(ruby,.328*s,.587,.115,.026,.061,.051)
    }
    body(gold,0,.325,.369,.068,.084,.048)
    body(ruby,0,.33,.396,.033,.046,.027)
    anchors.curl=['tail',-.126,.562,-.886]
    const path=[[0,.52,-.54],[-.04,.51,-.702],[-.08,.518,-.779],[-.126,.562,-.886],
      [-.16,.63,-.934],[-.197,.737,-.961],[-.215,.805,-.946],[-.246,.876,-.89],[-.275,.901,-.806]]
    const curve=new T.CatmullRomCurve3(path.map(p=>new T.Vector3(...p)))
    const {normals,binormals}=curve.computeFrenetFrames(path.length-1)
    let previous
    path.forEach((p,i)=>{
      const row=[]
      for(let k=0;k<=8;k++){
        const a=k*PI/4
        row.push(new T.Vector3(...p).addScaledVector(normals[i],.052*sin(a))
          .addScaledVector(binormals[i],.052*cos(a)).toArray())
      }
      if(previous) strip(i<4?'tail':'curl',i%2?amber:ink,previous,row)
      previous=row
    })
    oval('tail',amber,...path[3],.057)
    oval('curl',ink,-.275,.901,-.806,.058)
  }else{
    // 短吻向下卷，鼻端在拾取时独立向前探出。
    anchors.snout=['head',0,.65,.539]
    taper('snout',navy,[0,.659,.471],[0,.584,.707],.179,.103)
    taper('snout',slate,[0,.61,.674],[0,.48,.774],.114,.079)
    oval('snout',0x626279,0,.48,.769,.088,.064,.067,1)
    for(const s of [-1,1]) oval('snout',ink,s*.034,.477,.822,.019,.015,.013)
    oval('tail',navy,0,.456,-.66,.05,.114,.052).x=.53
    // 耳下的五瓣花，药包里的嫩叶从白鞍两侧探出来。
    for(let i=0;i<5;i++){
      const a=i*2*PI/5
      oval('earR',i%2 ? 0xffdbe8 : rose,-.26+.069*sin(a),.886+.069*cos(a),.441,.051,.075,.051).z=-a
    }
    oval('earR',gold,-.26,.886,.486,.052,.052,.032)
    body(0x8a5230,0,.47,-.199,.29,.296,.06,2)
    for(const s of [-1,1]){
      body(0x763745,s*.255,.46,-.201,.107,.146,.14,1)
      body(0xca793c,s*.268,.47,-.201,.106,.131,.125,1)
      body(jade,s*.289,.531,-.207,.095,.077,.15,1)
      body(gold,s*.367,.487,-.205,.022,.046,.046)
      for(const n of [-1,1]) body(n<0?jade:0x89c83e,s*.259,.639,-.2+.064*n,.056,.129,.047).x=.63*n
    }
  }

  for(const front of [true,false]) for(const side of [-1,1]){
    const name=(front?'fore':'hind')+(side===1?'L':'R')
    const shin=name+'Shin', paw=name+'Paw'
    const x=side*.155, z=front ? .163 : -.416
    anchors[name]=['trunk',x,hip,z]
    const knee=hip-segment, foot=knee-segment
    anchors[shin]=[name,x,knee,z]
    anchors[paw]=[shin,x,foot,z]
    legs.push({name,shin,paw,front,side,z})
    oval(name,fur,x,.349,z,.129,.201,.14,1)
    taper(shin,fur,[x,knee+.015,z],[x,foot,z],.088,.07)
    if(tiger) taper(shin,ink,[x,foot+.133,z],[x,foot+.093,z],.089,.085)
    oval(paw,tiger?cream:navy,x,foot,z+.026,.107,.083,.131,1)
    for(const n of [-1,0,1]) oval(paw,tiger?0xffdf96:slate,x+.055*n,foot-.027,z+.126-.021*Math.abs(n),.038,.043,.047)
  }
  const bones=makeBones(model,anchors)
  assembleOutfit(model,parts,{joints:bones})
  for(const geo of solids) geo.dispose()
  for(const paint of paints.values()) paint.dispose()
  return {model,bones,legs}
}

export function createLandSpirit(job) {
  const tiger=job==='pendekar'
  const {model,bones:j,legs}=build(tiger)
  function animate(time,reduced=false,speed=0,dive=0,attack) {
    const t=reduced ? 0 : time
    const a=attack?.progress ?? 0,move=attack?.move
    const pounce=move==='pounce' ? leap(a,.115,.5) : 0
    const stomp=move==='stomp' ? leap(a,.208,.56) : 0
    const crouch=move==='pounce' ? pulse(a,.09,.075)+pulse(a,.53,.11)
      : move==='stomp' ? pulse(a,.185,.082)+pulse(a,.581,.1) : 0
    const left=move==='claw' ? pulse(a,.5,.108) : 0
    const right=move==='claw' ? pulse(a,.62,.108) : 0
    const roar=move==='roar' ? pulse(a,.56,.19) : 0
    const ram=move==='ram' ? pulse(a,.432,.27) : 0
    const thorn=move==='thorns' ? pulse(a,.23,.068)+pulse(a,.35,.068) : 0
    const run=reduced ? 0 : speed*(1-.78*dive)*(1-pounce-stomp)
    const beat=t*(tiger ? 14 : 17), breath=sin(3.4*t)
    const pitch=(tiger ? .218 : .095)*dive+.069*run*sin(beat)*(tiger ? 1 : .33)+
      2.5*(a-.31)*pounce+.86*(a-.38)*stomp-.18*roar+.13*ram-.11*thorn
    const lift=.012*breath+run*((tiger ? .04 : -.026)*cos(beat*2)-.014)-
      .046*dive-.082*crouch-.025*(roar+ram)
    j.trunk.position.y=hip+lift
    j.trunk.rotation.set(pitch,.24*(right-left),0)
    j.head.rotation.set(.028*breath-.041*run*cos(beat)+(tiger ? .244 : .467)*dive-
      .48*roar+.27*ram-.26*thorn+.16*crouch,
      attack ? .15*(left-right) : .184*sin(t*1.74)*(1-speed),.063*sin(t*2.1)*(1-dive))
    j.earL.rotation.z=.094*sin(t*4.7)+.27*dive
    j.earR.rotation.z=-.087*sin(t*4.7+.9)-.27*dive
    j.tail.rotation.set(.162*sin(t*4.5)+.36*dive+.43*(crouch+ram),.36*sin(t*3.4)+.49*(left-right),0)
    if(tiger) j.curl.rotation.set(.145*sin(t*4.5-.8),.35*sin(t*3.4-.9),.135*run)
    else j.snout.rotation.x=.079*sin(t*5.1)+.225*dive-.69*thorn+.29*ram

    // 虎前后腿成对腾跃，貘对角小跑。用两节等长腿反求肩、膝角，着地时脚掌保持水平。
    for(const {name,shin,paw,front,side,z} of legs){
      const phase=beat+(front?0:PI)+(tiger ? .29*side : side*PI/2)
      const swing=run*Math.max(0,cos(phase))
      const stride=run*sin(phase)*(tiger ? .165 : .121)
      // 左右挥爪依次抬腕前伸。扑跃时前腿伸直、后腿收起，重踏时四蹄向腹下收拢。
      const slash=front ? (side===1 ? left : right) : 0
      const reach=(tiger && front ? dive*.14 : 0)+.36*slash+(front ? .31 : -.13)*pounce
      const dy=hip+lift-(z-center)*sin(pitch)-.083-swing*(tiger ? .12 : .085)-
        .26*slash-.135*stomp-(front ? .18 : .13)*pounce
      const dz=(z-center)*(cos(pitch)-1)-stride-reach
      const angle=Math.atan2(dz,dy)
      const bend=(front?1:-1)*Math.acos(Math.min(1,Math.hypot(dy,dz)/(2*segment)))
      j[name].rotation.x=angle+bend-pitch
      j[shin].rotation.x=-2*bend
      j[paw].rotation.x=bend-angle+.24*swing
    }
  }
  animate(0)
  return {model,animate}
}
