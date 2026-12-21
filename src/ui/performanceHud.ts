import type { Party } from '../game/duo'

// 以墙钟计时。慢动作会改变战斗时间，不能用它估计绘制或服务器快照频率。
export function frameMeter() {
  let start:number|undefined
  let frames=0, packets=0, streaming=false
  let fps:number|undefined, hz:number|undefined
  function reset() {
    start=fps=hz=undefined
    frames=packets=0
  }
  function frame(now:number,receiving:boolean) {
    if(receiving!==streaming || start===undefined || now<start) {
      streaming=receiving
      reset()
      start=now
      return true
    }
    frames++
    const elapsed=now-start
    if(elapsed<1000-1e-6)return false
    fps=Math.round(frames*1000/elapsed)
    hz=streaming?Math.round(packets*1000/elapsed):undefined
    start=now
    frames=packets=0
    return true
  }
  return {frame,reset,packet(){if(streaming && start!==undefined)packets++},
    get fps(){return fps},get hz(){return hz}}
}

export function linkQuality(party:Party|undefined,hz:number|undefined) {
  if(!party)return {text:'本地运行',tone:'local'}
  if(!party.online)return {text:'正在重连',tone:'poor'}
  if(!party.room.connected[1-party.seat])
    return {text:party.room.stage===2 && party.room.phase!=='intro'?'AI 托管':'等待队友',tone:'fair'}
  if(hz===0)return {text:'同步中断',tone:'poor'}
  const rtt=party.rttMs
  if(rtt!==undefined && rtt>=200)return {text:'延迟较高',tone:'poor'}
  if(hz!==undefined && hz<15)return {text:'同步波动',tone:'fair'}
  if(rtt===undefined)return {text:'测速中',tone:'local'}
  return rtt>=100 ? {text:'延迟偏高',tone:'fair'} : {text:'连接良好',tone:'good'}
}

// 只在本标签页跨关保留开关。关闭时不采集，不启动额外计时器或心跳。
let open=false
export function performanceHud(root:HTMLElement,party:Party|undefined,renderScale:()=>number,hasPartner:boolean) {
  const meter=frameMeter()
  const toggle=root.querySelector<HTMLButtonElement>('#performance-toggle')!
  const panel=root.querySelector<HTMLElement>('#performance')!
  const field=(name:string)=>panel.querySelector<HTMLElement>('[data-stat="'+name+'"]')!
  const fps=field('fps'), latency=field('rtt'), rate=field('hz'), scale=field('scale')
  const status=field('status'), seats=field('seats')
  field('stage').textContent=root.querySelector('#stage-name')!.textContent
  const set=(node:HTMLElement,value:string)=>{
    if(node.textContent!==value)node.textContent=value
  }
  function render() {
    const rtt=party?.online ? party.rttMs : undefined
    const quality=linkQuality(party,meter.hz)
    const connected=party?.online ? party.room.connected.filter(Boolean).length : 0
    set(seats,party ? connected+'/2 在线' : hasPartner ? '单人 + AI' : '单人')
    set(status,quality.text)
    if(status.dataset.tone!==quality.tone)status.dataset.tone=quality.tone
    set(fps,String(meter.fps??'—'))
    fps.classList.toggle('slow',meter.fps!==undefined && meter.fps<35)
    set(latency,String(rtt??'—'))
    set(rate,String(meter.hz??'—'))
    set(scale,String(renderScale()*100))
  }
  function show(value:boolean) {
    open=value
    panel.hidden=!open
    toggle.setAttribute('aria-expanded',String(open))
    meter.reset()
    if(open)render()
  }
  show(open)
  toggle.onclick=()=>show(!open)
  return {
    toggle(){show(!open)},
    reset:meter.reset,
    packet(){if(open)meter.packet()},
    frame(now:number,active:boolean) {
      if(open && meter.frame(now,active))render()
    },
  }
}
