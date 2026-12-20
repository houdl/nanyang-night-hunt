import { inGuardArc, inSkillArea, type Battle } from './combat.ts'
import type { Profession } from './character'
import { memories, clues } from './petMemory.ts'
import { requestChoice } from './agentUsage.ts'
import { tactics, type Encounter, type Situation } from './petPlans.ts'

type Reply={text:string, online:boolean, remembered?:boolean}
const silence={text:'',online:false}
const local=(text:string):Reply=>({text,online:false})

export const requestHint=requestChoice<Encounter>('/api/pet')

// 每个本机玩家独立维护一个助手。即时预警和捡球优先，不在模拟或绘制循环中等待网络。
type GuideOptions={
  pet?:Profession
  request?:(encounter:Encounter,signal:AbortSignal)=>Promise<number|undefined>
  book?:typeof memories
  onLearn?:()=>void
}
export function createPetGuide({request=requestHint,pet,book=memories,onLearn}:GuideOptions={}) {
  let current:Situation|undefined
  let nextRequest=0, nextRead=0, until=0
  let reply=silence, visible=silence
  const pending=new Set<AbortController>()
  const visited=new Map<Situation,Reply>()
  const learned:string[]=[]
  let requests=0
  function cancel(){
    for(const call of pending) call.abort()
    pending.clear()
  }
  function reset(){
    cancel()
    current=undefined
    visited.clear()
    learned.length=requests=0
    nextRequest=nextRead=until=0
    reply=visible=silence
  }
  function decide(encounter:Encounter,time:number) {
    const situation=encounter.situation
    const kind=pet??encounter.job
    if(current!==situation) {
      current=situation
      const text=book.recall(kind,encounter)
      if(text) visited.set(situation,{text,online:false,remembered:true})
      reply=visited.get(situation) ?? local(tactics(encounter)[0])
      until=time+3.6
    }
    if(visited.has(situation)||time<nextRequest||requests>=3) return
    requests++
    const options=tactics(encounter)
    visited.set(situation,reply)
    nextRequest=time+4
    const call=new AbortController()
    pending.add(call)
    const timer=setTimeout(()=>call.abort(),13500)
    request(encounter,call.signal).then(choice=>{
      if(call.signal.aborted || choice===undefined || !Number.isInteger(choice) || !options[choice]) return
      const fresh=book.learn(kind,encounter,choice)
      if(fresh) {
        learned.push(clues[situation]+' · '+options[choice])
        onLearn?.()
      }
      const selected=fresh ? {text:options[choice],online:true} :
        {text:book.recall(kind,encounter)??options[choice],online:false,remembered:true}
      visited.set(situation,selected)
      if(current!==situation) return
      reply=selected
      until=nextRead+3.6
    }).catch(()=>{}).finally(()=>{clearTimeout(timer);pending.delete(call)})
  }
  function prepare(state:Battle) {
    if(!state.time) decide({stage:state.alley?2:1,job:state.player.job,situation:'engage'},0)
  }
  function read(state:Battle,touch:boolean):Reply {
    const {player:p,time}=state
    if(!p.hp || state.status!=='playing' || state.shades.length || !time) return silence
    if(time<nextRead) return visible
    nextRead=time+.1
    const b=p.targetBoss===1 && state.twin ? state.twin : state.boss
    const parry=!state.alley && p.job==='pendekar' && b.action==='windup' && !b.skill
    const situation=parry ? 'parry' : b.ward && p.job!=='pendekar' ? 'ward'
      : p.hp<p.maxHp*.4 ? 'hurt' : b.enraged ? 'rage' : 'engage'
    decide({stage:state.alley?2:1, job:p.job, situation},time)
    if(b.action==='windup' && b.skill==='blink') visible=local('快离开眼纹圈')
    else if(b.action==='guard' && p.job==='pendekar') visible=local(inGuardArc(b,p)?'先停手，绕到背后！':'它背对你，趁机出刀！')
    else if(b.action==='windup' && b.toyol?.response==='riposte') visible=local(inSkillArea(b,p)?'快躲开反击！':'避开正面的爪击')
    else if(b.action==='windup' && b.predicted) visible=local(touch?'立即变向或侧闪':'变向或按空格侧闪')
    else if(p.petTarget) visible=local('我来捡回能量')
    else if(b.action==='flee') visible=local('击中小鬼，夺回能量')
    else if(b.action==='stunned') visible=local('趁失衡，集火！')
    else visible=time<until ? reply : silence
    return visible
  }
  return {read, prepare, reset, cancel, dispose:reset, learned}
}
