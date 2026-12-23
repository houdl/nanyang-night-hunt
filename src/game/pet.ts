import { inGuardArc, inOil, inSkillArea, isMinyak, sandProtects, type Battle } from './combat.ts'
import type { Profession } from './character'
import { memories, clues } from './petMemory.ts'
import { requestChoice } from './agentUsage.ts'
import { tactics, type Encounter, type Situation } from './petPlans.ts'

type Reply={text:string, online:boolean, remembered?:boolean}
const silence={text:'',online:false}
const local=(text:string):Reply=>({text,online:false})

// 按自己的席位提示。模型记忆只能补充通用建议，不能覆盖正在结算的机制。
function hauntWarning(state:Battle) {
  const cast=state.stilts?.cast
  if(!cast)return
  const mine=cast.target===0
  switch(cast.move) {
    case 'thread':return !mine ? '靠近搭档，普攻割断血丝！' :
      state.partner?.hp ? '搭档能用普攻救你！' : '普攻击断血丝自救！'
    case 'leech':return mine ? cast.hits?'再闪一次，甩开飞头！':'被寄生后连闪两次！' : undefined
    case 'gaze':return mine ? '背向飞头跑，别盯着它！' : undefined
    case 'night':return '快进灯光里，躲开百鬼！'
    case 'walker':return '别被行尸和飞头夹住！'
    case 'wisps':return '把鬼火引向飞头或躯体！'
    case 'ritual':return '普攻躯体，打断回血！'
  }
}

export const requestHint=requestChoice<Encounter>('/api/pet')

// 机关与滑行路线由当前帧决定，不能等模型回复，也不写进跨局战术册。
function alleyWarning(state:Battle) {
  const {boss:b,player:p}=state
  if(sandProtects(state,p))return '沙地能截住它，准备集火！'
  if(b.feint)return '蓝影无伤，盯住红线！'
  const active=b.action==='windup' || b.action==='pounce'
  if(active && b.skill==='return')return b.targetSeat===1?'回冲瞄准队友，避开橙线！':'回冲已锁线，快侧移！'
  if(active && b.oilCounter && b.targetSeat===0) {
    return b.action==='windup' && inSkillArea(b,p)?'它识破了站桩，快横移！':'边走边打，别让它盯上！'
  }
  if(b.frenzy===1)return b.action==='windup'?'截停滑行能打断连击':'它要接旋刃，快拉开！'
  if(b.frenzy===2 && b.action!=='windup')return '还有三道油浪！'
  if(b.action==='windup' && inSkillArea(b,p)) {
    if(b.skill==='spin')return '离它远点，快出圈！'
    if(b.skill==='jets')return '往两道油浪之间躲！'
  }
  if(inOil(state,p))return p.dodgeCd?'离开油污就能恢复':'闪避不受油污影响！'
}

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
    if(!state.time && !state.grove && !state.ridge) decide({stage:state.lake?4:state.stilts?3:state.alley?2:1,job:state.player.job,situation:'engage'},0)
  }
  function read(state:Battle,touch:boolean):Reply {
    const {player:p,time}=state
    if(!p.hp || state.status!=='playing' || state.shades.length || !time) return silence
    if(state.grove) {
      if(state.grove.phase==='chant')return local('别跟花瓣走，找逆风的蕉叶！')
      if(state.grove.phase==='recover')return local('准备再找逆风的蕉叶！')
      if(!state.grove.broken)return local('避开红心，站在亮环里！')
      if(state.grove.phase==='gather')return local('快到真身旁集合！')
      return local('趁破绽一起攻击！')
    }
    if(state.ridge) {
      if(state.ridge.phase==='exposed')return local('趁失衡，集火！')
      if(state.ridge.strike===3)return local(state.boss.targetSeat?'队友引敌，避开扑击路线！':'背靠石柱，锁定后再闪！')
      return local('等爪痕锁定，再侧闪！')
    }
    const warning=state.stilts ? hauntWarning(state) : state.alley && state.boss.hp && alleyWarning(state)
    if(time<nextRead) return warning?local(warning):visible
    nextRead=time+.1
    const b=p.targetBoss===1 && state.twin ? state.twin : state.boss
    if(b.action==='escape')return visible=local('快打出失衡，阻止它逃走！')
    if(!state.alley && isMinyak(state,b))return visible=local(b.action==='windup'?'侧移避开援军滑行！':'打伤援军，雨巷里更轻松！')
    if(state.alley && !isMinyak(state,b))return visible=local(warning||'集火小鬼，完成追击！')
    const parry=!state.alley && !state.stilts && !state.lake && p.job==='pendekar' && b.action==='windup' && !b.skill
    const situation=parry ? 'parry' : b.ward && p.job!=='pendekar' ? 'ward'
      : p.hp<p.maxHp*.4 ? 'hurt' : b.enraged ? 'rage' : 'engage'
    decide({stage:state.lake?4:state.stilts?3:state.alley?2:1, job:p.job, situation},time)
    if(b.action==='windup' && b.skill==='blink') visible=local('快离开眼纹圈')
    else if(b.action==='guard' && p.job==='pendekar') visible=local(inGuardArc(b,p)?'先停手，绕到背后！':'它背对你，趁机出刀！')
    else if(b.action==='windup' && b.toyol?.response==='riposte') visible=local(inSkillArea(b,p)?'快躲开反击！':'避开正面的爪击')
    else if(b.action==='windup' && b.predicted) visible=local(touch?'立即变向或侧闪':'变向或按空格侧闪')
    else if(p.petTarget) visible=local('我来捡回能量')
    else if(state.lake?.phase==='finish') visible=local(state.lake.ready[1] && !state.lake.ready[0] ?
      (touch?'点合击回应搭档！':'按 F 回应搭档！') : '小心反扑，我跟你一起打！')
    else if(state.stilts?.phase==='return') visible=local('飞头回返，去躯体旁集火')
    else if(b.action==='flee') visible=local('击中小鬼，夺回能量')
    else if(b.action==='stunned') visible=local('趁失衡，集火！')
    else visible=time<until ? reply : silence
    return warning?local(warning):visible
  }
  return {read, prepare, reset, cancel, dispose:reset, learned}
}
