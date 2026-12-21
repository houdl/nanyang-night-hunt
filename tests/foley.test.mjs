import test from 'node:test'
import assert from 'node:assert/strict'
import { foley } from '../src/audio/foley.ts'

const rate = 24000
const effects = [
  'slash', 'dash', 'dodge', 'hit', 'heavy', 'hurt', 'guard', 'break', 'steal',
  'critical', 'fracture',
  'pickup', 'summon', 'cackle', 'slide', 'sand', 'slip', 'warning', 'rage', 'splash',
  'kindle', 'blowpipe', 'seed', 'vines', 'lightning', 'bloom', 'ward',
  'vanish', 'blink', 'block', 'burst',
  'thread', 'leech', 'gaze', 'night', 'walker', 'wisps', 'ritual',
]

function rms(pcm) {
  return Math.sqrt(pcm.reduce((sum, x) => sum + x * x, 0) / pcm.length)
}

test('每个音效独立生成有限单声道样本，首尾归零并留出叠音余量', () => {
  for (const id of effects) {
    const pcm = foley(id, rate)
    assert.ok(pcm instanceof Float32Array, id)
    assert.ok(pcm.length >= rate * .1 && pcm.length <= rate, id)
    assert.equal(pcm[0], 0, id)
    assert.equal(pcm.at(-1), 0, id)
    const peak = pcm.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
    const average = pcm.reduce((sum, x) => sum + x, 0) / pcm.length
    const level = rms(pcm)
    assert.ok(Math.abs(peak - .8) < .001, id)
    assert.ok(Math.abs(average) < .002, id)
    assert.ok(level > .08 && level < .24, id)
  }
})

test('同一音效的波形与生成顺序无关，改变采样率仍保持时长', () => {
  const first = effects.map(id => foley(id, rate))
  for (let i = effects.length - 1; i >= 0; i--) {
    const again = foley(effects[i], rate)
    assert.notEqual(again, first[i])
    assert.ok(again.every((x, j) => x === first[i][j]), effects[i])
  }
  const hi = foley('slash', 2 * rate)
  assert.equal(hi.length, 2 * first[0].length)
  assert.ok(hi.every(Number.isFinite))
})

test('风刃以中高频为主，重击低频比普通命中更强，地鸣最重', () => {
  // 用约 200 Hz 的一阶低通比较低频能量占比，不绑定单个波形样本。
  function bass(id) {
    let low = 0, bassEnergy = 0, total = 0
    for (const sample of foley(id, rate)) {
      low += .05 * (sample - low)
      bassEnergy += low * low
      total += sample * sample
    }
    return bassEnergy / total
  }
  const [slash, hit, heavy, summon] = ['slash', 'hit', 'heavy', 'summon'].map(bass)
  assert.ok(slash < hit && hit < heavy && heavy < summon)
})

test('击中立即起音，窃能先吸气后收束，滑倒的撞地声晚于刹滑声', () => {
  function window(id, start) {
    const pcm = foley(id, rate)
    return rms(pcm.subarray(Math.round(rate * start), Math.round(rate * (start + .05))))
  }
  assert.ok(window('hit', 0) > 2 * window('hit', .08))
  assert.ok(window('steal', .3) > 2 * window('steal', 0))
  assert.ok(window('slip', .15) > 1.4 * window('slip', 0))
})
