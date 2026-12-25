import { inAidArea } from '../game/aid.ts'
import { crossing } from '../game/arenaBounds.ts'
import { bossLabel } from '../game/battleLog.ts'
import { covering, rescueReady } from '../game/challenge.ts'
import { ALLEY, bosses, inSkillArea, isAreaSkill, isMinyak, RULES, sandProtects, timeToImpact, type Battle } from '../game/combat.ts'
import { groveSafe } from '../game/grove.ts'
import { seesGaze } from '../game/haunt.ts'
import { LAKE, lakeDanger, lakeUnsafe, waveZ } from '../game/lake.ts'
import { RIDGE } from '../game/ridge.ts'

// 实时读场，不排队播放已经失效的指令。双敌、援军和机关以玩家脚下的真实判定为准。
function warning(s:Battle) {
  const {boss:b,player:p,grove:g,ridge:r,lake:h,stilts}=s
  const aid=s.aid?.guest?.cast
  if(aid && !aid.resolved && aid.hitAt>s.time && inAidArea(s,p))
    return s.alley?'快出血咒圈！':'潮息来了，横移！'
  if(g) {
    if(g.phase==='gather' && !groveSafe(g,p))return g.broken?'快回安全圈！':'站亮环，别踩红心！'
    return
  }
  if(r) {
    if(r.phase!=='windup')return
    if(b.progress<RIDGE.lockAt) {
      if(r.strike===3 && !b.targetSeat && r.pillar!==null)return '对准了，等锁定！'
    } else if(crossing(b,b.targetX,b.targetZ,p,RIDGE.width/2)<=1)return '锁定了，往侧面躲！'
    return
  }
  if(h) {
    if(lakeUnsafe(s,p))return '危险，快回湖心！'
    if(!lakeDanger(s,p))return
    switch(h.move) {
      case 'storm':return '分头跑，扯断雷链！'
      case 'doom':return !h.contributed?.[0]?'快和我一起打龙珠！':undefined
      case 'wave':return p.z>=waveZ(b)-LAKE.waveHalf?'浪来了，找缺口！':undefined
      case 'vortex':return '往漩涡外跑！'
      case 'breath':return '迎着火线闪！'
    }
    return
  }
  if(stilts) {
    const c=stilts.cast
    if(c?.move==='thread' && b.action==='pounce')return c.target?'帮我打断血丝！':'别慌，我来断丝！'
    if(c?.move==='gaze' && !c.target && seesGaze(s,p))return '转身，别看它！'
    if(c?.move==='ritual')return '一起打躯体！'
    return
  }
  for(const enemy of bosses(s)) {
    if(!enemy.hp || enemy.action!=='windup' || timeToImpact(enemy)>1.3)continue
    if(isAreaSkill(enemy.skill)) {
      if(!inSkillArea(enemy,p))continue
      return enemy.skill==='jets'?'快往油浪之间躲！':enemy.skill==='curse'?'躲开光环！':'快离开红区！'
    }
    const oil=isMinyak(s,enemy)
    if(oil && (sandProtects(s,p) || enemy.skill!=='return' && enemy.progress<ALLEY.lockAt))continue
    if(crossing(enemy,enemy.targetX,enemy.targetZ,p,(oil?ALLEY.slideWidth:RULES.pounceWidth)/2)<=1)
      return enemy.skill==='return'?'它回头了，快躲！':'当心，往侧面躲！'
  }
}

export function allyCall(s:Battle) {
  const t=s.teamwork
  if(!t || !s.partner?.hp || s.partner.stoneUntil || !s.player.hp || s.status!=='playing' || covering(s))return
  const danger=warning(s)
  if(danger)return {tone:'danger',text:danger}
  if(t.rescuedAt!==undefined && s.time-t.rescuedAt<2 && s.player.shield)
    return {tone:'aid',text:'护盾给你了，稳住！'}
  if(t.linkedAt!==undefined && s.time-t.linkedAt<1.1)return {tone:'link',text:'接得好！合击 +35%'}
  // 安全时再喊集合，避免刚跑出雷链或正在引敌时被喊回危险区域。
  if(s.lake?.move || (s.stilts && s.stilts.phase!=='exposed') ||
    (s.grove && s.grove.phase!=='exposed') || (s.ridge && s.ridge.phase==='windup'))return
  if(rescueReady(s))return {tone:'aid',text:'靠近我，给你护盾！'}
  if(t.opening && s.time+1e-9<t.opening.until) {
    const b=t.opening.id?s.twin:s.boss
    if(b?.hp) {
      const target=s.twin?.hp && s.boss.hp?bossLabel(s,b):'它'
      return {tone:'link',text:'跟我打'+target+'！'+Math.max(.1,t.opening.until-s.time).toFixed(1)+' 秒'}
    }
  }
}
