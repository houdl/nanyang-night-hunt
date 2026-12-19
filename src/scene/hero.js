import * as T from 'three'
import { assembleOutfit } from './skinning.js'

const { sin, cos, PI } = Math
const gold = '#f1bb64', brass = '#984f27', ivory = '#fff2c9', dark = '#171629', hair = '#201623'
const gem = '#55f6cf', steel = '#d7f0ff', edge = '#79a5bf'

// 折痕、织纹和刀脊都由三角面构成。颜色在合批时写入顶点。
function facets(triangles) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(triangles.flat(2), 3))
  geometry.computeVertexNormals()
  return geometry
}

// 一行是一个椭圆截面，按高度从低到高给出 y、横半径、纵半径、前后偏移。
function profile(rows, sides = 16) {
  const ring = ([y, x, z, dz = 0], a) => [x*sin(a), y, dz+z*cos(a)]
  const faces = []
  for (let j=1; j<rows.length; j++) {
    for (let i=0; i<sides; i++) {
      const a = 2*PI*i/sides, b = 2*PI*(i+1)/sides
      const p = ring(rows[j-1],a), q = ring(rows[j-1],b), r = ring(rows[j],b), s = ring(rows[j],a)
      if (rows[j-1][1]) faces.push([p,q,r])
      if (rows[j][1]) faces.push([p,r,s])
    }
  }
  return facets(faces)
}

// 裙边的竹笋纹沿布料围成一圈，按圆周角与高度把图案投到衣摆上。
function border(radius, depth, middle, height, repeats, slope) {
  const buds = [], inlay = [], thread = []
  for (let i=0; i<repeats; i++) {
    const point = (u,v,lift=0) => {
      const a = (i+u) * 2*PI/repeats, r = radius + slope*height*v + lift
      return [sin(a)*r, middle+height*v, cos(a)*r*depth]
    }
    const top = point(0,.5), base = point(0,-.44)
    const left = point(-.32,-.06), right = point(.32,-.06)
    buds.push([base,right,top],[base,top,left])
    inlay.push([point(-.18,-.09,.005),point(0,-.29,.005),point(.18,-.09,.005)],
      [point(-.18,-.09,.005),point(.18,-.09,.005),point(0,.23,.005)])
    thread.push([point(.29,.08),point(.5,-.15),point(.5,.25)],
      [point(.5,.25),point(.5,-.15),point(.71,.08)])
  }
  return [facets(buds), facets(inlay), facets(thread)]
}

// 预览和作战共用静止坐标。每件配饰归属相应关节，武器随右手一起运动。
export function heroParts({ job, cloth, skin, weapon }, battle = false) {
  const parts = []
  let joint = 'body'
  const healer = job === 'healer', ranger = job === 'ranger', mystic = job === 'bomoh'
  const coat = healer ? '#f1e2c8' : ranger ? '#263c42' : '#26344c'
  const shade = new T.Color(cloth).multiplyScalar(.31)
  const silk = new T.Color(cloth).lerp(new T.Color(ivory), .12)
  const blush = new T.Color(skin).lerp(new T.Color('#ed5d46'), .39)
  const materials = new Map()

  function mesh(geometry, color, x=0, y=0, z=0) {
    if (!materials.has(color)) {
      const metal = [weapon, gold, brass, steel, edge].includes(color)
      materials.set(color, new T.MeshStandardMaterial({
        color, flatShading: true, roughness: metal ? .33 : .78, metalness: metal ? .4 : 0,
        emissive: color === gem ? gem : '#000000', emissiveIntensity: color === gem ? .5 : 0,
      }))
    }
    const part = new T.Mesh(geometry, materials.get(color))
    part.position.set(x, y, z)
    part.name = joint
    parts.push(part)
    return part
  }

  function band(color, y, h, top, bottom = top, depth = .8, x = 0, z = 0, sides = 12) {
    const part = mesh(new T.CylinderGeometry(top, bottom, h, sides), color, x, y, z)
    part.scale.z = depth
    return part
  }
  function ball(color, x, y, z, w, h = w, d = w, level = 1) {
    const part = mesh(new T.IcosahedronGeometry(1, level), color, x, y, z)
    part.scale.set(w, h, d)
    return part
  }
  function rod(color, a, b, r, end = r, sides = 7) {
    const v = new T.Vector3(...a), to = new T.Vector3(...b)
    const centre = v.clone().lerp(to, .5)
    const part = mesh(new T.CylinderGeometry(end, r, v.distanceTo(to), sides), color, ...centre.toArray())
    part.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), to.sub(v).normalize())
    return part
  }
  function cut(color, coords, z, depth = .025) {
    const shape = new T.Shape(coords.map(([x, y]) => new T.Vector2(x, y)))
    return mesh(new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), color, 0, 0, z)
  }
  function jewel(x, y, z, r, color = gem) {
    ball(gold, x, y, z, r, r * 1.24, r * .55, 0)
    ball(color, x, y, z + .43*r, .60*r, .82*r, r*.35, 0)
  }
  function filigree(y, radius, depth, h, count, slope) {
    const [buds, inlay, thread] = border(radius, depth, y, h, count, slope)
    mesh(buds, gold)
    mesh(inlay, shade)
    mesh(thread, silk)
  }

  // 靴面、护胫和裤脚。踝关节与膝盖分开，鞋底与台面相切。
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'R' : 'L'
    const x = .285 * s
    joint = 'foot' + side
    const boot = mesh(profile([[.045,.197,.303,.072],[.122,.196,.31,.074],[.197,.163,.248,.055],
      [.26,.151,.162,0],[.26,0,0,0]],12), dark, x)
    boot.rotation.y = s*.21
    band(brass, .047, .077, .197, .201, 1.54, x+.014*s, .071).rotation.y = s*.21
    ball('#392533',x+.047*s,.139,.235,.178,.076,.146).rotation.y = s*.21
    band(gold,.104,.022,.2,.2,1.55,x+.014*s,.071).rotation.y = s*.21
    joint = 'shin' + side
    band('#432532', .405,.44,.167,.149,1,x)
    for (const y of [.265,.563]) band(gold,y,.031,.174,.169,1,x)
    cut(brass,[[x-.093,.543],[x+.093,.543],[x+.058,.355],[x,.296],[x-.058,.355]],.139)
    cut(dark,[[x-.064,.546],[x+.064,.546],[x,.329]],.165,.009)
    ball(gold,x,.474,.179,.041,.059,.025,0)
    joint = 'thigh' + side
    rod(coat, [x,.59,0], [s*.195,1.27,0], .16,.264)
    ball(coat, s*.26,.84,0,.238,.285,.236)
    band(cloth,.642,.111,.207,.173,1,x)
    band(shade,.701,.045,.218,.195,1,x).rotation.z = -.11*s

    // 分层肩袖、绷带、手背护片和露指握拳。
    joint = 'arm' + side
    rod(coat,[s*.39,2.26,0],[s*.59,1.77,.01],.224,.158)
    ball(cloth,s*.466,2.155,0,.252,.265,.262)
    band(shade,2.039,.126,.265,.241,1,.51*s).rotation.z = s*.36
    band(gold,2.09,.032,.264,.269,1,.49*s).rotation.z = s*.36
    band(silk,1.99,.027,.246,.245,1,.528*s).rotation.z = s*.36
    for (let k=-1; k<2; k++) {
      const a = k*1.02
      ball(gold,(.502+.23*sin(a))*s,2.037+.08*sin(a),.253*cos(a),.037,.051,.021,0).rotation.y=s*a
    }
    joint = 'elbow' + side
    rod('#532c2b',[s*.58,1.85,.01],[s*.686,1.46,.24],.166,.115)
    for (const t of [0,.25,.84]) {
      const cx = s*(.587+.115*t), cy=1.798-.341*t, cz=.034+.213*t, r=.175-.043*t
      rod(t===.25 ? brass : gold,[cx,cy,cz],[cx+s*.011,cy-.043,cz+.026],r,r,9)
    }
    const plate = [[-.103,.102],[0,.155],[.102,.102],[.084,-.054],[0,-.154],[-.084,-.054]]
    for (const [k,c] of [[1,gold],[.82,shade]]) {
      const guard = cut(c,plate.map(([x,y])=>[k*x,k*y]),0,.016)
      guard.position.set(s*.661,1.633,.286+(1-k)*.114)
      guard.rotation.set(-.52,s*.2,s*.23)
    }
    ball(silk,s*.673,1.633,.328,.045,.078,.025,0).rotation.x = -.52
    joint = 'hand' + side
    ball(healer ? skin : dark,.69*s,1.39,.284,.154,.159,.158)
    for (let i=-1; i<2; i++) {
      ball(skin,s*(.706+.051*i),1.365-.036*i,.383,.059,.071,.07,0)
    }
    const thumb = ball(skin,.636*s,1.428,s<0 ? .451 : .408,.068,.093,.065)
    thumb.rotation.z = -.58*s
  }

  // 交领、斜襟和沙龙布。两面都保留识别色与金线，背视时也能看到剑客徽记。
  joint = 'body'
  band(coat,1.96,.77,.468,.302,.71)
  band(cloth,2.229,.231,.416,.476,.72)
  const collar = [[-.393,2.328,.151],[-.311,2.199,.28],[0,1.926,.301],[.311,2.199,.28],[.393,2.328,.151]]
  for (let i=0; i<collar.length-1; i++) {
    const a = collar[i], b = collar[i+1]
    rod(shade,a,b,.067)
    for (const v of [-1,1]) {
      const thread = ([x,y,z]) => [x,y+.065*v,z+.048]
      rod(v===1 ? silk : gold,thread(a),thread(b),.016)
    }
  }
  jewel(0,1.953,.375,.094)
  for(const s of [-1,1]) {
    rod(gold,[s*.381,2.161,-.18],[0,1.762,-.28],.019)
    rod(shade,[s*.372,2.237,-.206],[0,1.83,-.299],.04)
    rod(gold,[0,1.838,-.335],[s*.154,2.09,-.33],.017)
    rod(gold,[s*.154,2.09,-.33],[0,2.281,-.32],.017)
    ball(silk,s*.185,1.8,.253,.028,.065,.022,0).rotation.z = -.58*s
  }
  ball(weapon,0,2.073,-.364,.079,.145,.045,0)

  const length = healer ? .26 : mystic ? .115 : 0
  const trimY = 1.146-length
  // 右侧压褶层露出一条斜边，裙底的竹笋纹间隔点缀菱花。
  const slope = (.379-.506) / (1.582-trimY-.085)
  mesh(profile([[trimY+.085,.506,.41],[1.582,.379,.307]],24),cloth)
  band(shade,trimY,.21,.508,.553,.817,0,0,24)
  filigree(trimY,.54,.82,.181,18,-.20)
  for (const v of [-1,1]) {
    const r = v<0 ? .557 : .511
    band(gold,trimY+v*.104,.021,r,r+.003,.819,0,0,24)
  }
  filigree(trimY+.186,.512+.101*slope,.819,.109,18,slope)
  band('#412437',1.591,.175,.393,.432,.84)
  for (const y of [1.50,1.686]) band(gold,y,.033,y < 1.6 ? .43 : .397,y < 1.6 ? .436 : .403,.84)
  band(shade,1.596,.054,.419,.426,.86)
  for (const s of [-1,1]) {
    ball(gold,s*.139,1.591,.355,.088,.057,.024,0).rotation.z = s*.45
    ball(brass,s*.213,1.591,.312,.039,.067,.03,0)
  }
  jewel(0,1.595,.381,.122)
  cut(shade,[[.273,1.584],[.511,1.458],[.609,.769],[.491,.84],[.391,.744]],.213,.08)
  cut(cloth,[[.263,1.566],[.491,1.421],[.54,.854],[.46,.947],[.408,.862]],.304)
  cut(gold,[[.282,1.524],[.321,1.493],[.434,.913],[.396,.879]],.331,.008)
  for (let i=0; i<3; i++) ball(silk,.423+.019*i,1.284-.114*i,.335,.035,.06,.013,0)
  if (battle && job === 'pendekar') {
    // 木鞘与拔剑手臂一起随躯干转动，不参与腰布的髋部权重混合。
    const sheath = [
      rod(dark,[.338,1.251,.273],[1.197,.547,.042],.18,.145,10),
      rod(weapon,[.328,1.259,.276],[.397,1.202,.257],.195,.195,10),
      rod(weapon,[1.131,.601,.060],[1.206,.54,.04],.158,.142,10),
      rod(brass,[.995,.715,.096],[1.039,.681,.084],.166,.166,10),
    ]
    for (const part of sheath) part.userData.rigid = true
  }

  // 脸的下颌收窄、面颊外鼓。虹膜和眉梢顺着面部曲率转向两侧。
  joint = 'head'
  band(skin,2.38,.26,.181,.204)
  ball(hair,0,2.908,-.084,.55,.438,.488,2)
  mesh(profile([[2.345,0,0],[2.399,.219,.272,.077],[2.512,.389,.401,.064],
    [2.665,.504,.469,.051],[2.813,.541,.49,.044],[3.032,.528,.457,.041],
    [3.218,.424,.38,.008],[3.339,.26,.223,0],[3.38,0,0]],20),skin)
  const iris = healer ? '#8f462a' : ranger ? '#1a665b' : mystic ? '#754178' : '#80432e'
  const ink = '#251521'
  for (const s of [-1,1]) {
    ball(skin,.52*s,2.748,.02,.111,.143,.086)
    ball(blush,.558*s,2.747,.079,.048,.079,.042,0)
    ball(hair,.474*s,2.956,.129,.095,.244,.167).rotation.z = -.128*s
    ball(gold,.552*s,2.642,.093,.044,.051,.039,0)
    if (mystic || healer) jewel(.558*s,2.546,.089,.062)
    const x = .216*s
    const tilt = s*(healer ? .064 : .18)
    const eye = (color,dx,dy,dz,w,h,d,detail=1) => {
      const p = ball(color,x+s*dx,2.81+dy,.489+dz,w,h,d,detail)
      p.rotation.set(0,.391*s,tilt,'YXZ')
    }
    eye(ink,0,.009,0,.135,.139,.041)
    eye('#fff5e3',.003,-.002,.009,.119,.118,.036)
    eye(iris,-.005,-.002,.025,.094,.109,.034)
    eye(ink,-.008,.016,.039,.077,.088,.029)
    eye('#fffcee',-.014-.027*s,.052,.062+.01*s,.031,.033,.014)
    eye('#ffcd77',.012,-.065,.048,.018,.014,.008,0)
    eye(blush,.12,-.134,-.091,.067,.028,.019,0)
    const arch = healer ? .028 : mystic ? .023 : .043
    rod(hair,[s*.085,healer ? 2.982 : 2.947,.532],[s*.262,2.962+arch,.468],.021,healer ? .023 : .036)
    rod(hair,[s*.262,2.962+arch,.468],[s*.38,2.961,.39],healer ? .023 : .036,.006)
    if (healer) rod(ink,[.289*s,2.87,.482],[s*.387,2.933,.403],.026,.004)
  }
  ball(skin,0,2.69,.513,.048,.044,.043,0)
  const lip = '#672930'
  rod(lip,[-.085,2.616,.498],[0,2.593,.49],.01,.014)
  rod(lip,[0,2.593,.49],[.087,2.625,.498],.014,.009)
  band(shade,2.384,.148,.375,.395,.964)
  band(cloth,2.428,.108,.405,.394,.979).rotation.z=-.118
  if (ranger) {
    mesh(profile([[2.412,.369,.366,.115],[2.576,.503,.461,.094],[2.675,.543,.474,.081]],20),dark)
    mesh(profile([[2.642,.539,.476,.087],[2.678,.547,.478,.085]],20),shade)
    for (const s of [-1,1]) {
      rod(cloth,[0,2.486,.533],[s*.17,2.618,.54],.011)
      ball(gold,s*.12,2.584,.553,.017,.026,.011,0)
    }
  }

  if (job === 'pendekar') {
    // 腾格洛折巾。三层折面从鬓角包至右上尖角，窄金边沿折脊回到额前。
    band(cloth,3.208,.274,.511,.588,.978,0,0,16)
    band(shade,3.138,.131,.589,.565,.984,0,0,16).rotation.z=.06
    band(gold,3.079,.021,.574,.568,.99,0,0,16).rotation.z=.06
    filigree(3.244,.575,.991,.111,18,-.22)
    const left=[-.524,3.209,.214], fold=[-.292,3.527,.304], peak=[.363,3.833,-.061]
    const ridge=[.084,3.413,.435], right=[.317,3.269,.293], lower=[-.143,3.113,.526]
    const back=[-.428,3.322,-.29], backRight=[.346,3.283,-.339]
    mesh(facets([[left,lower,fold],[fold,ridge,peak],[left,back,backRight],[back,peak,backRight],
      [back,fold,peak],[left,fold,back],[peak,right,backRight]]),cloth)
    mesh(facets([[fold,lower,ridge],[ridge,right,peak],[right,ridge,lower]]),shade)
    rod(gold,fold,peak,.017,.012)
    rod(brass,ridge,peak,.014,.007)
    const corner = [.244,3.734,.079]
    mesh(facets([[[-.23,3.503,.312],[-.026,3.464,.406],corner]]),silk)
    rod(gold,[.115,3.458,.401],corner,.01,.006)
    const pleats = []
    const hem = (x,y) => [x,y,Math.sqrt(.608**2-x*x)]
    let start = hem(-.511,3.174), end = hem(-.511,3.091)
    for (const [x,top,bottom] of [[-.359,3.171,3.065],[-.22,3.128,3.026],
      [-.087,3.174,3.033],[.081,3.247,3.089],[.236,3.302,3.134],[.412,3.357,3.179]]) {
      const next = hem(x,top), base = hem(x,bottom)
      pleats.push([end,base,next],[end,next,start])
      rod(gold,start,next,.011)
      start=next
      end=base
    }
    mesh(facets(pleats),cloth)
    for(let i=0;i<4;i++) {
      const x = .043+i*.079
      ball(silk,x,3.138+i*.031,Math.sqrt(.615**2-x*x),.026,.042,.013,0).rotation.y=x*1.67
    }
    for(let i=0;i<6;i++) {
      const a=i*PI/3
      ball(gold,-.192+.084*sin(a),3.209+.084*cos(a),.564,.034,.071,.034,0).rotation.z=-a
    }
    jewel(-.192,3.209,.593,.103)

    // 蛇形克力士短剑。刃口沿波峰逐段收窄，浅色锻纹贴合两面的刀脊。
    joint = 'handR'
    rod('#532c22',[-.55,1.205,.413],[-.906,1.604,.447],.054)
    for(const d of [0,.055,.291]) rod(weapon,[-.55-d,1.205+d*1.12,.417],[-.572-d,1.23+d*1.12,.417],.069)
    cut(brass,[[-.65,1.231],[-.54,1.254],[-.451,1.149],[-.494,1.093],[-.651,1.105],[-.601,1.15]],.367,.124)
    ball(weapon,-.518,1.158,.493,.041,.045,.018,0)
    const tip = [-1.598,2.584,.429]
    const sections = [[-.944,1.616,.127],[-.979,1.725,.114],[-1.004,1.842,.085],
      [-1.103,1.936,.083],[-1.279,2.009,.092],[-1.323,2.113,.084],
      [-1.332,2.251,.072],[-1.426,2.413,.055]]
    for (const side of [-1,1]) {
      const bright = [], shadow = [], seam = []
      let previous
      for (const [x,y,width] of [...sections,tip.slice(0,2)]) {
        const w=width||0
        const mid=[x,y,.429+side*w*.42]
        const a=[x+.831*w*side,y+.557*w*side,.429]
        const b=[x-.831*w*side,y-.557*w*side,.429]
        const line=[x-.181*w*side,y-.121*w*side,.429+side*w*.373]
        if (previous) {
          const [l,m,r,t] = previous
          bright.push([m,l,mid])
          shadow.push([r,m,mid])
          seam.push([t,m,mid])
          if (w) {
            bright.push([l,a,mid])
            shadow.push([r,mid,b])
            seam.push([t,mid,line])
          }
        }
        previous=[a,mid,b,line]
      }
      mesh(facets(bright),steel)
      mesh(facets(shadow),edge)
      mesh(facets(seam),weapon)
    }
    cut(weapon,[[-1.159,1.491],[-1.085,1.49],[-.896,1.627],[-.711,1.817],
      [-.779,1.84],[-.922,1.724],[-1.087,1.587],[-1.169,1.606],[-1.112,1.563]],.379,.111)
    jewel(-.932,1.621,.489,.091,shade)
  } else if (mystic) {
    // 咒师的交叠缠巾、胸前念珠与悬珠法杖。
    for (let i=0;i<3;i++) {
      band(i===1?shade:cloth,3.15+i*.133,.197,.562-i*.053,.603-i*.053,.973).rotation.z=i===1?.16:-.071
    }
    band(gold,3.079,.031,.606,.599,.978).rotation.z=-.071
    filigree(3.417,.507,.983,.116,15,-.22)
    for (let i=-2;i<=2;i++) {
      const x = i*.061
      ball(gold,x,3.42-.022*i*i,.507,.037,.189,.034,0).rotation.z=-.281*i
    }
    jewel(0,3.216,.579,.134)
    joint = 'body'
    for(let i=-6;i<=6;i++) {
      const x=i*.059
      ball(i%3 ? '#6d372c' : gold,x,1.806+.438*Math.pow(i/6,2),.368-.009*i*i,.049,.056,.053,0)
    }
    joint = 'handR'
    rod('#563037',[-.57,.047,.418],[-.995,2.69,.418],.042,.064)
    for(const t of [.12,1.23,1.53,2.343,2.506]) {
      const x=-.565-t*.161
      rod(weapon,[x,t,.418],[x-.013,t+.082,.418],.071,.081)
    }
    for(const s of [-1,1]) {
      rod(weapon,[-.99,2.56,.418],[-1+s*.294,2.851,.418],.087,.058)
      rod(weapon,[-1+s*.294,2.851,.418],[-1+s*.251,3.191,.418],.058,.007)
      rod(brass,[-1+s*.273,2.86,.419],[-1+s*.395,3.041,.419],.052,.003)
      rod(gold,[-1+s*.274,2.854,.416],[-1+s*.274,2.678,.416],.012)
      jewel(-1+s*.274,2.646,.416,.045)
    }
    ball(gem,-1,2.997,.418,.139,.228,.139,0)
    mesh(new T.TorusGeometry(.203,.012,5,16),gold,-1,2.997,.418).rotation.y=.63
    jewel(-.989,2.562,.474,.073)
  } else if (ranger) {
    // 游侠的斗笠、羽饰和背负的吹箭筒。
    ball(shade,0,2.921,-.125,.587,.437,.482)
    band(cloth,3.292,.438,.219,.689,.947)
    band(shade,3.11,.106,.628,.716,.966)
    band(gold,3.071,.022,.706,.721,.969)
    filigree(3.129,.673,.983,.099,20,-.82)
    for(let i=0;i<3;i++) {
      const tint = i === 1 ? gold : ivory
      const angle = .27+i*.318
      const point = t => [.376+sin(angle)*t,3.278+cos(angle)*t,-.115]
      const start = point(.08), tip = point(.579)
      rod(dark,start,point(.358),.058,.092)
      rod(tint,point(.358),tip,.096,.004)
      rod(brass,[...start.slice(0,2),-.037],[...tip.slice(0,2),-.103],.013,.004)
    }
    jewel(.384,3.184,.522,.08)
    joint = 'body'
    rod('#633c27',[.384,2.24,.193],[.048,1.95,.36],.076)
    rod('#633c27',[.048,1.95,.36],[-.342,1.691,.223],.076)
    for (let i=0;i<3;i++) {
      const d=i*.087
      rod(weapon,[.164+d,2.077+d*.78,.38-d*.39],[.104+d,2.158+d*.78,.38-d*.39],.017)
    }
    rod('#72432b',[.216,1.46,-.237],[.759,2.336,-.419],.135,.181)
    rod(weapon,[.72,2.267,-.401],[.76,2.346,-.421],.191)
    for(let i=0;i<3;i++) {
      const x=.644+.104*i, tip=[x+.213,2.694-i*.06,-.446]
      rod(brass,[x,2.279,-.421],tip,.02)
      rod(i===1?cloth:ivory,[tip[0]-.078,tip[1]-.134,-.441],tip,.041,.022)
    }
    // 举筒时右手滑到吹嘴，整支箭筒连同缠线、铜箍一起移动。
    joint = battle ? 'blowpipe' : 'handR'
    rod('#60352a',[-.497,.738,.333],[-1.166,2.995,.476],.051,.068)
    for(let i=0;i<6;i++) {
      const y=1.71+i*.224, x=-.497-(y-.738)*.297,z=.333+(y-.738)*.063
      rod(weapon,[x,y,z],[x-.022,y+.074,z+.004],.074)
    }
    rod(weapon,[-.53,.78,.333],[-.476,.623,.323],.066,.077)
    rod(weapon,[-1.149,2.934,.472],[-1.182,3.048,.48],.079,.108)
    rod(dark,[-1.182,3.049,.48],[-1.183,3.055,.48],.074)
    rod(cloth,[-.957,2.277,.437],[-.855,1.946,.448],.019,.043)
  } else {
    // 娘惹药师的发髻、簪花、三枚胸针与草药篮。
    ball(hair,0,3.023,-.28,.575,.547,.497)
    ball(hair,.23,3.498,-.132,.271,.269,.27)
    for(const s of [-1,1]) ball(hair,.213*s,3.239,.227,.387,.215,.291).rotation.z=-s*.406
    for(const s of [-1,1]) {
      rod(gold,[s*.089,3.186,-.078],[s*.602,3.628,-.094],.017)
      jewel(s*.606,3.631,-.104,.065)
    }
    for(let i=0;i<5;i++){
      const a=i*2*PI/5
      ball(cloth,.434+.129*sin(a),3.257+.129*cos(a),.348,.09,.124,.053).rotation.z=-a
      ball(silk,.434+.081*sin(a),3.257+.081*cos(a),.392,.046,.084,.03,0).rotation.z=-a
    }
    jewel(.434,3.257,.42,.077)
    joint = 'body'
    for (let i=-1;i<2;i++) jewel(.132*i,1.836+.06*i*i,.351,.047,cloth)
    for (const s of [-1,1]) {
      rod(ivory,[s*.332,1.49,.207],[s*.153,1.109,.367],.021)
      for(let i=0;i<4;i++) {
        const a=i*PI/2
        ball('#9b3732',s*(.123+.051*cos(a)),1.32+.051*sin(a),.384,.039,.039,.016,0)
      }
      ball(ivory,.123*s,1.32,.4,.033,.033,.012,0)
    }
    joint = 'handR'
    rod(weapon,[-.859,1.04,.395],[-.519,1.605,.395],.05)
    ball('#28474a',-.907,1.019,.406,.264,.244,.242)
    band(weapon,1.171,.061,.237,.226,.95,-.908,.399)
    band(brass,.873,.042,.217,.201,.932,-.908,.405)
    jewel(-.901,1.026,.647,.091,cloth)
    for(let i=0;i<5;i++) {
      ball(i%2 ? '#65bb75' : '#368365',-1.064+i*.075,1.31+.083*sin(i),.261,.084,.247,.065).rotation.z=.854-i*.338
    }
  }
  return parts
}


// 静态预览只按材质属性分三批。各色号写入顶点，无需为每种线色各画一次。
export function createHero(config) {
  return assembleOutfit(new T.Group(), heroParts(config))
}
