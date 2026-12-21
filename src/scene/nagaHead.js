import * as T from 'three'
import { assembleOutfit } from './skinning.js'

const {sin,cos}=Math
const {lerp}=T.MathUtils
export const gold=0xffc058,light=0xffecab,bronze=0xa65c29,ink=0x102046,
  teal=0x067c78,emerald=0x0ebca7,deep=0x084058,mint=0x86eed3,
  wine=0x640f31,coral=0xff572b,pearl=0xffffe1

// 在头骨的本地坐标里搭出角、颊鳍与咬合面。下颌和两条须独立绕各自的关节摆动。
export function carve(name) {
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
