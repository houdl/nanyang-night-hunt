import { AID, inAidArea } from './aid.ts'
import { ALLEY, canPullSand, inOil, nearestRope } from './alley.ts'
import type { Battle, Player } from './combat.ts'
import { RUN_SPEED } from './roles.ts'
import { boundByThread } from './haunt.ts'
import { STILTS, canLightLamp, lampUnlocked, nextMarked } from './stilts.ts'

type Seat=0|1
type Point={x:number,z:number}
export type AssistTask={
  kind:'rope'|'lamp'|'lure'|'cover'|'evade'
  ready:boolean,follow:boolean,danger:boolean
}
const gap=(p:Point,q:Point)=>Math.hypot(q.x-p.x,q.z-p.z)

// 以普通跑速估算，计入油污和当前硬直。不能到达就让两人各自避险。
function arrival(s:Battle,p:Player|undefined) {
  if(!p?.hp || p.stoneUntil || boundByThread(s,p))return Infinity
  const walk=s.stilts ? gap(p,s.stilts.lamp)-STILTS.reach : gap(p,nearestRope(p))-ALLEY.reach
  const lock=p.action==='idle' || p.action==='run' || p.action==='attack' ? 0 : p.duration*(1-p.progress)
  return lock+Math.max(0,walk)/(RUN_SPEED*(inOil(s,p)?ALLEY.oilSpeed:1))
}

// HUD 和托管输入都从同一份快照算分工。席位调换后仍按场上的同一个人分配机关。
export function assistTask(s:Battle,seat:Seat):AssistTask|undefined {
  const g=s.aid?.guest,c=g?.cast,p=seat?s.partner:s.player,h=s.stilts
  if(!g?.joint || s.status!=='playing' || !s.boss.hp || !p?.hp || g.until<=s.time ||
    (!s.alley && !h) || boundByThread(s,p) || p.stoneUntil)return
  const warning=c && !c.resolved && c.hitAt>s.time
  const follow=!!(warning && c.follow)
  const windup=h?AID.tide.windup:AID.curse.windup
  if(!follow && (g.casts!==2 || s.time+windup>=g.until-1e-9))return
  const danger=!!warning && inAidArea(s,p)
  const task=(kind:AssistTask['kind'],ready=false):AssistTask=>({kind,ready,follow,danger})
  // 第二发开始预备，第三发锁定后以实际倒计时为准。常规预警仍需躲避。
  const remaining=follow?c!.hitAt-s.time:Math.max(0,g.start+AID.followAt-s.time)+windup
  if(h) {
    // 失衡快结束时预告下轮交换分工，不会提前激活灯架。
    const change=h.phase==='exposed'
    if(change) {
      if(!s.player.hp || !s.partner?.hp)return // 下轮仅剩一人，不会交换月印。
      const left=s.boss.duration*(1-s.boss.progress)
      if(left>1.2 || s.time+left+STILTS.chaseTime+windup>=g.until)return
    } else if(h.phase!=='hunt' || h.light)return
    const pair=s.player.hp && s.partner?.hp
    const marked=pair ? (change?nextMarked(s):h.marked) : seat
    const lighter=pair ? 1-marked : marked
    const open=lampUnlocked(s)
    if(h.cast?.move==='ritual')return
    if(!open && h.cast && h.cast.move!=='leech' && h.cast.move!=='walker' && follow)
      return task('evade')
    if(arrival(s,lighter?s.partner:s.player)>remaining)return task('evade')
    if(seat!==lighter || !open && seat===marked)return task(open?'cover':'lure')
    return task('lamp',follow && canLightLamp(s,p))
  }
  const a=s.alley!
  if(a.sand)return
  if(a.cooldown>=remaining)return task('evade')
  // 就近分配。都能及时拉绳时优先选圈外人，平手时由未被主将盯上的人负责。
  const score=(actor:Player|undefined)=>{
    const eta=arrival(s,actor)
    if(!actor || eta>remaining)return Infinity
    // 已能立即操作的猎人优先于仍在赶路的人。成功拉绳会在同一模拟步先于扣血生效。
    const ready=follow && canPullSand(s,actor)
    return eta+(warning && inAidArea(s,actor)?1:0)-(ready?2:0)
  }
  const left=score(s.player),right=score(s.partner)
  if(!Number.isFinite(Math.min(left,right)))return task('evade')
  const target=s.boss.targetSeat??g.firstSeat??c?.seat
  const guard=left===right ? (target===0?1:0) : left<right?0:1
  if(seat!==guard)return task('cover')
  return task('rope',follow && canPullSand(s,p))
}
