import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Scene, Vector3 } from 'three'
import { appearance, defaultCharacter } from '../src/game/character.ts'
import { createDuoBattle } from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'
import { createBattleView } from '../src/scene/arena.js'
import { preloadStage } from '../src/scene/stageAssets.js'
import { disposeModel } from '../src/scene/surfaces.js'
import { strikeMotion } from '../src/scene/strikeMotion.js'
import { duoTiming } from '../src/ui/duoTiming.ts'
import { hitChain } from '../src/ui/hitChain.ts'

const critical={type:'hit',target:'boss',seat:0,amount:27,impact:'critical'}
const hurt={type:'hit',target:'player',seat:0,amount:8}

test('客席的连击只看本人直接命中，受伤、超时、重试均重新计算',()=>{
  const s=createDuoBattle()
  s.events=[{...critical},{...critical,seat:1}]
  const [other,self]=fromMySeat(s,1).events
  const chain=hitChain()
  chain.record(self,1)
  chain.record({...self,impact:'light'},1.8)
  for(const e of [other,{...hurt,seat:1},{...hurt,amount:0},{...self,amount:0},
    {...self,petMove:'claw'},{type:'block',target:'boss'},
    {type:'hit',target:'boss',amount:3,ability:'poison'}])chain.record(e,2.5)
  assert.equal(chain.count,2)
  assert.ok(Math.abs(chain.remaining(2.7)-.5)<1e-6)
  assert.equal(chain.remaining(3.6),0)
  chain.record(self,3.8)
  assert.equal(chain.count,1)
  chain.record(hurt,4)
  assert.equal(chain.count,0)
  chain.record(self,5)
  chain.reset()
  assert.equal(chain.count,0)
})

test('连击条在第 108 个模拟步归零，同步重置下一击的计数',()=>{
  const chain=hitChain()
  chain.record(critical,1)
  assert.ok(chain.remaining(1+107/60)>0)
  assert.equal(chain.remaining(2.8),0)
  chain.record(critical,2.8)
  assert.equal(chain.count,1)
  assert.equal(chain.remaining(2.8),1)
})

test('20 Hz 双人快照中只锁住第一帧可见的出刀姿势，不冻结移动、计时或闪避',()=>{
  const motion=strikeMotion(false), timing=duoTiming()
  const a=createDuoBattle()
  Object.assign(a.player,{action:'attack',combo:3,progress:.375})
  const b=structuredClone(a)
  b.time=.05
  b.player.x+=.2
  b.player.progress=.5
  timing.receive(a,100)
  timing.receive(b,150)
  motion.contact(critical,b.player,b.boss,1)
  const initial=motion.pose(timing.visual(b,150).player,1)
  const visual=timing.visual(b,183).player
  assert.ok(initial.progress<visual.progress)
  const paused=motion.pose(visual,1.033)
  assert.equal(paused.progress,initial.progress)
  assert.equal(paused.x,visual.x)
  assert.equal(motion.clock(1.033),1.033)
  assert.equal(b.player.progress,.5)
  const dodge={...visual,action:'dodge'}
  assert.equal(motion.pose(dodge,1.04),dodge)
  motion.contact({...critical,seat:1},b.partner,b.boss,2)
  assert.equal(motion.pose(visual,2),visual)
})

test('仅胜利触发慢动作和推进，不影响首只倒下、逃跑、巨龙全景或减少动态效果',()=>{
  for (const reduced of [true,false]) {
    const motion=strikeMotion(reduced), s=createDuoBattle()
    const camera=new PerspectiveCamera(),center=new Vector3(),eye=new Vector3(0,5,10)
    for(const type of ['defeat','escaped','lost']){
      motion.contact({type},s.player,s.boss,1)
      assert.equal(motion.clock(1.3),1.3)
    }
    motion.contact({type:'won'},s.player,s.boss,2)
    assert.ok(Math.abs(motion.clock(2.2)-(reduced?2.2:2.05))<1e-6)
    assert.ok(Math.abs(motion.clock(3.18)-(reduced?3.18:2.82))<1e-6)
    camera.position.copy(eye)
    motion.lens(camera,center,2.6,true)
    assert.ok(camera.position.equals(eye))
    motion.lens(camera,center,2.6,false)
    assert.equal(camera.position.equals(eye),reduced)
    motion.reset()
    assert.equal(motion.clock(3),3)
    camera.position.copy(eye)
    motion.contact(critical,s.player,s.boss,4)
    motion.lens(camera,center,4.01,false)
    assert.equal(camera.position.equals(eye),reduced)
    assert.ok(camera.position.distanceTo(eye)<.15)
  }
})

test('双鬼只有命中的一只后仰、闪光，恢复时不残留旋转、偏色或镜头位移',async t=>{
  await preloadStage(1)
  const scene=new Scene(),camera=new PerspectiveCamera(52,16/9,.08,140)
  const look=appearance(defaultCharacter),s=createDuoBattle()
  const view=createBattleView(scene,camera,look,look)
  t.after(()=>disposeModel(scene))
  const draw=time=>view.update(s,0,time,1/60,'active')
  draw(1)
  const data=structuredClone(s)
  const first=scene.getObjectByName('bossToyol'),second=scene.getObjectByName('twinToyol')
  const skin=second.getObjectByName('toyolSkin').material
  const base=skin.emissive.clone(),turn=second.quaternion.clone()
  const otherTurn=first.quaternion.clone()
  view.event({...critical,bossId:1},s,1)
  draw(1.045)
  assert.ok(first.quaternion.equals(otherTurn))
  assert.ok(!second.quaternion.equals(turn))
  assert.ok(skin.emissive.r>base.r)
  draw(1.3)
  assert.ok(second.quaternion.equals(turn))
  assert.ok(skin.emissive.equals(base))
  assert.deepEqual(s,data)
  view.event({...critical,bossId:1},s,1.4)
  draw(1.42)
  view.reset()
  draw(0)
  assert.ok(skin.emissive.equals(base))
  assert.ok(second.quaternion.equals(turn))
})
