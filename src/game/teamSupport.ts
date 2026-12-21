import type { AllyTactic, Battle, BattleInput, Player } from './combat.ts'
import { AGENT_CONFIG } from './agentConfig.ts'
import { lakeUnsafe } from './lake.ts'
import { KITS } from './roles.ts'

type Seat=0|1
type Point={x:number,z:number}
const gap=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.z-b.z)

// 只在安全空档接管分工。追猎双敌、援军预警和各关机制仍由原走位逻辑处理。
function available(s:Battle,seat:Seat,p:Player) {
  const {boss:b,stilts:h,lake}=s
  const cast=s.aid?.guest?.cast
  if(!b.hp || s.status!=='playing' || s.twin?.hp || cast && !cast.resolved || p.stoneUntil)return false
  if(b.action!=='chase' && b.action!=='recover' && b.action!=='stunned')return false
  if(h)return !h.cast && (h.phase==='exposed' || !!h.light)
  if(lake)return !lake.move && !lake.ready[1-seat] &&
    !lakeUnsafe(s,p) && Math.hypot(p.x,p.z)<=lake.radius-.3
  return !!s.alley
}

// 只抢破绽开头的一轮。巨龙破招后休整 1.2 秒，普通招式的收招均不足一秒。
export function focusWindow(s:Battle,seat:Seat):boolean {
  const b=s.boss,p=seat?s.partner:s.player,mate=seat?s.player:s.partner
  if(s.lake ? b.action!=='recover' || b.duration<1 : b.action!=='stunned')return false
  return !!p?.hp && !!mate?.hp && available(s,seat,p) && b.progress*b.duration<1.2 && (1-b.progress)*b.duration>=.2
}

export function focusOpening(s:Battle,seat:Seat):boolean {
  const b=s.boss,mate=seat?s.player:s.partner
  if(!mate || !focusWindow(s,seat))return false
  const distance=gap(mate,b)
  switch(mate.action) {
    case 'attack':case 'counter':return distance<=KITS[mate.job].range
    case 'dash':return distance<=7
    case 'castQ':return mate.job==='bomoh' && distance<=7.5
    case 'castE':return mate.job!=='healer' && distance<=7.5
    default:return false
  }
}

export function supportInput(s:Battle,seat:Seat,tactic?:AllyTactic):BattleInput|undefined {
  const p=seat?s.partner:s.player,mate=seat?s.player:s.partner,b=s.boss
  if(!p?.hp || !mate?.hp || mate.hp>mate.maxHp*AGENT_CONFIG.urgentHpRatio || !available(s,seat,p))return
  if(p.action!=='idle' && p.action!=='run' && p.action!=='attack' && p.progress<1)return
  const kit=KITS[p.job],q=!p.counterCd && p.energy>=kit.qCost
  const keys:BattleInput={x:0,z:0,attack:false,dodge:false,counter:false,dash:false}
  const walk=(to:Point)=>{
    const d=Math.max(1,gap(p,to))
    keys.x=(to.x-p.x)/d
    keys.z=(to.z-p.z)/d
  }
  if(p.job==='healer') {
    const e=!p.dashCd && p.energy>=kit.eCost && !mate.shield
    const distance=gap(p,mate)
    if(q && distance<=4.6)keys.counter=true
    else if(e && distance<=7.5)keys.dash=true
    else if((q || e) && !lakeUnsafe(s,mate))walk(mate)
    else return
  } else {
    // 留住原本的守绳与引滑机会。油鬼仔追着搭档时，缚阵减速，或站到来路上拦截。
    if(!s.alley || s.alley.sand || s.alley.cooldown<=1.5 || !q ||
      b.action!=='chase' || b.targetSeat!==1-seat)return
    if(p.job==='bomoh') {
      if(b.slow || gap(p,b)>7.5)return
      keys.counter=true
    } else {
      const d=gap(b,mate)
      if(d<4)return
      const cover={x:mate.x+2*(b.x-mate.x)/d,z:mate.z+2*(b.z-mate.z)/d}
      if(gap(p,cover)>.8)walk(cover)
      else if(p.job==='ranger')keys.counter=true
      // 剑客等滑行预警后再按原时机格挡。
    }
  }
  if(tactic?.choice===2)tactic.active=true
  return keys
}
