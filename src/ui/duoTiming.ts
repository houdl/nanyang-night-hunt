import type { Battle } from '../game/combat'
import { tweenBattle } from '../game/duo.ts'

const inputPeriod = 1 / 30
const frameMs = 50 // 房间每 3 个 60 Hz 模拟步发送一次快照
const slowStepMs = 1000 / (60 * .28) // 与房间的破阵慢动作一致，每个模拟步约需 60 毫秒
const stage = (s: Battle) => s.lake ? 4 : s.stilts ? 3 : s.alley ? 2 : 1

export function duoTiming() {
  let credit = 0
  let from: Battle | undefined, target: Battle | undefined
  let start = 0, duration = 0
  let late = 0, reserve = 0, steady = 0

  function reset() {
    credit = start = duration = late = reserve = steady = 0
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
      duration = late = reserve = steady = 0
    } else if (next.time === target.time) {
      // 破阵慢动作期间可能没有发生模拟步，更新状态但不重启同一段插值。
      target = next
      return
    } else {
      // 从当前可见位置接续。快照提前送达时保留上一段剩余时间，避免突然加速。
      from = visual(target, now)
      const gap = now - start
      const simulated = (next.time - target.time) * 1000
      const remaining = Math.max(0, duration - gap)
      if (simulated < frameMs / 2) {
        // 慢动作通常每包推进一步，有时同一步连续发两包。重复包不重置插值。
        duration = Math.min(2 * frameMs, slowStepMs + remaining)
        late = reserve = steady = 0
      } else if (simulated > frameMs * 1.5) {
        // 丢失一份快照时分摊两段位移，不把缺失的包当作网络积压。
        duration = frameMs * 1.5
        late = reserve = steady = 0
      } else {
        // 只在持续迟到后放宽上限，连包追平后逐步回收。正常链路保持 50ms，
        // 常规抖动最多多等 25ms，严重积压也在 100ms 内到达权威位置。
        const deviation = Math.abs(gap - frameMs)
        steady = deviation < .2 ? steady + 1 : 0
        // 小幅波动时每包只收回余量的 5%，连续三包准点后再按 3ms 收回。
        const catchUp = steady >= 3 ? 3 : deviation <= 5 ? remaining * .05 : 0
        late = Math.min(frameMs, Math.max(0, late + gap - frameMs - catchUp))
        reserve = Math.max(frameMs / 2, late, reserve - 2)
        duration = frameMs + Math.min(reserve, Math.max(0, remaining - catchUp))
      }
    }
    start = now
    target = next
  }
  return { reset, input, receive, visual }
}
