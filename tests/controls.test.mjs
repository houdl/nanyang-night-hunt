import test from 'node:test'
import assert from 'node:assert/strict'
import { controls } from '../src/ui/controls.ts'
import { createBattle, stepBattle } from '../src/game/combat.ts'

// 最小化模拟浏览器事件，键盘输入直接接入实际战斗循环。
function setup(t,alley=false) {
  globalThis.window = new EventTarget()
  const field = new EventTarget()
  const hud = { inert: false }
  const stick = Object.assign(new EventTarget(), { querySelector: () => ({ style: {} }) })
  const root = Object.assign(new EventTarget(), {
    querySelector: selector => ({ canvas: field, '#stick': stick, '#hud': hud })[selector],
    querySelectorAll: () => [],
  })
  const pad = controls(root, () => { hud.inert = !hud.inert; pad.reset() }, alley)
  t.after(() => { pad.dispose(); delete globalThis.window })
  const key = (code, type='keydown', extra={}) => window.dispatchEvent(
    Object.assign(new Event(type, {cancelable:true}), {code, ...extra}))
  const tap = code => { key(code); key(code,'keyup') }
  return {pad, key, tap, field}
}

test('第二关 F 拉绳只触发一次，暂停清除待处理的操作', t => {
  const {pad,key,tap} = setup(t,true)
  key('KeyF')
  assert.equal(pad.read().interact,true)
  key('KeyF','keydown',{repeat:true})
  assert.equal(pad.read().interact,false)
  key('KeyF','keyup')
  tap('KeyF')
  tap('KeyP')
  tap('KeyP')
  assert.equal(pad.read().interact,false)
})

test('第一关 F 不触发机关', t => {
  const {pad,tap} = setup(t)
  tap('KeyF')
  assert.equal(pad.read().interact,undefined)
})

test('仅用 E、J、Q 可从三影开场打到首关胜利', t => {
  const {pad, key, tap} = setup(t)
  const battle = createBattle({opening:true})
  tap('KeyE')
  key('KeyJ')
  let guarded = false
  for (let i=0; i<60*45 && battle.status==='playing'; i++) {
    const b = battle.boss
    if (b.action==='windup' && (1-b.progress)*b.duration<.28 && !battle.player.counterCd) tap('KeyQ')
    if (b.action==='flee' && !battle.player.dashCd) tap('KeyE')
    stepBattle(battle,pad.read(battle.player.action==='dash' && battle.player.progress<1),1/60)
    if (battle.events.some(e=>e.type==='guard')) guarded = true
  }
  assert.equal(battle.shattered, 3)
  assert.equal(guarded, true)
  assert.equal(battle.status, 'won')
})

test('踏影收势前轻按一次 J，落脚后出剑一次，暂停可清掉待发攻击', t => {
  const {pad, tap} = setup(t)
  tap('KeyJ')
  pad.read(true)
  pad.read(true)
  assert.equal(pad.read().attack,true)
  assert.equal(pad.read().attack,false)
  tap('KeyJ')
  pad.read(true)
  pad.reset()
  assert.equal(pad.read().attack,false)
})

test('方向键转镜影响移动，暂停清除长按，保留 Mac 系统快捷键', t => {
  const {pad, key, tap} = setup(t)
  key('ArrowRight')
  pad.turn(.2)
  key('ArrowRight','keyup')
  key('KeyW')
  key('KeyJ')
  const input = pad.read()
  assert.ok(pad.yaw < 0 && input.x > 0 && input.z < 0)
  assert.equal(input.attack,true)
  tap('KeyP')
  tap('KeyE')
  tap('KeyP')
  assert.equal(key('KeyQ','keydown',{metaKey:true}),true)
  assert.ok(!Object.values(pad.read()).some(Boolean))
  tap('Space')
  assert.equal(pad.read().dodge,true)
  assert.equal(pad.read().dodge,false)
})

test('触控板横滑旋转镜头，捏合缩放留给浏览器', t => {
  const {pad, field} = setup(t)
  const swipe = ctrlKey => field.dispatchEvent(Object.assign(
    new Event('wheel', {cancelable:true}), {deltaX:40, deltaMode:0, ctrlKey}))
  assert.equal(swipe(true),true)
  assert.equal(pad.yaw,0)
  assert.equal(swipe(false),false)
  assert.ok(pad.yaw<0)
})

test('双人从同侧近战时侧移镜头，手动走位期间保持方向', t => {
  const {pad,key} = setup(t)
  const tick = () => pad.frameMelee(-.58,1.1,1/60,{x:.58,z:1.1})
  for (let i=0;i<110;i++) tick()
  const angle = pad.yaw
  for (const x of [-.58,.58]) {
    const separation = x*Math.cos(angle)-1.1*Math.sin(angle)
    assert.ok(Math.abs(separation)>.85)
  }
  key('KeyW')
  tick()
  assert.equal(pad.yaw,angle)
})
