import type { BattleEvent } from '../game/combat'

// 使用战斗时间。暂停和等候重连不消耗连击窗口，灵宠、队友与持续伤害不续击。
const windowSeconds=1.8
export function hitChain() {
  let count=0, last=-Infinity
  function reset() {
    count=0
    last=-Infinity
  }
  function record(event:BattleEvent, time:number) {
    if (event.seat===1 || event.type!=='hit' || (event.amount??0)<=0) return
    if (event.target==='player') return reset()
    if (event.target!=='boss' || !event.impact || event.petMove) return
    count=remaining(time)>0 ? count+1 : 1
    last=time
  }
  function remaining(time:number) {
    // 60 Hz 步进会留下极小的舍入误差，计数和进度条共用同一个超时判断。
    const left=windowSeconds-(time-last)
    return time<last || left<1e-9 ? 0 : left/windowSeconds
  }
  return {record, reset, remaining, get count(){return count}}
}

export function comboDisplay(root:HTMLElement, reduced:boolean) {
  const chain=hitChain()
  const number=root.querySelector('b')!
  const timer=root.querySelector('i')!
  let shown=0
  function draw(time:number) {
    const remaining=chain.remaining(time)
    if (chain.count<2 || !remaining) {
      if (shown) {
        shown=0
        root.hidden=true
      }
      return
    }
    if (shown!==chain.count) {
      shown=chain.count
      root.hidden=false
      number.textContent=String(shown)
      root.classList.toggle('hot',shown>=5)
      if (!reduced) number.animate([
        {transform:'scale(1.37) rotate(-6deg)'},{transform:'scale(1)'}
      ],{duration:185,easing:'ease-out'})
    }
    timer.style.transform='scaleX('+remaining+')'
  }
  return {draw,record:chain.record,reset(){chain.reset();draw(0)}}
}
