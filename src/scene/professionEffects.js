import * as T from 'three'
import { CHARGE } from '../game/roles.ts'
import { isMinyak } from '../game/combat.ts'
import { createSpellBatches, sprite } from './professionBatches.js'

const {sin,cos,PI}=Math, tau=2*PI
const {smoothstep,clamp,lerp}=T.MathUtils
export const spellColor={
  fire:0xff7723, bind:0x4aeaff, thunder:0x69adff,
  dart:0x8dffb3, net:0xc2fc54, seeker:0x30fff1,
  herb:0x76ff66, mist:0x44ffac, shield:0xbaff56,
  poison:0xe3ff28, venom:0xcbff23,
}
const spells={
  bomoh:{attack:'fire',castQ:'bind',castE:'thunder'},
  ranger:{attack:'dart',castQ:'net',castE:'seeker'},
  healer:{attack:'herb',castQ:'mist',castE:'shield'},
}
const lifetime={bolt:.41,heal:.69,absorb:.39,snare:.77,burst:.47}

export function createProfessionEffects(scene,team,partner,reduced,jumpHeight) {
  const batch=createSpellBatches(scene)
  const {mote,stroke}=batch
  const seats=[team,partner].map(model=>({model,cast:null,released:-Infinity}))
  // 远距离吹箭尚未命中时，同一位游侠已经能打出追踪箭。
  const origins=new Map()
  const pulses=[]
  const a=new T.Vector3(), b=new T.Vector3(), tip=new T.Vector3()

  // 短暂爆发只消费一次事件。弹体、地阵、盾和标记完全由当前快照恢复。
  function event(e,time) {
    if(e.type==='ability') {
      const seat=seats[e.seat ?? 0]
      seat.cast=e.ability
      seat.released=time
    }else if(lifetime[e.type]) {
      if(pulses.length===8)pulses.shift()
      pulses.push({type:e.type,x:e.x,z:e.z,start:time})
    }
  }
  function charge(p,seat,pose,time) {
    if(!p?.hp || !seat.model || !spells[p.job])return
    const kind=pose ? spells[p.job].castE : time-seat.released<.18 ? seat.cast : spells[p.job][p.action]
    if(!kind)return
    const progress=pose ? pose.draw : p.progress
    const charged=!pose && p.action==='attack' && p.charged
    const power=pose ? 1-smoothstep(Math.abs(progress-.42),0,.31) :
      charged ? smoothstep(progress,0,CHARGE.release)*(1-smoothstep(progress,CHARGE.release,.98)) :
      Math.max(1-smoothstep(Math.abs(progress-.4),0,.36),1-smoothstep(time-seat.released,0,.18))
    if(power<=0)return
    seat.model.bladeTip.getWorldPosition(tip)
    const {x,y,z}=tip, color=spellColor[kind], size=(pose ? .5 : charged ? .68 : .32)*power
    mote(sprite.orb,x,y,z,size,size,color,reduced ? .46 : .97,0,.06)
    if(reduced)return
    const radius=charged ? .56-.37*power : (pose ? .36 : .23)*(.55+.45*power)
    for(let i=0;i<8;i++) {
      const angle=i*PI/4+progress*6
      const leaf=p.job==='healer' || (p.job==='ranger' && i%2)
      const shape=charged && i%2 ? sprite.charm : leaf ? sprite.leaf : sprite.orb
      mote(shape,x+radius*sin(angle),y+.77*radius*cos(angle),
        z+radius*.65*cos(angle),.056,.096,color,.83*power,angle)
    }
  }

  // 仅在发射时记录武器挂点，角色移动不会拖走已出手的弹体。
  // 模拟给出从玩家脚底到目标的实时插值。用同一进度修正初始挂点偏移，再加纵向弧度。
  function shot(s,state) {
    const seat=seats[s.seat]
    let start=origins.get(s.id)
    const t=s.progress
    const fire=s.kind==='fire', herb=s.kind==='herb', seeker=s.kind==='seeker'
    const toxic=s.combo===3 && s.shadeId===undefined && (herb || s.kind==='dart')
    const color=toxic ? spellColor.poison : spellColor[s.kind]
    if(!start) {
      start=new T.Vector3()
      if(seat.model && t<.5)seat.model.bladeTip.getWorldPosition(start)
      else start.set(s.fromX,1.3,s.fromZ)
      origins.set(s.id,start)
    }
    const boss=s.bossId===1 ? state.twin : state.boss
    const height=s.shadeId!==undefined ? .62 : .98+(!boss || isMinyak(state,boss) ? 0 : jumpHeight(boss))
    const arc=reduced ? 0 : herb ? .94 : seeker ? .5 : fire ? .34 : .055
    const dx=(s.x-s.fromX)/Math.max(.0001,t), dz=(s.z-s.fromZ)/Math.max(.0001,t)
    const yaw=t ? Math.atan2(dx,dz) : (s.seat===1 ? state.partner : state.player).yaw
    function point(out,u,side=0,lift=0) {
      return out.set(start.x+(s.fromX-start.x+dx)*u+cos(yaw)*side,
        lerp(start.y,height,u)+4*arc*u*(1-u)+lift,
        start.z+(s.fromZ-start.z+dz)*u-sin(yaw)*side)
    }
    point(tip,t)
    const {x,y,z}=tip, width=s.charged ? .68 : fire || seeker ? .43 : herb || toxic ? .33 : .19
    mote(sprite.orb,x,y,z,width,width,color,reduced ? .61 : 1)
    if(fire) {
      const scale=s.charged ? 1.55 : 1
      mote(sprite.charm,x,y,z,.103*scale,.205*scale,0xffad39,.94,reduced ? 0 : .31-.65*t)
    }else if(herb){
      for(let i=0;i<4;i++) {
        const angle=i*PI/2+(reduced ? 0 : t*9)
        mote(sprite.leaf,x+.148*sin(angle),y+.112*cos(angle),z+.101*cos(angle),.085,.142,0xc1ff51,.92,angle)
      }
    }else{
      const length=seeker ? .85 : .55
      const tailX=x-length*sin(yaw),tailZ=z-length*cos(yaw)
      a.set(tailX,y,tailZ)
      stroke(a,tip,.064,color)
      a.lerp(tip,.31)
      for(const side of [-1,1]) {
        b.set(tailX+side*.116*cos(yaw),y+.037,tailZ-side*.116*sin(yaw))
        stroke(b,a,.041,seeker ? 0xffec77 : color)
      }
    }
    if(toxic)mote(sprite.bubble,x,y,z,.17,.17,color,.97)
    if(reduced || !t)return
    const steps=9, tail=Math.min(t,seeker ? .43 : .32)
    for(let i=1;i<=steps;i++){
      const f=i/steps, u=t-tail*f
      point(a,u)
      point(b,u+tail/steps)
      stroke(a,b,width*.38*(1-f*.71),color,.84*(1-f*.88))
      const swirl=t*11-i*1.35
      if(seeker || s.charged) {
        const radius=f*.145
        point(a,u,radius*cos(swirl),radius*sin(swirl))
        point(b,u+tail/steps,radius*cos(swirl+1.35),radius*sin(swirl+1.35))
        stroke(a,b,.05,seeker ? 0xa6ff55 : 0xffca52,.74*(1-f*.7))
      }else if(toxic && i%2){
        mote(sprite.bubble,a.x+.09*sin(swirl),a.y+.13*cos(swirl),a.z,.087,.087,color,.83-f*.62)
      }else if(fire || herb){
        mote(herb ? sprite.leaf : sprite.orb,a.x+.12*sin(swirl),a.y+.12*cos(swirl),a.z,
          .065,.104,herb ? color : 0xffcb42,.94-f*.78,swirl)
      }
    }
  }

  function drawField(f,time) {
    const age=clamp(1-f.remaining/f.duration,0,1)
    const phase=reduced ? 0 : time*2.2
    batch.field(f,age,phase)
    if(reduced)return
    const color=spellColor[f.kind]
    for(let i=0;i<12;i++) {
      const angle=tau*i/12, k=(i*.618+time*.73)%1
      const r=f.radius, s=sin(angle), c=cos(angle)
      if(f.kind==='venom'){
        const x=f.x+s*r*(.42+.37*k),z=f.z+c*r*(.42+.37*k),w=.069+.014*(i%5)
        mote(sprite.mist,x,.19+.32*k,z,.87,.46,color,.37*sin(k*PI))
        mote(sprite.bubble,x,.13+.88*k,z,w,w,color,.92*sin(k*PI))
      }else if(f.kind==='mist'){
        const x=f.x+s*r*(.31+.062*(i%10)),z=f.z+c*r*(.31+.062*(i%10))
        mote(sprite.mist,x,.14+.48*k,z,1.2,.5,color,.34*sin(k*PI))
        mote(sprite.leaf,x,.12+k,z,.06,.125,0xcdff75,.78*sin(k*PI),angle+phase)
      }else if(f.kind==='net'){
        const x=f.x+s*r*.93,z=f.z+c*r*.93
        mote(sprite.leaf,x,.15+.046*sin(phase+i),z,.11,.22,color,.91,s*.86)
      }else if(f.kind==='bind'){
        const x=f.x+s*r*.915,z=f.z+c*r*.915
        mote(sprite.charm,x,.18+.19*k,z,.083,.157,color,.78*sin(PI*k),s*.28)
      }else{
        const radius=r*(1-age)
        a.set(f.x+s*radius,.045,f.z+c*radius)
        b.set(a.x+s*.19,a.y+(.42+age*.86)*k,a.z+c*.19)
        stroke(a,b,.067,color,.79*sin(k*PI))
      }
    }
  }
  function coil(x,y,z,radius,angle,rise,color,alpha) {
    const n=24
    a.set(x+radius*sin(angle),y,z+radius*cos(angle))
    for(let i=1;i<=n;i++) {
      const u=i/n,theta=angle+tau*u
      b.set(x+radius*sin(theta),y+rise*u+.042*sin(theta*3),z+radius*cos(theta))
      stroke(a,b,.083,color,alpha)
      a.copy(b)
    }
  }
  function status(enemy,time,lift) {
    if(!enemy?.hp)return
    const {x,z,mark,slow}=enemy
    if(mark>0) {
      const radius=reduced ? .46 : .46+.032*sin(time*6)
      mote(sprite.mark,x,1.24+lift,z,radius,radius,spellColor.seeker,
        .54+.46*smoothstep(mark,0,.4),reduced ? 0 : .22*sin(time*3),.79)
    }
    if(slow>0)coil(x,.19+lift,z,.59,reduced ? 0 : time*2,.19,spellColor.bind,.78)
    if(enemy.poison>0)for(let i=0;i<(reduced ? 3 : 9);i++){
      const k=reduced ? .43+i*.18 : (time*.98+i*.618)%1
      const angle=2.4*i+(reduced ? 0 : .77*time)
      const size=.065+.071*k
      mote(sprite.bubble,x+.59*sin(angle),.23+1.53*k+lift,z+.59*cos(angle),
        size,size,spellColor.poison,Math.sin(k*PI),0,.16)
    }
  }
  function lightning(x,z,t) {
    // 主干与两条分叉固定在同一落点，沿高度细分；减少动态效果时只保留短主干。
    for(let strand=0;strand<(reduced ? 1 : 3);strand++){
      const side=strand===1 ? -1 : 1
      const height=reduced ? 2.6 : strand ? 3.45 : 10.4
      a.set(x,.09,z)
      for(let i=1;i<=16;i++) {
        const u=i/16, sway=strand ? side*u*1.64 : 0
        const seed=i*8.2+strand+x+z
        b.set(x+sway+sin(seed*4.1)*.39*u**.4,height*u,z+cos(seed*6.7)*.48*u**.4)
        stroke(a,b,strand ? .095 : .22,spellColor.thunder,(1-t*t)*(reduced ? .48 : strand ? .81 : 1.18))
        a.copy(b)
      }
    }
    if(!reduced)coil(x,.17,z,.52+2.58*(1-(1-t)**3),0,0,spellColor.thunder,1-t)
  }
  function pulse({x,z,type},t) {
    if(type==='bolt')return lightning(x,z,t)
    if(type==='burst'){
      const radius=CHARGE.radius
      coil(x,.081,z,radius,0,0,0xffbf41,1-t*t)
      if(reduced)return
      const wave=1-(1-t)**3
      for(let i=0;i<16;i++){
        const angle=tau*i/16, r=radius*wave*(.67+.09*(i%4))
        const height=sin(t*PI)*(.58+.18*(i%5))
        mote(sprite.orb,x+r*sin(angle),.16+height,z+r*cos(angle),.21,.47,spellColor.fire,1-t,angle*.1)
      }
      return
    }
    if(type==='heal'){
      for(let i=0;i<(reduced ? 1 : 4);i++) {
        const angle=reduced ? .8 : i*2.4+t, k=reduced ? .77 : (t+i*.17)%1
        mote(sprite.heal,x+.64*sin(angle),.48+1.63*k,z+.64*cos(angle),.21,.21,
          spellColor.mist,(1-t*t)*sin(k*PI),0,.35)
      }
    }else{
      const net=type==='snare'
      const color=net ? spellColor.net : spellColor.shield
      const radius=net ? .59+.44*(reduced ? 0 : (1-t)**3) : 1.16
      coil(x,net ? .12 : .69,z,radius,reduced ? 0 : t*4,net ? 1.01 : .61,color,1-t*t)
      if(!reduced)for(let i=0;i<9;i++) {
        const angle=i*tau/9+t*4
        mote(sprite.leaf,x+radius*sin(angle),.28+i*.13+t*.32,z+radius*cos(angle),.109,.22,color,1-t,angle)
      }
    }
  }

  function update(state,time,pose) {
    batch.clear()
    charge(state.player,seats[0],pose,time)
    charge(state.partner,seats[1],pose,time)
    if(!pose){
      for(const actor of [state.player,state.partner]){
        if(actor?.hp && actor.shield>0)batch.ward(actor,reduced ? 0 : time*4)
      }
      for(const enemy of [state.boss,state.twin]){
        if(enemy)status(enemy,time,isMinyak(state,enemy) ? 0 : jumpHeight(enemy))
      }
      // 终结一击可直接结算，该帧快照可能还保留刚命中或到期的条目。
      for(const id of origins.keys())if(!state.shots.some(s=>s.id===id))origins.delete(id)
      for(const s of state.shots)if(s.progress<1)shot(s,state)
      for(const f of state.fields)if(f.remaining>0)drawField(f,time)
      for(let i=pulses.length-1;i>=0;i--){
        const e=pulses[i], t=(time-e.start)/lifetime[e.type]
        if(t>=1 || t<0)pulses.splice(i,1)
        else pulse(e,t)
      }
    }
    batch.finish()
  }
  function reset() {
    pulses.length=0
    origins.clear()
    for(const seat of seats){
      seat.cast=null
      seat.released=-Infinity
    }
    batch.clear()
  }
  return {update,event,reset}
}
