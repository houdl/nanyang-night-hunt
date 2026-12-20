import assert from 'node:assert/strict'
import test from 'node:test'
import { bosses, createAlleyBattle, createBattle } from '../src/game/combat.ts'
import { advanceAbilityTimers, cast, resolveAbilities } from '../src/game/roles.ts'

// 单独推进技能时钟，避免灵宠自动走位影响阵缘判定。
function castMist(s) {
  const fx={emit(state,p,event) {
    state.events.push({...event,seat:p===state.player ? 0 : 1})
  }}
  s.player.action='castQ'
  cast(s,s.player,s.boss,fx)
  return (dt=0)=>{
    s.events=[]
    s.time+=dt
    advanceAbilityTimers(s,dt,bosses(s))
    resolveAbilities(s,bosses(s),fx)
    return s.events
  }
}

test('主人满血时，回春雾从施放到结束按秒治疗阵缘灵宠，满血后不再触发',()=>{
  const s=createBattle({job:'healer'})
  const pet=s.player.petLife={x:4.6,z:s.player.z,hp:34,maxHp:60,action:'retreat'}
  const tick=castMist(s)
  assert.deepEqual(tick(),[{type:'petHeal',target:'pet',seat:0,amount:6,x:pet.x,z:pet.z}])
  assert.equal(pet.healAt,0)
  assert.deepEqual(tick(.5),[])
  assert.deepEqual([tick(.5),tick(1),tick(1),tick(1)].map(events=>events[0].amount),[6,6,6,2])
  assert.deepEqual([pet.hp,pet.healAt,s.fields.length],[60,4,0])
  assert.deepEqual(tick(1),[])
})

test('双人回春雾独立判断两只灵宠的位置，按主人席位发送治疗事件',()=>{
  const s=createAlleyBattle('healer','ranger')
  const {player:p,partner:ally}=s
  p.hp=89
  ally.hp=70
  ally.x=p.x+5
  const own=p.petLife={x:p.x,z:p.z-4.61,hp:42,maxHp:60,action:'follow'}
  const other=ally.petLife={x:p.x+2,z:p.z-1,hp:59,maxHp:60,action:'evade'}
  const tick=castMist(s)
  assert.deepEqual(tick(),[
    {type:'heal',target:'player',seat:0,amount:6,x:p.x,z:p.z},
    {type:'petHeal',target:'pet',seat:1,amount:1,x:other.x,z:other.z},
  ])
  assert.deepEqual([own.hp,own.healAt,ally.hp,other.hp],[42,undefined,70,60])
  own.z=p.z
  assert.deepEqual(tick(1).map(e=>[e.type,e.seat,e.amount]),[['heal',0,5],['petHeal',0,6]])
  assert.equal(other.healAt,0)
  other.hp=45
  assert.deepEqual(tick(1).map(e=>[e.type,e.seat,e.amount]),[['petHeal',0,6],['petHeal',1,6]])
  assert.deepEqual([own.hp,other.hp,own.healAt,other.healAt],[54,51,2,2])
})

test('回春雾不能复活休养中的灵宠，也不治疗已倒地主人的灵宠',()=>{
  const s=createAlleyBattle('healer','ranger')
  const {player:p,partner:ally}=s
  const own=p.petLife={x:p.x,z:p.z,hp:0,maxHp:60,action:'down',reviveAt:9}
  Object.assign(ally,{hp:0,action:'dead'})
  const other=ally.petLife={x:p.x,z:p.z,hp:32,maxHp:60,action:'follow'}
  const tick=castMist(s)
  assert.deepEqual(tick(),[])
  assert.deepEqual([own.hp,own.healAt,own.reviveAt,other.hp,other.healAt],[0,undefined,9,32,undefined])
})
