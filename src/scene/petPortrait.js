import * as T from 'three'
import { createSpiritModel } from './spirit.js'
import { contactShadow, disposeModel } from './surfaces.js'

// 按各模型旋转一周的轮廓留边。重心向长尾一侧偏移，转到侧面时尾尖也不会裁掉。
const poses={
  pendekar:{center:.54, lift:1.35, yaw:.81, offset:.17, halfWidth:1.02, halfHeight:.68},
  healer:  {center:.54, lift:1.35, yaw:.81, offset:0, halfWidth:.90, halfHeight:.68},
  bomoh:   {center:-.035, lift:.46, yaw:.14, offset:.24, halfWidth:1.08, halfHeight:.91},
  ranger:  {center:.11, lift:.86, yaw:1.11, offset:.089, halfWidth:.90, halfHeight:.69},
}

// 成长弹窗独占一个短生命周期的画布，光源和底色与营地分开。
export function petPortrait(canvas,kind) {
  const context=canvas.getContext('webgl2',{antialias:true,alpha:true})
  if(!context)return ()=>{}
  const renderer=new T.WebGLRenderer({canvas,context,antialias:true,alpha:true})
  renderer.setClearColor(0x000000,0)
  const scene=new T.Scene()
  const camera=new T.OrthographicCamera(-1,1,1,-1,.1,25)
  const {model,animate}=createSpiritModel(kind)
  if(kind==='pendekar' || kind==='healer')model.add(contactShadow(1.63,.035))
  const pose=poses[kind],{center,lift,halfWidth,halfHeight}=pose
  camera.position.set(0,center+lift,7)
  camera.lookAt(0,center,0)
  const sun=new T.DirectionalLight(0xffe3c2,2.43)
  sun.position.set(-3,5,4)
  const rim=new T.DirectionalLight(0x7ef7ff,3.46)
  rim.position.set(3,4,-4)
  scene.add(model,sun,rim,new T.HemisphereLight(0xfff1d9,0x83a3cb,1.59))
  const motion=matchMedia('(prefers-reduced-motion: reduce)')
  let yaw=pose.yaw,swayStart=performance.now()
  let pointer=null,x=0,frame=0,last=0,visible=false,disposed=false
  function draw(now=performance.now()){
    if(!visible)return
    const time=motion.matches ? 0 : now*.001
    animate(time,motion.matches,0,0)
    const sway=pointer===null && !motion.matches ? .118*Math.sin((now-swayStart)*.00109) : 0
    model.rotation.y=yaw+sway
    model.position.x=pose.offset*Math.sin(model.rotation.y)
    if(kind==='bomoh')model.position.y=.042*Math.sin(time*3.67)
    renderer.render(scene,camera)
    last=now
  }
  function loop(now) {
    if(now-last>=32)draw(now)
    frame=requestAnimationFrame(loop)
  }
  function resize(){
    if(disposed)return
    cancelAnimationFrame(frame)
    const w=canvas.clientWidth,h=canvas.clientHeight
    visible=!!(w && h && !document.hidden)
    if(!visible)return
    const aspect=w/h
    const half=Math.max(halfHeight,halfWidth/aspect)
    camera.left=-half*aspect
    camera.right=half*aspect
    camera.top=half
    camera.bottom=-half
    camera.updateProjectionMatrix()
    renderer.setPixelRatio(Math.min(devicePixelRatio,2))
    renderer.setSize(w,h,false)
    draw()
    if(!motion.matches)frame=requestAnimationFrame(loop)
  }
  function start(event){
    if(pointer!==null || event.button!==0)return
    yaw=model.rotation.y
    pointer=event.pointerId
    x=event.clientX
    canvas.setPointerCapture(pointer)
  }
  function move(event){
    if(event.pointerId!==pointer)return
    yaw+=(event.clientX-x)*Math.PI*2/Math.max(1,canvas.clientWidth)
    x=event.clientX
    draw()
  }
  function stop(event){
    if(event.pointerId!==pointer)return
    pointer=null
    swayStart=performance.now()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  const oldTouch=canvas.style.touchAction
  canvas.style.touchAction='none'
  canvas.addEventListener('pointerdown',start)
  canvas.addEventListener('pointermove',move)
  canvas.addEventListener('lostpointercapture',stop)
  motion.addEventListener('change',resize)
  document.addEventListener('visibilitychange',resize)
  resize()
  return ()=>{
    if(disposed)return
    disposed=true
    visible=false
    cancelAnimationFrame(frame)
    observer.disconnect()
    motion.removeEventListener('change',resize)
    document.removeEventListener('visibilitychange',resize)
    canvas.removeEventListener('pointerdown',start)
    canvas.removeEventListener('pointermove',move)
    canvas.removeEventListener('lostpointercapture',stop)
    if(pointer!==null && canvas.hasPointerCapture(pointer))canvas.releasePointerCapture(pointer)
    canvas.style.touchAction=oldTouch
    disposeModel(scene)
    renderer.dispose()
  }
}
