import assert from 'node:assert/strict'
import test from 'node:test'
import { frameMeter, linkQuality, performanceHud } from '../src/ui/performanceHud.ts'

test('帧率与战况接收率独立统计，等待开场、切后台和重连不混入下一次采样',()=>{
  const meter=frameMeter()
  meter.frame(0,false)
  meter.packet()
  meter.frame(1000,false)
  assert.equal(meter.hz,undefined)
  assert.equal(meter.frame(1100,true),true)
  for(let i=1;i<=60;i++) {
    if(i%3===0)meter.packet()
    assert.equal(meter.frame(1100+i*1000/60,true),i===60)
  }
  assert.deepEqual([meter.fps,meter.hz],[60,20])
  for(let i=1;i<=30;i++)meter.frame(2100+i*1000/30,true)
  assert.deepEqual([meter.fps,meter.hz],[30,0])
  meter.packet()
  meter.reset()
  meter.frame(90000,true)
  assert.deepEqual([meter.fps,meter.hz],[undefined,undefined])
  for(let i=1;i<=4;i++) {
    meter.packet()
    meter.frame(90000+i*300,true)
  }
  assert.deepEqual([meter.fps,meter.hz],[3,3])
  meter.frame(92000,false)
  assert.equal(meter.hz,undefined)
})

const duo=()=>({online:true,seat:1,room:{connected:[true,true],stage:1,phase:'active'}})
test('区分无采样、真实零延迟、网络波动、暂停等候、雨巷托管和本人掉线',()=>{
  const party=duo()
  const quality=(hz=20)=>linkQuality(party,hz).text
  assert.equal(linkQuality(undefined,undefined).text,'本地运行')
  assert.equal(quality(),'测速中')
  party.rttMs=0
  assert.equal(quality(),'连接良好')
  assert.equal(quality(14),'同步波动')
  party.rttMs=100
  assert.equal(quality(),'延迟偏高')
  party.rttMs=200
  assert.equal(quality(),'延迟较高')
  assert.equal(quality(0),'同步中断')
  party.room.connected[0]=false
  assert.equal(quality(0),'等待队友')
  party.room.stage=2
  assert.equal(quality(),'AI 托管')
  party.room.phase='intro'
  assert.equal(quality(),'等待队友')
  party.online=false
  assert.equal(quality(),'正在重连')
})

test('性能面板关闭时停止采样，跨关保持开关，单人不显示虚构延迟或同步率',t=>{
  const fields={}
  const panel={querySelector(selector) {
    const name=selector.split('"')[1]
    return fields[name]??={dataset:{},classList:{toggle(){}}}
  }}
  const button={setAttribute(key,value){this[key]=value}}
  const stage={textContent:'村口夜市'}
  const root={querySelector:key=>({'#performance':panel,'#performance-toggle':button,'#stage-name':stage})[key]}
  const party=duo()
  let draws=0
  const hud=performanceHud(root,party,()=>{draws++;return .875},true)
  t.after(()=>{if(!panel.hidden)button.onclick()})
  hud.frame(0,true)
  hud.packet()
  hud.frame(1000,true)
  assert.equal(draws,0)
  button.onclick()
  assert.equal(button['aria-expanded'],'true')
  assert.equal(fields.stage.textContent,'村口夜市')
  assert.equal(fields.scale.textContent,'87.5')
  assert.equal(fields.seats.textContent,'2/2 在线')
  hud.frame(1100,true)
  party.rttMs=0
  for(let i=1;i<=20;i++) {
    hud.packet()
    hud.frame(1100+i*50,true)
  }
  assert.equal(fields.rtt.textContent,'0')
  assert.equal(fields.hz.textContent,'20')
  party.online=false
  hud.reset()
  hud.frame(2150,false)
  assert.equal(fields.rtt.textContent,'—')
  assert.equal(fields.status.textContent,'正在重连')
  stage.textContent='雨后巷道'
  const local=performanceHud(root,undefined,()=>1,true)
  assert.equal(panel.hidden,false)
  assert.equal(fields.stage.textContent,'雨后巷道')
  assert.equal(fields.seats.textContent,'单人 + AI')
  assert.equal(fields.status.textContent,'本地运行')
  assert.equal(fields.hz.textContent,'—')
  local.toggle()
  assert.equal(button['aria-expanded'],'false')
  assert.equal(panel.hidden,true)
})
