import { crossing, distanceToEdge } from './arenaBounds.ts'
import type { Battle, Boss, Player } from './combat.ts'
import type { Field } from './roles.ts'

type Point={x:number,z:number}
export type RidgeState={
  phase:'transform'|'windup'|'pounce'|'recover'|'exposed'
  strike:1|2|3, cycle:number, pillar:number|null, hitMask:number
  dodgeSide?:number, dodged?:true, intercept?:number
}
export const RIDGE={
  bossHp:1220, width:2.2, lockAt:.63, pillarRadius:.76, transform:1.8, exposed:4.6,
  pillars:Array.from({length:6},(_,i)=>({x:Math.sin(i*Math.PI/3)*7.5,z:Math.cos(i*Math.PI/3)*7.5})),
} as const

export function startRidge(s:Battle) {
  s.ridge={phase:'transform',strike:1,cycle:1,pillar:null,hitMask:0}
  s.boss.kind='harimau'
  s.boss.duration=RIDGE.transform
}

// 猎人和虎人落地时都不能留在柱内。前两扑可跃过柱顶，第三扑由整段扫掠确定首个撞点。
export function clearPillars(p:Point,radius:number) {
  for(const pillar of RIDGE.pillars) {
    const dx=p.x-pillar.x,dz=p.z-pillar.z,d=Math.hypot(dx,dz)
    const limit=RIDGE.pillarRadius+radius
    if(d>=limit)continue
    p.x=pillar.x+limit*(d?dx/d:1)
    p.z=pillar.z+limit*(d?dz/d:0)
  }
}

function aim(s:Battle) {
  const r=s.ridge!,b=s.boss
  if(!s.partner?.hp)b.targetSeat=0
  else if(!s.player.hp)b.targetSeat=1
  const p=b.targetSeat?s.partner!:s.player
  // 只在亮爪阶段封惯用闪避侧，锁定后与普通短扑使用同一条轨迹。
  const angle=Math.atan2(p.x-b.x,p.z-b.z)
  const offset=r.intercept && !b.targetSeat?r.intercept*1.65:0
  const x=p.x-b.x+Math.cos(angle)*offset,z=p.z-b.z-Math.sin(angle)*offset
  b.yaw=Math.atan2(x,z)
  const dx=Math.sin(b.yaw),dz=Math.cos(b.yaw)
  const edge=distanceToEdge(b,dx,dz)
  let length=Math.min(edge,Math.hypot(x,z)+1.5,8)
  r.pillar=null
  if(r.strike===3) {
    // 第三扑越过诱饵一直扑到场边。预警和实际运动共用这个截断后的终点。
    let nearest=Infinity
    RIDGE.pillars.forEach((pillar,i)=>{
      const at=crossing(b,b.x+dx*edge,b.z+dz*edge,pillar,RIDGE.pillarRadius+.55)
      if(at<nearest) {nearest=at;r.pillar=i}
    })
    length=edge*Math.min(1,nearest)
  }
  b.targetX=b.x+dx*length
  b.targetZ=b.z+dz*length
}

function enter(s:Battle,phase:RidgeState['phase'],duration:number) {
  const r=s.ridge!,b=s.boss
  r.phase=phase
  b.action=phase==='exposed'?'stunned':phase==='transform'?'chase':phase
  b.duration=duration
  b.progress=0
  b.stagger=phase==='exposed'?b.maxStagger:0
}

function wind(s:Battle) {
  const r=s.ridge!, b=s.boss
  // 每轮换人引敌。短扑后落在柱旁也给下一扑留出助跑距离。
  clearPillars(b,1.05)
  r.hitMask=0
  b.targetSeat=s.partner?.hp && (r.cycle%2===0 || !s.player.hp)?1:0
  delete r.dodged
  delete r.intercept
  // 连续两次向同侧躲短扑，下一次只预判一次。第三扑始终可以正常引向石柱。
  if(!b.targetSeat && r.strike!==3 && Math.abs(r.dodgeSide??0)>=2) {
    r.intercept=Math.sign(r.dodgeSide!)
    delete r.dodgeSide
  }
  enter(s,'windup',(r.strike===3?2.35:1.2)*(b.enraged ? .86 : 1))
  aim(s)
}

type Effects={
  hit:(s:Battle,p:Player,amount:number)=>void
  firstNet:(s:Battle,b:Boss,x:number,z:number)=>{at:number,net?:Field}
  snare:(s:Battle,b:Boss,net:Field)=>void
}
export function updateRidge(s:Battle,before:number,fx:Effects) {
  const r=s.ridge!,b=s.boss
  if(!b.targetSeat && r.strike!==3 && !r.dodged &&
    ((r.phase==='windup' && before>=RIDGE.lockAt) || r.phase==='pounce') && s.player.action==='dodge') {
    const side=Math.sin(s.player.yaw-b.yaw)
    if(Math.abs(side)>.6) {
      const last=r.dodgeSide??0
      r.dodgeSide=(last*side>0?last:0)+Math.sign(side)
      r.dodged=true
    }
  }
  switch(r.phase) {
    case 'transform':
      if(b.progress===1)wind(s)
      break
    case 'windup':
      if(before<RIDGE.lockAt)aim(s)
      if(b.progress===1) {
        b.attacks++
        enter(s,'pounce',Math.max(.23,Math.hypot(b.x-b.targetX,b.z-b.targetZ)/(b.slow?15:24)))
      }
      break
    case 'pounce': {
      const t=(b.progress-before)/(1-before)
      const x=b.x+(b.targetX-b.x)*t,z=b.z+(b.targetZ-b.z)*t
      const {at,net}=fx.firstNet(s,b,x,z)
      const endX=b.x+(x-b.x)*Math.min(1,at),endZ=b.z+(z-b.z)*Math.min(1,at)
      // 同一扑每人只判定一次。前排闪过后，后排仍需自己躲避。
      for(const seat of [0,1] as const) {
        const p=seat?s.partner:s.player
        if(!p?.hp || (r.hitMask&(1<<seat)))continue
        const contact=crossing(b,endX,endZ,p,RIDGE.width/2)
        if(contact>1 || (net && contact===1))continue
        r.hitMask|=1<<seat
        fx.hit(s,p,r.strike===3?32:17)
      }
      b.x=endX
      b.z=endZ
      if(s.status!=='playing')return
      if((net || b.progress===1) && !b.targetSeat && r.strike!==3 && !r.dodged)delete r.dodgeSide
      if(net) {
        fx.snare(s,b,net)
        r.phase='exposed'
        r.pillar=null
      } else if(b.progress===1) {
        if(r.pillar!==null) {
          enter(s,'exposed',RIDGE.exposed)
          s.events.push({type:'stun',target:'boss',seat:b.targetSeat,x:b.x,z:b.z})
        } else {
          clearPillars(b,.6)
          enter(s,'recover',r.strike===3?1.55:.48)
        }
      }
      break
    }
    case 'exposed':
    case 'recover':
      if(b.progress<1)return
      if(r.strike===3) { r.cycle++;r.strike=1 }
      else r.strike=r.strike===1?2:3
      wind(s)
  }
}
