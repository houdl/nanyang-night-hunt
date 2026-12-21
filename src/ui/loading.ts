// 营地和战斗共用首屏。只有最近一次显示它的场景可以结束当前遮罩。
let generation=0

export function showLoading(message:string) {
  const cover=document.getElementById('game-loading')!
  const camp=document.querySelector('main')!
  const id=++generation
  camp.inert=true
  document.getElementById('loading-message')!.textContent=message
  document.getElementById('loading-retry')!.hidden=true
  cover.hidden=false
  return ()=>{
    if(generation!==id || cover.hidden)return
    cover.dispatchEvent(new Event('game-ready'))
    cover.hidden=true
    camp.inert=false
  }
}

// 只用于营地初始化和单人出发。后台标签可能停发动画帧，不能因此卡住启动。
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
