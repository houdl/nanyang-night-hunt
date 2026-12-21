import type { Battle } from '../game/combat'
import type { Party } from '../game/duo'

// 进房或切关时服务器仍可能推帧。只保留最新快照，进场后由战斗循环接管。
export function bufferParty(party:Party,first:Battle,onClose:(message:string)=>void) {
  let latest=first, closed=false
  const release=()=>{
    party.update=party.usage=party.ended=undefined
    return latest
  }
  party.update=next=>{
    if(!next)return
    next.agentUsage??=latest.agentUsage
    latest=next
  }
  party.usage=value=>{latest.agentUsage=value}
  party.ended=reason=>{
    closed=true
    release()
    onClose(reason)
  }
  return { take:release, get closed(){return closed}, get stage(){return latest.lake?4:latest.stilts?3:latest.alley?2:1} }
}

// 营地和战斗共用首屏。只有最近一次显示它的场景可以结束当前遮罩。
let generation=0

export function showLoading(message:string,steps=5) {
  const cover=document.getElementById('game-loading')!
  const camp=document.querySelector('main')!
  const id=++generation
  camp.inert=true
  const text=document.getElementById('loading-message')!
  const retry=document.getElementById('loading-retry')!
  const progress=document.getElementById('loading-progress') as HTMLProgressElement
  let done=1
  progress.max=steps
  progress.value=done
  text.textContent=message
  retry.hidden=true
  cover.hidden=false
  const slow=setTimeout(()=>{
    if(generation===id && !cover.hidden)retry.hidden=false
  },15000)
  const finish=()=>{
    clearTimeout(slow)
    if(generation!==id || cover.hidden)return
    progress.value=progress.max
    cover.dispatchEvent(new Event('game-ready'))
    cover.hidden=true
    camp.inert=false
  }
  finish.step=(message:string)=>{
    if(generation!==id || cover.hidden)return
    text.textContent=message
    progress.value=++done
  }
  return finish
}

// 后台标签可能停发动画帧，不能因此卡住启动。
export function afterLoadingFrame():Promise<void> {
  if(document.hidden)return Promise.resolve()
  return new Promise(resolve=>{
    const frame=requestAnimationFrame(()=>setTimeout(done,0))
    const fallback=setTimeout(done,120)
    function done() {
      clearTimeout(fallback)
      cancelAnimationFrame(frame)
      resolve()
    }
  })
}
