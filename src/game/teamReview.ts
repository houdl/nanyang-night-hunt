import { allyTactics, lakeAllyTactics, marketAllyTactics, stiltAllyTactics } from './allyDirector.ts'
import { getProfession } from './character.ts'
import type { Battle, Player } from './combat.ts'
import type { Seat } from './duo.ts'
import { petSkills } from './petCombat.ts'
import type { PetReview } from './petDirector.ts'
import { petFor, petNames } from './petPlans.ts'
import { KITS } from './roles.ts'

export type TeamDecision={
  time:number,role:'pet'|'ally',own:boolean,name:string,source:'model'|'cache',
  observation:string,tactic:string,used:boolean,result:string
}
type Summary={total:number,used:number,latest?:TeamDecision}

function petResult(row:PetReview) {
  if(!row.used)return '未执行'
  if(row.damage)return '已出击 · 造成 '+row.damage+' 点伤害'
  if(row.blocked)return '已出击 · 被格挡'
  if(row.missed)return '已出击 · 落空'
  // 结算可能打断飞行中的弹体，不能据零伤害推断为落空。
  return '已出击 · 无伤害记录'
}

// 快照已翻转为本机视角。本人灵宠单独算执行率，时间线也展示搭档灵宠与两席托管记录。
export function teamReview(s:Battle,seat:Seat=0,coop=false) {
  const timeline:TeamDecision[]=[]
  const pet:Summary={total:0,used:0},ally:Summary={total:0,used:0}
  const tactics=s.lake?lakeAllyTactics:s.stilts?stiltAllyTactics:s.alley?allyTactics:marketAllyTactics
  function add(owner:Player,mate:Player|undefined,mine:boolean) {
    const kind=petFor(owner.job,mate?.job,mine?seat:1-seat)
    for(const row of owner.petReviews??[]) {
      if(mine) {
        pet.total++
        if(row.used)pet.used++
      }
      // 战斗中的精简快照和旧版记录没有下令时间，不拼造时间线。
      if(row.time===undefined)continue
      timeline.push({
        time:row.time,role:'pet',own:mine,name:(mine?'你的':'队友的')+petNames[kind],
        source:row.cached?'cache':'model',tactic:petSkills[row.move].name,used:row.used,result:petResult(row),
        observation:'主人移动 '+row.walk+' 米，命中 '+row.strikes+' 次 · 首领移动 '+row.chase+' 米，出招 '+row.threats+' 次',
      })
    }
    const reviews=owner.allyReviews
    if(!reviews)return
    ally.total+=reviews.total
    ally.used+=reviews.used
    const job=getProfession(owner.job),kit=KITS[owner.job]
    const name=(mine?'托管自己':coop?'托管队友':'AI 队友')+' · '+job.name
    const actions={walk:'移动',dodge:'闪避',attack:kit.attack,counter:kit.q,dash:kit.e,
      interact:s.stilts?'点灯':s.lake?'合击':'拉绳'}
    for(const {time,source,observation,choice,action} of reviews.orders) {
      timeline.push({time,role:'ally',own:false,name,source,observation,tactic:tactics[choice],
        used:!!action,result:action?'已执行 · 发出'+actions[action]+'指令':'未执行'})
    }
  }
  add(s.player,s.partner,true)
  if(s.partner)add(s.partner,s.player,false)
  timeline.sort((a,b)=>b.time-a.time)
  pet.latest=timeline.find(row=>row.own)
  ally.latest=timeline.find(row=>row.role==='ally')
  return {pet,ally,timeline}
}
