import type { Profession } from './character'
import { lessonsFor, tactics, type Encounter, type Situation } from './petPlans.ts'

export const clues:Record<Situation,string>={engage:'接敌',hurt:'低血量',ward:'暗影盾',parry:'扑击',rage:'狂暴'}
export const conditions:Record<Situation,string>={
  engage:'与首领接战',hurt:'生命低于 40%',ward:'小鬼开启暗影盾',parry:'小鬼蓄力扑击',rage:'首领进入狂暴',
}

// 每项独立存储，两个标签页学到不同战术时不会互相覆盖。只保存校验过的候选编号。
export function petMemory(storage:()=>Pick<Storage,'getItem'|'setItem'>=()=>localStorage) {
  const session=new Map<string,string>()
  function key(kind:Profession,e:Encounter){
    return ['nanyang-night-hunt.pet.v1',kind,e.job,e.stage,e.situation].join('.')
  }
  function recall(kind:Profession,e:Encounter){
    const id=key(kind,e)
    let raw:string|null|undefined=session.get(id)
    if(raw===undefined) {
      try {raw=storage().getItem(id)} catch { /* 只在本次页面中记忆。 */ }
    }
    if(raw && /^[0-2]$/.test(raw)) return tactics(e)[Number(raw)]
  }
  function learn(kind:Profession,e:Encounter,choice:number){
    if(!Number.isInteger(choice)||!tactics(e)[choice]||recall(kind,e)) return false
    const id=key(kind,e)
    try {storage().setItem(id,String(choice))} catch {session.set(id,String(choice))}
    return true
  }
  function list(kind:Profession,job:Profession) {
    return lessonsFor(job).map(item=>({...item,text:recall(kind,item)}))
  }
  return {recall,learn,list}
}

export const memories=petMemory()
