import test from 'node:test'
import assert from 'node:assert/strict'
import { controls } from '../src/ui/controls.ts'
import { duoInput } from '../src/ui/duoInput.ts'
import { duoTiming } from '../src/ui/duoTiming.ts'
import { createBattle, stepBattle } from '../src/game/combat.ts'

// 最小化模拟浏览器事件，键盘输入直接接入实际战斗循环。
function setup(t,alley=false,onMove,onPress) {
  globalThis.window = new EventTarget()
  const field = new EventTarget()
  const hud = { inert: false }
  const stick = Object.assign(new EventTarget(), {
    querySelector: () => ({ style: {} }), setPointerCapture(){},
    getBoundingClientRect: () => ({width:100,height:100,left:0,top:0}),
  })
  const root = Object.assign(new EventTarget(), {
    querySelector: selector => ({ canvas: field, '#stick': stick, '#hud': hud })[selector],
    querySelectorAll: () => [],
  })
  const pad = controls(root, () => { hud.inert = !hud.inert; pad.reset() }, alley,onPress,onMove)
  t.after(() => { pad.dispose(); delete globalThis.window })
  const key = (code, type='keydown', extra={}) => window.dispatchEvent(
    Object.assign(new Event(type, {cancelable:true}), {code, ...extra}))
  const tap = code => { key(code); key(code,'keyup') }
  return {pad, key, tap, field, stick, root}
}

test('预测读取当前世界方向不会吃掉技能，变向只在真实的按下和松开时通知',t=>{
  const changes=[]
  const {pad,key,tap}=setup(t,true,()=>changes.push(pad.direction()))
  key('ArrowLeft')
  pad.turn(.2)
  key('ArrowLeft','keyup')
  key('KeyW')
  key('KeyW','keydown',{repeat:true})
  key('KeyD')
  key('KeyW','keyup')
  key('KeyW','keyup')
  tap('Space')
  tap('KeyF')
  const before=pad.direction()
  assert.deepEqual(before,changes[2])
  assert.ok(before.x>0 && before.z<0 && pad.pending)
  const {x,z,dodge,interact}=pad.read()
  assert.deepEqual({x,z},before)
  assert.ok(dodge && interact && !pad.pending)
  key('KeyD','keyup')
  assert.equal(changes.length,4)
  assert.equal(Math.hypot(changes[3].x,changes[3].z),0)
})

test('摇杆从中心起拖、松开时立即通知，连续滑动和其他手指松开不抢发',t=>{
  const changes=[]
  const {pad,root,stick}=setup(t,false,()=>changes.push(pad.direction()))
  const touch=(type,x,pointerId=1)=>(type==='lostpointercapture'?root:stick).dispatchEvent(
    Object.assign(new Event(type),{pointerId,clientX:x,clientY:50}))
  touch('pointerdown',50)
  touch('pointermove',68)
  for(let x=69;x<=86;x++)touch('pointermove',x)
  touch('lostpointercapture',86,2)
  assert.equal(pad.direction().x,1)
  touch('lostpointercapture',86)
  touch('pointerdown',14)
  touch('lostpointercapture',14)
  assert.deepEqual(changes.map(d=>d.x),[.5,0,-1,0])
})

test('两次绘制之间起步、方向闪避、松手均立即送达，后续不重复发技能',t=>{
  let now=0
  const sent=[]
  const {pad,key,tap}=setup(t,false,()=>sender.flush(now,true,true),()=>sender.flush(now,true))
  const sender=duoInput(duoTiming(),pad,input=>sent.push([now,input.x,input.dodge]))
  sender.flush(now,true)
  now=1
  key('KeyD')
  now=2
  tap('Space')
  now=3
  key('KeyD','keyup')
  assert.deepEqual(sent,[[1,1,false],[2,1,true],[3,0,false]])
  for(let i=1;i<=60;i++)sender.flush(now=i*1000/60,true)
  assert.equal(sent.length,30)
  assert.ok(sent.slice(3).every(([,x,dodge])=>!x&&!dodge))
})

test('极短时间反复变向只保留最新方向，暂停与断线清空待发送状态',()=>{
  const sent=[]
  let x=0
  const sender=duoInput(duoTiming(),{pending:false,read:()=>({x})},input=>sent.push(input.x))
  for(let ms=0;ms<1000;ms++) {
    x=ms%2?1:-1
    sender.flush(ms,true,true)
    assert.ok(sent.length<=Math.floor(ms*.03)+2)
  }
  x=0
  sender.flush(1000,true,true)
  assert.equal(sent.at(-1),0)
  const count=sent.length
  sender.flush(1001,false,true)
  sender.flush(9000,true)
  assert.equal(sent.length,count)
  x=-1
  sender.flush(9001,true,true)
  assert.equal(sent.at(-1),-1)
})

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
