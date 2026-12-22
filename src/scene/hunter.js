import * as T from 'three'
import { CHARGE } from '../game/rules.ts'
import { heroParts } from './hero.js'
import { assembleOutfit, makeBones, ribbonAnchors, waveRibbons } from './skinning.js'

// 挂点都使用模型的静止坐标，每个实体独立记录倒地和受击时刻。
export function rig(anchors, size) {
  const actor = new T.Group()
  const model = new T.Group()
  actor.add(model)
  model.scale.setScalar(size)
  const joints = makeBones(model, anchors)
  const bones = Object.values(joints)
  let fellAt, hp, lastHit = -Infinity
  function pose(state, time, animate, targetHeight) {
    const dead = state.action === 'dead'
    fellAt = dead ? (fellAt ?? time) : undefined
    const fall = dead ? T.MathUtils.smoothstep(time - fellAt, 0, .54) : 0
    if (state.hp < hp) lastHit = time
    if (dead || state.hp > hp || time < lastHit) lastHit = -Infinity
    hp = state.hp
    const recoil = 1 - T.MathUtils.smoothstep(time - lastHit, 0, .19)
    for (const joint of bones) joint.rotation.set(0, 0, 0, 'XYZ')
    animate(joints, state, time, fall, recoil, targetHeight)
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
export function reachHand(arm, elbow, hand, grip, side, weight) {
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

function animateHero(job, j, state, time, fall, recoil, targetHeight) {
  const { action, progress: t } = state
  // 平斩的刃尖约高 1.2 米。跟随目标高度分配上身、肩肘和手腕的仰角，双脚仍落地。
  const lift=targetHeight===undefined?0:T.MathUtils.clamp(targetHeight-1.2,-.3,.99)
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
    const raise=lift*strike
    j.body.rotation.x-=.19*raise
    j.armR.rotation.x-=.6*raise
    j.head.rotation.x-=.09*raise
    aimBlade(j, .79+(yaw-.79)*weight, .24+(roll-.24)*weight-.65*raise)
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
    j.body.rotation.x-=.18*lift
    j.armR.rotation.x-=.55*lift
    aimBlade(j, 1.02, .38-.65*lift)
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
    update(player, time, targetHeight) {
      playerRig.pose(player, time, animate, targetHeight)
    },
  }
}
