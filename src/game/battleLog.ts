import { ALLEY, RULES, isMinyak, type Battle, type BattleEvent, type Boss, type Player } from './combat.ts'
import { dragonNames, hauntNames, ambushMoves, bossTactics, responseNames, skillNames as moves, twinNames as twins } from './bossTactics.ts'
import { petMoves, petSkills, type PetMove, type PetSource } from './petCombat.ts'
import { petNames } from './petPlans.ts'
import { PET_LIFE } from './petLife.ts'

export type LogEntry = {time:number,name:string,result:string,detail:string}
type Cast = {
  line:LogEntry, info:string, damage:[number,number], notes:string[], outcome?:string
}
type PetTrack = {
  order?:{move:PetMove,until:number,line:LogEntry}
  cast?:Cast & {targets?:string[]}, id?:number
}
type HauntTotals={move:keyof typeof hauntNames,hits:[number,number],heal:number}
type BossTrack = {who:string,choice?:number,step?:number,guard?:LogEntry,cast?:Cast & {ai:boolean,haunt?:HauntTotals},
  local?:{line:LogEntry,observation:string}}

// 破招、承伤、反噬和回血分别记录。挣脱前已经受到的伤害仍保留。
const broken={
  thread:'已断丝',leech:'已挣脱',gaze:'避开凝视',night:'平安度过',
  walker:'躲开追击',wisps:'鬼火散尽',ritual:'已打断',
}
export function hauntFeedback(e:BattleEvent) {
  if(!e.hauntMove)return ''
  switch(e.type) {
    case 'hauntBreak':return broken[e.hauntMove]
    case 'hauntFail':return e.hauntMove==='gaze'?'石化':e.hauntMove==='ritual'?'血祭完成':'未化解'
    case 'hauntHeal':return '飞头降 +'+e.amount
    case 'hauntHit':return (e.hauntMove==='wisps'?'鬼火反噬':e.hauntMove==='thread'?'断丝':'破祭')+' ×'+e.amount
    default:return ''
  }
}

// 夜市中援军可以替换任意一席，雨巷中的逃跑者仍需沿用原来的名字。
export function bossLabel(s:Battle,b:Boss) {
  if(s.grove)return '芭蕉女鬼'
  if(s.ridge)return '虎人'
  if(s.lake)return '珍尼湖巨龙'
  if(s.stilts)return '飞头降'
  if(isMinyak(s,b))return '油鬼仔'
  if(b.escapedFrom!==undefined)return b.maxHp===RULES.duoBossHp/2 ? twins[b.escapedFrom] : '小鬼'
  return s.twin && s.partner ? twins[b===s.boss?0:1] : '小鬼'
}

const sources:Record<PetSource,string>={agent:'AI',memory:'记忆',local:'本地'}
// 客机已把自身换到 0 号席。招式属于唯一的灵宠，同职业时也能认出真实的出手者。
const pets=Object.keys(petMoves) as (keyof typeof petMoves)[]
const owner=Object.fromEntries(pets.flatMap(kind=>petMoves[kind].map(move=>[move,petNames[kind]])))
const players=['你','队友']
const join=(parts:string[])=>parts.filter(Boolean).join(' · ')

// 每个席位最多有一次出招进行中。只读模拟步或服务端原始快照，不能用插值帧重复计伤。
export function battleLog() {
  const pet:LogEntry[]=[],boss:LogEntry[]=[]
  const allies:PetTrack[]=[],foes:BossTrack[]=[]
  let lastStiltPhase='',lastStiltCycle=0
  let revision=0,lastTime=-1,pursuitCount=0,aidCount=0,offset=0

  function reset() {
    pet.length=boss.length=allies.length=foes.length=0
    lastTime=-1
    lastStiltPhase=''
    lastStiltCycle=0
    pursuitCount=aidCount=offset=0
    revision++
  }
  function add(list:LogEntry[],time:number,name:string,result:string,detail:string) {
    const line={time:time+offset,name,result,detail}
    list.unshift(line)
    if(list.length>60) list.pop()
    revision++
    return line
  }
  function start(list:LogEntry[],time:number,name:string,info:string):Cast {
    return {line:add(list,time,name,'起手',info),info,damage:[0,0],notes:[]}
  }
  function update(line:LogEntry,result:string,detail=line.detail) {
    if(line.result===result && line.detail===detail)return
    line.result=result
    line.detail=detail
    revision++
  }
  function report(c:Cast,targets:string[]|undefined,end?:string) {
    const total=c.damage[0]+c.damage[1]
    const parts=[c.info,...c.notes]
    if(targets)c.damage.forEach((amount,i)=>{if(amount) parts.push(targets[i]+' −'+amount)})
    update(c.line,total ? '−'+total : c.outcome??end??'起手',join(parts))
  }
  function effect(c:Cast,e:BattleEvent,fromPet:boolean) {
    const id=(fromPet ? e.bossId : e.seat)??0
    const note=(s:string)=>{if(!c.notes.includes(s))c.notes.push(s)}
    const target=players[id]
    switch(e.type) {
      case 'hit':
        if(e.target!==(fromPet?'boss':'player')) return
        c.damage[id]+=e.amount??0
        if(fromPet && e.petFirst) note('XP +1')
        break
      case 'miss': c.outcome??='落空'; break
      // 暗影盾拦下玩家或灵宠的弹体，不会挡住首领自己的扑击。
      case 'block':
        if(fromPet) {c.outcome='被挡';note('暗影盾')}
        break
      case 'guard': c.outcome='被挡'; note(target+'格挡'); break
      case 'evade': c.outcome??='被闪避'; note(target+'闪避'); break
      case 'absorb': c.outcome??='被吸收'; note(target+'护盾吸收 '+e.amount); break
      case 'steal': case 'drain': note(target+'的能量 −'+e.amount); break
      case 'stun': c.outcome='被打断'; note('失衡'); break
      case 'snare': c.outcome='被缚'; note('藤网'); break
      case 'dragonBreak':
        c.outcome=e.dragonMove==='storm'?'已挣断':e.dragonMove==='mirror'?'已识破':e.dragonMove==='coil'?'已破鳞':'已打断'
        break
      case 'slip': c.outcome='滑倒'; note('铺沙截停'); break
    }
  }

  function watchPet(s:Battle,p:Player,seat:number,events:BattleEvent[]) {
    const t=allies[seat]??={}
    const whose=players[seat]+'的灵宠'
    for(const e of events) {
      if((e.seat??0)!==seat)continue
      switch(e.type) {
        case 'petHurt': add(pet,s.time,'灵宠受击','−'+e.amount,whose); break
        case 'petDodge': add(pet,s.time,'灵宠避险','侧移',whose); break
        case 'petHeal': add(pet,s.time,'回春雾','+'+e.amount,whose); break
        case 'petAid': add(pet,s.time,'灵宠互助','+'+e.amount,whose+'获救援'); break
        case 'petDown': add(pet,s.time,'灵宠休养',PET_LIFE.reviveDelay+' 秒',whose); break
        case 'petRevive': add(pet,s.time,'灵宠归队','+'+e.amount,whose); break
      }
    }
    const attack=p.petAttack
    const cast=events.find(e=>e.type==='petCast' && (e.seat??0)===seat)
    const info=(move:PetMove,source:PetSource)=>join([players[seat]+'的'+owner[move],sources[source]])
    const move=cast?.petMove??attack?.move
    if(move && (cast || attack?.id!==t.id)) {
      const source=cast?.petSource??attack?.source??'local'
      if(source==='agent' && t.order?.move===move) {
        // 更新到实际起手的时间和位置，排队与执行不算两次出击。
        const index=pet.indexOf(t.order.line)
        if(index>=0)pet.splice(index,1)
        delete t.order
      }
      t.id=attack?.id
      t.cast=start(pet,s.time,petSkills[move].name,info(move,source))
      // 召援替换已倒地的首领时，不改写此前命中的名字。
      if(s.twin)t.cast.targets=[bossLabel(s,s.boss),bossLabel(s,s.twin)]
      const follow=cast?.petFollow??attack?.follow
      if(follow)t.cast.notes.push('接'+owner[follow]+'的'+petSkills[follow].name)
    }
    const c=t.cast
    if(c) {
      for(const e of events) if(e.petMove && (e.seat??0)===seat) effect(c,e,true)
      const done=!attack || !p.hp || s.status!=='playing'
      if(events.length || done)report(c,c.targets,done ? '中断' : undefined)
      if(done) delete t.cast
    }
    // 记忆偏好会周期性刷新，仅实际出招时记账。过期的 AI 建议不算命中或落空。
    const order=p.petOrder
    const pending=p.hp && s.status==='playing' && order?.source==='agent' && order.until>=s.time ? order : undefined
    if(t.order && (t.order.until!==pending?.until || t.order.move!==pending?.move)) {
      update(t.order.line,'未出手')
      delete t.order
    }
    if(pending && !t.order) {
      const line=add(pet,s.time,petSkills[pending.move].name,'已排招',info(pending.move,'agent'))
      t.order={move:pending.move,until:pending.until,line}
    }
  }

  function watchBoss(s:Battle,b:Boss,id:number,events:BattleEvent[]) {
    const who=bossLabel(s,b),oil=isMinyak(s,b)
    if(foes[id]?.who!==who) {
      const old=foes[id]
      if(old?.cast)report(old.cast,s.partner?players:undefined,'中断')
      if(old?.guard)update(old.guard,'被打断')
      foes[id]={who}
    }
    const t=foes[id]
    if(s.grove || s.ridge) {
      const g=s.grove,r=s.ridge
      const active=g?g.phase==='chant'||g.phase==='gather'||g.phase==='burst':
        r?.phase==='windup'||r?.phase==='pounce'
      if(active && !t.cast) {
        const name=g?'幻影爆发':r?.strike===3?'裂石猛扑':'连环扑击'
        t.cast={...start(boss,s.time,name,who+' · 第 '+(g??r)!.cycle+' 轮'),ai:false}
      }
      const c=t.cast
      if(c) {
        for(const e of events) {
          if(e.type==='interrupt')c.notes.push(players[e.seat??0]+'打断吟唱')
          if(!e.petMove)effect(c,e,false)
          if(e.type==='stun')c.outcome=g?'真身失衡':'撞柱失衡'
        }
        const done=!active || s.status!=='playing'
        if(done || events.length)report(c,s.partner?players:undefined,done?'落空':undefined)
        if(done)delete t.cast
      }
      return
    }
    if(s.lake) {
      const {move,executing}=s.lake
      const finisher=s.partner?'双灵合击':'灵宠合击'
      for(const e of events) {
        if(e.type==='dragonPhase')add(boss,s.time,'翻江倒海','盘龙','击碎发光龙鳞，留意真身的倒影')
        if(e.type==='collapse')add(boss,s.time,'湖岸崩塌','碎裂','已碎裂 '+s.lake.broken.length+' 处，向湖心移动')
        if(e.type==='rage')add(boss,s.time,'天怒龙威','狂暴','风暴收缩，攻击龙珠打断灭世')
        if(e.type==='finalRage')add(boss,s.time,'最终狂暴','追击加速','可以继续攻击，或发动'+finisher)
        if(e.type==='won' && !s.lake.combined)add(boss,s.time,'珍尼湖巨龙','击败','巨龙生命耗尽')
        if(e.type==='resonate')add(boss,s.time,'龙魂共鸣','响应',players[e.seat??0]+'已发起合击')
        if(e.flood && e.type==='hit')add(boss,s.time,'湖水侵袭','−'+e.amount,players[e.seat??0]+'滞留险地')
        if(e.type==='finish')add(boss,s.time,finisher,'终结','猎人与灵宠合力击败巨龙')
      }
      if(move && !t.cast) {
        const ai=executing!==undefined
        t.cast={...start(boss,s.time,dragonNames[move],join([who,ai?'AI':'本地',s.lake.combo===1?'起手':s.lake.combo===2?'追击':''])),ai}
      }
      if(t.cast) {
        for(const e of events)if(!e.petMove && !e.flood)effect(t.cast,e,false)
        const done=!move || s.status!=='playing'
        report(t.cast,players,done ? s.status==='won'?'中断':'落空' : undefined)
        if(done)delete t.cast
      }
      return
    }
    const st=s.stilts
    if(st) {
      const {cast,executing}=st
      if(cast && !t.cast) {
        const ai=executing!==undefined
        const lock=['thread','gaze','leech'].includes(cast.move)?'锁定'+players[cast.target]:''
        t.cast={...start(boss,s.time,hauntNames[cast.move],join([who,ai?'AI':'本地',lock])),ai,
          haunt:{move:cast.move,hits:[0,0],heal:0}}
      }
      const c=t.cast
      if(c?.haunt) {
        const counts=c.haunt
        for(const e of events) {
          if(e.type==='hit' && e.target==='player')c.damage[e.seat??0]+=e.amount??0
          if(e.type==='hauntBreak'||e.type==='hauntFail')c.outcome=hauntFeedback(e)
          if(e.type==='hauntHit')counts.hits[e.seat??0]++
          if(e.type==='hauntHeal')counts.heal+=e.amount??0
        }
        const done=!cast || s.status!=='playing'
        if(events.length || done || c.line.result==='起手' && b.action==='pounce') {
          const parts=[c.info]
          const hit=counts.move==='wisps'?'引火反噬':counts.move==='thread'?'断丝':'破祭'
          counts.hits.forEach((n,index)=>{if(n)parts.push(players[index]+hit+' ×'+n)})
          if(counts.heal)parts.push('飞头降 +'+counts.heal)
          c.damage.forEach((amount,index)=>{if(amount)parts.push(players[index]+' −'+amount)})
          update(c.line,c.outcome??(done?'中断':b.action==='pounce'?'生效':'起手'),join(parts))
        }
        if(done)delete t.cast
      }
      if(s.status!=='playing')return
      if(st.phase==='hunt' && lastStiltCycle!==st.cycle)
        add(boss,s.time,'月印追魂',players[st.marked],'飞头降 · 第 '+st.cycle+' 轮')
      const lamp=events.find(e=>e.type==='lamp')
      if(lamp)add(boss,s.time,'引魂灯','点亮',players[lamp.seat??0]+'点亮引魂灯')
      if(st.phase!==lastStiltPhase && st.phase==='return')add(boss,s.time,'飞头回返','召回','引魂灯 · 靠近躯体')
      if(st.phase!==lastStiltPhase && st.phase==='exposed')add(boss,s.time,'头身合一','失衡','集中攻击飞头降')
      lastStiltPhase=st.phase
      lastStiltCycle=st.cycle
      return
    }
    const plan=b.plan
    const combo=plan && bossTactics[oil ? 2 : 1][plan.choice]
    const changed=t.choice!==plan?.choice || t.step!==plan?.step
    t.choice=plan?.choice
    t.step=plan?.step
    if(changed && plan?.step===0 && combo) {
      add(boss,s.time,combo.name,'已排招',join([who,'AI',combo.moves.map(m=>moves[m]).join(' → ')]))
    }
    // 挡住剑招的同一帧就会开始反击。单独结算守势，避免暗影盾挡弹或反击伤害记入格挡。
    if(b.action==='guard' && s.status==='playing') {
      t.guard??=add(boss,s.time,'近战格挡','起手',join([who,'本地反制']))
    } else if(t.guard) {
      const melee=events.filter(e=>(e.bossId??0)===id && e.target==='boss' && !e.ability && !e.petMove)
      // 同一帧可能先挡下正面一剑，再被另一人从背后破防。
      const blocks=melee.filter(e=>e.type==='block')
      const held=b.toyol?.response==='riposte'
      const result=held?'挡住':b.action==='recover' && !melee.length?'落空':'被打断'
      const parts=[t.guard.detail]
      if(s.partner && blocks.length) {
        const attacker=blocks.length>1?'两人':players[blocks[0].seat??0]
        parts.push('挡下'+attacker+'的剑招')
      }
      update(t.guard,result,join(parts))
      delete t.guard
    }
    const active=b.action==='windup' || b.action==='pounce'
    if(active && !t.cast) {
      // 折返的回程沿用去程记录。只有步数真正增加的那招属于 AI，插入的闪现和后续轮换仍是本地招式。
      const move=b.skill==='return' ? 'rush' : b.skill??(oil?'slide':'pounce')
      const memory=b.toyol, ambush=memory?.ambush
      const intercept=ambush && ambushMoves[ambush.step-1]===move
      const response=memory?.response
      const ai=!b.frenzy && !b.oilCounter && !response && !intercept && changed && plan && combo && combo.moves[plan.step-1]===move
      let tactic=ai ? 'AI '+combo.name+' '+plan.step+'/2' : '本地'
      if(b.oilCounter)tactic='本地反制 · 识破站桩 · 锁定'+players[b.targetSeat??0]
      if(b.frenzy)tactic='本地狂暴连击 '+b.frenzy+'/3'
      if(b.feint)tactic+=' · 蓝影佯攻'
      if(intercept) {
        tactic='本地反制 '+ambush.step+'/'+ambushMoves.length
        if(ambush.step===1) {
          const reason=ambush.reason==='retreat'?'识别后撤':'变招封路'
          tactic+=' · '+reason
          if(memory.misses>=2)tactic+=' · 连续落空 '+memory.misses+' 次'
        }
      }
      if(memory?.predictedOrbit)tactic+=' · 绕圈预判'
      if(response) tactic='本地反制 · '+({
        ambushPair:'双鬼合击 1/2',slamPair:'双鬼合击 2/2',guard:'识别格挡',dodge:'识别闪避',
        retreat:'持续后撤',riposte:'格挡成功',
      })[response]
      const name=b.frenzy===1 ? '高速滑行' : response ? responseNames[response] : intercept && move==='blink' ? '闪现封路' :
        move==='pounce' && b.stealing ? '窃能扑击' : moves[move]
      t.cast={...start(boss,s.time,name,join([who,tactic])),ai:!!ai}
    }
    const c=t.cast
    if(!c)return
    const before=c.notes.length
    if(s.alley && oil) {
      // 只记录本次滑行新留下的油污，不能把上一次还未消散的区域也算进来。
      const pool=s.alley.pools?.at(-1)
      if(pool && pool.until>=c.line.time-offset+ALLEY.poolTime && !c.notes.includes('留下油污'))c.notes.push('留下油污')
      if(b.skill==='return' && b.action==='windup') {
        const lock='回冲锁定'+players[b.targetSeat??0]
        if(!c.notes.includes(lock))c.notes.push(lock)
      }
    }
    for(const e of events) if(!e.petMove && (e.bossId??0)===id)effect(c,e,false)
    const done=!active || s.status!=='playing'
    const interrupted=b.action==='dead' || b.action==='stunned' || b.action==='escape' || active
    if(events.length || done || before!==c.notes.length)report(c,s.partner ? players : undefined,done ? interrupted ? '中断' : '落空' : undefined)
    if(done) delete t.cast
  }

  function observe(s:Battle) {
    if(s.time<lastTime)reset()
    if(s.time===lastTime && s.status!=='playing')return
    // 援军命中、格挡和闪避由独立的求援记录结算，不归到同时进行的主将招式上。
    const events=s.time===lastTime ? [] : s.events.some(e=>e.aid) ? s.events.filter(e=>!e.aid) : s.events
    offset=s.pursuit?.firstTime??0
    if(lastTime<0 && s.entryWounds)
      add(boss,0,bossLabel(s,s.boss),'−'+s.entryWounds,'上关助战受伤 · 带伤入场')
    lastTime=s.time
    watchPet(s,s.player,0,events)
    if(s.partner)watchPet(s,s.partner,1,events)
    watchBoss(s,s.boss,0,events)
    if(s.twin)watchBoss(s,s.twin,1,events)
    // 离线时以首次看到招式的快照为准，保留同一条战报引用，后续只更新这次出手的结果。
    for(let id=0;id<(s.twin?2:1);id++) {
      const t=foes[id],c=t.cast
      if(!c || c.ai || t.local?.line===c.line)continue
      const b=id?s.twin!:s.boss
      const actor=s.player.hp || !s.partner?s.player:s.partner
      const gap=Math.hypot(b.x-actor.x,b.z-actor.z)
      const observation=s.grove?'花瓣指向幻影':s.partner?.hp && s.player.hp ?
        '两人相距 '+Math.hypot(s.player.x-s.partner.x,s.player.z-s.partner.z).toFixed(1)+' 米' :
        (actor===s.player?'距你 ':'距队友 ')+gap.toFixed(1)+' 米'
      t.local={line:c.line,observation}
    }
    // 雨巷可能同时携带夜市联战记录和本关的求援记录，各自补齐，重连与重复快照不重记。
    const log=s.pursuit?.log,aid=s.aid?.log
    if(pursuitCount<(log?.length??0) || aidCount<(aid?.length??0)) {
      while(log && pursuitCount<log.length) {
        const e=log[pursuitCount++]
        add(boss,e.time-(e.stage===1?offset:0),e.name,e.result,e.detail)
      }
      while(aid && aidCount<aid.length) {
        const e=aid[aidCount++]
        const hits=e.damage?.map((n,i)=>n?players[i]+' −'+n:'').filter(Boolean)
        const result=hits?.length ? hits.length===1 ? hits[0] : '两人 '+e.result : e.result
        const detail=e.interrupter!==undefined ? players[e.interrupter]+e.detail :
          hits?.length===2 ? join([e.detail,...hits]) : e.detail
        add(boss,e.time,e.name,result,detail)
      }
      // 重连时同时收到本关当前招式和更早的夜市决定。
      boss.sort((a,b)=>b.time-a.time)
    }
  }
  // plan.step 在收招后仍保留，用本次起手记录区分第 2 招执行中和后续本地轮换。
  const executingAI=(id:number)=>!!foes[id]?.cast?.ai
  const localBoss=(id:number)=>foes[id]?.local
  return {observe,reset,pet,boss,executingAI,localBoss,get revision(){return revision}}
}
