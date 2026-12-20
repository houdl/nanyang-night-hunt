import { ALLEY, inSkillArea, isAreaSkill, isMinyak, type Battle, type Boss } from '../game/combat.ts'
import { PURSUIT } from '../game/pursuit.ts'

export function pursuitTime(s:Battle) {
  return s.time+(s.pursuit?.firstTime??0)
}

// 逃跑不结算首关。追上小鬼并击败它时即可点亮地图，即使之后败给油鬼仔。
export function pursuitFirstCleared(s:Battle) {
  if(!s.pursuit)return false
  if(!s.alley)return s.status==='won'
  return !s.pursuit.escaped || s.twin?.hp===0
}

export function pursuitStrategy(s:Battle,b:Boss) {
  const run=s.pursuit
  if(!run)return
  if(b.action==='escape')return {status:'即将逃脱',note:'打出失衡可打断'}
  if(run.question) {
    const note={call:'小鬼正在考虑求援',answer:'等待油鬼仔回应',escape:'小鬼正在考虑逃跑'}
    return {status:'决策中',note:note[run.question.kind]}
  }
  if(run.assistUntil) {
    const seconds=Math.max(0,Math.ceil(run.assistUntil-s.time))
    return {status:'援军 '+seconds+'秒',note:'油鬼仔负伤 '+run.wounds+'/'+ALLEY.bossHp*PURSUIT.injuryCap}
  }
  if(!s.alley && isMinyak(s,b) && !b.hp)return {status:'已撤离',note:'带伤回巷 · −'+run.wounds}
}

export function pursuitHint(s:Battle) {
  const run=s.pursuit
  if(!run || !s.player.hp)return
  if(s.status==='escaped')return '小鬼逃脱，追入雨巷'
  const oil=isMinyak(s,s.boss) ? s.boss : s.twin && isMinyak(s,s.twin) ? s.twin : undefined
  const ghost=oil===s.boss || !s.boss.hp ? s.twin : s.boss
  if(ghost?.action==='escape')return '即将逃脱 · 打出失衡可打断'
  if(s.alley) {
    if(!ghost?.hp)return
    if(ghost.action==='windup') {
      if(isAreaSkill(ghost.skill)) {
        if(inSkillArea(ghost,s.player))return '先离开小鬼的预警区'
      } else if(!ghost.targetSeat)return '小鬼正扑向你，向侧面闪避'
    }
    if(!oil?.hp)return '油鬼仔已倒下，追击小鬼'
    return
  }
  if(oil?.hp && (oil.action==='windup' || oil.action==='pounce'))return '油鬼仔来袭，横移避开滑道'
  const last=run.log.at(-1)
  if(last && s.time-last.time<1.7)return last.name+' · '+last.result
}

export function pursuitResult(s:Battle) {
  const run=s.pursuit!
  if(!s.alley)return s.status==='won' ?
    (run.wounds?'油鬼仔已负伤 '+run.wounds+' 点，带伤迎战。':'小鬼已伏诛，前往雨巷迎战油鬼仔。') :
    '注意油鬼仔的滑行路线，打出失衡可阻止小鬼逃脱。'
  if(s.status==='won')return '夜市与雨巷的首领已全部伏诛。联战单独计时。'
  return pursuitFirstCleared(s) ? '第一关已通关，可从雨巷开局再战。' : '小鬼仍在雨巷，击败它才算通过第一关。'
}
