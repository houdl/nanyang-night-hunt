import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDuoBattle, createLakeBattle } from '../src/game/combat.ts'
import { duoTiming } from '../src/ui/duoTiming.ts'

function frame(index) {
  const state = createDuoBattle()
  state.time = index / 20
  state.player.x = index
  return state
}

test('帧时间取整到 0.1 毫秒，30 至 144 Hz 均保留输入余量', () => {
  for (const hz of [30, 40, 50, 60, 75, 90, 120, 144]) {
    const clock = duoTiming()
    let last = 0, sent = 0
    for (let i = 1; i <= 10 * hz; i++) {
      const now = Math.floor(i * 10000 / hz) / 10
      if (clock.input((now - last) / 1000, true)) sent++
      last = now
    }
    assert.equal(sent, 300, '刷新率 ' + hz)
  }
})

test('掉帧只消费一次当前输入，暂停、掉线和重置不积攒待发送次数', () => {
  const clock = duoTiming()
  assert.equal(clock.input(.1, true), true)
  assert.equal(clock.input(.01, true), false)
  assert.equal(clock.input(.1, false), false)
  assert.equal(clock.input(.03, true), false)
  clock.reset()
  assert.equal(clock.input(.01, true), false)
  assert.equal(clock.input(.024, true), true)
  clock.reset()
  assert.equal(clock.input(.0666, true), true)
  assert.equal(clock.input(0, true), false)
})

test('正常收包仍只用 50 毫秒，生命、动作切换、技能事件不等插值完成', () => {
  const clock = duoTiming()
  const a = frame(0), b = frame(1)
  clock.receive(a, 100)
  assert.equal(clock.visual(a, 100), a)
  b.player.hp = 70
  b.player.action = 'dash'
  b.player.dashCd = 5
  b.events = [{type:'hit', target:'player', amount:30}]
  clock.receive(b, 150)
  const mid = clock.visual(b, 175)
  assert.equal(mid.player.x, .5)
  assert.equal(mid.player.hp, 70)
  assert.equal(mid.player.action, 'dash')
  assert.equal(mid.player.dashCd, 5)
  assert.equal(mid.events, b.events)
  assert.equal(clock.visual(b, 200), b)
  assert.equal(clock.visual(b, 300), b)
  assert.equal(b.player.x, 1)
})

test('交替 30 / 70 毫秒收包时，匀速移动在 60 FPS 下不停步或跳步', () => {
  const clock = duoTiming()
  let state = frame(0), last = 0, index = 0, arrival = 50
  clock.receive(state, 0)
  for (let i = 0; i <= 600; i++) {
    const now = 50 + i * 1000 / 60
    if (now >= arrival) {
      state = frame(++index)
      clock.receive(state, arrival)
      arrival += index % 2 ? 30 : 70
    }
    const x = clock.visual(state, now).player.x
    if (i) assert.ok(x > last && x - last < .4)
    assert.ok(x <= state.player.x)
    last = x
  }
})

test('连包从当前画面接续，额外缓冲不超过 25 毫秒，慢动作重复快照不重启插值', () => {
  const clock = duoTiming()
  clock.receive(frame(0), 0)
  const a = frame(1), b = frame(2), c = frame(3)
  clock.receive(a, 50)
  clock.receive(b, 75)
  clock.receive(c, 75)
  assert.equal(clock.visual(c, 75).player.x, .5)
  const duplicate = frame(3)
  clock.receive(duplicate, 125)
  assert.equal(clock.visual(duplicate, 150), duplicate)
})

test('小鬼闪现和巨龙分身切位立即生效，不用过渡坐标误导预警', () => {
  const clock = duoTiming()
  const a = frame(0), b = frame(1)
  a.boss.action = 'windup'
  Object.assign(b.boss, {skill:'blink', action:'pounce', x:8})
  clock.receive(a, 0)
  clock.receive(b, 50)
  assert.equal(clock.visual(b, 51).boss.x, 8)
  const lake = createLakeBattle(), mirror = createLakeBattle()
  mirror.lake.move = 'mirror'
  mirror.boss.x = 7
  mirror.time = .05
  clock.receive(lake, 100)
  clock.receive(mirror, 150)
  assert.equal(clock.visual(mirror, 151).boss.x, 7)
})

test('重连、长停顿、换关、结算和再战时直接展示新快照', () => {
  const clock = duoTiming()
  clock.receive(frame(1), 0)
  clock.receive(frame(2), 50)
  clock.reset()
  const resumed = frame(3)
  clock.receive(resumed, 60)
  assert.equal(clock.visual(resumed, 60), resumed)
  const late = frame(4)
  clock.receive(late, 300)
  assert.equal(clock.visual(late, 300), late)
  const next = createLakeBattle()
  next.time = .25
  clock.receive(next, 350)
  assert.equal(clock.visual(next, 350), next)
  const end = {...next, time:.30, status:'won'}
  clock.receive(end, 375)
  assert.equal(clock.visual(end, 375), end)
  const retry = createLakeBattle()
  clock.receive(retry, 425)
  assert.equal(clock.visual(retry, 425), retry)
})
