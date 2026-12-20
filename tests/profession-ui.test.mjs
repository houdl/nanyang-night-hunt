import test from 'node:test'
import assert from 'node:assert/strict'
import { professions } from '../src/game/character.ts'
import { ALLEY, createAlleyBattle, createBattle, KITS, RULES, stepBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { actionList, guide, rangeHint, symbols } from '../src/ui/skills.ts'
import { alleyIntent, bossPhase, bossStrategy, guardHint, toyolIntent } from '../src/ui/enemies.ts'

test('四职业的技能键位、名称、消耗和冷却对应实战配置，图标各自独立', () => {
  const icons = new Set()
  for (const { id } of professions) {
    const kit = KITS[id]
    const skills = actionList(id, kit)
    assert.ok(symbols[id])
    assert.deepEqual(skills.map(s => [s.action, s.key, s.name, s.cost, s.cd]), [
      ['attack', 'J', kit.attack, 0, 0],
      ['counter', 'Q', kit.q, kit.qCost, kit.qCd],
      ['dash', 'E', kit.e, kit.eCost, kit.eCd],
    ])
    for (const { icon, tip } of skills) {
      assert.ok(icon && tip)
      assert.ok(!icons.has(icon))
      icons.add(icon)
    }
  }
})

test('独行开场按职业引导出招，剑客单次踏影，远程按住普攻，都能在出生点无伤破阵', () => {
  for (const { id } of professions) {
    const battle = createBattle({ opening: true, job: id })
    const { opening } = guide(id, KITS[id], false)
    const action = actionList(id, KITS[id]).find(s => opening.includes(s.key + ' ' + s.name))
    assert.equal(action?.key, id === 'pendekar' ? 'E' : 'J')
    for (let i = 0; i < 120 && battle.shades.length; i++) {
      stepBattle(battle, {
        x: 0, z: 0, dodge: false, counter: false,
        dash: action.key === 'E' && !i, attack: action.key === 'J',
      }, 1 / 60)
    }
    assert.equal(battle.shattered, 3, id)
    assert.equal(battle.player.hp, battle.player.maxHp, id)
  }
})

test('触控提示使用技能名，非剑客不提示格挡或突进，四职业都可以拉绳铺沙', () => {
  for (const { id } of professions) {
    const keys = guide(id, KITS[id], false)
    const touch = guide(id, KITS[id], true)
    assert.match(keys.sand, /F/)
    assert.match(touch.sand, /拉绳铺沙/)
    assert.doesNotMatch(Object.values(touch).join(''), /[EQJF]|空格/)
    if (id !== 'pendekar') {
      assert.doesNotMatch([...Object.values(keys), ...Object.values(touch)].join(''), /回锋|格挡|踏影|突进|连斩/)
    }
  }
})

test('营地和技能说明区分第三击，射程内和破阵期间不提示靠近', () => {
  const third = { bomoh: /蓄力/, ranger: /毒.*3 秒/, healer: /3 秒.*毒雾|毒雾.*3 秒/ }
  for (const { id, description } of professions) {
    const kit = KITS[id]
    const [attack, q, e] = actionList(id, kit)
    if (id !== 'pendekar') {
      assert.match(description, third[id])
      assert.match(attack.tip, third[id])
    }
    assert.ok(attack.tip.includes(kit.range + ' 米'))
    assert.equal(q.tip.startsWith(RULES.castRange + ' 米'), id === 'bomoh')
    assert.equal(e.tip.startsWith(RULES.castRange + ' 米'), id === 'bomoh' || id === 'ranger')
    const { player, boss } = createBattle({ job: id })
    boss.z = player.z - kit.range
    assert.equal(rangeHint(player, boss, 0), '')
    boss.z -= .01
    assert.ok(rangeHint(player, boss, 0).includes(kit.range + ' 米'))
    assert.equal(rangeHint(player, boss, 3), '')
  }
})

test('技能超距单独提示，靠近后切回普攻射程，暗影护盾只提示远程穿盾距离', () => {
  const state = createBattle({ job: 'ranger' })
  const { player, boss } = state
  boss.z = player.z - RULES.castRange - 1
  stepBattle(state, { x: 0, z: 0, dash: true }, 1 / 60)
  const event = state.events.find(e => e.type === 'range')
  assert.ok(event)
  assert.ok(rangeHint(player, boss, 0, event).includes(RULES.castRange + ' 米'))
  boss.z = player.z - RULES.castRange
  assert.match(rangeHint(player, boss, 0, event), /吹箭/)
  boss.ward = 1.5
  assert.match(rangeHint(player, boss, 0, { type: 'block' }), /被挡.*穿盾/)
  boss.z = player.z - RULES.attackRange
  assert.equal(rangeHint(player, boss, 0), '')
  player.hp = 0
  boss.z = -6
  assert.equal(rangeHint(player, boss, 0), '')
})

test('双鬼闪现、预判预警和剩余时间独立于超距、狂暴、护盾与中毒', () => {
  const { boss, player } = createBattle({ job: 'healer' })
  Object.assign(boss, {
    action: 'windup', skill: 'blink', targetSeat: 1, duration: 1, progress: .4,
    enraged: true, ward: 1, poison: 2,
  })
  assert.match(rangeHint(player, boss, 0), /穿盾/)
  assert.equal(toyolIntent(boss, true, 0), '闪现偷袭 0.6 秒')
  delete boss.skill
  boss.predicted = true
  assert.equal(toyolIntent(boss, true, 0), '预判队友 0.6 秒')
  assert.equal(toyolIntent(boss, false, 0), '预判扑击 0.6 秒')
  boss.action = 'chase'
  assert.equal(toyolIntent(boss, false, 0), '狂暴追猎')
})

test('折返去程先追踪再锁定，回程第一帧就显示锁定对象，客机按自己席位显示',()=>{
  const s=createAlleyBattle(),b=s.boss
  Object.assign(b,{action:'windup',skill:'rush',targetSeat:1,progress:.1,duration:1,feint:{x:2,z:1,targetX:1,targetZ:0}})
  assert.match(alleyIntent(b),/折返滑行.*追踪队友 0.9 秒/)
  assert.match(bossStrategy(b,true,0,false).note,/蓝色虚影/)
  b.progress=ALLEY.lockAt
  assert.match(alleyIntent(b),/锁定队友/)
  delete b.feint
  Object.assign(b,{skill:'return',progress:0})
  assert.match(alleyIntent(b),/回身反冲.*锁定队友 1.0 秒/)
  assert.match(alleyIntent(fromMySeat(structuredClone(s),1).boss),/锁定你/)
  b.action='recover'
  assert.equal(alleyIntent(b),'破绽')
  assert.doesNotMatch(bossStrategy(b,true,0,false).note,/锁定/)
})

test('站桩反制标明原因和油浪倒计时，收招后同名 AI 油浪仍在排队',()=>{
  const {boss:b}=createAlleyBattle()
  Object.assign(b,{action:'windup',skill:'jets',oilCounter:true,duration:1,progress:.2,plan:{choice:1,step:0}})
  const strategy=()=>bossStrategy(b,true,0,false)
  assert.match(alleyIntent(b),/识破站桩.*三重油浪 0.8 秒/)
  assert.match(strategy().note,/站桩.*三重油浪/)
  assert.equal(strategy().status,'本地反制')
  b.action='pounce'
  assert.match(alleyIntent(b),/站桩.*三重油浪/)
  b.action='recover'
  assert.equal(alleyIntent(b),'破绽')
  assert.equal(strategy().status,'AI 已排招')
  assert.match(strategy().note,/油浪折返.*三重油浪/)
  assert.equal(b.plan.step,0)
})

test('狂暴三连击各段独立预警，段间提示下一招，中断后恢复排队中的 AI 组合',()=>{
  const {boss:b}=createAlleyBattle()
  Object.assign(b,{enraged:true,duration:1,progress:.2,plan:{choice:1,step:1}})
  const strategy=()=>bossStrategy(b,true,0,false)
  const skills=[undefined,'spin','jets']
  const names=['高速滑行','黑油旋刃','三重油浪']
  for(let i=0;i<3;i++) {
    Object.assign(b,{action:'windup',frenzy:i+1,skill:skills[i]})
    assert.equal(strategy().status,'本地连击')
    assert.ok(strategy().note.includes(names[i]))
    assert.ok(alleyIntent(b).startsWith((i+1)+'/3 '+names[i]))
    assert.match(alleyIntent(b),/0.8 秒/)
    b.action='recover'
    if(i<2)assert.ok(alleyIntent(b).includes(names[i+1]))
    else assert.equal(alleyIntent(b),'破绽')
  }
  delete b.frenzy
  b.action='stunned'
  assert.match(alleyIntent(b),/失衡/)
  assert.equal(strategy().status,'AI 已排招')
  assert.match(strategy().note,/油浪折返.*折返滑行/)
})

test('小鬼的强化提示在两扑和六成血量后出现，油鬼仔不提前强化',()=>{
  const {boss:b}=createBattle()
  b.attacks=1
  b.hp=.6*b.maxHp
  assert.equal(bossPhase(b,false),'')
  b.attacks=2
  assert.equal(bossPhase(b,false),'强化')
  assert.equal(bossPhase(b,true),'')
  b.enraged=true
  assert.equal(bossPhase(b,false),'狂暴')
  b.hp=0
  assert.equal(bossPhase(b,false),'')
})

test('抬臂和正面格挡分别倒计时，绕后不再提示停手，远程职业保留自己的攻击提示',()=>{
  const {boss:b,player:p}=createBattle()
  Object.assign(b,{action:'guard',duration:1,progress:.2,z:2,yaw:0,plan:{choice:2,step:0}})
  const strategy=()=>bossStrategy(b,false,0,false)
  assert.equal(toyolIntent(b,false,0),'准备格挡 0.2 秒')
  assert.equal(strategy().status,'本地反制')
  assert.match(guardHint(b,p),/停手.*绕后/)
  b.progress=RULES.guardAt-Number.EPSILON
  assert.equal(toyolIntent(b,true,0),'正面格挡 0.6 秒')
  assert.match(strategy().note,/连斩.*踏影.*反击/)
  assert.match(guardHint(b,p),/格挡.*收招/)
  for(const job of ['ranger','bomoh','healer'])assert.equal(guardHint(b,{...p,job}),'')
  p.z=b.z-1
  assert.match(guardHint(b,p),/进攻/)
  Object.assign(b,{action:'windup',skill:'claws',toyol:{response:'riposte'}})
  assert.equal(guardHint(b,p),'')
  assert.equal(toyolIntent(b,false,0),'格挡反击 0.6 秒')
  assert.match(strategy().note,/避开.*扇形/)
  b.action='recover'
  assert.equal(strategy().status,'AI 已排招')
})

test('封路预警保留倒计时，反制优先显示成因和下一招，旧 AI 组合收招后不再常驻',()=>{
  const {boss:b}=createBattle()
  b.plan={choice:2,step:1}
  b.toyol={misses:2,retreats:2,intercepts:1,ambush:{reason:'retreat',step:1}}
  Object.assign(b,{action:'windup',skill:'blink',duration:1,progress:.3})
  const strategy=()=>bossStrategy(b,false,0,false)
  assert.equal(toyolIntent(b,false,0),'闪现封路 0.7 秒')
  assert.equal(strategy().status,'本地反制')
  assert.match(strategy().note,/后撤.*落空 2 次\n.*1\/4.*噬灵环/)
  b.toyol.ambush.reason='miss'
  b.toyol.retreats=0
  assert.doesNotMatch(strategy().note,/后撤/)
  b.toyol.ambush.step=2
  assert.match(strategy().note,/2\/4.*裂月爪/)
  assert.equal(toyolIntent(b,false,0),'闪现偷袭 0.7 秒')
  b.toyol.predictedOrbit=true
  assert.equal(toyolIntent(b,false,0),'预判闪现 0.7 秒')
  b.skill='slam'
  assert.match(toyolIntent(b,false,0),/^预判重砸/)
  assert.match(strategy().note,/识别绕圈/)
  delete b.toyol.ambush
  assert.match(strategy().note,/裂爪压阵.*坠影重砸/)
  b.plan.step=2
  assert.equal(bossStrategy(b,false,0,true).status,'AI 执行中')
  assert.equal(strategy().status,undefined)
  assert.doesNotMatch(strategy().note,/裂爪压阵/)
})
