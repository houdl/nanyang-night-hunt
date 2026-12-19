import * as T from 'three'
import { createHero } from './hero.js'
import { drawLake } from './lake.js'

export function preview(canvas, lake) {
  const context = canvas.getContext('webgl2', { antialias: true, alpha:true })
  if (!context) {
    drawLake(lake)
    return null
  }
  const renderer = new T.WebGLRenderer({ canvas, context, alpha:true, antialias:true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-3,3,3,-3,0.1,50)
  camera.position.set(0,3.56,10)
  camera.lookAt(0,1.87,0)
  const light = (x,y,z,color,intensity) => {
    const key = new T.DirectionalLight(color,intensity)
    key.position.set(x,y,z)
    scene.add(key)
  }
  scene.add(new T.HemisphereLight(0xffedd4,0x8dabca,1.38))
  light(-4,6,4,0xffe0b2,2.04)
  light(3,3,-5,0x82fff8,3.75)
  light(-5,3,-4,0xffcf75,2.9)

  // 环形石台与脚下的接触阴影
  for (const [r,y,h,color] of [[1.56,-.2,.13,'#172731'],[1.46,-.132,.034,'#b18349'],[1.52,-.074,.116,'#284049'],[1.465,-.014,.025,'#39535a']]) {
    const base = new T.Mesh(new T.CylinderGeometry(r,r,h,36),new T.MeshStandardMaterial({color,flatShading:true}))
    base.position.y=y
    scene.add(base)
  }
  for(const r of [1.22,1.295,1.415]){
    const ring = new T.Mesh(new T.RingGeometry(r-.014,r,64),new T.MeshBasicMaterial({color:'#f3c479'}))
    ring.rotation.x=-Math.PI/2
    scene.add(ring)
  }
  const shade = new T.Mesh(new T.CircleGeometry(.81,36),new T.MeshBasicMaterial({color:'#041223',transparent:true,opacity:.55}))
  shade.rotation.x=-Math.PI/2
  shade.scale.y=.53
  shade.position.y=.003
  scene.add(shade)

  let hero
  let angle=-.23
  function render() {
    if(hero) hero.rotation.y=angle
    renderer.render(scene,camera)
  }
  function resize(){
    const w=canvas.clientWidth,h=canvas.clientHeight
    if (!w || !h) return
    drawLake(lake)
    renderer.setSize(w,h,false)
    const half=Math.max(2.64,1.93*h/w)
    camera.left = -half*w/h
    camera.right = -camera.left
    camera.top = half
    camera.bottom = -half
    camera.updateProjectionMatrix()
    render()
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()

  let frame=0
  const reduceMotion=matchMedia('(prefers-reduced-motion: reduce)')
  function turn(delta) {
    cancelAnimationFrame(frame)
    angle+=delta
    render()
  }
  function update(config) {
    const enter = !hero || hero.name !== config.job
    if (hero) {
      scene.remove(hero)
      hero.children.forEach(child=>{child.geometry.dispose();child.material.dispose()})
    }
    hero=createHero(config)
    hero.name=config.job
    scene.add(hero)
    if(enter && !reduceMotion.matches) {
      cancelAnimationFrame(frame)
      const start=performance.now(), end=-.23
      function reveal(now) {
        const progress=Math.min(1,(now-start)/400)
        angle=end-.65*(1-progress)**3
        render()
        if(progress<1)frame=requestAnimationFrame(reveal)
      }
      frame=requestAnimationFrame(reveal)
    } else render()
  }
  return {update,turn}
}
