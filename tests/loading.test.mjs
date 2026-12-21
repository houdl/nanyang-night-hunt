import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {afterLoadingFrame,bufferParty,showLoading} from '../src/ui/loading.ts'

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
const boot=html.match(/<script>([\s\S]*?)<\/script>/)[1]

function startup(t) {
  const window=new EventTarget(),cover=new EventTarget(),camp={inert:true}
  const retry={hidden:true},message={textContent:'正在加载游戏'}
  const progress={}
  const elements={'loading-progress':progress,'game-loading':cover,'loading-retry':retry,'loading-message':message}
  const document={hidden:false,getElementById:id=>elements[id],querySelector:s=>s==='main'?camp:null}
  globalThis.document=document
  t.after(()=>{delete globalThis.document})
  const location={reload:t.mock.fn()}
  let timeout
  runInNewContext(boot,{document,window,location,
    setTimeout:fn=>{timeout=fn},clearTimeout:()=>{timeout=undefined}})
  return {document,window,location,cover,retry,message,camp,progress,timeout:()=>timeout?.()}
}

test('主模块未下载时首屏自带提示，超时可重试，迟到的初始化仍可正常退场',t=>{
  assert.ok(html.indexOf('id="game-loading"')<html.indexOf('href="/src/style.css"'))
  assert.ok(html.indexOf(boot)<html.indexOf('src="/src/main.ts"'))
  const {timeout,retry,message,location,camp,cover}=startup(t)
  timeout()
  assert.equal(retry.hidden,false)
  assert.match(message.textContent,/继续等待/)
  retry.onclick()
  assert.equal(location.reload.mock.callCount(),1)
  showLoading('正在准备角色与灵宠')()
  assert.equal(cover.hidden,true)
  assert.equal(camp.inert,false)
})

test('启动报错可直接重试，启动后清理监听，上一幕的回调不能关闭新遮罩',t=>{
  const {window,timeout,retry,message,camp,cover}=startup(t)
  window.dispatchEvent(new Event('error'))
  assert.equal(retry.hidden,false)
  assert.match(message.textContent,/重试/)
  showLoading('营地')()
  const first=showLoading('单人出发')
  const second=showLoading('正在进入村口夜市')
  first()
  window.dispatchEvent(new Event('error'))
  timeout()
  assert.equal(message.textContent,'正在进入村口夜市')
  assert.equal(retry.hidden,true)
  assert.equal(camp.inert,true)
  assert.equal(cover.hidden,false)
  second()
  second()
  assert.equal(cover.hidden,true)
  assert.equal(camp.inert,false)
})

test('出发先给浏览器一次绘制机会，后台或动画帧未到时不会卡住',async t=>{
  const {document}=startup(t)
  let frame,scheduled=0
  globalThis.requestAnimationFrame=fn=>{frame=fn;return ++scheduled}
  globalThis.cancelAnimationFrame=()=>{frame=undefined}
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame})
  const visible=afterLoadingFrame()
  frame()
  await visible
  assert.equal(frame,undefined)
  document.hidden=true
  await afterLoadingFrame()
  assert.equal(scheduled,1)
  document.hidden=false
  await afterLoadingFrame()
  assert.equal(frame,undefined)
  assert.equal(scheduled,2)
})

test('营地与出发分别按已完成的步骤显示进度，过期进度不会覆盖新场景',t=>{
  const {progress,message}=startup(t)
  const camp=showLoading('营地',3)
  assert.deepEqual(progress,{max:3,value:1})
  camp.step('湖景')
  assert.equal(progress.value,2)
  const hunt=showLoading('出发')
  camp.step('过期进度')
  camp()
  assert.equal(message.textContent,'出发')
  assert.deepEqual(progress,{max:5,value:1})
  hunt.step('战斗')
  hunt.step('场景')
  hunt.step('绘制')
  assert.equal(progress.value,4)
  hunt()
  assert.equal(progress.value,5)
})

test('双人加载只交接最新战况，保留过渡期间收到的用量和跨关结果',()=>{
  const party={}
  const buffer=bufferParty(party,{time:2},assert.fail)
  assert.equal(buffer.stage,1)
  party.update({time:3})
  party.usage({total:45})
  party.update()
  party.update({time:0,alley:{}})
  assert.equal(buffer.stage,2)
  assert.deepEqual(buffer.take(),{time:0,alley:{},agentUsage:{total:45}})
  assert.equal(party.update,undefined)
  assert.equal(party.usage,undefined)
  assert.equal(party.ended,undefined)
})

test('房间加载时解散会取消进场并移除临时回调',()=>{
  const party={}
  const ended=[]
  const buffer=bufferParty(party,{time:1},message=>ended.push(message))
  party.ended('队友离开房间')
  assert.equal(buffer.closed,true)
  assert.deepEqual(ended,['队友离开房间'])
  assert.equal(party.update,undefined)
  assert.equal(party.ended,undefined)
})
