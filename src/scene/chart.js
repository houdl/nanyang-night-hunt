import * as T from 'three'
import { mainRoute, nightRoute } from '../game/nightRoute.ts'
import { disposeModel } from './surfaces.js'

// 斜俯视海图。岛屿、建筑、椰林、灯窗和山脊都写入同一批三角面。
export function archipelago() {
  const positions=[],colors=[]
  let seed=4961
  const random=()=> (seed=seed*16807%2147483647)/2147483647
  const color=new T.Color()
  function side(a,b,c,tint,shade=1,d){
    color.setHex(tint).multiplyScalar(shade)
    for(const p of d?[a,b,c,a,c,d]:[a,b,c]){
      positions.push(...p)
      colors.push(color.r,color.g,color.b)
    }
  }
  function column(x,y,z,w,h,top,tint,depth=1,n=7){
    const ring=(i,r,height)=>[x+Math.sin(i*6.283185/n)*r,height,z+Math.cos(i*6.283185/n)*depth*r]
    for(let i=0;i<n;i++){
      const a=ring(i,w,y), b=ring(i+1,w,y), c=ring(i+1,top,y+h), d=ring(i,top,y+h)
      side(a,b,c,tint,.65+.34*Math.cos(i*6.283/n+1),d)
      if(top)side(d,c,[x,y+h,z],tint)
    }
  }
  function palm(x,z,h){
    column(x,.28,z,.04,h,.025,0xa37744)
    for(let i=0;i<7;i++){
      const a=i*2.4
      const tip=(d,y,shift=0)=>[x+h*d*Math.sin(a+shift),.28+h*(1+y),z+h*d*Math.cos(a+shift)]
      side(tip(0,0),tip(.42,.16,.29),tip(.83,-.07),0x338c74,.74+.35*random(),tip(.42,.23))
      side(tip(0,0),tip(.42,.23),tip(.83,-.07),0x91bf71,.68+.32*random(),tip(.42,.13,-.22))
    }
  }
  function banana(x,z,h) {
    column(x,.28,z,.08,h,.057,0x899753)
    // 宽叶沿中脉翻折，叶下垂着绛红蕉花。
    for(let i=0;i<7;i++){
      const a=i*2.4, lift=.17+.57*(i%3), reach=1.1-lift*.35
      const leaf=(t,s,y)=>[x+h*(t*reach*Math.sin(a)+s*Math.cos(a)),.28+h*(1+y+t*lift),z+h*(t*reach*Math.cos(a)-s*Math.sin(a))]
      const base=leaf(0,0,0),rib=leaf(.56,0,.19),tip=leaf(1,0,-.04)
      side(base,leaf(.56,.21,.11),tip,0x60be62,.83+.22*random(),rib)
      side(base,rib,tip,0xbdda5d,.77+.21*random(),leaf(.56,-.21,.09))
    }
    column(x+.14,.28+h*.44,z+.24,.015,h*.34,.13,0xfa5182)
    column(x+.14,.28+h*.78,z+.24,.13,.1,.04,0xffaa72)
  }
  function ridge(x,z) {
    // 月轮朝向固定的海图镜头，山口留出通往石柱的金色小径。
    const moon=(a,r)=>[x+.46+r*Math.cos(a),1.55+.8*r*Math.sin(a),z-1.04-.6*r*Math.sin(a)]
    for(let i=0;i<24;i++)side(moon(0,0),moon(i*Math.PI/12,.56),moon((i+1)*Math.PI/12,.56),0xffde95)
    for(const [offset,h] of [[-.87,1.05],[-.42,1.71],[.94,1.27]]) {
      column(x+offset,.28,z-.68,.66,h*.78,.22,0x5976a5,1,5)
      column(x+offset,.28+h*.78,z-.68,.22,h*.22,0,0xc2dfe8,1,5)
    }
    side([x+.15,.31,z-.88],[x+.35,.31,z-.88],[x+.19,.31,z+.95],0xffc170,1,[x-.23,.31,z+.95])
    for(const s of [-1,1]){
      column(x+s*.92,.28,z+.14,.18,.81,.16,0x9998ad,1,4)
      column(x+s*.92,1.09,z+.14,.22,.09,.22,0xffc570,1,4)
    }
  }
  function house(x,z,s,roof,lift=0){
    const corner=(u,v,t)=>[x+u*s,.28+lift+v*s,z+t*s]
    for(const sign of [-1,1]){
      if(lift) for(const end of [-1,1]) column(x+sign*.43*s,.28,z+end*.34*s,.046,lift,.046,0xbb895c,1,4)
      side(corner(-.5,0,sign*.4),corner(.5,0,sign*.4),corner(.5,.72,sign*.4),0x99634b,.83,corner(-.5,.72,sign*.4))
      side(corner(-.65,.62,sign*.53),corner(.65,.62,sign*.53),corner(.65,1.07,0),roof,sign>0?1:.65,corner(-.65,1.07,0))
      side(corner(sign*.5,0,-.4),corner(sign*.5,0,.4),corner(sign*.5,.72,.4),0x724330,1,corner(sign*.5,.72,-.4))
      side(corner(sign*.5,.66,-.4),corner(sign*.5,.66,.4),corner(sign*.5,1.07,0),0xebae65)
      for(const u of [-.32,0,.32]) side(corner(u-.08,.17,.41),corner(u+.08,.17,.41),corner(u+.08,.45,.41),0xffd875,1.6,corner(u-.08,.45,.41))
    }
  }
  for(const [id,{island:[x,z,rx,rz],landmark}] of nightRoute.entries()){
    const alley=landmark==='alley'
    const contour=Array.from({length:32},(_,i)=> {
      const a=i*Math.PI/16, r=.84+.17*random()+.058*Math.sin(a*4+id)
      return [rx*Math.cos(a)*r,rz*Math.sin(a)*r]
    })
    const at=(i,y,r)=>[x+contour[i%32][0]*r,y,z+contour[i%32][1]*r]
    for(let i=0;i<32;i++){
      side(at(i,.01,1.13),at(i+1,.01,1.13),at(i+1,.02,1),0x208687,.64+.25*random(),at(i,.02,1))
      side(at(i,.02,1),at(i+1,.02,1),at(i+1,.08,.94),0xe6bb72,.67,at(i,.08,.94))
      side(at(i,.08,.94),at(i+1,.08,.94),at(i+1,.28,.84),0x294e47,.6+.5*random(),at(i,.28,.84))
      side(at(i,.28,.84),at(i+1,.28,.84),[x,.28,z],alley ? 0x44757b:0x287465,.68+.26*random())
      if(i%3===0) {
        const [u,,v]=at(i,0,1.22+.1*random())
        column(u,.01,v,.08+.08*random(),.14,.039,0x47736c)
      }
    }
    for(let i=0;i<20;i++){
      const a=2.4*i
      const u=x+rx*(.48+.22*random())*Math.sin(a),v=z+rz*.59*Math.cos(a)
      if (v>z && Math.abs(u-x)<1.06) continue
      if(landmark==='grove' && i%4===0) banana(u,v,.52+.16*random())
      else if(i%4===0 && landmark!=='ridge') palm(u,v,.4+random()*.59)
      else column(u,.28,v,.26,.33+random()*.46,.07,random()>.5?0x31956a:0x16725b)
    }
    if(landmark==='market' || alley){
      for(let i=0;i<5;i++) house(x+.56*(i%3-1),z-.26-.56*Math.floor(i/3),alley ? .55 : .43,alley ? 0xc45268 : 0xde7b46)
      if(alley) for(let i=0;i<3;i++){
        column(x+.61,.24+.49*i,z-.76,.28,.52,.22,0xe7b16f,1,5)
        column(x+.61,.68+.49*i,z-.76,.47,.29,.06,0xc54c43,1,5)
      }
    } else if(landmark==='stilts'){
      for(let i=-1;i<=1;i++) house(x+.84*i,z-.65+.33*Math.abs(i),.64,0xe8a852,.44)
    } else if(landmark==='lake'){
      for(let i=0;i<4;i++) {
        const peak=i===2 ? 1.65 : .91
        column(x+i*.67-1,.28,z-.96,.74,peak,.08,0x41857e)
        column(x+i*.67-1,.28+peak*.72,z-.96,.27,.32*peak,0,0xa8c1a2)
      }
      column(x,.285,z+.22,1.55,.018,1.55,0x189eac,.55,16)
    } else if(landmark==='grove'){
      banana(x-.61,z-.63,.98)
      banana(x+.57,z-.55,.9)
    } else if(landmark==='ridge')ridge(x,z)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(positions,3))
  geo.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  return new T.Mesh(geo,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}))
}

export function chart(canvas, pins) {
  const scene=new T.Scene(),camera=new T.OrthographicCamera(-8,8,5,-5,.1,80)
  camera.position.set(0,20,15)
  camera.lookAt(0,0,0)
  camera.updateMatrixWorld()
  // WebGL 不可用时，仍然保留各自可点击的地名。
  nightRoute.forEach(({island:[x,z]},i)=>{
    const point=new T.Vector3(x,.39,z+.32).project(camera)
    pins[i].style.left=(point.x+1)*50+'%'
    pins[i].style.top=(1-point.y)*50+'%'
  })
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:true})
  const sea=new T.Mesh(new T.PlaneGeometry(18,14),new T.ShaderMaterial({
    transparent:true,uniforms:{t:{value:0}},
    vertexShader:`varying vec2 v; void main(){v=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`
      varying vec2 v; uniform float t;
      void main(){
        vec2 q=v-.5;
        float bands=sin(q.y*367.+sin(22.*q.x+t)+t);
        float wave=smoothstep(.92,1.,bands)*smoothstep(.1,1.,sin(q.x*71.+sin(154.*q.y)-t));
        float ink=.065*wave+.016*sin(13.*v.y+6.*v.x+t*.36);
        gl_FragColor=vec4(vec3(.03,.25,.32)+vec3(ink,2.*ink,1.6*ink),1.-smoothstep(.27,.51,length(q)));
      }`,
  }))
  sea.rotation.x=-Math.PI/2
  const ring=new T.Mesh(new T.RingGeometry(.74,.78,56),new T.MeshBasicMaterial({color:0xffce77,transparent:true,depthWrite:false}))
  ring.rotation.x=-Math.PI/2
  const steps=16
  const dots=new T.InstancedMesh(new T.OctahedronGeometry(.044),new T.MeshBasicMaterial({color:0xf4c97b}),(mainRoute.length-1)*(steps-1))
  let n=0
  mainRoute.forEach(({island:[x,z]},i)=>{
    if(!i)return
    const [a,b]=mainRoute[i-1].island
    for(let k=1;k<steps;k++){
      const f=k/steps
      dots.setMatrixAt(n++,new T.Matrix4().makeTranslation(a+(x-a)*f,.36,b+(z-b)*f+.32+.29*Math.sin(f*Math.PI)))
    }
  })
  scene.add(sea,archipelago(),dots,ring)
  const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches
  let frame=0,last=-Infinity
  function render(t){
    sea.material.uniforms.t.value=t*.00065
    const phase=(t%1800)/1800
    ring.scale.setScalar(.81+.77*phase)
    ring.material.opacity=.92*(1-phase)
    renderer.render(scene,camera)
  }
  function animate(t){
    if(t-last>=50){render(t);last=t}
    frame=requestAnimationFrame(animate)
  }
  function resize(){
    const {clientWidth:w,clientHeight:h}=canvas
    if(!w||!h)return
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.65))
    renderer.setSize(w,h,false)
    render(0)
  }
  const observer=new ResizeObserver(resize)
  observer.observe(canvas)
  resize()
  if(!reduced)frame=requestAnimationFrame(animate)
  return {
    select(i){
      const [x,z]=nightRoute[i].island
      ring.position.set(x,.38,z+.32)
      render(0)
    },
    dispose(){
      observer.disconnect()
      cancelAnimationFrame(frame)
      disposeModel(scene)
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}
