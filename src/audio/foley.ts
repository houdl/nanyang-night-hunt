// 以秒为单位，所有声部在本地叠成一段干声，播放端负责空间感与混音。
const seconds = {
  slash: .23, dash: .36, dodge: .31, hit: .2, heavy: .42, hurt: .34,
  critical:.32, fracture:.48,
  guard: .56, break: .65, steal: .47, pickup: .44, summon: .96,
  cackle: .74, slide: .76, sand: .64, slip: .52, warning: .45, rage: .88, splash: .58,
  kindle:.33, blowpipe:.21, seed:.29, vines:.48, lightning:.84, bloom:.69, ward:.65,
  vanish:.56, blink:.39, block:.32, burst:.57,
  thread:.62, leech:.66, gaze:.86, night:.95, walker:.72, wisps:.73, ritual:.92,
} as const
export type Effect = keyof typeof seconds

const tau = Math.PI * 2
const { sin, exp } = Math

// 状态变量滤波器的带通输出。扫频时保持两个积分器连续，补偿不同带宽的音量差。
function band(rate: number, q: number) {
  const k = 1 / q
  let a = 0, b = 0
  return (x: number, hz: number) => {
    const g = Math.tan(Math.PI * Math.min(.4, hz / rate))
    const d = 1 + g * (g + k)
    const v = (a + g * (x - b)) / d
    a = 2 * v - a
    b += 2 * g * v
    return v * Math.sqrt(k * d / g)
  }
}

export function foley(id: Effect, rate: number): Float32Array {
  const pcm = new Float32Array(Math.round(rate * seconds[id]))
  let seed = 137
  for (const ch of id) seed = Math.imul(seed, 31) + ch.charCodeAt(0)
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }

  // t 是本声部秒数，u 是进度。每层单独淡入、淡出，避免叠加瞬间的跳变。
  function add(at: number, length: number, sample: (t: number, u: number) => number) {
    const start = Math.round(at * rate)
    const n = Math.min(pcm.length - start, Math.round(length * rate))
    for (let i = 1; i < n - 1; i++) {
      const fade = Math.min(1, i / (.001 * rate), (n - 1 - i) / (.012 * rate))
      pcm[start + i] += fade * sample(i / rate, i / n)
    }
  }

  // 空气、布料、碎屑。通过扫频方向和峰值出现的时刻区分抽刀与收势。
  function noise(at: number, len: number, gain: number, from: number, to: number, peak = .04, q = .85) {
    const filter = band(rate, q)
    add(at, len, (_, u) => {
      const env = u < peak ? sin(u / peak * Math.PI / 2) : ((1 - u) / (1 - peak)) ** 2
      return gain * env * filter(2 * random() - 1, from + (to - from) * u)
    })
  }

  // 材质敲击的单个共振模态。起音较硬时，音高在十几毫秒内迅速回落。
  function ring(at: number, len: number, gain: number, hz: number, bend = 0) {
    add(at, len, (t, u) => gain * exp(-5 * u) * sin(tau * (hz * t + .016 * bend * (1 - exp(-t / .016)))))
  }

  function thump(at: number, len: number, gain: number, hz: number) {
    ring(at, len, gain, hz, hz * 1.8)
    ring(at + .004, len * .6, gain * .4, hz * 2.34, hz * 2)
    noise(at, len * .75, gain, hz * 4, hz)
    noise(at, .039, gain * .58, 1900, 680)
  }

  // 气流激励声带与口腔共振。怪笑分成数次短呼气，怒吼增加低频颤动。
  function voice(at: number, len: number, gain: number, pitch: number, mouth: number) {
    const throat = band(rate, 3), vowel = band(rate, 5), air = band(rate, 4)
    let phase = 0
    add(at, len, (t, u) => {
      const open = sin(Math.PI * u ** .54)
      const growl = id === 'rage' ? sin(tau * 34 * t + 2.3 * sin(71 * t) + .9 * sin(137 * t)) : 0
      const hz = pitch * (.99 - .28 * u + .29 * open + .07 * sin(106 * t) + .13 * growl)
      phase = (phase + hz / rate) % 1
      const pulse = (phase < .16 ? sin(Math.PI * phase / .16) : 0) - .102
      const breath = (random() - .5) * (1.05 - .8 * open + .25 * growl)
      const x = (id === 'hurt' ? .49 : .88) * pulse * open + breath
      const formants = throat(x, mouth * (.65 + .43 * open)) +
        .56 * vowel(x, 1.85 * mouth + 180 * open) + .23 * air(x, 2.8 * mouth + 280)
      return gain * open * (.65 + .25 * growl) * (formants + .26 * pulse)
    })
  }

  function spray(at: number, len: number, gain: number, count: number) {
    noise(at, len, gain * .64, 1470, 480, .12)
    noise(at + .02, len * .95, gain * .42, 4050, 1800, .22)
    // 水珠夹带的小气泡半径缩小时音高上扬。
    for (let i = 0; i < count; i++) {
      const u = random() ** 1.5
      const hz = 280 + 2300 * random() ** 2
      const amp = gain * (.36 + .51 * random()) * (1 - .6 * u)
      add(at + u * len, .031 + .051 * random(), (t, v) =>
        amp * exp(-4 * v) * sin(tau * t * hz * (1 + .29 * v)))
    }
  }

  switch (id) {
    // 飞头降蓄力。由绷紧的弦、脉搏、偏音铜铃、远处回声、木板脚步、三点鬼火和血祭低吟辨招。
    case 'thread':
      noise(0,.41,.38,370,1830,.68,2)
      for (const [i,hz] of [247,370,554].entries()) {
        ring(i*.08,.43,.59,hz,-159)
        ring(i*.08,.26,.21,hz*2.11,-214)
      }
      break
    case 'leech':
      noise(0,.58,.36,190,835,.46,3)
      for (const t of [0,.38]) {
        thump(t,.25,.74,74)
        thump(t+.096,.18,.54,93)
      }
      break
    case 'gaze':
      for (const hz of [493,499,738])ring(0,.84,.38,hz,-64)
      noise(.03,.77,.32,670,1980,.53,4)
      ring(.33,.53,.57,985,22)
      break
    case 'night':
      noise(0,.94,.39,1640,190,.28,1.85)
      voice(.11,.59,.48,257,652)
      voice(.24,.68,.46,189,565)
      break
    case 'walker':
      for (const t of [0,.32]) {
        thump(t,.39,.83,t?87:103)
        ring(t+.014,.31,.37,288,98)
        noise(t+.047,.27,.42,970,342,.06,1.6)
      }
      break
    case 'wisps':
      for (const [i,hz] of [293,440,587].entries()) {
        noise(i*.16,.39,.46,240,1420,.28,3)
        add(i*.16,.38,(t,u)=>.34*sin(Math.PI*u)**2*sin(tau*t*hz*(1-.42*u)))
      }
      break
    case 'ritual':
      ring(0,.88,.53,147,69)
      ring(.01,.82,.46,218,86)
      voice(.025,.89,.8,145,458)
      thump(.49,.41,.58,66)
      break
    case 'vanish':
      // 闪现前的吸气和上行泛音，在落点爆发前短暂收静。
      noise(0,.49,.7,310,2440,.78,3)
      for (const hz of [244,367]) {
        add(.018,.51,(t,u) => .36*sin(Math.PI*u)**2*sin(tau*hz*t*(1+.82*u)))
      }
      break
    case 'blink':
      thump(0,.28,.84,109)
      noise(0,.14,.9,3700,430,.08,1.75)
      ring(.009,.31,.53,733,470)
      ring(.024,.36,.38,487,240)
      noise(.042,.32,.58,940,185)
      break
    case 'block':
      // 暗影盾弹开投射物时闷响下沉，区别于剑客格挡的金属高音。
      noise(0,.104,.69,2260,570)
      ring(0,.31,.83,196,128)
      ring(.004,.25,.44,313,163)
      ring(.01,.22,.29,758,312)
      noise(.016,.28,.39,830,182,.13,3)
      break
    case 'burst':
      // 火符起爆后留一截燃烧的噼啪声。
      thump(0,.48,1,73)
      noise(.004,.39,1.25,1140,170,.1,1.2)
      noise(.028,.46,.67,425,109,.08)
      for (let i=0;i<19;i++) {
        noise(.04+random()*.45,.024+.047*random(),.19+.23*random(),1760+random()*2480,670)
      }
      break
    case 'kindle':
      noise(0,.3,1,430,1610,.17,1.5)
      noise(.04,.28,.43,2300,450,.1)
      for(let i=0;i<10;i++) noise(.047+i*.019,.024,.24,2100+random()*2100,630)
      ring(.01,.28,.34,303,310)
      break
    case 'blowpipe':
      noise(0,.14,.92,530,1880,.16,1.7)
      noise(.03,.178,.69,3120,1040,.13,4)
      ring(.012,.135,.52,635,230)
      ring(.02,.18,.29,1210,186)
      break
    case 'seed':
      ring(0,.205,.78,352,330)
      noise(.014,.21,.49,1140,370)
      spray(.015,.26,.83,16)
      break
    case 'vines':
      noise(0,.4,.64,295,2140,.23)
      for(const t of [0,.048,.127,.196]){
        noise(t,.083,.57,2630,680)
        ring(t,.24,.54,253+random()*128,64)
      }
      noise(.134,.31,.4,1520,315)
      break
    case 'lightning':
      noise(0,.19,.75,4200,570,.07)
      noise(.029,.54,.82,1640,130,.05)
      thump(.018,.47,1,84)
      thump(.115,.7,.89,59)
      noise(.21,.6,.58,330,98,.12)
      break
    case 'bloom':
      for (const [i,hz] of [293.66,440,587.33].entries()) {
        ring(i*.097,.48,.55,hz,-34)
        ring(i*.097,.29,.19,hz*2.011,12)
      }
      spray(.012,.54,.42,25)
      noise(0,.62,.26,360,1800,.3)
      break
    case 'ward':
      noise(0,.48,.67,270,1560,.22)
      thump(.039,.39,.42,105)
      ring(.058,.59,.48,392,46)
      ring(.064,.57,.38,587,16)
      ring(.13,.46,.29,787,88)
      break
    case 'slash':
      noise(0, .21, 1, 1210, 145, .32, 2.5)
      noise(.027, .15, .52, 4250, 920, .28)
      ring(.059, .171, .38, 1730, 295)
      ring(.066, .121, .25, 2543, 340)
      break
    case 'dash':
      noise(0, .35, 1, 620, 85, .21, 1.4)
      noise(.033, .16, .63, 710, 3210, .69, 2.3)
      thump(.078, .277, 1.06, 72)
      ring(.123, .23, .39, 1175, 310)
      break
    case 'dodge':
      noise(0, .207, .76, 427, 158, .28)
      noise(.017, .13, .27, 1500, 450, .36)
      noise(.12, .17, .42, 620, 180, .53)
      thump(.181, .125, .63, 132)
      break
    case 'hit':
      thump(0, .19, .86, 126)
      noise(.005, .071, .77, 3420, 1200)
      ring(.008, .18, .36, 980, 140)
      ring(.013, .126, .26, 1860)
      break
    case 'heavy':
      thump(0, .41, 1.15, 69)
      noise(.002, .118, .97, 2660, 640)
      // 先撞上硬面，再让击打的余力沉下去。中低频泛音在手机扬声器上也能听见。
      ring(.007,.122,.6,375,235)
      thump(.034, .22, .66, 139)
      ring(.071,.31,.64,118,66)
      ring(.078,.223,.35,237,78)
      noise(.044, .37, .67, 390, 75, .08, 1.4)
      ring(.015, .34, .44, 735, 75)
      ring(.023, .23, .31, 1390, 280)
      break
    case 'critical':
      // 铁刃先咬住目标，再响起一对铜片泛音。收尾短于游侠最快连射的间隔。
      thump(0,.25,1,104)
      noise(.002,.068,1.03,4250,1150)
      ring(.006,.15,.37,1840,318)
      ring(.021,.29,.56,1175,62)
      ring(.038,.27,.33,1760,25)
      ring(.042,.14,.19,2870)
      // 金芒展开时留一道略晚的短促回响，不额外占用播放声部。
      ring(.071,.236,.38,2349,28)
      ring(.079,.184,.24,1175,12)
      break
    case 'fracture':
      // 失衡时先裂后塌，低频与触发破防的那一击错开。
      for (const [i,hz] of [934,622,349].entries()) {
        const at=.034*i
        noise(at,.086,.86,3270-490*i,510)
        ring(at,.19,.52,hz,219)
      }
      thump(.079,.39,1.1,78)
      ring(.095,.34,.67,159,61)
      noise(.14,.31,.36,1920,265,.11,1.9)
      for(let i=0;i<12;i++) ring(.1+random()*.26,.1,.22,750+2240*random())
      break
    case 'hurt':
      thump(0, .25, 1, 98)
      voice(.016, .27, .9, 119, 569)
      noise(.061, .277, .23, 720, 320, .42)
      break
    case 'guard':
      thump(0, .16, .67, 167)
      noise(0, .095, .98, 4550, 1500)
      ring(.002, .56, .61, 880)
      ring(.004, .36, .4, 2018)
      ring(.007, .26, .22, 3440)
      ring(.016, .45, .32, 1175)
      ring(.018, .18, .17, 2770)
      break
    case 'break':
      thump(0, .46, 1, 73)
      noise(.02, .58, .57, 2160, 240, .16)
      for (const [i, hz] of [1175, 1568, 1760].entries()) {
        const at = i * .057
        noise(at, .091, .69, 4100, 870)
        ring(at, .53, .56, hz)
        ring(at + .006, .37, .34, hz * 1.71)
      }
      for (let i = 0; i < 26; i++) ring(.08 + random() * .43, .12, .21, 1100 + 3100 * random())
      break
    case 'steal':
      noise(0, .42, .83, 245, 1540, .87, 3)
      noise(.055, .36, .37, 950, 3800, .81)
      for (const [i, hz] of [880, 587, 440, 294].entries()) {
        ring(.035 + .089 * i, .16, .36, hz, 72)
      }
      thump(.367, .1, .52, 135)
      break
    case 'pickup':
      for (const [i, hz] of [587.33, 880, 1174.66].entries()) {
        const at = i * .065
        ring(at, .3, .55, hz)
        ring(at, .18, .16, hz * 2.73)
        noise(at, .048, .21, 3350, 1750)
      }
      break
    case 'summon':
      noise(0, .95, .9, 120, 58, .17, 1.4)
      thump(.074, .86, 1.1, 54)
      ring(.088, .85, .7, 147, 22)
      ring(.143, .81, .41, 220, 10)
      noise(.1, .72, .49, 520, 140, .09)
      for (let i = 0; i < 17; i++) noise(.09 + random() * .51, .09, .28, 730 + random() * 1750, 300)
      break
    case 'cackle':
      voice(0, .143, .83, 271, 907)
      voice(.12, .154, 1.08, 375, 1110)
      voice(.267, .14, .79, 340, 940)
      voice(.431, .28, .68, 234, 742)
      noise(.378, .36, .13, 2370, 1070, .26)
      break
    case 'slide':
      noise(0, .75, .72, 630, 125, .25, 3)
      noise(.11, .43, .47, 1410, 330, .58, 12)
      spray(0, .44, .57, 36)
      spray(.21, .54, .56, 45)
      break
    case 'sand':
      noise(0, .08, .76, 1190, 410, .13, 7)
      thump(.063, .19, .89, 128)
      noise(.057, .58, .5, 3800, 1240, .21)
      for (let i = 0; i < 72; i++) {
        const u = random()
        noise(.081 + u * .5, .008 + random() * .04, .71 * (1 - u), 900 + 4400 * random(), 580)
      }
      break
    case 'slip':
      noise(0, .181, .83, 1840, 250, .18, 6)
      thump(.142, .36, 1.06, 86)
      ring(.149,.24,.51,622,170)
      ring(.181,.27,.49,349,109)
      spray(.146, .37, .71, 34)
      break
    case 'warning':
      for (const at of [0, .144]) {
        thump(at, .23, .54, 153)
        ring(at, .3, .57, 392, 75)
        ring(at, .25, .33, 932)
      }
      noise(.06, .36, .36, 440, 1750, .78)
      break
    case 'rage':
      voice(0, .88, 1.38, 109, 537)
      voice(.06, .75, .56, 175, 720)
      noise(.025, .85, .34, 255, 96, .3, 1.6)
      thump(.084, .72, .54, 62)
      break
    case 'splash':
      noise(0, .34, .76, 430, 140, .12)
      spray(.009, .57, 1, 78)
      break
  }

  // 滤掉直流，软限幅收住极短尖峰。末端独立淡出，避免滤波尾音在截断时跳变。
  const pole = exp(-tau * 30 / rate)
  let dc = 0, peak = 0
  for (let i = 0; i < pcm.length; i++) {
    dc += (1 - pole) * (pcm[i] - dc)
    pcm[i] = (pcm[i] - dc) * Math.min(1, (pcm.length - i - 1) / (.008 * rate))
    peak = Math.max(peak, Math.abs(pcm[i]))
  }
  const drive = id === 'guard' || id === 'heavy' || id === 'critical' || id === 'fracture' ? 1.72 : .87
  const gain = drive / peak
  const norm = .8 / Math.tanh(drive)
  for (let i = 0; i < pcm.length; i++) pcm[i] = norm * Math.tanh(gain * pcm[i])
  pcm[pcm.length - 1] = 0
  return pcm
}
