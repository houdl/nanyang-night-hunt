import test from 'node:test'
import assert from 'node:assert/strict'
import { enterLesson,huntSteps } from '../src/ui/firstHunt.ts'
import { localBattle } from '../src/game/localBattle.ts'
import { stepBattle } from '../src/game/combat.ts'
import { markCleared,stageKey } from '../src/game/progress.ts'

const play=(stage,mode='solo')=>localBattle('pendekar',mode,stage)
const lesson=(stage,touch=false)=>huntSteps(stage,'pendekar',touch)

test('旧计时、首次已看和通关存档都不重放，禁用存储也只自动显示一次',()=>{
  const store=new Map([[stageKey,'42'],['nanyang-night-hunt.guide.2.v1','1']])
  globalThis.localStorage={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
  try {
    markCleared(3)
    for(const stage of [1,2,3])assert.equal(enterLesson(stage),false)
    assert.equal(enterLesson(4),true)
    assert.equal(store.get('nanyang-night-hunt.guide.4.v1'),'1')
    assert.equal(enterLesson(4),false)
    assert.equal(store.get(stageKey),'42')
  } finally { delete globalThis.localStorage }
  assert.equal(enterLesson(6),true)
  assert.equal(enterLesson(6),false)
})

test('夜市只按玩家实际动作推进，普攻、闪避和技能可提前完成',()=>{
  const s=play(1),l=lesson(1)
  const act=keys=>{
    const input={x:0,z:0,attack:false,dodge:false,dash:false,counter:false,...keys}
    stepBattle(s,input,1/60)
    l.observe(s,input)
    return l.current(s)?.[0]
  }
  assert.equal(act({}),1)
  assert.equal(act({x:1}),2)
  assert.equal(act({attack:true}),3)
  s.player.action='guard'
  l.observe(s,{})
  assert.equal(l.current(s)[0],3)
  s.player.action='dodge'
  l.observe(s,{})
  assert.equal(l.current(s),undefined)
})

test('雨巷按绳索和沙地状态提示，高脚屋按月印和点灯分工切换',()=>{
  const a=play(2),sand=lesson(2)
  assert.match(sand.current(a)[1],/F/)
  a.alley.sand=3
  assert.equal(sand.current(a)[0],3)
  a.boss.action='stunned'
  assert.equal(sand.current(a)[0],4)
  const t=play(3,'ai'),lamp=lesson(3)
  assert.equal(lamp.current(t)[0],1)
  t.stilts.marked=1
  assert.equal(lamp.current(t)[0],2)
  t.boss.z=10
  assert.match(lamp.current(t)[1],/F/)
  t.stilts.light=1
  t.stilts.cast={move:'night',target:0}
  assert.match(lamp.current(t)[1],/灯火|灯下/)
  delete t.stilts.cast
  assert.doesNotMatch(lamp.current(t)[1],/躯体旁/)
  t.stilts.phase='return'
  assert.match(lamp.current(t)[1],/躯体旁/)
  t.stilts.phase='exposed'
  assert.equal(lamp.current(t)[0],4)
})

test('珍尼湖只有在龙鳞招式期间提示击鳞，浪墙和分身按实际进度提示',()=>{
  const lake=play(4),dragon=lesson(4)
  lake.lake.phase='dive'
  assert.doesNotMatch(dragon.current(lake)[1],/击碎/)
  lake.boss.action='windup'
  lake.lake.move='coil'
  assert.match(dragon.current(lake)[1],/击碎/)
  lake.lake.move='mirror'
  assert.match(dragon.current(lake)[1],/真龙/)
  lake.lake.move='wave'
  lake.lake.gapX=lake.player.x
  assert.match(dragon.current(lake)[1],/等浪墙/)
  lake.lake.gapX+=5
  assert.match(dragon.current(lake)[1],/走发光缺口/)
})

test('湖战跟随龙的阶段，番外按吟唱、爆发、追踪、锁定与失衡更新',()=>{
  const lake=play(4),dragon=lesson(4)
  for(const [i,phase] of ['hunt','dive','rage','finish'].entries()) {
    lake.lake.phase=phase
    assert.equal(dragon.current(lake)[0],i+1)
  }
  const g=play(5),grove=lesson(5)
  assert.equal(grove.current(g)[0],1)
  Object.assign(g.player,g.grove.sites[1])
  assert.equal(grove.current(g)[0],2)
  Object.assign(g.grove,{phase:'gather',broken:false})
  assert.match(grove.current(g)[1],/亮环/)
  g.grove.broken=true
  assert.match(grove.current(g)[1],/真身旁/)
  const r=play(6),ridge=lesson(6)
  assert.equal(ridge.current(r)[0],1)
  Object.assign(r.ridge,{phase:'windup',strike:3})
  assert.equal(ridge.current(r)[0],2)
  r.boss.progress=.8
  assert.match(ridge.current(r)[1],/空格/)
  r.ridge.phase='exposed'
  assert.equal(ridge.current(r)[0],4)
  r.status='lost'
  assert.equal(ridge.current(r),undefined)
})

test('六关触摸回看都给四步，使用屏幕技能名',()=>{
  for(const stage of [1,2,3,4,5,6]){
    const l=lesson(stage,true)
    assert.equal(l.steps.length,4)
    assert.doesNotMatch(l.steps.join('')+l.current(play(stage))[1],/WASD|空格|[FJEQ]/)
  }
})
