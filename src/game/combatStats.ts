import type { Battle, BattleEvent, Boss } from './combat.ts'
import { dragonNames, hauntNames, responseNames, skillNames } from './bossTactics.ts'
import { isMinyak } from './pursuit.ts'

// 招式标识随受击事件传递。只有结算时才把它展开成中文，避免把文案放进每帧快照。
export const attacks={
  blossom:['芭蕉女鬼','幻影爆发','靠近逆风蕉叶旁的真身用普攻打断吟唱，留在她身边的安全圈里。'],
  tiger:['虎人','连环扑击','等爪痕锁定，向侧面闪出扑击路线。'],
  crash:['虎人','裂石猛扑','站到虎人与石柱之间，等第三扑锁定后再侧闪。'],
  shade:['小鬼','幻影扑击','幻影扑来时翻滚穿过它们，打碎幻影。'],
  pounce:['小鬼',skillNames.pounce,'扑击路线锁定后，向侧面闪避。'],
  steal:['小鬼','窃能扑击','侧闪躲开扑击。若能量被偷，追上小鬼打落能量球。'],
  slam:['小鬼',skillNames.slam,'离开落点红圈，等小鬼落地后反击。'],
  blink:['小鬼',skillNames.blink,'看到闪现落点，立刻向圈外移动。'],
  curse:['小鬼',skillNames.curse,'靠近小鬼进入内圈，或退到外圈以外。'],
  claws:['小鬼',skillNames.claws,'绕到小鬼背后，避开正面的爪击。'],
  ambushPair:['小鬼',responseNames.ambushPair,'和队友分开跑，别同时站进闪袭落点。'],
  slamPair:['小鬼',responseNames.slamPair,'躲开第一击后继续跑，避开第二只小鬼的落点。'],
  guard:['小鬼',responseNames.guard,'看到延迟重砸就先走出落点，别过早格挡。'],
  dodge:['小鬼',responseNames.dodge,'换个方向闪避，避开预判落点。'],
  retreat:['小鬼',responseNames.retreat,'小鬼会封住退路，改向侧面跑出红圈。'],
  riposte:['小鬼',responseNames.riposte,'小鬼架起格挡时绕到背后，避开正面反击。'],
  slide:['油鬼仔','高速滑行','滑行路线锁定后，横向闪出红线。'],
  rush:['油鬼仔',skillNames.rush,'盯住红线横向闪避，提防折返。'],
  return:['油鬼仔',skillNames.return,'第一段滑行结束后继续横移，避开回冲。'],
  spin:['油鬼仔',skillNames.spin,'离开旋刃的红圈，等它收招再靠近。'],
  jets:['油鬼仔',skillNames.jets,'横移到三道油浪之间的空隙。'],
  blood:['飞头降','血咒','离开血咒落点，追击时可拉绳铺沙打断。'],
  thread:['飞头降',hauntNames.thread,'血丝收紧后，普攻两次斩断血丝。独行时可以自救。'],
  leech:['飞头降',hauntNames.leech,'被寄生后，分两次翻滚挣脱。'],
  gaze:['飞头降',hauntNames.gaze,'停止攻击，背对飞头跑，或躲到灯架后。'],
  night:['飞头降',hauntNames.night,'天黑时尽快回到引魂灯的光圈里。'],
  walker:['飞头降',hauntNames.walker,'绕开行尸，拉开与飞头的距离，别被夹住。'],
  wisps:['飞头降',hauntNames.wisps,'把追踪的鬼火引向飞头或躯体，让它反噬。'],
  tide:['珍尼湖巨龙','潮息','横移躲开潮息直线，追击时可点灯打断。'],
  wave:['珍尼湖巨龙',dragonNames.wave,'跟着箭头进入浪墙缺口，等巨浪过去。'],
  coil:['珍尼湖巨龙',dragonNames.coil,'集中攻击发亮的龙鳞，碎岸前退向湖心。'],
  mirror:['珍尼湖巨龙',dragonNames.mirror,'找水面有倒影的真身，靠近后普攻。'],
  doom:['珍尼湖巨龙',dragonNames.doom,'集火龙珠，每名存活的猎人都要命中。'],
  breath:['珍尼湖巨龙',dragonNames.breath,'迎着扫来的龙息翻滚穿过火线。'],
  storm:['珍尼湖巨龙',dragonNames.storm,'背向搭档跑，相距 7 米即可挣断雷链。'],
  vortex:['珍尼湖巨龙',dragonNames.vortex,'逆着水流跑，尽快离开漩涡中心。'],
  flood:['珍尼湖','淹水','注意开裂的湖岸和风暴边界，往湖心撤。'],
}
export type HitCause=keyof typeof attacks

// 必须在扣血时读取招式。倒地后会清理援军、龙招、飞头施法和部分首领状态。
export function hitCause(s:Battle,b?:Boss,origin?:Pick<BattleEvent,'aid'|'flood'>):HitCause|undefined {
  if(origin?.flood)return 'flood'
  if(origin?.aid)return s.aid?.stage===2 ? 'blood' : 'tide'
  if(!b)return 'shade'
  if(s.grove)return 'blossom'
  if(s.ridge)return s.ridge.strike===3?'crash':'tiger'
  if(s.lake)return s.lake.move
  if(s.stilts) {
    const move=s.stilts.cast?.move
    return move==='ritual'?undefined:move
  }
  if(isMinyak(s,b))return b.skill??'slide'
  if(b.toyol?.response)return b.toyol.response
  if(b.skill==='blink' && b.toyol?.ambush?.step===1)return 'retreat'
  return b.skill??(b.stealing?'steal':'pounce')
}

export type Defense={
  evades:number, guards:number, taken:number, hits:number,
  counts:Partial<Record<HitCause,number>>, lethal?:HitCause, frequent?:HitCause, moment?:ReviewMoment
}
export const emptyDefense=():Defense=>({evades:0,guards:0,taken:0,hits:0,counts:{}})

// 每席只保留一个本关片段。优先记录第一次需要处理机关或破招的事件，
// 没遇到这些情况才回看第一次实际扣血。结算时场上的沙地、吟唱和扑击已可能换轮。
type Detail='sand'|'bare'|'broken'|'chant'|'aligned'|'offLine'
type ReviewMoment = {time:number} & (
  | {kind:'theft',amount:number}
  | {kind:'decoy'}
  | {kind:'hit',cause:HitCause,amount:number,detail?:Detail}
)

const challenges=new Set<HitCause>(['night','thread','gaze','storm','mirror','doom','coil'])
export function trackMoment(row:Defense,s:Battle,e:BattleEvent) {
  if(e.type!=='illusion' && e.type!=='steal' && e.type!=='hit')return
  const prev=row.moment
  if(prev && (prev.kind!=='hit' || prev.detail || challenges.has(prev.cause)))return
  const time=s.time
  if(e.type==='illusion' && s.grove)row.moment={time,kind:'decoy'}
  if(e.target!=='player' || !e.amount)return
  if(e.type==='steal')row.moment={time,kind:'theft',amount:e.amount}
  if(e.type!=='hit' || !e.cause)return
  const cause=e.cause
  let detail:Detail|undefined
  if(s.alley && (cause==='slide' || cause==='rush')) {
    // 同帧先撞人再滑倒时，沙地已被消耗。
    detail=s.alley.sand || s.events.some(ev=>ev.type==='slip')?'sand':'bare'
  } else if(s.grove && cause==='blossom')detail=s.grove.broken?'broken':'chant'
  else if(s.ridge && cause==='crash' && s.boss.targetSeat===(e.seat??0) && !s.events.some(ev=>ev.type==='snare'))
    detail=s.ridge.pillar===null?'offLine':'aligned'
  if(!prev || detail || challenges.has(cause))
    row.moment={time,kind:'hit',cause,amount:e.amount,detail}
}

// 同招多段按实际扣血次数计。只计成功的闪避和格挡，排除宠物受击和被护盾完全吸收的伤害。
export function trackDefense(row:Defense,e:BattleEvent,dead:boolean) {
  if(e.type==='evade')row.evades++
  if(e.type==='guard')row.guards++
  if(e.type!=='hit' || !e.amount)return
  row.taken+=e.amount
  row.hits++
  const key=e.cause
  if(!key)return
  const count=row.counts[key]=(row.counts[key]??0)+1
  if(!row.frequent || count>=row.counts[row.frequent]!)row.frequent=key
  if(dead)row.lethal=key
}

// 统计沿用服务器席位。客户端翻转 player/partner 时不会翻转 tour。
export function combatStats(s:Battle,seat:0|1) {
  const row=s.tour?.current[seat]
  const defense=row?.defense??emptyDefense()
  const {evades,guards,taken,hits,counts}=defense
  function detail(key?:HitCause) {
    if(!key)return
    const [boss,move,tip]=attacks[key]
    return {boss,move,tip,hits:counts[key]!}
  }
  return {
    damage:row?.damage??0,pet:row?.pet??0,evades,guards,taken,hits,
    lethal:detail(defense.lethal),frequent:detail(defense.frequent),
  }
}

export function bossRemaining({boss,twin,alley,partner}:Battle) {
  if(!twin)return boss.hp/boss.maxHp
  // 夜市的临时援军可能占用任一倒地小鬼的席位。保留双鬼的总血量作为分母。
  if(!alley && (boss.kind==='minyak'||twin.kind==='minyak')) {
    const toyol=boss.kind==='minyak'?twin:boss
    return toyol.hp/(toyol.maxHp*(partner?2:1))
  }
  // 追入雨巷的小鬼也必须击败。
  return (boss.hp+twin.hp)/(boss.maxHp+twin.maxHp)
}
