import assert from 'node:assert/strict'
import test from 'node:test'
import { bossTactics, queueBossPlan } from '../src/game/bossTactics.ts'
import {
  ALLEY, RULES, createAlleyBattle, createBattle, createDuoBattle,
  stepDuoBattle, timeToImpact,
} from '../src/game/combat.ts'
import { fromMySeat } from '../src/game/duo.ts'

const idle={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
const tick=(s,input)=>stepDuoBattle(s,[{...idle,...input},idle],1/60)
function until(s,done,input) {
  for(let i=0;i<900 && s.status==='playing';i++) {
    tick(s,input)
    if(done()) return
  }
  assert.fail('等待出招超时 '+JSON.stringify(s.boss))
}
function nextAttack(s) {
  const b=s.boss, count=b.attacks
  until(s,()=>b.attacks!==count)
  assert.equal(b.action,'windup')
  return b.skill ?? (s.alley ? 'slide' : 'pounce')
}

test('拒绝无效编号、其他对局的首领、已倒下的首领和结算后的迟到决策',()=>{
  const s=createDuoBattle()
  for(const choice of ['0',null,undefined,{},NaN,1.5,-1,3]) {
    assert.equal(queueBossPlan(s,s.boss,choice),false)
  }
  assert.equal(queueBossPlan(s,createBattle().boss,0),false)
  s.twin.hp=0
  assert.equal(queueBossPlan(s,s.twin,0),false)
  s.status='lost'
  assert.equal(queueBossPlan(s,s.boss,0),false)
  assert.equal(s.boss.plan,undefined)
  assert.equal(s.twin.plan,undefined)
})

for(const stage of [1,2]) {
  test('第 '+stage+' 关三套组合均保留教学起手，出完两招后恢复原轮换',()=>{
    const options=bossTactics[stage]
    assert.equal(new Set(options.map(t=>t.name)).size,3)
    for(const [choice,{moves}] of options.entries()) {
      const s=stage===1 ? createBattle() : createAlleyBattle()
      const b=s.boss
      assert.ok(queueBossPlan(s,b,choice))
      if(stage===1) {
        for(const stealing of [false,true]) {
          assert.equal(nextAttack(s),'pounce')
          assert.equal(b.stealing,stealing)
          assert.equal(b.duration,stealing ? 1.05 : 1.45)
        }
      } else {
        assert.equal(nextAttack(s),'slide')
        assert.equal(b.duration,ALLEY.firstWindup)
      }
      assert.deepEqual(b.plan,{choice,step:0})
      assert.equal(nextAttack(s),moves[0])
      assert.deepEqual(b.plan,{choice,step:1})
      assert.equal(queueBossPlan(s,b,(choice+1)%3),false)
      assert.equal(nextAttack(s),moves[1])
      assert.deepEqual(b.plan,{choice,step:2})
      if(moves[1]==='rush') {
        until(s,()=>b.skill==='return')
        assert.equal(b.attacks,3)
        assert.equal(b.plan.step,2)
      }
      assert.equal(nextAttack(s),stage===1 ? 'curse' : 'spin')
      assert.deepEqual(b.plan,{choice,step:2})
      assert.ok(queueBossPlan(s,b,(choice+1)%3))
      assert.equal(b.plan.step,0)
    }
  })
}

test('两只小鬼各自排招，保持预警错峰，客机和重放读到相同进度',()=>{
  const s=createDuoBattle()
  s.shades=[]
  for(const b of [s.boss,s.twin]) Object.assign(b,{attacks:2,z:1})
  assert.ok(queueBossPlan(s,s.boss,0))
  assert.ok(queueBossPlan(s,s.twin,2))
  tick(s)
  assert.equal(s.boss.skill,'slam')
  assert.equal(s.twin.skill,'claws')
  assert.ok(timeToImpact(s.twin)-timeToImpact(s.boss)>=.719)
  const replay=JSON.parse(JSON.stringify(s))
  const guest=fromMySeat(structuredClone(replay),1)
  assert.deepEqual(guest.boss.plan,{choice:0,step:1})
  assert.deepEqual(guest.twin.plan,{choice:2,step:1})
  for(let i=0;i<480 && (s.boss.plan.step<2 || s.twin.plan.step<2);i++){
    tick(s)
    tick(replay)
  }
  assert.equal(s.boss.plan.step,2)
  assert.equal(s.twin.plan.step,2)
  assert.deepEqual(s,replay)
})

test('普通失衡时单人和双人小鬼均停顿 1.45 秒，油鬼仔仍停顿 2 秒',()=>{
  for(const s of [createBattle(),createDuoBattle(),createAlleyBattle()]) {
    s.boss.stagger=s.boss.maxStagger-1
    until(s,()=>s.boss.action==='stunned',{dash:true})
    assert.equal(s.boss.duration,s.alley ? 2 : 1.45)
  }
})

test('迟到决策不改变已亮出的预警，失衡打断仍有完整易伤时间',()=>{
  const s=createBattle(), b=s.boss
  Object.assign(b,{attacks:2,z:2,stagger:99})
  assert.equal(nextAttack(s),'slam')
  const before=structuredClone(b)
  assert.ok(queueBossPlan(s,b,1))
  assert.deepEqual(b,{...before,plan:{choice:1,step:0}})
  until(s,()=>b.action==='stunned',{attack:true})
  assert.equal(b.duration,RULES.stunTime)
  assert.equal(b.plan.step,0)
  assert.equal(nextAttack(s),'curse')
  assert.equal(b.plan.step,1)
})

test('小鬼追赶远程玩家和插入闪现时不消耗组合步数',()=>{
  const s=createBattle({job:'ranger'}), b=s.boss
  b.attacks=2
  assert.ok(queueBossPlan(s,b,2))
  tick(s)
  assert.equal(b.action,'chase')
  assert.equal(b.plan.step,0)
  b.separation=1.4
  tick(s)
  assert.equal(b.skill,'blink')
  assert.equal(b.plan.step,0)
  assert.equal(nextAttack(s),'claws')
  assert.equal(b.plan.step,1)
})

test('连招中的滑行仍可铺沙截停，滑倒期间不提前发动旋刃',()=>{
  const s=createAlleyBattle(), b=s.boss
  b.attacks=1
  assert.ok(queueBossPlan(s,b,0))
  tick(s,{interact:true})
  until(s,()=>b.action==='stunned')
  assert.equal(b.duration,ALLEY.slipTime)
  assert.equal(b.plan.step,1)
  const slipped=s.time
  assert.equal(nextAttack(s),'spin')
  assert.ok(s.time-slipped>=ALLEY.slipTime)
  assert.equal(b.plan.step,2)
})
