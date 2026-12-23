import { Vector3 } from 'three'

const scales=[1,.875,.75]

// 投影、方向提示和交互按钮共用 CSS 尺寸。HUD 写入样式后不再逐次回读画布布局。
export function arenaViewport(canvas,camera,renderer,portraitShift=.06) {
  const point=new Vector3()
  const viewport={width:0,height:0}
  let ratio=0,level=0
  let elapsed=0,frames=0,slow=0,fast=0,last=0
  function clearSample() {
    elapsed=frames=slow=fast=0
  }
  function applySize() {
    // 只改变 3D 绘制缓冲。相机、HUD 和交互坐标仍用原始 CSS 像素。
    renderer.setDrawingBufferSize(viewport.width,viewport.height,ratio*scales[level])
  }
  function adapt(dt,active=true,now=performance.now()) {
    // 主循环将 dt 截至 100ms，因此用真实间隔辨别后台唤醒和暂停后的第一帧。
    const gap=now-last
    last=now
    if(!active || !ratio || !(dt>0) || dt>.25 || gap>250)return clearSample()
    elapsed+=dt
    frames++
    if(elapsed<.25-1e-9)return
    // 连续短窗口确认趋势。35–52 FPS 维持当前档，升档比降档更保守。
    const fps=frames/elapsed
    slow=fps<35-1e-9 && level<scales.length-1 ? slow+elapsed : 0
    fast=fps>=52-1e-9 && level>0 ? fast+elapsed : 0
    elapsed=frames=0
    if(slow>1.5+1e-9)level++
    else if(fast>=5-1e-9)level--
    else return
    clearSample()
    applySize()
  }
  function resize() {
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(!w || !h)return
    const dpr=Math.min(devicePixelRatio,1.6,Math.sqrt(2600000/(w*h)))
    if(w===viewport.width && h===viewport.height && ratio===dpr)return
    viewport.width=w
    viewport.height=h
    ratio=dpr
    camera.aspect=w/h
    if(camera.aspect<.85)camera.setViewOffset(w,h,0,portraitShift*h,w,h)
    else camera.clearViewOffset()
    // 一次应用像素比和尺寸。setPixelRatio 本身也会重建绘制缓冲。
    clearSample()
    applySize()
  }
  function project({x,z},height) {
    point.set(x,height,z).project(camera)
    return [(point.x+1)*.5*viewport.width,(1-point.y)*.5*viewport.height]
  }
  return {viewport,resize,project,adapt,renderScale:()=>scales[level]}
}
