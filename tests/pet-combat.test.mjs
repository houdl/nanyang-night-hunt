import assert from 'node:assert/strict'
import test from 'node:test'
import {setImmediate as flush} from 'node:timers/promises'
import {createBattle,createDuoBattle,createAlleyBattle,stepBattle,stepDuoBattle,bosses} from '../src/game/combat.ts'
import {fromMySeat,tweenBattle} from '../src/game/duo.ts'
import {petMoves,petSkills,PET_COOLDOWN} from '../src/game/petCombat.ts'
import {petLedger} from '../src/game/petExperience.ts'
import {petDirector} from '../src/game/petDirector.ts'
import {combatCues} from '../src/audio/cues.ts'

const idle={x:0,z:0},attack={...idle,attack:true}
function run(s,frames,keys=idle,observe=()=>{},ally=idle){
  const log=[]
  for(let frame=0;frame<frames;frame++) {
    if(s.partner) stepDuoBattle(s,[keys,ally],1/60)
    else stepBattle(s,keys,1/60)
    observe(s)
    log.push(...s.events.map(e=>({...e,time:s.time})))
  }
  return log
}
function close(s) {
  s.shades=[]
  for(const b of bosses(s)) Object.assign(b,{z:2,action:'recover',duration:60,hp:1800,maxHp:1800,maxStagger:999})
  return s
}
const hits=events=>events.filter(e=>e.type==='hit'&&e.petMove)
const casts=events=>events.filter(e=>e.type==='petCast')

for(const [job,moves] of Object.entries(petMoves)) {
  test(job+' 的三招各自按配置命中，不抢能量，三招轮换且无挂机连发',()=>{
    const s=close(createBattle({job}))
    assert.equal(casts(run(s,90)).length,0)
    const events=run(s,680,attack)
    const used=casts(events)
    assert.deepEqual(used.map(e=>e.petMove),moves)
    for(let i=0;i<used.length;i++) {
      const move=moves[i]
      if(i) assert.ok(used[i].time-used[i-1].time>=PET_COOLDOWN-1e-8)
      const damage=hits(events).filter(e=>e.petMove===move)
      assert.deepEqual(damage.map(e=>e.amount),petSkills[move].damage)
      assert.equal(damage.filter(e=>e.petFirst).length,1)
      assert.ok(damage[0].time>=used[i].time+.5)
    }
    assert.deepEqual(s.player.petStats,{casts:3,hits:3,agent:0})
    assert.equal(s.player.energy,100)
    assert.equal(casts(run(s,360)).length,0)
    assert.equal(s.player.petAttack,undefined)
  })
}
test('双生目标按各自位置判定，一次范围攻击命中两只仅计一份经验',()=>{
  const s=close(createDuoBattle('bomoh','ranger'))
  s.boss.x=-1
  s.twin.x=1
  const ledger=petLedger('bomoh','bomoh')
  const director=petDirector(0,ledger)
  s.player.petOrder={move:'dust',source:'agent',until:6}
  const play=s=>director.observe(s)
  run(s,1,attack,play)
  const events=run(s,124,idle,play)
  assert.equal(hits(events).length,6)
  assert.deepEqual(hits(events).map(e=>e.bossId),[0,1,0,1,0,1])
  assert.equal(hits(events).filter(e=>e.petFirst).length,1)
  assert.deepEqual(ledger.report().dust,{hits:1,casts:1,agent:1})
  assert.equal(s.player.energy,76)
  const sounds=[]
  combatCues(id=>sounds.push(id))({...s,events:hits(events)},0)
  assert.deepEqual(sounds,['bloom'])
})
test('位置锁定后离开落点可躲过后续段，飞羽受远射盾拦截，俯冲可穿盾',()=>{
  for(const move of ['dive','feathers']) {
    const s=close(createBattle({job:'ranger'}))
    s.boss.z=0
    s.player.petOrder={move,source:'agent',until:6}
    run(s,1,attack)
    run(s,22)
    assert.equal(s.player.petAttack.move,move)
    s.boss.ward=1.6
    const log=run(s,80)
    assert.equal(log.filter(e=>e.type==='block').length,move==='dive'?0:3)
    assert.equal(hits(log).length,move==='dive'?1:0)
  }
  const s=close(createBattle())
  run(s,1,attack)
  run(s,45)
  assert.equal(s.player.petAttack.hitMask,1)
  s.boss.x=5
  assert.equal(run(s,20).filter(e=>e.type==='miss'&&e.petMove).length,1)
  assert.equal(s.player.petAttack.hitMask,1)
})
test('倒地、拾球中断出击，首领被灵宠击败后战斗只结算一次',()=>{
  for(const reason of ['orb','dead','end']) {
    const s=close(createBattle())
    run(s,1,attack)
    run(s,16)
    assert.ok(s.player.petAttack)
    if(reason==='orb')s.orb={x:2,z:4,readyAt:s.time,amount:10}
    if(reason==='dead')s.player.hp=0
    if(reason==='end')s.boss.hp=2
    const log=run(s,90)
    assert.equal(s.player.petAttack,undefined)
    assert.equal(log.filter(e=>e.type==='pickup').length,reason==='orb'?1:0)
    assert.equal(hits(log).length,reason==='end'?1:0)
    assert.equal(log.filter(e=>e.type==='won').length,reason==='end'?1:0)
  }
})
test('同职两端按实际灵宠出招，交换视角保留招式、目标与平滑动作',()=>{
  const s=close(createDuoBattle('ranger','ranger'))
  run(s,23,attack,undefined,attack)
  const a=fromMySeat(structuredClone(s),1)
  run(s,3)
  const b=fromMySeat(structuredClone(s),1)
  const mid=tweenBattle(a,b,.5)
  assert.equal(mid.player.petAttack.move,'claw')
  assert.equal(mid.partner.petAttack.move,'dive')
  assert.equal(mid.player.petAttack.bossId,1)
  assert.ok(mid.player.petAttack.progress>a.player.petAttack.progress && mid.player.petAttack.progress<b.player.petAttack.progress)
  assert.equal(s.player.petAttack.move,'dive')
})

test('同一目标上双宠接招，相邻首次命中相隔约 0.3 秒，各自只获取一次经验',()=>{
  const s=close(createAlleyBattle('pendekar','pendekar'))
  const events=run(s,118,attack,undefined,attack)
  const [lead,follow]=casts(events)
  assert.equal(lead.petMove,'claw')
  assert.equal(follow.petMove,'gale')
  assert.equal(follow.petFollow,lead.petMove)
  const first=hits(events).filter(e=>e.petFirst)
  assert.deepEqual(first.map(e=>e.seat),[0,1])
  assert.ok(Math.abs(first[1].time-first[0].time-.3)<=1/60)
  assert.deepEqual(hits(events).map(e=>e.amount),[3,3,6])
  assert.deepEqual(s.player.petStats,{casts:1,hits:1,agent:0})
  assert.deepEqual(s.partner.petStats,s.player.petStats)
})

test('接招尊重队友自己的模型选招，主人未命中、倒地、目标不同时不强行联动',()=>{
  const s=close(createAlleyBattle('pendekar','healer'))
  s.partner.petOrder={move:'ram',source:'agent',until:6}
  const opening=run(s,20,attack,undefined,attack)
  assert.equal(casts(opening)[1].petFollow,'claw')
  assert.equal(s.partner.petAttack.move,'ram')
  assert.ok(s.partner.petAttack.wait>0)
  s.partner.hp=0
  assert.equal(hits(run(s,100)).some(e=>e.seat===1),false)
  const lone=close(createAlleyBattle('ranger','healer'))
  assert.equal(casts(run(lone,100,attack)).length,1)
  const split=close(createDuoBattle('ranger','ranger'))
  const duo=casts(run(split,100,attack,undefined,attack))
  assert.equal(duo.length,2)
  assert.ok(duo.every(e=>!e.petFollow))
})

test('两席宠物摘要共享另一只的待发招式、同一目标和队友战术，独立记账',async()=>{
  const s=close(createAlleyBattle('pendekar','healer'))
  const calls=[]
  const directors=['pendekar','healer'].map((job,i)=>petDirector(i,petLedger(job,job),async obs=>{
    calls.push(obs)
    return 2
  }))
  const observe=()=>directors.forEach(d=>d.observe(s))
  run(s,125,attack,observe,attack)
  s.player.petOrder={move:'pounce',source:'memory',until:8}
  s.partner.petOrder={move:'ram',source:'memory',until:8}
  s.partner.allyTactic={choice:1,active:true,source:'model',until:8}
  run(s,36,attack,observe,attack)
  await flush()
  assert.deepEqual(calls.map(o=>o.team),[
    {kind:'healer',move:'ram',same:true,tactic:1},
    {kind:'pendekar',move:'pounce',same:true,tactic:1},
  ])
  assert.equal(s.player.petOrder.move,'roar')
  assert.equal(s.partner.petOrder.move,'thorns')
})

test('同职联机的两个浏览器按各自席位记录实战经验，双方宠物各算一次',()=>{
  const s=close(createDuoBattle('ranger','ranger'))
  const store=new Map()
  const local={getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v)}
  const host=petLedger('ranger','ranger',local),guest=petLedger('pendekar','ranger',local)
  const views=[petDirector(0,host),petDirector(0,guest)]
  const received=state=>views.forEach((view,i)=>view.observe(fromMySeat(structuredClone(state),i)))
  run(s,1,attack,received,attack)
  run(s,95,idle,received)
  assert.deepEqual(host.report().dive,{hits:1,casts:1,agent:0})
  assert.deepEqual(guest.report().claw,{hits:1,casts:1,agent:0})
  assert.equal(petLedger('pendekar','pendekar',local).report().claw.casts,0)
})

test('观察双方移动和攻防，真实选招只能改变合法出击次序，Agent 和记忆不会改变伤害',async()=>{
  const s=createBattle({job:'ranger'})
  const ledger=petLedger('ranger','ranger')
  const seen=[]
  const agent=petDirector(0,ledger,async o=>{seen.push(o);return 2})
  run(s,62,{...attack,x:1},agent.observe)
  run(s,103,{...attack,x:-1},agent.observe)
  await flush()
  assert.equal(seen.length,1)
  assert.ok(seen[0].walk>0 && seen[0].side>0 && seen[0].chase>0 && seen[0].strikes>0 && seen[0].threats>0)
  assert.deepEqual(seen[0].history,[1,1,0,0,0,0])
  assert.equal(s.player.petOrder.move,'gale')
  assert.equal(s.player.petReviews[0].used,false)
  close(s)
  s.player.x=0
  s.boss.ward=0
  const log=run(s,225,attack,agent.observe)
  assert.equal(casts(log)[0].petMove,'gale')
  assert.equal(casts(log)[0].petSource,'agent')
  assert.equal(s.player.petReviews[0].used,true)
  assert.equal(s.player.petStats.agent,1)
  assert.equal(ledger.report().gale.agent,1)
  assert.equal(hits(log)[0].amount,6)
})
test('持久化按主人和物种隔离，已有出击记录影响离线选择，禁用模型仍可实战',async()=>{
  const records=new Map()
  const store={getItem:key=>records.get(key),setItem:(k,v)=>records.set(k,v)}
  const book=petLedger('ranger','ranger',store)
  for(const move of ['dive','feathers'])for(let i=0;i<4;i++) {
    book.record({type:'petCast',petMove:move})
    if(i===0 || move==='feathers') book.record({type:'hit',petFirst:true,petMove:move})
  }
  const reloaded=petLedger('ranger','ranger',store)
  assert.deepEqual(reloaded.report().feathers,{casts:4,hits:4,agent:0})
  assert.equal(petLedger('ranger','pendekar',store).report().feathers.hits,0)
  const agent=petDirector(0,reloaded,async()=>undefined)
  const s=close(createBattle({job:'ranger'}))
  const first=casts(run(s,90,attack,agent.observe))[0]
  assert.equal(first.petSource,'memory')
  assert.equal(first.petMove,'feathers')
  assert.equal(book.report().feathers.hits,5)
  const dummy=close(createBattle({job:'ranger'}))
  const display=petDirector(0,reloaded)
  display.observe(dummy)
  assert.equal(dummy.player.petOrder,undefined)
})
test('离场取消，旧局回复、越界编号和模型异常不干扰本地出击',async()=>{
  for(const reason of ['restart','bad','failure','late']) {
    const s=close(createBattle({job:'ranger'}))
    let resolve,reject,signal
    const agent=petDirector(0,petLedger('ranger','ranger'),(_,sig)=>{
      signal=sig
      return new Promise((yes,no)=>{resolve=yes;reject=no})
    })
    run(s,170,attack,agent.observe)
    assert.ok(signal)
    if(reason==='restart') {agent.reset();assert.ok(signal.aborted)}
    if(reason==='late')s.time+=15
    if(reason==='failure') reject(Error('offline'))
    else resolve(reason==='bad'?5:2)
    await flush()
    assert.equal(s.player.petOrder,undefined)
    assert.equal(s.player.petReviews,undefined)
    assert.equal(s.player.petStats.agent,0)
  }
})
test('油鬼仔油层减伤、失衡易伤都作用于灵宠',()=>{
  for(const [action,amount] of [['stunned',10],['recover',6],['chase',3]]) {
    const s=close(createAlleyBattle('healer','ranger'))
    run(s,1,attack)
    run(s,27)
    s.boss.action=action
    s.boss.progress=0
    assert.equal(hits(run(s,30))[0]?.amount,amount)
  }
})

test('AI 可以提前穿插已用过的招式，但不能连用、重置冷却或覆盖剩余轮换',()=>{
  const s=close(createBattle({job:'ranger'}))
  const early=casts(run(s,346,attack))
  assert.deepEqual(early.map(e=>e.petMove),['dive','feathers'])
  s.player.petOrder={move:'dive',source:'agent',until:s.time+13}
  const inserted=casts(run(s,220,attack))
  assert.deepEqual(inserted.map(e=>e.petMove),['dive'])
  assert.ok(inserted[0].time-early.at(-1).time>=PET_COOLDOWN)
  s.player.petOrder={move:'dive',source:'agent',until:s.time+13}
  const later=casts(run(s,480,attack))
  assert.deepEqual(later.map(e=>e.petMove),['gale','dive'])
  assert.equal(later[0].petSource,'local')
  assert.equal(later[1].petSource,'agent')
})
