import test from 'node:test'
import assert from 'node:assert/strict'
import {createPursuitBattle,createPursuitAlley,stepBattle} from '../src/game/combat.ts'
import {PURSUIT} from '../src/game/pursuit.ts'
import {pursuitDirector} from '../src/game/pursuitDirector.ts'

test('单人药师从三影开局，油鬼仔负伤撤离后小鬼逃入雨巷，离线也能追击',()=>{
  const s=createPursuitBattle('healer')
  const director=pursuitDirector()
  let aidFrames=0
  for(let i=0;i<60*60 && s.status==='playing';i++) {
    // 蓄力快结束时闪避，受伤后施放回春雾。小鬼残血后，只在锁定油鬼仔时普攻。
    const attack=s.player.targetBoss===1 || s.boss.hp>s.boss.maxHp*PURSUIT.escapeHp
    const dodge=[s.boss,s.twin].some(b=>b?.action==='windup' && b.progress>.77)
    stepBattle(s,{x:0,z:0,attack,dodge,counter:s.player.hp<75,dash:false},1/60)
    director.observe(s)
    if(s.twin?.hp)aidFrames++
  }
  assert.equal(s.shattered,3)
  assert.equal(aidFrames,PURSUIT.assistance*60)
  assert.equal(s.twin.hp,0)
  assert.ok(s.pursuit.wounds>0)
  assert.equal(s.status,'escaped')
  assert.ok(s.boss.hp>0 && s.boss.hp<=s.boss.maxHp*PURSUIT.escapeHp)

  const entry=createPursuitAlley(s)
  assert.deepEqual([entry.boss.kind,entry.twin.kind],['minyak','toyol'])
  assert.equal(entry.boss.hp,entry.boss.maxHp-s.pursuit.wounds)
  assert.equal(entry.twin.hp,s.boss.hp)
  assert.equal(entry.player.hp,Math.min(s.player.maxHp,s.player.hp+s.player.maxHp*PURSUIT.heal))
  assert.ok(entry.partner.hp)
})
