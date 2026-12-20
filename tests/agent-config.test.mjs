import assert from 'node:assert/strict'
import test from 'node:test'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {readPetModel} from '../server/pet.mjs'

const direct={MODEL_BASE_URL:'https://example.invalid/v1/',MODEL_NAME:'example',MODEL_API_KEY:'test-only'}
const expected={endpoint:'https://example.invalid/v1/chat/completions',model:'example',key:'test-only'}

test('三个模型参数可独立启用服务，地址仅接受不含凭据和查询参数的 HTTPS 根路径',()=>{
  assert.deepEqual(readPetModel(undefined,direct),expected)
  for(const base of ['http://example.invalid','https://user@example.invalid','https://example.invalid/?q=1',
    'https://example.invalid/#hash','invalid']) {
    assert.equal(readPetModel(undefined,{...direct,MODEL_BASE_URL:base}),undefined)
  }
})

test('兼容旧配置文件，项目参数优先，缺项和明确留空都不能混用旧凭据',t=>{
  const dir=mkdtempSync(join(tmpdir(),'night-hunt-model-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'old.env')
  writeFileSync(path,'MODEL_BASE_URL=https://old.invalid/v1\nMODEL_NAME=old\nMODEL_API_KEY=old-test-only\n')
  assert.deepEqual(readPetModel(path),{endpoint:'https://old.invalid/v1/chat/completions',model:'old',key:'old-test-only'})
  assert.deepEqual(readPetModel(path,direct),expected)
  for(const key of Object.keys(direct)) {
    const partial={...direct}
    delete partial[key]
    assert.equal(readPetModel(path,partial),undefined)
    assert.equal(readPetModel(path,{...direct,[key]:'  '}),undefined)
  }
  assert.equal(readPetModel(path,{MODEL_API_KEY:''}),undefined)
})
