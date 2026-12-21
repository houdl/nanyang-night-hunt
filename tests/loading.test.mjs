import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import test from 'node:test'
import {runInNewContext} from 'node:vm'
import {afterLoadingFrame,showLoading} from '../src/ui/loading.ts'

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8')
const boot=html.match(/<script>([\s\S]*?)<\/script>/)[1]

function startup(t) {
  const window=new EventTarget(),cover=new EventTarget(),camp={inert:true}
  const retry={hidden:true},message={textContent:'正在加载游戏'}
  const elements={'game-loading':cover,'loading-retry':retry,'loading-message':message}
  const document={hidden:false,getElementById:id=>elements[id],querySelector:s=>s==='main'?camp:null}
  globalThis.document=document
  t.after(()=>{delete globalThis.document})
  const location={reload:t.mock.fn()}
  let timeout
  runInNewContext(boot,{document,window,location,
    setTimeout:fn=>{timeout=fn},clearTimeout:()=>{timeout=undefined}})
  return {document,window,location,cover,retry,message,camp,timeout:()=>timeout?.()}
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
