import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readBest, recordWin, stageKey } from '../src/game/progress.ts'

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

test('禁用存储时读取和结算不抛出异常', t => {
  const blocked = () => { throw new Error('unavailable') }
  withStore(t, {getItem: blocked, setItem: blocked})
  assert.equal(readBest(), null)
  assert.equal(recordWin(10), null)
})
