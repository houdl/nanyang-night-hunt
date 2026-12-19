import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

// 选角和战斗共用部件。战斗时按关节分组，预览时按材质合并。
export function heroParts({ job, cloth, skin, weapon }, battle = false) {
  const parts = []
  let joint = 'body'
  const gold = '#efb759', brass = '#995126', dark = '#171629', hair = '#140f1c'
  const coat = job === 'healer' ? '#ebddbb' : '#223041'
  const gem = '#53ffdb'
  const shade = new T.Color(cloth).multiplyScalar(0.32)
  const materials = new Map()

  function mesh(geometry, color, x, y, z) {
    if (!materials.has(color)) {
      const metal = [weapon, gold, brass].includes(color)
      materials.set(color, new T.MeshStandardMaterial({
        color, flatShading: true, roughness: metal ? 0.38 : 0.78, metalness: metal ? 0.3 : 0,
        emissive: color === gem ? gem : '#000000', emissiveIntensity: 0.52,
      }))
    }
    const part = new T.Mesh(geometry, materials.get(color))
    part.position.set(x, y, z)
    part.name = joint
    parts.push(part)
    return part
  }

  function band(color, y, h, top, bottom = top, depth = 0.8, x = 0, z = 0, sides = 12) {
    const part = mesh(new T.CylinderGeometry(top, bottom, h, sides), color, x, y, z)
    part.scale.z = depth
    return part
  }
  function ball(color, x, y, z, w, h = w, d = w, level = 1) {
    const part = mesh(new T.IcosahedronGeometry(1, level), color, x, y, z)
    part.scale.set(w, h, d)
    return part
  }
  function rod(color, a, b, r, end = r) {
    const v = new T.Vector3(...a), to = new T.Vector3(...b)
    const centre = v.clone().lerp(to, 0.5)
    const part = mesh(new T.CylinderGeometry(end, r, v.distanceTo(to), 8), color, ...centre.toArray())
    part.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), to.sub(v).normalize())
    return part
  }
  function cut(color, coords, z, depth = 0.035) {
    const shape = new T.Shape(coords.map(([x, y]) => new T.Vector2(x, y)))
    return mesh(new T.ExtrudeGeometry(shape, { depth, bevelEnabled: false }), color, 0, 0, z)
  }
  function jewel(x, y, z, r, color = gem) {
    ball(gold, x, y, z, r, r * 1.24, r * .55, 0)
    ball(color, x, y, z + .4 * r, .59 * r, .82 * r, r * .35, 0)
  }

  // 靴、宽裤、护胫和双臂
  for (const s of [-1, 1]) {
    const side = s < 0 ? 'R' : 'L'
    const x = .285 * s
    joint = 'shin' + side
    ball(dark, x, .14, .06, .183, .15, .294).rotation.y = s * .25
    band(brass, .07, .065, .186, .19, 1.49, x, .055).rotation.y = s * .25
    band('#35212b', .42, .55, .162, .142, 1, x)
    for (const y of [.25, .31, .58]) band(y === .31 ? brass : gold, y, .038, .164, .164, 1, x)
    joint = 'thigh' + side
    rod(coat, [x, .59, 0], [s*.195, 1.27, 0], .16, .264)
    ball(coat, s*.26, .82, 0, .228, .27, .234)
    band(cloth, .65, .10, .20, .173, 1, x)
    joint = 'arm' + side
    rod(coat, [s*.39, 2.26, 0], [s*.59, 1.77, .01], .224, .158)
    ball(cloth, s*.467, 2.17, 0, .242, .249, .253)
    band(gold, 2.07, .05, .245, .25, 1, .48*s).rotation.z = s*.36
    band(shade, 2.015, .10, .251, .247, 1, .51*s).rotation.z = s*.36
    joint = 'elbow' + side
    rod('#4a2622', [s*.58, 1.85, .01], [s*.686, 1.46, .24], .166, .115)
    for (let i=0; i<4; i++) {
      const t = i * .3
      const cx = s*(.587+.115*t), cy=1.798-.341*t, cz=.034+.213*t, r=.17-.043*t
      rod(i === 1 ? brass : gold,[cx,cy,cz],[cx+s*.011,cy-.04,cz+.026],r)
    }
    joint = 'hand' + side
    ball(skin, .69*s, 1.378, .297, .139, .162, .151)
    ball(skin, .62*s, 1.415, .405, .069, .091, .064)
  }

  // 衣襟、腰布、几何花纹和束带
  joint = 'body'
  band(coat, 1.96, .77, .468, .302, .71)
  band(cloth, 2.21, .26, .41, .48, .72)
  for (const s of [-1,1]) {
    rod(gold,[s*.38,2.344,.15],[0,2.023,.344],.027)
    rod(shade,[s*.34,2.357,.167],[0,2.084,.348],.042)
  }
  band(cloth, 1.318, .51, .362, .514, .81)
  band(shade, 1.12, .194, .50, .551, .81)
  band(gold, 1.034, .032, .55, .552, .82)
  for (let i=0;i<24;i++) {
    const a = Math.PI * i / 12, c = Math.cos(a), s = Math.sin(a)
    const unit = ball(i%2 ? gold : brass,s*.525,1.145,c*.426, .063, i%2?.073:.108,.021,0)
    unit.rotation.y=a
    if (i%2) ball(gold,s*.457,1.29,c*.376,.023,.047,.023,0)
  }
  band('#402335', 1.594, .19, .389, .414, .82)
  for (const y of [1.5,1.684]) band(gold,y,.027,.417,.417,.82)
  jewel(0,1.595,.349,.123)
  cut(cloth,[[.245,1.58],[.503,1.43],[.611,.77],[.468,.879],[.417,.737]],.20)
  cut(gold,[[.45,1.46],[.491,1.44],[.592,.833],[.548,.90]],.238)
  if (battle && job === 'pendekar') {
    // 第三人称视角下，后襟也显示剑客的金线和玩家自选武器色。
    for (const s of [-1, 1]) {
      rod(gold, [0,1.734,-.267], [s*.178,1.943,-.285], .021)
      rod(gold, [s*.178,1.943,-.285], [0,2.203,-.358], .021)
      rod(gold, [s*.178,1.943,-.285], [s*.373,2.235,-.217], .013)
    }
    ball(weapon, 0, 1.958, -.312, .076, .148, .045, 0)
    // 短剑的波形刃藏在左腰木鞘内，口沿与尾箍使用武器配色。
    rod(dark, [.338,1.251,.273], [1.197,.547,.042], .158, .133)
    rod(weapon, [.328,1.259,.276], [.397,1.202,.257], .177)
    rod(weapon, [1.131,.601,.060], [1.206,.54,.04], .141, .126)
  }

  // 头、发束和表情
  joint = 'head'
  band(skin,2.412,.34,.185,.204)
  ball(hair,0,2.92,-.075,.506,.555,.467,2)
  ball(skin,0,2.84,.037,.472,.501,.441,2)
  for (const s of [-1,1]) {
    ball(skin,.453*s,2.76,.012,.09,.135,.078)
    ball(gold,.479*s,2.635,.061,.039,.074,.04)
    ball(hair,.421*s,2.971,.119,.073,.227,.122)
    const x = .19*s
    ball('#301923',x,2.843,.443,.063,.088,.027).rotation.z=-s*.15
    ball('#fff1ce',x-.012,2.879,.464,.016)
    rod(hair,[s*.084,2.937,.476],[s*.278,2.99,.411],.024,.033)
  }
  ball(skin,0,2.746,.463,.054,.056,.051,0)
  rod('#743e32',[-.072,2.624,.437],[.075,2.627,.437],.011)
  band(shade,2.431,.146,.344,.408,.995)
  band(cloth,2.501,.125,.371,.385,1).rotation.z=-.109
  if (job === 'pendekar' || job === 'ranger') {
    band(dark,2.619,.252,.466,.358,1,0,.06)
    band(shade,2.739,.04,.468,.465,1,0,.06)
  }
  if (job === 'pendekar') {
    // 折叠头巾
    band(cloth,3.208,.272,.473,.553,.941)
    band(shade,3.117,.141,.546,.531,.96).rotation.z=.128
    band(gold,3.067,.031,.54,.531,.96).rotation.z=.128
    cut(cloth,[[-.496,3.166],[-.27,3.499],[.357,3.821],[.261,3.341],[.47,3.226],[-.191,3.051]],-.219,.61)
    cut(shade,[[-.474,3.173],[-.302,3.533],[.25,3.301],[-.164,3.139]],.406)
    cut(gold,[[-.29,3.482],[.342,3.826],[.331,3.762],[-.22,3.451]],.399)
    cut(cloth,[[-.49,3.183],[-.235,3.092],[.442,3.324],[.386,3.114],[-.087,3.023]],.482)
    jewel(-.208,3.174,.55,.099)
    // 蛇形短剑
    joint = 'handR'
    rod('#4d241b',[-.55,1.205,.413],[-.906,1.604,.447],.051)
    rod(weapon,[-1.06,1.526,.445],[-.773,1.773,.445],.042,.064)
    ball(weapon,-.534,1.193,.416,.081)
    const blade = [[-.891,1.557],[-1.067,1.891],[-1.277,2.007],[-1.302,2.208],[-1.598,2.584],[-1.5,2.239],[-1.446,2.06],[-1.236,1.945],[-1.171,1.722],[-1.05,1.554]]
    cut('#d1e8ed',blade,.416,.055)
    cut(weapon,[...blade.slice(0,5),[-1.37,2.158],[-1.35,2.031],[-1.113,1.841],[-1.01,1.581]],.475,.008)
    jewel(-.932,1.621,.49,.075,weapon)
  } else if (job === 'bomoh') {
    for (let i=0;i<3;i++) band(i===1?shade:cloth,3.14+i*.128,.182,.542-i*.059,.57-i*.059,.97).rotation.z=i===1?.16:-.085
    band(gold,3.083,.038,.575,.575,.97).rotation.z=-.085
    jewel(0,3.245,.53,.154)
    rod(weapon,[-.57,.047,.418],[-.995,2.69,.418],.036,.064)
    for(const s of [-1,1]) {
      rod(weapon,[-.99,2.56,.418],[-1+s*.283,2.851,.418],.081,.046)
      rod(weapon,[-1+s*.283,2.851,.418],[-1+s*.238,3.191,.418],.046,.003)
    }
    ball(gem,-1,2.971,.418,.151,.24,.151,0)
  } else if (job === 'ranger') {
    ball(shade,0,2.974,-.224,.615,.647,.503)
    band(cloth,3.236,.414,.341,.648,.973)
    band(gold,3.037,.03,.649,.654,.973)
    for(let i=0;i<3;i++) {
      ball(i===1?gold:cloth,.404+i*.079,3.52-i*.046,-.15,.075,.356,.061).rotation.z=-.44-i*.271
    }
    rod('#62372a',[-.497,.738,.333],[-1.166,2.995,.476],.048,.062)
    for (let i=0;i<6;i++) {
      const y=1.71+i*.224, x=-.497-(y-.738)*.297,z=.333+(y-.738)*.063
      rod(weapon,[x,y,z],[x-.022,y+.074,z+.004],.066)
    }
    rod(weapon,[-.53,.78,.333],[-.476,.623,.323],.066,.077)
  } else {
    ball(hair,0,3.037,-.292,.522,.539,.481)
    ball(hair,.255,3.472,-.184,.248,.256,.259)
    for(const s of [-1,1]) ball(hair,.19*s,3.228,.221,.365,.187,.269).rotation.z=-s*.447
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3
      ball(cloth,.394+.108*Math.sin(a),3.267+.108*Math.cos(a),.339,.077,.096,.061)
    }
    jewel(.394,3.267,.405,.073)
    rod(weapon,[-.859,1.04,.395],[-.519,1.605,.395],.05)
    ball('#28474a',-.907,1.019,.406,.264,.241,.23)
    band(weapon,1.171,.061,.237,.226,.95,-.908,.399)
    for(let i=0;i<5;i++)ball(i%2?gem:'#428d68',-1+i*.072,1.31+i*.023,.208,.07,.224,.067).rotation.z=.778-i*.235
  }

  return parts
}

export function createHero(config) {
  const pieces = heroParts(config)
  const model = new T.Group()
  for (const material of new Set(pieces.map(p => p.material))) {
    const parts = pieces.filter(p => p.material === material).map(p => {
      p.updateMatrix()
      const geometry = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry
      return geometry.applyMatrix4(p.matrix)
    })
    model.add(new T.Mesh(mergeGeometries(parts), material))
    parts.forEach(g => g.dispose())
  }
  return model
}
