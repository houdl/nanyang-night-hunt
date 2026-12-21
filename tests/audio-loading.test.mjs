import assert from 'node:assert/strict'
import test from 'node:test'
import { setImmediate as flush } from 'node:timers/promises'
import { gameAudio } from '../src/audio/gameAudio.ts'

// 不需要音频设备或真实网络。模拟尚未授予的播放权限和任意顺序返回的两个模块。
function setup(t,{off=false,unsupported=false,suspended=false,mixer,cues,resume}={}) {
  const log=[],intervals=new Map(),timeouts=new Map()
  let id=0
  const calls=name=>log.filter(([key])=>name===key).map(([,value])=>value)
  const document=Object.assign(new EventTarget(),{hidden:false})
  const button={setAttribute(k,v){this[k]=v},contains(node){return node===this}}
  class Context {
    constructor(){this.state=suspended?'suspended':'running';this.currentTime=1;log.push(['ctx',this])}
    resume(){
      log.push(['resume'])
      if(resume)return resume(this)
      this.state='running'
      return Promise.resolve()
    }
    async suspend(){log.push(['suspend']);this.state='suspended'}
  }
  const window={
    AudioContext:unsupported?undefined:Context,
    setInterval(fn){intervals.set(++id,fn);return id},clearInterval(key){intervals.delete(key)},
    setTimeout(fn){timeouts.set(++id,fn);return id},clearTimeout(key){timeouts.delete(key)},
  }
  const localStorage={getItem:()=>off?'off':null,setItem:(key,value)=>log.push(['storage',value])}
  for(const [name,value] of Object.entries({window,document,localStorage,KeyboardEvent:class extends Event{}})){
    const old=Object.getOwnPropertyDescriptor(globalThis,name)
    Object.defineProperty(globalThis,name,{value,configurable:true})
    t.after(()=>old?Object.defineProperty(globalThis,name,old):delete globalThis[name])
  }
  const mix={
    scene:(...args)=>log.push(['scene',args]),effect:id=>log.push(['effect',id]),
    volume:n=>log.push(['volume',n]),schedule:n=>log.push(['schedule',n]),
    warm:()=>log.push(['warm']),stop:()=>log.push(['stop']),
  }
  const mixerModule={createMixer(ctx){log.push(['create',ctx]);return mix}}
  const cuesModule={combatCues(play){log.push(['initCues']);return s=>play(s.sound)}}
  const audio=gameAudio(button,{
    async mixer(){log.push(['mixer']);return mixer?mixer(mixerModule):mixerModule},
    async cues(){log.push(['cues']);return cues?cues(cuesModule):cuesModule},
  })
  const gesture=()=>document.dispatchEvent(new Event('pointerdown'))
  const hide=hidden=>{document.hidden=hidden;document.dispatchEvent(new Event('visibilitychange'))}
  return {audio,button,gesture,hide,calls,intervals,timeouts}
}

for(const unsupported of [true,false]) {
  test((unsupported?'设备不支持 Web Audio':'已保存静音设置')+'时不申请设备或加载模块',async t=>{
    const {audio,button,gesture,calls}=setup(t,{unsupported,off:!unsupported})
    audio.scene('market','intro')
    gesture()
    audio.frame({status:'playing',boss:{hp:100}},0)
    await flush()
    assert.equal(button['aria-pressed'],'false')
    assert.equal(!!button.hidden,unsupported)
    for(const key of ['ctx','mixer','cues'])assert.equal(calls(key).length,0)
  })
}

test('自动播放受阻后，手势内同步恢复同一设备，营地只加载混音器',async t=>{
  let granted=false
  const {audio,gesture,calls,intervals,button}=setup(t,{suspended:true,resume(ctx){
    if(!granted)return Promise.reject(new DOMException('blocked','NotAllowedError'))
    ctx.state='running'
    return Promise.resolve()
  }})
  await flush()
  assert.equal(button['aria-pressed'],'true')
  assert.equal(calls('mixer').length,0)
  granted=true
  gesture()
  assert.equal(calls('resume').length,2)
  assert.equal(calls('mixer').length,0)
  gesture()
  await flush()
  assert.equal(calls('ctx').length,1)
  assert.deepEqual(calls('create'),calls('ctx'))
  assert.equal(calls('mixer').length,1)
  assert.equal(intervals.size,1)
  assert.deepEqual(calls('scene'),[['camp','ready']])
  assert.equal(calls('cues').length,0)
  audio.scene('market','intro')
  await flush()
  assert.equal(calls('cues').length,1)
})

test('初次自动播放的请求一直挂起时，后续手势可以直接解锁并只启动一次',async t=>{
  const first=Promise.withResolvers()
  let attempts=0
  const {gesture,calls,intervals}=setup(t,{suspended:true,resume(ctx){
    if(++attempts===1)return first.promise
    ctx.state='running'
    return Promise.resolve()
  }})
  gesture()
  assert.equal(attempts,2)
  await flush()
  assert.equal(intervals.size,1)
  first.resolve()
  await flush()
  assert.equal(intervals.size,1)
  assert.equal(calls('create').length,1)
})

test('加载过程中快速开关、换关和暂停只初始化一次，按最新场景和音量播放',async t=>{
  const pending=Promise.withResolvers()
  const {audio,button,gesture,calls,intervals,timeouts}=setup(t,{mixer:async m=>{await pending.promise;return m}})
  button.onclick()
  audio.scene('alley','ready')
  audio.menu(true)
  audio.frame({status:'playing',boss:{hp:10,enraged:true}},0)
  button.onclick()
  gesture()
  button.onclick()
  button.onclick()
  await flush()
  assert.equal(calls('mixer').length,1)
  assert.equal(calls('cues').length,1)
  assert.equal(intervals.size,0)
  pending.resolve()
  await flush()
  assert.equal(intervals.size,1)
  assert.equal(timeouts.size,0)
  assert.deepEqual(calls('storage'),['off','on','off','on'])
  assert.deepEqual(calls('scene'),[['alley','rage']])
  assert.deepEqual(calls('volume'),[.19])
  audio.play('hit')
  audio.menu(false)
  audio.play('guard')
  assert.deepEqual(calls('effect'),['guard'])
  assert.deepEqual(calls('volume'),[.19,1])
})

test('后台标签页收到迟到模块仍保持安静，返回前台只启动一组调度',async t=>{
  const pending=Promise.withResolvers()
  const {audio,calls,hide,intervals,timeouts}=setup(t,{mixer:async m=>{await pending.promise;return m}})
  hide(true)
  pending.resolve()
  await flush()
  assert.equal(intervals.size,0)
  assert.equal(calls('create').length,0)
  for(const fn of timeouts.values())fn()
  assert.equal(calls('suspend').length,1)
  hide(false)
  await flush()
  assert.equal(intervals.size,1)
  assert.equal(calls('create').length,1)
  hide(true)
  audio.play('hit')
  assert.equal(intervals.size,0)
  assert.equal(calls('effect').length,0)
  assert.equal(calls('stop').length,1)
  hide(false)
  assert.equal(calls('create').length,1)
  assert.equal(intervals.size,1)
})

test('混音器下载失败可重试，战斗音效失败不影响音乐，迟到的音效不回放旧帧',async t=>{
  const warnings=t.mock.method(console,'warn',()=>{})
  const pending=Promise.withResolvers()
  let retryMixer=false,retryCues=false
  const {audio,button,intervals,calls}=setup(t,{
    mixer(m){if(!retryMixer)throw Error('mixer');return m},
    async cues(m){if(!retryCues)throw Error('cues');await pending.promise;return m},
  })
  await flush()
  assert.equal(button['aria-pressed'],'false')
  retryMixer=true
  button.onclick()
  await flush()
  audio.scene('market','intro')
  await flush()
  assert.equal(button['aria-pressed'],'true')
  assert.equal(intervals.size,1)
  assert.equal(warnings.mock.callCount(),2)
  retryCues=true
  audio.scene('lake','ready')
  audio.frame({status:'playing',boss:{hp:30},sound:'hit'},0)
  pending.resolve()
  await flush()
  assert.deepEqual(calls('effect'),[])
  audio.frame({status:'won',sound:'guard'},0)
  assert.deepEqual(calls('effect'),['guard'])
  assert.deepEqual(calls('scene').at(-1),['lake','won'])
})
