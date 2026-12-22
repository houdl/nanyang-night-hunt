import { aidButtonY, nextStiltOrder } from './aidHud.ts'
import { canLightLamp, lampUnlocked, STILTS, KITS, type Battle } from '../game/combat.ts'
import type { UsageBucket } from '../game/agentUsage'
import { allyTokens } from './allyHud.ts'
import { stiltAllyTactics } from '../game/allyDirector.ts'
import { HAUNT, seesGaze } from '../game/haunt.ts'
import { stiltTask } from '../game/stilts.ts'
import { assistTask } from '../game/teamplay.ts'

const arrows=['→','↘','↓','↙','←','↖','↑','↗']
const sources={local:'本地',cache:'缓存',model:'模型'}
type View={project:(point:{x:number,z:number},height:number)=>number[],viewport:{width:number,height:number}}

type Point={x:number,z:number}
const dist=(p:Point,q:Point)=>Math.hypot(p.x-q.x,p.z-q.z)
type Order={role:string,hint:string,toward?:Point,action?:'attack'|'dodge'}

// 同一招给两席不同指令。方向箭头使用当前镜头投影，转动镜头后仍指向正确位置。
function response(s:Battle,seat:0|1,touch:boolean):Order|undefined {
  const {cast,marked,body,lamp}=s.stilts!
  if(!cast)return
  const p=seat===0?s.player:s.partner, mate=seat===0?s.partner:s.player
  if(!p?.hp)return
  const aimed=cast.target===seat
  const strike=touch?'长按普攻':'按住 J'
  const active=s.boss.action==='pounce'
  const range=KITS[p.job].range
  switch(cast.move) {
    case 'thread': {
      if(aimed && mate?.hp)return {role:active?'被缚':'即将被缚',hint:active?'血丝缠身，队友普攻可救你':'血丝锁定你，向队友靠近',toward:active?undefined:mate}
      const far=!aimed && mate && dist(p,mate)>range
      return {role:aimed?'自救':'救队友',toward:far?mate:undefined,action:active && !far?'attack':undefined,
        hint:far?'靠近队友，'+strike+'斩断血丝':active?strike+'斩断血丝':'等血丝收紧后'+strike}
    }
    case 'leech':
      if(!aimed)return
      return {role:'挣脱',action:active && !p.dodgeCd?'dodge':undefined,hint:!active?'被寄生后闪避两次，先留好闪避':
        p.dodgeCd>0?'等闪避冷却后再闪一次':(touch?'点按闪避':'按空格闪避')+(cast.hits?'挣脱寄生':'，冷却后再闪一次')}
    case 'gaze':
      if(!aimed)return
      if(!seesGaze(s,p))return {role:'已避开',hint:'保持背对飞头，或留在灯架后'}
      return {role:'背对飞头',hint:'停手，背对飞头跑或躲到灯架后',toward:{x:2*p.x-s.boss.x,z:2*p.z-s.boss.z}}
    case 'night':
      return dist(p,lamp)>HAUNT.lightRadius ?
        {role:'奔向灯火',hint:'进入灯架周围 '+HAUNT.lightRadius+' 米的光圈',toward:lamp} :
        {role:'留在灯下',hint:'留在灯光里，等群鬼退去'}
    case 'walker':
      return marked===seat?{role:'引开飞头',hint:mate?.hp?'继续跑，别让飞头碰到你':'跑开，避开飞头和行尸'}:
        {role:'牵制行尸',hint:'远离行尸，别被它贴身'}
    case 'wisps':
      if(cast.fires && !cast.fires.some(f=>f.seat===seat))return
      return {role:'引鬼火',hint:'绕到飞头或躯体后，让鬼火撞上它'}
    case 'ritual': {
      const far=dist(p,body)>range
      return {role:'破血祭',toward:far?body:undefined,action:active && !far?'attack':undefined,hint:far?'赶回躯体旁，'+strike+'打断回血':
        active?strike+'攻击躯体，打断回血':'等血祭开始后'+strike+'攻击躯体'}
    }
  }
}

// 快照在进入 HUD 前已换成本机视角。月印随席位交换，灯架始终是同一个世界坐标。
export function stiltOrders(s:Battle,touch:boolean,attack:string,assist?:string) {
  const {player:p,partner,boss:b}=s
  const {phase,body,lamp,light}=s.stilts!
  const open=lampUnlocked(s)
  const lure=stiltTask(s,0)==='lure'
  const gap=Math.hypot(lamp.x-p.x,lamp.z-p.z)
  const away=Math.hypot(body.x-b.x,body.z-b.z)
  const canLight=canLightLamp(s,p)
  const charging=light>0 && phase==='hunt'
  const own=response(s,0,touch), other=response(s,1,touch)
  const next=phase==='exposed'?nextStiltOrder(assistTask(s,0)):undefined
  const role=(mine:boolean)=>{
    const actor=mine?p:partner
    if(!actor)return ''
    if(!actor.hp)return '已倒地'
    if(actor.stoneUntil && actor.stoneUntil>s.time)return '石化中'
    if(phase==='exposed')return (mine?next:nextStiltOrder(assistTask(s,1)))?.role ?? '集火'
    const order=mine?own:other
    if(order)return order.role
    if(phase==='return' || charging)return '回身迎击'
    return stiltTask(s,mine?0:1)==='lure'?'引开飞头':'点灯'
  }
  const distance=Math.max(0,STILTS.lure-away).toFixed(1)
  const hint=!p.hp ? '你已倒地 · 正在观战' :
    p.stoneUntil && p.stoneUntil>s.time ? '石化中 · '+(p.stoneUntil-s.time).toFixed(1)+' 秒后可行动' :
    phase==='return' ? '飞头回返，靠近躯体准备反击' :
    phase==='exposed' ? assist ?? next?.hint ?? '破绽 · '+attack :
    own ? own.hint :
    assist ? assist :
    charging ? '灯已亮，留意反击，靠近躯体' :
    lure ? (open?'保持距离，等搭档点灯':'你有月印 · 远离躯体，再引出 '+distance+' 米') :
    canLight ? (touch?'点按引魂灯，留意反击':'按 F 点亮引魂灯，留意反击') :
    gap>STILTS.reach ? (partner?.hp?'靠近金色灯架，':'飞头已引开，折返灯架')+(touch?'点按引魂灯':'按 F 点灯') :
    open ? '等动作结束再点灯' : '守在灯旁，等搭档引开飞头'
  return {hint,canLight,charging,gap,lure,mine:role(true),mate:role(false),toward:own?.toward,action:own?.action}
}

export function stiltHud(root:HTMLElement,arena:View,coop:boolean,touch:boolean) {
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const pull=get('pull-rope') as HTMLButtonElement, label=pull.querySelector('span')!
  const task=get('ally-task'),source=get('ally-source'),cue=get('ally-cue'),tokens=get('ally-tokens')
  const hint=get('hint')
  if(!get('ally').hidden)get('ally').classList.add('managed')
  function set(el:HTMLElement,value:string) {
    if(el.textContent!==value)el.textContent=value
  }
  return (s:Battle,usage:UsageBucket,ui:string,attack:string,assist?:string)=>{
    const {lamp,phase,light,cycle}=s.stilts!
    const order=stiltOrders(s,touch,attack,assist)
    const {player:p,partner}=s
    const active=s.status==='playing' && ui!=='ending'
    const action=active && order.action || ''
    if(root.dataset.response!==action)root.dataset.response=action
    const tactic=partner?.allyTactic
    const current=tactic && tactic.until>s.time && !coop ? tactic : undefined
    set(task,'你 · '+order.mine)
    task.classList.toggle('active',order.canLight || phase==='exposed')
    set(source,'第 '+cycle+' 轮')
    set(cue,partner?(coop?'队友':'AI')+' · '+order.mate:'')
    set(tokens,current && current.source!=='local' ? sources[current.source]+' '+stiltAllyTactics[current.choice]+(current.active?' ✓':' 待命') :
      coop ? '' : usage.pending?'决策中':usage.total?allyTokens(usage):'本地')
    const tone=phase==='exposed'?'exposed':order.canLight?'light':order.lure?'moon':'wait'
    if(root.dataset.task!==tone)root.dataset.task=tone
    const direction=(to:Point)=>{
      const [cx,cy]=arena.project(p,.1)
      const [x,y]=arena.project(to,.1)
      return arrows[(Math.round(Math.atan2(y-cy,x-cx)*4/Math.PI)+8)%8]??''
    }
    const arrow=order.toward && dist(p,order.toward)>.05 ? direction(order.toward)+' ' : ''
    set(hint,active?arrow+order.hint:'')
    pull.hidden=!active || !p.hp || phase!=='hunt'
    if(pull.hidden)return
    const [x,y]=arena.project(lamp,2.65)
    if(!Number.isFinite(x+y)){pull.hidden=true;return}
    const {width,height}=arena.viewport
    const px=Math.min(width-66,Math.max(66,x))
    const py=Math.min(height*.72,Math.max(height*.25,y))
    pull.style.left=px+'px'
    pull.style.top=aidButtonY(s,arena,px,py,height)+'px'
    pull.disabled=!order.canLight
    set(label,order.charging?light>=1?'灯已亮':'燃灯 '+Math.round(light*100)+'%' : order.canLight?'点亮引魂灯':
      order.lure?(partner?.hp?'搭档点灯':'引开飞头'):order.gap>STILTS.reach?'灯架 '+direction(lamp)+' '+Math.ceil(order.gap)+'m':lampUnlocked(s)?'准备点灯':'等待引离')
  }
}
