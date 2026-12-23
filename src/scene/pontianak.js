import * as T from 'three'
import { costume, jade } from './penanggalHead.js'
import { groundRing,contactShadow } from './surfaces.js'
import { windLeaves } from './grove.js'
import { revealHunters } from './apparitionEffects.js'

const {sin,cos,PI}=Math
const {smoothstep}=T.MathUtils
const ink=0x171226,lock=0x352449,robe=0xf7efdd,fold=0xa2b4c6,skin=0xb4d8da
const ruby=0xe11b47,wine=0x80112f,gold=0xffbf53

// 白衫、石榴色腰带和及地长发。分身和本体使用相同的骨架和动作。
function ghost() {
  const {oval,jewel,band,rod,finish}=costume('pontianak',{
    root:[null,0,0,0],waist:['root',0,1.09,0],head:['waist',0,1.73,0],
    hair:['head',0,2.15,-.42],ends:['hair',0,1.19,-.54],
    left:['waist',.34,1.62,0],right:['waist',-.34,1.62,0],
    sash:['root',.29,1.09,-.05],
  })
  band(fold,.57,.515,.272,.958,.78)
  for(let i=0;i<16;i++){
    const a=i*PI/8
    const x=sin(a),z=.8*cos(a)
    const hem=.062+.143*sin(i*2.18)
    const at=(r,h)=>[x*r,h,z*r]
    rod(i%3===1?0xe4ddec:robe,at(.5,hem+.12),at(.213,1.14),.137,.089)
    jewel(robe,...at(.52,hem+.176),.131,.264,.137)
    jewel(i%2?wine:ruby,...at(.617,hem+.22),.048,.117,.049)
    jewel(gold,...at(.597,hem+.39),.034,.072,.036)
  }
  band(robe,1.39,.219,.412,.56,.67,'waist')
  band(wine,1.084,.321,.289,.194,.86)
  band(ruby,1.133,.312,.331,.115,.84)
  band(gold,1.196,.343,.351,.03,.84)
  jewel(gold,0,1.12,.278,.128,.144,.041)
  jewel(wine,0,1.12,.317,.08,.095,.03)
  for(const k of [-1,1]){
    rod(ruby,[.281,1.108,-.073],[.62+.149*k,.155,-.16+k*.13],.071,.053,'sash')
    jewel(gold,.62+.149*k,.19,-.16+k*.13,.061,.112,.07,'sash')
    rod(fold,[k*.239,1.695,.191],[-k*.13,1.22,.161],.046,.067,'waist')
    rod(gold,[k*.228,1.683,.227],[k*.009,1.371,.265],.018,.018,'waist')
    const side=k===1?'left':'right'
    const arm=t=>[k*(.334+t*.42),1.605-t*.53,.23*t]
    oval(robe,...arm(.024),.173,.152,.172,side)
    rod(robe,arm(0),arm(.93),.142,.217,side)
    rod(robe,arm(.57),[k*.59,.77,.12],.168,.039,side)
    rod(wine,arm(.76),arm(.891),.212,.226,side)
    rod(gold,arm(.89),arm(.938),.226,.231,side)
    oval(skin,...arm(1.035),.088,.153,.083,side).rotation.z=k*.73
    for(let j=-1;j<3;j++){
      const mid=[k*(.891+.037*j),.902+.033*j,.367]
      rod(skin,[k*(.806+.025*j),1.014+.025*j,.247],mid,.023,.016,side)
      rod(wine,mid,[mid[0]-.021*k,mid[1]-.093,.457],.024,.002,side)
    }
  }
  band(skin,1.719,.159,.153,.227,1,'waist')
  jewel(gold,0,1.394,.268,.094,.139,.054,'waist')
  jewel(jade,0,1.394,.315,.051,.073,.031,'waist')
  oval(ink,0,2.173,-.108,.577,.598,.553,'head')
  oval(skin,0,2.104,.111,.457,.501,.406,'head')
  oval(lock,0,2.486,-.112,.501,.318,.459,'head')
  jewel(skin,0,2.013,.509,.042,.064,.045,'head')
  for(const k of [-1,1]){
    oval(ink,k*.163,2.119,.47,.164,.096,.041,'head').rotation.z=k*.269
    oval(jade,k*.159,2.105,.502,.096,.05,.021,'head').rotation.z=k*.27
    rod(ink,[k*.059,2.217,.503],[k*.31,2.323,.366],.028,.019,'head')
    jewel(wine,k*.213,1.937,.451,.022,.107,.022,'head').rotation.x=.453
    rod(wine,[0,1.856,.454],[k*.137,1.907,.447],.029,.011,'head')
    jewel(robe,k*.082,1.859,.455,.022,.051,.022,'head')
    oval(ink,k*.27,2.467,.263,.164,.372,.196,'head').rotation.z=k*.79
    oval(ink,k*.449,2.012,.146,.136,.64,.231,'head').rotation.z=k*.086
    rod(gold,[k*.45,1.967,.391],[k*.474,1.736,.369],.017,.015,'head')
    jewel(gold,k*.474,1.729,.366,.052,.107,.047,'head')
    // 一缕鬓发越过肩头，留出两只手的动作空间。
    rod(lock,[k*.396,2.102,.274],[k*.351,1.312,.359],.085,.018,'waist')
  }
  for(let i=-4;i<=4;i++){
    const x=i*.126,z=-.506+.193*Math.abs(i/4)
    const tint=i%3?ink:lock
    rod(tint,[x*.82,2.33,z+.087],[x,1.145,z-.071],.166,.128,'hair')
    rod(tint,[x,1.225,z-.07],[x*1.73,.19+.253*sin(i*2.51),z-.33],.132,.015,'ends')
  }
  // 发侧一朵五瓣木槿。
  for(let i=0;i<5;i++){
    const a=i*.4*PI
    oval(i%2?0xfc3b57:ruby,.462+.126*sin(a),2.425+.126*cos(a),.296,.087,.134,.086,'head').rotation.z=-a
  }
  jewel(gold,.475,2.434,.375,.102,.094,.073,'head')
  const {model,joints:j,fire,silk}=finish()
  fire.vertexColors=false
  fire.color.setHex(0xff4160)
  fire.emissive.setHex(0xff112a)
  function animate(time,chant,bow,flash,fade) {
    model.position.y=(.184+.073*sin(3.5*time)+.274*chant-.124*bow)*(1-fade)
    model.rotation.y=.087*cos(2.3*time)
    model.scale.setScalar(1-.999*fade)
    j.head.rotation.set(.22-.124*bow-.38*chant,.09*sin(time*2),-.131+.094*sin(time*1.85))
    j.waist.rotation.x=.031+.52*bow-.106*chant
    j.left.rotation.z=.22+chant*1.19+.047*sin(3.62*time)-.24*bow
    j.right.rotation.z=-j.left.rotation.z
    j.left.rotation.x=j.right.rotation.x=-.35-.24*chant+.71*bow
    j.hair.rotation.set(.08+chant*.45-.27*bow,0,.147*sin(time*2))
    j.ends.rotation.set(-.12+.118*sin(time*3.16),0,.233*sin(time*2.17-1.35))
    j.sash.rotation.set(.064+.14*sin(time*3.73),0,.213*chant+.167*cos(time*3.18))
    fire.emissiveIntensity=1+chant*2.45+flash*2
    silk.emissive.setRGB(.037+.201*flash,.02,.045)
  }
  return {model,animate,reveal:revealHunters(model)}
}

// 花瓣从林心飘向两道幻影，真身旁的蕉叶由外向内逆行。
function trails(root) {
  const petal=new T.BufferGeometry()
  petal.setAttribute('position',new T.Float32BufferAttribute([
    -1,0,0, -.24,.4,.89, .64,.57,.91, .97,.29,.33, .71,.06,0,
    .97,.21,-.33, .64,.45,-.91, -.24,.21,-.89, .07,-.3,0,
  ],3))
  petal.setIndex([0,1,8,1,2,8,2,3,8,3,4,8,4,5,8,5,6,8,6,7,8,7,0,8])
  const petals=new T.InstancedMesh(petal,new T.MeshBasicMaterial({color:0xff91ad,side:T.DoubleSide}),38)
  const leaves=new T.InstancedMesh(windLeaves(),
    new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),5)
  petals.name='phantomPetals'
  leaves.name='counterwind'
  const m=new T.Object3D()
  for(const mesh of [petals,leaves]){
    mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
    mesh.frustumCulled=false
    root.add(mesh)
  }
  for(let i=0;i<petals.count;i++)petals.setColorAt(i,new T.Color(i%3?0xffffff:0xff617b))
  return (g,t,show)=>{
    leaves.visible=petals.visible=show
    if(!show)return
    let p=0
    g.sites.forEach(({x,z},index)=>{
      const real=index===g.real
      const heading=Math.atan2(-z,x)
      const mesh=real ? leaves : petals
      const n=real ? leaves.count : petals.count/2
      for(let i=0;i<n;i++){
        const f=(t*.51+i/n)%1
        const wave=t*3.5+i*1.12
        const reach=real?1.29-.61*f:.03+.954*f
        const spread=real?1.24*sin(i*2.46):.35*cos(wave)
        m.position.set(reach*x+spread*sin(heading),.17+.11*sin(wave)+.43*f,reach*z+spread*cos(heading))
        m.rotation.set(.44*sin(wave),heading+(real?PI:0)+.28*cos(wave),.31*sin(wave),'YXZ')
        const scale=.09+.91*sin(PI*f)**.42
        if(real)m.scale.setScalar(scale)
        else m.scale.set(.176*scale,.089*scale,.131*scale)
        m.updateMatrix()
        mesh.setMatrixAt(real ? i : p++,m.matrix)
      }
    })
    petals.instanceMatrix.needsUpdate=leaves.instanceMatrix.needsUpdate=true
  }
}

export function createWildBoss(root,reduced=false) {
  const actor=new T.Group()
  actor.name='groveBoss'
  const ghosts=[ghost(),ghost(),ghost()]
  const drift=trails(root)
  const rings=ghosts.map(({model},index)=>{
    if(index)root.add(model)
    else actor.add(model)
    const ring=groundRing(1.12,ruby),shade=contactShadow(2.93,.019)
    const charge=new T.Mesh(new T.RingGeometry(1.18,1.27,60,1,PI/2),
      new T.MeshBasicMaterial({color:0xffbed1,transparent:true,depthWrite:false}))
    charge.rotation.x=-PI/2
    charge.name='groveChant'
    root.add(ring,shade,charge)
    return {ring,shade,charge}
  })
  let defeated
  function update(b,time,state,pose) {
    const g=state.grove
    const t=reduced?0:time
    if(b.hp)defeated=undefined
    else defeated??=time
    const dead=defeated!==undefined
    const split=pose?pose.split:1
    const casting=!dead && g.phase==='chant'
    const gather=g.phase==='gather',burst=g.phase==='burst'
    const down=g.phase==='exposed'
    const broken=g.broken && (gather || burst || down)
    const flash=burst && !reduced ? sin(PI*b.progress) : 0
    const fade=dead?smoothstep(time-defeated,0,.62):pose?1-smoothstep(pose.descent,0,.56):0
    drift(g,t,!pose && casting)
    for(let i=0;i<3;i++){
      const {model,animate,reveal}=ghosts[i]
      const {ring,shade,charge}=rings[i]
      const site=g.sites[(g.real+i)%3]
      const x=b.x+(site.x-b.x)*split,z=b.z+(site.z-b.z)*split
      const phantom=i>0
      const bow=!phantom && (broken || down)
      model.visible=!phantom || (!dead && split>0 && (casting || gather || burst))
      ring.visible=shade.visible=!dead && !pose && model.visible
      charge.visible=ring.visible && casting
      if(!model.visible)continue
      const lift=casting?b.progress:gather && !bow?1:flash
      const vanish=phantom && burst ? b.progress : fade
      animate(t,lift,bow?1:0,flash,vanish)
      reveal(state,pose,t,lift,0,reduced || pose ? 0 : vanish)
      if(phantom){
        model.position.x=x
        model.position.z=z
        const target=state.player.hp===0 && state.partner ? state.partner : state.player
        model.rotation.y+=Math.atan2(target.x-x,target.z-z)
        if(pose)model.scale.multiplyScalar(split)
      }
      shade.position.set(x,.019,z)
      charge.position.set(x,.057,z)
      charge.geometry.setDrawRange(0,Math.ceil(b.progress*60)*6)
      ring.position.set(x,.043,z)
      ring.material.uniforms.tint.value.setHex(bow?gold:0xff3867)
      ring.material.uniforms.intensity.value=phantom && burst ? 1-b.progress : 1
    }
  }
  return {actor,update}
}
