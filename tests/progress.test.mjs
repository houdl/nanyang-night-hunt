import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleared, markCleared, previousStage, readBest, recordWin, stageKey } from '../src/game/progress.ts'

function withStore(t, storage) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: storage })
  t.after(() => {
    if (original) Object.defineProperty(globalThis, 'localStorage', original)
    else delete globalThis.localStorage
  })
}

test('首通只保存最佳用时，非法记录不会覆盖有效成绩', t => {
  const bag = new Map([[stageKey, 'bad value'], ['appearance', 'keeper']])
  withStore(t, { getItem: key => bag.get(key), setItem: (key, value) => bag.set(key, value) })
  assert.equal(readBest(), null)
  assert.equal(recordWin(21.1), 21.1)
  assert.equal(recordWin(30), 21.1)
  assert.equal(recordWin(13.9), 13.9)
  for (const time of [0, -1, NaN, Infinity]) assert.equal(recordWin(time), null)
  assert.equal(readBest(), 13.9)
  assert.equal(bag.get('appearance'), 'keeper')
})

test('沿用旧版小鬼通关记录，双人胜利不写入单人用时，两关成绩独立', t => {
  const bag = new Map([[stageKey,'13.5']])
  withStore(t, { getItem:key => bag.get(key), setItem:(key,value) => bag.set(key,value) })
  assert.equal(cleared(1),true)
  assert.equal(cleared(2),false)
  markCleared(2)
  assert.equal(cleared(2),true)
  assert.equal(readBest(2),null)
  assert.equal(recordWin(23.2,2),23.2)
  assert.equal(readBest(2),23.2)
  assert.equal(readBest(1),13.5)
})

test('第三关战绩与旧版记录隔离，双人首通不写最佳时间', t => {
  const bag = new Map([[stageKey,'19'],['nanyang-night-hunt.minyak.v1','21']])
  withStore(t, { getItem:key => bag.get(key), setItem:(key,value) => bag.set(key,value) })
  assert.equal(cleared(3),false)
  markCleared(3)
  assert.equal(cleared(3),true)
  assert.equal(readBest(3),null)
  assert.equal(bag.get('nanyang-night-hunt.cleared.3.v1'),'1')
  assert.equal(recordWin(54.2,3),54.2)
  assert.equal(recordWin(55.4,3),54.2)
  assert.deepEqual([readBest(1),readBest(2),readBest(3)],[19,21,54.2])
})

test('第四关按高脚屋进度解锁，巨龙首通与四关个人最佳分别保存', t => {
  const bag = new Map([[stageKey,'17'],['nanyang-night-hunt.minyak.v1','40'],['nanyang-night-hunt.penanggal.v1','53']])
  withStore(t, { getItem:key => bag.get(key), setItem:(key,value) => bag.set(key,value) })
  assert.deepEqual([1,2,3,4].map(previousStage),[undefined,1,2,3])
  assert.equal(cleared(previousStage(4)),true)
  assert.equal(cleared(4),false)
  markCleared(4)
  assert.equal(cleared(4),true)
  assert.equal(bag.get('nanyang-night-hunt.cleared.4.v1'),'1')
  assert.equal(readBest(4),null)
  assert.equal(recordWin(82,4),82)
  assert.equal(recordWin(86,4),82)
  assert.equal(recordWin(69,4),69)
  assert.equal(bag.get('nanyang-night-hunt.naga.v1'),'69')
  assert.deepEqual([1,2,3,4].map(readBest),[17,40,53,69])
})

test('禁用存储时读取和结算不抛出异常', t => {
  const blocked = () => { throw new Error('unavailable') }
  withStore(t, {getItem: blocked, setItem: blocked})
  assert.equal(readBest(), null)
  assert.equal(recordWin(10), null)
  markCleared(1)
  assert.equal(cleared(1),true)
})

test('独行和带 AI 分开计时，旧的夜市独行与后续关卡 AI 纪录仍可读',t=>{
  const bag=new Map([[stageKey,'45'],['nanyang-night-hunt.minyak.v1','39']])
  withStore(t,{getItem:k=>bag.get(k),setItem:(k,v)=>bag.set(k,v)})
  assert.equal(readBest(1,'solo'),45)
  assert.equal(readBest(1,'ai'),null)
  assert.equal(readBest(2,'solo'),null)
  assert.equal(readBest(2,'ai'),39)
  for(const stage of [1,2,3,4]){
    assert.equal(recordWin(26,stage,'ai'),26)
    assert.equal(recordWin(31,stage,'solo'),31)
    assert.equal(readBest(stage,'ai'),26)
    assert.equal(readBest(stage,'solo'),31)
  }
})

test('两处番外都能直接计时，独行与携 AI 各自保存最佳，不改变四关主线', t => {
  const bag = new Map([[stageKey,'21']])
  withStore(t, { getItem:key => bag.get(key), setItem:(key,value) => bag.set(key,value) })
  for(const stage of [5,6]) {
    assert.equal(previousStage(stage),undefined)
    assert.equal(cleared(stage),false)
    recordWin(stage*10,stage,'solo')
    recordWin(stage*9,stage,'ai')
    assert.equal(cleared(stage),true)
  }
  assert.deepEqual([5,6].map(s=>readBest(s,'solo')),[50,60])
  assert.deepEqual([5,6].map(s=>readBest(s,'ai')),[45,54])
  assert.equal(readBest(1),21)
  assert.equal(readBest(4),null)
})
