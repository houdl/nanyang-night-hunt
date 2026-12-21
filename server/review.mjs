import { professions } from '../src/game/character.ts'
import { attacks } from '../src/game/combatStats.ts'

// 只允许本关的枚举和汇总数。招式、应对方法和复盘方向均由服务端查表。
const focus={
  lethal:'如何避开致命一击',
  frequent:'应对反复命中的招式',
  defense:'成功闪避、格挡与实际承伤',
  offense:'猎人输出与进攻时机',
  partner:'搭档分工与机关协作',
  pet:'灵宠出击、伤害和指令执行',
  stage:'本关首领的关键机制',
}
const counts=['seconds','damage','pet','evades','guards','taken','hits','assists',
  'petCasts','petOrders','petUsed','frequentHits']
const fields=['stage','job','won','remaining','lethal','frequent',...counts,'choices']
const cause=value=>value===null || (typeof value==='string' && Object.hasOwn(attacks,value))

export function validReview(o) {
  if(!o || Object.keys(o).length!==fields.length || !fields.every(k=>Object.hasOwn(o,k)))return false
  const {choices}=o
  return [1,2,3,4].includes(o.stage) && professions.some(p=>p.id===o.job) && typeof o.won==='boolean' &&
    Number.isInteger(o.remaining) && o.remaining>=0 && o.remaining<=100 &&
    counts.every(k=>Number.isInteger(o[k]) && o[k]>=0 && o[k]<=999999) &&
    o.petUsed<=o.petOrders && cause(o.lethal) && cause(o.frequent) &&
    (o.lethal===null || o.hits>0) && o.frequentHits<=o.hits && (o.frequent===null)===(o.frequentHits===0) &&
    Array.isArray(choices) && [2,3].includes(choices.length) && new Set(choices).size===choices.length &&
    choices.every(k=>typeof k==='string' && Object.hasOwn(focus,k) &&
      (k!=='lethal' || o.lethal!==null) && (k!=='frequent' || o.frequent!==null))
}

// 字段顺序不影响缓存。候选顺序决定编号，必须保留。
export const reviewKey=o=>'review/'+JSON.stringify(fields.map(k=>o[k]))

export function reviewPrompt(o) {
  function attack(key) {
    if(key===null)return null
    const [首领,招式,应对]=attacks[key]
    return {首领,招式,应对}
  }
  return {
    结果:o.won?'胜利':'失败',用时秒:o.seconds,首领剩余百分比:o.remaining,
    猎人:{伤害:o.damage,成功闪避:o.evades,格挡:o.guards,承伤:o.taken,受击次数:o.hits,机关协作:o.assists},
    灵宠:{伤害:o.pet,出击:o.petCasts,收到指令:o.petOrders,已执行:o.petUsed},
    致命一击:attack(o.lethal),最常受击:attack(o.frequent),该招命中次数:o.frequentHits,
    choices:o.choices.map((key,id)=>({id,重点:focus[key]})),
  }
}
