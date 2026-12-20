import { MathUtils, Vector3 } from 'three'

const {clamp,smoothstep}=MathUtils
const {sin,cos,PI}=Math

// 关节、重心和投影都按战斗进度采样，联机插值或暂停时不会多打一次。
export function pulse(t,at,width) {
  return 1-smoothstep(Math.abs(t-at),0,width)
}

// 战斗快照可能只有时间戳而没有当帧事件。先过滤未到达的时间，0 也是有效的起点。
export function afterglow(now,at,duration) {
  return at!=null && now>=at ? 1-smoothstep(now-at,0,duration) : 0
}

export function leap(t,start,end) {
  const k=clamp((t-start)/(end-start),0,1)
  return 4*k*(1-k)
}

// 陆行灵宠从主人身侧跑去另一侧时，沿垂直于行进方向的弧线绕开双脚。
export function detour(from,to,owner,out) {
  const dx=to.x-from.x,dz=to.z-from.z,length=Math.hypot(dx,dz)
  out.set(0,0,0)
  if(length<.01)return
  const x=owner.x-from.x,z=owner.z-from.z
  const u=(x*dx+z*dz)/(length*length)
  if(u<=0 || u>=1)return
  const offset=(z*dx-x*dz)/length
  const bend=clamp((.72-Math.abs(offset))/sin(PI*u),0,1.16)
  out.set(-dz,0,dx).multiplyScalar((offset<0 ? 1 : -1)*bend/length)
}

// 出击方向只在起步时选一次。敌人切过主人或镜头转向，不会把灵宠翻到另一侧。
export function createPetMotion(land) {
  const start=new Vector3(),goal=new Vector3(),bend=new Vector3(),back=new Vector3()
  let dx=0,dz=0,side=1,reach=0,returning=false
  let focusX=0,focusZ=0,previous=0
  function begin(from,p,attack) {
    start.copy(from)
    previous=0
    focusX=attack.x
    focusZ=attack.z
    const x=attack.x-from.x,z=attack.z-from.z
    reach=Math.hypot(x,z)
    dx=reach>.05 ? x/reach : sin(p.yaw)
    dz=reach>.05 ? z/reach : cos(p.yaw)
    side=Math.sign((from.x-p.x)*dz-(from.z-p.z)*dx)||1
    returning=false
    if(land)detour(from,attack,p,bend)
  }
  function place(pos,attack,p,home,reduced) {
    const {move,progress:t}=attack
    // 小鬼闪现时平滑修正扑击方向，锁定后在首段命中前赶到落点。
    const correction=clamp((t-previous)/Math.max(.001,.48-previous),0,1)
    focusX+=(attack.x-focusX)*correction
    focusZ+=(attack.z-focusZ)*correction
    previous=t
    const amount=reduced ? .3 : 1
    // gap 是与目标的前后间距，flank 是侧向偏移。飞弹招走到侧翼后停住施法。
    let gap=.65,flank=.28,height=0,arrive=.43
    const shot=move==='crescent'||move==='feathers'||move==='thorns'
    if(shot) {
      const range=clamp(reach*.37,.45,1.92)
      const recoil=pulse(t,.27,.065)+(move==='crescent'?0:pulse(t,.39,.065))+
        (move==='feathers'?pulse(t,.51,.065):0)
      const forward=range-.21*recoil*amount
      flank=(move==='thorns' ? .47 : .86)*amount
      height=land ? 0 : 1.91+.15*recoil*amount
      goal.set(start.x+dx*forward+dz*flank*side,height,start.z+dz*forward-dx*flank*side)
      arrive=.235
    } else {
      switch(move){
        case 'claw': {
          const left=pulse(t,.5,.082),right=pulse(t,.62,.082)
          gap=.72-.25*(left+right)
          flank=.27+.19*(left-right)
          break
        }
        case 'pounce': gap=.46; arrive=.50; break
        case 'roar': gap=1.05+.18*pulse(t,.59,.095); flank=.57; break
        case 'ram': gap=.43+.28*smoothstep(t,.5,.625); arrive=.5; break
        case 'stomp': gap=.63; flank=.43; arrive=.515; break
        case 'dive': {
          const strike=pulse(t,.5,.22)
          gap=.93-.57*strike
          height=1.7-.93*strike
          arrive=.49
          break
        }
        case 'gale': gap=1.07; height=1.94-.66*pulse(t,.56,.16)*amount; break
        case 'eclipse': gap=1.19; height=2.32-.97*pulse(t,.56,.19)*amount; break
        case 'dust': {
          const sweep=smoothstep(t,.32,.8)*PI*amount
          gap=.72*cos(sweep)
          flank=.34+.69*sin(sweep)
          height=2.18+.09*cos(16*t*PI)*amount
          break
        }
      }
      goal.set(focusX-dx*gap+dz*side*flank,height,focusZ-dz*gap-dx*side*flank)
    }

    const k=smoothstep(t,shot ? 0 : .045,arrive)
    pos.lerpVectors(start,goal,k)
    if(land) {
      pos.addScaledVector(bend,sin(k*PI))
      if(move==='pounce')pos.y+=1.09*leap(t,.115,.5)*amount
      if(move==='stomp')pos.y+=.86*leap(t,.208,.56)*amount
    }else{
      pos.y+=amount*(move==='dive' ? 1.04*leap(t,.02,.446) : .24*sin(k*PI))
    }
    if(t>=.75) {
      if(!returning) {
        returning=true
        back.copy(pos)
        if(land)detour(back,home,p,bend)
      }
      const f=smoothstep(t,.75,1)
      pos.lerpVectors(back,home,f)
      if(land)pos.addScaledVector(bend,sin(f*PI))
      else pos.y+=.34*sin(f*PI)*amount
    }
    return Math.atan2(focusX-pos.x,focusZ-pos.z)
  }
  return {begin,place}
}
