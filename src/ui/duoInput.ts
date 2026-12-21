import type { duoTiming } from './duoTiming'
import type { controls } from './controls'
import type { BattleInput } from '../game/combat'

// 按键与绘制帧共用同一份发包额度。多次触发只累计各自经过的时间，不能重复计入一整帧。
export function duoInput(timing:ReturnType<typeof duoTiming>,pad:Pick<ReturnType<typeof controls>,'pending'|'read'>,
  send:(input:BattleInput)=>void) {
  let last:number|undefined
  function flush(now:number,canSend:boolean) {
    const dt=last===undefined ? 0 : Math.min(.1,Math.max(0,(now-last)/1000))
    last=canSend?now:undefined
    if(timing.input(dt,canSend,pad.pending))send(pad.read())
  }
  return {flush,reset(){last=undefined;timing.input(0,false)}}
}
