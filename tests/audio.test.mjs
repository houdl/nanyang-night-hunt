import test from 'node:test'
import assert from 'node:assert/strict'
import { instrument, roots } from '../src/audio/instruments.ts'
import { cadence, score, stepSeconds } from '../src/audio/score.ts'
import { combatCues } from '../src/audio/cues.ts'
import { createAlleyBattle, createBattle, createDuoBattle, stepBattle, stepDuoBattle } from '../src/game/combat.ts'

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

test('营地、夜市和雨巷各有乐句，八小节循环，狂暴后提速并加密鼓点', () => {
  const camp = phrase('camp', 'ready')
  assert.ok(camp.some(([, id]) => id === 'flute'))
  assert.ok(!camp.some(([, id]) => id === 'drum'))
  assert.notDeepEqual(phrase('market', 'battle'), phrase('alley', 'battle'))
  for (const place of ['market', 'alley']) {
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
    const state = createBattle({ job })
    const effects = []
    const cue = combatCues(id => effects.push(id))
    for (let i=0; i<36; i++) {
      stepBattle(state, { ...idle, attack:i===0 }, 1/60)
      cue(state, 0)
      if (state.shots.length) assert.deepEqual(effects, [sound])
    }
    assert.deepEqual(effects, [sound,'hit'])
  }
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

test('七招各有预警和释放音色，范围技只按施放事件播放，双滑按起滑动作播放', () => {
  const tells = new Set(), releases = new Set()
  for (const skill of ['slam', 'curse', 'claws', 'spin', 'jets', 'rush', 'return']) {
    const state = ['slam', 'curse', 'claws'].includes(skill) ? createBattle() : createAlleyBattle()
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
  assert.equal(tells.size, 7)
  assert.equal(releases.size, 7)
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
