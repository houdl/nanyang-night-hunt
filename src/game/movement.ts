import type { Battle } from './combat.ts'

export type Movement={still:number,running:number,paired:number}

// 只记录玩家本人的移动，采样在漩涡吸附和碰撞推挤之前。换打法后旧习惯很快失效。
export function observeMovement(s:Battle,distance:number,dt:number) {
  const m=s.movement!,p=s.player,q=s.partner
  const free=!p.stoneUntil && p.action!=='hurt' &&
    !(s.stilts?.cast?.move==='thread' && s.stilts.cast.target===0 && s.boss.action==='pounce')
  const update=(time:number,yes:boolean)=>yes?Math.min(3,time+dt):Math.max(0,time-dt*2)
  m.still=update(m.still,free && distance<.5*dt)
  m.running=update(m.running,free && distance>=2*dt)
  m.paired=update(m.paired,!!q?.hp && Math.hypot(p.x-q.x,p.z-q.z)<3.5)
}

export type Habit=keyof Movement
export function habit(s:Battle):Habit|undefined {
  const m=s.movement
  if(!m)return
  if(m.paired+1e-9>=2 && s.partner?.hp && Math.hypot(s.player.x-s.partner.x,s.player.z-s.partner.z)<3.5)return 'paired'
  if(m.still+1e-9>=2)return 'still'
  if(m.running+1e-9>=2)return 'running'
}
