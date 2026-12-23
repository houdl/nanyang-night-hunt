import type { mountHunt } from './hunt'
import type { Stage } from '../game/progress'
import { nightRoute } from '../game/nightRoute'
import { preloadStage } from '../scene/stageAssets.js'
import { afterLoadingFrame, bufferParty, showLoading } from './loading'

// 预取与点击出发共用同一个任务，防止第二次 import 越过仍在下载的战斗样式。
let pending:Promise<typeof import('./hunt')>|undefined
function engine() {
  return pending??=import('./hunt').catch(error=>{
    pending=undefined
    throw error
  })
}

// 只预取代码。实际进场才创建 WebGL 上下文、战斗状态和音效。
export function warmHunt(stage:Stage) {
  const net=(navigator as Navigator & {connection?:{saveData?:boolean,effectiveType?:string}}).connection
  if(net?.saveData || net?.effectiveType?.includes('2g'))return
  void Promise.all([engine(),preloadStage(stage)]).catch(()=>{ /* 出发时再报告错误 */ })
}

export function warmNext(stage:Stage) {
  const next=nightRoute.find(entry=>entry.stage===stage+1)
  if(next && stage!==4)warmHunt(next.stage)
}

export async function enterHunt(...args:Parameters<typeof mountHunt>) {
  const [outfit,sound,leave,group,stage=1,pursuit,prior]=args
  const duo=typeof group==='object'?group:undefined
  performance.clearMarks('hunt-start')
  performance.clearMarks('hunt-first-frame')
  performance.mark('hunt-start')
  const name=nightRoute[stage-1].name
  const finish=showLoading('正在进入'+name)
  const back=(message:string)=>{
    finish()
    leave()
    document.getElementById('notice')!.textContent=message
  }
  const buffer=duo && bufferParty(duo.party,duo.first,back)
  try {
    const [{mountHunt}]=await Promise.all([
      engine().then(module=>{ finish.step('战斗系统已就绪'); return module }),
      preloadStage(stage).then(()=>finish.step(name+'场景已就绪')),
      afterLoadingFrame(),
    ])
    if(buffer?.closed)return
    finish.step('正在绘制'+name)
    await afterLoadingFrame()
    if(buffer?.closed)return
    // 恢复席位时，首领可能已逃入下一关，以房间最后一帧为准。
    let current=stage
    while(buffer && !buffer.closed && current!==buffer.stage) {
      current=buffer.stage
      await preloadStage(current)
    }
    if(buffer?.closed)return
    const room=duo && buffer ? {...duo,first:buffer.take()} : group
    mountHunt(outfit,sound,leave,room,current,pursuit,prior)
    performance.mark('hunt-first-frame')
  } catch (error) {
    if(buffer?.closed)return
    buffer?.take()
    console.error(error)
    back('无法进入场景，请检查网络和 WebGL 支持后刷新')
  } finally {
    finish()
  }
}
