import * as T from 'three'
import { createSwordsman } from './hunter.js'
import { createSpirit } from './spirit.js'
import { contactShadow, disposeModel } from './surfaces.js'

export function preview(canvas) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha:true })
  if (!context)return null
  const renderer = new T.WebGLRenderer({ canvas, context, alpha:true, antialias:true })
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-3,3,3,-3,0.1,50)
  camera.position.set(0,3.56,10)
  camera.lookAt(0,1.87,0)
  const light = (x,y,z,color,intensity) => {
    const key = new T.DirectionalLight(color,intensity)
    key.position.set(x,y,z)
    scene.add(key)
  }
  scene.add(new T.HemisphereLight(0xffefde,0x799ac0,1.28))
  light(-4,5,5,0xffdfb3,2.4)
  light(4,1,4,0xbcdeff,.89)
  light(3,3,-5,0x72fff8,4.4)
  light(-5,3,-4,0xffcf75,3.2)

  // 环形石台与脚下的接触阴影
  for (const [r,y,h,color] of [[1.56,-.2,.13,'#172731'],[1.46,-.132,.034,'#b18349'],[1.52,-.074,.116,'#284049'],[1.465,-.014,.025,'#39535a']]) {
    const base = new T.Mesh(new T.CylinderGeometry(r,r,h,36),new T.MeshStandardMaterial({color,flatShading:true}))
    base.position.y=y
    scene.add(base)
  }
  const gilding = new T.MeshBasicMaterial({color:'#f3c479'})
  for(const r of [1.15,1.295,1.415]){
    const ring = new T.Mesh(new T.RingGeometry(r-.014,r,64),gilding)
    ring.rotation.x=-Math.PI/2
    scene.add(ring)
  }
  const inlay = new T.InstancedMesh(new T.OctahedronGeometry(1),gilding,48)
  const motif = new T.Object3D()
  for(let i=0;i<inlay.count;i++){
    const a=i*Math.PI/24
    motif.position.set(1.22*Math.sin(a),0,1.22*Math.cos(a))
    motif.rotation.y=a
    motif.scale.set(i%3 ? .025 : .068,.007,i%3 ? .031 : .062)
    motif.updateMatrix()
    inlay.setMatrixAt(i,motif.matrix)
  }
  const shade = contactShadow(2.35,.009)
  scene.add(inlay,shade)

  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
  const idle={ action:'idle', progress:0 }
  let figure, spirit, job, visible=false, frame=0, last=0, revealAt=null, angle=-.23
  function render(now=performance.now()) {
    if(!figure || !visible) return
    if(revealAt!==null){
      const t=reduceMotion.matches ? 1 : T.MathUtils.clamp((now-revealAt)/450,0,1)
      angle=-.23-.65*(1-t)**3
      if(t===1) revealAt=null
    }
    shade.rotation.z=angle
    figure.hero.rotation.y=angle
    figure.update(idle,reduceMotion.matches ? 0 : now/1000)
    spirit.preview(now/1000,reduceMotion.matches,camera.right)
    renderer.render(scene,camera)
    last=now
  }
  function animate(now) {
    frame=0
    if (!visible || !figure || document.hidden || reduceMotion.matches) return
    // 亮相和手动旋转即时响应，静置时降低重绘频率。
    if (revealAt!==null || now-last>=1000/30-1) render(now)
    frame=requestAnimationFrame(animate)
  }
  function refresh() {
    cancelAnimationFrame(frame)
    render()
    if (visible && figure && !document.hidden && !reduceMotion.matches) frame=requestAnimationFrame(animate)
  }
  let width=0,height=0,pixelRatio=0
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    const ratio=Math.min(window.devicePixelRatio,2,Math.sqrt(2600000/(w*h)))
    if(visible && width===w && height===h && ratio===pixelRatio)return
    visible=!!(w && h)
    if (!visible) { cancelAnimationFrame(frame); return }
    width=w
    height=h
    pixelRatio=ratio
    renderer.setDrawingBufferSize(w,h,ratio)
    const half=Math.max(2.64,1.93*h/w)
    camera.left = -half*w/h
    camera.right = -camera.left
    camera.top = half
    camera.bottom = -half
    camera.updateProjectionMatrix()
    refresh()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  document.addEventListener('visibilitychange',refresh)
  reduceMotion.addEventListener('change',refresh)
  function turn(delta) {
    revealAt=null
    angle+=delta
    render()
  }
  let previous
  function update(config) {
    if(previous && previous.job===config.job && previous.cloth===config.cloth &&
      previous.skin===config.skin && previous.weapon===config.weapon)return
    previous=config
    if (figure) {
      scene.remove(figure.hero)
      disposeModel(figure.hero)
    }
    if(!spirit || job!==config.job) {
      if(spirit) {
        scene.remove(spirit.actor)
        disposeModel(spirit.actor)
      }
      spirit=createSpirit(config.job)
      scene.add(spirit.actor)
      revealAt=performance.now()
    }
    job=config.job
    figure=createSwordsman(config,false)
    scene.add(figure.hero)
    refresh()
  }
  return {update,turn}
}
