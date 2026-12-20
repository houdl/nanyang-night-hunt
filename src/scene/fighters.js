import * as T from 'three'
import { RULES } from '../game/combat.ts'
import { CHARGE } from '../game/roles.ts'
import { heroParts } from './hero.js'
import { assembleOutfit, makeBones, ribbonAnchors, waveRibbons } from './skinning.js'

// 挂点都使用模型的静止坐标，每个实体独立记录倒地和受击时刻。
function rig(anchors, size) {
  const actor = new T.Group()
  const model = new T.Group()
  actor.add(model)
  model.scale.setScalar(size)
  const joints = makeBones(model, anchors)
  const bones = Object.values(joints)
  let fellAt, hp, lastHit = -Infinity
  function pose(state, time, animate) {
    const dead = state.action === 'dead'
    fellAt = dead ? (fellAt ?? time) : undefined
    const fall = dead ? T.MathUtils.smoothstep(time - fellAt, 0, .54) : 0
    if (state.hp < hp) lastHit = time
    if (dead || state.hp > hp || time < lastHit) lastHit = -Infinity
    hp = state.hp
    const recoil = 1 - T.MathUtils.smoothstep(time - lastHit, 0, .19)
    for (const joint of bones) joint.rotation.set(0, 0, 0, 'XYZ')
    animate(joints, state, time, fall, recoil)
    actor.updateMatrixWorld(true)
  }
  return { actor, model, joints, pose }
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
  footR: ['shinR', -.285, .17, 0],
  thighL: ['hips', .215, 1.25, 0],
  shinL: ['thighL', .28, .66, 0],
  footL: ['shinL', .285, .17, 0],
}

const toyolColors = {
  gold:   { skin:'#75c953', moss:'#399055', wine:'#91263c', belly:'#bdda67', hair:'#152431' },
  violet: { skin:'#a682ed', moss:'#6350a7', wine:'#542469', belly:'#e9abfe', hair:'#f1dbff' },
  shade:  { skin:'#48cdba', moss:'#167a78', wine:'#224367', belly:'#bdda67', hair:'#152431' },
}

function toyolParts({ skin, moss, wine, belly, hair }) {
  const parts = []
  const materials = new Map()
  const dark = '#152431', gold = '#ffbd4a', ivory = '#fff1ce'
  function piece(joint, color, geo, x, y, z) {
    const name = joint === 'eyes' ? 'eyeLight' : joint === 'loot' ? 'bagLight' : 'toyolSkin'
    const key = name + color
    if (!materials.has(key)) {
      materials.set(key, new T.MeshStandardMaterial({ name, color, flatShading:true, roughness:.71 }))
    }
    const part = new T.Mesh(geo, materials.get(key))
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
  ball('body', belly, 0, .65, .128, .208, .224, .147)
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
  ball('jaw', dark, 0, 1.064, .398, .218, .085, .049)
  ball('jaw', '#ef7e60', 0, 1.027, .428, .109, .037, .021)
  ball('head', moss, 0, 1.157, .402, .066, .046, .053)
  for (const s of [-1, 1]) {
    rod('head', moss, [s*.37,1.223,.024], [s*.747,1.478,-.098], .148, .005)
    rod('head', '#d19348', [s*.426,1.267,.1], [s*.693,1.451,-.044], .086, 0)
    loop('earrings', s*.482, 1.144, .072, .063)
    ball('earrings', gold, s*.482, 1.067, .072, .028, .041, .023)
    const x = s*.181
    ball('iris', dark, x, 1.264, .369, .162, .157, .073)
    ball('eyes', ivory, x, 1.266, .391, .14, .128, .073)
    ball('iris', dark, x-.028*s, 1.262, .453, .065, .091, .037)
    ball('iris', '#ffffff', x-.029, 1.305, .487, .023)
    rod('head', '#193234', [s*.045,1.337,.44], [s*.33,1.436,.352], .046, .027)
    rod('head', ivory, [s*.136,1.11,.438], [s*.117,.991,.464], .038, .003)
    rod('head', wine, [s*.26,1.078,.32], [s*.364,1.157,.272], .021, .012)
    rod('head', gold, [s*.288,1.055,.291], [s*.354,1.103,.27], .013, .005)
  }
  rod('head', wine, [0,1.439,.02], [0,1.534,.02], .433, .384)
  rod('head', gold, [0,1.521,.02], [0,1.538,.02], .397, .386)
  for (let i = -9; i <= 9; i++) {
    const a = i*PI/9.5
    const stone = piece('head', gold, new T.OctahedronGeometry(.041),
      .419*sin(a), 1.483, .02+.419*cos(a))
    stone.rotation.y = a
    stone.scale.set(.72,1,.46)
  }
  ball('head', gold, 0, 1.497, .433, .099, .105, .04)
  ball('head', wine, 0, 1.497, .469, .064, .07, .021)
  piece('head', '#fff7da', new T.OctahedronGeometry(.043), 0, 1.497, .488)
  for (const s of [-1, 0, 1]) {
    rod('head', hair, [s*.091,1.603,.078], [s*.163,1.869-.112*Math.abs(s),-.113], .106, .006)
  }

  for (const s of [-1, 1]) {
    const arm = s < 0 ? 'armR' : 'armL', leg = s < 0 ? 'legR' : 'legL'
    const knee = s < 0 ? 'kneeR' : 'kneeL'
    const elbow = s < 0 ? 'elbowR' : 'elbowL'
    const wrist = s < 0 ? 'wristR' : 'wristL'
    const bend = [s*.19,.242,.044]
    rod(leg, moss, [s*.149,.409,0], bend, .117, .092)
    ball(leg, moss, ...bend, .094)
    rod(knee, moss, bend, [s*.217,.081,0], .092, .071)
    ball(knee, skin, s*.217, .092, .055, .124, .092, .155)
    rod(arm, moss, [s*.224,.788,0], [s*.414,.564,.081], .127, .1)
    ball(elbow, moss, s*.414, .564, .081, .099)
    rod(elbow, skin, [s*.414,.564,.081], [s*.506,.365,.264], .098, .073)
    rod(elbow, gold, [s*.47,.426,.203], [s*.497,.376,.248], .106)
    ball(wrist, skin, s*.521, .335, .289, .115, .108, .127)
    for (let i = -1; i < 2; i++) {
      ball(knee, skin, s*.217+i*.064, .062, .168, .047, .051, .078)
      const x = s*.521+i*.063
      rod(wrist, ivory, [x,.324,.371], [x+i*.025,.233,.468], .038, .002)
    }
  }
  return parts
}

const toyolJoints = {
  hips: [null, 0, .399, 0],
  body: ['hips', 0, .488, 0],
  head: ['body', 0, .949, .056],
  eyes: ['head', 0, 1.26, .411],
  iris: ['eyes', 0, 1.26, .411],
  jaw: ['head', 0, 1.131, .392],
  earrings: ['head', 0, 1.203, .072],
  armR: ['body', -.221, .79, 0],
  armL: ['body', .221, .79, 0],
  elbowR: ['armR', -.414, .564, .081],
  elbowL: ['armL', .414, .564, .081],
  wristR: ['elbowR', -.521, .335, .289],
  wristL: ['elbowL', .521, .335, .289],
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
const weaponTurn = new T.Quaternion()

// 挂点相对握拳中心。武器模型与施放特效共用骨骼，转身或换握姿时仍能对齐。
const weapons = {
  pendekar: { tip:[-.908,1.204,.119], base:[-.242,.241,.135] },
  bomoh: { tip:[-.31,1.617,.108], base:[-.094,0,.108] },
  ranger: { tip:[-.493,1.675,.17], base:[.214,-.757,.013] },
  healer: { tip:[-.211,-.354,.337], base:[0,0,.085] },
}
const mouthpiece = new T.Vector3(...weapons.ranger.base)
const tubeAxis = new T.Vector3(...weapons.ranger.tip).sub(mouthpiece).normalize()
const tubeRoll = new T.Quaternion().setFromAxisAngle(tubeAxis,1.4)

// 反算腕部旋转，让武器的朝向独立于手臂抬起角度。
function orientWrist(joints, orientation) {
  forearm.copy(joints.armR.quaternion).multiply(joints.elbowR.quaternion).invert()
  joints.handR.quaternion.copy(orientation).premultiply(forearm)
}
function aimBlade(joints, yaw, roll, pitch = 0) {
  orientWrist(joints, weaponTurn.setFromEuler(bladeOrientation.set(pitch, yaw, roll, 'YXZ')))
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
  const handle = new T.Vector3(.078-.886*pull-.333*sweep+.29*present,
    .056+.727*pull-.426*sweep+.11*present, .485+.238*pull-.35*sweep+.22*flare+.21*present)
  reachHand(j.armR, j.elbowR, j.handR, handle, -1, stance)
  reachHand(j.armL, j.elbowL, j.handL, new T.Vector3(.512,-.198,.358), 1, stance)
  aimBlade(j, .79+(2.63-3.14*sweep+.38*present)*stance, .24+(1.396-1.22*sweep-.47*present)*stance)
}

// 展示时沿用静置的持械角度，轻微抬胸、抬腕、转头。长杖的下端始终在台面以上。
function previewHero(j, state, time) {
  const inhale = sin(time*2.63)
  j.body.position.y = .28 + .01*inhale
  j.body.rotation.x = .012*inhale
  j.body.rotation.y = .025*sin(time*1.43)
  j.head.rotation.set(-.014-.023*sin(time*2.63-.6), .077*sin(time*1.43-.8), .016*cos(time*2.21))
  j.armR.rotation.set(-.064-.028*inhale, 0, -.026)
  j.elbowR.rotation.x = -.06+.021*inhale
  j.handR.rotation.x = .11+.03*inhale
  j.armL.rotation.set(.048+.055*inhale, 0, .033+.025*inhale)
  j.elbowL.rotation.x = -.13-.046*inhale
  if (j.ribbon0) waveRibbons(j, state, time, 0)
}

// 按脚踝的目标轨迹反求大腿和膝盖转角。支撑期脚掌保持水平，蹬离地面后再抬膝。
function strideLeg(thigh, shin, foot, phase, hipHeight) {
  const swing = 1 - smooth(cos(phase), -.52, .79)
  const z = -.743*sin(phase)
  const drop = hipHeight - .17 - (.52+.17*sin(phase))*swing
  const upper = .59, lower = .49
  const length = Math.min(upper + lower, Math.hypot(z, drop))
  const knee = Math.acos(T.MathUtils.clamp((length**2-upper**2-lower**2)/(2*upper*lower), -1, 1))
  const bend = Math.atan2(lower*sin(knee), upper + lower*cos(knee))
  thigh.rotation.x = Math.atan2(-z, drop) - bend
  shin.rotation.x = knee
  foot.rotation.x = (.36+.53*sin(phase))*swing - thigh.rotation.x - knee
}

// 屈膝、弓步时用脚踝反向补偿膝关节，较低的一只靴子确定骨盆的高度。
function plantFeet(j) {
  function support(thigh, shin, foot) {
    const upper = thigh.rotation.x
    const lower = upper + shin.rotation.x
    const pitch = .38*Math.max(0, lower)
    foot.rotation.x = pitch - lower
    return .59*cos(upper) + .49*cos(lower) + .17*cos(pitch) + .33*sin(pitch)
  }
  j.hips.position.y = Math.max(support(j.thighR, j.shinR, j.footR), support(j.thighL, j.shinL, j.footL))
}

// 远程职业共用施法节拍。换重心、抬手、施放、余震分开，便于短连招与开场共用。
function castPose(j, job, { action, combo, charged, progress: t }) {
  const opening = action === 'draw', q = action === 'castQ', e = action === 'castE'
  const gather = job==='bomoh' && action==='attack' && charged
  const impact = opening ? .42 : gather ? CHARGE.release : .4
  const finish = opening ? .73 : gather ? impact+.12 : .55
  const hold = smooth(t,0,.2)*(1-smooth(t,finish,1))
  const extend = smooth(t,gather ? impact-.23 : .17,impact)
  const prep = hold*(1-extend), fire = hold*extend
  const recoil = smooth(t,impact,impact+.12)*(1-smooth(t,finish,.94))
  const settle = opening ? smooth(t,impact,.7) : 0
  const side = action !== 'attack' ? 0 : combo === 2 ? -1 : combo === 3 ? 0 : 1
  const strong = action === 'attack' && combo === 3 ? 1 : 0
  const crouch = .44*prep + (e && job === 'ranger' ? .94 : .21+.24*strong)*fire
  const step = .35*fire-.25*crouch
  j.thighL.rotation.x = -crouch-step
  j.thighR.rotation.x = -crouch+.65*step
  j.shinL.rotation.x = 1.51*crouch+.32*fire
  j.shinR.rotation.x = 1.49*crouch+.19*fire
  j.body.rotation.x += .18*prep + .1*fire - .12*recoil
  j.body.rotation.y += -.35*prep + .31*fire
  j.head.rotation.x += .1*prep - .12*fire
  const right = (x,y,z) => reachHand(j.armR,j.elbowR,j.handR,new T.Vector3(x,y,z),-1,hold)
  const left = (x,y,z) => reachHand(j.armL,j.elbowL,j.handL,new T.Vector3(x,y,z),1,hold)

  if (job === 'bomoh') {
    if (q) {
      // 举杖后顿地，另一只手平推缚阵。
      j.body.rotation.y -= .44*fire
      right(-.86, .76-.92*extend, .44)
      left(.16, .26+.31*extend, .48+.43*extend)
      aimBlade(j, .24*prep, -.09-.12*prep-.08*fire, .19+.29*prep-.21*fire)
    } else if (opening || e) {
      // 开场以斜弧挥开，召雷时高举杖头，面向天空。
      j.body.rotation.x -= .26*fire
      j.head.rotation.x -= (opening ? .01 : .3)*fire
      right(-.57-(opening ? .5 : .26)*extend, .18+(opening ? .55 : 1.18)*extend-.24*settle, .61-.28*extend)
      left(.15+.91*extend-.78*settle, .31+.21*extend, .46-.19*extend+.29*settle)
      aimBlade(j, .38*prep, -.09-.34*prep+(opening ? .47-.38*settle : -.08)*fire, .19+.91*prep+.12*fire)
    } else {
      // 三击依次斜推、平推、压杖，宝石朝向锁定目标。
      if(gather)j.body.rotation.x-=.18*prep
      j.body.rotation.z = -.15*side*prep-.06*strong*fire
      right(-.9+.41*extend, .54+.14*side-.1*extend+.48*strong, .35+.48*extend)
      left(.4+.53*extend,.43-.41*extend,.51-.65*extend)
      aimBlade(j, .04*fire, -.09+.34*side*prep-.1*fire, .19+.28*prep+(1.12+.17*strong)*fire-.19*recoil)
    }
  } else if (job === 'healer') {
    // 左手从篮中拈取药草。回春雾向两侧洒开，叶盾在胸前合臂。
    if (q || opening) {
      j.body.rotation.x -= .29*fire
      right(-.18-(q ? .9 : 1.08)*extend+.68*settle, .34+(q ? .72 : .43)*extend, .67-.29*extend+.31*settle)
      left(.02+1.08*extend,.25+.67*extend-.61*settle,.66-.28*extend)
      aimBlade(j, -.33*fire,.32*prep-.4*fire,-.49*fire)
    } else if (e) {
      j.body.rotation.y -= .91*fire
      j.head.rotation.z = -.09*fire
      right(-.86+.68*extend,.35+.31*extend,.35+.54*extend)
      left(.85-.92*extend,.36+.59*extend,.38+.33*extend)
      aimBlade(j, .24*fire, .91*fire, -.49*fire)
    } else {
      j.body.rotation.z = -.2*side*prep+.13*side*fire
      right(-.2-.16*extend,.36+(.15+.25*side+.28*strong)*extend,.67+.24*extend)
      left(.02+.96*extend,.25-.12*extend,.68-.68*extend)
      aimBlade(j, .32*fire, .38*prep+.49*fire, -1.08*fire+.19*recoil)
    }
  } else if (q || opening) {
    // 游侠收筒到身侧后挥出藤网，开场向外挑筒亮相。
    j.body.rotation.y -= .56*fire
    right(-.27-.74*extend+.29*settle,.4+.21*extend,.66-.32*extend+.25*settle)
    left(.74-.57*extend,.81-.41*extend+.38*settle,.31+.56*extend-.26*settle)
    aimBlade(j, .19*fire,.14*prep+.24*fire,.29+.7*prep+(opening ? -.16+.73*settle : 1.15)*fire)
  } else {
    // 右手滑到吹嘴，按嘴部和瞄准方向反解持筒点，左手托住前端。
    j.body.rotation.y -= .35*hold
    j.body.rotation.z = (.16*side-.04*strong)*hold
    j.head.rotation.x += .14*hold
    j.head.rotation.y = -j.body.rotation.y
    const aim = smooth(t,0,.32)*(1-smooth(t,.61,1))
    const mouth = new T.Vector3(0,.143,.56).applyQuaternion(j.head.quaternion).add(j.head.position)
    const direction = new T.Vector3(0,(e ? -.04 : -.16)+.1*recoil,1).normalize()
      .applyQuaternion(j.body.quaternion.clone().invert())
    const target = new T.Quaternion().setFromUnitVectors(tubeAxis,direction).multiply(tubeRoll)
    const slide = .64
    const grip = mouth.clone().sub(mouthpiece.clone().addScaledVector(tubeAxis,slide).applyQuaternion(target))
    reachHand(j.armR,j.elbowR,j.handR,grip,-1,aim)
    const support = mouth.addScaledVector(direction,.37)
    support.y -= .11
    reachHand(j.armL,j.elbowL,j.handL,support,1,aim)
    j.blowpipe.position.copy(tubeAxis).multiplyScalar(slide*aim)
    orientWrist(j, weaponTurn.setFromEuler(bladeOrientation.set(.29,0,0)).slerp(target,aim))
    return
  }
  j.head.rotation.y = -.86*j.body.rotation.y+.014
}

function animateHero(job, j, state, time, fall) {
  const { action, progress: t } = state
  const breath = .022 * sin(time*3)
  j.hips.position.y = 1.25
  j.body.position.y = .27 + (.012+.53*breath)*(1-fall)
  j.body.rotation.x = .035 + breath
  j.body.rotation.y = -.1
  j.head.rotation.x = -.04 - breath
  j.head.rotation.y = .1
  j.armR.rotation.x = -.13 - breath
  j.armL.rotation.x = .08 + breath
  j.elbowR.rotation.x = -.19
  j.elbowL.rotation.x = -.25
  const sword = job === 'pendekar'
  if (sword) {
    aimBlade(j, .79, .24)
    waveRibbons(j, state, time, fall)
  }
  if (j.blowpipe) j.blowpipe.position.set(0,0,0)

  const casting = !sword && (action === 'attack' || action === 'castQ' || action === 'castE' || action === 'draw')
  if (casting) {
    castPose(j, job, state)
  } else if (action === 'draw') {
    drawKris(j, t)
  } else if (action === 'run') {
    const phase = time*13.2, stride = sin(phase)
    j.hips.position.y = 1.064 + .13*stride**2
    strideLeg(j.thighR, j.shinR, j.footR, phase, j.hips.position.y)
    strideLeg(j.thighL, j.shinL, j.footL, phase+PI, j.hips.position.y)
    j.body.rotation.set(.22-.034*cos(phase*2), .23*stride, -.068*cos(phase))
    j.head.rotation.set(-.18+.019*cos(phase*2-.55), -.17*stride, .054*cos(phase))
    j.armR.rotation.x = -.64*stride
    j.armL.rotation.x = .78*stride
    j.elbowR.rotation.x = -.35-.18*stride
    j.elbowL.rotation.x = -.83+.24*stride
    if (sword) aimBlade(j, .57, .64 - stride*.23)
  } else if (action === 'attack' || action === 'counter') {
    // 命中时刻固定为动作的 40%，从起手到收势依次经过平斩、回斩、下劈。
    const overhead = action === 'attack' && state.combo === 3
    const reverse = action === 'attack' && state.combo === 2
    const weight = smooth(t, 0, .18)*(1-smooth(t,.65,1))
    const swing = (2*smooth(t,.21,.59)-1)*(reverse ? -1 : 1)
    const strike = sin(PI*smooth(t,.105,.695))
    const windup = smooth(t,0,.16)*(1-smooth(t,.2,.4))
    const recover = smooth(t,.43,.6)*(1-smooth(t,.6,.96))
    const twist = action === 'counter' ? 1.04 : .65
    j.body.rotation.set(.16*strike-.13*windup+.18*recover, (overhead ? .26 : swing*twist+.29)*weight, -.09*strike+.14*windup)
    j.head.rotation.set(-.13*strike, -.62*j.body.rotation.y, 0)
    j.armR.rotation.set(-.15 - (overhead ? 1.28-swing*1.05 : 1.05)*weight, .77*swing*weight, -.13*weight, 'YXZ')
    j.armL.rotation.set(.8*strike - .49*windup, 0, .32*weight)
    j.elbowR.rotation.x = -.18-.39*weight*(1-strike)-.44*windup+.16*recover
    j.thighL.rotation.x = -.5*strike-.44*windup-.43*recover
    j.shinL.rotation.x = .72*strike+.68*windup+.63*recover
    j.thighR.rotation.x = .38*strike-.41*windup-.15*recover
    j.shinR.rotation.x = .17*strike+.79*windup+.51*recover
    const yaw = overhead ? 1.48 : 1.48+.93*swing
    const roll = overhead ? .89+1.21*swing : .86+.42*swing
    aimBlade(j, .79+(yaw-.79)*weight, .24+(roll-.24)*weight)
  } else if (action === 'guard') {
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
    if (sword) aimBlade(j, .43, .11)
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
    j.head.rotation.set(.08*fall, -.45*fall, 0)
    if (sword) aimBlade(j, .64, .8)
    else j.hips.position.y += (job === 'healer' ? .17 : job === 'ranger' ? .11 : .04)*fall
  }
  if (!sword && !casting) {
    // 长兵器翻滚时横抱，奔跑时斜举，让杖尾避开地面。
    const tuck = action === 'dodge' ? sin(PI*t) : 0
    const run = action === 'run' ? 1 : 0
    if (job === 'healer') aimBlade(j,0,0,-.26*run)
    else {
      const staff = job === 'bomoh'
      const tilt = staff ? .19 : .29
      aimBlade(j,0,(staff ? -.09 : 0)+1.32*tuck,tilt*(1-fall)+.46*run)
    }
  }
  if (action !== 'run' && action !== 'dodge' && action !== 'dead') plantFeet(j)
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

// 技能共用屈膝动作。进度来自战斗状态，只用时间驱动饰品和轻微颤动。
function toyolSkill(j, {skill, action, progress:t, toyol}, time) {
  const windup=action==='windup', active=action==='pounce'
  const weight=windup ? smooth(t,0,.72) : active ? 1 : 1-smooth(t,.22,.94)
  let bend
  if (action==='guard') {
    bend=0
  } else if (skill==='slam') {
    // 起跳前压腿，越过最高点后双拳向下砸。冲击姿势一直保留到收招初段。
    const leap=active ? sin(PI*t) : 0
    const launch=windup ? 1-smooth(t,.84,1) : 0
    const impact=windup ? 0 : active ? smooth(t,.55,.98) : weight
    const lift=weight-impact
    bend=launch*weight+impact
    j.hips.position.y+=1.9*leap
    j.body.rotation.x+=.63*bend-.21*leap
    j.head.rotation.x-=.4*bend-.32*leap
    const swing=1.24*lift-.091*impact
    j.armR.rotation.set(-.78*lift-.71*impact,.26*lift,-swing)
    j.armL.rotation.set(-.78*lift-.71*impact,-.26*lift,swing)
    j.elbowR.rotation.x=j.elbowL.rotation.x=-.09*lift
    j.wristR.rotation.x=j.wristL.rotation.x=-.87*impact
    j.bag.rotation.x=-.81*leap+.55*bend
    j.legR.rotation.y=-.38*leap
    j.legL.rotation.y=.38*leap
    j.legR.rotation.x=j.legL.rotation.x=1.16*leap
    j.kneeR.rotation.x=j.kneeL.rotation.x=.93*leap
  } else if(skill==='blink') {
    // 闪现前俯身抱臂藏住胸口，现身时张爪，收势时保留屈膝。
    const spread=windup ? 0 : active ? 1-smooth(t,.13,1)*.68 : .32*weight
    const hide=windup ? weight : 0
    bend=.87*hide+.44*spread
    j.body.rotation.x+=.64*hide+.24*spread
    j.head.rotation.x-=.32*hide+.15*spread
    for(const side of [-1,1]){
      const arm=side<0 ? j.armR : j.armL
      const elbow=side<0 ? j.elbowR : j.elbowL
      arm.rotation.set(-.82*weight,-side*.17*hide,side*1.18*spread)
      elbow.rotation.set(-.34*weight,-side*1.3*hide,0)
    }
    j.bag.rotation.x=.52*hide-.43*spread
  } else if (skill==='curse') {
    // 双掌由头顶分向两侧，随后对拢，能量随双手回收到胸前。
    const cast=windup ? smooth(t,.84,1)*.54 : active ? .54+.46*smooth(t,0,.32) : weight
    const pull=windup ? 0 : active ? smooth(t,.26,.97) : weight
    const spread=weight-cast
    bend=.26*cast
    j.body.rotation.x+=-.28*spread+.24*cast-.44*pull
    j.head.rotation.x-=.22*spread-.18*pull
    for(const s of [-1,1]){
      const arm=s<0 ? j.armR : j.armL
      const elbow=s<0 ? j.elbowR : j.elbowL
      const wrist=s<0 ? j.wristR : j.wristL
      arm.rotation.set(-.64*spread-.57*cast-.17*pull,-s*(.09*spread+.19*pull),s*(1.17*spread+.86*cast-.76*pull))
      elbow.rotation.set(-.34*cast-.1*pull,-s*1.49*pull,0)
      wrist.rotation.set(-.99*weight+.92*pull,-s*.15*pull,s*.17*cast)
    }
    j.earrings.rotation.x+=.47*cast
    j.bag.rotation.z=.45*weight*sin(time*15)
  } else {
    // 身体先向右蓄力，髋、肩、肘依次转过正面。左臂回收抵消横扫的惯性。
    const sweep=windup ? smooth(t,.82,1)*.21 : active ? .21+.79*smooth(t,0,.81) : 1
    const turn=(2*sweep-1)*weight
    const reach=sin(PI*sweep)*weight
    bend=.46*weight
    j.hips.rotation.y=.37*turn
    j.body.rotation.set(.095+.2*weight,1.01*turn,-.19*reach,'YXZ')
    j.head.rotation.set(-.06-.14*weight,-.86*turn,.12*reach)
    j.armR.rotation.set(-1.07*weight,.48*weight,-.46*weight+.34*reach,'YXZ')
    j.elbowR.rotation.set(-.32*weight+.28*reach,.66*weight-.59*reach,0)
    j.wristR.rotation.set(.19*weight,.67*turn,-1.01*weight)
    j.armL.rotation.set(.76*reach,0,.41*weight)
    j.elbowL.rotation.x=-1.12*weight
    j.bag.rotation.z=-.73*turn
  }
  // 右爪越过胸前，左爪护住腹部。挡住刀后从交臂姿势拉开蓄力，接裂月爪。
  const brace=action==='guard' ? smooth(t,0,RULES.guardAt) :
    windup && toyol?.response==='riposte' ? 1-smooth(t,0,.36) : 0
  if(brace) {
    bend=T.MathUtils.lerp(bend,.58,brace)
    j.body.rotation.x+=.1*brace
    j.head.rotation.x-=.21*brace
    j.eyes.scale.y*=1-.32*brace
    reachHand(j.armR,j.elbowR,j.wristR,new T.Vector3(.12,.58,.465),-1,brace)
    reachHand(j.armL,j.elbowL,j.wristL,new T.Vector3(-.12,.32,.431),1,brace)
  }
  j.hips.position.y-=.119*bend
  j.legR.rotation.x-=.95*bend
  j.legL.rotation.x-=.95*bend
  j.legR.rotation.z=-.43*bend
  j.legL.rotation.z=.43*bend
  j.kneeR.rotation.x+=.99*bend
  j.kneeL.rotation.x+=.99*bend
}

function animateToyol(eyes, loot, j, state, time, fall, recoil) {
  const { action, progress: t, stealing, enraged } = state
  const running = action === 'chase' || action === 'flee'
  const stride = sin(time*(action === 'flee' || enraged ? 20 : 14))
  const charge = action === 'windup' ? smooth(t,0,.77) : 0
  const roar = action === 'arrival' ? sin(PI*smooth(t,.53,.83))
    : action === 'pounce' ? 1 : charge
  const blink = action === 'idle' ? 1 - smooth(Math.abs(time%3.19-2.8), 0, .094) : 0
  j.eyes.scale.y = (1 - .94*blink - .29*charge + .13*roar)*(1 - .52*recoil - .92*fall)
  j.jaw.scale.y = 1 + .54*roar + .12*sin(time*7) - .58*fall
  j.earrings.rotation.x = .19*sin(time*6) + (running ? .81+.36*stride : .28*roar)
  eyes.emissive.setHex(enraged ? 0xff3212 : 0xffaf29)
  eyes.emissiveIntensity = (enraged ? 1.4 : .57) + charge*(.73+.24*cos(time*19))
  eyes.color.setHex(enraged ? 0xff4e20 : 0xffeba3)
  loot.emissiveIntensity = (action === 'flee' || stealing) ? 1.1+.33*sin(time*11) : .1
  j.hips.position.y = .399
  j.body.rotation.x = .095
  j.head.rotation.x = -.074+.035*cos(time*4)
  if (action==='guard' || (action==='windup' || action==='pounce' || action==='recover') &&
    (state.skill==='slam' || state.skill==='curse' || state.skill==='claws' || state.skill==='blink')) {
    toyolSkill(j,state,time)
    if (state.skill==='curse') loot.emissiveIntensity+=.99*roar
  } else if (action === 'arrival') {
    landToyol(j, t)
  } else if (action === 'escape') {
    // 与偷能后奔跑的 flee 分开。原地合爪结印，回头确认退路，最后下蹲蓄势。
    const gather=smooth(t,0,.19),crouch=smooth(t,.66,1)
    const glance=sin(PI*smooth(t,.18,.73))
    const bend=.32*gather+.63*crouch
    j.hips.position.y-=.112*bend
    j.legL.rotation.x=j.legR.rotation.x=-.67*bend
    j.kneeL.rotation.x=j.kneeR.rotation.x=1.13*bend
    j.body.rotation.set(.09+.32*bend,-.46*glance,0)
    j.head.rotation.set(-.06-.37*bend,-.8*glance,.16*glance)
    reachHand(j.armR,j.elbowR,j.wristR,new T.Vector3(-.105,.31,.48),-1,gather)
    reachHand(j.armL,j.elbowL,j.wristL,new T.Vector3(.105,.31,.48),1,gather)
    j.bag.rotation.set(-.18*gather,.22*glance,.08*sin(PI*t*9))
    loot.emissiveIntensity=.24+1.74*t
    eyes.emissiveIntensity+=.88*t
  } else if (action === 'idle') {
    const wave = sin(time*3.4)
    j.body.rotation.y = .09*wave
    j.body.rotation.x += .03*wave
    j.head.rotation.y = -.07*wave
    j.armR.rotation.z = -.12-.05*wave
    j.armL.rotation.z = .12+.05*wave
    j.elbowR.rotation.x = -.18+.12*wave
    j.elbowL.rotation.x = -.18-.12*wave
    j.bag.rotation.x = .18*cos(time*3.4)
  } else if (running) {
    const push = cos(time*(action === 'flee' || enraged ? 20 : 14))
    j.hips.position.y += .039*stride**2 - .014*push
    j.body.rotation.set(.23, -.125*stride, .073*stride)
    const glance = action === 'flee' ? .7*sin(PI*t)**2 : 0
    j.head.rotation.set(-.22, .11*stride+glance, -.1*stride)
    j.bag.rotation.x = .33*Math.abs(stride)
    j.bag.rotation.z = .29*push
    j.legR.rotation.x = -.83*stride-.16
    j.legL.rotation.x = .83*stride-.16
    j.kneeR.rotation.x = .17 + .86*Math.max(0,push)
    j.kneeL.rotation.x = .17 + .86*Math.max(0,-push)
    j.armR.rotation.x = .78*stride
    j.armL.rotation.x = -.78*stride
    j.elbowR.rotation.x = -.54+.17*stride
    j.elbowL.rotation.x = -.54-.17*stride
  } else if (action === 'windup') {
    const shake = sin(time*41)*.037*charge
    const push = smooth(t,.83,1)
    j.hips.position.y -= .087*charge
    j.legR.rotation.set(-.51*charge, 0, -.39*charge)
    j.legL.rotation.set(-.51*charge, 0, .39*charge)
    j.kneeR.rotation.x = j.kneeL.rotation.x = .58*charge
    j.body.rotation.set(.53*charge+.14*push, shake, 0)
    j.head.rotation.set(-.43*charge-.22*push, shake, -.074*charge)
    j.armR.rotation.set(-.45*charge-.87*push, 0, -1.64*charge+.78*push)
    j.armL.rotation.set(-.45*charge-.87*push, 0, 1.64*charge-.78*push)
    j.elbowR.rotation.x = j.elbowL.rotation.x = -.57*charge+.45*push
    j.bag.rotation.z = .19*sin(time*17)*charge
    if (stealing) {
      j.armR.rotation.set(-1.12*charge-.46*push, .39*charge, 0)
      j.armL.rotation.set(-1.12*charge-.46*push, -.39*charge, 0)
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
    j.kneeR.rotation.x = .77*leap
    j.kneeL.rotation.x = .43*leap
    j.bag.rotation.x = -.72*leap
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
  // 命中时仅驱动上身后仰，脚和判定中心不动。
  j.body.rotation.x -= .22*recoil
  j.head.rotation.x -= .26*recoil
  j.head.rotation.z += .21*recoil
  j.bag.rotation.z += .53*recoil
}

export function createToyol(variant = 'gold') {
  const { actor, model, joints, pose } = rig(toyolJoints, 1)
  assembleOutfit(model, toyolParts(toyolColors[variant]), { joints })
  const body = model.getObjectByName('toyolSkin').material
  const eyes = model.getObjectByName('eyeLight').material
  const loot = model.getObjectByName('bagLight').material
  const animate = animateToyol.bind(null, eyes, loot)
  loot.emissive.setHex(variant==='violet' ? 0xcf95ff : 0x1afeea)
  if (variant==='shade') {
    // 发光部件仍写入不透明深度，半透明躯壳保留瞳孔、獠牙与金饰的遮挡。
    body.transparent = true
    body.emissive.setHex(0x0a554f)
  }
  return {
    actor,
    update(boss, time) {
      // 错开呼吸、眨眼与步幅，不改变蓄力和扑击的判定进度。
      pose(boss, variant==='violet' ? time+.71 : time, animate)
      if (variant==='violet') {
        eyes.color.setHex(boss.enraged ? 0xff386b : 0xe5b8ff)
        eyes.emissive.setHex(boss.enraged ? 0xff1264 : 0xb042ff)
      } else if (variant==='shade') {
        body.opacity = .86 + .04*sin(time*5)
        body.emissiveIntensity = .29 + .06*sin(time*6)
        eyes.color.setHex(0x9cfff4)
        eyes.emissive.setHex(0x16ffde)
        eyes.emissiveIntensity = boss.action === 'dead' ? 0 : 1.26 + .17*cos(time*7)
      }
    },
  }
}

// 分身只在需要时创建，关节、材质和倒地计时均不与本体共享。
export function createShade() {
  return createToyol('shade')
}

// 预览与实战共用职业装束，组队时各自维护动作与倒地进度。
export function createSwordsman(appearance, battle = true) {
  const job = appearance.job ?? 'pendekar'
  const anchors = job === 'pendekar' ? ribbonAnchors(heroJoints)
    : battle && job === 'ranger' ? { ...heroJoints, blowpipe:['handR',-.69,1.38,.31] } : heroJoints
  const playerRig = rig(anchors, battle ? .59 : 1)
  const parts = heroParts({ ...appearance, job }, battle)
  assembleOutfit(playerRig.model, parts, { joints: playerRig.joints, anchors, cloth: appearance.cloth })
  const animate = battle ? animateHero.bind(null,job) : previewHero
  const bladeTip = new T.Object3D(), bladeBase = new T.Object3D()
  bladeTip.position.set(...weapons[job].tip)
  bladeBase.position.set(...weapons[job].base)
  const grip = playerRig.joints.blowpipe ?? playerRig.joints.handR
  grip.add(bladeTip, bladeBase)
  return {
    hero: playerRig.actor,
    bladeTip, bladeBase,
    update(player, time) {
      playerRig.pose(player, time, animate)
    },
  }
}

export function createFighters(appearance) {
  const swordsman = createSwordsman(appearance)
  const bossRig = createToyol()
  return {
    ...swordsman,
    toyol: bossRig.actor,
    update(player, boss, time) {
      swordsman.update(player, time)
      bossRig.update(boss, time)
    },
  }
}
