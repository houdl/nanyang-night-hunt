export type Ambience = 'shore' | 'rain' | 'cricket' | 'drip' | 'thunder' | 'breeze'

const seconds = { shore: 4.83, rain: 3.97, breeze: 4.51, cricket: .47, drip: .38, thunder: 2.87 }
const tau = Math.PI * 2
type Random = () => number

// 两次低通滤掉刺耳的高频，再减去缓慢变化的低频分量。每层都有独立的滤波历史。
function band(rate: number, random: Random, low: number, high: number) {
  const slow = 1 - Math.exp(-tau * low / rate)
  const fast = 1 - Math.exp(-tau * high / rate)
  let first = 0, second = 0, base = 0
  return () => {
    first += fast * (random() * 2 - 1 - first)
    second += fast * (first - second)
    base += slow * (second - base)
    return second - base
  }
}

// 水滴击中水面后气泡收缩，音高略微上扬，随后迅速衰减。
function ripple(out: Float32Array, rate: number, start: number, hz: number, decay: number, gain: number, rise: number) {
  const fade = Math.exp(-1 / (rate * decay))
  const step = tau * hz / rate
  const end = Math.min(out.length, start + Math.ceil(rate * decay * 7))
  // 用二阶振荡器在一滴水的起音和尾音间扫频，避免逐采样计算三角函数。
  const base = 2 * Math.cos(step), bend = 2 * Math.cos(step * (1 + rise)) - base
  let previous = 0, current = Math.sin(step), level = 1
  for (let i = start; i < end; i++) {
    const square = level * level
    out[i] += gain * level * (1 - square * square) * current
    const next = (base + bend * (1 - level)) * current - previous
    previous = current
    current = next
    level *= fade
  }
}

function lake(t: number) {
  return .55 + .29 * Math.sin(2.78 * t) + .16 * Math.sin(4.14 * t + .9)
}

function bed(id: 'shore' | 'rain' | 'breeze', out: Float32Array, rate: number, random: Random) {
  const wind = id === 'breeze', shore = id === 'shore'
  const body = band(rate, random, wind ? 48 : 108, wind ? 246 : 558)
  const air = band(rate, random, wind ? 670 : 820, wind ? 1630 : 3320)
  for (let i = 0; i < out.length; i++) {
    const t = i / rate
    if (wind) {
      const gust = .55 + .32 * Math.sin(1.46 * t - .65) + .13 * Math.sin(3.94 * t)
      out[i] = body() * (.46 + gust) + air() * (.058 + .22 * gust * gust)
    } else if (shore) {
      const wave = lake(t)
      out[i] = body() * (.38 + .68 * wave) + air() * (.05 + .24 * wave * wave)
    } else {
      out[i] = .51 * body() + air() * (.47 + .043 * Math.sin(2.1 * t))
    }
  }
  if (wind) return
  // 湖岸的细浪成簇拍岸。屋檐雨脚更密，偶有较重的水滴落在近处。
  const count = (shore ? 68 : 382) * out.length / rate
  for (let j = 0; j < count; j++) {
    const start = Math.floor(out.length * random())
    const size = random()
    const weight = size * size * size
    if (shore) {
      ripple(out, rate, start, 230 + 1140 * random() ** 2, .012 + .012 * random(), (.027 + .18 * weight) * lake(start / rate), .18)
    } else {
      ripple(out, rate, start, 720 + 2870 * random(), .0018 + .003 * random(), .028 + .22 * weight, .08)
    }
  }
}

function call(id: 'cricket' | 'drip' | 'thunder', out: Float32Array, rate: number, random: Random) {
  if (id === 'drip') {
    const spray = band(rate, random, 920, 3800)
    for (let i = 0; i < rate * .032; i++) out[i] = .78 * spray() * Math.exp(-i / (rate * .004))
    ripple(out, rate, 0, 613, .024, 1, .93)
    ripple(out, rate, Math.round(.008 * rate), 1793, .011, .31, .4)
    ripple(out, rate, Math.round(.073 * rate), 1102, .016, .25, .39)
  } else if (id === 'cricket') {
    // 一声短鸣分成两小段。翅膀擦动的脉冲带一点不规则间隔。
    for (const start of [0, .21]) {
      let at = start
      for (let n = 0; n < 5; n++) {
        ripple(out, rate, Math.round(rate * at), 2880 + random() * 93, .007, .61 + .33 * Math.sin(n * .7), .026)
        at += .023 + .004 * random()
      }
    }
  } else {
    const bass = band(rate, random, 27, 114)
    const roll = band(rate, random, 96, 408)
    for (let i = 0; i < out.length; i++) {
      const t = i / rate
      const rumble = .77 + .18 * Math.sin(9 * t) + .12 * Math.sin(23 * t)
      const echo = Math.max(0, t - .41)
      out[i] = bass() * rumble * (1 - Math.exp(-34 * t)) * Math.exp(-1.52 * t)
        + roll() * (.46 * Math.exp(-6.4 * t) + .18 * (1 - Math.exp(-22 * echo)) * Math.exp(-2.1 * echo))
    }
  }
  // 街巷反射，不改变干声的起音位置。
  for (const delay of [.047, .089]) {
    const n = Math.round(rate * delay)
    for (let i = n; i < out.length; i++) out[i] += .14 * out[i - n]
  }
}

export function ambience(id: Ambience, rate: number): Float32Array {
  const length = Math.round(rate * seconds[id])
  const loop = id === 'shore' || id === 'rain' || id === 'breeze'
  const overlap = loop ? Math.round(rate * .31) : 0
  const out = new Float32Array(length + overlap)
  let seed = Math.round(seconds[id] * 1000)
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296

  if (loop) {
    bed(id, out, rate, random)
    // 多渲染一小段尾音，折到开头做等功率交叉淡化。循环处保留相邻采样的自然斜率。
    for (let i = 0; i < overlap; i++) {
      const angle = i / overlap * Math.PI / 2
      out[i] = out[i + length] * Math.cos(angle) + out[i] * Math.sin(angle)
    }
  } else call(id, out, rate, random)

  let sum = 0, energy = 0, peak = 0
  for (let i = 0; i < length; i++) sum += out[i]
  const mean = sum / length
  for (let i = 0; i < length; i++) {
    const fade = loop ? 1 : Math.min(1, i / (rate * .002), (length - 1 - i) / (rate * .032))
    const sample = (out[i] - mean) * fade
    out[i] = sample
    energy += sample * sample
    peak = Math.max(peak, Math.abs(sample))
  }
  const gain = loop ? .1 / Math.sqrt(energy / length) : .8 / peak
  for (let i = 0; i < length; i++) out[i] *= gain
  if (!loop) out[0] = out[length - 1] = 0
  return out.subarray(0, length)
}
