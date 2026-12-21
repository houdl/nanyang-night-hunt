import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { createAlley } from '../src/scene/alley.js'
import { arenaViewport } from '../src/scene/arenaViewport.js'
import { createChini } from '../src/scene/chini.js'
import { indexScenery } from '../src/scene/indexScenery.js'
import { createMarket } from '../src/scene/market.js'
import { createStiltVillage } from '../src/scene/stiltVillage.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { controls } from '../src/ui/controls.ts'
import { duoTiming } from '../src/ui/duoTiming.ts'

test('60 Hz 下技能首个可用帧提前提交，按住或连按不会重复消费、丢失或补发',t=>{
  globalThis.window=new EventTarget()
  const stick=Object.assign(new EventTarget(),{querySelector:()=>({style:{}})})
  const nodes={canvas:new EventTarget(),'#stick':stick,'#hud':{inert:false}}
  const root=Object.assign(new EventTarget(),{querySelector:id=>nodes[id],querySelectorAll:()=>[]})
  const pad=controls(root,()=>{},true),clock=duoTiming()
  t.after(()=>{pad.dispose();delete globalThis.window})
  const press=(code,repeat=false)=>window.dispatchEvent(Object.assign(new Event('keydown'),{code,repeat}))
  const packets=[]
  for(let frame=1;frame<=60;frame++) {
    if(frame===1)press('Space')
    if(frame===2)press('KeyF')
    if(frame===3)press('Space',true)
    if(frame===5)press('KeyQ')
    if(clock.input(1/60,true,pad.pending))packets.push({frame,...pad.read()})
  }
  assert.equal(packets.length,30)
  assert.deepEqual(packets.filter(p=>p.dodge).map(p=>p.frame),[1])
  assert.deepEqual(packets.filter(p=>p.interact).map(p=>p.frame),[3])
  assert.deepEqual(packets.filter(p=>p.counter).map(p=>p.frame),[5])
  assert.equal(pad.pending,false)
})

test('持续优先输入共用 30 Hz 发送预算，暂停、重连清除借用额度',()=>{
  for(const hz of [30,40,60,75,90,120,144]) {
    const clock=duoTiming()
    let sent=0
    for(let i=1;i<=hz*10;i++) {
      if(clock.input(1/hz,true,true))sent++
      assert.ok(sent<=Math.ceil(i*30/hz))
    }
    assert.equal(sent,300)
    assert.equal(clock.input(1/120,true,true),true)
    assert.equal(clock.input(1/120,false,true),false)
    assert.equal(clock.input(1/120,true,true),true)
    clock.reset()
    assert.equal(clock.input(1/120,true,true),true)
  }
})

test('双人按键到发包的模拟等待时间减少，常态发送总量不变',()=>{
  function measure(hz,priority) {
    const clock=duoTiming()
    let packets=0,next=137,delay=0,count=0
    for(let i=1;i<=hz*120;i++) {
      const now=1000*i/hz
      if(!clock.input(1/hz,true,priority && now>=next))continue
      packets++
      if(now<next)continue
      delay+=now-next
      next+=401
      count++
    }
    assert.equal(packets,3600)
    assert.equal(count,299)
    return delay/count
  }
  for(const hz of [60,120,144]) {
    const normal=measure(hz,false)
    const priority=measure(hz,true)
    assert.ok(priority<normal*.55)
  }
})

test('投影不触发布局读取，初始观察和重复尺寸不重置画布，横竖屏保持原始像素比与视口',t=>{
  globalThis.devicePixelRatio=2
  t.after(()=>{delete globalThis.devicePixelRatio})
  let width=1600,height=900,reads=0
  const canvas={get clientWidth(){reads++;return width},get clientHeight(){reads++;return height}}
  const calls=[]
  const camera=new PerspectiveCamera(52,1,.08,140)
  const {viewport,resize,project}=arenaViewport(canvas,camera,{setDrawingBufferSize(...args){calls.push(args)}})
  const world={x:1.2,z:-4}
  for(const [w,h] of [[1600,900],[390,844],[960,540]]) {
    width=w
    height=h
    resize()
    resize()
    assert.deepEqual(viewport,{width,height})
    const original=new PerspectiveCamera(52,w/h,.08,140)
    if(w/h<.85)original.setViewOffset(w,h,0,.06*h,w,h)
    const ndc=new Vector3(world.x,.5,world.z).project(original)
    const expected=[(ndc.x+1)*.5*w,(1-ndc.y)*.5*h]
    const before=reads
    for(let i=0;i<100;i++)assert.deepEqual(project(world,.5),expected)
    assert.equal(reads,before)
    assert.deepEqual(calls.at(-1),[w,h,Math.min(1.6,Math.sqrt(2600000/(w*h)))])
  }
  assert.equal(calls.length,3)
  globalThis.devicePixelRatio=1
  resize()
  assert.deepEqual(calls[3],[960,540,1])
})

function adaptiveView(t) {
  globalThis.devicePixelRatio=2
  t.after(()=>{delete globalThis.devicePixelRatio})
  let reads=0,now=0
  const canvas={get clientWidth(){reads++;return 960},get clientHeight(){reads++;return 540}}
  const camera=new PerspectiveCamera(52,1,.08,140)
  const ratios=[]
  const view=arenaViewport(canvas,camera,{setDrawingBufferSize(w,h,ratio){ratios.push(ratio)}})
  view.resize()
  function run(hz,count,active=true) {
    for(let i=0;i<count;i++) {
      now+=1000/hz
      view.adapt(Math.min(.1,1/hz),active,now)
    }
  }
  return {run,ratios,view,camera,reads:()=>reads}
}

test('持续低帧逐档降到原始边长的 75%，稳定高帧五秒才回升，投影和交互坐标不变',t=>{
  const {run,ratios,view,camera,reads}=adaptiveView(t)
  const matrix=camera.projectionMatrix.clone(),point={x:1,z:-4}
  const hud=view.project(point,.5)
  run(30,45)
  assert.deepEqual(ratios,[1.6])
  run(30,3)
  assert.deepEqual(ratios,[1.6,1.6*.875])
  run(30,48)
  run(10,99)
  assert.deepEqual(ratios,[1.6,1.6*.875,1.6*.75])
  assert.equal(reads(),2)
  assert.deepEqual(camera.projectionMatrix,matrix)
  assert.deepEqual(view.viewport,{width:960,height:540})
  assert.deepEqual(view.project(point,.5),hud)
  view.resize()
  assert.equal(ratios.length,3)
  run(60,299)
  assert.equal(ratios.length,3)
  run(60,1)
  assert.equal(ratios.at(-1),1.6*.875)
  run(45,450)
  assert.equal(ratios.length,4)
  run(60,620)
  assert.deepEqual(ratios,[1.6,1.6*.875,1.6*.75,1.6*.875,1.6])
})

test('零星卡顿、后台暂停与恢复不会合并为持续掉帧',t=>{
  const {run,ratios,reads}=adaptiveView(t)
  run(35,180)
  for(let i=0;i<10;i++) {
    run(60,60)
    run(10,1)
    run(24,28)
    run(60,60)
  }
  run(30,42)
  run(24,150,false)
  run(30,42)
  run(.5,1) // 后台期间没有动画帧，回来时传入的 dt 已截短
  run(30,42)
  run(60,180)
  assert.deepEqual(ratios,[1.6])
  assert.equal(reads(),2)
})

test('四关静态街景索引保持逐面位置、烘焙颜色和顺序，减少顶点与上传字节数',()=>{
  for(const build of [createMarket,createAlley,createStiltVillage,createChini]) {
    const scene=new Scene()
    const {geometry}=build(scene,false).props
    const original=geometry.clone()
    indexScenery(geometry)
    const expanded=geometry.toNonIndexed()
    let before=0,after=geometry.index.array.byteLength
    for(const name of ['position','color']) {
      const bytes=original.attributes[name].array
      before+=bytes.byteLength
      after+=geometry.attributes[name].array.byteLength
      assert.ok(Buffer.from(bytes.buffer).equals(Buffer.from(expanded.attributes[name].array.buffer)),build.name)
    }
    assert.ok(geometry.attributes.position.count<original.attributes.position.count*.85,build.name)
    assert.ok(after<before*.9,build.name)
    const index=geometry.index
    indexScenery(geometry)
    assert.equal(geometry.index,index)
    original.dispose()
    expanded.dispose()
    disposeModel(scene)
  }
})
