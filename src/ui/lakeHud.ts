import type { Battle } from '../game/combat.ts'
import type { AgentUsage, UsageBucket } from '../game/agentUsage.ts'
import { LAKE, canLakeInteract, waveZ, lakeDanger, lakeSector, lakeUnsafe } from '../game/lake.ts'
import { lakeAllyTactics } from '../game/allyDirector.ts'
import { dragonPhaseNames } from '../game/bossTactics.ts'
import { tourSummary } from '../game/tour.ts'
import { allyTokens } from './allyHud.ts'

const names=['夜市','雨巷','高脚屋','珍尼湖']
function set(el:Element,value:string) {
  if(el.textContent!==value)el.textContent=value
}

// 两席都点亮、进入最终狂暴或发起过合击，都不能代替实际的击杀方式。
export function combinedVictory(s:Battle) {
  return s.status==='won' && s.lake?.combined===true
}

export function lakeOrders(state:Battle,touch:boolean,attack:string) {
  const {player:p,partner:mate,boss:b}=state
  const {phase,ready,move,cracking,radius,success,contributed,gapX}=state.lake!
  const casting=b.action==='windup'
  const role=(seat:0|1)=>{
    const actor=seat===0?p:mate
    if(!actor)return ''
    if(!actor.hp)return '已倒地'
    if(lakeUnsafe(state,actor) ||
      (cracking!==undefined && Math.hypot(actor.x,actor.z)>LAKE.innerRadius && lakeSector(actor)===cracking))return '撤离'
    if(casting) {
      if(move==='storm')return '拉开'
      if(move==='coil')return '击鳞'
      if(move==='mirror')return state.teamwork && seat===1?'等待显形':'辨真身'
      if(move==='doom')return contributed?.[seat]?'已命中':'打断'
    }
    if(move==='wave' && actor.z>=waveZ(b)-LAKE.waveHalf)
      return Math.abs(actor.x-gapX!)<=LAKE.gapHalf?'守缺口':'找缺口'
    if(move==='vortex' && Math.hypot(actor.x-b.targetX,actor.z-b.targetZ)<LAKE.vortexRadius+1)return '逆流'
    if(move==='breath' && lakeDanger(state,actor))return '避火'
    return '攻龙首'
  }
  const mine=role(0),other=role(1)
  const can=canLakeInteract(state,p)
  const strike=touch?'点按普攻':'按住 J'
  let hint=''
  if(!p.hp)hint='你已倒地 · 正在观战'
  else if(mine==='撤离')hint='脚下危险，立刻向湖心移动'
  else if(success)hint='已化解，趁机反击'
  else if(mine==='找缺口')hint='穿过浪墙的发光缺口'
  else if(mine==='守缺口')hint='保持在缺口内，等浪墙通过'
  else if(mine==='拉开')hint='背向队友跑，拉开 '+LAKE.linkDistance+' 米挣断雷链'
  else if(mine==='击鳞')hint='瞄准发光龙鳞，'+strike+'击碎'
  else if(mine==='辨真身')hint='看倒影，靠近真身后'+strike
  else if(mine==='打断')hint='攻击龙珠投影，'+strike+'打断灭世'
  else if(mine==='已命中')hint=other==='打断'?'你已命中，队友也要攻击投影':'继续攻击投影，打断灭世'
  else if(move==='vortex')hint=mine==='逆流'?'逆着水流向外冲，远离漩涡中心':'留在漩涡外，别被卷回去'
  else if(move==='breath')hint=mine==='避火'?'迎着火线闪过，绕到龙头背后':'跟在火线后方移动'
  else if(phase==='finish'){
    const command=touch?'点按合击':'按 F 合击'
    hint=!mate?.hp?'继续攻击或'+(touch?'点按':'按 F 发动')+'灵宠合击':
      ready[0]?'已响应，等待搭档时可继续攻击和闪避':
      (ready[1]?'队友已响应，':'')+'继续攻击或'+command
  }
  else if(phase==='rage')hint='风暴半径 '+radius.toFixed(1)+' 米 · 向湖心靠拢'
  else hint='瞄准龙首 · '+attack
  return {mine,other,hint,can}
}

export function lakeHud(root:HTMLElement,arena:{project:(p:{x:number,z:number},height:number)=>number[]},coop:boolean,touch:boolean) {
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const pull=get('pull-rope') as HTMLButtonElement
  const label=pull.querySelector('span')!
  const hint=get('hint'),task=get('ally-task'),cue=get('ally-cue'),source=get('ally-source'),tokens=get('ally-tokens')
  if(!get('ally').hidden)get('ally').classList.add('managed')
  return (s:Battle,usage:UsageBucket,ui:string,attack:string)=>{
    const {phase,ready}=s.lake!
    const order=lakeOrders(s,touch,attack)
    const active=s.status==='playing' && ui!=='ending'
    if(root.dataset.task!==phase)root.dataset.task=phase
    set(task,'你 · '+order.mine)
    task.classList.toggle('active',order.mine==='攻龙首')
    set(cue,s.partner?(coop?'队友':'AI')+' · '+order.other:'')
    set(source,dragonPhaseNames[phase])
    const t=s.partner?.allyTactic
    set(tokens,coop?'':t && t.source!=='local' && t.until>s.time ?
      (t.source==='cache'?'缓存 ':'模型 ')+lakeAllyTactics[t.choice]+(t.active?' ✓':'') :
      usage.pending?'决策中':usage.total?allyTokens(usage):'本地')
    let prompt=order.hint
    if(active && order.mine==='找缺口'){
      const p=s.player
      const [x,y]=arena.project(p,.1)
      const [dx,dy]=arena.project({x:s.lake!.gapX!,z:p.z},.1)
      const arrow=['→','↘','↓','↙','←','↖','↑','↗'][(Math.round(Math.atan2(dy-y,dx-x)*4/Math.PI)+8)%8]
      if(arrow)prompt=arrow+' '+prompt
    }
    set(hint,active?prompt:'')
    pull.hidden=!active || !s.player.hp || phase!=='finish'
    if(pull.hidden)return
    pull.disabled=!order.can
    const text=ready[0]?'已响应':!s.partner?.hp?'灵宠合击':ready[1]?'响应合击':'双灵合击'
    set(label,text)
    if(pull.getAttribute('aria-label')!==text)pull.setAttribute('aria-label',text)
  }
}

export function lakeReport(el:HTMLElement,s:Battle,seat:0|1,meter:AgentUsage) {
  const {times,total,usage,player}=tourSummary(s,seat,meter)
  const title=times.length===4?'四关总用时':times.length===1?'终章用时':times.length+' 关合计'
  const breakdown=times.map((t,i)=>names[4-times.length+i]+' '+t.toFixed(1)+'s').join('　')
  const tokens=usage.incomplete?(usage.tokens?'≥'+usage.tokens:'—'):usage.tokens
  const stats=[
    title+'　'+total.toFixed(1)+' 秒',
    ...(times.length>1?[breakdown]:[]),
    '你的伤害 '+player.damage+(s.partner?'　协作 ':'　机关操作 ')+player.assists+' 次　灵宠伤害 '+player.pet+'　经验 +'+player.xp,
    '全程模型调用 '+usage.calls+' 次　'+tokens+' tokens',
  ]
  set(el,stats.join('\n'))
}
