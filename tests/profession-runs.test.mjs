import assert from 'node:assert/strict'
import test from 'node:test'
import {
  KITS, allyInput, bosses, companionFor, createAlleyBattle, createBattle,
  createDuoBattle, stepBattle, stepDuoBattle,
} from '../src/game/combat.ts'

const jobs=Object.keys(KITS)
const idle={x:0, z:0}

test('游侠只绕圈按住 J 时，两个方向都会被小鬼预判截击',()=>{
  for(const direction of [1,-1]) {
    const s=createBattle({job:'ranger',opening:true})
    let hits=0, blink=false
    for(let i=0;i<60*60 && s.status==='playing';i++){
      const p=s.player,angle=Math.atan2(p.x,p.z)
      stepBattle(s,{x:direction*Math.cos(angle),z:-direction*Math.sin(angle),attack:true},1/60)
      if(s.events.some(e=>e.type==='cast' && e.skill==='blink')) blink=true
      if(s.events.some(e=>e.type==='hit' && e.target==='player')) hits++
    }
    assert.ok(blink && hits>=3)
    assert.equal(s.status,'lost')
  }
})

// 只使用普通玩家能发出的指令，全程不修改血量、位置、冷却或敌人状态。
function controls(state,p) {
  const b=bosses(state)[p.targetBoss ?? 0]
  const distance=Math.hypot(b.x-p.x,b.z-p.z)
  const melee=p.job==='pendekar'
  const advance=distance>(melee ? 1.5 : KITS[p.job].range-1)
  const danger=b.action==='windup' && b.progress>.78
  const ready=!state.shades.length && (!state.alley || state.time>2.5)
  return {
    attack:true,
    x:advance ? (b.x-p.x)/distance : 0,
    z:advance ? (b.z-p.z)/distance : 0,
    interact:!!state.alley && state.time===0,
    dodge:!melee && danger && !p.dodgeCd,
    counter:!p.counterCd && (melee ? danger : p.job==='healer' ? p.hp<90 : ready),
    dash:!p.dashCd && (melee ? state.time===0 || (distance>3 && (!state.alley || b.action==='stunned')) : ready),
  }
}

function play(state, mode='human') {
  while(state.status==='playing' && state.time<95) {
    const player=mode==='idle' ? {...idle,interact:state.time===0} : controls(state,state.player)
    if (!state.partner) stepBattle(state,player,1/60)
    else {
      const other=mode==='human' ? controls(state,state.partner) : allyInput(state,1)
      stepDuoBattle(state,[player,other],1/60)
    }
  }
  const label=[state.alley ? '雨后巷道' : '村口夜市', state.player.job, state.partner?.job,mode].join(' ')
  assert.equal(state.status,mode==='idle' ? 'lost' : 'won',label)
  assert.equal(state.shots.length,0,label)
  assert.equal(state.fields.length,0,label)
  if(!state.alley) assert.equal(state.shattered,3,label)
}

for(const job of jobs) {
  test(job+' 单人首关能破阵通关，第二关搭配互补 AI 可以取胜，单拉一次绳无法挂机取胜',()=>{
    play(createBattle({job,opening:true}))
    const partner=companionFor(job)
    assert.notEqual(partner,job)
    assert.equal(companionFor(partner),job)
    play(createAlleyBattle(job,partner),'ai')
    play(createAlleyBattle(job,partner),'idle')
  })
  test(job+' 带四种不同职业的队友都能击败双小鬼和油鬼仔',()=>{
    for(const other of jobs) {
      play(createDuoBattle(job,other))
      play(createAlleyBattle(job,other))
    }
  })
}
