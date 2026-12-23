import * as T from 'three'
import { RIDGE } from '../game/ridge.ts'
import { revealHunters } from './apparitionEffects.js'
import { costume, jade } from './penanggalHead.js'
import { contactShadow, groundRing } from './surfaces.js'
import { createClaws } from './ridgeClaws.js'

const {PI,sin,cos}=Math
const {smoothstep}=T.MathUtils
const ink=0x211329,ochre=0xe46718,amber=0xff9526,pale=0xffe4af,gold=0xf1af37,cloth=0x953548

// 人形与兽形共用一个骨架，腰带的菱纹和胸口的月石在化形前后彼此呼应。
function tiger(){
  const anchors={
    root:[null,0,0,0],human:['root',0,0,0],hips:['root',0,1.06,0],
    chest:['hips',0,1.18,0],head:['chest',0,2.15,.18],jaw:['head',0,2.25,.48],
  }
  for(const side of [-1,1]){
    anchors['arm'+side]=['chest',side*.6,1.99,0]
    anchors['elbow'+side]=['arm'+side,side*.89,1.47,.04]
    anchors['paw'+side]=['elbow'+side,side*1.04,1.02,.34]
    anchors['thigh'+side]=['hips',side*.22,1.06,0]
    anchors['knee'+side]=['thigh'+side,side*.37,.59,.12]
    anchors['foot'+side]=['knee'+side,side*.42,.16,-.04]
  }
  const tip=i=>[0,1.06-.23*sin(.39*i),-.32-i*.235]
  for(let i=0;i<8;i++)anchors['tail'+i]=[i?'tail'+(i-1):'hips',...tip(i)]
  const {oval,band,rod,jewel,finish}=costume('harimauSkin',anchors)

  band(ink,1.14,.26,.373,.77,.73,'human')
  band(0x352445,.711,.379,.313,.155,.84,'human')
  band(cloth,.836,.331,.313,.19,.81,'human')
  band(gold,.924,.334,.326,.043,.81,'human')
  for(let i=0;i<14;i++){
    const a=i*PI/7
    jewel(gold,.332*sin(a),.812,.278*cos(a),.047,.074,.037,'human')
  }
  jewel(cloth,0,.705,.293,.133,.259,.049,'human')
  jewel(gold,0,.679,.341,.074,.164,.037,'human')
  oval(0xab6141,0,1.75,0,.231,.289,.24,'human')
  band(ink,1.64,.222,.261,.23,1.09,'human')
  band(cloth,1.972,.277,.195,.215,1,'human').rotation.z=.155
  band(gold,1.883,.279,.273,.022,1,'human').rotation.z=.155
  rod(cloth,[.178,1.974,-.016],[.332,2.19,-.151],.132,.006,'human')
  jewel(gold,0,1.94,.254,.055,.11,.057,'human')
  jewel(jade,0,1.36,.275,.061,.103,.05,'human')
  for(const s of [-1,1]){
    rod(ink,[s*.15,.82,0],[s*.23,.076,0],.153,.111,'human')
    oval(ink,s*.23,.083,.067,.119,.081,.197,'human')
    rod(ink,[s*.334,1.479,0],[s*.467,.897,.176],.143,.084,'human')
    oval(0xb57954,s*.46,.861,.209,.076,.107,.069,'human')
    rod(cloth,[s*.308,1.518,.151],[0,1.334,.293],.058,.043,'human')
    rod(gold,[s*.307,1.46,.181],[0,1.272,.299],.019,.012,'human')
    rod(0x723049,[s*.417,1.134,.107],[s*.469,.909,.173],.127,.101,'human')
    rod(gold,[s*.456,.953,.162],[s*.469,.917,.173],.115,.108,'human')
    oval(jade,s*.11,1.817,.205,.049,.025,.018,'human').rotation.z=s*.26
  }

  band(ochre,1.588,.314,.588,.884,.72,'chest')
  oval(amber,0,1.924,0,.684,.334,.402,'chest')
  oval(pale,0,1.673,.252,.388,.524,.146,'chest')
  oval(pale,0,2.105,.122,.369,.318,.339,'chest')
  for(const s of [-1,1]){
    for(let j=0;j<3;j++){
      const y=1.84-.18*j
      rod(ink,[s*(.528-.054*j),y,.087],[s*.202,y-.098,.357],.071,.004,'chest')
      rod(ink,[s*(.528-.054*j),y,-.087],[0,y-.09,-.392+.035*j],.058,.006,'chest')
    }
    rod(cloth,[s*.463,2.097,.152],[0,1.691,.419],.054,.067,'chest')
    rod(gold,[s*.482,2.055,.194],[0,1.621,.423],.022,.026,'chest')
  }
  jewel(gold,0,1.692,.436,.137,.175,.089,'chest')
  jewel(jade,0,1.692,.506,.079,.106,.057,'chest')
  band(ink,.937,.494,.382,.349,.731,'hips')
  band(cloth,1.095,.455,.399,.196,.828,'hips')
  for(const y of [1.02,1.193])band(gold,y,.46-(y-1)*.252,.46-(y-1)*.252,.035,.84,'hips')
  for(let i=0;i<16;i++){
    const a=i*PI/8
    jewel(gold,.439*sin(a),1.105,.373*cos(a),.054,.078,.046,'hips')
  }
  for(const z of [-1,1]){
    jewel(cloth,0,.878,.359*z,.232,.412,.094,'hips')
    jewel(gold,0,.829,.421*z,.159,.277,.044,'hips')
    jewel(ink,0,.845,.455*z,.084,.147,.022,'hips')
  }

  // 额纹沿眉骨收尖；黑眼框、浅色腮鬃、额头三横和虎牙在远镜头中保留剪影。
  oval(amber,0,2.463,.238,.54,.481,.489,'head')
  for(let j=0;j<3;j++){
    const y=2.877-j*.102,z=[.476,.594,.674][j]
    rod(ink,[0,y,z],[0,y-.113,z+.113-.032*j],.057,.034,'head')
    for(const s of [-1,1]){
      rod(ink,[0,y,z],[s*.135,y+.021,z-.021],.049,.032,'head')
      rod(ink,[s*.135,y+.021,z-.021],[s*(.232+j*.028),y+.029,z-.135+.019*j],.032,.003,'head')
    }
  }
  oval(ink,0,2.214,.697,.257,.121,.183,'jaw')
  oval(pale,0,2.147,.669,.226,.104,.193,'jaw')
  for(const s of [-1,1]){
    oval(ink,s*.423,2.823,.107,.166,.198,.103,'head').rotation.z=-s*.54
    oval(0xef975d,s*.424,2.814,.162,.104,.125,.084,'head').rotation.z=-s*.54
    for(let j=0;j<3;j++){
      rod(j===0?ochre:pale,[s*.312,2.538-.135*j,.328],[s*(.683-.024*j),2.557-.247*j,.08],.244,.004,'head')
      rod(ink,[s*.483,2.685-.159*j,.309],[s*.285,2.544-.139*j,.561],.076,.005,'head')
      rod(ink,[s*.41,2.689-.165*j,.077],[s*.161,2.71-.132*j,-.216],.066,.004,'head')
    }
    oval(pale,s*.209,2.583,.609,.211,.098,.093,'head').rotation.z=s*.312
    oval(ink,s*.213,2.52,.644,.205,.096,.084,'head').rotation.z=s*.37
    oval(jade,s*.212,2.509,.68,.133,.061,.064,'head').rotation.z=s*.33
    oval(ink,s*.196,2.512,.741,.025,.058,.012,'head')
    oval(pale,s*.256,2.31,.536,.217,.162,.147,'head')
    oval(pale,s*.129,2.301,.764,.155,.104,.136,'head')
    rod(pale,[s*.17,2.277,.813],[s*.147,2.048,.852],.057,.004,'head')
    for(let j=0;j<3;j++){
      const h=2.329-.032*j
      rod(ink,[s*(.173+.026*j),h,.861],[s*.464,h-.046*j,.758],.012,.003,'head')
    }
  }
  oval(ochre,0,2.462,.709,.117,.142,.133,'head')
  jewel(ink,0,2.381,.874,.133,.082,.059,'head')

  for(const s of [-1,1]){
    const arm='arm'+s,elbow='elbow'+s,paw='paw'+s
    const thigh='thigh'+s,knee='knee'+s,foot='foot'+s
    oval(amber,s*.632,1.925,0,.329,.324,.326,arm)
    rod(ochre,[s*.613,2.011,0],[s*.89,1.466,.04],.286,.191,arm)
    for(let i=0;i<3;i++){
      const y=2.138-.15*i
      for(const k of [-1,1]){
        const middle=[s*(.832+.051*i),y-.063,k*.216]
        rod(ink,[s*(.827+.061*i),y,0],middle,.084,.052,arm)
        rod(ink,middle,[s*(.588+.103*i),y-.132,k*(.334-.021*i)],.058,.007,arm)
      }
    }
    oval(ochre,s*.89,1.47,.04,.212,.218,.223,elbow)
    rod(amber,[s*.89,1.47,.04],[s*1.04,1.02,.34],.238,.148,elbow)
    for(let j=0;j<3;j++){
      const t=.47+.154*j
      const along=t=>[s*(.89+.149*t),1.47-.45*t,.04+.3*t]
      rod(j===1?cloth:gold,along(t),along(t+.162),.222-.043*t,.215-.043*t,elbow)
    }
    oval(amber,s*1.049,.963,.399,.235,.201,.221,paw)
    rod(ochre,[s*.22,1.066,0],[s*.37,.59,.12],.241,.177,thigh)
    oval(amber,s*.37,.589,.12,.183,.185,.18,knee)
    rod(ochre,[s*.37,.61,.12],[s*.42,.161,-.04],.188,.117,knee)
    for(let i=0;i<2;i++)rod(ink,[s*.546,.578-.125*i,.1],[s*.289,.574-.123*i,.246-.055*i],.048,.005,knee)
    oval(amber,s*.42,.132,.076,.216,.135,.273,foot)
    for(let j=-1;j<=1;j++){
      const x=s*(1.045+j*.133),z=.558-.062*j*j
      oval(ochre,x,.898,z,.095,.149,.087,paw)
      rod(pale,[x,.856,z],[x,.669,z+.115],.057,.003,paw)
      oval(pale,s*.424+j*.103,.095,.242-.027*j*j,.079,.09,.111,foot)
    }
  }
  for(let i=0;i<8;i++){
    const joint='tail'+i
    rod(amber,tip(i),tip(i+.7),.104-.005*i,.103-.005*i,joint)
    rod(ink,tip(i+.664),tip(i+1.08),.108-.005*i,.101-.005*i,joint)
  }
  return finish()
}

export function createWildBoss(root,reduced=false){
  const actor=new T.Group()
  actor.name='harimau'
  const {model,joints:j,fire,silk}=tiger()
  actor.add(model)
  const reveal=revealHunters(model)
  const shadow=contactShadow(3.24,.013),ring=groundRing(.927,0xff8241)
  const claws=createClaws(root,reduced)
  root.add(shadow,ring)
  let death
  function update(b,time,state,pose){
    const {phase,strike}=state.ridge
    const t=reduced?0:time,dead=!b.hp
    if(dead)death??=time
    else death=undefined
    const fade=dead?smoothstep(time-death,0,.69):0
    const p=pose?0:b.progress
    const change=phase==='transform'?smoothstep(p,.16,.72):1
    const flash=sin(change*PI)
    const charge=phase==='windup'?smoothstep(p,0,.87):0
    const leap=phase==='pounce'?sin(p*PI):0
    const recoil=phase==='recover'?(1-p)**2:0
    const stun=phase==='exposed'?smoothstep(p,0,.067)*(1-smoothstep(p,.84,1)):0
    const breathe=sin(t*3.2)
    const crouch=.87*charge+.71*recoil+stun+.43*flash
    let arc=leap*(strike===3?.48:.86)
    if(leap && strike!==3){
      for(const stone of RIDGE.pillars){
        const d=Math.hypot(b.x-stone.x,b.z-stone.z)
        arc=Math.max(arc,1.94*(1-smoothstep(d,RIDGE.pillarRadius,2.37))*smoothstep(leap,0,.51))
      }
    }
    j.human.scale.setScalar(Math.max(.001,1-smoothstep(change,.4,.54)))
    j.human.rotation.x=.18*flash+.022*breathe
    model.position.y=arc
    model.position.z=state.ridge.pillar===null?0:-.48*stun
    model.scale.setScalar(1-.87*fade)
    const form=smoothstep(change,.23,.49)*.68+.32*change
    j.hips.scale.setScalar(Math.max(.001,form))
    j.hips.position.y=(1.06-.241*crouch+.024*breathe)*form
    j.hips.rotation.set(.04+.51*leap,.13*charge*sin(strike*PI/2),.16*stun*sin(t*5.46))
    j.chest.rotation.set(.091+.677*crouch+.43*leap+.73*fade,.129*charge,.045*breathe)
    j.head.rotation.set(-.07-.572*charge-.74*leap+.34*stun,-.23*stun*sin(t*5.18),.062*breathe)
    j.jaw.rotation.x=.154+.053*breathe+.61*charge+.61*leap+.57*flash
    for(const s of [-1,1]){
      const swipe=s===(strike===2?-1:1)?1:.45
      j['arm'+s].rotation.set(.11-.64*crouch-(2.27+.41*swipe)*leap,.18*s,s*(.11+.31*charge+.79*flash))
      j['elbow'+s].rotation.x=-.39-.53*charge+(1.29+.18*swipe)*leap-.27*swipe
      j['paw'+s].rotation.x=.19-.27*charge-.05*leap
      j['thigh'+s].rotation.x=-.53*crouch+.55*leap
      j['knee'+s].rotation.x=1.06*crouch-.14*leap
      j['foot'+s].rotation.x=-.53*crouch+.15*leap
    }
    for(let i=0;i<8;i++){
      j['tail'+i].rotation.y=(.241+.086*sin(t*3-i*.41))*(i<4?1:-1)
      j['tail'+i].rotation.x=.118+.092*cos(t*3.2-i*.71)-.18*leap
    }
    const glow=reduced?0:flash
    silk.emissive.setRGB(.04+glow*.71+.096*charge,.016+glow*.46,.018+glow*.16)
    fire.emissive.setHex(charge||leap?0xff7428:0xffc64b)
    fire.emissiveIntensity=1+charge*1.2
    shadow.visible=ring.visible=!pose&&!dead
    ring.position.set(b.x,.05,b.z)
    ring.material.uniforms.tint.value.setHex(stun?0xffe468:0xff5930)
    shadow.position.set(b.x,.013,b.z)
    shadow.material.uniforms.strength.value=1/(1+2*arc)
    reveal(state,pose,t,charge,b.enraged?.54:0,fade*.89)
    claws(b,state,t,pose,flash)
  }
  return {actor,update}
}
