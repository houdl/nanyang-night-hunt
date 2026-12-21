import type { Battle, Player } from '../game/combat.ts'
import type { Seat } from '../game/duo.ts'
import { PET_LIFE } from '../game/petLife.ts'
import { petFor } from '../game/petPlans.ts'
import { focusWindow } from '../game/teamSupport.ts'
import { assistTask } from '../game/teamplay.ts'

// 提示只读真实出击条件，不会把宠物提前拉出休养，也不替主人发动攻击。
export function teamPetCue(s:Battle) {
  const p=s.player,mate=s.partner
  if(!mate?.hp || !p.hp || s.status!=='playing')return
  if(s.stilts?.phase==='exposed' && assistTask(s,0))return '即将换印，准备换位'
  if(!focusWindow(s,0))return
  const ready=(owner:Player)=>!owner.petTarget && (!owner.petLife || owner.petLife.action==='follow') &&
    !owner.petAttack && (owner.petReadyAt??0)<=s.time && Math.hypot(owner.x-s.boss.x,owner.z-s.boss.z)<=7.5
  if(p.petAttack?.follow || mate.petAttack?.follow)return '双宠接力中'
  if(ready(p) && mate.petAttack)return '命中首领，让灵宠接招'
  if(ready(p) && ready(mate))return '双宠就绪，一起集火'
}

// 快照已按本地视角交换主人，灵宠的分配仍取决于原始房间席位。
export function petRoster({player,partner}:Battle,seat:Seat=0) {
  return {
    mine:petFor(player.job,partner?.job,seat),
    ally:partner && petFor(partner.job,player.job,seat===0?1:0),
  }
}

// 只读战斗时钟。暂停、断线或丢帧时不提前宣告归队。
export function petVitals(owner:Player,time:number) {
  const life=owner.petLife
  const maxHp=life?.maxHp??PET_LIFE.maxHp, hp=life?.hp??maxHp
  const {action,reviveAt,revivedAt,hitAt,healAt,aidAt}=life??{}
  if(!owner.hp) return {hp,maxHp,status:'休战',tone:'idle',headline:'已休战',note:'主人已倒地'}
  if(action==='down' || hp===0) {
    const remaining=reviveAt===undefined ? 0 : Math.ceil(reviveAt-time-1e-9)
    const status=remaining>0 ? remaining+'秒归队' : '休养'
    return {hp,maxHp,status,tone:'idle',headline:'休养中',note:'归队时恢复一半生命'}
  }
  const grace=revivedAt!==undefined && time>=revivedAt && time-revivedAt<PET_LIFE.grace
  const last=Math.max(hitAt??-1,healAt??-1,aidAt??-1)
  const recent=last>=0 && time>=last && time-last<.8
  const tone=recent && last===aidAt ? 'aid' : recent && last===hitAt ? 'hit' :
    recent && last===healAt ? 'heal' : action==='retreat' ? 'low' : 'normal'
  const status=action==='evade' ? '闪避' : tone==='aid' ? '受援' :
    action==='retreat' ? '撤退' : tone==='hit' ? '受伤' : tone==='heal' ? '回血' :
    owner.petAttack ? '出击' : owner.petTarget ? '拾取' : grace ? '归队' : '随行'
  const headline=action==='retreat' ? '撤退中' : undefined
  const note=action==='retreat' ? '回到主人身边疗伤' : grace ? '已归队，短暂无敌' : undefined
  return {hp,maxHp,status,tone,headline,note}
}
