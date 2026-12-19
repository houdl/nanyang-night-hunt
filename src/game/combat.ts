// 单人和双人战斗共用判定。每帧只依赖输入和可序列化状态，由调用方固定以 1/60 秒推进。
export const ARENA_RADIUS = 11
export const RULES = {
  speed: 5.8, attackRange: 2.45, attackEnergy: 6,
  dodgeCd: 1.25, dodgeTime: .36, dodgeDistance: 3.3,
  counterCd: 3, counterCost: 20, guardTime: .65,
  dashCd: 3.5, dashCost: 30, dashRange: 6, dashTime: .3,
  pounceWidth: 2.2, pounceTime: .32, windupTime: 1.05, stealAmount: 35,
  rageThreshold: .3, stunTime: 2, weaknessBonus: 1.6,
  shadeWindup: 1.7, shadePounce: .36, shadeWidth: 1.6,
  shadeDamage: 5, shadeBurst: 3.3, shadeReward: 30,
  duoBossHp: 880, playerSpacing: 1.15,
} as const

// 雨后巷道的两根绳索共用一袋沙。预警宽度为直径，lockAt 是蓄力动作的进度。
export const ALLEY = {
  ropeX: 2.6, ropeZ: 4, reach: 1.9, sandRadius: 2.45, sandTime: 4, cooldown: 8,
  bossHp: 1000, lockAt: .55, slideWidth: 2.4, slideSpeed: 27, slipTime: 3,
  windup: 1.5, firstWindup: 2.05, rageWindup: 1.1, damage: 24, rageDamage: 30,
  oilDamage: .55, oilStagger: .45,
} as const

const formation = [[0, .1], [-2.2, -1.35], [2.2, -1.35]]
const combo = [
  { duration: .4, damage: 10, stagger: 4 },
  { duration: .45, damage: 12, stagger: 5 },
  { duration: .58, damage: 17, stagger: 8 },
]
type Point = { x: number, z: number }
type Seat = 0 | 1
type Actor = Point & {
  yaw: number, hp: number, maxHp: number, progress: number, duration: number
}
export type Player = Actor & {
  action: 'idle' | 'run' | 'attack' | 'dodge' | 'guard' | 'counter' | 'dash' | 'hurt' | 'dead'
  energy: number, maxEnergy: number, combo: number, comboUntil: number, struck: boolean
  dodgeCd: number, counterCd: number, dashCd: number
}
type Boss = Actor & {
  action: 'chase' | 'windup' | 'pounce' | 'flee' | 'recover' | 'stunned' | 'dead'
  enraged: boolean, stagger: number, maxStagger: number, attacks: number
  targetX: number, targetZ: number, stealing: boolean, stolen: number, dodged: boolean
  targetSeat?: Seat, stolenSeat?: Seat
}
export type Shade = Point & {
  id: number, yaw: number, progress: number, targetX: number, targetZ: number
  action: 'idle' | 'windup' | 'pounce' | 'dead'
}
export type BattleInput = Point & {
  attack: boolean, dodge: boolean, counter: boolean, dash: boolean
  interact?: boolean
}
export type BattleEvent = {
  type: 'hit' | 'evade' | 'guard' | 'steal' | 'drop' | 'pickup' | 'stun' | 'rage' | 'won' | 'lost' | 'miss' | 'energy'
    | 'shatter' | 'break' | 'sand' | 'slip'
  target: 'player' | 'boss'
  seat?: Seat
  amount?: number
  shadeId?: number, x?: number, z?: number
}
export type Battle = {
  time: number, status: 'playing' | 'won' | 'lost', player: Player, partner?: Player, boss: Boss
  shades: Shade[], shattered: number
  alley?: { sand: number, cooldown: number, ropeX: number, hits: number }
  orb: (Point & { amount: number, readyAt: number, seat?: Seat }) | null
  events: BattleEvent[]
}

export function createBattle({ opening = false } = {}): Battle {
  const spawn = { x: 0, z: 4 }
  return {
    time: 0, status: 'playing', orb: null, events: [],
    shattered: 0,
    shades: opening ? formation.map(([x, z], id) => ({
      id, x, z, yaw: heading({ x, z }, spawn), progress: 0, action: 'idle',
      targetX: spawn.x, targetZ: spawn.z,
    })) : [],
    player: {
      ...spawn, yaw: Math.PI, hp: 100, maxHp: 100, energy: 70, maxEnergy: 100,
      action: 'idle', progress: 0, duration: 1, combo: 0, comboUntil: 0, struck: false,
      dodgeCd: 0, counterCd: 0, dashCd: 0,
    },
    boss: {
      x: 0, z: -3, yaw: 0, hp: 520, maxHp: 520, stagger: 0, maxStagger: 100,
      action: 'chase', progress: 0, duration: 1, targetX: 0, targetZ: 4,
      enraged: false, stealing: false, stolen: 0, dodged: false, attacks: 0,
    },
  }
}

function pair(opening: boolean, hp: number) {
  const state = createBattle({ opening })
  state.player.x = -RULES.playerSpacing
  state.boss.maxHp = state.boss.hp = hp
  state.boss.targetSeat = 0
  return { ...state, partner: { ...state.player, x: RULES.playerSpacing } }
}

export function createDuoBattle(): Battle {
  const state = pair(true, RULES.duoBossHp)
  // 中、左两只扑向左侧出生点，右边一只扑向右侧。出招后路径不随玩家改变。
  for (const shade of state.shades) {
    const target = shade.x > 0 ? state.partner : state.player
    shade.yaw = heading(shade, target)
    shade.targetX = target.x
    shade.targetZ = target.z
  }
  return state
}

export function createAlleyBattle(): Battle {
  const state = pair(false, ALLEY.bossHp)
  state.alley = { sand: 0, cooldown: 0, ropeX: 0, hits: 0 }
  pose(state.boss, 'chase', .35)
  return state
}

export function nearRope(p: Point) {
  return Math.hypot(Math.abs(p.x) - ALLEY.ropeX, p.z - ALLEY.ropeZ) <= ALLEY.reach
}

export function canPullSand(state: Battle, p: Player) {
  return state.status === 'playing' && state.alley?.cooldown === 0 && p.hp > 0 && nearRope(p)
    && (p.action === 'idle' || p.action === 'run' || p.action === 'attack' || p.progress === 1)
}

function emit(state: Battle, p: Player, event: BattleEvent) {
  if (state.partner) event.seat = p === state.partner ? 1 : 0
  state.events.push(event)
}

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.z - a.z)
const heading = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z)

function move(a: Point, yaw: number, length: number) {
  a.x += Math.sin(yaw) * length
  a.z += Math.cos(yaw) * length
  const scale = Math.max(1, Math.hypot(a.x, a.z) / ARENA_RADIUS)
  a.x /= scale
  a.z /= scale
}

function pose<T extends Actor & { action: string }>(actor: T, action: T['action'], duration = 1) {
  actor.action = action
  actor.duration = duration
  actor.progress = 0
}

function advance(actor: Actor, dt: number) {
  actor.progress = Math.min(1, actor.progress + dt / actor.duration)
  if (actor.progress > 1 - 1e-9) actor.progress = 1
}

function cooldown(remaining: number, dt: number) {
  return remaining - dt < 1e-9 ? 0 : remaining - dt
}

function hurtBoss(state: Battle, p: Player, damage: number, stagger: number) {
  const { boss: b } = state
  const weak = b.action === 'stunned'
  // 油层使正面硬拼效率较低。引滑、闪开或格挡后的破绽期可打出完整伤害。
  if (state.alley && !weak && b.action !== 'recover') {
    damage *= ALLEY.oilDamage
    stagger = Math.round(stagger * ALLEY.oilStagger)
  }
  const amount = Math.min(b.hp, Math.round(damage * (weak ? RULES.weaknessBonus : 1)))
  b.hp -= amount
  emit(state, p, { type: 'hit', target: 'boss', amount })
  if (!b.hp) {
    pose(b, 'dead')
    state.status = 'won'
    state.shades.length = 0
    emit(state, p, { type: 'won', target: 'boss' })
    return
  }
  if (b.stolen) {
    state.orb = { x: b.x, z: b.z, amount: b.stolen, readyAt: state.time + .25 }
    if (state.partner) state.orb.seat = b.stolenSeat
    emit(state, p, { type: 'drop', target: 'boss', amount: b.stolen })
    delete b.stolenSeat
    b.stolen = 0
    b.stealing = false
    pose(b, 'recover', 1)
  }
  if (!b.enraged && b.hp <= b.maxHp * RULES.rageThreshold) {
    b.enraged = true
    emit(state, p, { type: 'rage', target: 'boss' })
  }
  if (weak) return
  b.stagger = Math.min(b.maxStagger, b.stagger + stagger)
  if (b.stagger === b.maxStagger) {
    b.stealing = false
    pose(b, 'stunned', RULES.stunTime)
    emit(state, p, { type: 'stun', target: 'boss' })
  }
}

function chooseAction(state: Battle, p: Player, input: BattleInput) {
  const { boss: b } = state
  if (p.progress === 1) pose(p, 'idle')
  if (p.action !== 'idle' && p.action !== 'run' && p.action !== 'attack') return

  // 闪避和技能可取消普攻。定身格挡、受击和翻滚中不接受新的动作。
  const moving = !!(input.x || input.z)
  const facing = heading(p, b)
  if (input.dodge && !p.dodgeCd) {
    p.yaw = moving ? Math.atan2(input.x, input.z) : facing + Math.PI / 2
    p.dodgeCd = RULES.dodgeCd
    pose(p, 'dodge', RULES.dodgeTime)
    return
  }
  const guard = input.counter && !p.counterCd
  if (guard || (input.dash && !p.dashCd)) {
    const cost = guard ? RULES.counterCost : RULES.dashCost
    if (p.energy >= cost) {
      p.energy -= cost
      p.yaw = facing
      p.struck = false
      if (guard) {
        p.counterCd = RULES.counterCd
        pose(p, 'guard', RULES.guardTime)
      } else {
        p.dashCd = RULES.dashCd
        pose(p, 'dash', RULES.dashTime)
      }
      return
    }
    emit(state, p, { type: 'energy', target: 'player', amount: cost })
  }
  if (p.action === 'attack') return
  if (input.attack) {
    p.combo = state.time <= p.comboUntil ? p.combo % 3 + 1 : 1
    const duration = combo[p.combo - 1].duration
    p.comboUntil = state.time + duration + .4
    p.struck = false
    pose(p, 'attack', duration)
  } else {
    const next = moving ? 'run' : 'idle'
    if (p.action !== next) pose(p, next)
  }
}

function preparePlayer(state: Battle, p: Player, input: BattleInput, dt: number) {
  p.dodgeCd = cooldown(p.dodgeCd, dt)
  p.counterCd = cooldown(p.counterCd, dt)
  p.dashCd = cooldown(p.dashCd, dt)
  chooseAction(state, p, input)
}

function updatePlayer(state: Battle, p: Player, input: BattleInput, dt: number) {
  const { boss: b } = state
  const previous = p.progress
  advance(p, dt)
  if (p.action === 'dodge') {
    move(p, p.yaw, RULES.dodgeDistance * (p.progress - previous))
    return
  }
  if (p.action === 'hurt') return
  if (p.action === 'run' || p.action === 'attack') {
    const speed = p.action === 'attack' && distance(p, b) <= RULES.attackRange ? .5 : 1
    const strength = Math.min(1, Math.hypot(input.x, input.z))
    move(p, Math.atan2(input.x, input.z), strength * speed * RULES.speed * dt)
  }
  p.yaw = p.action === 'run' ? Math.atan2(input.x, input.z) : heading(p, b)

  if (p.action === 'dash') {
    move(p, p.yaw, Math.min(RULES.dashRange * (p.progress - previous), Math.max(0, distance(p, b) - 1.25)))
    const range = state.shades.length ? RULES.attackRange : 1.5
    if (!p.struck && p.progress >= .4 && distance(p, b) <= range) {
      p.struck = true
      shatterNearby(state, p, RULES.shadeBurst)
      hurtBoss(state, p, 24, 38)
    }
  } else if ((p.action === 'attack' || p.action === 'counter') && !p.struck && p.progress >= .4) {
    p.struck = true
    const cutShade = shatterNearby(state, p, RULES.attackRange)
    const inRange = distance(p, b) <= RULES.attackRange
    if (p.action === 'attack' && (cutShade || inRange)) {
      p.energy = Math.min(p.maxEnergy, p.energy + RULES.attackEnergy)
    }
    if (!inRange) return
    if (p.action === 'counter') hurtBoss(state, p, 33, 40)
    else {
      const slash = combo[p.combo - 1]
      hurtBoss(state, p, slash.damage, slash.stagger)
    }
  }
}

// 从小鬼身边挑选最远的可达落点，避免它偷到能量后直冲场地边界卡住。
function startFlight(state: Battle, p: Player) {
  const { boss: b } = state
  const ally = p === state.player ? state.partner : state.player
  let best = 0
  for (let i = 0; i < 12; i++) {
    const target = { x: b.x, z: b.z }
    move(target, heading(p, b) + i * Math.PI / 6, 6)
    const nearest = ally?.hp ? Math.min(distance(target, p), distance(target, ally)) : distance(target, p)
    const score = nearest - .1 * Math.hypot(target.x, target.z)
    if (score > best) {
      b.targetX = target.x
      b.targetZ = target.z
      best = score
    }
  }
  b.yaw = Math.atan2(b.targetX - b.x, b.targetZ - b.z)
  pose(b, 'flee', 2.6)
}

function hurtPlayer(state: Battle, p: Player, damage: number) {
  const amount = Math.min(p.hp, damage)
  p.hp -= amount
  emit(state, p, { type: 'hit', target: 'player', amount })
  if (p.hp === 0) {
    pose(p, 'dead')
    if (state.player.hp || state.partner?.hp) return
    state.status = 'lost'
    state.shades.length = 0
    emit(state, p, { type: 'lost', target: 'player' })
  } else pose(p, 'hurt', .28)
}

function parry(state: Battle, p: Player) {
  pose(p, 'counter', .45)
  emit(state, p, { type: 'guard', target: 'player' })
}

// 一次扑击只结算一人。按实际距离判定，队友可以抢在被锁定者身前拦截。
function contact(state: Battle, point: Point, radius: number) {
  const { player: p, partner: ally } = state
  const gap = p.hp && p.action !== 'dodge' ? distance(p, point) : Infinity
  if (ally?.hp && ally.action !== 'dodge') {
    const other = distance(ally, point)
    if (other <= radius && other < gap) return ally
  }
  return gap <= radius ? p : null
}

function collide(state: Battle, p: Player) {
  const { boss: b } = state
  if (p.action === 'guard') {
    b.stealing = false
    parry(state, p)
    pose(b, 'recover', .95)
    return
  }
  hurtPlayer(state, p, b.enraged ? 20 : b.attacks === 1 ? 8 : 15)
  if (state.status === 'lost') return
  if (p.hp && b.stealing && p.energy) {
    b.stolen = Math.min(p.energy, RULES.stealAmount)
    if (state.partner) b.stolenSeat = p === state.partner ? 1 : 0
    p.energy -= b.stolen
    emit(state, p, { type: 'steal', target: 'player', amount: b.stolen })
    startFlight(state, p)
  } else {
    b.stealing = false
    pose(b, 'recover', .85)
  }
}

// 只有主动击散的幻影计入破阵。击中玩家或冲到终点时也会消散，但不奖励。
function shatterNearby(state: Battle, p: Player, radius: number) {
  const before = state.shattered
  for (const shade of state.shades) {
    if (shade.action === 'dead' || distance(p, shade) > radius) continue
    shade.action = 'dead'
    state.shattered++
    emit(state, p, { type: 'shatter', target: 'boss', shadeId: shade.id, x: shade.x, z: shade.z })
  }
  if (before === state.shattered) return false
  if (state.shattered === formation.length) {
    for (const member of [state.player, state.partner]) {
      if (member?.hp) member.energy = Math.min(member.maxEnergy, member.energy + RULES.shadeReward)
    }
    emit(state, p, { type: 'break', target: 'boss' })
  }
  return true
}

// 只在开场运行，三只幻影共用同一时钟。先推进全部位置，再处理这一帧的范围判定。
function updateShades(state: Battle) {
  const { shades, player, partner, time } = state
  const winding = time < RULES.shadeWindup - 1e-9
  for (const shade of shades) {
    if (shade.action === 'dead') continue
    if (winding) {
      shade.action = 'windup'
      shade.progress = time / RULES.shadeWindup
    } else {
      const previous = shade.action === 'pounce' ? shade.progress : 0
      shade.action = 'pounce'
      shade.progress = Math.max(0, Math.min(1, (time - RULES.shadeWindup) / RULES.shadePounce))
      const fraction = (shade.progress - previous) / (1 - previous)
      shade.x += (shade.targetX - shade.x) * fraction
      shade.z += (shade.targetZ - shade.z) * fraction
    }
  }
  // 翻滚在扑击途中穿过幻影时，按翻滚周围的范围判定破阵。
  if (!winding) {
    if (player.action === 'dodge') shatterNearby(state, player, RULES.shadeBurst)
    if (partner?.action === 'dodge') shatterNearby(state, partner, RULES.shadeBurst)
  }
  const damage = [0, 0]
  for (const shade of shades) {
    if (shade.action !== 'pounce') continue
    const p = contact(state, shade, RULES.shadeWidth / 2)
    if (p?.action === 'guard') {
      parry(state, p)
      shatterNearby(state, p, RULES.attackRange)
    } else if (p) {
      damage[p === player ? 0 : 1] += RULES.shadeDamage
      shade.action = 'dead'
    }
    if (shade.progress === 1) shade.action = 'dead'
  }
  if (damage[0]) hurtPlayer(state, player, damage[0])
  if (damage[1] && partner) hurtPlayer(state, partner, damage[1])
  state.shades = shades.filter(shade => shade.action !== 'dead')
}

// 首扑找最近的存活目标。此后每次重新追击换人，避免只追同一名近战玩家。
function resumeChase(state: Battle) {
  const { boss: b, player, partner } = state
  if (partner) b.targetSeat = partner.hp && (!player.hp || b.targetSeat === 0) ? 1 : 0
  pose(b, 'chase', state.alley ? .65 : 1)
}

// 拉绳按席位顺序结算。先扣上一帧的计时，同帧双拉也只会铺一次沙。
function updateSand(state: Battle, first: BattleInput, second: BattleInput | undefined, dt: number) {
  const { alley, player, partner } = state
  if (!alley) return
  alley.sand = cooldown(alley.sand, dt)
  alley.cooldown = cooldown(alley.cooldown, dt)
  const puller = first.interact && canPullSand(state, player) ? player :
    partner && second?.interact && canPullSand(state, partner) ? partner : null
  if (!puller) return
  alley.sand = ALLEY.sandTime
  alley.cooldown = ALLEY.cooldown
  alley.ropeX = Math.sign(puller.x) * ALLEY.ropeX
  emit(state, puller, { type: 'sand', target: 'player', x: alley.ropeX, z: ALLEY.ropeZ })
}

const center = { x: 0, z: 0 }

// 线段首次进入圆的比例。滑行每步都扫过整段距离，也用于伙伴判断预警线。
function crossing(from: Point, toX: number, toZ: number, point: Point, radius: number) {
  const x = from.x - point.x, z = from.z - point.z
  const outside = x*x + z*z - radius*radius
  if (outside <= 0) return 0
  const dx = toX - from.x, dz = toZ - from.z
  const ahead = -x*dx - z*dz, length2 = dx*dx + dz*dz
  const discriminant = ahead*ahead - length2*outside
  if (ahead <= 0 || discriminant < 0) return Infinity
  const fraction = (ahead - Math.sqrt(discriminant)) / length2
  return fraction <= 1 ? fraction : Infinity
}

// 当前路线上的沙地是否能先于接触玩家截住滑行，计入沙地消退时间。
export function sandProtects(state: Battle, player: Player): boolean {
  const { boss:b, alley } = state
  if (!alley?.sand || b.action!=='windup') return false
  const at = crossing(b,b.targetX,b.targetZ,center,ALLEY.sandRadius)
  const contactAt = crossing(b,b.targetX,b.targetZ,player,ALLEY.slideWidth/2)
  const length = Math.hypot(b.targetX-b.x,b.targetZ-b.z)
  return at<=1 && at<=contactAt &&
    alley.sand > b.duration*(1-b.progress)+at*Math.max(.14,length/ALLEY.slideSpeed)+1/60
}

// 预警延伸到剑客身后，沿射线截到场地边界，避免贴边时改变滑行方向。
function aimSlide(b: Boss, p: Player) {
  b.yaw = heading(b, p)
  const dx = Math.sin(b.yaw), dz = Math.cos(b.yaw)
  const dot = b.x*dx + b.z*dz
  const wall = Math.sqrt(Math.max(0, dot*dot + ARENA_RADIUS**2 - b.x*b.x - b.z*b.z)) - dot
  const length = Math.min(Math.max(0, wall), Math.max(8, distance(b, p) + 2.8))
  b.targetX = b.x + dx*length
  b.targetZ = b.z + dz*length
}

function slide(state: Battle, target: Player, fraction: number) {
  const { boss: b, player, partner, alley } = state
  if (!alley) return
  const dx = (b.targetX-b.x)*fraction, dz = (b.targetZ-b.z)*fraction
  const entry = (p: Point, radius: number) => crossing(b, b.x+dx, b.z+dz, p, radius)
  const stop = alley.sand ? entry(center, ALLEY.sandRadius) : Infinity
  // 油鬼仔能穿过两人。按先后判定拦截与沙地，每名剑客每轮最多受击一次。
  const hits = []
  for (const p of [player, partner]) {
    const bit = p === player ? 1 : 2
    if (!p?.hp || p.action === 'dodge' || (alley.hits & bit)) continue
    const at = entry(p, ALLEY.slideWidth/2)
    if (at < stop) hits.push({ p, bit, at })
  }
  for (const { p, bit, at } of hits.sort((a,b) => a.at-b.at)) {
    if (p.action === 'guard') {
      b.x += dx*at
      b.z += dz*at
      parry(state, p)
      pose(b, 'recover', 1.15)
      return
    }
    alley.hits |= bit
    hurtPlayer(state, p, b.enraged ? ALLEY.rageDamage : ALLEY.damage)
    if (state.status === 'lost') {
      b.x += dx*at
      b.z += dz*at
      return
    }
  }
  b.x += dx*Math.min(stop, 1)
  b.z += dz*Math.min(stop, 1)
  if (stop <= 1) {
    alley.sand = 0
    b.stagger = b.maxStagger
    pose(b, 'stunned', ALLEY.slipTime)
    emit(state, target, { type: 'slip', target: 'boss', x: b.x, z: b.z })
  } else if (b.progress === 1) {
    if (!alley.hits) emit(state, target, b.dodged ? { type: 'evade', target: 'player' } : { type: 'miss', target: 'boss' })
    pose(b, 'recover', alley.hits ? .55 : .95)
  }
}

function updateOilGhost(state: Battle, dt: number) {
  const { boss: b, player, partner, alley } = state
  if (!alley) return
  const target = b.targetSeat === 1 && partner ? partner : player
  const previous = b.progress
  advance(b, dt)
  switch (b.action) {
    case 'chase': {
      // 滑行前先拉开一段助跑距离。距离过远时则追近，给下一轮引诱留出时间。
      const gap = distance(b, target)
      b.yaw = heading(b, target)
      if (gap > 8) move(b, b.yaw, 5.8*dt)
      else if (gap < 6) move(b, b.yaw + Math.PI, 5.8*dt)
      if (b.progress === 1 && gap <= 8) {
        b.attacks++
        b.dodged = false
        alley.hits = 0
        aimSlide(b, target)
        pose(b, 'windup', b.enraged ? ALLEY.rageWindup : b.attacks === 1 ? ALLEY.firstWindup : ALLEY.windup)
      }
      break
    }
    case 'windup':
      if (previous < ALLEY.lockAt) aimSlide(b, target)
      else if (target.action === 'dodge') b.dodged = true
      if (b.progress === 1) {
        const length = Math.hypot(b.targetX-b.x, b.targetZ-b.z)
        pose(b, 'pounce', Math.max(.14, length / ALLEY.slideSpeed))
      }
      break
    case 'pounce':
      if (target.action === 'dodge') b.dodged = true
      slide(state, target, (b.progress-previous)/(1-previous))
      break
    case 'recover':
    case 'stunned':
      if (b.progress === 1) {
        if (b.action === 'stunned') b.stagger = 0
        resumeChase(state)
      }
      break
  }
}

function updateBoss(state: Battle, dt: number) {
  const { boss: b, player, partner } = state
  if (partner && b.action === 'chase' && !b.attacks) {
    b.targetSeat = partner.hp && (!player.hp || distance(b, partner) < distance(b, player)) ? 1 : 0
  }
  const p = b.targetSeat === 1 && partner ? partner : player
  const previous = b.progress
  advance(b, dt)
  if (p.action === 'dodge') b.dodged = true
  switch (b.action) {
    case 'chase': {
      b.yaw = heading(b, p)
      if (distance(b, p) > 4.4) {
        move(b, b.yaw, (b.enraged ? 4.9 : 3.25) * dt)
        if (b.progress === 1) b.progress = 0
        break
      }
      // 蓄力起点即锁定整条扑击路线，玩家侧移后绝不重定向。
      b.attacks++
      b.dodged = p.action === 'dodge'
      b.stealing = b.attacks > 1 && !state.orb
      const target = { x: p.x, z: p.z }
      move(target, b.yaw, 1.25)
      b.targetX = target.x
      b.targetZ = target.z
      pose(b, 'windup', b.enraged ? .72 : b.attacks <= 2 ? 1.45 : RULES.windupTime)
      break
    }
    case 'windup':
      if (b.progress === 1) pose(b, 'pounce', RULES.pounceTime)
      break
    case 'pounce': {
      const fraction = (b.progress - previous) / (1 - previous)
      b.x += (b.targetX - b.x) * fraction
      b.z += (b.targetZ - b.z) * fraction
      const victim = contact(state, b, RULES.pounceWidth / 2)
      if (victim) {
        collide(state, victim)
      } else if (b.progress === 1) {
        emit(state, p, b.dodged ? { type: 'evade', target: 'player' } : { type: 'miss', target: 'boss' })
        b.stealing = false
        pose(b, 'recover', 1.4)
      }
      break
    }
    case 'flee': {
      const remaining = Math.hypot(b.targetX - b.x, b.targetZ - b.z)
      move(b, b.yaw, Math.min(remaining, 4.8 * dt))
      if (b.progress === 1) {
        b.stolen = 0
        delete b.stolenSeat
        b.stealing = false
        resumeChase(state)
      }
      break
    }
    case 'recover':
    case 'stunned':
      if (b.progress === 1) {
        if (b.action === 'stunned') b.stagger = 0
        resumeChase(state)
      }
      break
  }
}

// 双人相撞时均分位移。后方是场地边线时，由另一方承担推不开的剩余距离。
function separate(a: Point, b: Point, split = false) {
  const overlap = RULES.playerSpacing - distance(a, b)
  if (overlap <= 0) return
  const away = heading(b, a)
  move(a, away, split ? overlap / 2 : overlap)
  const remaining = RULES.playerSpacing - distance(a, b)
  if (remaining > 1e-6) move(b, away + Math.PI, remaining)
  // 靠近圆形边界时移动会被投影回场内，交替修正两次消除残余重叠。
  if (split) {
    for (let i = 0; i < 4; i++) {
      const residual = RULES.playerSpacing - distance(a, b)
      if (residual <= 1e-6) break
      if (i % 2) move(b, heading(a, b), residual)
      else move(a, heading(b, a), residual)
    }
  }
}

function resolvePositions(state: Battle) {
  const { player, partner, boss } = state
  if (boss.action !== 'pounce') {
    if (player.hp && player.action !== 'dodge') separate(player, boss)
    if (partner?.hp && partner.action !== 'dodge') separate(partner, boss)
  }
  if (player.hp && partner?.hp) separate(player, partner, true)
}

function pickup(state: Battle) {
  const { player, partner, orb } = state
  if (!orb || state.time < orb.readyAt) return
  // 队友可代捡，能量仍归失主。失主已倒下时则交给生还者。
  const collector = player.hp && distance(player, orb) < 1.5 ? player :
    partner?.hp && distance(partner, orb) < 1.5 ? partner : null
  if (!collector) return
  const owner = orb.seat === 1 ? partner : player
  const p = owner?.hp ? owner : collector
  const amount = Math.min(orb.amount, p.maxEnergy - p.energy)
  p.energy += amount
  state.orb = null
  emit(state, p, { type: 'pickup', target: 'player', amount })
}

function step(state: Battle, first: BattleInput, second: BattleInput | undefined, dt: number) {
  state.events.length = 0
  if (state.status !== 'playing') return
  state.time += dt
  const { player, partner } = state
  if (state.alley) updateSand(state, first, second, dt)
  // 先读取双方操作并扣费，再依次结算命中，避免同帧破阵奖励改变另一人的施法条件。
  if (player.hp) preparePlayer(state, player, first, dt)
  if (partner?.hp && second) preparePlayer(state, partner, second, dt)
  if (player.hp) updatePlayer(state, player, first, dt)
  if (partner?.hp && second && state.status === 'playing') updatePlayer(state, partner, second, dt)
  if (state.status !== 'playing') return
  if (state.shades.length) updateShades(state)
  else if (state.alley) updateOilGhost(state, dt)
  else updateBoss(state, dt)
  if (state.status !== 'playing') return

  resolvePositions(state)
  pickup(state)
}

export function stepBattle(state: Battle, input: BattleInput, dt: number): void {
  step(state, input, undefined, dt)
}

export function stepDuoBattle(state: Battle, inputs: [BattleInput, BattleInput], dt: number): void {
  step(state, inputs[0], inputs[1], dt)
}

// 伙伴和真人走同一条输入路径。决策仅读当前场上的位置、预警、技能与机关状态。
export function allyInput(state: Battle, seat: Seat): BattleInput {
  const { boss: b, alley } = state
  const p = seat === 0 ? state.player : state.partner
  const keys: BattleInput = { x: 0, z: 0, attack: false, dodge: false, counter: false, dash: false }
  if (!alley || !p?.hp || state.status !== 'playing') return keys
  const walk = (x: number, z: number) => {
    const scale = Math.max(1, Math.hypot(x-p.x,z-p.z))
    keys.x = (x-p.x)/scale
    keys.z = (z-p.z)/scale
    return keys
  }
  const closeIn = () => {
    const gap = distance(p,b)
    if (gap > 1.6) walk(b.x,b.z)
    if (gap <= RULES.attackRange) keys.attack = true
    else if (b.action === 'stunned' && gap <= 7 && !p.dashCd && p.energy >= RULES.dashCost) keys.dash = true
    return keys
  }
  if (b.action === 'stunned' || b.action === 'recover') return closeIn()

  const targeted = b.targetSeat === seat
  const warning = b.action === 'windup' || b.action === 'pounce'
  const locked = b.action === 'pounce' || (b.action === 'windup' && b.progress >= ALLEY.lockAt)
  const sandAt = crossing(b,b.targetX,b.targetZ,center,ALLEY.sandRadius)
  const contactAt = crossing(b,b.targetX,b.targetZ,p,ALLEY.slideWidth/2)

  // 给真人留出先拉绳的机会。滑行路线偏离沙地时，先把目标引到另一侧。
  if (warning && sandAt <= 1 && canPullSand(state,p) && (locked || b.progress > .34)) {
    keys.interact = true
    return keys
  }
  if (locked && contactAt <= 1 && !(alley.sand && sandAt <= contactAt)) {
    // 伙伴看到起滑后约 100 毫秒才反应。贴身抢攻时无法保证赶在受击前回锋。
    if (b.action !== 'pounce' || b.progress*b.duration < .1) return keys
    if (!p.counterCd && p.energy >= RULES.counterCost) keys.counter = true
    else if (!p.dodgeCd) {
      keys.dodge = true
      keys.x = Math.cos(b.yaw)
      keys.z = -Math.sin(b.yaw)
    }
    return keys
  }
  const ropeX = (p.x < 0 ? -1 : 1) * ALLEY.ropeX
  const canWaitAtRope = !targeted || (nearRope(p) && (!warning || sandAt <= 1))
  if (!alley.sand && alley.cooldown <= 1.5 && canWaitAtRope) {
    return walk(ropeX,ALLEY.ropeZ)
  }
  if (targeted && !locked && (alley.sand || alley.cooldown < .8)) {
    const scale = -2.6 / Math.max(1, distance(b,center))
    return walk(b.x*scale,b.z*scale)
  }
  if (alley.sand && warning && sandAt <= 1) return keys
  return closeIn()
}
