import type { duoTiming } from './duoTiming'
import type { controls } from './controls'
import type { BattleInput } from '../game/combat'

// 按键与绘制帧共用同一份发包额度。多次触发只累计各自经过的时间，不能重复计入一整帧。
export function duoInput(timing:ReturnType<typeof duoTiming>,pad:Pick<ReturnType<typeof controls>,'pending'|'read'>,
  send:(input:BattleInput)=>void) {
  let last:number|undefined
  let borrowed=0, changed=false
  function reset() {
    last=undefined
    borrowed=0
    changed=false
    timing.input(0,false)
  }
  function flush(now:number,canSend:boolean,moved=false) {
    if(!canSend) return reset()
    const dt=last===undefined ? 0 : Math.min(.1,Math.max(0,(now-last)/1000))
    last=now
    changed ||= moved
    // 起步和松手可提前使用两份普通输入额度。只跳过后续空闲采样，技能仍优先发出。
    // 高频变向只记一次待发送标志，届时读取最新方向，不重放旧按键。
    if (!timing.input(dt,true,pad.pending)) {
      if (!changed || borrowed>=2) return
      borrowed++
    } else if (borrowed && !changed && !pad.pending) {
      borrowed--
      return
    }
    changed=false
    send(pad.read())
  }
  return {flush,reset}
}
