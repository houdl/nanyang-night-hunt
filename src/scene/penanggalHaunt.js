import * as T from 'three'
import { HAUNT, seesGaze } from '../game/haunt.ts'
import { hauntMark, moonEye, apparitions } from './hauntMarks.js'

const {PI,cos,sin,min,max}=Math
const {lerp,smoothstep}=T.MathUtils
const tau=PI*2,scarlet=0xff1847,coral=0xff4930,gold=0xffbc42,sea=0x14ffbe,lilac=0xda7cff

// 丝线在相机平面沿各个采样点的切线展开。共用顶点缓冲，转镜后仍保持同一宽度。
function weave(group) {
  const count=32,capacity=28,vertices=capacity*(count+1)*2
  const geo=new T.BufferGeometry(),index=[]
  const attr=(name,dim)=>{
    const a=new T.BufferAttribute(new Float32Array(vertices*dim),dim).setUsage(T.DynamicDrawUsage)
    geo.setAttribute(name,a)
    return a
  }
  const pos=attr('position',3),tangent=attr('along',3),style=attr('style',2),color=attr('tint',3)
  for(let row=0;row<capacity;row++)for(let i=0;i<count;i++){
    const n=2*(row*(count+1)+i)
    index.push(n,n+1,n+2,n+2,n+1,n+3)
  }
  geo.setIndex(index)
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({
    transparent:true,side:T.DoubleSide,depthWrite:false,forceSinglePass:true,
    vertexShader:`
      attribute vec3 along,tint;
      attribute vec2 style;
      varying vec3 hue;
      varying vec2 band;
      void main(){
        vec4 p=modelViewMatrix*vec4(position,1.);
        vec2 dir=(modelViewMatrix*vec4(along,0.)).xy;
        p.xy+=vec2(dir.y,-dir.x)/max(.00001,length(dir))*style.x;
        band=vec2(sign(style.x),style.y);
        hue=tint;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec3 hue;
      varying vec2 band;
      void main(){
        float d=abs(band.x);
        float center=1.-smoothstep(.02,.17,d);
        float thread=1.-smoothstep(.16,.28,d);
        float glow=exp(-4.1*d);
        vec3 col=hue*(.66+.44*glow)+vec3(.97,.73,.48)*center;
        gl_FragColor=vec4(col,band.y*min(1.,thread+.88*glow));
        #include <colorspace_fragment>
      }`,
  }))
  mesh.name='hauntSilk'
  mesh.frustumCulled=false
  mesh.renderOrder=3
  group.add(mesh)
  const row=Array.from({length:count+1},()=>new T.Vector3())
  const delta=new T.Vector3(),hue=new T.Color()
  let cursor=0
  return {
    start(){cursor=0},
    strand(tint,width,alpha,point) {
      hue.setHex(tint)
      for(let i=0;i<=count;i++)point(row[i],i/count)
      for(let i=0;i<=count;i++) {
        const v=row[i]
        delta.subVectors(row[min(count,i+1)],row[max(i-1,0)])
        for(let k=0;k<2;k++){
          const j=cursor++
          pos.setXYZ(j,v.x,v.y,v.z)
          tangent.setXYZ(j,delta.x,delta.y,delta.z)
          color.setXYZ(j,hue.r,hue.g,hue.b)
          style.setXY(j,k===0?width:-width,alpha)
        }
      }
    },
    end(){
      mesh.visible=cursor>0
      geo.setDrawRange(0,cursor/(2*(count+1))*count*6)
      if(cursor)pos.needsUpdate=tangent.needsUpdate=color.needsUpdate=style.needsUpdate=true
    },
  }
}

// 一批棱体兼作血珠、咒刺、石壳与灯光粒子，颜色和形状随具体招式改变。
function fragments(group) {
  const mesh=new T.InstancedMesh(new T.OctahedronGeometry(),new T.MeshBasicMaterial({fog:false}),128)
  mesh.name='hauntShards'
  mesh.frustumCulled=false
  mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
  group.add(mesh)
  const obj=new T.Object3D(),hue=new T.Color()
  return {
    mesh,
    shard(x,y,z,size,length,color,tilt=0,yaw=0) {
      obj.position.set(x,y,z)
      obj.rotation.set(0,yaw,tilt,'YXZ')
      obj.scale.set(size,length,size)
      obj.updateMatrix()
      mesh.setMatrixAt(mesh.count,obj.matrix)
      mesh.setColorAt(mesh.count++,hue.setHex(color))
    },
  }
}

export function penanggalHaunt(root,head,reduced) {
  const group=new T.Group()
  group.name='penanggalHaunt'
  root.add(group)
  const ribbons=weave(group),{strand}=ribbons,{mesh,shard}=fragments(group)
  const eye=moonEye(group),ghosts=apparitions(group,false),wisps=apparitions(group,true)
  const lock=hauntMark(group,'hauntTarget',1.04,scarlet)
  const refuge=hauntMark(group,'hauntSafeLight',HAUNT.lightRadius,gold,'safe')
  const altar=hauntMark(group,'hauntAltar',2.74,scarlet,'altar')
  const hunger=hauntMark(group,'hauntBodyReach',HAUNT.walkerRadius,coral,'fang')
  const bite=hauntMark(group,'hauntHeadReach',HAUNT.headRadius,scarlet,'fang')
  const fires=Array.from({length:3},(_,i)=>hauntMark(group,'hauntFire'+i,HAUNT.fireRadius,coral,'fang'))
  const mirrors=['Body','Head'].map(key=>hauntMark(group,'hauntRebound'+key,HAUNT.reflectRadius,sea))
  const crown=new T.Vector3(),focus=new T.Vector3(),point=new T.Vector3()

  function stone(p,level) {
    for(let i=0;i<18;i++) {
      const a=i*2.4
      const h=max(0,level*(.64+.55*cos(i*4.91))+.13)
      const r=.42+.13*sin(i*5.37)
      shard(p.x+r*sin(a),h*.7,p.z+r*cos(a),.134*level+.075,h,
        [0x677388,0xb5ccdc,0x8c97ab,0x4c5e75][i%4],-.21,a)
    }
  }

  function thread(target,t,active,power,hits) {
    lock(target,t,power,hits/2)
    // 破除一层时释放一组丝，剩余的一组仍在受缚者身上交叉。
    for(let k=0;k<4-2*hits;k++){
      const angle=k*PI*.5+t*.55
      strand(k%2?scarlet:0xff5281,.108+.042*power,power,(v,f)=>{
        const r=sin(PI*f)*.35
        const a=angle+f*6.28
        v.set(lerp(crown.x,target.x+.58*sin(angle),f)+r*sin(a),
          lerp(crown.y,1.16+.24*cos(angle),f)+r*(1+cos(a*1.3)),
          lerp(crown.z,target.z+.58*cos(angle),f)+r*cos(a))
      })
    }
    if(!active)return
    for(let k=0;k<4-2*hits;k++){
      const winding=k%2?1:-1
      strand(k%2?0xff2852:scarlet,.154,1,(v,f)=>{
        const a=k*PI*.5+winding*(f*9.42+t)
        const r=.69+.072*cos(PI*f*2)
        v.set(target.x+r*cos(a),.18+1.77*f,target.z+r*sin(a))
      })
    }
    for(let i=0;i<10;i++){
      const a=i*tau/10+t*.6
      shard(target.x+.87*cos(a),.43,target.z+.87*sin(a),.091,.21,i%2?scarlet:0xff9371,.48,a)
    }
  }

  function leech(target,t,power,hits) {
    lock(target,t,power,hits/2,coral)
    for(let k=0;k<3;k++) {
      const route=(v,f)=>{
        // 呼啸的血珠在玩家外侧上升，在飞头下颌收尖，避免整条血流藏进角色模型。
        const a=k*tau/3-t*1.63+f*6.2
        const r=(.82+.43*sin(f*PI))*(1.-smoothstep(f,.78,1.))
        v.set(lerp(target.x,crown.x,f)+r*sin(a),lerp(.16,crown.y,f),
          lerp(target.z,crown.z,f)+r*cos(a))
      }
      strand(k===0?0xff2937:0xdb0625,.24,power,route)
      for(let i=0;i<8;i++){
        const f=(t*.98+i*.125+k*.21)%1
        route(point,f)
        const size=(.062+.069*sin(PI*f))*power
        shard(point.x,point.y,point.z,size,size*1.7,i%4?0xe70023:0xff6642,-.46,k)
        shard(point.x,point.y+size*.32,point.z,size*.81,size*.89,0xff6670,.46,k)
      }
    }
  }

  function gaze(state,target,t,power,c) {
    const b=state.boss,lamp=state.stilts.lamp
    const danger=seesGaze(state,target) && target.action!=='dodge'
    const amount=c.hits/c.goal
    focus.set(b.x,crown.y+1.18,b.z)
    eye(focus,danger?power:.22,amount)
    lock(target,t,power,amount,danger?lilac:sea)
    if(amount>0)stone(target,amount)
    // 站到灯后时，光线停在灯芯。主动转身则闭眼断线。
    const faces=(b.x-target.x)*sin(target.yaw)+(b.z-target.z)*cos(target.yaw)>0
    const dest=!danger && faces && target.action!=='dodge'?lamp:target
    const strength=power*(danger?1:.48)
    for(let k=-1;k<=1;k++)strand(danger?lilac:sea,k===0?.31:.15,k===0?strength:.67*strength,(v,f)=>{
      const r=k*sin(f*PI)*.26
      v.set(lerp(focus.x,dest.x,f)+r*sin(t*3-4*f),lerp(focus.y,1.55,f)+r*cos(t*3-4*f),
        lerp(focus.z,dest.z,f)+r*cos(t*3-4*f))
    })
  }

  function procession(lamp,b,t,power) {
    refuge(lamp,t,power)
    const r=HAUNT.lightRadius
    for(let i=0;i<48;i++){
      const a=i*2.4+t*.21,f=(i*.363+t*.59)%1
      shard(lamp.x+r*cos(a),.14+f*2.19,lamp.z+r*sin(a),.045*(1-f),.13*(1-f),
        i%3?gold:0xffffce)
    }
    for(let k=0;k<3;k++)strand(gold,.13,power*.67,(v,f)=>{
      const a=f*tau+k*.41
      v.set(lamp.x+r*cos(a),.13+.36*(1+cos(6*a-t*2+k)),lamp.z+r*sin(a))
    })
    for(let i=0;i<20;i++){
      const angle=i*2.4+t*(.41+.29*(i%3))
      const d=5.5+4.8*sin(2.632*i)**2
      const x=d*cos(angle),z=d*sin(angle)
      if(Math.hypot(x-lamp.x,z-lamp.z)<=r+.16)continue
      ghosts.place(x,.98+.46*sin(t*2+i),z,1.49,2.31,.77*power)
    }
    if(reduced)return
    const c=b.progress*tau
    for(let i=1;i<=4;i++){
      const a=-.122*i*smoothstep(c,0,.48)
      ghosts.place(b.x*cos(a)-b.z*sin(a),crown.y,b.z*cos(a)+b.x*sin(a),2.4,2.86,(.8-.15*i)*power)
    }
  }

  function walker(h,b,c,t,power,active) {
    const w=c.walker
    if(!w)return
    const age=active?b.progress*b.duration:0
    const attacking=b.duration-age>.45 && (c.pulse??.9)<b.duration-.45
    const pulse=active?1-min(1,max(0,(c.pulse??.9)-age)):b.progress*.21
    if(attacking){
      hunger(w,t,power,pulse)
      bite(b,t,power,pulse)
    }
    strand(lilac,.091,.76,(v,f)=>v.set(lerp(h.body.x,w.x,f),.14+.49*f+.27*sin(f*PI),lerp(h.body.z,w.z,f)))
    for(let i=0;i<9;i++){
      const angle=t*.76+i*tau/9
      const s=.58+.12*cos(t*3+i)
      shard(w.x+s*sin(angle),.18,w.z+s*cos(angle),.088,.169,lilac,.27,angle)
    }
  }

  function chase(s,b,c,t,power) {
    for(const fire of c.fires??[]) {
      const p=fire.seat?s.partner:s.player
      const angle=Math.atan2(fire.x-p.x,fire.z-p.z)
      const y=.93+.098*cos(t*4+fire.id)
      const size=.77+.24*power
      wisps.place(fire.x,y,fire.z,2.57*size,2.88*size,1)
      fires[fire.id](fire,t,power)
      for(let k=-1;k<=1;k++)strand(k?sea:0x7abaff,k?.112:.24,power*.77,(v,f)=>{
        const d=f*(k?1.21:1.63)*power,lateral=.29*k*f+.11*sin(f*7.-t*4)*f
        v.set(fire.x+d*sin(angle)+lateral*cos(angle),y-.32+f*(.89+.13*sin(d*6+t*5)),
          fire.z+d*cos(angle)-lateral*sin(angle))
      })
      // 贴地描出鬼火的追踪方向，避免把返伤靶误认为鬼火危险圈。
      strand(coral,.094,.48,(v,f)=>v.set(lerp(fire.x,p.x,f),.115,lerp(fire.z,p.z,f)))
    }
    mirrors[0](s.stilts.body,t)
    if(Math.hypot(s.stilts.body.x-b.x,s.stilts.body.z-b.z)>1.8)mirrors[1](b,t)
  }

  function ritual(body,t,power,c) {
    altar(body,t,power,c.hits/c.goal)
    for(let k=0;k<6;k++) {
      const angle=k*tau/6+t*.53
      const route=(v,f)=>{
        const a=angle+f*2.75,d=2.41*(1-f**2)
        v.set(body.x+d*sin(a),.11+f*(crown.y-.18),body.z+d*cos(a))
      }
      strand(k%2?0xf81040:0xff6259,.131,.79*power,route)
      for(let i=0;i<8;i++){
        const f=(t*.61+i*.125+k*.531)%1
        route(point,f)
        const size=.037+.047*sin(f*PI)
        shard(point.x,point.y,point.z,size,size*1.94,i%2?scarlet:gold,.67,angle)
      }
    }
    // 碎裂前的血祭悬印；每次打中躯体，消去其中一枚红玉。
    for(let i=c.hits;i<c.goal;i++){
      const a=t+i*tau/c.goal
      shard(body.x+.68*sin(a),1.61,body.z+.68*cos(a),.153,.379,scarlet,0,a)
    }
  }

  return (state,time,pose)=>{
    const {boss:b,stilts:h}=state
    const t=reduced?0:time
    const cast=!pose && state.status==='playing' && h.cast
    const active=b.action==='pounce'
    const power=active?1:.24+.76*b.progress
    ribbons.start()
    mesh.count=0
    ghosts.start(t)
    wisps.start(t)
    eye(null)
    lock(null)
    refuge(null)
    altar(null)
    bite(null)
    hunger(null)
    for(const mark of fires)mark(null)
    for(const mark of mirrors)mark(null)
    if(cast) {
      const target=cast.target?state.partner:state.player
      head.localToWorld(crown.set(0,0,0))
      switch(cast.move) {
        case 'thread': thread(target,t,active,power,cast.hits);break
        case 'leech': leech(target,t,power,cast.hits);break
        case 'gaze': gaze(state,target,t,power,cast);break
        case 'night': procession(h.lamp,b,t,power);break
        case 'walker': walker(h,b,cast,t,power,active);break
        case 'wisps': chase(state,b,cast,t,power);break
        case 'ritual': ritual(h.body,t,power,cast);break
      }
    }
    if(!pose && state.status==='playing')for(const p of [state.player,state.partner]){
      if(p?.hp && p.stoneUntil>state.time)stone(p,1)
    }
    ribbons.end()
    mesh.visible=mesh.count>0
    if(mesh.visible)mesh.instanceColor.needsUpdate=mesh.instanceMatrix.needsUpdate=true
  }
}
