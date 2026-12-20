import * as T from 'three'
import { assembleOutfit, makeBones } from './skinning.js'
import { ALLEY } from '../game/combat.ts'

const { cos, sin, PI } = Math
const smooth = T.MathUtils.smoothstep

// 静止姿势面向 +Z。长臂、低垂的油爪与后掠的头焰使剪影与首关小鬼分开。
const joints = {
  hips: [null, 0, .9, 0],
  chest: ['hips', 0, 1.04, 0],
  head: ['chest', 0, 1.61, .055],
  eyes: ['head', 0, 1.939, .439],
  plume: ['head', .055, 2.166, -.049],
  sash: ['hips', .285, 1.025, -.08],
  shoulderR: ['chest', -.41, 1.48, 0],
  shoulderL: ['chest', .41, 1.48, 0],
  elbowR: ['shoulderR', -.57, 1.114, -.045],
  elbowL: ['shoulderL', .57, 1.114, -.045],
  wristR: ['elbowR', -.66, .813, .162],
  wristL: ['elbowL', .66, .813, .162],
  thighR: ['hips', -.152, .9, 0],
  thighL: ['hips', .152, .9, 0],
  kneeR: ['thighR', -.193, .516, 0],
  kneeL: ['thighL', .193, .516, 0],
  footR: ['kneeR', -.21, .14, 0],
  footL: ['kneeL', .21, .14, 0],
}

const ink = '#101629', oil = '#192944', sheen = '#34557c'
const gold = '#ffbc5b', brass = '#a9582e', ivory = '#fff2c5'
const silk = '#8d306c', hem = '#491f51', trim = '#f87883'

function minyakParts() {
  const parts = [], paints = new Map()
  function shape(joint, color, geometry, x=0, y=0, z=0) {
    const batch = color === 'fire' ? 'ember'
      : color === oil || color === sheen || color === ink ? 'oil' : 'batik'
    if (!paints.has(color)) {
      paints.set(color, new T.MeshStandardMaterial({
        name: batch, color: color === 'fire' ? 0xffffff : color,
        flatShading: batch !== 'oil', roughness: batch === 'oil' ? .24 : .58,
        metalness: batch === 'oil' ? .26 : .12,
      }))
    }
    const piece = new T.Mesh(geometry, paints.get(color))
    piece.position.set(x,y,z)
    piece.name = joint
    parts.push(piece)
    return piece
  }
  function oval(joint, color, x,y,z, w,h=w,d=w) {
    const piece = shape(joint, color, new T.IcosahedronGeometry(1,1), x,y,z)
    piece.scale.set(w,h,d)
    return piece
  }
  function taper(joint, color, a,b, r,end=r, sides=10) {
    const start = new T.Vector3(...a), delta = new T.Vector3(...b).sub(start)
    const center = start.addScaledVector(delta,.5)
    const geometry = new T.CylinderGeometry(end,r,delta.length(),sides)
    const piece = shape(joint,color,geometry,center.x,center.y,center.z)
    piece.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize())
    return piece
  }
  function band(joint, color, y, height, top, bottom, depth, z=0) {
    const ring = shape(joint,color,new T.CylinderGeometry(top,bottom,height,18),0,y,z)
    ring.scale.z = depth
    return ring
  }
  function gem(joint, color, x,y,z, r) {
    const jewel = shape(joint, color, new T.OctahedronGeometry(r),x,y,z)
    jewel.scale.set(.71,1,.44)
    return jewel
  }

  // 黑油浸透的连身衣、铜扣护领、菱纹腰封。前后皆有水滴形胸饰。
  band('chest', oil, 1.29, .54, .422, .233, .68)
  oval('chest', oil, 0,1.467,0, .505,.218,.293)
  band('chest', ink, 1.592,.224,.198,.292,.91)
  for (const side of [-1,1]) {
    for (const s of [-1,1]) {
      taper('chest',hem,[s*.35,1.59,.164*side],[0,1.365,.272*side],.054)
      taper('chest',gold,[s*.32,1.541,.202*side],[0,1.311,.269*side],.016)
      taper('chest',sheen,[s*.275,1.345,.161*side],[s*.123,1.17,.194*side],.031,.005)
    }
    gem('chest', gold,0,1.378,.311*side,.128)
    gem('chest', hem,0,1.38,.339*side,.088)
    gem('chest', 'fire',0,1.387,.365*side,.056)
  }
  band('hips',ink,.882,.238,.253,.336,.8)
  band('hips',silk,.977,.161,.281,.324,.868)
  band('hips',gold,1.044,.034,.296,.296,.86)
  band('hips',brass,.903,.037,.334,.334,.856)
  for (let i=0; i<18; i++) {
    const a = 2*PI*i/18
    gem('hips',i%2 ? trim : gold,.311*sin(a),.972,.272*cos(a),.051).rotation.y = a
  }
  // 破损的布边由一排长短不同的三角片构成，刻意留出两侧活动空间。
  for (let i=0; i<14; i++) {
    const a = 2*PI*i/14, h=.182+.061*cos(3*a)+.035*sin(7.5*a)
    const strip = shape('hips',i%2 ? hem : silk,new T.CylinderGeometry(.089,.009,h,4),
      .334*sin(a),.893-h/2,.279*cos(a))
    strip.scale.z = .35
    strip.rotation.set(-.23,a,0,'YXZ')
  }
  oval('sash',trim,.285,1.025,-.08,.093,.084,.085)
  taper('sash',silk,[.286,1.017,-.084],[.511,.616,-.495],.098,.024,5)
  taper('sash',hem,[.303,1.037,-.11],[.577,.847,-.555],.081,.012,5)
  taper('sash',gold,[.447,.749,-.341],[.464,.716,-.373],.063,.057,5)

  // 油滴状兜帽和倒卷的黏稠头焰。反弯的上眼角、竖瞳与锯齿笑口是表情中心。
  oval('head',oil,0,1.925,.068,.401,.367,.378)
  oval('head',ink,0,1.842,.227,.354,.275,.259)
  band('head',hem,2.084,.096,.36,.386,.989,.068).rotation.z = -.092
  band('head',gold,2.109,.018,.356,.364,.99,.068).rotation.z = -.092
  gem('head',gold,0,2.091,.452,.083)
  gem('head','fire',0,2.091,.475,.046)
  taper('plume',oil,[.035,2.16,-.035],[.107,2.306,-.222],.19,.097)
  taper('plume',oil,[.107,2.306,-.222],[.271,2.407,-.51],.098,.003)
  taper('plume',sheen,[.19,2.201,-.067],[.174,2.291,-.203],.042,.01)
  taper('plume',oil,[-.143,2.136,-.098],[-.339,2.235,-.481],.115,.005)
  for (const s of [-1,1]) {
    oval('head',ink,s*.348,1.874,.044,.096,.138,.124)
    shape('head',gold,new T.TorusGeometry(.063,.011,5,14),s*.374,1.765,.125)
    gem('head',brass,s*.374,1.697,.121,.038)
    oval('eyes',ink,s*.161,1.941,.425,.186,.116,.063).rotation.z=s*.38
    oval('eyes','fire',s*.161,1.937,.452,.145,.077,.05).rotation.z=s*.39
    oval('eyes',ink,s*.143,1.933,.5,.021,.061,.012).rotation.z=s*.129
    taper('head',sheen,[s*.082,2.011,.45],[s*.302,2.084,.34],.016,.003)
    taper('head',silk,[s*.241,1.826,.419],[s*.327,1.893,.358],.029,.003)
    for (let i=0;i<4;i++) {
      const x=.026+.049*i, y=1.767+.006*i*i, z=.479-.003*i*i
      taper('head',ivory,[s*x,y,z],[s*x,y-(i===3?.084:.043),z-.006],.027,.003,5)
    }
    taper('head',trim,[0,1.774,.484],[s*.216,1.828,.442],.007,.013)
  }

  for (const s of [-1,1]) {
    const side = s < 0 ? 'R' : 'L'
    const shoulder='shoulder'+side, elbow='elbow'+side, wrist='wrist'+side
    const thigh='thigh'+side, knee='knee'+side, foot='foot'+side
    const bend = [s*.193,.516,0], hinge=[s*.57,1.114,-.045]
    taper(thigh,oil,[s*.152,.9,0],bend,.183,.12)
    oval(knee,ink,...bend,.13,.154,.138)
    taper(knee,oil,bend,[s*.21,.137,0],.137,.088)
    for (let i=0; i<3; i++) {
      const y=.201+i*.057
      taper(knee,i===1?gold:hem,[s*.21,y,0],[s*.21,y+.038,0],.106+i*.01)
    }
    oval(foot,ink,s*.21,.107,.067,.136,.107,.221)
    taper(foot,oil,[s*.212,.08,.104],[s*.25,.056,.324],.072,.015)
    taper(shoulder,oil,[s*.41,1.48,0],hinge,.181,.121)
    oval(shoulder,oil,s*.442,1.457,-.036,.211,.207,.209)
    taper(shoulder,hem,[s*.48,1.365,-.02],[s*.511,1.289,-.02],.183,.175)
    taper(shoulder,gold,[s*.509,1.298,-.02],[s*.518,1.274,-.02],.178)
    taper(shoulder,sheen,[s*.553,1.56,.099],[s*.599,1.442,.112],.033,.006)
    oval(elbow,ink,...hinge,.135)
    taper(elbow,oil,hinge,[s*.66,.813,.162],.146,.098)
    taper(elbow,oil,[s*.646,1.103,-.055],[s*.738,.934,-.209],.069,.004)
    taper(elbow,brass,[s*.636,.907,.101],[s*.66,.822,.155],.142,.119)
    taper(elbow,gold,[s*.65,.858,.135],[s*.66,.831,.153],.132)
    oval(wrist,oil,s*.674,.745,.228,.157,.153,.14)
    for (let i=-1;i<3;i++) {
      const x=s*(.674+.077*(i-.5)), dz=.068*Math.abs(i-.5)
      const claw=[x,.636,.476-dz]
      taper(wrist,oil,[x,.728,.246],claw,.061,.035)
      taper(wrist,sheen,claw,[x-.026*s,.495+dz,.511-dz],.036,.003)
    }
  }
  return parts
}

// 窄高光之外，随视线和朝向改变的青紫油膜勾勒出暗色轮廓。
function oilFilm(material) {
  const clock = { value: 0 }, strength = { value: 1 }
  material.onBeforeCompile = shader => {
    shader.uniforms.oilClock = clock
    shader.uniforms.oilStrength = strength
    shader.fragmentShader = 'uniform float oilClock, oilStrength;\n' + shader.fragmentShader.replace(
      '#include <opaque_fragment>', `
      float grazing = 1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.);
      vec3 spectrum = .5 + .5*cos(vec3(1.4,3.6,5.2) + grazing*8. + normal.y*3. + oilClock*1.5);
      outgoingLight += oilStrength*(.09 + spectrum)*vec3(.38,.57,.89)*grazing*grazing;
      #include <opaque_fragment>`)
  }
  return { clock, strength }
}

// 反算膝盖角度，滑行时两脚前后错开并贴地，奔跑时只有腾空的脚收至身下。
function plant(thigh, knee, foot, height, z, lift) {
  const y=height-.14-lift
  const length = Math.min(.76, Math.hypot(y,z))
  const bend = Math.acos(T.MathUtils.clamp((length*length-.384**2-.376**2)/(2*.384*.376),-1,1))
  thigh.rotation.x = Math.atan2(-z,y)-Math.atan2(.376*sin(bend),.384+.376*cos(bend))
  knee.rotation.x = bend
  foot.rotation.x = 1.8*lift - thigh.rotation.x - bend
}

function oilSkill(j, {skill, action, progress:t}, time, hit) {
  const windup=action==='windup', active=action==='pounce'
  const hold=windup ? smooth(t,0,.8) : active ? 1 : 1-smooth(t,.1,.91)
  const fire=windup ? smooth(t,.8,1)*.68 : active ? .68+.32*smooth(t,0,.23) : hold
  const recoil=active ? sin(PI*t) : 0
  const load=hold-fire
  let height, stride
  if (skill==='spin') {
    // 收肘拧腰，在蓄力结束时就打开双臂。收招只卸掉余劲，不把整圈倒放。
    const turn=windup ? -.84*hold : active ? -.84+(2*PI+1.32)*t : .48*hold
    height=.89-.21*load-.105*fire
    stride=.066+.21*load
    j.hips.rotation.y=turn
    j.chest.rotation.set(.12+.34*load-.05*fire,-.49*load,.13*fire)
    j.head.rotation.set(-.12-.26*load,.72*load+.27*fire,0)
    j.shoulderR.rotation.set(-.75*load, .83*load,-1.24*fire)
    j.shoulderL.rotation.set(-.47*load,-.91*load, 1.24*fire)
    j.elbowR.rotation.set(-.76*load,1.21*load-.49*fire,0)
    j.elbowL.rotation.set(-.98*load,-1.26*load+.49*fire,0)
    j.wristR.rotation.y=-1.37*fire
    j.wristL.rotation.y=1.37*fire
    j.sash.rotation.z=1.12*fire
    j.sash.rotation.x=.38*fire
    j.plume.rotation.z=-.69*fire
  } else if (skill==='jets') {
    // 蓄力时向后引臂，俯冲推掌，双腕朝两侧翻开送出油浪。
    height=.89-.083*load-.31*fire
    stride=.066+.34*hold
    j.chest.rotation.set(.12-.43*load+.79*fire-.2*recoil,0,0)
    j.head.rotation.set(-.08+.13*load-.76*fire,0,0)
    const open=.79*load+.09*fire+.72*recoil
    j.shoulderR.rotation.set(.94*load-2.03*fire, .48*fire,-open,'YXZ')
    j.shoulderL.rotation.set(.94*load-2.03*fire,-.48*fire, open,'YXZ')
    j.elbowR.rotation.x=j.elbowL.rotation.x=-.88*load+.1*fire
    j.wristR.rotation.set(.47*fire,-.92*recoil,-.73*fire)
    j.wristL.rotation.set(.47*fire, .92*recoil, .73*fire)
    j.sash.rotation.x=.89*fire
    j.plume.rotation.x=.79*load-.55*fire
    j.sash.rotation.z=.22*sin(time*18)*hold
  } else {
    // 去程双手后掠。折返时外层已朝向回程，骨盆从背身转正并换脚侧滑。
    const returning=skill==='return'
    const pivot=returning ? windup ? smooth(t,0,.88) : 1 : 0
    const drive=returning && windup ? 1 : hold
    const side=1-2*pivot
    height=.89-(.33+.068*pivot)*drive
    stride=side*(.066+.408*drive)
    j.hips.rotation.y=returning ? PI*(1-pivot) : 0
    j.chest.rotation.set(.12+.64*drive,side*.52*drive,-side*.27*drive)
    j.head.rotation.set(-.08-.67*drive,-side*.44*drive-.68*sin(PI*pivot),side*.23*drive)
    j.shoulderR.rotation.set(1.32*drive,0,-(.52*drive+.72*recoil))
    j.shoulderL.rotation.set((1.06-2.51*pivot)*drive,0,.67*drive+.44*recoil)
    j.elbowR.rotation.x=-.21-.64*load*(1-pivot)
    j.elbowL.rotation.x=-.21-.76*drive*pivot-.68*load*(1-pivot)
    j.wristR.rotation.z=-.5*drive
    j.wristL.rotation.z=.6*drive
    j.sash.rotation.set(.97*drive,0,side*.47*drive)
    j.plume.rotation.x=-.8*drive
  }
  // 两脚按招式的重心高度重新定位。受击只后仰上身，不改变外部朝向或位移。
  j.hips.position.y=height
  plant(j.thighR,j.kneeR,j.footR,height,-stride,0)
  plant(j.thighL,j.kneeL,j.footL,height,stride,0)
  j.chest.rotation.x-=.28*hit
  j.head.rotation.z+=.25*hit
}

function animate(j, model, state, time, fall, hit, pace) {
  const { action, progress: t=0, enraged } = state
  const phase = time*(enraged ? 16 : 12), step=sin(phase)
  const breath = sin(time*3.6)
  const emerging = action === 'arrival'
  const climb = emerging ? 1-smooth(t,.39,.8) : 0
  const reach = emerging ? 1-smooth(t,.18,.51) : 0
  const taunt = emerging ? sin(PI*smooth(t,.52,.96)) : 0
  const slip = action === 'stunned'
  const down = slip ? smooth(t,.01,.24)*(1-smooth(t,.72,.98)) : fall
  // 仰倒后受击会弓起上身，不能继续向地底后仰。
  const recoil = hit*(1-1.74*down)
  const kick = slip ? sin(PI*smooth(t,0,.27)) : 0
  const launch = action === 'windup' ? smooth(t,.8,1) : 0
  const charge = action === 'windup' ? smooth(t,0,.78)*(1-launch) : 0
  const slide = action === 'pounce' ? 1 : action === 'recover' ? 1-smooth(t,0,.83)
    : slip ? 1-smooth(t,0,.065) : launch
  const burst = action === 'pounce' ? sin(PI*t) : 0
  const crouch = charge*.86 + slide + climb*.75
  const sway = pace*step
  const bob = T.MathUtils.lerp(.012*(1-breath),.128-.089*step**2,Math.abs(pace))
  const height = .9-bob-.368*crouch
  model.position.y = emerging ? -2.34*(1-smooth(t,.015,.5)) : 0
  j.hips.position.y = height - .48*down + .09*kick + .084*sin(PI*down)
  j.hips.rotation.x = -1.495*down
  j.hips.rotation.z = .18*kick + (slip ? .067*sin(time*10)*down : 0)
  j.chest.rotation.set(
    .115+.031*breath+.784*crouch+.042*burst-.32*taunt-.28*recoil+.124*Math.abs(sway),
    .22*sway+.49*charge-.61*slide+.27*climb, -.11*sway-.14*slide+.203*hit)
  const shake = charge*charge*.046*cos(time*36)
  j.head.rotation.set(
    -.088-.024*breath-.68*crouch-.25*slide-.41*taunt-.29*recoil+.12*down,
    -.16*sway-.39*charge+.57*slide-.23*climb+.32*down, .081*breath+shake+.28*hit)
  j.eyes.scale.y = .97+.063*breath-.28*charge+.38*burst+.19*kick-.45*hit-.87*fall
  j.plume.rotation.x = -.164*breath-.38*crouch-.32*sway+.36*hit
  j.sash.rotation.x = .12*breath+.496*slide+.39*Math.abs(sway)-.67*down
  j.sash.rotation.z = .18*cos(time*6)+.58*burst

  if ((state.skill==='spin' || state.skill==='jets' || state.skill==='rush' || state.skill==='return') &&
    (action==='windup' || action==='pounce' || action==='recover')) {
    oilSkill(j,state,time,hit)
    return
  }
  if ((slip && t>=.065) || action === 'dead') {
    // 脚先失去抓地力，身体后翻，失衡阶段双腿交替蹬动，最后撑地回身。
    const scramble = slip ? .49*sin(time*12)*down : 0
    j.thighR.rotation.x = -.69*down - .75*kick + scramble
    j.thighL.rotation.x = -.54*down - .97*kick - scramble
    j.kneeR.rotation.x = j.kneeL.rotation.x = .84*down
    j.shoulderR.rotation.set(-1.7*kick+.32*down,0,-1.18*down)
    j.shoulderL.rotation.set(-1.28*kick+.19*down,0,1.28*down)
    j.elbowR.rotation.x = -.46*down + scramble
    j.elbowL.rotation.x = -.26*down - scramble
    return
  }
  const stride = .066+.421*crouch
  const lift = .259*Math.abs(pace)*Math.max(0,cos(phase))
  const otherLift = .259*Math.abs(pace)*Math.max(0,-cos(phase))
  plant(j.thighR,j.kneeR,j.footR,height,-stride-.416*sway,lift)
  plant(j.thighL,j.kneeL,j.footL,height,stride+.416*sway,otherLift)
  j.shoulderR.rotation.set(-.73*sway-.78*charge+.887*slide-2.21*reach,
    -.24*charge, -.12-.59*charge-.42*slide-.99*taunt)
  j.shoulderL.rotation.set(.73*sway+.6*charge-1.64*slide-.64*climb,
    .22*slide, .12+.75*charge+.53*slide+1.15*taunt)
  j.elbowR.rotation.x = -.21-.31*sway-.48*charge+.61*reach
  j.elbowL.rotation.x = -.21+.31*sway-.43*slide-.32*climb-.19*burst
  j.wristR.rotation.set(.08*breath-.25*charge+.31*slide, .19, -.35*charge)
  j.wristL.rotation.set(-.08*breath-.16*slide,-.19,.29*slide)
}

export function createMinyak(reduced=false) {
  const actor = new T.Group(), model = new T.Group()
  actor.name = 'orangMinyak'
  actor.add(model)
  const bones = makeBones(model, joints)
  const all = Object.values(bones)
  assembleOutfit(model, minyakParts(), { joints:bones })
  const ember = model.getObjectByName('ember').material
  const lacquer = model.getObjectByName('oil').material
  const film = oilFilm(lacquer)
  const flames = [0xff3817,0xff611c,0xffa229,0xffe79e]
  let hp, fellAt, lastHit = -Infinity, lastX, lastZ, lastTime, pace = 0
  return {
    actor,
    update(boss, time) {
      const dead = boss.action === 'dead'
      if (boss.hp < hp) lastHit=time
      if (boss.hp > hp || time < lastHit || dead) lastHit=-Infinity
      hp = boss.hp
      fellAt = dead ? (fellAt ?? time) : undefined
      const fall = dead ? smooth(time-fellAt,0,.58) : 0
      const hit = 1-smooth(time-lastHit,0,.21)
      // 追击期间会停下瞄准或倒退拉开距离，步态按实际位移调整。
      if (boss.action !== 'chase' && boss.action !== 'flee') {
        pace=0
      } else if (lastX===undefined || time<lastTime) {
        pace=1
      } else if (time>lastTime) {
        const dt=time-lastTime, yaw=boss.yaw ?? 0
        const distance=(boss.x-lastX)*sin(yaw)+(boss.z-lastZ)*cos(yaw)
        const speed=T.MathUtils.clamp(distance/(5.8*dt),-1,1)
        pace=T.MathUtils.lerp(pace,speed,1-Math.exp(-dt*22))
      }
      lastTime=time
      lastX=boss.x
      lastZ=boss.z
      // 失衡和收招时卸去反光。油膜挡下攻击呈冷光，完整受创呈橘红色。
      const armored = !dead && boss.action!=='stunned' && boss.action!=='recover'
      const stage = boss.frenzy ?? 0
      film.clock.value = reduced ? 0 : time
      film.strength.value = armored ? 1.22 + .25*stage + (reduced ? 0 : 1.35*hit) : 0
      ember.color.setHex(boss.enraged ? flames[stage] : 0xffb01d)
      ember.emissive.copy(ember.color)
      ember.emissiveIntensity = (1-fall)*(1.21+.24*sin(film.clock.value*8)+(boss.action==='windup' ? 1.3*boss.progress : 0))
      lacquer.emissive.setHex(hit ? armored ? 0x59dfff : 0xff541d : 0x8c0a31)
      lacquer.emissiveIntensity = .42*hit + (boss.enraged ? (.23+.1*stage)*(1-fall) : 0)
      for (const bone of all) bone.rotation.set(0,0,0,'XYZ')
      animate(bones,model,boss,time,fall,hit,pace)
      actor.updateMatrixWorld(true)
    },
  }
}

// 折返去程的蓝色倒影只显示蒙皮，不复制首领标记、碰撞和红色预警。
// 两者共用几何与绑定姿势，独立的根骨让倒影能沿另一条路径滑行。
function oilFeint(scene,actor) {
  const echo = new T.Group()
  echo.name = 'oilFeint'
  echo.visible = false
  const source = actor.getObjectByName('oil').skeleton
  const bones = Object.values(makeBones(echo,joints))
  const skeleton = new T.Skeleton(bones,source.boneInverses)
  const glass = new T.MeshStandardMaterial({
    color:0x56bdff, roughness:.12, metalness:.42, emissive:0x084679,
    transparent:true, opacity:.32, depthWrite:false,
  })
  const glow = new T.MeshBasicMaterial({color:0xbfffff,transparent:true,opacity:.8,depthWrite:false})
  const film = oilFilm(glass)
  film.strength.value = 2
  for (const part of ['oil','batik','ember']) {
    const original = actor.getObjectByName(part)
    const mesh = new T.SkinnedMesh(original.geometry,part==='ember' ? glow : glass)
    mesh.bind(skeleton,original.bindMatrix)
    mesh.frustumCulled = false
    echo.add(mesh)
  }
  scene.add(echo)
  return (boss,time) => {
    const path = boss?.feint
    echo.visible = !!path && boss.hp>0 && boss.skill==='rush' &&
      (boss.action==='windup' || boss.action==='pounce')
    if (!echo.visible) return
    const dx=path.targetX-path.x, dz=path.targetZ-path.z
    const t=boss.action==='pounce' ? boss.progress : 0
    echo.position.set(path.x+dx*t,0,path.z+dz*t)
    echo.rotation.y=Math.atan2(dx,dz)
    film.clock.value=time
    for (let i=0;i<bones.length;i++) {
      const original=source.bones[i]
      bones[i].position.copy(original.position)
      bones[i].quaternion.copy(original.quaternion)
      bones[i].scale.copy(original.scale)
    }
  }
}

// 油面与掠影各一批，同一帧所有印迹共用缓冲区。落在地上的油不会跟随首领转向。
const capacity = 32
function trailLayer(name, geometry, fragment, clock, airborne, limit=capacity+1) {
  const material = new T.ShaderMaterial({
    transparent:true, depthWrite:false,
    uniforms: { clock },
    vertexShader: `
      attribute vec2 flow;
      varying vec2 p, stamp;
      void main() {
        p = uv*2.-1.;
        stamp = flow;
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform float clock;
      varying vec2 p, stamp;
      void main() {
        ${fragment}
        #include <colorspace_fragment>
      }`,
  })
  const mesh = new T.InstancedMesh(geometry,material,limit)
  mesh.name = name
  mesh.renderOrder = airborne ? 1 : -4
  mesh.frustumCulled = false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  geometry.setAttribute('flow',new T.InstancedBufferAttribute(new Float32Array(limit*2),2)
    .setUsage(T.DynamicDrawUsage))
  return mesh
}

// 空中只拖出肩、头焰与双眼的弧状残像，避免与可攻击的实体混淆。
function wakeGeometry() {
  const vertices = [], uv = []
  function streak(x,y,z, dx,dy, length,width,hot) {
    for (const [t,edge] of [[0,-1],[1,-1],[1,1],[0,-1],[1,1],[0,1]]) {
      vertices.push(x+dx*t+width*edge, y+dy*t+width*edge*.52,z-length*t)
      uv.push(t, (edge+1)/2 + (hot ? 2 : 0))
    }
  }
  for (const s of [-1,1]) {
    // 两侧亮痕以不同斜率掠过，低机位和俯视均有面积。
    streak(.14*s,1.235,.72, .051*s,-.1,1.53,.056,true)
    streak(.36*s,.95,.4, .24*s,-.37,2.1,.152,false)
    streak(.61*s,.41,.03,.31*s,-.219,1.43,.079,false)
  }
  streak(.07,1.49,.44,.13,-.31,1.79,.136,false)
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  return geometry
}

export function createOilTrail(scene,reduced=false) {
  const clock = { value:0 }
  const slick = trailLayer('oilTrail',new T.PlaneGeometry(),`
    float seed = stamp.y;
    float phase = clock*3.7 + seed;
    float r = length(p) + .052*sin(11.*p.x + phase)*cos(8.*p.y - phase*.59)
      + .042*sin(14.*p.y + phase*.37);
    float edge = 1.-smoothstep(.78,.91,r);
    float rim = smoothstep(.54,.77,r) * edge;
    vec3 film = .5+.5*cos(vec3(.7,3.5,5.1)+8.*r+seed+.77*clock);
    vec3 color = vec3(.003,.008,.029) + (.035+.33*rim)*film*vec3(.77,.76,1.);
    float gleam = exp(-56.*abs(r-.64))*smoothstep(-.2,.64,p.x+.35*p.y);
    gl_FragColor = vec4(color + vec3(.36,.67,1.)*gleam, edge*stamp.x*.95);
  `,clock,false)
  const haze = trailLayer('oilWake',wakeGeometry(),`
    float hot = step(2.,p.y);
    float side = abs(p.y-4.*hot);
    float lengthFade = 1.-smoothstep(-.94,1.,p.x);
    float alpha = (1.-smoothstep(.0,.95,side)) * lengthFade * stamp.x;
    vec3 tint = mix(vec3(.074,.32,.87),vec3(.93,.15,.94),stamp.y);
    gl_FragColor = vec4(mix(tint,vec3(1.,.43,.06),hot),alpha*(.32+.49*hot));
  `,clock,true)
  haze.material.side = T.DoubleSide
  haze.material.forceSinglePass = true
  haze.material.blending = T.AdditiveBlending
  scene.add(slick,haze)
  const samples = Array.from({length:capacity},() => ({ time:-Infinity,x:0,z:0,yaw:0 }))
  const matrix = new T.Object3D()
  let next=0, previous, wasSliding=false, lastTime=0
  function reset() {
    for (const sample of samples) sample.time=-Infinity
    next=0
    previous=undefined
    wasSliding=false
    slick.count=haze.count=0
    slick.visible=haze.visible=false
  }
  function add(mesh, x,z,yaw, width,length, fade,seed) {
    const ground = mesh===slick
    matrix.position.set(x,ground ? .014 : 0,z)
    matrix.rotation.set(ground ? -PI/2 : 0,yaw,0,'YXZ')
    matrix.scale.set(width,ground ? length : 1,1)
    matrix.updateMatrix()
    mesh.setMatrixAt(mesh.count,matrix.matrix)
    mesh.geometry.attributes.flow.setXY(mesh.count++,fade,seed)
  }
  function update(boss,time) {
    if (time<lastTime) reset()
    lastTime=time
    clock.value=reduced ? 0 : time
    slick.count=haze.count=0
    const { x,z,yaw=0, action, progress=0 }=boss
    const sliding=action==='pounce' && boss.skill!=='spin' && boss.skill!=='jets'
    if (sliding || wasSliding) {
      const dx=x-(previous?.x ?? x), dz=z-(previous?.z ?? z)
      const distance=Math.hypot(dx,dz)
      // 低帧率下按路程插值补印，断线或重置造成的大跳变不连成穿场长线。
      const steps=previous && distance<8 ? Math.floor(distance/.42) : 1
      for (let i=1; i<=steps; i++) {
        const sample=samples[next]
        const f=1-i/steps
        sample.x=x-dx*f
        sample.z=z-dz*f
        sample.yaw=yaw
        sample.time=time
        previous=sample
        next=(next+1)%capacity
      }
    } else if (action==='windup'||action==='arrival') {
      const size = action==='arrival' ? 1.34+1.35*sin(PI*progress) : 1.18+.74*progress
      add(slick,x,z,yaw,size,size*1.25,1,0)
    }
    wasSliding=sliding
    if (!sliding) previous=undefined
    for (let i=0; i<capacity; i++) {
      const p=samples[i], age=time-p.time
      if (age>=1.12) continue
      const fade=1-smooth(age,.23,1.12)
      add(slick,p.x,p.z,p.yaw,(1.04+.13*sin(i*7))*(.53+.47*fade),1.47,fade,i*.26)
      if (!reduced && i%3===0 && age<.21) add(haze,p.x,p.z,p.yaw,1,1,(1-age/.21)**2,boss.enraged?1:0)
    }
    for (const mesh of [slick,haze]) {
      mesh.visible=mesh.count>0
      mesh.instanceMatrix.needsUpdate=true
      mesh.geometry.attributes.flow.needsUpdate=true
    }
  }
  reset()
  return { update, reset }
}

export function createOilEffects(scene,actor,reduced=false) {
  const trail = createOilTrail(scene,reduced)
  const feint = oilFeint(scene,actor)
  // 有减速判定的油污始终压住装饰油痕，留在红线下方。外圈固定，内圈刻度计时。
  const clock = { value:0 }
  const circle = new T.CircleGeometry(ALLEY.poolRadius,80).rotateX(-PI/2)
  const pools = trailLayer('oilPools',circle,`
    float r = length(p);
    float a = atan(p.x,p.y+.00001);
    float swirls = 9.*r + 1.7*sin(3.*a - 6.*r + clock*.8) + cos(7.*p.y + stamp.y);
    vec3 iridescence = .5+.5*cos(vec3(1.1,3.8,5.9)+swirls+.6*clock);
    float thin = .5+.5*cos(swirls*1.4);
    vec3 oil = vec3(.009,.004,.041) + (.045+.28*thin*thin)*iridescence*vec3(.74,.64,1.);
    float rim = smoothstep(.935,.963,r);
    float turn = fract(a/6.2831853+1.);
    float tick = step(.23,fract(turn*24.)) * (1.-smoothstep(.018,.036,abs(r-.85)));
    float fill = step(turn,stamp.x);
    vec3 light = vec3(.69,.29,1.)*rim + vec3(.29,.84,1.)*tick*fill;
    gl_FragColor = vec4(oil+light,.77+.22*rim);
  `,clock,false,ALLEY.maxPools)
  pools.renderOrder = -3
  scene.add(pools)
  const matrix = new T.Matrix4()
  function reset() {
    trail.reset()
    feint(null)
    pools.visible=false
    pools.count=0
  }
  function update(boss,time,state) {
    trail.update(boss,time)
    clock.value=reduced ? 0 : time
    feint(boss,clock.value)
    pools.count=0
    const active=boss.hp>0 && boss.action!=='arrival' && boss.action!=='idle'
    if (active && state.alley?.pools) {
      for (const pool of state.alley.pools) {
        if (pool.until<=state.time) continue
        const life=Math.min(1,(pool.until-state.time)/ALLEY.poolTime)
        pools.setMatrixAt(pools.count,matrix.makeTranslation(pool.x,.019,pool.z))
        pools.geometry.attributes.flow.setXY(pools.count++,life,pool.x+pool.z)
        if (pools.count===ALLEY.maxPools) break
      }
    }
    pools.visible=pools.count>0
    if (!pools.visible) return
    pools.instanceMatrix.needsUpdate=true
    pools.geometry.attributes.flow.needsUpdate=true
  }
  reset()
  return { update, reset }
}
