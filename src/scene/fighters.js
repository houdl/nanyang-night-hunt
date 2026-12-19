import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { heroParts } from './hero.js'

// 挂点都使用模型的静止坐标。把颜色烘焙进顶点，每个可动关节只需画一次。
function rig(parts, anchors, size) {
  const actor = new T.Group()
  const model = new T.Group()
  actor.add(model)
  model.scale.setScalar(size)
  const joints = {}
  const surface = new T.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: .71 })
  for (const [name, [parent, x, y, z]] of Object.entries(anchors)) {
    const joint = new T.Group()
    joint.name = name
    joint.position.set(x, y, z)
    if (parent) {
      const [, px, py, pz] = anchors[parent]
      joint.position.x -= px
      joint.position.y -= py
      joint.position.z -= pz
    }
    joints[name] = joint
    const parentJoint = joints[parent] ?? model
    parentJoint.add(joint)
    const pieces = parts.filter(p => p.name === name).map(p => {
      p.updateMatrix()
      const geo = p.geometry.index ? p.geometry.toNonIndexed() : p.geometry
      const colors = new Float32Array(geo.attributes.position.count * 3)
      for (let i = 0; i < colors.length; i += 3) p.material.color.toArray(colors, i)
      geo.setAttribute('color', new T.BufferAttribute(colors, 3))
      return geo.applyMatrix4(p.matrix).translate(-x, -y, -z)
    })
    if (pieces.length) {
      joint.add(new T.Mesh(mergeGeometries(pieces), surface))
      pieces.forEach(g => g.dispose())
    }
  }
  const bones = Object.values(joints)
  let fellAt
  function pose(state, time, animate) {
    const dead = state.action === 'dead'
    fellAt = dead ? (fellAt ?? time) : undefined
    const fall = dead ? T.MathUtils.smoothstep(time - fellAt, 0, .54) : 0
    for (const joint of bones) joint.rotation.set(0, 0, 0, 'XYZ')
    animate(joints, state, time, fall)
  }
  return { actor, joints, pose }
}

const heroJoints = {
  hips: [null, 0, 1.25, 0],
  body: ['hips', 0, 1.52, 0],
  head: ['body', 0, 2.47, 0],
  armR: ['body', -.43, 2.21, 0],
  elbowR: ['armR', -.59, 1.81, .01],
  handR: ['elbowR', -.69, 1.38, .31],
  armL: ['body', .43, 2.21, 0],
  elbowL: ['armL', .59, 1.81, .01],
  handL: ['elbowL', .69, 1.38, .31],
  thighR: ['hips', -.215, 1.25, 0],
  shinR: ['thighR', -.28, .66, 0],
  thighL: ['hips', .215, 1.25, 0],
  shinL: ['thighL', .28, .66, 0],
}

function toyolParts(shade) {
  const parts = []
  const materials = new Map()
  const skin = shade ? '#48cdba' : '#75c953', moss = shade ? '#167a78' : '#399055'
  const wine = shade ? '#224367' : '#91263c'
  const dark = '#152431', gold = '#ffbd4a', ivory = '#fff1ce'
  function piece(joint, color, geo, x, y, z) {
    if (!materials.has(color)) materials.set(color, new T.MeshBasicMaterial({ color }))
    const part = new T.Mesh(geo, materials.get(color))
    part.name = joint
    part.position.set(x, y, z)
    parts.push(part)
    return part
  }
  function ball(joint, color, x, y, z, w, h = w, d = w) {
    const part = piece(joint, color, new T.IcosahedronGeometry(1, 1), x, y, z)
    part.scale.set(w, h, d)
    return part
  }
  function rod(joint, color, a, b, r1, r2 = r1) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b)
    const middle = start.clone().lerp(end, .5)
    const geo = new T.CylinderGeometry(r2, r1, start.distanceTo(end), 9)
    piece(joint, color, geo, middle.x, middle.y, middle.z)
      .quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), end.sub(start).normalize())
  }
  function loop(joint, x, y, z, radius) {
    piece(joint, gold, new T.TorusGeometry(radius, .014, 5, 12), x, y, z)
  }

  // 深色腰布、垂下的金币与背后装窃取能量的荷包。
  ball('body', moss, 0, .694, 0, .286, .329, .219)
  ball('body', '#bdda67', 0, .65, .128, .208, .224, .147)
  rod('body', dark, [0,.31,0], [0,.51,0], .274, .237)
  rod('body', wine, [0,.416,0], [0,.54,0], .294, .289)
  rod('body', gold, [0,.432,0], [0,.455,0], .296)
  for (let i = 0; i < 7; i++) {
    const a = (i - 3) * .396
    const x = .29 * Math.sin(a), z = .29 * Math.cos(a)
    ball('body', gold, x, .422, z, .052, .072, .018).rotation.y = a
  }
  rod('body', '#4f2730', [-.24,.91,.115], [.2,.53,.215], .041)
  ball('body', gold, 0, .746, .266, .079, .079, .025)
  ball('bag', '#5a2451', .13, .658, -.236, .239, .242, .217)
  rod('bag', wine, [.13,.797,-.269], [.13,.925,-.269], .104, .186)
  rod('bag', gold, [.13,.796,-.269], [.13,.832,-.269], .157)
  loop('bag', .13, .663, -.446, .099)
  ball('loot', '#55fddf', .13, .663, -.451, .085, .084, .052)

  // 前倾大头，翘耳，额带下的大眼睛和两颗小虎牙。
  ball('head', skin, 0, 1.276, .034, .465, .413, .371)
  ball('head', skin, 0, 1.072, .173, .334, .232, .247)
  ball('head', '#234936', 0, 1.064, .394, .213, .081, .04)
  ball('head', '#ef7e60', 0, 1.029, .415, .105, .038, .023)
  ball('head', '#569e43', 0, 1.157, .402, .066, .046, .053)
  for (const s of [-1, 1]) {
    rod('head', moss, [s*.37,1.223,.024], [s*.747,1.478,-.098], .148, .005)
    rod('head', '#d19348', [s*.426,1.267,.1], [s*.693,1.451,-.044], .086, 0)
    loop('head', s*.482, 1.144, .072, .063)
    const x = s*.181
    ball('head', dark, x, 1.264, .369, .162, .157, .073)
    ball('eyes', ivory, x, 1.266, .391, .14, .128, .073)
    ball('head', dark, x-.028*s, 1.262, .453, .065, .091, .037)
    ball('head', '#ffffff', x-.029, 1.305, .487, .023)
    rod('head', '#193234', [s*.045,1.337,.44], [s*.33,1.436,.352], .046, .027)
    rod('head', ivory, [s*.136,1.11,.425], [s*.117,1.009,.451], .034, .003)
    for (let i = 0; i < 2; i++) ball('head', moss, s*(.288+.037*i), 1.115+.035*i, .303, .019)
  }
  rod('head', wine, [0,1.439,.02], [0,1.534,.02], .433, .384)
  ball('head', gold, 0, 1.497, .433, .096, .095, .04)
  ball('head', wine, 0, 1.497, .475, .037)
  for (const s of [-1, 0, 1]) {
    rod('head', dark, [s*.091,1.603,.078], [s*.163,1.869-.112*Math.abs(s),-.113], .106, .006)
  }

  for (const s of [-1, 1]) {
    const arm = s < 0 ? 'armR' : 'armL', leg = s < 0 ? 'legR' : 'legL'
    const knee = s < 0 ? 'kneeR' : 'kneeL'
    const bend = [s*.19,.242,.044]
    rod(leg, moss, [s*.149,.409,0], bend, .117, .092)
    ball(leg, moss, ...bend, .094)
    rod(knee, moss, bend, [s*.217,.081,0], .092, .071)
    ball(knee, skin, s*.217, .092, .055, .124, .092, .155)
    rod(arm, moss, [s*.224,.788,0], [s*.414,.564,.081], .127, .1)
    rod(arm, skin, [s*.414,.564,.081], [s*.506,.365,.264], .098, .073)
    rod(arm, gold, [s*.47,.426,.203], [s*.497,.376,.248], .106)
    ball(arm, skin, s*.521, .335, .289, .115, .108, .127)
    for (let i = -1; i < 2; i++) {
      ball(knee, skin, s*.217+i*.064, .062, .168, .047, .051, .078)
      const x = s*.521+i*.063
      rod(arm, ivory, [x,.324,.371], [x+i*.025,.233,.468], .038, .002)
    }
  }
  return parts
}

const toyolJoints = {
  hips: [null, 0, .399, 0],
  body: ['hips', 0, .488, 0],
  head: ['body', 0, .949, .056],
  eyes: ['head', 0, 1.26, .411],
  armR: ['body', -.221, .79, 0],
  armL: ['body', .221, .79, 0],
  legR: ['hips', -.149, .409, 0],
  legL: ['hips', .149, .409, 0],
  kneeR: ['legR', -.19, .242, .044],
  kneeL: ['legL', .19, .242, .044],
  bag: ['body', .13, .792, -.269],
  loot: ['bag', .13, .663, -.451],
}

const { sin, cos, PI } = Math
const smooth = T.MathUtils.smoothstep
const bladeOrientation = new T.Euler()
const forearm = new T.Quaternion()

// 右手握柄跟随手肘移动。反算腕部旋转，让剑尖的挥砍方向独立于手臂抬起角度。
function aimBlade(joints, yaw, roll) {
  forearm.copy(joints.armR.quaternion).multiply(joints.elbowR.quaternion).invert()
  joints.handR.quaternion.setFromEuler(bladeOrientation.set(0, yaw, roll, 'YXZ')).premultiply(forearm)
}

// 两段手臂的长度固定。按握把位置解出肘部弯曲，拔剑时手腕沿鞘滑出。
function reachHand(arm, elbow, hand, grip, side, weight) {
  const shoulder = grip.sub(arm.position)
  const a = elbow.position.length(), b = hand.position.length()
  const d = Math.min(shoulder.length(), a+b)
  const along = (d*d + a*a - b*b)/(2*d)
  const axis = shoulder.normalize()
  const bend = new T.Vector3(side, -.4, .16).projectOnPlane(axis).normalize()
  const upper = bend.multiplyScalar(Math.sqrt(Math.max(0, a*a-along*along))).addScaledVector(axis, along)
  const lower = axis.multiplyScalar(d).sub(upper)
  const turn = new T.Quaternion().setFromUnitVectors(elbow.position.clone().normalize(), upper.normalize())
  arm.quaternion.slerp(turn, weight)
  lower.applyQuaternion(turn.invert())
  turn.setFromUnitVectors(hand.position.clone().normalize(), lower.normalize())
  elbow.quaternion.slerp(turn, weight)
}

function drawKris(j, t) {
  const pull = smooth(t, .105, .313)
  const sweep = smooth(t, .31, .50)
  const flare = sin(PI*sweep)
  const present = smooth(t, .48, .67)
  const stance = 1-smooth(t, .765, 1)
  const crouch = 1-smooth(t, .18, .46)
  j.hips.position.y -= .107*crouch
  j.thighR.rotation.x = -.57*crouch
  j.thighL.rotation.x = -.67*crouch
  j.shinR.rotation.x = .64*crouch
  j.shinL.rotation.x = .83*crouch
  j.body.rotation.x += .21*crouch - .09*flare
  j.body.rotation.y += (.43 - .88*sweep + .36*present)*stance
  j.body.rotation.z = -.11*flare
  j.head.rotation.x += .15*crouch - .12*flare
  j.head.rotation.y -= (.36 - .74*sweep + .32*present)*stance
  // 坐标以躯干挂点为原点。左手按住鞘口，右手把剑抽至肩前，再旋腕向外挥。
  const handle = new T.Vector3(.12-.886*pull-.375*sweep+.29*present,
    .11+.727*pull-.48*sweep+.11*present, .475+.238*pull-.34*sweep+.22*flare+.21*present)
  reachHand(j.armR, j.elbowR, j.handR, handle, -1, stance)
  reachHand(j.armL, j.elbowL, j.handL, new T.Vector3(.512,-.198,.358), 1, stance)
  aimBlade(j, .79+(2.63-3.14*sweep+.38*present)*stance, .24+(1.396-1.22*sweep-.47*present)*stance)
}

function animateHero(j, state, time, fall) {
  const { action, progress: t } = state
  const breath = .022 * sin(time*3)
  j.hips.position.y = 1.25
  j.body.rotation.x = .035 + breath
  j.body.rotation.y = -.1
  j.head.rotation.x = -.04 - breath
  j.head.rotation.y = .1
  j.armR.rotation.x = -.13 - breath
  j.armL.rotation.x = .08 + breath
  j.elbowR.rotation.x = -.19
  j.elbowL.rotation.x = -.25
  aimBlade(j, .79, .24)

  if (action === 'draw') {
    drawKris(j, t)
  } else if (action === 'run') {
    const phase = time*13, stride = sin(phase)
    j.hips.position.y -= .044 * stride**2
    j.body.rotation.set(.19, -.19*stride, .026*cos(phase))
    j.head.rotation.set(-.16, .15*stride, 0)
    j.thighR.rotation.x = -.69*stride-.18
    j.thighL.rotation.x = .69*stride-.18
    j.shinR.rotation.x = .16 + .96*Math.max(0, cos(phase))
    j.shinL.rotation.x = .16 + .96*Math.max(0, -cos(phase))
    j.armR.rotation.x = .61*stride
    j.armL.rotation.x = -.72*stride
    j.elbowL.rotation.x = -.62
    aimBlade(j, .44, .69 + stride*.26)
  } else if (action === 'attack' || action === 'counter') {
    // 命中时刻固定为动作的 40%，从起手到收势依次经过平斩、回斩、下劈。
    const overhead = action === 'attack' && state.combo === 3
    const reverse = action === 'attack' && state.combo === 2
    const weight = smooth(t, 0, .16)*(1-smooth(t,.71,1))
    const swing = (2*smooth(t,.16,.64)-1)*(reverse ? -1 : 1)
    const strike = sin(PI*smooth(t,.11,.72))
    const twist = action === 'counter' ? 1.04 : .65
    j.hips.position.y -= strike*.045
    j.body.rotation.set(.16*strike, (overhead ? .26 : swing*twist+.29)*weight, -.09*strike)
    j.head.rotation.set(-.13*strike, -.62*j.body.rotation.y, 0)
    j.armR.rotation.set(-.15 - (overhead ? 1.28-swing*1.05 : 1.05)*weight, .77*swing*weight, -.13*weight, 'YXZ')
    j.armL.rotation.set(.8*strike, 0, .32*weight)
    j.elbowR.rotation.x = -.18-.39*weight*(1-strike)
    j.thighL.rotation.x = -.5*strike
    j.shinL.rotation.x = .72*strike
    j.thighR.rotation.x = .38*strike
    j.shinR.rotation.x = .17*strike
    const yaw = overhead ? 1.48 : 1.48+.93*swing
    const roll = overhead ? .89+1.21*swing : .86+.42*swing
    aimBlade(j, .79+(yaw-.79)*weight, .24+(roll-.24)*weight)
  } else if (action === 'guard') {
    j.hips.position.y -= .03
    j.body.rotation.set(.14, .24, -.036)
    j.head.rotation.y = -.2
    j.armR.rotation.set(-.69, .31, -.1)
    j.elbowR.rotation.x = -.87
    j.armL.rotation.set(-.84, -.21, .01)
    j.elbowL.rotation.x = -.85
    j.thighL.rotation.x = -.53
    j.thighR.rotation.x = -.35
    j.shinL.rotation.x = .82
    j.shinR.rotation.x = .76
    aimBlade(j, 2.92, .61)
  } else if (action === 'dash') {
    j.hips.position.y -= .15
    j.body.rotation.set(.48, .56, -.17)
    j.head.rotation.set(-.32, -.32, 0)
    j.armR.rotation.set(-1.61, -.28, -.08)
    j.armL.rotation.x = 1.28
    j.thighL.rotation.x = -.8
    j.shinL.rotation.x = 1.23
    j.thighR.rotation.x = .65
    j.shinR.rotation.x = .22
    aimBlade(j, 1.02, .38)
  } else if (action === 'dodge') {
    const tuck = sin(t*PI), angle = 2*PI*smooth(t,.05,.99)
    // 围绕收膝后的重心翻滚，越过肩部时把髋部抬高。
    const land = smooth(t,.39,.56)*(1-smooth(t,.56,.82))
    j.hips.position.y += tuck*(.19 + .52*(1-cos(angle)) + .67*sin(angle)) - .41*land
    j.hips.rotation.x = angle
    j.body.rotation.x = .85*tuck
    j.head.rotation.x = .58*tuck
    j.thighR.rotation.x = -1.48*tuck
    j.thighL.rotation.x = -1.31*tuck
    j.shinR.rotation.x = j.shinL.rotation.x = 1.87*tuck
    j.armR.rotation.x = j.armL.rotation.x = -.91*tuck
    aimBlade(j, .43, .11)
  } else if (action === 'hurt') {
    const kick = sin(PI*Math.sqrt(t))
    j.body.rotation.set(-.44*kick, .22*kick, .18*kick)
    j.head.rotation.x = -.26*kick
    j.armL.rotation.z = .76*kick
    j.armR.rotation.z = -.57*kick
  } else if (action === 'dead') {
    j.hips.position.y -= .733*fall - .14*sin(PI*fall)
    j.hips.rotation.x = -1.57*fall
    j.armR.rotation.z = -.67*fall
    j.armL.rotation.z = .84*fall
    j.body.rotation.x = 0
    j.head.rotation.set(.08*fall, .45*fall, 0)
    aimBlade(j, .64, .8)
  }
}

function landToyol(j, t) {
  // 垂直位移由镜头场景控制。双脚在 40% 着地，再屈膝卸力、仰头挑衅。
  const air = 1-smooth(t,.22,.4)
  const bend = smooth(t,.4,.48)*(1-smooth(t,.55,.75))
  const reach = smooth(t,.556,.71)*(1-smooth(t,.81,1))
  const snarl = sin(PI*smooth(t,.53,.83))
  const arms = 1-smooth(t,.24,.49)
  j.hips.position.y -= .119*bend
  j.legR.rotation.set(-.98*air-.95*bend, 0, -.36*air-.43*bend)
  j.legL.rotation.set(.32*air-.95*bend, 0, .44*air+.43*bend)
  j.kneeR.rotation.x = 1.49*air + .99*bend
  j.kneeL.rotation.x = .76*air + .99*bend
  j.body.rotation.x += .27*air + .71*bend - .24*snarl
  j.body.rotation.y = -.36*air + .26*reach
  j.head.rotation.x += -.23*air + .18*bend - .53*snarl
  j.head.rotation.y = .22*air - .24*reach
  j.head.rotation.z = .16*reach
  j.armR.rotation.set(-.45*arms + .56*bend - 1.21*reach, .16*reach, -1.72*arms-.32*bend-.72*reach)
  j.armL.rotation.set(-.64*arms + .56*bend - .28*reach, 0, 1.26*arms+.32*bend+.89*reach)
  j.bag.rotation.x = -.54*air + .47*bend + .27*sin(t*37)*reach
}

function animateToyol(j, state, time, fall) {
  const { action, progress: t, stealing, enraged } = state
  const running = action === 'chase' || action === 'flee'
  const stride = sin(time*(action === 'flee' || enraged ? 20 : 14))
  const eyes = j.eyes.children[0].material, loot = j.loot.children[0].material
  eyes.emissive.setHex(enraged ? 0xff3212 : 0xffaf29)
  eyes.emissiveIntensity = enraged ? 1.4 : .57
  eyes.color.setHex(enraged ? 0xff4e20 : 0xffeba3)
  loot.emissiveIntensity = (action === 'flee' || stealing) ? 1.1+.33*sin(time*11) : .1
  j.hips.position.y = .399
  j.body.rotation.x = .095
  j.head.rotation.x = -.074+.035*cos(time*4)
  if (action === 'arrival') {
    landToyol(j, t)
  } else if (action === 'idle') {
    const wave = sin(time*3.4)
    j.body.rotation.y = .09*wave
    j.head.rotation.y = -.07*wave
    j.armR.rotation.z = -.12-.05*wave
    j.armL.rotation.z = .12+.05*wave
  } else if (running) {
    j.hips.position.y += .071 * stride**2
    j.body.rotation.set(.23, -.125*stride, .073*stride)
    j.head.rotation.set(-.22, .11*stride, -.1*stride)
    j.bag.rotation.x = .29 * Math.abs(stride)
    j.legR.rotation.x = -.83*stride
    j.legL.rotation.x = .83*stride
    j.armR.rotation.x = .78*stride
    j.armL.rotation.x = -.78*stride
  } else if (action === 'windup') {
    const charge = smooth(t,0,.76)
    const shake = sin(time*41)*.032*charge
    j.hips.position.y -= .087*charge
    j.legR.rotation.z = -.58*charge
    j.legL.rotation.z = .58*charge
    j.body.rotation.set(.53*charge, shake, 0)
    j.head.rotation.set(-.43*charge, shake, -.074*charge)
    j.armR.rotation.set(-.45*charge, 0, -1.64*charge)
    j.armL.rotation.set(-.45*charge, 0, 1.64*charge)
    if (stealing) {
      j.armR.rotation.set(-1.63*charge, .39*charge, 0)
      j.armL.rotation.set(-1.63*charge, -.39*charge, 0)
    }
  } else if (action === 'pounce') {
    const leap = sin(PI*t)
    j.hips.position.y += .38*leap
    j.body.rotation.x = .68+.31*leap
    j.head.rotation.x = -.72
    j.armR.rotation.set(-1.87, .21, -.049)
    j.armL.rotation.set(-1.87, -.21, .049)
    j.legR.rotation.x = 1.42*leap
    j.legL.rotation.x = 1.18*leap
  } else if (action === 'recover' || action === 'stunned') {
    const dizzy = action === 'stunned'
    const slump = 1-smooth(t,.65,1)
    j.hips.position.y -= (dizzy ? .05 : .12)*slump
    j.legR.rotation.x = j.legL.rotation.x = -.86*slump
    j.body.rotation.set(.59*slump, 0, dizzy ? .21*sin(time*9)*slump : 0)
    j.head.rotation.set(.15*slump, .17*cos(time*8)*slump, .2*slump)
    j.armR.rotation.x = j.armL.rotation.x = dizzy ? .63 : -.55
  } else if (action === 'dead') {
    j.hips.position.y += .067*fall
    j.hips.rotation.x = -1.566*fall
    j.body.rotation.x = 0
    j.head.rotation.set(0, .55*fall, 0)
    j.armR.rotation.z = -.97*fall
    j.armL.rotation.z = .78*fall
    eyes.emissiveIntensity = 0
    loot.emissiveIntensity = 0
  }
}

function toyolRig(shade = false) {
  const bossRig = rig(toyolParts(shade), toyolJoints, 1)
  // 眼睛、荷包宝石单独发光，不能共享身体的材质。
  for (const key of ['eyes', 'loot']) {
    const part = bossRig.joints[key].children[0]
    part.material = part.material.clone()
  }
  bossRig.joints.loot.children[0].material.emissive.setHex(0x1afeea)
  return bossRig
}

// 分身只在需要时创建，关节、材质和倒地计时均不与本体共享。
export function createShade() {
  const { actor, joints, pose } = toyolRig(true)
  const body = joints.body.children[0].material
  const eyes = joints.eyes.children[0].material
  body.transparent = true
  body.emissive.setHex(0x0a554f)
  return {
    actor,
    update(boss, time) {
      pose(boss, time, animateToyol)
      body.opacity = .69 + .07*sin(time*5)
      body.emissiveIntensity = .42 + .09*sin(time*6)
      eyes.color.setHex(0x74ffef)
      eyes.emissive.setHex(0x16ffde)
      eyes.emissiveIntensity = boss.action === 'dead' ? 0 : 1.21 + .17*cos(time*7)
    },
  }
}

// 双人时只追加一套剑客关节和挂点。两位剑客独立维护姿势、配色与倒地进度。
export function createSwordsman(appearance) {
  const playerRig = rig(heroParts({ ...appearance, job: 'pendekar' }, true), heroJoints, .59)
  // 刃尖、护手在握柄坐标系中的实际位置。光轨随关节、世界朝向和模型缩放移动。
  const bladeTip = new T.Object3D(), bladeBase = new T.Object3D()
  bladeTip.position.set(-.908, 1.204, .119)
  bladeBase.position.set(-.242, .241, .135)
  playerRig.joints.handR.add(bladeTip, bladeBase)
  return {
    hero: playerRig.actor,
    bladeTip, bladeBase,
    update(player, time) {
      playerRig.pose(player, time, animateHero)
    },
  }
}

export function createFighters(appearance) {
  const swordsman = createSwordsman(appearance)
  const bossRig = toyolRig()
  return {
    ...swordsman,
    toyol: bossRig.actor,
    update(player, boss, time) {
      swordsman.update(player, time)
      bossRig.pose(boss, time, animateToyol)
    },
  }
}
