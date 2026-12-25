import { beginTeamwork, covering, defendOnly, leadTeam, linkStrike, rally, type Teamwork } from './challenge.ts'
import { GROVE, startGrove, updateGrove, interruptChant, groveGuarded, groveSkillLocked, nearestSpirit, type GroveState } from './grove.ts'
import { RIDGE, startRidge, updateRidge, clearPillars, type RidgeState } from './ridge.ts'
import { wildAlly } from './wildAlly.ts'
import { observeMovement, type Movement } from './movement.ts'
import { RULES } from './rules.ts'
import { ARENA_RADIUS, distanceToEdge, crossing } from './arenaBounds.ts'
import { hitCause, type HitCause } from './combatStats.ts'
import { ALLEY, canPullSand, inOil, nearestRope, nearRope, placeOil } from './alley.ts'
import { marketAlly } from './marketAlly.ts'
import { focusOpening, supportInput } from './teamSupport.ts'
import { assistTask } from './teamplay.ts'
import { AID, aidOpening, dismissAid, inAidArea, reflectAid, updateAid, type AidState } from './aid.ts'
import type { Profession } from './character'
import { ambushMoves, bossTactics, pairRange, toyolEmpowered, toyolPressing, type BossPlan, type ToyolMemory } from './bossTactics.ts'
import { beginHaunt, ritualDue, stepHaunt, hauntFocus, boundByThread, hitHaunt, type HauntMove } from './haunt.ts'
import { stepPet, type PetAttack, type PetMove, type PetOrder, type PetSource } from './petCombat.ts'
import { hitPet, stepPetLife, PET_LIFE, type PetLife } from './petLife.ts'
import { advanceAbilityTimers, resolveAbilities, cast, CHARGE, KITS, companionFor, rangedDuration, type Ability, type Field, type Shot } from './roles.ts'
import { isMinyak, jointName, pursuitLog, updatePursuit, withdraw, PURSUIT, type PursuitState } from './pursuit.ts'
import { STILTS, stiltOpening, canLightLamp, lampUnlocked, nextMarked, stiltAlly, type StiltState } from './stilts.ts'
import { LAKE, lakeOpening, canLakeInteract, lakeDanger, lakeUnsafe, dragonHidden, dragonSeat, dragonAttacks, aimDragon, clearDragonAttack, lakeAlly, trackDragonCast, dragonGoal, mirrorTarget, mirrorStrike, type DragonMove, type LakeState } from './lake.ts'
export { LAKE, canLakeInteract, lakeDanger, lakeUnsafe, dragonHidden } from './lake.ts'
export { STILTS, canLightLamp, lampUnlocked } from './stilts.ts'
export { isMinyak } from './pursuit.ts'
export { ALLEY, canPullSand, inOil, nearRope } from './alley.ts'
export { CHARGE, KITS, companionFor } from './roles.ts'

// 单人和双人战斗共用判定。每帧只依赖输入和可序列化状态，由调用方固定以 1/60 秒推进。
export { ARENA_RADIUS }
export { RULES }

// 预警、命中判定和伙伴走位共用同一套尺寸。扇形角度为中线到边缘的弧度。
export const SKILLS = {
  slamRadius: 2.55, curseInner: 2.35, curseOuter: 6.4, clawRange: 4.35, clawHalf: Math.PI/3,
  spinRadius: 3.75, jetLength: 13, jetOffset: 3.35, jetWidth: 1.6, blinkRadius: 2.5,
} as const
type AreaSkill = 'slam' | 'curse' | 'claws' | 'spin' | 'jets' | 'blink'
export type BossSkill = AreaSkill | 'rush' | 'return'

const areaMoves = {
  blink: { windup: .95, release: .32, damage: 22, recover: .92 },
  slam:  { windup: 1.05, release: .44, damage: 21, recover: 1.18 },
  claws: { windup: 1.12, release: .38, damage: 17, recover: .9 },
  curse: { windup: 1.55, release: .46, damage: 12, recover: .88 },
  spin:  { windup: 1.24, release: .50, damage: 22, recover: 1.08 },
  jets:  { windup: 1.48, release: .44, damage: 20, recover: .94 },
} as const

const formation = [[0, .1], [-2.2, -1.35], [2.2, -1.35]]
const combo = [
  { duration: .4, damage: 10, stagger: 4 },
  { duration: .45, damage: 12, stagger: 5 },
  { duration: .58, damage: 17, stagger: 8 },
]
type Point = { x: number, z: number }
type Seat = 0 | 1
type BossId = 0 | 1
export type AllyTactic = {
  choice:0|1|2, until:number, active:boolean, source:'model'|'cache'|'local'
}
type Actor = Point & {
  yaw: number, hp: number, maxHp: number, progress: number, duration: number
}
export type Player = Actor & {
  job: Profession, shield:number, shieldTime:number
  oilFocus?: Point & {since:number}
  floodedAt?: number
  stoneUntil?:number
  jointHit?:{at:number,aid:boolean}
  allyTactic?: AllyTactic
  allyReviews?:import('./allyDirector.ts').AllyReviews
  charged?:boolean
  petLife?:PetLife
  petTarget?:Point & {progress:number, key:'orb'|'twinOrb'}
  petAttack?:PetAttack
  petReadyAt?:number, petUsed?:number, petLast?:PetMove, petOrder?:PetOrder
  petStats?:{casts:number,hits:number,agent:number}
  petReviews?:import('./petDirector.ts').PetReview[]
  followUp?: 'counter' | 'dash'
  action: 'idle' | 'run' | 'attack' | 'dodge' | 'guard' | 'counter' | 'dash' | 'castQ' | 'castE' | 'hurt' | 'dead'
  energy: number, maxEnergy: number, combo: number, comboUntil: number, struck: boolean
  dodgeCd: number, counterCd: number, dashCd: number
  targetBoss?: BossId
}
export type Boss = Actor & {
  kind?:'minyak'|'toyol'|'penanggal'|'naga'|'pontianak'|'harimau'
  escapedFrom?:BossId
  plan?: BossPlan
  toyol?:ToyolMemory
  mark:number, slow:number
  poison:number, poisonTick:number, poisonSeat?:Seat
  ward:number, wardCd:number, rangedHits:number, hitWindow:number
  separation:number, blinkCd:number, predicted?:boolean
  action: 'chase' | 'windup' | 'pounce' | 'guard' | 'flee' | 'recover' | 'stunned' | 'dead' | 'escape'
  skill?: BossSkill
  launch?: Point
  feint?: Point & { targetX:number, targetZ:number }
  frenzy?: 1 | 2 | 3
  oilCounter?: true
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
  dodgeDirection?: Point
  interact?: boolean
}
export type Strike = 'light' | 'heavy'
export type BattleEvent = {
  type: 'hit' | 'evade' | 'guard' | 'steal' | 'drop' | 'pickup' | 'stun' | 'rage' | 'won' | 'lost' | 'miss' | 'energy'
    | 'shatter' | 'break' | 'sand' | 'slip' | 'defeat' | 'cast' | 'drain' | 'lamp'
    | 'ability' | 'heal' | 'absorb' | 'snare' | 'bolt' | 'range' | 'burst' | 'block'
    | 'petCast' | 'petHurt' | 'petHeal' | 'petDown' | 'petRevive' | 'petAid' | 'petDodge'
    | 'collapse' | 'dragonPhase' | 'finalRage' | 'resonate' | 'finish' | 'dragonCast' | 'dragonBreak'
    | 'interrupt' | 'illusion' | 'rally'
    | 'hauntCast' | 'hauntBreak' | 'hauntFail' | 'hauntHit' | 'hauntHeal'
  hauntMove?:HauntMove
  dragonMove?: DragonMove
  cause?: HitCause
  flood?: boolean
  aid?:true
  petMove?:PetMove, petSource?:PetSource, petFirst?:boolean, petFollow?:PetMove
  skill?: AreaSkill
  ability?: Ability
  impact?: Strike | 'critical'
  linked?:true
  target: 'player' | 'boss' | 'pet'
  seat?: Seat
  bossId?: BossId
  amount?: number
  shadeId?: number, x?: number, z?: number
}
export type Battle = {
  teamwork?:Teamwork
  movement?:Movement
  tour?:import('./tour.ts').Tour
  agentUsage?:import('./agentUsage.ts').AgentUsage
  bossReview?:import('./bossDecisions.ts').BossDecision[]
  shots:Shot[], fields:Field[], nextId:number
  time: number, status: 'playing' | 'won' | 'lost' | 'escaped', player: Player, partner?: Player, boss: Boss
  pursuit?:PursuitState
  aid?:AidState
  entryWounds?:number
  stilts?:StiltState
  lake?:LakeState
  grove?:GroveState
  ridge?:RidgeState
  shades: Shade[], shattered: number
  alley?: {
    sand: number, cooldown: number, ropeX: number, hits: number
    pools?: (Point & { until:number })[], frenzyReadyAt?:number, counterReadyAt?:number
  }
  orb: (Point & { amount: number, readyAt: number, seat?: Seat }) | null
  twin?: Boss, twinOrb?: Battle['orb']
  pairReadyAt?:number
  events: BattleEvent[]
}

// 已倒地的敌人也保留自己的序号，便于同步事件、掉落和演出。
export function bosses(state: Battle): Boss[] {
  return state.twin ? [state.boss, state.twin] : [state.boss]
}

export function createBattle({ opening = false, job = 'pendekar' }: {opening?:boolean, job?:Profession} = {}): Battle {
  const spawn = { x: 0, z: 4 }
  return {
    time: 0, status: 'playing', orb: null, events: [], shots:[], fields:[], nextId:1,
    shattered: 0,
    shades: opening ? formation.map(([x, z], id) => ({
      id, x, z, yaw: heading({ x, z }, spawn), progress: 0, action: 'idle',
      targetX: spawn.x, targetZ: spawn.z,
    })) : [],
    player: {
      ...spawn, job, shield:0, shieldTime:0, yaw: Math.PI, hp: 100, maxHp: 100, energy: 70, maxEnergy: 100,
      action: 'idle', progress: 0, duration: 1, combo: 0, comboUntil: 0, struck: false,
      dodgeCd: 0, counterCd: 0, dashCd: 0,
    },
    boss: {
      x: 0, z: -3, yaw: 0, hp: 520, maxHp: 520, stagger: 0, maxStagger: 100, mark:0, slow:0,
      poison:0, poisonTick:0, ward:0, wardCd:0, rangedHits:0, hitWindow:0, separation:0, blinkCd:0,
      action: 'chase', progress: 0, duration: 1, targetX: 0, targetZ: 4,
      enraged: false, stealing: false, stolen: 0, dodged: false, attacks: 0,
    },
  }
}

function pair(opening: boolean, hp: number, job:Profession, partner:Profession) {
  const state = createBattle({ opening, job })
  state.player.x = -RULES.playerSpacing
  state.boss.maxHp = state.boss.hp = hp
  state.boss.targetSeat = 0
  return { ...state, partner: { ...state.player, job:partner, x: RULES.playerSpacing } }
}

export function createDuoBattle(job:Profession='pendekar', partnerJob:Profession='pendekar'): Battle {
  const state = pair(true, RULES.duoBossHp / 2, job, partnerJob)
  const { player, partner, boss } = state
  player.targetBoss = 0
  partner.targetBoss = 1
  boss.x = -1.6
  boss.targetX = player.x
  boss.yaw = heading(boss, player)
  state.twin = { ...boss, x: -boss.x, yaw: -boss.yaw, targetX: partner.x, targetSeat: 1 }
  state.twinOrb = null
  // 中、左两只扑向左侧出生点，右边一只扑向右侧。出招后路径不随玩家改变。
  for (const shade of state.shades) {
    const target = shade.x > 0 ? state.partner : state.player
    shade.yaw = heading(shade, target)
    shade.targetX = target.x
    shade.targetZ = target.z
  }
  return state
}

// 第二关起，明确传 null 表示独行。保留双人默认值，避免改变已有房间和回放的开局。
function stageBattle(hp:number, job:Profession, partner:Profession|null):Battle {
  if(partner!==null)return pair(false,hp,job,partner)
  const state=createBattle({job})
  // 少一名猎人和一只灵宠，保留全部机制，缩短需要独自持续输出的时间。
  state.boss.hp=state.boss.maxHp=Math.round(hp*.6)
  state.boss.targetSeat=0
  return state
}

export function createAlleyBattle(job:Profession='pendekar', partner:Profession|null='pendekar'): Battle {
  const state = stageBattle(ALLEY.bossHp, job, partner)
  // 独行也从绳索旁开局，第一轮滑行前可以直接铺沙。
  if(!state.partner)state.player.x=-RULES.playerSpacing
  state.aid=aidOpening(2)
  state.alley = { sand: 0, cooldown: 0, ropeX: 0, hits: 0 }
  pose(state.boss, 'chase', .35)
  return state
}

export function createStiltBattle(job:Profession='pendekar', partner:Profession|null='pendekar'): Battle {
  const state=stageBattle(STILTS.bossHp,job,partner)
  const stilts=stiltOpening(state.boss.hp)
  Object.assign(state.boss,stilts.body,{kind:'penanggal', targetSeat:stilts.marked})
  pose(state.boss,'chase',STILTS.chaseTime)
  return {...state,stilts,aid:aidOpening(3)}
}

export function createLakeBattle(job:Profession='pendekar', partner:Profession|null='pendekar'): Battle {
  const state=stageBattle(LAKE.bossHp,job,partner)
  state.boss.kind='naga'
  pose(state.boss,'chase',.56)
  return {...state,lake:lakeOpening(ARENA_RADIUS)}
}

export function createGroveBattle(job:Profession='pendekar', partner:Profession|null=null):Battle {
  const state=stageBattle(GROVE.bossHp,job,partner)
  startGrove(state)
  return state
}

export function createRidgeBattle(job:Profession='pendekar', partner:Profession|null=null):Battle {
  const state=stageBattle(RIDGE.bossHp,job,partner)
  startRidge(state)
  return state
}

export function createPursuitBattle(job:Profession='pendekar',partner?:Profession):Battle {
  const state=partner ? createDuoBattle(job,partner) : createBattle({opening:true,job})
  state.pursuit={wounds:0,log:[]}
  return state
}

function reinforcement():Boss {
  const b=createBattle().boss
  b.hp=b.maxHp=ALLEY.bossHp
  pose(b,'chase',.35)
  return b
}

// 转场是一次纯转换。重新挑战使用这个开局的副本，不能在上次结束的状态上再加补给。
export function createPursuitAlley(first:Battle, partner:Profession|null=first.partner?.job??companionFor(first.player.job)):Battle {
  const run=first.pursuit
  if(!run || first.alley || (first.status!=='won' && first.status!=='escaped'))
    throw new Error('联战首关尚未结束')
  const escaped=first.status==='escaped'
  const s=createAlleyBattle(first.player.job,partner)
  if(first.teamwork && partner)s.teamwork=beginTeamwork()
  s.boss.kind='minyak'
  s.boss.hp-=run.wounds
  s.pursuit={wounds:run.wounds,firstTime:first.time,escaped,log:run.log.map(line=>({...line}))}
  if(run.wounds)pursuitLog(s,'油鬼仔负伤入场','−'+run.wounds,'剩余生命 '+s.boss.hp+'/'+s.boss.maxHp)
  if(!escaped)return s
  const from=first.boss.hp ? 0 : 1
  const survivor=from===0 ? first.boss : first.twin!
  const ghost=createBattle().boss
  ghost.kind='toyol'
  ghost.escapedFrom=from
  ghost.x=from ? 4.5 : -4.5
  ghost.z=-2.8
  ghost.hp=survivor.hp
  ghost.maxHp=survivor.maxHp
  ghost.attacks=Math.max(2,survivor.attacks)
  ghost.enraged=true
  pose(ghost,'recover',3.5)
  s.twin=ghost
  s.twinOrb=null
  for(const p of [s.player,s.partner]) {
    if(!p)continue
    const prior=p===s.player ? first.player : first.partner
    if(!prior)continue
    p.hp=prior.hp ? Math.min(p.maxHp,prior.hp+p.maxHp*PURSUIT.heal) : 0
    if(!p.hp)pose(p,'dead')
    else aim(s,p)
  }
  s.boss.targetSeat=s.player.hp ? 0 : 1
  ghost.targetSeat=s.partner?.hp ? 1 : 0
  pursuitLog(s,'追入雨巷','补给','存活者回复 50% 最大生命 · 小鬼剩余 '+ghost.hp)
  return s
}

function emit(state: Battle, p: Player, event: BattleEvent, source?: Boss) {
  if (state.partner) event.seat = p === state.partner ? 1 : 0
  if (state.twin) event.bossId = source ? (source === state.twin ? 1 : 0) : p.targetBoss
  state.events.push(event)
}

const distance = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.z - a.z)
const heading = (a: Point, b: Point) => Math.atan2(b.x - a.x, b.z - a.z)
const orbKey = (state: Battle, b: Boss) => b === state.twin ? 'twinOrb' : 'orb'

// 反击锁定真正扑来的小鬼，其余时候自动选择最近的存活目标。等距时不切换。
function aim(state: Battle, p: Player): Boss {
  const { boss, twin } = state
  if (!twin) return boss
  const current = p.targetBoss === 1 ? twin : boss
  if (current.hp && p.action === 'counter' && p.progress < 1) return current
  const left = boss.hp ? distance(p, boss) : Infinity
  const right = twin.hp ? distance(p, twin) : Infinity
  if (left !== right) p.targetBoss = left < right ? 0 : 1
  return p.targetBoss === 1 ? twin : boss
}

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

function stopOilCombo(b:Boss) {
  delete b.launch
  delete b.feint
  delete b.frenzy
  delete b.oilCounter
}

function advanceDragonPhase(state:Battle,p:Player) {
  const lake=state.lake!,b=state.boss
  if(lake.phase==='finish')return
  const ratio=b.hp/b.maxHp
  if(b.hp<=Math.ceil(b.maxHp*LAKE.finishRatio)) {
    // 最后 10% 只开放合击。保留当前预警、连招、伤害冷却及玩家施加的持续效果。
    lake.phase='finish'
    lake.cycle=4
    b.enraged=true
    delete lake.tactic
    if(lake.executing===undefined)delete lake.intel
    emit(state,p,{type:'finalRage',target:'boss'},b)
  } else if(lake.goal || lake.move==='storm') {
    // 盘龙与狂暴阶段有固定首招，等当前的协作判定和反馈结束再切换。
    return
  } else if(lake.phase==='hunt' && ratio<=LAKE.diveRatio || lake.phase==='dive' && ratio<=LAKE.rageRatio) {
    clearDragonAttack(lake,true)
    lake.cycle++
    b.enraged=lake.cycle===3
    lake.phase=b.enraged?'rage':'dive'
    pose(b,'chase',.52)
    emit(state,p,{type:b.enraged?'rage':'dragonPhase',target:'boss'},b)
  }
}

function hurtBoss(state: Battle, p: Player, b: Boss, damage: number, stagger: number, source?:Ability|PetAttack, strike?:Strike) {
  if(!b.hp || state.status!=='playing')return
  const pet=typeof source==='object' ? source : undefined
  const weak = b.action === 'stunned'
  // 搭档与其灵宠共享倍率。保留破招牵制能力，失衡后主要由领队打爆发。
  if(state.teamwork && p===state.partner) {
    damage*=weak ? .6 : .5
    stagger=Math.round(stagger*.75)
  }
  const markBonus=b.mark>0 ? 1.25 : 1
  damage *= markBonus
  const oil=isMinyak(state,b)
  // 油层使正面硬拼效率较低。引滑、闪开或格挡后的破绽期可打出完整伤害。
  if (oil && !weak && b.action !== 'recover') {
    damage *= ALLEY.oilDamage
    stagger = Math.round(stagger * ALLEY.oilStagger)
  }
  const run=state.pursuit
  const assisting=oil && !state.alley && run?.assistUntil
  let cap=assisting ? b.maxHp*PURSUIT.injuryCap-run.wounds : b.hp
  const lake=state.lake
  const direct=!pet && p.hp>0 && source!=='poison' && source!=='venom' && source!=='bind'
  if(lake) {
    if(dragonHidden(state) && (!direct || !mirrorStrike(state,p)))return
    stagger=0
  }
  // 番外的破绽由机关触发，普攻、技能与灵宠不能堆失衡跳过机制。
  if(state.grove) {
    if(groveGuarded(state.grove))return
    stagger=0
  }
  if(state.ridge) {
    if(!weak)damage*=b.action==='recover' ? .65 : .32
    stagger=0
  }
  // 离体时头部只能受轻伤。各职业、持续伤害和灵宠共用这个上限，失衡只由点灯触发。
  if(state.stilts && state.stilts.phase!=='exposed') {
    cap=Math.max(0,b.hp-state.stilts.hpFloor)
    if(!cap) {
      if(!pet)emit(state,p,{type:'block',target:'boss',x:b.x,z:b.z},b)
      return
    }
    damage*=STILTS.huntDamage
    stagger=0
  }
  const base=damage*(weak ? RULES.weaknessBonus : 1)
  const linked=state.teamwork && direct && strike && cap>Math.round(base) && linkStrike(state,p,b)
  const amount = Math.min(cap, Math.round(base*(linked?1.35:1)))
  if(lake?.goal && b.action==='windup' && direct) {
    const seat=p===state.player?0:1
    if(lake.contributed)lake.contributed[seat]=true
    lake.meter=Math.min(lake.goal,lake.meter!+Math.round(damage))
  }
  if(lake && !amount)return
  b.hp -= amount
  if(state.aid?.guest && b===state.boss)reflectAid(state,amount)
  const event:BattleEvent = {type:'hit', target:'boss', amount}
  if(linked)event.linked=true
  if(typeof source==='string') event.ability=source
  // 保留减伤，去掉标记与失衡加成。取整、残血或阶段上限吃掉全部加成时不显示暴击。
  if(direct && strike && amount>0) event.impact=amount>Math.round(damage/markBonus) ? 'critical' : strike
  if(pet) Object.assign(event,{petMove:pet.move,petSource:pet.source,petFirst:!pet.hit,x:b.x,z:b.z})
  emit(state,p,event,b)
  if(lake && b.hp) {
    advanceDragonPhase(state,p)
    return
  }
  if(assisting) {
    run.wounds+=amount
    if(amount>=cap) {
      withdraw(state)
      return
    }
  }
  if(!b.hp && !oil && run) {
    if(b.action==='escape')pursuitLog(state,'逃脱被阻止','击杀','小鬼未能逃入雨巷')
    if(state.alley)pursuitLog(state,'追猎成功','击杀','已击败逃入雨巷的小鬼')
    else withdraw(state)
  }
  // 先倒下的一只仍会掉落赃物。最后一击直接结算，维持单人规则。
  const othersAlive = !b.hp && bosses(state).some(other => other.hp)
  if (b.stolen && (b.hp || othersAlive)) {
    const key = orbKey(state, b)
    state[key] = { x: b.x, z: b.z, amount: b.stolen, readyAt: state.time + .25 }
    if (state.partner) state[key].seat = b.stolenSeat
    emit(state, p, { type: 'drop', target: 'boss', amount: b.stolen }, b)
    delete b.stolenSeat
    b.stolen = 0
    b.stealing = false
    pose(b, 'recover', 1)
  }
  if (!b.hp) {
    b.ward=b.poison=0
    if(b.toyol) stopAmbush(b)
    delete b.poisonSeat
    delete b.predicted
    delete b.skill
    stopOilCombo(b)
    pose(b, 'dead')
    if (othersAlive) {
      b.stealing = false
      emit(state, p, { type: 'defeat', target: 'boss' }, b)
      return
    }
    endBattle(state, 'won')
    emit(state, p, { type: 'won', target: 'boss' }, b)
    return
  }
  if (!b.enraged && b.hp <= b.maxHp * RULES.rageThreshold) {
    b.enraged = true
    emit(state, p, { type: 'rage', target: 'boss' }, b)
  }
  if (weak) return
  b.stagger = Math.min(b.maxStagger, b.stagger + stagger)
  if (b.stagger === b.maxStagger) {
    if(b.toyol) stopAmbush(b)
    b.ward=0
    delete b.predicted
    b.stealing = false
    delete b.skill
    stopOilCombo(b)
    if(b.action==='escape')pursuitLog(state,'逃脱被打断','失衡','小鬼已无法再次逃跑')
    pose(b, 'stunned', oil ? ALLEY.stunTime : RULES.stunTime)
    emit(state, p, { type: 'stun', target: 'boss' }, b)
  }
}

function chooseAction(state: Battle, p: Player, input: BattleInput) {
  // 按得很快的 Q → E 仍能连起来。只缓存另一个技能，受击则丢弃。
  if (p.action==='castQ' || p.action==='castE') {
    const next=p.action==='castQ' ? 'dash' : 'counter'
    if (input[next]) p.followUp=next
    if (p.progress===1 && p.followUp) input={...input,[p.followUp]:true}
  }
  if (p.progress===1 || p.action==='hurt') delete p.followUp
  if (p.progress === 1) pose(p, 'idle')
  if (p.action !== 'idle' && p.action !== 'run' && p.action !== 'attack') return

  // 闪避和技能可取消普攻。定身格挡、受击和翻滚中不接受新的动作。
  const moving = !!(input.x || input.z)
  const target = aim(state,p)
  const hidden=state.grove?.phase==='chant'
  const facing=heading(p,hidden?nearestSpirit(state.grove!,p):dragonHidden(state)?mirrorTarget(state,p):target)
  if (input.dodge && !p.dodgeCd) {
    const {x,z} = input.dodgeDirection ?? input
    p.yaw = x || z ? Math.atan2(x,z) : facing + Math.PI / 2
    p.dodgeCd = RULES.dodgeCd
    pose(p, 'dodge', RULES.dodgeTime)
    return
  }
  const guard = input.counter && !p.counterCd
  if ((guard || (input.dash && !p.dashCd)) && !groveSkillLocked(state.grove,p.job,guard?'counter':'dash')) {
    const kit = KITS[p.job]
    const cost = guard ? kit.qCost : kit.eCost
    if ((p.job==='bomoh' || (p.job==='ranger' && !guard)) && distance(p,target)>RULES.castRange) {
      emit(state,p,{type:'range',target:'player',amount:RULES.castRange})
    } else if (p.energy >= cost) {
      p.energy -= cost
      p.yaw = facing
      p.struck = false
      if (guard) {
        p.counterCd = kit.qCd
        if(p.job==='pendekar') pose(p, 'guard', RULES.guardTime)
        else pose(p,'castQ',.46)
      } else {
        p.dashCd = kit.eCd
        if(p.job==='pendekar') pose(p, 'dash', RULES.dashTime)
        else pose(p,'castE',.54)
      }
      return
    } else emit(state, p, { type: 'energy', target: 'player', amount: cost })
  }
  if (p.action === 'attack') return
  if (input.attack) {
    p.combo = state.time <= p.comboUntil ? p.combo % 3 + 1 : 1
    p.charged=p.job==='bomoh' && p.combo===3 && !state.shades.length
    const duration = p.job==='pendekar' ? combo[p.combo - 1].duration : p.charged ? CHARGE.duration : rangedDuration(p.job)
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
  if(p.stoneUntil!==undefined && p.stoneUntil<=state.time)delete p.stoneUntil
  if(boundByThread(state,p)){
    if(p.action==='dodge' || p.action==='dash')pose(p,'idle')
    chooseAction(state,p,{x:0,z:0,attack:input.attack,counter:false,dash:false,dodge:false})
  }else chooseAction(state,p,input)
  if(p.action!=='attack') delete p.charged
}

function moveSpeed(p:Player,b:Point) {
  if(p.action==='run') return RULES.speed
  if(p.action!=='attack') return 0
  if(p.charged) return RULES.speed*.38
  if(distance(p,b)<=RULES.attackRange) return RULES.speed*.5
  return RULES.speed*(p.job==='pendekar' ? 1 : p.job==='ranger' ? .82 : .7)
}

function walk(state:Battle,p:Player,b:Point,input:Point,dt:number) {
  const speed=moveSpeed(p,b)*(inOil(state,p) ? ALLEY.oilSpeed : 1)
  move(p,Math.atan2(input.x,input.z),Math.min(1,Math.hypot(input.x,input.z))*speed*dt)
}

function updatePlayer(state: Battle, p: Player, input: BattleInput, dt: number) {
  const b = aim(state, p)
  const previous = p.progress
  advance(p, dt)
  if (p.action === 'dodge') {
    move(p, p.yaw, RULES.dodgeDistance * (p.progress - previous))
    return
  }
  if (p.action === 'hurt') return
  if ((p.action === 'run' || p.action === 'attack') && !boundByThread(state,p)) walk(state,p,state.grove?.phase==='chant'?nearestSpirit(state.grove,p):b,input,dt)
  const anchor=p.action==='attack'?hauntFocus(state,p):undefined
  const searching=state.grove?.phase==='chant'
  const focus=anchor ?? (searching?nearestSpirit(state.grove!,p):dragonHidden(state)?mirrorTarget(state,p):b)
  p.yaw = p.action === 'run' ? Math.atan2(input.x, input.z) : heading(p,focus)

  if(p.action==='attack' && groveGuarded(state.grove)) {
    if(p.struck || p.progress<(p.charged?CHARGE.release:.4)-1e-9)return
    if(!searching || !interruptChant(state,p)) {p.struck=true;return}
  }
  if(anchor){
    if(!p.struck && p.progress>=(p.charged?CHARGE.release:.4)-1e-9){
      p.struck=true
      hitHaunt(state,p,anchor,hauntEffects)
    }
    return
  }
  if (p.job!=='pendekar' && (p.action==='attack' || p.action==='castQ' || p.action==='castE')) {
    const release=p.action==='attack' && p.charged ? CHARGE.release : .4
    if(!p.struck && p.progress>=release-1e-9) {
      p.struck=true
      cast(state,p,b,abilityEffects)
    }
  } else if (p.action === 'dash') {
    move(p, p.yaw, Math.min(RULES.dashRange * (p.progress - previous), Math.max(0, distance(p,focus) - 1.25)))
    const range = state.shades.length ? RULES.attackRange : 1.5
    if (!p.struck && p.progress >= .4 && distance(p, b) <= range) {
      p.struck = true
      shatterNearby(state, p, state.twin ? RULES.duoShadeBurst : RULES.shadeBurst)
      if(!guardMelee(state,b,p)) hurtBoss(state, p, b, 24, 38, undefined, 'heavy')
    }
  } else if ((p.action === 'attack' || p.action === 'counter') && !p.struck && p.progress >= .4) {
    p.struck = true
    const cutShade = shatterNearby(state, p, RULES.attackRange)
    if(!searching && focus!==b && distance(p,focus)<=RULES.attackRange) {
      emit(state,p,{type:'block',target:'boss',x:focus.x,z:focus.z},b)
      return
    }
    const inRange = distance(p, b) <= RULES.attackRange
    if (inRange && p.action==='attack' && guardMelee(state,b,p)) return
    if (p.action === 'attack' && (cutShade || inRange)) {
      p.energy = Math.min(p.maxEnergy, p.energy + RULES.attackEnergy)
    }
    if (!inRange) return
    if (p.action === 'counter') hurtBoss(state, p, b, 33, 40, undefined, 'heavy')
    else {
      const slash = combo[p.combo - 1]
      hurtBoss(state, p, b, slash.damage, slash.stagger, undefined, p.combo===3 ? 'heavy' : 'light')
    }
  }
}

// 从小鬼身边挑选最远的可达落点，避免它偷到能量后直冲场地边界卡住。
function startFlight(state: Battle, p: Player, b: Boss) {
  b.ward=0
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

function endBattle(state: Battle, result: 'won' | 'lost' | 'escaped') {
  dismissAid(state)
  if(state.pursuit) {
    delete state.pursuit.question
    withdraw(state)
  }
  for(const owner of [state.player,state.partner]) if(owner) {
    delete owner.petTarget
    delete owner.petAttack
    delete owner.petOrder
    delete owner.oilFocus
    delete owner.allyTactic
  }
  state.status = result
  if(state.lake)clearDragonAttack(state.lake,true)
  if(state.stilts) {
    delete state.stilts.tactic
    delete state.stilts.cast
    delete state.stilts.executing
  }
  if (state.alley) {
    stopOilCombo(state.boss)
    delete state.alley.pools
  }
  state.shades.length = state.shots.length = state.fields.length = 0
}

function hurtPlayer(state: Battle, p: Player, damage: number, source?: Boss, origin?:Pick<BattleEvent,'flood'|'aid'>) {
  // 本地领队倒地会立即结算，范围技同帧波及搭档时不能再次判负。
  if(state.status!=='playing')return
  // 主将的滑行、鬼火会移动，命中时间不能只靠起手预估。按每名猎人的真实受伤时刻二次错峰。
  const joint=state.aid?.guest && (origin?.aid || source===state.boss)
  if(joint && p.jointHit && p.jointHit.aid!==!!origin?.aid && state.time-p.jointHit.at<AID.hitGap-1e-9)return
  if (p.shield>0) {
    const absorbed = Math.min(p.shield, damage)
    p.shield -= absorbed
    if (!p.shield) p.shieldTime=0
    damage -= absorbed
    emit(state,p,{type:'absorb',target:'player',amount:absorbed,x:p.x,z:p.z,...origin},source)
    if (!damage) return
  }
  const amount = Math.min(p.hp, damage)
  if(joint && amount>0)p.jointHit={at:state.time,aid:!!origin?.aid}
  p.hp -= amount
  emit(state, p, { type: 'hit', target: 'player', amount, cause:hitCause(state,source,origin), ...origin }, source)
  if (p.hp === 0) {
    pose(p, 'dead')
    if (state.player.hp || (!state.teamwork && state.partner?.hp)) return
    endBattle(state, 'lost')
    emit(state, p, { type: 'lost', target: 'player' }, source)
  } else if(!origin?.aid)pose(p, 'hurt', .28) // 援军不能用硬直打断点灯、救援和反击。
}

function parry(state: Battle, p: Player, source?: Boss) {
  if (source && state.twin) {
    p.targetBoss = source === state.twin ? 1 : 0
    p.yaw = heading(p, source)
  }
  pose(p, 'counter', .45)
  emit(state, p, { type: 'guard', target: 'player' }, source)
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

function collide(state: Battle, p: Player, b: Boss) {
  if (p.action === 'guard') {
    b.stealing = false
    parry(state, p, b)
    pose(b, 'recover', .95)
    return
  }
  hurtPlayer(state, p, b.enraged ? 24 : b.attacks === 1 ? 8 : 15, b)
  if (state.status === 'lost') return
  if (p.hp && b.stealing && p.energy) {
    b.stolen = Math.min(p.energy, RULES.stealAmount)
    if (state.partner) b.stolenSeat = p === state.partner ? 1 : 0
    p.energy -= b.stolen
    emit(state, p, { type: 'steal', target: 'player', amount: b.stolen }, b)
    startFlight(state, p, b)
  } else {
    b.stealing = false
    pose(b, 'recover', .85)
  }
}

const hauntEffects={emit,hurt:hurtPlayer,reflect:hurtBoss,pose}
const abilityEffects = {emit, hurt:hurtBoss, shatter:shatterNearby,dragonHidden,mirrorTarget,mirrorStrike}
const petEffects = {
  emit,
  strike:(s:Battle,p:Player,b:Boss,amount:number,stagger:number,attack:PetAttack)=>
    hurtBoss(s,p,b,amount,stagger,attack),
}

// 只有主动击散的幻影计入破阵。击中玩家或冲到终点时也会消散，但不奖励。
function shatterNearby(state: Battle, p: Player, radius: number, origin: Point=p) {
  const before = state.shattered
  for (const shade of state.shades) {
    if (shade.action === 'dead' || distance(origin, shade) > radius) continue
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

// 双鬼分头追击，剩下最后一只或对战油鬼仔时轮流追击两人。
function resumeChase(state: Battle, b = state.boss) {
  delete b.predicted
  if(b.toyol) {
    delete b.toyol.predictedOrbit
    delete b.toyol.response
  }
  delete b.skill
  stopOilCombo(b)
  const { player, partner } = state
  if (partner && !(state.boss.hp && state.twin?.hp)) {
    const seat=partner.hp && (!player.hp || b.targetSeat === 0) ? 1 : 0
    if(b.toyol && b.targetSeat!==seat) forgetTarget(b)
    b.targetSeat=seat
  }
  pose(b, 'chase', isMinyak(state,b) ? .65 : 1)
}

export function isAreaSkill(skill?: BossSkill): skill is AreaSkill {
  return !!skill && skill in areaMoves
}

function slamFlight(b:Boss) {
  return b.toyol?.response==='guard' ? .72 : areaMoves.slam.release
}

export function timeToImpact(b: Boss): number {
  const remaining = b.duration * (1 - b.progress)
  if (b.action === 'windup') return remaining + (b.skill === 'slam' ? slamFlight(b) : 0)
  return b.skill === 'slam' && b.action === 'pounce' ? remaining : 0
}

// 守势和反击共用同一扇形朝向，射程由具体招式判定。
export function inGuardArc(b:Boss,p:Point) {
  const dx=p.x-b.x,dz=p.z-b.z
  return dx*Math.sin(b.yaw)+dz*Math.cos(b.yaw)>=Math.hypot(dx,dz)*Math.cos(SKILLS.clawHalf)
}

// 用角色脚下的点匹配地面预警。跃砸只打落点，其他招式以施招者为原点。
export function inSkillArea(b: Boss, p: Point): boolean {
  const dx = p.x - b.x, dz = p.z - b.z
  const r = Math.hypot(dx, dz)
  switch (b.skill) {
    case 'blink': return Math.hypot(p.x-b.targetX,p.z-b.targetZ)<=SKILLS.blinkRadius
    case 'slam': return Math.hypot(p.x - b.targetX, p.z - b.targetZ) <= SKILLS.slamRadius
    case 'curse': return r >= SKILLS.curseInner && r <= SKILLS.curseOuter
    case 'spin': return r <= SKILLS.spinRadius
    case 'claws': return r <= SKILLS.clawRange && inGuardArc(b,p)
    case 'jets': {
      const along = dx*Math.sin(b.yaw) + dz*Math.cos(b.yaw)
      const side = Math.abs(dx*Math.cos(b.yaw) - dz*Math.sin(b.yaw))
      return along >= 0 && along <= SKILLS.jetLength &&
        Math.min(side, Math.abs(side - SKILLS.jetOffset)) <= SKILLS.jetWidth/2
    }
    default: return false
  }
}

// 双鬼轮流出手，较晚开始蓄力的那一只让开同伴的命中窗口。
function spacedWindup(state:Battle,b:Boss,duration:number,release=0) {
  const other=b===state.twin ? state.boss : state.twin
  if(!other?.hp || (other.action!=='windup' && other.action!=='pounce'))return duration
  if(isMinyak(state,b)!==isMinyak(state,other) && !isAreaSkill(other.skill)) {
    // 混战中的直线滑行和扑击整段都能碰撞。等前一条路线结束后再留闪避时间。
    const slide=isMinyak(state,other)
    let travel=slide ? slideDuration(other) : RULES.pounceTime
    let remaining=(1-other.progress)*other.duration
    if(state.pursuit?.joint) {
      // 尚未锁定的滑行可能延伸到对岸，减速也会延长碰撞。预留最慢通过时间。
      if(slide && other.action==='windup' && other.progress<ALLEY.lockAt)
        travel=2*ARENA_RADIUS/ALLEY.slideSpeed
      if(other.action==='pounce')remaining/=.55
      else travel/=.55
    }
    if(other.action==='windup')remaining+=travel
    return Math.max(duration,remaining+.72-release)
  }
  return Math.max(duration,timeToImpact(other)+.72-release)
}

function windArea(state: Battle, b: Boss, target: Player, skill: AreaSkill, minWindup=0) {
  b.skill = skill
  b.stealing = false
  b.yaw = heading(b, target)
  b.targetX = target.x
  b.targetZ = target.z
  const toyol=!state.stilts && !isMinyak(state,b)
  if(toyol) observeWindup(b,target)
  let pace=b.enraged ? .82 : toyol && toyolEmpowered(b) ? .9 : 1
  if(toyolPressing(b)) pace*=.9
  const duration=spacedWindup(state,b,Math.max(minWindup,areaMoves[skill].windup*pace),skill==='slam'?slamFlight(b):0)
  pose(b, 'windup', duration)
}

type ToyolResult='miss'|'guard'|'dodge'|'damage'|'absorbed'|'intercepted'

function castArea(state: Battle, b: Boss, target: Player, skill: AreaSkill) {
  emit(state, target, { type:'cast', target:'boss', skill, x:b.x, z:b.z }, b)
  let result:ToyolResult='miss'
  const damage = b.oilCounter ? ALLEY.counterDamage : areaMoves[skill].damage + (b.enraged ? 5 : 0)
  for (const p of [state.player, state.partner]) {
    if (!p?.hp) continue
    if (p.petLife && inSkillArea(b,p.petLife)) hitPet(state,p,b,damage,emit)
    if (!inSkillArea(b, p)) continue
    if(p!==target && result==='miss')result='intercepted'
    if (p.action === 'dodge') {
      if(p===target)result='dodge'
      emit(state, p, {type:'evade', target:'player'}, b)
    } else if (p.action === 'guard') {
      if(p===target)result='guard'
      parry(state, p, b)
      if (b.frenzy === 2) stopOilCombo(b)
    } else {
      if (skill === 'curse' && p.energy) {
        const amount = Math.min(p.energy, b.enraged ? 24 : 16)
        p.energy -= amount
        emit(state, p, {type:'drain', target:'player', amount}, b)
      }
      const hp=p.hp
      hurtPlayer(state, p, damage, b)
      if(p===target)result=p.hp<hp ? 'damage' : 'absorbed'
    }
  }
  if(!state.stilts && !isMinyak(state,b)) observeResult(b,target,result)
}

// 伤害只在生效的那一步结算。普通范围技在出手时爆发，跃砸在落地时爆发。
function updateArea(state: Battle, b: Boss, target: Player, previous: number) {
  const skill = b.skill
  if (!isAreaSkill(skill)) return false
  const move = areaMoves[skill]
  if (b.action === 'windup') {
    if (b.progress === 1) {
      pose(b, 'pounce', skill==='slam'?slamFlight(b):move.release)
      if (skill==='blink') {
        b.x=b.targetX
        b.z=b.targetZ
      }
      if (skill !== 'slam') castArea(state, b, target, skill)
    }
    return true
  }
  if (b.action !== 'pounce') return false
  if (skill === 'slam') {
    const fraction = (b.progress - previous) / (1 - previous)
    b.x += (b.targetX - b.x) * fraction
    b.z += (b.targetZ - b.z) * fraction
    if (b.progress === 1) castArea(state, b, target, skill)
  }
  if (b.progress === 1) {
    // 强化连击也留足约 0.75 秒再追。重砸落地才命中，其他招式已播过释放动作。
    const afterHit=skill==='slam' ? 0 : move.release
    const recover = b.frenzy === 2 ? ALLEY.frenzyGap : move.recover
    pose(b, 'recover', toyolPressing(b) ? .75-afterHit : recover)
  }
  return true
}

// 一次点灯即可离开。每轮两次妖术，已经释放的招数算入本轮，点灯不会清掉追魂的鬼火。
function updateLamp(state:Battle,first:BattleInput,second:BattleInput|undefined,dt:number) {
  const {boss:b,player,partner}=state
  const s=state.stilts!
  if(s.phase!=='hunt')return
  if(!s.light) {
    if((!player.hp || !partner?.hp) && lampUnlocked(state))s.soloUnlocked=true
    const lighter=first.interact && canLightLamp(state,player) ? player :
      second?.interact && partner && canLightLamp(state,partner) ? partner : undefined
    if(!lighter)return
    emit(state,lighter,{type:'lamp',target:'player',...s.lamp})
    // 每轮原有的两次妖术仍可用点灯前排好的招式，不能凭预选多打第三招。
    if(s.casts>=2)delete s.tactic
  }
  s.light=Math.min(1,s.light+dt/STILTS.lightTime)
  if(s.light<1-1e-9)return
  s.light=1
  if(s.cast || s.casts<2 || ritualDue(state))return
  s.phase='return'
  delete s.tactic
  delete s.executing
  delete b.skill
  b.targetX=s.body.x
  b.targetZ=s.body.z
  b.yaw=heading(b,s.body)
  pose(b,'flee',STILTS.returnTime)
}

function updatePenanggal(state:Battle,dt:number,first:BattleInput,second?:BattleInput) {
  const {boss:b,player,partner}=state
  const s=state.stilts!
  if(!player.hp || !partner?.hp)b.targetSeat=s.marked=player.hp ? 0 : 1
  const target=s.marked===1 ? partner! : player
  const before=b.progress
  if(b.action==='chase' && b.slow)dt*=.55
  advance(b,dt)
  if(s.phase==='return') {
    const fraction=(b.progress-before)/(1-before)
    b.x+=(s.body.x-b.x)*fraction
    b.z+=(s.body.z-b.z)*fraction
    if(b.progress===1) {
      s.phase='exposed'
      b.stagger=b.maxStagger
      b.yaw=heading(b,target)
      pose(b,'stunned',STILTS.exposeTime)
      emit(state,target,{type:'stun',target:'boss'},b)
    }
    return
  }
  if(s.phase==='exposed') {
    if(b.progress===1) {
      s.phase='hunt'
      s.cycle++
      s.light=0
      delete s.soloUnlocked
      s.casts=0
      s.hpFloor=Math.max(1,b.hp-STILTS.huntLimit)
      b.targetSeat=s.marked=nextMarked(state)
      b.stagger=0
      pose(b,'chase',STILTS.chaseTime)
    }
    return
  }
  if(s.cast) {
    stepHaunt(state,dt,hauntEffects)
    return
  }
  if(b.action==='recover') {
    if(b.progress===1)pose(b,'chase',s.light?.15:.62)
    return
  }
  if(s.light && b.progress===1) {
    if(s.casts<2 || ritualDue(state))beginHaunt(state,hauntEffects)
    return
  }
  b.yaw=heading(b,target)
  const gap=distance(b,target)
  if(gap>1.35)move(b,b.yaw,Math.min(gap-1.35,dt*(b.enraged ? 6.8 : 5.25)))
  // 藤网只截停追击中的飞头，回返与失衡仍然需要点灯。
  const trap=firstNet(state,b,b.x,b.z)
  if(trap.net) {
    const net=trap.net
    state.fields.splice(state.fields.indexOf(net),1)
    emit(state,net.seat===1 ? partner! : player,{type:'snare',target:'boss',x:b.x,z:b.z},b)
    pose(b,'recover',.85)
    return
  }
  if(b.progress===1 && gap<=9)beginHaunt(state,hauntEffects)
}

// 先响应的猎人仍可攻击和闪避。只在所有幸存者确认后分摊此刻剩余生命。
function tryLakeFinish(state:Battle) {
  const {lake:h,boss:b,player,partner}=state
  if(h?.phase!=='finish' || state.status!=='playing' ||
    (player.hp && !h.ready[0]) || (partner?.hp && !h.ready[1]))return
  h.combined=true
  const p=player.hp?player:partner!
  const amount=b.hp
  const first=state.player.hp ? state.partner?.hp ? Math.ceil(amount/2) : amount : 0
  if(first)emit(state,state.player,{type:'hit',target:'boss',amount:first},b)
  if(amount>first)emit(state,state.partner!,{type:'hit',target:'boss',amount:amount-first},b)
  b.hp=0
  pose(b,'dead')
  endBattle(state,'won')
  emit(state,p,{type:'finish',target:'boss',amount,x:b.x,z:b.z},b)
  emit(state,p,{type:'won',target:'boss'},b)
}

function collapseShore(state:Battle) {
  const h=state.lake!
  if(h.cracking===undefined)return
  const angle=(h.cracking+.5)*Math.PI*2/LAKE.sectors
  const d=(ARENA_RADIUS+LAKE.innerRadius)/2
  h.broken.push(h.cracking)
  delete h.cracking
  emit(state,state.player,{type:'collapse',target:'boss',x:d*Math.cos(angle),z:d*Math.sin(angle)},state.boss)
}

function applyAidHit(state:Battle,p:Player,damage:number) {
  if(p.action==='dodge')emit(state,p,{type:'evade',target:'player',aid:true})
  else if(p.action==='guard') {
    // 援军投影不在近战目标列表中。保留剩余格挡时间，不把回锋转给无关的主将。
    emit(state,p,{type:'guard',target:'player',aid:true})
  } else hurtPlayer(state,p,damage,undefined,{aid:true})
}

function applyBossHit(state:Battle,p:Player,damage:number) {
  if(p.action==='dodge')emit(state,p,{type:'evade',target:'player'},state.boss)
  else if(p.action==='guard')parry(state,p,state.boss)
  else hurtPlayer(state,p,damage,state.boss)
}

// 破链、击鳞、识影与打断在蓄力期即时响应，成功后不再等倒计时，也不会补结算伤害。
function resolveChallenge(state:Battle) {
  const h=state.lake!,b=state.boss
  const move=h.move!
  const goal=dragonGoal(state)
  if(goal)h.goal=goal
  const pair=state.player.hp && state.partner?.hp
  const broken=move==='storm' ? !pair || distance(state.player,state.partner!)>=LAKE.linkDistance :
    h.meter!>=goal! && (!pair || !h.contributed || h.contributed.every(Boolean))
  if(!broken && b.progress<1)return
  if(move==='coil' || move==='doom' && !broken)collapseShore(state)
  else delete h.cracking
  h.success=broken
  const spec=dragonAttacks[move]
  if(broken) {
    emit(state,state.player.hp?state.player:state.partner!,{type:'dragonBreak',dragonMove:move,target:'boss',x:b.x,z:b.z},b)
  } else {
    const damage=spec.damage+(b.enraged?2:0)
    // 雷链两端同时结算。先锁定名单，防止第一席倒地后第二席被误判为独自生还。
    const affected=[state.player,state.partner].filter((p):p is Player=>!!p?.hp && lakeDanger(state,p))
    for(const p of affected) {
      // 雷链与灭世针对整队，格挡和滚动无法替代分离或打断。护盾可以吸收伤害。
      if(move==='coil')applyBossHit(state,p,damage)
      else hurtPlayer(state,p,damage,b)
      if(state.status!=='playing')return
    }
  }
  pose(b,'pounce',spec.release)
}

// 浪墙逐帧扫过场地，每个实体只判定一次。火与漩涡按各自上一次接触计时，避免逐帧扣血。
function dragonCurrent(state:Battle,dt:number) {
  const h=state.lake!,b=state.boss,spell=h.move!
  const center={x:b.targetX,z:b.targetZ}
  if(spell==='breath') {
    const {net}=firstNet(state,b,b.targetX,b.targetZ)
    if(net) {
      state.fields.splice(state.fields.indexOf(net),1)
      emit(state,net.seat===0?state.player:state.partner!,{type:'snare',target:'boss',x:net.x,z:net.z},b)
      h.success=true
      b.progress=1
      return
    }
  }
  const hits=h.nextHit!
  const damage=dragonAttacks[spell].damage+(b.enraged?2:0)
  function contact(at:Point,index:number) {
    if(spell==='vortex') {
      const d=distance(at,center)
      if(d>0 && d<=LAKE.pullRadius)
        move(at,heading(at,center),Math.min(d,dt*(3.65-1.95*d/LAKE.pullRadius)))
    }
    if(hits[index]>state.time+1e-9 || !lakeDanger(state,at))return false
    hits[index]=state.time+(spell==='wave'?b.duration:LAKE.pulse)
    return true
  }
  for(const [i,p] of [state.player,state.partner].entries()) {
    if(!p?.hp)continue
    if(p.petLife?.hp && contact(p.petLife,i+2))hitPet(state,p,b,damage,emit)
    if(contact(p,i))applyBossHit(state,p,damage)
    if(state.status!=='playing')return
  }
}

function updateDragon(state:Battle,dt:number) {
  const h=state.lake!,b=state.boss
  advance(b,dt)
  const final=h.phase==='finish'
  if(h.phase==='rage' || final)h.radius=Math.max(LAKE.minRadius,h.radius-(ARENA_RADIUS-LAKE.minRadius)*dt/LAKE.shrinkTime)
  // 离开险地即清空计时。掉进湖水后保留一秒反应时间，伤害沿用护盾和倒地规则。
  for(const p of [state.player,state.partner]) {
    if(!p?.hp)continue
    if(!lakeUnsafe(state,p))delete p.floodedAt
    else {
      p.floodedAt??=state.time
      if(state.time-p.floodedAt+1e-9>=LAKE.floodTime) {
        p.floodedAt=state.time
        hurtPlayer(state,p,LAKE.floodDamage,b,{flood:true})
        if(state.status!=='playing')return
      }
    }
  }
  if(b.action==='chase') {
    const seat=b.targetSeat=dragonSeat(state)
    const p=seat===0?state.player:state.partner!
    b.yaw=heading(b,p)
    const speed=(final?6.2:b.enraged?5.4:4.45)*(b.slow ? .5 : 1)
    // 停在剑客可触及的距离，留出翻滚和近战反击的空间。
    const travel=Math.min(Math.max(0,distance(b,p)-2.2),speed*dt)
    if(travel)move(b,b.yaw,travel)
    const limit=Math.min(h.radius-.7,LAKE.innerRadius+.5),r=Math.hypot(b.x,b.z)
    if(r>limit){b.x*=limit/r;b.z*=limit/r}
  }
  if(b.action==='windup' || b.action==='pounce') {
    trackDragonCast(state,ARENA_RADIUS)
    if(b.action==='windup' && (h.goal || h.move==='storm')) {
      resolveChallenge(state)
      return
    }
    if(b.action==='pounce' && h.nextHit) {
      dragonCurrent(state,dt)
      if(state.status!=='playing')return
    }
  }
  if(b.progress<1)return
  if(b.action==='windup') {
    pose(b,'pounce',dragonAttacks[h.move!].release)
  } else if(b.action==='pounce') {
    const rest=h.success ? 1.2 : final ? .22 : h.follow ? .32 : b.enraged ? .47 : .7
    const challenge=h.goal || h.move==='storm'
    clearDragonAttack(h)
    pose(b,'recover',rest)
    if(challenge)advanceDragonPhase(state,state.player.hp?state.player:state.partner!)
  } else if(b.action==='recover') {
    pose(b,'chase',final ? .14 : h.follow ? .18 : b.enraged ? .4 : .53)
  } else {
    // 先进入蓄力。盘绕的龙身、喷火方向和相机均从第零帧读取相同坐标。
    pose(b,'windup')
    const target=aimDragon(state,ARENA_RADIUS)
    b.duration=dragonAttacks[h.move!].windup
    emit(state,target,{type:'dragonCast',target:'boss',dragonMove:h.move,x:b.targetX,z:b.targetZ},b)
  }
}

// 拉绳按席位顺序结算。先扣上一帧的计时，同帧双拉也只会铺一次沙。
function updateSand(state: Battle, first: BattleInput, second: BattleInput | undefined, dt: number) {
  const { alley, player, partner } = state
  if (!alley) return
  alley.sand = cooldown(alley.sand, dt)
  alley.cooldown = cooldown(alley.cooldown, dt)
  // 油污按生成时间排列，同一局内寿命相同。
  while (alley.pools?.length && alley.pools[0].until <= state.time) alley.pools.shift()
  const puller = first.interact && canPullSand(state, player) ? player :
    partner && second?.interact && canPullSand(state, partner) ? partner : null
  if (!puller) return
  delete alley.pools
  alley.sand = ALLEY.sandTime
  alley.cooldown = ALLEY.cooldown
  alley.ropeX = Math.sign(puller.x) * ALLEY.ropeX
  emit(state, puller, { type: 'sand', target: 'player', x: alley.ropeX, z: ALLEY.ropeZ })
}

const center = { x: 0, z: 0 }

// 只检查本步实际走过的路段。藤网触发一次后消耗，不拦截范围技。
function firstNet(state:Battle,b:Boss,toX:number,toZ:number) {
  let at=Infinity, net:Field|undefined
  for(const f of state.fields) {
    if(f.kind!=='net') continue
    const hit=crossing(b,toX,toZ,f,f.radius)
    if(hit<at) {at=hit; net=f}
  }
  return {at,net}
}

function snare(state:Battle,b:Boss,net:Field) {
  if(b.toyol) stopAmbush(b)
  b.ward=0
  delete b.predicted
  state.fields.splice(state.fields.indexOf(net),1)
  const p=net.seat===1 ? state.partner! : state.player
  b.stealing=false
  delete b.skill
  stopOilCombo(b)
  b.stagger=b.maxStagger
  pose(b,'stunned',1.65)
  emit(state,p,{type:'snare',target:'boss',x:b.x,z:b.z},b)
}

const ridgeEffects={hit:applyBossHit,firstNet,snare}

function slideDuration(b:Boss) {
  const speed = b.skill==='return' ? ALLEY.returnSpeed : ALLEY.slideSpeed
  return Math.max(.14, Math.hypot(b.targetX-b.x,b.targetZ-b.z)/speed)
}

// 当前路线上的沙地是否能先于接触玩家截住滑行，计入沙地消退时间。
export function sandProtects(state: Battle, player: Player): boolean {
  const { boss:b, alley } = state
  if (!alley?.sand || b.action!=='windup' || isAreaSkill(b.skill)) return false
  const at = crossing(b,b.targetX,b.targetZ,center,ALLEY.sandRadius)
  const contactAt = crossing(b,b.targetX,b.targetZ,player,ALLEY.slideWidth/2)
  return at<=1 && at<=contactAt &&
    alley.sand > b.duration*(1-b.progress)+at*slideDuration(b)+1/60
}

// 预警延伸到剑客身后，沿射线截到场地边界，避免贴边时改变滑行方向。
function aimSlide(b: Boss, p: Point) {
  b.yaw = heading(b, p)
  const dx = Math.sin(b.yaw), dz = Math.cos(b.yaw)
  const length = Math.min(distanceToEdge(b,dx,dz), Math.max(8, distance(b, p) + 2.8))
  b.targetX = b.x + dx*length
  b.targetZ = b.z + dz*length
  if (b.skill !== 'rush') return
  // 虚影只有一条用于演出的轨迹。沿用起手时选定的一侧，避免追踪时左右闪跳。
  const ref = b.feint ?? center
  const side = (ref.x-b.x)*dz - (ref.z-b.z)*dx < 0 ? -1 : 1
  const start = {x:b.x, z:b.z}, end = {x:b.targetX, z:b.targetZ}
  for (const point of [start,end]) move(point,b.yaw + side*Math.PI/2,2.7)
  b.feint = {...start,targetX:end.x,targetZ:end.z}
}

function slide(state: Battle, b:Boss, target: Player, previous: number) {
  const { player, partner, alley } = state
  const track=alley??state.pursuit!
  const fraction = (b.progress-previous)/(1-previous)
  const dx = (b.targetX-b.x)*fraction, dz = (b.targetZ-b.z)*fraction
  const entry = (p: Point, radius: number) => crossing(b, b.x+dx, b.z+dz, p, radius)
  const sand = alley?.sand ? entry(center, ALLEY.sandRadius) : Infinity
  const trap = firstNet(state,b,b.x+dx,b.z+dz)
  const stop = Math.min(sand,trap.at)
  // 油鬼仔能穿过两人。按先后判定拦截与沙地，每名剑客每轮最多受击一次。
  const hits = []
  for (const p of [player, partner]) {
    const bit = p === player ? 1 : 2
    if (!p?.hp || p.action === 'dodge' || ((track.hits??0) & bit)) continue
    const at = entry(p, ALLEY.slideWidth/2)
    if (at < stop) hits.push({ p, bit, at })
  }
  for (const { p, bit, at } of hits.sort((a,b) => a.at-b.at)) {
    if (p.action === 'guard') {
      b.x += dx*at
      b.z += dz*at
      parry(state, p, b)
      stopOilCombo(b)
      pose(b, 'recover', 1.15)
      return
    }
    track.hits = (track.hits??0) | bit
    hurtPlayer(state, p, b.enraged ? ALLEY.rageDamage : ALLEY.damage,b)
    if (state.status === 'lost') {
      b.x += dx*at
      b.z += dz*at
      return
    }
  }
  b.x += dx*Math.min(stop, 1)
  b.z += dz*Math.min(stop, 1)
  if (trap.net && trap.at < sand) {
    snare(state,b,trap.net)
  } else if (alley && stop <= 1) {
    alley.sand = 0
    stopOilCombo(b)
    delete b.skill
    b.stagger = b.maxStagger
    pose(b, 'stunned', ALLEY.slipTime)
    emit(state, target, { type: 'slip', target: 'boss', x: b.x, z: b.z },b)
  } else {
    // 越过四分之三路程时才落油。首滑教学、未经过的路段和沙地留白。
    if (alley && b.attacks>1 && previous<.75 && b.progress>=.75 &&
        (!alley.sand || distance(b,center)>ALLEY.sandRadius+ALLEY.poolRadius)) {
      placeOil(state,b)
    }
    if (b.progress<1) return
    // 到达终点时仅重瞄一次。目标仍在原路上就照原路返回。
    if (b.skill === 'rush' && b.launch) {
      b.skill = 'return'
      if (crossing(b,b.launch.x,b.launch.z,target,ALLEY.slideWidth/2)<=1) {
        b.targetX = b.launch.x
        b.targetZ = b.launch.z
        b.yaw = heading(b, b.launch)
      } else aimSlide(b,target)
      stopOilCombo(b)
      b.dodged = false
      track.hits = 0
      pose(b, 'windup', spacedWindup(state,b,b.enraged ? .86 : 1.06))
      return
    }
    if (!track.hits) emit(state, target, b.dodged ? { type: 'evade', target: 'player' } : { type: 'miss', target: 'boss' },b)
    pose(b, 'recover', b.frenzy === 1 ? ALLEY.frenzyGap : track.hits ? .55 : .95)
  }
}

// 只有真正进入蓄力才消耗一步。追击、闪现追赶和折返的回程都不占用下一招。
function beginAttack(b:Boss,planned:string|undefined) {
  b.attacks++
  if(planned && b.plan) b.plan.step++
}

const oilMoves = ['slide', 'rush', 'jets', 'spin'] as const

// 只看实际出招与位置。普攻连段间的短暂停顿保留计时，主动防守或换位解除锁定。
function trackOilFocus(state:Battle, p:Player) {
  if (!p.hp || p.comboUntil < state.time || (p.oilFocus && distance(p,p.oilFocus)>ALLEY.focusRadius) ||
      (p.action!=='attack' && p.action!=='idle' && p.action!=='run' && p.action!=='hurt')) delete p.oilFocus
  if (p.action==='attack') p.oilFocus ??= {x:p.x,z:p.z,since:state.time}
}

function focusTarget(state:Battle, b:Boss, target:Player) {
  if (!b.attacks || b.enraged || state.time < (state.alley?.counterReadyAt ?? 0)) return
  const exposed = (p?:Player) => p?.oilFocus && state.time-p.oilFocus.since>=ALLEY.focusTime && distance(p,b)<SKILLS.jetLength
  if (exposed(target)) return target
  const mate = target===state.player ? state.partner : state.player
  if (exposed(mate)) return mate
}

// 封路只读锁定前的真实移动方向。站定时压住小鬼身前的退路，反向跑可骗过预判。
function cutoffPoint(ghost:Boss,p:Player,input:BattleInput) {
  if(moveSpeed(p,ghost) && (input.x || input.z))return anticipate(ghost,p,input,.72)
  const at={x:p.x,z:p.z}
  move(at,heading(ghost,p),.8)
  return at
}

function updateOilGhost(state: Battle, b:Boss, dt: number, first:BattleInput, second?:BattleInput) {
  const { player, partner, alley } = state
  const joint=alley ? undefined : state.pursuit?.joint
  const ghost=b===state.boss ? state.twin : state.boss
  const relay=joint?.plan==='relay' && ghost
  if(relay && b.action==='chase') {
    if(relay.stealing || relay.stolen)joint.opened=true
    b.targetSeat=relay.stolenSeat??relay.targetSeat??0
  }
  if(alley) {
    trackOilFocus(state,player)
    if (partner) trackOilFocus(state,partner)
  }
  if (!player.hp || !partner?.hp) b.targetSeat = player.hp ? 0 : 1
  const target = b.targetSeat === 1 && partner ? partner : player
  const cutoff=joint?.plan==='cutoff' && ghost
  const input=target===partner && second ? second : first
  const previous = b.progress
  if (b.slow && (b.action==='chase' || (b.action==='pounce' && !isAreaSkill(b.skill)))) dt *= .55
  advance(b, dt)
  if (updateArea(state, b, target, previous)) return
  switch (b.action) {
    case 'chase': {
      // 第一滑始终保留铺沙教学。连招结束后，按累计出招数继续原轮换。
      if(!alley) {
        // 夜市只有直线助攻，没有沙地、油池或折返。每次滑行都要完整预警。
        b.yaw=heading(b,target)
        if(b.progress<1)break
        if(relay && !b.attacks && !relay.stolen) {
          // 队友拦截后，等到窃能实际结算才知道失主。小鬼被控或追不上时不无限等待。
          const elapsed=state.time-(state.pursuit!.assistUntil!-PURSUIT.assistance)
          const waiting=!joint.opened && elapsed<2.6
          if(waiting || (relay.stealing && (relay.action==='windup'||relay.action==='pounce')))break
        }
        b.attacks++
        b.dodged=false
        state.pursuit!.hits=0
        aimSlide(b,cutoff ? cutoffPoint(cutoff,target,input) : target)
        pose(b,'windup',spacedWindup(state,b,relay && relay.stolen ? 1.25 : ALLEY.windup))
        if(joint && b.attacks===1) {
          const note=relay ? relay.stolen ? '追击能量失主' : '追击小鬼的目标' :
            ghost?.targetSeat!==undefined && ghost.targetSeat!==b.targetSeat ? '分头夹击，预判退路' : '预判退路'
          pursuitLog(state,'油鬼仔',jointName(1,joint.plan),note+' · 锁定后可横移')
        }
        break
      }
      const exposed = focusTarget(state,b,target)
      if (exposed) {
        b.yaw=heading(b,exposed)
        if (distance(b,exposed)<8) move(b,b.yaw+Math.PI,8*dt)
        if (b.progress<1) break
        b.targetSeat=exposed===player ? 0 : 1
        b.oilCounter=true
        alley.counterReadyAt=state.time+ALLEY.counterCooldown
        windArea(state,b,exposed,'jets')
        break
      }
      const frenzy = b.enraged && b.attacks>=1 && state.time >= (alley.frenzyReadyAt ?? 0)
      const planned = !frenzy && b.attacks>=1 && b.plan ? bossTactics[2][b.plan.choice].moves[b.plan.step] : undefined
      const skill = frenzy ? 'slide' : planned ?? oilMoves[b.attacks % oilMoves.length]
      const gap = distance(b, target)
      b.yaw = heading(b, target)
      if (skill === 'spin') {
        if (gap > 2.7) move(b, b.yaw, 6.8*dt)
        if (b.progress === 1 && gap <= 3.1) {
          beginAttack(b,planned)
          windArea(state, b, target, 'spin')
        }
        break
      }
      if (gap > 8) move(b, b.yaw, 5.8*dt)
      else if (gap < 6) move(b, b.yaw + Math.PI, 5.8*dt)
      if (b.progress === 1 && gap <= 8) {
        beginAttack(b,planned)
        if (skill === 'jets') {
          windArea(state, b, target, 'jets')
          break
        }
        if (skill === 'rush') b.skill = 'rush'
        if (frenzy) {
          b.frenzy = 1
          alley.frenzyReadyAt = state.time + ALLEY.frenzyCooldown
        }
        b.dodged = false
        alley.hits = 0
        aimSlide(b, target)
        pose(b, 'windup', spacedWindup(state,b,b.enraged ? ALLEY.rageWindup : b.attacks === 1 ? ALLEY.firstWindup : ALLEY.windup))
      }
      break
    }
    case 'windup':
      if (b.skill !== 'return' && previous < ALLEY.lockAt) aimSlide(b,cutoff ? cutoffPoint(cutoff,target,input) : target)
      else if (target.action === 'dodge') b.dodged = true
      if (b.progress === 1) {
        if (b.skill === 'rush') b.launch = {x:b.x, z:b.z}
        pose(b, 'pounce', slideDuration(b))
      }
      break
    case 'pounce':
      if (target.action === 'dodge') b.dodged = true
      slide(state, b, target, previous)
      break
    case 'recover':
    case 'stunned':
      if (b.progress === 1) {
        // 三段各自预警，可被截停。保留未出手的 Agent 连招，留给下一轮追击。
        if (b.action==='recover' && (b.frenzy===1 || b.frenzy===2)) {
          b.frenzy = b.frenzy===1 ? 2 : 3
          beginAttack(b,undefined)
          windArea(state,b,target,b.frenzy===2 ? 'spin' : 'jets')
          break
        }
        if (b.action === 'stunned') b.stagger = 0
        resumeChase(state,b)
      }
      break
  }
}

// 两次基础扑击教会玩家侧闪和追回能量。之后金瞳偏近战，紫瞳用外环封路。
const soloMoves = ['slam', 'claws', 'curse', 'pounce'] as const
const goldMoves = ['slam', 'claws', 'pounce'] as const
const violetMoves = ['curse', 'pounce', 'slam'] as const

function toyolMemory(b:Boss):ToyolMemory {
  return b.toyol??={misses:0,retreats:0,intercepts:0}
}

function observeWindup(b:Boss,p:Player) {
  const m=toyolMemory(b)
  delete m.predictedOrbit
  m.start={x:p.x,z:p.z,yaw:heading(b,p)}
}

// 同一招只记一次。格挡、护盾或翻滚是成功反制，不能判成重复跑开。
function observeResult(b:Boss,p:Player,result:ToyolResult) {
  const m=b.toyol, start=m?.start
  if(!m || !start)return
  delete m.start
  // 只统计对当前目标结算的连续伤害。失衡中断招式，但不算一次命中或落空。
  m.hits=result==='damage' ? Math.min(2,(m.hits??0)+1) : 0
  // 只认实际挡住或从危险区翻滚脱险，空按防御和护盾吸收不累计。
  const dodged=result==='dodge' || (result==='miss' && start.dodgeSide!==undefined)
  m.defenses=result==='guard' || dodged ? Math.min(2,(m.defenses??0)+1) : 0
  if(dodged) m.dodgeSide=start.dodgeSide??0
  else delete m.dodgeSide
  const missed=result==='miss' && !dodged
  const back=(p.x-start.x)*Math.sin(start.yaw)+(p.z-start.z)*Math.cos(start.yaw)
  m.misses=missed ? m.misses+1 : 0
  m.retreats=missed && back>=1.2 ? m.retreats+1 : 0
}

function forgetTarget(b:Boss) {
  stopAmbush(b)
  b.separation=0
  delete b.toyol!.hits
  delete b.toyol!.defenses
  delete b.toyol!.dodgeSide
}

function stopAmbush(b:Boss) {
  const m=b.toyol!
  m.misses=m.retreats=0
  delete m.start
  delete m.ambush
  delete m.response
  delete m.rearmAt
  delete m.orbit
  delete m.backing
  delete m.predictedOrbit
  delete m.melee
  delete m.guardResult
}

// 仅处理剑客的普攻、踏影。回锋已经是成功防御的奖励，不会再被小鬼反制。
function guardMelee(state:Battle,b:Boss,p:Player) {
  if(state.stilts || state.lake || state.grove || state.ridge || isMinyak(state,b) || b.action==='escape' || state.shades.length)return false
  const m=toyolMemory(b)
  if(b.action==='guard') {
    if(b.progress+1e-9<RULES.guardAt)return false
    if(!inGuardArc(b,p)) {
      m.guardResult='flank'
      return false
    }
    // 两人的攻击都按出手时的守势结算。同帧有人绕后就取消反击，与房主席位无关。
    m.guardResult??='block'
    emit(state,p,{type:'block',target:'boss',x:b.x,z:b.z},b)
    return true
  }
  const hits=m.melee && state.time<m.melee.until ? m.melee.hits+1 : 1
  m.melee={hits:Math.min(hits,3),until:state.time+1,seat:p===state.partner?1:0}
  return false
}

// 不取消已亮出的招式。等两扑起手后再朝最近一次近战命中的玩家架起守势。
function tryGuard(state:Battle,b:Boss) {
  const m=b.toyol,melee=m?.melee
  if(!m || !melee || melee.hits<3 || state.time>=melee.until ||
    b.attacks<2 || state.time<(m.guardReadyAt??0))return false
  const attacker=melee.seat ? state.partner : state.player
  if(!attacker?.hp || distance(b,attacker)>RULES.attackRange)return false
  delete m.melee
  m.guardReadyAt=state.time+RULES.toyolGuardCd
  b.yaw=heading(b,attacker)
  pose(b,'guard',RULES.toyolGuardTime)
  return true
}

// 反制占用独立的出招序列，不消耗模型已排好的动作。结束后至少再出两招才可重启。
function nextAmbush(b:Boss) {
  const m=b.toyol
  if(!m)return
  if(m.ambush?.step===ambushMoves.length) {
    delete m.ambush
    m.rearmAt=b.attacks+2
  }
  if(!m.ambush && b.attacks>=(m.rearmAt??2) && !b.blinkCd && m.misses>=2) {
    m.ambush={reason:m.retreats>=2?'retreat':'miss',step:0}
    m.intercepts++
  }
  return m.ambush
}

// 只用起手这一帧的移动估算落点。预警一旦出现就固定，让玩家能反向走位骗招。
function anticipate(b:Boss,p:Player,input:BattleInput,seconds:number) {
  const speed=moveSpeed(p,b)*Math.min(1,Math.hypot(input.x,input.z))
  const target={x:p.x,z:p.z}
  move(target,Math.atan2(input.x,input.z),Math.min(5.5,speed*seconds))
  return target
}

// 玩家持续远离小鬼，且实际向外移速超过 1 米/秒。绕圈、翻滚、顶墙或小鬼自己退开都不计时。
function watchRetreat(b:Boss,p:Player,input:BattleInput,dt:number) {
  if(!b.attacks)return false
  const m=toyolMemory(b)
  const dx=p.x-b.x,dz=p.z-b.z,gap=Math.hypot(dx,dz)
  if(b.action==='stunned' || b.action==='flee' || b.blinkCd || !moveSpeed(p,b) || Math.abs(m.orbit??0)>=.5 ||
    dx*input.x+dz*input.z <= .6*gap*Math.hypot(input.x,input.z)) {
    delete m.backing
    return false
  }
  const last=m.backing
  const movingOut=last && (p.x-last.x)*dx+(p.z-last.z)*dz > dt*gap
  const time=movingOut ? last.time+dt : 0
  m.backing={x:p.x,z:p.z,time}
  return time>=RULES.retreatTime-1e-9
}

// 沿场地绕圈半秒以上才按弧线预判。换向或往圆心走就会打断识别。
function watchOrbit(b:Boss,p:Player,input:BattleInput,dt:number) {
  const m=b.toyol
  if(!m)return
  const radius=Math.hypot(p.x,p.z)
  const tangent=p.z*input.x-p.x*input.z
  if(radius<2 || Math.abs(tangent)<.9*radius || !moveSpeed(p,b)) {
    delete m.orbit
    return
  }
  const sign=Math.sign(tangent)
  m.orbit=sign*Math.min(.5,Math.max(0,sign*(m.orbit??0))+dt)
}

function orbitTarget(b:Boss,p:Player,seconds:number) {
  const memory=b.toyol!
  memory.predictedOrbit=true
  const dir=Math.sign(memory.orbit??0)
  const radius=Math.hypot(p.x,p.z)
  const angle=Math.atan2(p.x,p.z)+dir*Math.min(1.6,moveSpeed(p,b)*seconds/radius)
  return {x:radius*Math.sin(angle),z:radius*Math.cos(angle)}
}

// 翻滚经过预警区时只记一次方向。收招时还要确认整招没有造成伤害。
function watchDodge(b:Boss,p:Player) {
  const start=b.toyol?.start
  if(!start || start.dodgeSide!==undefined || p.action!=='dodge')return
  if(b.skill ? !inSkillArea(b,p) :
    crossing(b,b.targetX,b.targetZ,p,RULES.pounceWidth/2)===Infinity)return
  start.dodgeSide=Math.sin(p.yaw-start.yaw)
}

// 连续两次防御成功后改变节奏。按上次侧闪的方向压住半个落点，反向仍能走出。
function tryReadDefense(state:Battle,b:Boss,p:Player) {
  const m=b.toyol
  if(m?.defenses!==2 || b.attacks<2 || distance(b,p)>8)return false
  const side=m.dodgeSide
  m.defenses=0
  m.response=side===undefined?'guard':'dodge'
  windArea(state,b,p,'slam',1.1)
  if(side!==undefined) {
    const at={x:p.x,z:p.z}
    move(at,b.yaw+Math.sign(side)*Math.PI/2,1.7*Math.abs(side))
    b.targetX=at.x
    b.targetZ=at.z
    b.yaw=heading(b,at)
  }
  return true
}

// 双鬼只夹击靠拢的两名玩家。先手发出信号，另一只必须正常收招，且两人仍靠近才能接招。
function tryPair(state:Battle,b:Boss,p:Player) {
  const {twin,player,partner}=state
  if(!twin || !partner?.hp || !player.hp || distance(player,partner)>pairRange)return false
  const other=b===twin ? state.boss : twin
  if(isMinyak(state,other))return false
  const m=b.toyol
  if(!m || !other.hp || !other.toyol || other.toyol.ambush || b.attacks<2 || other.attacks<2)return false
  const follow=other.action==='windup' && other.toyol.response==='ambushPair'
  if(follow) {
    if(distance(b,p)>8)return false
    m.response='slamPair'
    windArea(state,b,p,'slam',Math.max(.95,timeToImpact(other)+.95-areaMoves.slam.release))
  } else {
    if(b.blinkCd || state.time<(state.pairReadyAt??0))return false
    if(b.hp>b.maxHp*.75 && other.hp>other.maxHp*.75)return false
    const readySoon=(other.action==='recover' || other.action==='stunned') && (1-other.progress)*other.duration<=.65
    if(!readySoon && other.action!=='chase')return false
    m.response='ambushPair'
    windArea(state,b,p,'blink',1.05)
    b.blinkCd=6.5
    b.separation=0
    state.pairReadyAt=state.time+8
  }
  // 两圈偏向各自目标。每个落点在自己的预警亮起时锁定。
  const mate=p===player?partner:player
  b.targetX=p.x*.65+mate.x*.35
  b.targetZ=p.z*.65+mate.z*.35
  b.yaw=heading(b,{x:b.targetX,z:b.targetZ})
  return true
}

function updateBoss(state: Battle, b: Boss, dt: number, first:BattleInput, second?:BattleInput) {
  if(b.action==='escape') {
    advance(b,dt)
    return
  }
  const { player, partner } = state
  if (partner && b.action === 'chase' && (!partner.hp || !player.hp)) {
    if(b.toyol && b.targetSeat!==(player.hp?0:1)) forgetTarget(b)
    b.targetSeat = player.hp ? 0 : 1
  }
  const p = b.targetSeat === 1 && partner ? partner : player
  const input=p===partner && second ? second : first
  watchDodge(b,p)
  watchOrbit(b,p,input,dt)
  const orbiting=b.attacks>=2 && Math.abs(b.toyol?.orbit??0)>=.5
  b.blinkCd=cooldown(b.blinkCd,dt)
  const backing=watchRetreat(b,p,input,dt)
  const distant=distance(b,p)>RULES.blinkGap
  // 追不上持续拉开距离的玩家时插入闪现。失衡或偷到能量逃跑时不会攒偷袭。
  if (b.action==='stunned' || b.action==='flee' || !b.attacks) b.separation=0
  else if(distant && (p.job!=='pendekar'||input.x||input.z)) b.separation=Math.min(RULES.separationTime,b.separation+dt)
  else b.separation=cooldown(b.separation,dt*2)
  const previous = b.progress
  if (b.slow && (b.action==='chase' || b.action==='flee' || (b.action==='pounce' && !b.skill))) dt *= .55
  advance(b, dt)
  if (updateArea(state, b, p, previous)) return
  if (p.action === 'dodge') b.dodged = true
  switch (b.action) {
    case 'chase': {
      b.yaw = heading(b, p)
      // 接受助战后只插入一次起手，不抢断正在执行的招式，也不推进模型已排好的连招。
      const joint=state.pursuit?.joint
      let opener:'pounce'|'claws'|'slam'|undefined
      if(joint && !joint.opened) {
        if(joint.plan==='cutoff')opener=distance(b,p)<=3.55 ? 'claws' : 'slam'
        else if(!state[orbKey(state,b)])opener='pounce'
      }
      const ambush=opener ? undefined : nextAmbush(b)
      if(!opener && !ambush && (tryPair(state,b,p) || tryReadDefense(state,b,p) || tryGuard(state,b)))break
      const intercept=ambush && ambushMoves[ambush.step]
      const press=!opener && toyolPressing(b) && distance(b,p)<=RULES.attackRange
      const cutoff=distant && backing && !ambush
      const separated=distant && b.separation>=RULES.separationTime
      if(intercept==='blink' || (!b.blinkCd && (cutoff || press || separated))) {
        windArea(state,b,p,'blink')
        // 持续后退时抢占身后的退路。点亮眼纹后仍可侧移或反向避开。
        const opening=ambush && intercept==='blink'
        const at=press || opening && ambush.reason==='retreat' ? {x:p.x,z:p.z} :
          orbiting ? orbitTarget(b,p,b.duration) : anticipate(b,p,input,b.duration)
        if(cutoff) {
          const m=toyolMemory(b)
          m.response='retreat'
          m.intercepts++
          delete m.backing
        } else if(opening) {
          ambush.step++
          if(ambush.reason==='retreat') move(at,b.yaw,Math.min(5.5,4.2*b.duration))
        }
        b.targetX=at.x
        b.targetZ=at.z
        b.yaw=heading(b,at)
        b.blinkCd=6.5
        b.separation=0
        break
      }
      const moves = !state.twin || !state.partner || state.alley ? soloMoves : b === state.twin ? violetMoves : goldMoves
      const planned = !opener && !ambush && b.attacks>=2 && b.plan ? bossTactics[1][b.plan.choice].moves[b.plan.step] : undefined
      const skill = opener ?? (b.attacks < 2 ? 'pounce' : intercept ?? planned ?? moves[(b.attacks - 2) % moves.length])
      const reach = skill === 'slam' ? 8 : skill === 'claws' ? 3.55 : skill === 'curse' ? 5.7 : 4.4
      // 先后撤再起阵，剑客可追进内圈或往外退。贴墙时不反复尝试后撤。
      if (skill === 'curse' && b.progress < .34 && distance(b, p) < 3.6) {
        move(b, b.yaw + Math.PI, 7.8 * dt)
        break
      }
      if (distance(b, p) > reach) {
        const speed=b.enraged ? 6.3 : toyolEmpowered(b) ? 5.4 :
          b.attacks===0 ? 3.25 : b.attacks===1 ? 4.6 : 4.8
        move(b, b.yaw, speed*dt)
        if (b.progress === 1) b.progress = 0
        break
      }
      if(ambush) ambush.step++
      if(opener && joint)joint.opened=true
      beginAttack(b,planned)
      if (skill !== 'pounce') {
        windArea(state, b, p, skill)
        if(skill==='slam' && orbiting) {
          const at=orbitTarget(b,p,timeToImpact(b))
          b.targetX=at.x
          b.targetZ=at.z
          b.yaw=heading(b,at)
        }
        break
      }
      // 蓄力起点即锁定整条扑击路线，玩家侧移后绝不重定向。
      observeWindup(b,p)
      b.dodged = p.action === 'dodge'
      b.stealing = (opener==='pounce' || b.attacks > 1) && !state[orbKey(state, b)]
      const delay = b === state.twin && b.attacks === 1 ? RULES.twinDelay : 0
      const windup=b.attacks===1 ? RULES.firstWindup : b.enraged ? .72 :
        b.attacks>2 && toyolEmpowered(b) ? .94 : RULES.windupTime
      const duration=b.attacks<=2 && !state.pursuit?.assistUntil ? windup+delay : spacedWindup(state,b,windup)
      const lead=ambush?.reason==='retreat' && !orbiting
      const target=orbiting ? orbitTarget(b,p,duration+.18) :
        b.attacks>1 && !lead ? anticipate(b,p,input,duration+.18) : {x:p.x,z:p.z}
      if(lead)move(target,b.yaw,Math.min(5.5,4.8*duration))
      if(distance(target,p)>.5) {
        b.predicted=true
        b.yaw=heading(b,target)
      }
      move(target, b.yaw, 1.25)
      b.targetX = target.x
      b.targetZ = target.z
      pose(b, 'windup', duration)
      break
    }
    case 'guard': {
      const m=b.toyol
      if(m?.guardResult==='block') {
        m.response='riposte'
        // 反击保留架势的朝向。命中扇区与预警一致，亮起后可以离开。
        const facing=b.yaw
        windArea(state,b,p,'claws',.85)
        b.yaw=facing
      } else if(m?.guardResult==='flank' || b.progress===1) pose(b,'recover',RULES.guardRecovery)
      if(m?.guardResult)delete m.guardResult
      break
    }
    case 'windup':
      if (b.progress === 1) pose(b, 'pounce', RULES.pounceTime)
      break
    case 'pounce': {
      const fraction = (b.progress - previous) / (1 - previous)
      const dx=(b.targetX-b.x)*fraction, dz=(b.targetZ-b.z)*fraction
      const trap=firstNet(state,b,b.x+dx,b.z+dz)
      b.x += dx*Math.min(1,trap.at)
      b.z += dz*Math.min(1,trap.at)
      if(trap.net) {
        snare(state,b,trap.net)
        break
      }
      const victim = contact(state, b, RULES.pounceWidth / 2)
      if (victim) {
        const hp=p.hp
        const blocked=victim===p && p.action==='guard'
        collide(state, victim, b)
        observeResult(b,p,victim!==p ? 'intercepted' : blocked ? 'guard' : p.hp<hp ? 'damage' : 'absorbed')
      } else if (b.progress === 1) {
        observeResult(b,p,'miss')
        emit(state, p, b.dodged ? { type: 'evade', target: 'player' } : { type: 'miss', target: 'boss' }, b)
        b.stealing = false
        pose(b, 'recover', RULES.missRecovery)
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
        resumeChase(state, b)
      }
      break
    }
    case 'recover':
    case 'stunned':
      if (b.progress === 1) {
        if (b.action === 'stunned') b.stagger = 0
        resumeChase(state, b)
      }
      break
  }
}

// 双人相撞时均分位移。后方是场地边线时，由另一方承担推不开的剩余距离。
function separate(a: Point, b: Point, split = false) {
  const overlap = RULES.playerSpacing - distance(a, b)
  if (overlap <= 0) return false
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
  return overlap > 1e-6
}

function blocksPlayer(state:Battle,b:Boss) {
  // 分身不能通过碰撞暴露真身，悬空投影和发光龙鳞也不阻挡玩家。
  const airborne=state.grove?.phase==='chant' || !!state.stilts?.cast || dragonHidden(state) || state.lake?.move==='doom' || state.lake?.move==='coil'
  return !airborne && b.hp && (state.lake || b.action !== 'pounce' || (isAreaSkill(b.skill) && b.skill !== 'slam'))
}

// 只推进本人的显示副本。碰到其他实体时不移动对方，也不执行战斗结算。
export function previewMovement(state:Battle,p:Player,input:Point,dodge:boolean,dt:number) {
  const b=p.targetBoss===1 && state.twin ? state.twin : state.boss
  const moving=!!(input.x || input.z)
  const yaw=Math.atan2(input.x,input.z)
  if(dodge && !p.dodgeCd && p.action!=='dodge') {
    p.yaw=moving ? yaw : heading(p,dragonHidden(state)?mirrorTarget(state,p):b)+Math.PI/2
    pose(p,'dodge',RULES.dodgeTime)
    p.dodgeCd=RULES.dodgeCd
  }
  if(p.action==='dodge') {
    const before=p.progress
    const step=Math.min(dt,(1-before)*p.duration)
    advance(p,step)
    move(p,p.yaw,RULES.dodgeDistance*(p.progress-before))
    if(p.progress<1 || dt<=step)return
    dt-=step
    pose(p,'idle')
  }
  if(p.action!=='attack') {
    p.action=moving?'run':'idle'
    if(moving)p.yaw=yaw
  }
  if(!moving || !dt)return
  walk(state,p,b,input,dt)
  const stopAt=(other:Point)=>{
    const overlap=RULES.playerSpacing-distance(p,other)
    if(overlap>0)move(p,heading(other,p),overlap)
  }
  if(blocksPlayer(state,state.boss))stopAt(state.boss)
  if(state.twin && blocksPlayer(state,state.twin))stopAt(state.twin)
  if(state.partner?.hp)stopAt(state.partner)
}

function resolvePositions(state: Battle, enemies: Boss[]) {
  const { player, partner } = state
  // 四人挤在一起时，推开一对可能又撞上另一对；只在有重叠时继续修正。
  const solid = enemies.filter(b => blocksPlayer(state,b))
  for (let pass = 0; pass < (state.twin ? 6 : 1); pass++) {
    let moved = false
    for (let i = 0; i < solid.length; i++) {
      const b = solid[i]
      for (let j = 0; j < i; j++) if (separate(b, solid[j], true)) moved = true
      if (player.hp && player.action !== 'dodge' && separate(player, b)) moved = true
      if (partner?.hp && partner.action !== 'dodge' && separate(partner, b)) moved = true
    }
    if (player.hp && partner?.hp && separate(player, partner, true)) moved = true
    if (!moved) break
  }
}

function pickup(state: Battle, b: Boss, pet?:Player) {
  const { player, partner } = state
  const key = orbKey(state, b)
  const orb = state[key]
  if (!orb || state.time < orb.readyAt) return
  // 队友可代捡，能量仍归失主。失主已倒下时则交给生还者。
  const collector = player.hp && distance(player, orb) < 1.5 ? player :
    partner?.hp && distance(partner, orb) < 1.5 ? partner : pet
  if (!collector) return
  const owner = orb.seat === 1 ? partner : player
  const p = owner?.hp ? owner : collector
  const amount = Math.min(orb.amount, p.maxEnergy - p.energy)
  p.energy += amount
  state[key] = null
  emit(state, p, { type: 'pickup', target: 'player', amount }, b)
}

// 每只灵宠只追自己的球。玩家和队友手动拾取优先，回收在同一模拟中只结算一次。
function fetchOrb(state:Battle,p:Player,dt:number) {
  if(!p.hp || p.petLife?.action!=='follow'){ delete p.petTarget; return }
  const seat=p===state.player ? 0 : 1
  let target=p.petTarget
  if(target && !state[target.key]) delete p.petTarget
  if(!p.petTarget) {
    for(const key of ['orb','twinOrb'] as const) {
      const orb=state[key]
      if(orb && (orb.seat??0)===seat && state.time>=orb.readyAt && distance(p,orb)<=3.2) {
        p.petTarget={key,x:orb.x,z:orb.z,progress:0}
        break
      }
    }
  }
  target=p.petTarget
  if(!target) return
  target.progress+=dt/.55
  if(target.progress>=1-1e-9) {
    pickup(state,target.key==='orb'?state.boss:state.twin!,p)
    delete p.petTarget
  }
}

const petWorld={radius:ARENA_RADIUS,ropeX:ALLEY.ropeX,ropeZ:ALLEY.ropeZ,inSkillArea,timeToImpact,emit}

function step(state: Battle, first: BattleInput, second: BattleInput | undefined, dt: number) {
  state.events.length = 0
  if (state.status !== 'playing') return
  state.time += dt
  const { player, partner } = state
  if(state.pursuit?.assistUntil && state.time+1e-9>=state.pursuit.assistUntil)withdraw(state)
  if(state.aid?.guest && state.time+1e-9>=state.aid.guest.until)dismissAid(state)
  const enemies = bosses(state)
  advanceAbilityTimers(state,dt,enemies)
  if(second && covering(state))second=defendOnly(second)
  if (state.alley) updateSand(state, first, second, dt)
  if (state.stilts) updateLamp(state,first,second,dt)
  if(state.lake?.phase==='finish') {
    for(const seat of [0,1] as const) {
      const p=seat===0?player:partner
      if(!(seat===0?first:second)?.interact || !p || !canLakeInteract(state,p))continue
      state.lake.ready[seat]=true
      emit(state,p,{type:'resonate',target:'boss'},state.boss)
    }
    tryLakeFinish(state)
    if(state.status!=='playing')return
  }
  // 先读取双方操作并扣费，再依次结算命中，避免同帧破阵奖励改变另一人的施法条件。
  if (player.hp) preparePlayer(state, player, first, dt)
  if (partner?.hp && second) preparePlayer(state, partner, second, dt)
  const x=player.x,z=player.z
  if (player.hp) updatePlayer(state, player, first, dt)
  if (partner?.hp && second && state.status === 'playing') updatePlayer(state, partner, second, dt)
  if (state.status !== 'playing') return
  stepPetLife(state,enemies,dt,petWorld)
  resolveAbilities(state,enemies,abilityEffects)
  if (state.status!=='playing') return
  // 记下玩家自己的动作，避免同帧受击覆盖已命中的踏影，或把首领推挤算作走位。
  const action=player.action
  const travel=state.teamwork || state.movement ? Math.hypot(x-player.x,z-player.z) : 0
  if(state.movement)observeMovement(state,travel,dt)
  if(state.grove || state.ridge) {
    const before=state.boss.progress
    advance(state.boss,dt)
    if(state.grove)updateGrove(state,applyBossHit)
    else updateRidge(state,before,ridgeEffects)
  }
  else if (state.lake) {
    updateDragon(state,dt)
    // 一人倒地后按幸存者重新判定，先结清同一招对双方的伤害，防止团灭被误判胜利。
    if(!player.hp || !partner?.hp)tryLakeFinish(state)
  }
  else if (state.stilts) updatePenanggal(state,dt,first,second)
  else if (state.shades.length) updateShades(state)
  else for (const b of enemies) {
    if(!b.hp || state.status!=='playing')continue
    if(isMinyak(state,b))updateOilGhost(state,b,dt,first,second)
    else updateBoss(state, b, dt, first, second)
  }
  if (state.status !== 'playing') return

  resolvePositions(state, enemies)
  if(state.ridge)for(const p of [player,partner])if(p?.hp)clearPillars(p,.38)
  for (const b of enemies) pickup(state, b)
  if(state.orb || state.twinOrb || player.petTarget || partner?.petTarget) {
    fetchOrb(state,player,dt)
    if(partner) fetchOrb(state,partner,dt)
  }
  stepPet(state,player,enemies,dt,petEffects)
  if(partner && state.status==='playing') stepPet(state,partner,enemies,dt,petEffects)
  if(state.status!=='playing') return
  if(state.aid) {
    updateAid(state,applyAidHit)
    if(state.status!=='playing')return
  }
  if(state.pursuit && !state.alley) {
    updatePursuit(state,reinforcement)
    if(state.pursuit.escaped) {
      endBattle(state,'escaped')
      return
    }
  }
  if (state.twin) {
    if (player.hp) aim(state, player)
    if (partner?.hp) aim(state, partner)
  }
  if(state.teamwork) {
    // 等首领和援军结算完本步，才能看到格挡成功、藤网截停等防守事件。
    leadTeam(state,(action==='run' || action==='attack') && travel>dt*.5,action)
    rally(state)
  }
}

export function stepBattle(state: Battle, input: BattleInput, dt: number): void {
  step(state, input, undefined, dt)
}

export function stepDuoBattle(state: Battle, inputs: [BattleInput, BattleInput], dt: number): void {
  step(state, inputs[0], inputs[1], dt)
}

// 伙伴和真人走同一条输入路径。决策仅读当前场上的位置、预警、技能与机关状态。
export function allyInput(state: Battle, seat: Seat, tactic?:AllyTactic): BattleInput {
  const { boss: b, alley } = state
  const p = seat === 0 ? state.player : state.partner
  const keys: BattleInput = { x: 0, z: 0, attack: false, dodge: false, counter: false, dash: false }
  if (!p?.hp || state.status !== 'playing') return keys
  if(state.grove || state.ridge)return wildAlly(state,seat,p,keys)
  const aidCast=state.aid?.guest?.cast
  const task=assistTask(state,seat)
  // 机关在伤害前结算。能打断本次追击时先救两个人，不能打断时照常自保。
  if(task?.ready) {
    if(state.stilts)return stiltAlly(state,seat,p,keys,tactic,task)
    if(tactic?.choice===0)tactic.active=true
    keys.interact=true
    return keys
  }
  if(aidCast && !aidCast.resolved && aidCast.hitAt-state.time<.24 &&
      !p.dodgeCd && inAidArea(state,p) && !boundByThread(state,p)) {
    keys.dodge=true
    return keys
  }
  const rescue=supportInput(state,seat,tactic)
  if(rescue)return rescue
  // 短暂跟进搭档，不把临场配合算成一次模型采纳，也不改写原有指令。
  if(tactic?.choice!==1 && focusOpening(state,seat))
    tactic={choice:1,source:'local',active:false,until:state.time}
  if(state.lake)return lakeAlly(state,seat,p,keys,tactic)
  if(state.stilts)return stiltAlly(state,seat,p,keys,tactic,task)
  if (!alley) return marketAlly(state,seat,p,keys,tactic)
  const walk = (x: number, z: number) => {
    const scale = Math.max(1, Math.hypot(x-p.x,z-p.z))
    keys.x = (x-p.x)/scale
    keys.z = (z-p.z)/scale
    return keys
  }
  const mate = seat === 0 ? state.partner : state.player
  const {x:ropeX}=nearestRope(p)
  // 领队在绳边时留到最后 0.3 秒再补拉。援军追击的紧急分工已在上方处理。
  const leaveRope=state.teamwork && seat===1 && canPullSand(state,state.player) &&
    b.action==='windup' && timeToImpact(b)>.3
  // 远程伙伴先守绳，等搭档打出第一招后一起进攻，避免只拉一次绳就由 AI 包办战斗。
  if (!state.aid?.guest && p.job!=='pendekar' && !state.twin?.hp && b.hp===b.maxHp && mate?.hp && !mate.combo && !mate.dashCd && !mate.counterCd) {
    if (!leaveRope && b.action==='windup' && !isAreaSkill(b.skill) && b.progress>=.4 && canPullSand(state,p) &&
        crossing(b,b.targetX,b.targetZ,center,ALLEY.sandRadius)<=1) keys.interact=true
    return walk(ropeX,ALLEY.ropeZ)
  }
  const kit = KITS[p.job]
  const qReady = !p.counterCd && p.energy >= kit.qCost
  const eReady = !p.dashCd && p.energy >= kit.eCost
  const petNeedsMist = p.job==='healer' && qReady && [p,mate].some(owner=>
    owner?.hp && owner.petLife?.hp && owner.petLife.hp<=PET_LIFE.low && distance(p,owner.petLife)<=4.6)
  const commit = (choice:AllyTactic['choice']) => {
    if (tactic?.choice===choice) tactic.active=true
    return keys
  }
  // 追击战中优先躲避小鬼的落点。油鬼仔倒地后停止守绳，改为追打最后的目标。
  const ghost=state.twin
  if(ghost?.hp) {
    const impact=timeToImpact(ghost)
    const threatened=isAreaSkill(ghost.skill) ? inSkillArea(ghost,p) :
      crossing(ghost,ghost.targetX,ghost.targetZ,p,RULES.pounceWidth/2)<=1
    if(impact>0 && impact<.26 && threatened) {
      if(p.job==='pendekar' && qReady)keys.counter=true
      else if(!p.dodgeCd) {
        keys.dodge=true
        keys.x=Math.cos(ghost.yaw)
        keys.z=-Math.sin(ghost.yaw)
      }
      if(keys.counter || keys.dodge)return keys
    }
    const gap=distance(p,ghost)
    if(!b.hp || (b.action!=='windup' && b.action!=='pounce' && gap<distance(p,b))) {
      if(p.job==='healer' && qReady && (petNeedsMist || p.hp<=78 ||
          (mate?.hp && mate.hp<=82 && distance(mate,p)<=4.6)))keys.counter=true
      else if(gap<=kit.range)keys.attack=true
      else if(eReady && p.job==='pendekar' && gap<7)keys.dash=true
      if(gap>kit.range-.7)walk(ghost.x,ghost.z)
      return commit(keys.counter ? 2 : 1)
    }
  }
  // 第二道血咒亮起时先让一人回绳边。主将即将撞来、脚下有旋刃或油浪时先按原有规则躲招。
  if(task?.kind==='rope' && !task.danger && !nearRope(p) && b.action!=='stunned') {
    const area=isAreaSkill(b.skill)
    const threatened=b.action==='pounce' || (b.action==='windup' && (area
      ? inSkillArea(b,p)
      : crossing(b,b.targetX,b.targetZ,p,ALLEY.slideWidth/2)<=1 && b.progress>=ALLEY.lockAt))
    if(!threatened) {
      commit(0)
      return walk(ropeX,ALLEY.ropeZ)
    }
  }
  const closeIn = () => {
    const gap = distance(p,b)
    const focus = tactic?.choice===1 && !!mate?.hp
    if (focus) commit(1)
    if (p.job !== 'pendekar') {
      const opening = b.action==='stunned' || b.action==='recover'
      const partnerGap = mate?.hp ? distance(p,mate) : Infinity
      if (p.job==='healer') {
        if (petNeedsMist || qReady && (p.hp<=78 || (mate?.hp && mate.hp<=82 && partnerGap<=4.6))) keys.counter=true
        else if (eReady && !opening && !p.shield && (partnerGap<=7.5 || !mate?.hp)) keys.dash=true
        else if (mate?.hp && partnerGap>4 && (mate.hp<=82 || gap>kit.range)) return walk(mate.x,mate.z)
      } else if (p.job==='bomoh') {
        if (eReady && (opening || b.slow>0 || (b.action==='windup' && timeToImpact(b)>1))) keys.dash=true
        else if (qReady && !opening && !b.slow) keys.counter=true
      } else if(eReady && !b.mark) keys.dash=true
      if (gap>kit.range-.8) walk(b.x,b.z)
      if (gap<=kit.range && (focus || opening || b.mark || b.slow || mate?.action==='attack') &&
          !keys.dash && !keys.counter) keys.attack=true
      return keys
    }
    if (gap > 1.6) walk(b.x,b.z)
    if (gap <= RULES.attackRange) keys.attack = true
    else if ((b.action === 'stunned' || focus && b.action==='recover') && gap <= 7 && eReady) keys.dash = true
    return keys
  }
  // 支援先靠到能施法的位置。旋刃、油浪与已经锁定的滑行总是先走原来的避险逻辑。
  if (tactic?.choice===2 && mate?.hp && (b.action==='chase' || b.action==='stunned' || b.action==='recover')) {
    const gap=distance(p,mate)
    if (petNeedsMist || p.job==='healer' && mate.hp<=82 && qReady && gap<=4.6) {
      keys.counter=true
      return commit(2)
    }
    if (p.job==='healer' && !mate.shield && eReady && gap<=7.5) {
      keys.dash=true
      return commit(2)
    }
    if (gap>4.2) {
      commit(2)
      return walk(mate.x,mate.z)
    }
    if (b.action==='chase' && b.targetSeat!==seat && qReady && p.job!=='healer') {
      if (p.job==='bomoh' && !b.slow && distance(p,b)<=RULES.castRange) keys.counter=true
      else if (p.job!=='bomoh') {
        const yaw=heading(mate,b)
        commit(2)
        return walk(mate.x+2*Math.sin(yaw),mate.z+2*Math.cos(yaw))
      }
      if(keys.counter)return commit(2)
    }
  }
  if (b.action === 'stunned' || b.action === 'recover') return closeIn()

  // 油浪与旋刃不会撞沙。优先走出危险区，靠墙或被队友挡住时才消耗技能。
  if (b.skill === 'spin' || b.skill === 'jets') {
    if (b.action === 'pounce') return closeIn()
    if (p.job!=='pendekar' && b.progress < .62) return keys
    if (!inSkillArea(b, p)) return p.job==='pendekar' ? keys : closeIn()
    const outward = heading(b, p)
    const sideways = Math.cos(b.yaw)*(p.x-b.x) - Math.sin(b.yaw)*(p.z-b.z)
    const side = sideways < 0 ? -1 : 1
    const direction = b.skill === 'spin' ? outward : b.yaw + side*Math.PI/2
    // 从当前点向外找最近的安全位置。两条油浪之间和场边都可以落脚。
    for (const reach of [.6, 1.15, 2, 3.2, 4.5]) {
      for (const turn of [0, Math.PI, Math.PI/3, -Math.PI/3, 2*Math.PI/3, -2*Math.PI/3]) {
        const dest = {x:p.x, z:p.z}
        move(dest, direction+turn, reach)
        if (!inSkillArea(b, dest)) {
          if (b.duration * (1-b.progress) < .19 && !p.dodgeCd) keys.dodge = true
          return walk(dest.x, dest.z)
        }
      }
    }
    if (b.duration * (1-b.progress) < .32) {
      if(p.job==='pendekar') keys.counter = true
      else keys.dodge = true
    }
    return keys
  }

  // 独自作战时优先追击，不再守绳等待队友引敌。起滑后仍可拦截，范围招照常走位。
  if (!mate?.hp && b.action!=='pounce') return closeIn()
  const targeted = b.targetSeat === seat
  const warning = b.action === 'windup' || b.action === 'pounce'
  const locked = b.action === 'pounce' || (b.action === 'windup' && (b.skill === 'return' || b.progress >= ALLEY.lockAt))
  const sandAt = crossing(b,b.targetX,b.targetZ,center,ALLEY.sandRadius)
  const contactAt = crossing(b,b.targetX,b.targetZ,p,ALLEY.slideWidth/2)

  // 给真人留出先拉绳的机会。滑行路线偏离沙地时，先把目标引到另一侧。
  if (!leaveRope && warning && sandAt <= 1 && canPullSand(state,p) && (locked || b.progress > .34)) {
    keys.interact = true
    return commit(0)
  }
  if (p.job==='ranger' && qReady && b.action==='windup' && contactAt<=1 && !sandProtects(state,p)) {
    keys.counter=true
    return commit(2)
  }
  if (p.job==='healer' && eReady && !p.shield && b.action==='windup' && !sandProtects(state,p)) {
    keys.dash=true
    return commit(2)
  }
  if (locked && contactAt <= 1 && !(alley.sand && sandAt <= contactAt)) {
    if (b.skill === 'return' && b.action === 'windup') {
      const right = Math.cos(b.yaw)*(p.x-b.x) - Math.sin(b.yaw)*(p.z-b.z) >= 0 ? 1 : -1
      return walk(p.x + right*Math.cos(b.yaw)*2, p.z - right*Math.sin(b.yaw)*2)
    }
    // 剑客在起滑后 100 毫秒试图格挡。远程伙伴需要更多时间看清方向后闪避。
    if (b.action !== 'pounce' || b.progress*b.duration < (p.job==='pendekar' ? .1 : .24)) return keys
    if (p.job==='pendekar' && qReady) {
      keys.counter = true
      return commit(2)
    }
    if (!p.dodgeCd) {
      keys.dodge = true
      keys.x = Math.cos(b.yaw)
      keys.z = -Math.sin(b.yaw)
    }
    return keys
  }
  // 被追踪时，若绳索也在沙地对面且锁线前赶得及，就自己过去拉绳。
  const canReach = warning && !locked && sandAt<=1 && !alley.cooldown &&
    crossing(b,ropeX,ALLEY.ropeZ,center,ALLEY.sandRadius)<=1 &&
    Math.hypot(p.x-ropeX,p.z-ALLEY.ropeZ) <= ALLEY.reach + RULES.speed*(inOil(state,p)?ALLEY.oilSpeed:1)*b.duration*(ALLEY.lockAt-b.progress)
  const canWaitAtRope = !targeted || canReach || (nearRope(p) && (!warning || sandAt <= 1))
  if (tactic?.choice===0 && !alley.sand && alley.cooldown<=3.5 && canWaitAtRope) {
    commit(0)
    return walk(ropeX,ALLEY.ropeZ)
  }
  if (tactic?.choice===1 && !warning && mate?.hp && (mate.action==='attack' || mate.action==='dash')) return closeIn()
  if (!alley.sand && alley.cooldown <= 1.5 && canWaitAtRope) {
    return walk(ropeX,ALLEY.ropeZ)
  }
  if (targeted && !locked && (alley.sand || alley.cooldown < .8)) {
    commit(0)
    const scale = -2.6 / Math.max(1, distance(b,center))
    return walk(b.x*scale,b.z*scale)
  }
  if (alley.sand && warning && sandAt <= 1) return keys
  return closeIn()
}
