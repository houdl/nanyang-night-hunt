import assert from 'node:assert/strict'
import test from 'node:test'
import {
  ALLEY, ARENA_RADIUS, RULES, allyInput, canPullSand, createAlleyBattle,
  createDuoBattle, nearRope, sandProtects, stepDuoBattle,
} from '../src/game/combat.ts'

const idle = { x: 0, z: 0, attack: false, dash: false, dodge: false, counter: false }
const pull = { interact: true }
const tick = (s, a, b) => stepDuoBattle(s, [{ ...idle, ...a }, { ...idle, ...b }], 1/60)
const event = (s, type) => s.events.find(e => e.type === type)
const endpoint = b => [b.targetX, b.targetZ]

function until(s, done, a, b) {
  for (let i=0; i<60*10; i++) {
    tick(s, a, b)
    if (done()) return
  }
  assert.fail('未进入预期状态，当前动作 ' + s.boss.action)
}

test('只有滑行先撞沙且沙地来得及生效时才提示原地等待', () => {
  const s = createAlleyBattle()
  tick(s,pull)
  until(s, () => s.boss.action==='windup' && s.boss.progress>.6)
  assert.equal(sandProtects(s,s.player), true)
  assert.equal(sandProtects(s,{...s.player, x:0,z:-2.5}), false)
  s.alley.sand = .1
  assert.equal(sandProtects(s,s.player), false)
})

test('第二关没有幻影或窃能，两侧绳索可在出生点操作，第一关忽略交互', () => {
  const market = createDuoBattle()
  tick(market, pull, pull)
  assert.equal(market.alley, undefined)
  assert.equal(canPullSand(market, market.player), false)
  assert.equal(market.shades.length, 3)
  for (const seat of [0,1]) {
    const s = createAlleyBattle()
    assert.deepEqual(s.shades, [])
    assert.equal(s.boss.maxHp, ALLEY.bossHp)
    assert.ok(canPullSand(s,s.player) && canPullSand(s,s.partner))
    tick(s, seat ? idle : pull, seat ? pull : idle)
    assert.equal(s.alley.sand, ALLEY.sandTime)
    assert.equal(s.alley.cooldown, ALLEY.cooldown)
    assert.equal(s.alley.ropeX, (seat ? 1 : -1)*ALLEY.ropeX)
    assert.deepEqual(event(s,'sand'), {
      type:'sand', target:'player', seat, x:s.alley.ropeX, z:ALLEY.ropeZ,
    })
    until(s, () => event(s,'slip'))
    const slip = event(s,'slip')
    assert.equal(s.boss.action, 'stunned')
    assert.equal(s.boss.duration, ALLEY.slipTime)
    assert.equal(s.boss.stagger, s.boss.maxStagger)
    assert.ok(Math.abs(Math.hypot(slip.x,slip.z)-ALLEY.sandRadius)<1e-6)
    assert.equal(s.alley.sand, 0)
    assert.equal(s.player.hp, 100)
    assert.equal(s.partner.hp, 100)
    tick(s,pull,pull)
    assert.ok(!event(s,'sand') && !event(s,'slip'))
    until(s, () => s.boss.action==='chase')
    assert.equal(s.boss.stagger, 0)
    assert.equal(s.boss.targetSeat, 1)
    until(s, () => s.boss.attacks===2)
    assert.equal(s.boss.stealing,false)
  }
})

test('同帧拉两根绳只生效一次，超出范围和倒地不能铺沙，未撞沙也按时消散、补给', () => {
  const s = createAlleyBattle()
  const {player:p,partner:q,alley} = s
  assert.equal(nearRope({x:0,z:ALLEY.ropeZ}),false)
  p.x = -ALLEY.ropeX-ALLEY.reach-.1
  q.hp = 0
  assert.ok(!canPullSand(s,q))
  tick(s,pull,pull)
  assert.equal(alley.cooldown,0)
  p.x = -ALLEY.ropeX
  q.hp = 100
  tick(s,pull,pull)
  assert.equal(s.events.filter(e=>e.type==='sand').length,1)
  // 把滑行引到沙圈左侧。
  until(s, () => s.boss.action==='pounce', {x:-1,z:-1})
  until(s, () => s.boss.action==='recover')
  assert.ok(alley.sand>0)
  until(s, () => !alley.sand)
  assert.ok(alley.cooldown>0)
  tick(s,idle,pull)
  assert.ok(!event(s,'sand'))
  until(s, () => !alley.cooldown)
  q.x = ALLEY.ropeX
  q.z = ALLEY.ropeZ
  until(s, () => event(s,'sand'),idle,pull)
  assert.equal(event(s,'sand').seat,1)
})

test('蓄力初段跟踪移动，锁定后不再转向，侧移可无伤躲过整段滑行', () => {
  const s = createAlleyBattle()
  const b=s.boss
  until(s, () => b.action==='windup')
  const initial=endpoint(b)
  until(s, () => b.progress>=ALLEY.lockAt, {x:-1})
  const locked=endpoint(b)
  assert.notDeepEqual(locked,initial)
  assert.ok(Math.hypot(...locked)<=ARENA_RADIUS+1e-8)
  until(s, () => b.action==='pounce', {x:1})
  assert.deepEqual(endpoint(b),locked)
  until(s, () => event(s,'miss'))
  assert.deepEqual([b.x,b.z],locked)
  assert.equal(s.player.hp,100)
  assert.equal(b.action,'recover')
})

test('同一轮高速滑行可穿过两名剑客，每人只受击一次，队友回锋可截停', () => {
  for (const guard of [true,false]) {
    const s=createAlleyBattle()
    Object.assign(s.player, {x:0,z:4})
    Object.assign(s.partner,{x:0,z:1})
    until(s, () => s.boss.action==='pounce')
    if (guard) tick(s,idle,{counter:true})
    until(s, () => s.boss.action==='recover')
    if (guard) {
      assert.equal(event(s,'guard').seat,1)
      until(s, () => event(s,'hit'))
      assert.equal(event(s,'hit').target,'boss')
      assert.equal(event(s,'hit').amount,33)
    }
    assert.equal(s.player.hp,guard ? 100 : 100-ALLEY.damage)
    assert.equal(s.partner.hp,s.player.hp)
    assert.equal(s.orb,null)
  }
})

test('油膜降低伤害与失衡，铺沙打滑后踏影能在弱点期命中', () => {
  const direct=createAlleyBattle()
  until(direct, () => direct.boss.action==='windup')
  tick(direct,{dash:true})
  until(direct, () => event(direct,'hit'))
  assert.equal(event(direct,'hit').target,'boss')
  assert.equal(event(direct,'hit').amount,Math.round(24*ALLEY.oilDamage))
  assert.equal(direct.boss.stagger,Math.round(38*ALLEY.oilStagger))

  const s=createAlleyBattle()
  tick(s,pull)
  until(s, () => event(s,'slip'))
  tick(s,{dash:true})
  until(s, () => event(s,'hit'))
  assert.equal(event(s,'hit').amount,Math.round(24*RULES.weaknessBonus))
  assert.equal(s.boss.action,'stunned')
})

test('AI 可代管任一席位，按预警铺沙，也会把偏离沙地的预警引回中心', () => {
  for (const seat of [0,1]) {
    const s=createAlleyBattle()
    const before=structuredClone(s)
    allyInput(s,seat)
    assert.deepEqual(s,before)
    for (let i=0; i<120 && !event(s,'sand'); i++) {
      const input=allyInput(s,seat)
      assert.ok(Math.hypot(input.x,input.z)<=1+1e-8)
      tick(s,seat ? idle : input,seat ? input : idle)
    }
    assert.equal(event(s,'sand').seat,seat)
    until(s, () => event(s,'slip'))
    const player=seat ? s.partner : s.player
    player.hp=0
    assert.deepEqual(allyInput(s,seat),idle)
  }

  const s=createAlleyBattle()
  Object.assign(s.partner,{x:3.8,z:-1})
  s.boss.targetSeat=1
  tick(s,pull)
  until(s, () => s.boss.action==='windup')
  const initial=endpoint(s.boss)
  for(let i=0; i<180 && !event(s,'slip'); i++) tick(s,idle,allyInput(s,1))
  assert.notDeepEqual(endpoint(s.boss),initial)
  assert.equal(event(s,'slip').seat,1)
})

test('按 F 铺沙、打滑后 E 接 J 和 Q 可与伙伴胜利，原地只按 J 无法靠伙伴通关', () => {
  for(const active of [true,false]) {
    const s=createAlleyBattle()
    const {boss:b,player:p}=s
    const events=[]
    for(let i=0;i<60*75 && s.status==='playing';i++) {
      const input={
        interact:i===0, attack:true,
        dash:active && b.action==='stunned' && !p.dashCd,
        counter:active && b.action==='windup' && b.progress>.8 && !p.counterCd,
      }
      tick(s,input,allyInput(s,1))
      events.push(...s.events)
    }
    assert.equal(s.status,active?'won':'lost')
    assert.ok(events.some(e=>e.type==='sand' && e.seat===1))
    assert.ok(events.filter(e=>e.type==='slip').length>1)
    assert.equal(events.filter(e=>e.type===s.status).length,1)
    assert.equal(events.some(e=>e.type==='steal' || e.type==='shatter'),false)
    const final=s.time
    tick(s,pull,pull)
    assert.equal(s.time,final)
    assert.deepEqual(s.events,[])
  }
})
