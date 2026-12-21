import type { Battle } from '../game/combat'
import { tweenBattle } from '../game/duo.ts'

const inputPeriod = 1 / 30
const frameMs = 50 // 房间每 3 个 60 Hz 模拟步发送一次快照
const stage = (s: Battle) => s.lake ? 4 : s.stilts ? 3 : s.alley ? 2 : 1

export function duoTiming() {
  let credit = 0
  let from: Battle | undefined, target: Battle | undefined
  let start = 0, duration = 0

  function reset() {
    credit = start = duration = 0
    from = target = undefined
  }

  // dt 为秒。调用方仅在返回 true 时读取一次按键队列，掉帧后不补发历史输入。
  function input(dt: number, enabled: boolean, pending = false) {
    if (!enabled) {
      credit = 0
      return false
    }
    credit += dt
    const due = Math.floor((credit + .0001) / inputPeriod) // 浏览器可能将帧时间取整到 0.1 ms
    // 短按技能可以提前用掉本周期的发送额度。尚未还清时保留后续按键，不连发。
    if (due < 1 && (!pending || credit <= .0001)) return false
    credit -= Math.max(1, due) * inputPeriod
    return true
  }

  function visual(state: Battle, now: number) {
    if (!from || target !== state || now >= start + duration) return state
    return tweenBattle(from, state, (now - start) / duration)
  }

  // now 与 requestAnimationFrame 同用毫秒。只衔接画面，状态、事件和技能判定始终以最新包为准。
  function receive(next: Battle, now: number) {
    if (!target || target.status !== 'playing' || next.status !== 'playing' ||
        stage(target) !== stage(next) || next.time < target.time || now < start ||
        now - start >= 3 * frameMs || (next.time - target.time) * 1000 >= 3 * frameMs) {
      from = undefined
      duration = 0
    } else if (next.time === target.time) {
      // 破阵慢动作期间可能没有发生模拟步，更新状态但不重启同一段插值。
      target = next
      return
    } else {
      // 新包早到时从此刻的可见位置接续，逐渐消化上段余量，最多延长半个快照周期。
      from = visual(target, now)
      const remaining = Math.max(0, start + duration - now)
      duration = frameMs + Math.min(frameMs / 2, remaining * .8)
    }
    start = now
    target = next
  }
  return { reset, input, receive, visual }
}
