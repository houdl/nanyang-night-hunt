import test from 'node:test'
import assert from 'node:assert/strict'
import { allyInput, stepBattle, stepDuoBattle, KITS } from '../src/game/combat.ts'
import { localBattle } from '../src/game/localBattle.ts'
import { RIDGE } from '../src/game/ridge.ts'
import { GROVE, groveSafe } from '../src/game/grove.ts'
import { battleLog } from '../src/game/battleLog.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { createPetGuide } from '../src/game/pet.ts'
import { startTourStage, trackTour } from '../src/game/tour.ts'
import { reviewFacts, reviewText } from '../src/game/review.ts'
import { enemyTitle, enemyIntent } from '../src/ui/enemies.ts'
import { wildHint } from '../src/ui/wildHud.ts'
import { allyOrder } from '../src/ui/allyHud.ts'

const idle={x:0,z:0,attack:false,dodge:false,dash:false,counter:false}
function step(s,input={},mate=idle) {
  if(s.partner)stepDuoBattle(s,[{...idle,...input},mate],1/60)
  else stepBattle(s,{...idle,...input},1/60)
  trackTour(s)
}
function until(s,done,input={},limit=60*12) {
  for(let i=0;i<limit && !done();i++)step(s,input)
  assert.ok(done(),'超时 '+JSON.stringify([s.time,s.status,s.grove?.phase,s.ridge?.phase,s.ridge?.strike]))
}
const event=(s,type)=>s.events.some(e=>e.type===type)

test('芭蕉林只允许近身普攻辨真身。花瓣幻影不回能、不触发灵宠，打断后按个人位置判定爆发',()=>{
  for(const job of Object.keys(KITS)) {
    const s=localBattle(job,'ai',5)
    startTourStage(s)
    const {boss:b,player:p,grove:g}=s
    assert.equal(enemyTitle(s,b),'芭蕉女鬼')
    Object.assign(p,g.sites[1])
    until(s,()=>event(s,'illusion'),{attack:true})
    assert.equal(g.phase,'chant')
    assert.equal(b.hp,b.maxHp)
    assert.equal(p.energy,70)
    assert.equal(p.petAttack,undefined)
    Object.assign(p,{x:b.x,z:b.z+1.7})
    until(s,()=>g.broken,{attack:true})
    assert.equal(g.phase,'gather')
    assert.ok(event(s,'interrupt'))
    assert.equal(s.tour.current[0].assists,1)
    until(s,()=>g.phase==='burst')
    assert.equal(p.hp,100)
    assert.equal(s.partner.hp,72)
    assert.equal(s.events.find(e=>e.type==='hit' && e.target==='player').cause,'blossom')
    until(s,()=>g.phase==='exposed')
    assert.equal(b.action,'stunned')
    until(s,()=>s.grove.cycle===2)
    assert.notDeepEqual(s.grove.sites[s.grove.real],g.sites[g.real])
    assert.equal(s.grove.phase,'chant')
    assert.equal(b.stagger,0)
  }
})

test('未打断时内外两侧均危险，亮环安全。远程站桩不能触发破招，战报不泄露真身距离',()=>{
  const s=localBattle('ranger','solo',5),log=battleLog(), guide=createPetGuide()
  const {boss:b,grove:g,player:p}=s
  p.z=b.z+4
  step(s,{dash:true})
  log.observe(s)
  assert.doesNotMatch(log.localBoss(0).observation,/距/)
  assert.equal(p.energy,70)
  assert.equal(p.dashCd,0)
  until(s,()=>g.phase==='gather',{attack:true})
  assert.equal(g.broken,false)
  assert.equal(b.hp,b.maxHp)
  const near=d=>({x:b.x,z:b.z+d})
  assert.ok(groveSafe(g,near(GROVE.innerRadius)))
  assert.ok(groveSafe(g,near(GROVE.safeRadius)))
  assert.ok(!groveSafe(g,near(GROVE.safeRadius+.01)))
  assert.match(guide.read(s,false).text,/红心/)
  assert.match(wildHint(s,'J','闪避','',''),/红色圆心/)
  const team=localBattle('ranger','ai',5)
  until(team,()=>team.grove.phase==='gather')
  assert.match(allyOrder(team,{total:0},true).cue,/避开红心/)
  const safe=structuredClone(s)
  Object.assign(safe.player,near(2.5))
  Object.assign(p,near(1.3))
  until(s,()=>g.phase==='burst')
  until(safe,()=>safe.grove.phase==='burst')
  assert.equal(p.hp,62)
  assert.equal(safe.player.hp,100)
  until(s,()=>s.grove.cycle>1)
  assert.equal(s.boss.hp,s.boss.maxHp)
})

test('换位前后不能用引雷或追踪箭标记下一轮真身，防御技能仍能使用',()=>{
  for(const job of ['bomoh','ranger']) {
    const s=localBattle(job,'solo',5)
    s.player.z=0
    until(s,()=>s.grove.phase==='recover' && s.boss.progress>.93)
    step(s,{dash:true})
    until(s,()=>s.grove.cycle===2)
    for(let i=0;i<32;i++)step(s,{dash:true})
    assert.equal(s.boss.mark,0)
    assert.equal(s.player.energy,70)
    assert.equal(s.shots.length+s.fields.length,0)
  }
  const s=localBattle('healer','solo',5)
  until(s,()=>!!s.player.shield,{dash:true})
  assert.equal(s.grove.phase,'chant')
})

test('虎人三扑依次亮爪，锁定后不再追踪。前两扑各伤一次，第三扑可以闪开并引虎撞柱',()=>{
  const s=localBattle('pendekar','solo',6)
  startTourStage(s)
  const {boss:b,ridge:r,player:p}=s
  assert.equal(enemyTitle(s,b),'虎人')
  assert.match(enemyIntent(s,b),/化形/)
  for(const i of [1,2,3]) {
    until(s,()=>r.phase==='windup' && r.strike===i)
    assert.equal(r.pillar,i===3?0:null)
    assert.match(enemyIntent(s,b),/追踪你/)
    if(i<3)until(s,()=>r.phase==='recover')
  }
  assert.equal(p.hp,66)
  assert.equal(s.tour.current[0].defense.counts.tiger,2)
  until(s,()=>b.progress>=RIDGE.lockAt)
  assert.match(enemyIntent(s,b),/锁定你/)
  const target=[b.targetX,b.targetZ]
  step(s,{x:1,dodge:true})
  until(s,()=>r.phase==='exposed')
  assert.deepEqual([b.x,b.z],target)
  assert.equal(r.pillar,0)
  assert.equal(p.hp,66)
  assert.equal(b.action,'stunned')
  assert.equal(b.duration,RIDGE.exposed)
  assert.equal(s.tour.current[0].assists,1)
  until(s,()=>r.cycle===2)
  assert.equal(r.strike,1)
  assert.equal(r.pillar,null)
})

test('第三扑错开柱子就不会失衡，藤网可拦截直线攻击，猎人无法穿柱',()=>{
  const s=localBattle('ranger','solo',6)
  until(s,()=>s.ridge.strike===3)
  Object.assign(s.boss,{x:0,z:0})
  Object.assign(s.player,{x:4,z:0})
  step(s)
  assert.equal(s.ridge.pillar,null)
  until(s,()=>s.ridge.phase==='recover')
  assert.equal(s.player.hp,34)
  assert.equal(s.boss.action,'recover')
  assert.equal(s.boss.stagger,0)
  const trap=localBattle('ranger','solo',6)
  until(trap,()=>trap.ridge.phase==='windup')
  step(trap,{counter:true})
  until(trap,()=>event(trap,'snare'))
  assert.equal(trap.boss.action,'stunned')
  assert.equal(trap.player.hp,100)
  assert.equal(trap.fields.length,0)
  const blocked=localBattle('healer','solo',6)
  for(let i=0;i<90;i++)step(blocked,{z:1})
  assert.ok(blocked.player.z<=RIDGE.pillars[0].z-RIDGE.pillarRadius)
})

test('两关四职业可独行或携 AI 队友打通，阵容、失败归因与重试独立于主线',()=>{
  for(const stage of [5,6]) {
    const loss=localBattle('pendekar','solo',stage)
    startTourStage(loss)
    until(loss,()=>loss.status==='lost',{},60*40)
    const facts=reviewFacts(loss,0)
    assert.equal(facts.stage,stage)
    assert.match(reviewText(facts,'lethal'),stage===5?/幻影爆发/:/扑击|猛扑/)
    const retry=localBattle('pendekar','solo',stage)
    assert.equal(retry.player.hp,100)
    assert.equal(retry.time,0)
    assert.equal((retry.grove??retry.ridge).cycle,1)
    for(const mode of ['solo','ai'])for(const job of Object.keys(KITS)) {
      const s=localBattle(job,mode,stage),brain=allyDirector(1)
      assert.equal(!!s.partner,mode==='ai')
      assert.equal(s.pursuit,undefined)
      assert.equal(s.aid,undefined)
      startTourStage(s)
      for(let i=0;i<60*90 && s.status==='playing';i++){
        const keys=allyInput(s,0)
        step(s,keys,s.partner?brain.input(s,keys):idle)
      }
      assert.equal(s.status,'won',[stage,job,mode].join(' '))
      assert.ok(s.tour.current[0].damage>0 && s.tour.current[0].pet>0)
      if(s.partner)assert.ok(s.tour.current[1].damage>0)
    }
  }
})
