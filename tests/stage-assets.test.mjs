import assert from 'node:assert/strict'
import test from 'node:test'
import { preloadStage, stageAssets } from '../src/scene/stageAssets.js'

test('直达终章、联战切关和双人重复进场共用加载任务，彼此不覆盖资源',async()=>{
  for(const stage of [0,1.5,7,'2'])await assert.rejects(preloadStage(stage),RangeError)
  assert.throws(()=>stageAssets(4),/preloadStage/)
  const lake=preloadStage(4)
  assert.equal(preloadStage(4),lake)
  assert.equal(await lake,undefined)
  const last=stageAssets(4)
  assert.equal(typeof last.createNaga,'function')
  assert.equal(typeof last.lakeCamera,'function')
  assert.equal(last.aidEffects,undefined)
  for(const stage of [1,2,3])assert.throws(()=>stageAssets(stage),/preloadStage/)
  await Promise.all([2,1,3,1].map(preloadStage))
  const [market,alley,stilts]=[1,2,3].map(stageAssets)
  assert.equal(stageAssets(4),last)
  assert.equal(preloadStage(4),lake)
  assert.equal(new Set([market,alley,stilts,last].map(m=>m.createScenery)).size,4)
  // 夜市可召油鬼仔、雨巷可带入存活小鬼；其余援军只需要头部工厂。
  assert.equal(market.createMinyak,alley.createMinyak)
  assert.equal(market.createToyol,alley.createToyol)
  assert.equal(alley.aidEffects,stilts.aidEffects)
  assert.equal(alley.createGuestHead.name,'createPenanggalHead')
  assert.equal(stilts.createGuestHead.name,'createNagaHead')
  for(const stage of [5,6]) {
    assert.throws(()=>stageAssets(stage),/preloadStage/)
    await preloadStage(stage)
    assert.equal(typeof stageAssets(stage).createWildBoss,'function')
    assert.equal(typeof stageAssets(stage).createScenery,'function')
  }
  assert.notEqual(stageAssets(5).createWildBoss,stageAssets(6).createWildBoss)
  assert.equal(alley.createPenanggal,undefined)
  assert.equal(stilts.createNaga,undefined)
})
