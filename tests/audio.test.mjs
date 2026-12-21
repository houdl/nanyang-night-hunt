import test from 'node:test'
import assert from 'node:assert/strict'
import { instrument, roots } from '../src/audio/instruments.ts'
import { cadence, score, stepSeconds } from '../src/audio/score.ts'
import { combatCues } from '../src/audio/cues.ts'
import { createAlleyBattle, createBattle, createDuoBattle, createLakeBattle, stepBattle, stepDuoBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'

test('乐器原音可重复生成，首尾无跳变且留有混音余量', () => {
  for (const id of Object.keys(roots)) {
    const pcm = instrument(id, 24000)
    assert.ok(pcm instanceof Float32Array && pcm.length > 0, id)
    assert.ok(pcm[0] === 0 && pcm.at(-1) === 0, id)
    const peak = pcm.reduce((max, x) => Math.max(max, Math.abs(x)), 0)
    assert.ok(peak > .75 && peak < .9, id)
    assert.deepEqual(pcm, instrument(id, 24000))
  }
})

function phrase(place, section, start = 0) {
  const notes = []
  for (let i = 0; i < 64; i++) score(place, section, start + i, (...note) => notes.push([i, ...note]))
  return notes
}

test('营地、夜市、雨巷、高脚屋和珍尼湖各有乐句，八小节循环，狂暴后提速并加密鼓点', () => {
  const camp = phrase('camp', 'ready')
  assert.ok(camp.some(([, id]) => id === 'flute'))
  assert.ok(!camp.some(([, id]) => id === 'drum'))
  assert.notDeepEqual(phrase('market', 'battle'), phrase('alley', 'battle'))
  assert.notDeepEqual(phrase('stilts','battle'),phrase('alley','battle'))
  assert.notDeepEqual(phrase('stilts','battle'),phrase('market','battle'))
  assert.notDeepEqual(phrase('lake','battle'),phrase('stilts','battle'))
  for (const place of ['market', 'alley', 'stilts', 'lake']) {
    const drums = section => phrase(place, section).filter(([, id]) => id === 'drum').length
    assert.deepEqual(phrase(place, 'battle', 64), phrase(place, 'battle'))
    assert.equal(drums('ready'), 0)
    assert.ok(drums('rage') > drums('battle') && drums('battle') > 0)
    assert.ok(stepSeconds(place, 'rage') < stepSeconds(place, 'battle'))
    assert.ok(stepSeconds(place, 'battle') < stepSeconds(place, 'ready'))
  }
})

test('开场和结算不叠加循环曲，胜负各有收尾乐句', () => {
  for (const section of ['intro', 'won', 'lost']) assert.deepEqual(phrase('market', section), [])
  const won = [], lost = []
  cadence(true, (...note) => won.push(note))
  cadence(false, (...note) => lost.push(note))
  assert.ok(won.length && lost.length)
  assert.notDeepEqual(won, lost)
})

const idle = { x: 0, z: 0, attack: false, dash: false, dodge: false, counter: false }

test('挥空只有风声，按住连斩每刀只响一次，第三刀命中触发重击', () => {
  function attack(near, frames) {
    const state = createBattle()
    state.player.petReadyAt=10 // 隔离主人的连斩音轨
    if (near) state.boss.z = state.player.z - 1.6
    const effects = []
    const cue = combatCues(id => effects.push(id))
    for (let i = 0; i < frames; i++) {
      stepBattle(state, { ...idle, attack: true }, 1 / 60)
      cue(state, 0)
    }
    return effects.filter(id => id !== 'warning')
  }
  assert.deepEqual(attack(false, 24), ['slash'])
  assert.deepEqual(attack(true, 80), ['slash', 'hit', 'slash', 'hit', 'slash', 'heavy'])
})

test('三种远程普攻只在弹体离手时播放专属音效，命中时再播打击声', () => {
  for (const [job, sound] of [['bomoh','kindle'], ['ranger','blowpipe'], ['healer','seed']]) {
    for (const [action,response] of [['recover','hit'],['stunned','critical']]) {
      const state = createBattle({ job })
      Object.assign(state.boss, { z:0, action, duration:2 })
      const effects = []
      const cue = combatCues(id => effects.push(id))
      for (let i=0; i<36; i++) {
        stepBattle(state, { ...idle, attack:i===0 }, 1/60)
        cue(state, 0)
        if (state.shots.length) assert.deepEqual(effects, [sound])
      }
      assert.deepEqual(effects, [sound,response])
    }
  }
})

test('重击和失衡跟随命中事件，双人换席仍以本机为主，重发不重播', () => {
  const state=createDuoBattle('pendekar','ranger')
  state.time=2
  state.player.combo=3
  state.events=[
    {type:'hit',target:'boss',impact:'heavy',ability:'seeker',seat:1,bossId:1},
    {type:'stun',target:'boss',seat:1,bossId:1},
    {type:'hit',target:'boss',impact:'light',seat:0,bossId:0},
  ]
  for(const seat of [0,1]) {
    const fx=[]
    const cue=combatCues((id,pan,gain,pitch)=>fx.push({id,pan,gain,pitch}))
    const view=fromMySeat(structuredClone(state),seat)
    cue(view,0)
    cue(structuredClone(view),0)
    assert.deepEqual(fx.map(e=>e.id),seat?['heavy','fracture','hit']:['hit','heavy','fracture'])
    const hit=fx.find(e=>e.id==='hit'),heavy=fx.find(e=>e.id==='heavy')
    assert.ok(hit.pan<0 && heavy.pan>0 && heavy.pitch>hit.pitch)
    assert.ok(seat ? heavy.gain>hit.gain : hit.gain>heavy.gain)
  }
})

test('双鬼同时被落雷或火符暴击，保留一次爆炸和一次暴击，音色随职业改变', () => {
  const pitches=new Set()
  for (const job of ['pendekar','ranger','healer','bomoh']) {
    const s=createDuoBattle(job,'pendekar')
    const fx=[]
    const cue=combatCues((id,pan,gain,pitch)=>fx.push({id,gain,pitch}))
    const strike={type:'hit',target:'boss',impact:'critical',seat:0}
    s.events=[strike]
    cue(s,0)
    assert.equal(fx[0].id,'critical')
    pitches.add(fx[0].pitch)
    if(job!=='bomoh')continue
    const direct=fx[0].gain
    for(const [ability,type,sound] of [['thunder','bolt','lightning'],['fire','burst','burst']]) {
      fx.length=0
      s.time++
      s.events=[{type,target:'boss',seat:0},{...strike,ability},{...strike,ability,bossId:1}]
      cue(s,0)
      assert.deepEqual(fx.map(e=>e.id),[sound,'critical'])
      assert.ok(fx[1].gain<direct)
    }
  }
  assert.equal(pitches.size,4)
})

test('双灵合击只播专属雷爆，分摊伤害和快照重发不再追加命中音',()=>{
  const s=createLakeBattle(),fx=[]
  s.time=60
  s.events=[{type:'hit',target:'boss',seat:0},{type:'hit',target:'boss',seat:1},{type:'finish',target:'boss'}]
  const cue=combatCues(id=>fx.push(id))
  cue(s,0)
  cue(structuredClone(s),0)
  assert.deepEqual(fx,['lightning','burst'])
})

test('咒师落雷与游侠陷阱只在生效时触发一次反馈，药师的治疗与吸收音效可区分', () => {
  const state=createDuoBattle('bomoh','healer')
  const effects=[]
  const cue=combatCues(id=>effects.push(id))
  for(const type of ['bolt','snare','heal','absorb']) {
    state.events=[{type,seat:0,x:0,z:0}]
    cue(state,0)
    state.events=[]
    cue(state,0)
  }
  assert.deepEqual(effects,['lightning','vines','bloom','ward'])
})

test('双鬼蓄力预警在连续快照间不重复，受击声跟随目标方位，镜头转身后左右互换', () => {
  for (const yaw of [0, Math.PI]) {
    const state = createDuoBattle()
    const effects = []
    const cue = combatCues((id, pan, gain) => effects.push({ id, pan, gain }))
    state.boss.action = state.twin.action = 'windup'
    cue(state, yaw)
    cue(structuredClone(state), yaw)
    state.events = [0, 1].map(bossId => ({ type: 'hit', target: 'boss', seat: 1 - bossId, bossId }))
    cue(state, yaw)
    assert.deepEqual(effects.map(e => e.id), ['warning', 'warning', 'hit', 'hit'])
    // 两人同帧出手时优先播放本机命中，哪怕服务端先发来队友事件。
    assert.deepEqual(effects.map(e => Math.sign(e.pan)), yaw ? [1, -1, -1, 1] : [-1, 1, 1, -1])
    assert.ok(effects[0].gain > effects[1].gain && effects[2].gain > effects[3].gain)
  }
})

test('雨巷拉绳后依次响起铺沙、预警、湿滑和撞地声', () => {
  const state = createAlleyBattle()
  const effects = []
  const cue = combatCues(id => effects.push(id))
  for (let i = 0; i < 180; i++) {
    stepDuoBattle(state, [{ ...idle, interact: i === 0 }, idle], 1 / 60)
    cue(state, 0)
  }
  assert.deepEqual(effects, ['sand', 'warning', 'slide', 'slip'])
})

test('八招各有预警和释放音色，范围技只按施放事件播放，双滑按起滑动作播放', () => {
  const tells = new Set(), releases = new Set()
  for (const skill of ['slam', 'curse', 'claws', 'blink', 'spin', 'jets', 'rush', 'return']) {
    const state = ['slam', 'curse', 'claws', 'blink'].includes(skill) ? createBattle() : createAlleyBattle()
    const effects = []
    const cue = combatCues((id, pan, gain, pitch) => effects.push({ id, pan, gain, pitch }))
    Object.assign(state.boss, { action: 'windup', skill, x: -2 })
    cue(state, 0)
    cue(structuredClone(state), 0)
    assert.equal(effects.length, 2, skill)
    assert.equal(effects[0].id, 'warning')
    assert.ok(effects[1].gain < effects[0].gain)
    tells.add(effects[1].id)
    effects.length = 0

    const slide = skill === 'rush' || skill === 'return'
    state.boss.action = 'pounce'
    if (skill === 'slam') {
      cue(state, 0)
      assert.deepEqual(effects, []) // 尚未落地
    }
    if (!slide) state.events.push({ type: 'cast', target: 'boss', skill, x: 2, z: 0 })
    cue(state, 0)
    const count = effects.length
    assert.ok(count > 0 && effects.every(e => slide ? e.pan < 0 : e.pan > 0), skill)
    releases.add(effects.map(e => e.id + e.pitch).join(','))
    state.events.length = 0
    cue(structuredClone(state), 0)
    assert.equal(effects.length, count, skill)
  }
  assert.equal(tells.size, 8)
  assert.equal(releases.size, 8)
})

test('预判扑击提高警音，开始蓄力后不随每帧位置变化重复触发', () => {
  const state = createBattle()
  const pitches = []
  const cue = combatCues((id, pan, level, pitch) => {
    if (id === 'warning') pitches.push(pitch)
  })
  for (const predicted of [false,true]) {
    state.boss.action='chase'
    cue(state,0)
    Object.assign(state.boss,{ action:'windup',predicted })
    cue(state,0)
    state.boss.targetX+=1
    cue(structuredClone(state),0)
  }
  assert.equal(pitches.length,2)
  assert.ok(pitches[1]>pitches[0])
})

test('蓄力火符延后发射并以爆炸取代命中声，毒箭与毒雾持续伤害不会重复播放打击声', () => {
  for (const [job,shot] of [['bomoh','kindle'],['ranger','blowpipe'],['healer','seed']]) {
    const state=createBattle({job})
    Object.assign(state.boss,{z:0,action:'recover',duration:7})
    state.player.petReadyAt=10
    const sounds=[]
    const cue=combatCues((id,pan,gain,pitch)=>sounds.push({id,pitch,progress:state.player.progress}))
    let ticks=0
    for (let i=0;i<300;i++) {
      stepBattle(state,{...idle,attack:state.player.combo<3},1/60)
      ticks+=state.events.filter(e=>e.ability==='venom' || e.ability==='poison').length
      cue(state,0)
    }
    const fire=job==='bomoh'
    assert.deepEqual(sounds.map(s=>s.id),[shot,'hit',shot,'hit',shot,fire?'burst':'hit'])
    if (fire) {
      assert.ok(sounds[4].progress>=.66 && sounds[4].pitch<sounds[0].pitch)
    } else assert.equal(ticks,3)
  }
})

test('超距提示无声，暗影盾拦截声跟随阻挡位置，火符范围爆炸保留另一席的直接命中', () => {
  const state=createDuoBattle('bomoh','bomoh')
  const sounds=[]
  const cue=combatCues((id,pan,gain) => sounds.push({id,pan,gain}))
  state.events=[
    {type:'range',seat:0,target:'player'},
    {type:'block',target:'boss',x:-3,z:1},
  ]
  cue(state,0)
  assert.deepEqual(sounds.map(s=>s.id),['block'])
  assert.ok(sounds[0].pan<0)
  sounds.length=0
  const hit={type:'hit',target:'boss',ability:'fire',seat:0}
  state.events=[
    {...hit,seat:1}, hit, {...hit,bossId:1},
    {...hit,type:'burst',x:3,z:0},
  ]
  cue(state,0)
  assert.deepEqual(sounds.map(s=>s.id),['burst','hit'])
  assert.ok(sounds[0].pan>0 && sounds[0].gain>sounds[1].gain)
})

test('同一快照可结算双鬼不同的落点，格挡时降低招式音量且保留回锋声', () => {
  const state = createDuoBattle()
  state.events = [
    { type: 'cast', target: 'boss', skill: 'curse', seat: 1, bossId: 1, x: -3, z: 1 },
    { type: 'cast', target: 'boss', skill: 'slam', seat: 0, bossId: 0, x: 1, z: 0 },
  ]
  const effects = []
  const cue = combatCues((id, pan, gain) => effects.push({ id, pan, gain }))
  cue(state, 0)
  const impact = effects.find(e => e.id === 'heavy')
  assert.ok(impact.pan > 0 && effects.find(e => e.id === 'break').pan < 0)
  effects.length = 0
  state.events.push({ type: 'guard', target: 'player', seat: 0 })
  cue(state, 0)
  assert.ok(effects.find(e => e.id === 'heavy').gain < impact.gain)
  assert.equal(effects.find(e => e.id === 'guard').gain, 1)
})
