import * as T from 'three'
import { assembleOutfit, makeBones } from './skinning.js'

const {PI,sin,cos}=Math
export const ink=0x1b1434,hair=0x35194c,wine=0x923361,rose=0xe9446e,pearl=0xd4ebed,
  gold=0xf8b762,brass=0xbb6541,indigo=0x402a68,teal=0x176776,jade=0x7dffeb

// 每个独立部位只保留一批着色面和一批自发光面。几何都在模型绑定空间生成。
export function costume(name,anchors) {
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

export function createPenanggalHead() {
  const head=mask(),silk=streamers()
  head.model.add(silk.mesh)
  return {...head,silkMotion:silk.update}
}
