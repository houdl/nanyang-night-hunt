import test from 'node:test'
import assert from 'node:assert/strict'
import { ambience } from '../src/audio/ambience.ts'

const rate = 24000
const loops = ['shore', 'rain', 'breeze']
const calls = ['cricket', 'drip', 'thunder']

function measure(samples) {
  let peak = 0, sum = 0, energy = 0, changes = 0
  for (let i = 0; i < samples.length; i++) {
    const x = samples[i]
    sum += x
    peak = Math.max(peak, Math.abs(x))
    energy += x * x
    if (i) changes += (x - samples[i - 1]) ** 2
  }
  return {
    peak, mean: sum / samples.length,
    rms: Math.sqrt(energy / samples.length),
    step: Math.sqrt(changes / (samples.length - 1)),
  }
}

test('六种环境音均为可复现的单声道 PCM，互不依赖生成顺序', () => {
  const ids = [...loops, ...calls]
  const first = ids.map(id => ambience(id, rate))
  for (const [index, id] of ids.entries()) {
    const samples = first[index]
    assert.ok(samples instanceof Float32Array)
    assert.ok(samples.every(Number.isFinite))
    assert.deepEqual(ambience(id, rate), samples)
  }
})

test('循环音量匹配，连接处连续且没有静音凹口，微风、湖水、细雨依次更明亮', () => {
  const changes = {}
  for (const id of loops) {
    const x = ambience(id, rate)
    const { mean, rms, step, peak } = measure(x)
    assert.ok(x.length >= 3 * rate && x.length <= 5 * rate)
    assert.ok(Math.abs(mean) < 1e-5 && peak < 1)
    assert.ok(Math.abs(rms - .1) < .005)
    // 循环接缝允许相邻采样自然起伏，但不应远大于普通采样间的变化。
    assert.ok(Math.abs(x[0] - x.at(-1)) < 2 * step)
    for (const end of [x.subarray(0, rate / 20), x.subarray(-rate / 20)]) {
      assert.ok(measure(end).rms > rms * .35)
    }
    changes[id] = step / rms
  }
  assert.ok(changes.rain < 1 && changes.rain > changes.shore && changes.shore > changes.breeze)
})

test('虫鸣、滴水与远雷首尾归零，峰值留有余量，尾音自然衰减', () => {
  for (const id of calls) {
    const x = ambience(id, rate)
    const { mean, rms, peak } = measure(x)
    assert.equal(x[0], 0)
    assert.equal(x.at(-1), 0)
    assert.ok(Math.abs(mean) < .001 && Math.abs(peak - .8) < .01)
    assert.ok(rms > .02 && measure(x.subarray(-rate / 50)).rms < .1 * rms)
    assert.ok(x.length <= rate * (id === 'thunder' ? 3 : 1))
  }
})

test('改变采样率保持同样的播放时长', () => {
  for (const id of ['breeze', 'drip']) {
    assert.equal(ambience(id, rate * 2).length, 2 * ambience(id, rate).length)
  }
})
