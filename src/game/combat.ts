// 单人战斗只依赖本帧输入和模拟时间，固定以 1/60 秒推进。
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
} as const

const formation = [[0, .1], [-2.2, -1.35], [2.2, -1.35]]
const combo = [
  { duration: .4, damage: 10, stagger: 4 },
  { duration: .45, damage: 12, stagger: 5 },
  { duration: .58, damage: 17, stagger: 8 },
]
type Point = { x: number, z: number }
type Actor = Point & {
  yaw: number, hp: number, maxHp: number, progress: number, duration: number
}
type Player = Actor & {
  action: 'idle' | 'run' | 'attack' | 'dodge' | 'guard' | 'counter' | 'dash' | 'hurt' | 'dead'
  energy: number, maxEnergy: number, combo: number, comboUntil: number, struck: boolean
  dodgeCd: number, counterCd: number, dashCd: number
}
type Boss = Actor & {
  action: 'chase' | 'windup' | 'pounce' | 'flee' | 'recover' | 'stunned' | 'dead'
  enraged: boolean, stagger: number, maxStagger: number, attacks: number
  targetX: number, targetZ: number, stealing: boolean, stolen: number, dodged: boolean
}
export type Shade = Point & {
  id: number, yaw: number, progress: number, targetX: number, targetZ: number
  action: 'idle' | 'windup' | 'pounce' | 'dead'
}
export type BattleInput = Point & {
  attack: boolean, dodge: boolean, counter: boolean, dash: boolean
}
export type BattleEvent = {
  type: 'hit' | 'evade' | 'guard' | 'steal' | 'drop' | 'pickup' | 'stun' | 'rage' | 'won' | 'lost' | 'miss' | 'energy'
    | 'shatter' | 'break'
  target: 'player' | 'boss'
  amount?: number
  shadeId?: number, x?: number, z?: number
}
export type Battle = {
  time: number, status: 'playing' | 'won' | 'lost', player: Player, boss: Boss
  shades: Shade[], shattered: number
  orb: (Point & { amount: number, readyAt: number }) | null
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

function hurtBoss(state: Battle, damage: number, stagger: number) {
  const { boss: b, events } = state
  const weak = b.action === 'stunned'
  const amount = Math.min(b.hp, Math.round(damage * (weak ? RULES.weaknessBonus : 1)))
  b.hp -= amount
  events.push({ type: 'hit', target: 'boss', amount })
  if (!b.hp) {
    pose(b, 'dead')
    state.status = 'won'
    state.shades.length = 0
    events.push({ type: 'won', target: 'boss' })
    return
  }
  if (b.stolen) {
    state.orb = { x: b.x, z: b.z, amount: b.stolen, readyAt: state.time + .25 }
    events.push({ type: 'drop', target: 'boss', amount: b.stolen })
    b.stolen = 0
    b.stealing = false
    pose(b, 'recover', 1)
  }
  if (!b.enraged && b.hp <= b.maxHp * RULES.rageThreshold) {
    b.enraged = true
    events.push({ type: 'rage', target: 'boss' })
  }
  if (weak) return
  b.stagger = Math.min(b.maxStagger, b.stagger + stagger)
  if (b.stagger === b.maxStagger) {
    b.stealing = false
    pose(b, 'stunned', RULES.stunTime)
    events.push({ type: 'stun', target: 'boss' })
  }
}

function chooseAction(state: Battle, input: BattleInput) {
  const { player: p, boss: b } = state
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
    state.events.push({ type: 'energy', target: 'player', amount: cost })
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

function updatePlayer(state: Battle, input: BattleInput, dt: number) {
  const { player: p, boss: b } = state
  p.dodgeCd = cooldown(p.dodgeCd, dt)
  p.counterCd = cooldown(p.counterCd, dt)
  p.dashCd = cooldown(p.dashCd, dt)
  chooseAction(state, input)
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
      shatterNearby(state, RULES.shadeBurst)
      hurtBoss(state, 24, 38)
    }
  } else if ((p.action === 'attack' || p.action === 'counter') && !p.struck && p.progress >= .4) {
    p.struck = true
    const cutShade = shatterNearby(state, RULES.attackRange)
    const inRange = distance(p, b) <= RULES.attackRange
    if (p.action === 'attack' && (cutShade || inRange)) {
      p.energy = Math.min(p.maxEnergy, p.energy + RULES.attackEnergy)
    }
    if (!inRange) return
    if (p.action === 'counter') hurtBoss(state, 33, 40)
    else {
      const slash = combo[p.combo - 1]
      hurtBoss(state, slash.damage, slash.stagger)
    }
  }
}

// 从小鬼身边挑选最远的可达落点，避免它偷到能量后直冲场地边界卡住。
function startFlight(p: Player, b: Boss) {
  let best = 0
  for (let i = 0; i < 12; i++) {
    const target = { x: b.x, z: b.z }
    move(target, heading(p, b) + i * Math.PI / 6, 6)
    const score = distance(target, p) - .1 * Math.hypot(target.x, target.z)
    if (score > best) {
      b.targetX = target.x
      b.targetZ = target.z
      best = score
    }
  }
  b.yaw = Math.atan2(b.targetX - b.x, b.targetZ - b.z)
  pose(b, 'flee', 2.6)
}

function hurtPlayer(state: Battle, damage: number) {
  const { player: p, events } = state
  const amount = Math.min(p.hp, damage)
  p.hp -= amount
  events.push({ type: 'hit', target: 'player', amount })
  if (p.hp === 0) {
    pose(p, 'dead')
    state.status = 'lost'
    state.shades.length = 0
    events.push({ type: 'lost', target: 'player' })
  } else pose(p, 'hurt', .28)
}

function parry(state: Battle) {
  pose(state.player, 'counter', .45)
  state.events.push({ type: 'guard', target: 'player' })
}

function collide(state: Battle) {
  const { player: p, boss: b, events } = state
  if (p.action === 'guard') {
    b.stealing = false
    parry(state)
    pose(b, 'recover', .95)
    return
  }
  hurtPlayer(state, b.enraged ? 20 : b.attacks === 1 ? 8 : 15)
  if (!p.hp) return
  if (b.stealing && p.energy) {
    b.stolen = Math.min(p.energy, RULES.stealAmount)
    p.energy -= b.stolen
    events.push({ type: 'steal', target: 'player', amount: b.stolen })
    startFlight(p, b)
  } else {
    b.stealing = false
    pose(b, 'recover', .85)
  }
}

// 只有主动击散的幻影计入破阵。击中玩家或冲到终点时也会消散，但不奖励。
function shatterNearby(state: Battle, radius: number) {
  const { player: p, events } = state
  const before = state.shattered
  for (const shade of state.shades) {
    if (shade.action === 'dead' || distance(p, shade) > radius) continue
    shade.action = 'dead'
    state.shattered++
    events.push({ type: 'shatter', target: 'boss', shadeId: shade.id, x: shade.x, z: shade.z })
  }
  if (before === state.shattered) return false
  if (state.shattered === formation.length) {
    p.energy = Math.min(p.maxEnergy, p.energy + RULES.shadeReward)
    events.push({ type: 'break', target: 'boss' })
  }
  return true
}

// 只在开场运行，三只幻影共用同一时钟。先推进全部位置，再处理这一帧的范围判定。
function updateShades(state: Battle) {
  const { shades, player: p, time } = state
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
  const dodging = p.action === 'dodge'
  if (!winding && dodging) shatterNearby(state, RULES.shadeBurst)
  let damage = 0
  for (const shade of shades) {
    if (shade.action !== 'pounce') continue
    const contact = !dodging && distance(p, shade) <= RULES.shadeWidth / 2
    if (contact && p.action === 'guard') {
      parry(state)
      shatterNearby(state, RULES.attackRange)
    } else if (contact) {
      damage += RULES.shadeDamage
      shade.action = 'dead'
    }
    if (shade.progress === 1) shade.action = 'dead'
  }
  if (damage) hurtPlayer(state, damage)
  state.shades = shades.filter(shade => shade.action !== 'dead')
}

function updateBoss(state: Battle, dt: number) {
  const { boss: b, player: p, events } = state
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
      if (p.action !== 'dodge' && distance(b, p) <= RULES.pounceWidth / 2) {
        collide(state)
      } else if (b.progress === 1) {
        events.push(b.dodged ? { type: 'evade', target: 'player' } : { type: 'miss', target: 'boss' })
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
        b.stealing = false
        pose(b, 'chase')
      }
      break
    }
    case 'recover':
    case 'stunned':
      if (b.progress === 1) {
        if (b.action === 'stunned') b.stagger = 0
        pose(b, 'chase')
      }
      break
  }
}

export function stepBattle(state: Battle, input: BattleInput, dt: number): void {
  state.events.length = 0
  if (state.status !== 'playing') return
  state.time += dt
  updatePlayer(state, input, dt)
  if (state.status !== 'playing') return
  if (state.shades.length) updateShades(state)
  else updateBoss(state, dt)
  if (state.status !== 'playing') return

  const { player: p, boss: b, orb } = state
  if (p.action !== 'dodge' && b.action !== 'pounce' && distance(p, b) < 1.15) {
    const away = heading(b, p)
    move(p, away, 1.15 - distance(p, b))
    // 后方是场地边线时，剩余位移让小鬼承受，防止两个模型叠在一起。
    const overlap = 1.15 - distance(p, b)
    if (overlap > 1e-6) move(b, away + Math.PI, overlap)
  }
  if (orb && state.time >= orb.readyAt && distance(p, orb) < 1.5) {
    const amount = Math.min(orb.amount, p.maxEnergy - p.energy)
    p.energy += amount
    state.orb = null
    state.events.push({ type: 'pickup', target: 'player', amount })
  }
}
