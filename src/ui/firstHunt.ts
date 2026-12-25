import { cleared, type Stage } from '../game/progress.ts'
import { sandProtects, type Battle, type BattleInput } from '../game/combat.ts'
import { KITS } from '../game/rules.ts'
import { ALLEY, nearRope } from '../game/alley.ts'
import { lampUnlocked, stiltTask } from '../game/stilts.ts'
import { GROVE, groveSafe, nearestSpirit } from '../game/grove.ts'
import { RIDGE } from '../game/ridge.ts'
import { guide } from './skills.ts'
import { stiltOrders } from './stiltHud.ts'
import { lakeOrders } from './lakeHud.ts'

// 首次看见战斗界面才算进入。独行、携 AI 与联战共用，旧版计时也算首通。
const seen=new Set<Stage>()
export function enterLesson(stage:Stage) {
  if(seen.has(stage) || cleared(stage))return false
  seen.add(stage)
  const key='nanyang-night-hunt.guide.'+stage+'.v1'
  try {
    if(localStorage.getItem(key)==='1')return false
    localStorage.setItem(key,'1')
  } catch { /* 无法写入时仍在当前页面记住。 */ }
  return true
}

type Job=Battle['player']['job']
type Step=[number,string]

export function huntSteps(stage:Stage,job:Job,touch:boolean) {
  const kit=KITS[job]
  const {hold,dodge,sand}=guide(job,kit,touch)
  const move=touch?'拖动摇杆移动':'WASD 移动'
  const skill=touch?'点'+kit.q+'或'+kit.e:'按 Q 或 E 用技能'
  const light=touch?'点亮引魂灯':'按 F 点灯'
  const finish=touch?'点按合击':'按 F 合击'
  const steps={
    1:[move+'，避开红色预警。',hold+'，普攻命中可回能。','看准扑击方向，'+dodge+'。',skill+'，留意能量和冷却。'],
    2:['靠近左右任一根绳索。',sand+'，两根绳索共用冷却。','引油鬼仔滑过沙地，避开冲锋路线。','滑倒后靠近，'+hold+'。'],
    3:['带月印时，把飞头引离躯体。','搭档守住灯架，独行时解锁后折返。','靠近金色灯架，'+light+'。','趁飞头回到躯体，'+hold+'。'],
    4:['攻击龙首，从浪墙的发光缺口穿过。','打碎龙鳞，靠近有倒影的真身攻击。','靠近湖心，攻击龙珠投影打断灭世。','最终狂暴时继续攻击，或'+finish+'。'],
    5:['逆风蕉叶指向真身，花瓣引向幻影。','贴近后'+hold+'打断吟唱。','成功后聚在真身旁，失败则站在亮环内。','爆发后趁真身失衡进攻。'],
    6:['前两扑等爪痕锁定再'+dodge+'。','第三扑前站在虎人和石柱之间。','对准石柱，等锁定后'+dodge+'。','虎人失衡时靠近，'+hold+'。'],
  }[stage]
  const basics=new Set<string>()
  function observe(s:Battle,input:BattleInput) {
    if(stage!==1)return
    const a=s.player.action
    if(a==='run' || (a==='attack' && (input.x || input.z)))basics.add('move')
    if(a==='attack' || a==='dodge')basics.add(a)
    if(a==='castQ' || a==='castE' || a==='guard' || a==='dash')basics.add('skill')
  }
  function current(s:Battle):Step|undefined {
    const {boss:b,player:p,alley:a,stilts:t,lake:l,grove:g,ridge:r}=s
    if(s.status!=='playing')return
    if(a) {
      if(!b.hp || (s.twin?.hp && p.targetBoss===1 && b.action==='chase'))return [1,'先击败逃来的小鬼']
      if(b.action==='stunned')return [4,'趁失衡'+hold]
      const phase=a.sand || a.cooldown?3:nearRope(p)?2:1
      if(b.action==='windup' || b.action==='pounce') {
        if(b.skill==='spin')return [phase,'远离旋刃范围']
        if(b.skill==='jets')return [phase,'横移到油浪之间']
        if(sandProtects(s,p))return [3,'沙地就位等滑倒']
        if(b.targetSeat || b.progress>=ALLEY.lockAt || b.action==='pounce' || b.skill==='return')
          return [phase,'避开滑行路线']
      }
      if(a.sand)return [3,'引它滑过沙地']
      if(a.cooldown)return [3,'等绳索冷却再铺沙']
      return nearRope(p)?[2,sand]:[1,'靠近任一绳索']
    }
    if(t) {
      if(t.phase==='exposed')return [4,hold]
      if(t.phase==='return')return [4,'回到躯体旁']
      if(t.cast || p.stoneUntil) {
        const {mine}=stiltOrders(s,touch,hold)
        if(mine!=='回身迎击')return [t.light?3:stiltTask(s,0)==='lure'?1:2,'妖术 · '+mine]
      }
      if(t.light)return [3,'灯已亮，留意妖术']
      if(stiltTask(s,0)==='lure')return lampUnlocked(s)?[2,'保持距离等点灯']:[1,'引飞头远离躯体']
      if(!lampUnlocked(s))return [2,'靠近灯架等解锁']
      return [3,'靠近灯架'+light]
    }
    if(l) {
      const phase=l.phase==='finish'?4:l.phase==='rage'?3:l.phase==='dive'?2:1
      const {mine}=lakeOrders(s,touch,hold)
      if(mine==='撤离')return [phase,'危险！移向湖心']
      if(l.success)return [phase,'已化解，趁机进攻']
      if(mine==='守缺口')return [phase,'在缺口等浪墙通过']
      if(mine==='找缺口')return [phase,'走发光缺口']
      if(mine==='拉开')return [phase,'拉开距离挣断雷链']
      if(mine==='逆流')return [phase,'逃离漩涡中心']
      if(mine==='避火')return [phase,'闪过火线']
      if(mine==='打断' || mine==='已命中')return [phase,'攻击投影破灭世']
      if(mine==='辨真身')return [phase,'攻击有倒影的真龙']
      if(mine==='击鳞')return [phase,'击碎发光龙鳞']
      if(l.phase==='finish')return [4,l.ready[0]?'等待队友时可出招':finish+'或继续攻击']
      if(l.phase==='rage')return [3,'向湖心靠拢']
      if(l.phase==='dive')return [2,'留意龙鳞和倒影']
      return [1,'瞄准龙首'+hold]
    }
    if(g) {
      if(g.phase==='exposed')return [4,'趁失衡'+hold]
      if(g.phase==='burst')return [3,g.broken?'准备攻击真身':'准备再辨真身']
      if(g.phase==='gather')return [3,groveSafe(g,p)?'留在安全区':g.broken?'回到真身旁':'站亮环避开红心']
      const site=nearestSpirit(g,p)
      if(g.phase==='chant' && Math.hypot(p.x-site.x,p.z-site.z)<=GROVE.reach)return [2,hold+'辨真身']
      return [1,'看逆风蕉叶找真身']
    }
    if(r) {
      if(r.phase==='exposed')return [4,'趁失衡'+hold]
      if(b.targetSeat && s.partner?.hp)return [r.strike===3?2:1,'队友引敌，避爪痕']
      if(r.phase==='recover' && r.strike===2)return [2,'准备背靠石柱']
      if(r.strike!==3 || r.phase==='recover')return [1,'前两扑锁定后'+dodge]
      if(r.phase==='windup' && b.progress<RIDGE.lockAt)return [2,r.pillar===null?'站到石柱前':'已对准，等锁定']
      return [3,p.dodgeCd?'横移离开爪痕':'立刻'+dodge]
    }
    if(!basics.has('move'))return [1,move]
    if(!basics.has('attack'))return [2,hold+'回能']
    if(!basics.has('dodge'))return [3,'见红线'+dodge]
    if(!basics.has('skill'))return [4,skill]
  }
  return {steps,current,observe}
}

export function firstHunt(root:HTMLElement,stage:Stage,job:Job,touch:boolean) {
  const get=(id:string)=>root.querySelector<HTMLElement>('#'+id)!
  const location=root.querySelector<HTMLElement>('.location')!
  const count=get('lesson-count'),step=get('lesson-step'),toggleButton=get('lesson-toggle')
  const panel=root.querySelector<HTMLDetailsElement>('#lesson-review')!
  let lesson=huntSteps(stage,job,touch), enabled:boolean|undefined
  const list=panel.querySelector('ol')!
  for(const text of lesson.steps) {
    const row=document.createElement('li')
    row.textContent=text
    list.append(row)
  }
  function label() {
    toggleButton.textContent=(enabled?'跳过战斗引导':'开启战斗引导')+(touch?'':'　H')
  }
  function toggle() {
    enabled=!enabled
    if(enabled)lesson=huntSteps(stage,job,touch)
    else location.classList.remove('guided')
    label()
  }
  get('lesson-skip').onclick=toggle
  toggleButton.onclick=toggle
  return {
    toggle,
    observe(s:Battle,input:BattleInput) { if(enabled!==false)lesson.observe(s,input) },
    render(s:Battle) {
      enabled??=enterLesson(stage)
      if(!enabled)return
      const cue=lesson.current(s)
      if(!cue) {
        enabled=false
        location.classList.remove('guided')
        return
      }
      if(!location.classList.contains('guided'))location.classList.add('guided')
      const progress='引导 '+cue[0]+'/'+lesson.steps.length
      if(count.textContent!==progress)count.textContent=progress
      if(step.textContent!==cue[1])step.textContent=cue[1]
    },
    review(paused:boolean) {
      panel.hidden=!paused
      panel.open=false
      label()
    },
    restart() {
      enabled=false
      location.classList.remove('guided')
    },
  }
}
