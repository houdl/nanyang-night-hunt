import { MathUtils, Vector3 } from 'three'

const { smoothstep } = MathUtils
const strength = { light:.39, heavy:.82, critical:1, fracture:1.18 }

export function breaksGuard(type,boss) {
  return type==='stun' || type==='slip' || type==='dragonBreak' || (type==='snare' && boss.action==='stunned')
}

// 只短暂保留出刀的骨骼采样。移动、转向、技能判定、预警和网络快照都按原速推进。
export function strikeMotion(reduced) {
  const look = new Vector3()
  let held, shake, kill
  function contact(event, actor, boss, time) {
    if (reduced) return
    const { type, impact, seat, target } = event
    if (type==='won') {
      kill = { at:time, x:boss.x, z:boss.z }
      held = undefined
      return
    }
    let power = 0
    if (type==='hit' && target==='boss' && impact && !seat) {
      power = strength[impact]
      if (actor?.job==='pendekar' && ['attack','counter','dash'].includes(actor.action)) {
        held = { at:time, duration:impact==='light'?.024:.079*power, action:actor.action, combo:actor.combo }
      }
    } else if (breaksGuard(type,boss)) power=1.1
    else if (!seat && type==='guard') power=.7
    else if (!seat && type==='hit' && target==='player' && event.amount>0) power=.56
    // 同一快照中多个目标只取最强脉冲，不叠加相机偏移。
    if (power>.4 && (!shake || time-shake.at>.1 || power>shake.power)) {
      shake = { at:time, power, side:actor && actor.x>boss.x ? -1 : 1 }
    }
  }
  function pose(player,time) {
    if (!held) return player
    // 联机画面通常落后最新快照一帧。锁住此刻可见的动作，避免跳向未来的姿态。
    held.progress ??= player.progress
    const age=time-held.at
    if (age<0 || age>=held.duration+.062 || player.action!==held.action || player.combo!==held.combo || player.progress<held.progress) {
      held=undefined
      return player
    }
    return {...player,progress:MathUtils.lerp(held.progress,player.progress,smoothstep(age,held.duration,held.duration+.062))}
  }
  // 胜负已定才改变模型时间。前 0.38 秒以 1/4 速度倒下，随后平滑恢复。
  function clock(time) {
    if (!kill) return time
    const age=Math.max(0,time-kill.at)
    const ramp=Math.min(.2, Math.max(0,age-.38))
    return time-.75*(Math.min(age,.38)+ramp*(1-ramp/.4))
  }
  function lens(camera,center,time,lake) {
    // 珍尼湖的普通胜利保留全景，只有双灵合击使用专属镜头。
    if (kill && !lake) {
      const age=time-kill.at
      const focus=smoothstep(age,0,.64)
      look.set(kill.x,1,kill.z)
      camera.position.lerp(look,focus*.2)
      look.lerp(center,1-focus*.57)
      camera.lookAt(look)
    }
    if (!shake) return
    const age=time-shake.at
    if (age>=.155 || age<0) { shake=undefined; return }
    const pulse=shake.power*(1-age/.155)**2
    camera.translateX(.037*pulse*shake.side*Math.sin(age*87))
    camera.translateY(.045*pulse*Math.cos(age*70))
    camera.translateZ(-.11*pulse)
  }
  function reset() { held=shake=kill=undefined }
  return {contact,pose,clock,lens,reset}
}

// 材质只在创建实体时收集。每帧先还原，再由各首领写入本身的狂暴、油膜和死亡颜色。
export function bossReaction(model,reduced) {
  const surfaces = new Map()
  const pivot = model.head || model.actor
  const axis = new Vector3()
  if (!reduced) pivot.traverse(node=>{
    const m=node.material
    if (m?.emissive && !m.transparent && !surfaces.has(m)) surfaces.set(m,m.emissive.clone())
  })
  let started=-Infinity, power=0, flash=false, deflection=0, duration=0
  function restore() {
    if (!flash) return
    for (const [material,original] of surfaces) material.emissive.copy(original)
    flash=false
  }
  function strike(impact,angle,time,liftJaw=false) {
    // 同时破防和命中只保留一次后仰，队友紧跟的轻击不会截掉破防动作。
    if (reduced || (time>=started && time-started<.086 && power>=strength[impact])) return
    started=time
    power=strength[impact]
    duration=impact==='fracture'?.34:impact==='light'?.18:.245
    deflection=liftJaw ? .22 : model.head ? .097 : .17
    axis.set(Math.cos(angle),0,-Math.sin(angle))
  }
  function apply(time,alive) {
    const age=time-started
    if (age<0 || age>=duration) return
    const bloom=Math.min(1,power)*(1-smoothstep(age,0,.113))
    if (bloom>0) {
      for (const [material,original] of surfaces) {
        original.copy(material.emissive)
        material.emissive.r+=bloom*.41
        material.emissive.g+=bloom*.23
        material.emissive.b+=bloom*.074
      }
      flash=true
    }
    if (alive) {
      // 冲击先推开上身，短暂绷住后回弹。只有模型转动，判定点和预警位置不变。
      const t=age/duration
      const push=smoothstep(age,0,.041)*(1-smoothstep(t,.28,.76))
      const settle=.14*smoothstep(t,.55,.77)*(1-smoothstep(t,.77,1))
      pivot.rotateOnWorldAxis(axis,power*(push-settle)*deflection)
    }
  }
  function reset() { restore(); started=-Infinity }
  return {strike,restore,apply,reset}
}
