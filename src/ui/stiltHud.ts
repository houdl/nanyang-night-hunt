import { canLightLamp, lampUnlocked, STILTS, inSkillArea, type Battle } from '../game/combat.ts'
import type { UsageBucket } from '../game/agentUsage'
import { allyTokens } from './allyHud.ts'
import { stiltAllyTactics } from '../game/allyDirector.ts'
import { stiltTask } from '../game/stilts.ts'

const arrows=['→','↘','↓','↙','←','↖','↑','↗']
const sources={local:'本地',cache:'缓存',model:'模型'}
type View={project:(point:{x:number,z:number},height:number)=>number[]}

// 快照在进入 HUD 前已换成本机视角。月印随席位交换，灯架始终是同一个世界坐标。
export function stiltOrders(s:Battle,touch:boolean,attack:string) {
  const {player:p,partner,boss:b}=s
  const {phase,body,lamp,light}=s.stilts!
  const open=lampUnlocked(s)
  const lure=stiltTask(s,0)==='lure'
  const gap=Math.hypot(lamp.x-p.x,lamp.z-p.z)
  const away=Math.hypot(body.x-b.x,body.z-b.z)
  const canLight=canLightLamp(s,p)
  const charging=light>0 && phase==='hunt'
  const role=(mine:boolean)=>{
    if(!(mine?p:partner)?.hp)return '已倒地'
    if(phase==='exposed')return '集火'
    if(phase==='return' || charging)return '回身迎击'
    return stiltTask(s,mine?0:1)==='lure'?'引开飞头':'点灯'
  }
  const danger=b.action==='windup' && inSkillArea(b,p)
  const distance=Math.max(0,STILTS.lure-away).toFixed(1)
  const hint=!p.hp ? '你已倒地 · 正在观战' :
    phase==='return' ? '飞头回返，靠近躯体准备反击' :
    phase==='exposed' ? '破绽 · '+attack :
    danger ? (b.skill==='curse'?'避开噬灵环，内圈安全':touch?'闪出预警区':'空格闪出预警区') :
    charging ? '引魂灯燃起，准备回身集火' :
    lure ? (open?'保持距离，等搭档点灯':'你有月印 · 远离躯体，再引出 '+distance+' 米') :
    canLight ? (touch?'点按引魂灯，召回飞头':'按 F 点亮引魂灯，召回飞头') :
    gap>STILTS.reach ? '靠近金色灯架，'+(touch?'点按引魂灯':'按 F 点灯') :
    open ? '等动作结束再点灯' : '守在灯旁，等搭档引开飞头'
  return {hint,canLight,charging,gap,lure,mine:role(true),mate:role(false)}
}

export function stiltHud(root:HTMLElement,arena:View,coop:boolean,touch:boolean) {
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const pull=get('pull-rope') as HTMLButtonElement, label=pull.querySelector('span')!
  const task=get('ally-task'),source=get('ally-source'),cue=get('ally-cue'),tokens=get('ally-tokens')
  const hint=get('hint')
  get('ally').classList.add('managed')
  function set(el:HTMLElement,value:string) {
    if(el.textContent!==value)el.textContent=value
  }
  return (s:Battle,usage:UsageBucket,ui:string,attack:string)=>{
    const {lamp,phase,light,cycle}=s.stilts!
    const order=stiltOrders(s,touch,attack)
    const {player:p,partner}=s
    const active=s.status==='playing' && ui!=='ending'
    const tactic=partner?.allyTactic
    const current=tactic && tactic.until>s.time && !coop ? tactic : undefined
    set(task,'你 · '+order.mine)
    task.classList.toggle('active',order.canLight || phase==='exposed')
    set(source,'第 '+cycle+' 轮')
    set(cue,(coop?'队友':'AI')+' · '+order.mate)
    set(tokens,current && current.source!=='local' ? sources[current.source]+' '+stiltAllyTactics[current.choice]+(current.active?' ✓':' 待命') :
      coop ? '' : usage.pending?'决策中':usage.total?allyTokens(usage):'本地')
    const tone=phase==='exposed'?'exposed':order.canLight?'light':order.lure?'moon':'wait'
    if(root.dataset.task!==tone)root.dataset.task=tone
    set(hint,active?order.hint:'')
    pull.hidden=!active || !p.hp || phase!=='hunt'
    if(pull.hidden)return
    const [x,y]=arena.project(lamp,2.65)
    if(!Number.isFinite(x+y)){pull.hidden=true;return}
    pull.style.left=Math.min(root.clientWidth-66,Math.max(66,x))+'px'
    pull.style.top=Math.min(root.clientHeight*.72,Math.max(root.clientHeight*.25,y))+'px'
    pull.disabled=!order.canLight
    const [cx,cy]=arena.project(p,2.65)
    const arrow=arrows[(Math.round(Math.atan2(y-cy,x-cx)*4/Math.PI)+8)%8]
    set(label,order.charging?'燃灯 '+Math.round(light*100)+'%' : order.canLight?'点亮引魂灯':
      order.lure?(partner?.hp?'搭档点灯':'引开飞头'):order.gap>STILTS.reach?'灯架 '+arrow+' '+Math.ceil(order.gap)+'m':lampUnlocked(s)?'准备点灯':'等待引离')
  }
}
