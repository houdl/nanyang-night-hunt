import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as flush } from 'node:timers/promises'
import { readFileSync } from 'node:fs'
import { localBattle } from '../src/game/localBattle.ts'
import { allyDirector } from '../src/game/allyDirector.ts'
import { createPursuitAlley, stepDuoBattle } from '../src/game/combat.ts'
import { KITS, companionFor } from '../src/game/rules.ts'

test('营地、地图和联战只开放独行与 AI 队友，不再创建或恢复房间',()=>{
  const read=name=>readFileSync(new URL('../'+name,import.meta.url),'utf8')
  const html=read('index.html')
  assert.match(html,/id="fight-solo"/)
  assert.match(html,/id="fight-ai"/)
  assert.doesNotMatch(html+read('src/main.ts')+read('src/ui/route.ts'),/setupParty|inviteTo|create-room|join-room|map-invite|id="coop"|KeyT/)
})

test('四关全职业可选本地队伍，夜市联战、单关、转场和重试均沿用选择',()=>{
  for(const job of Object.keys(KITS))for(const mode of ['solo','ai']){
    const expected=mode==='ai'?companionFor(job):undefined
    for(const stage of [1,2,3,4]){
      const s=localBattle(job,mode,stage)
      assert.equal(s.partner?.job,expected)
      assert.equal(!!s.twin,stage===1 && mode==='ai')
      assert.equal(s.pursuit,undefined)
    }
    const s=localBattle(job,mode,1,true)
    assert.ok(s.pursuit)
    assert.equal(s.partner?.job,expected)
    assert.equal(!!s.twin,mode==='ai')
    s.status='won'
    const entry=mode==='solo'?createPursuitAlley(s,null):createPursuitAlley(s)
    const retry=localBattle(job,mode,2,entry)
    assert.equal(retry.partner?.job,expected)
    assert.notEqual(retry.player,entry.player)
  }
})

test('没有模型时夜市四种队友都能破阵、输出并应对预警',()=>{
  const idle={x:0,z:0,attack:false,dodge:false,dash:false,counter:false}
  for(const job of Object.keys(KITS)) {
    const s=localBattle(job,'ai',1,true),brain=allyDirector(1)
    let damage=0,avoid=false
    for(let i=0;i<60*19 && s.status==='playing';i++){
      const input=brain.input(s,idle)
      avoid ||= input.dodge || (input.counter && s.partner.job==='pendekar')
      stepDuoBattle(s,[idle,input],1/60)
      for(const ev of s.events)if(ev.type==='hit' && ev.seat===1 && ev.target==='boss' && ev.shadeId===undefined && !ev.petMove)damage+=ev.amount
    }
    assert.equal(s.shades.length,0)
    assert.ok(damage>0,s.partner.job)
    assert.ok(avoid,s.partner.job)
  }
})

test('夜市模型观察双鬼，金瞳倒下后仍能为紫瞳选招，过期战术不覆盖本地操作',async()=>{
  const s=localBattle('pendekar','ai',1,true),observations=[]
  const brain=allyDirector(1,async o=>{observations.push(o);return 1})
  s.shades=[]
  brain.input(s)
  s.time=2
  brain.input(s)
  assert.equal(observations[0].stage,1)
  assert.equal(observations[0].twin,true)
  s.boss.hp=0
  await flush()
  assert.equal(s.partner.allyTactic.source,'local')
  // 走位命中紫瞳后保持协战。单独按下回锋而未格挡不再续时。
  s.time=5
  Object.assign(s.twin,{x:s.player.x,z:s.player.z-2})
  for(let i=0;i<12;i++)stepDuoBattle(s,[{x:0,z:-1,attack:true},brain.input(s)],1/60)
  assert.ok(s.teamwork.led)
  s.time=10
  brain.input(s)
  await flush()
  assert.equal(observations[1].twin,false)
  assert.equal(s.partner.allyTactic.source,'model')
  assert.equal(s.partner.allyTactic.choice,1)
})
