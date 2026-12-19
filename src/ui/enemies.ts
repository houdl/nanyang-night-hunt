import { timeToImpact, type Battle, type BossSkill } from '../game/combat.ts'

type Boss = Battle['boss']
export const twinNames = ['金瞳', '紫瞳']
export const skillNames: Record<BossSkill,string> = {
  slam:'坠影重砸', claws:'裂月爪', curse:'噬灵环', blink:'闪现偷袭',
  spin:'黑油旋刃', jets:'三重油浪', rush:'折返滑行', return:'回身反冲',
}

function set(node: HTMLElement, text: string) {
  if (node.textContent!==text) node.textContent=text
}

function timed(node:HTMLElement, label:string, seconds:number) {
  node.hidden=!(seconds>0)
  if (!node.hidden) set(node,label+' '+Math.ceil(seconds)+'s')
}

// 上方只报招式、目标和剩余时间，距离或状态变化不能挤掉预警。
export function toyolIntent(b:Boss, multiple:boolean, shades:number) {
  if (!b.hp) return ''
  const victim=b.targetSeat===0?'你':'队友'
  if (shades) return multiple ? '瞄准'+victim : '幻影 × '+shades
  if (b.action==='windup' || b.action==='pounce') {
    const seconds=timeToImpact(b)
    const timing=seconds>0 ? ' '+seconds.toFixed(1)+' 秒' : ''
    if (b.skill) return skillNames[b.skill]+timing
    if (b.predicted) return '预判'+(multiple?victim:'扑击')+timing
    if (multiple) return (b.stealing?'窃能 · ':'扑向')+victim+timing
    return (b.stealing?'窃能扑击':'扑击')+timing
  }
  if (b.action==='stunned') return multiple?'失衡 · 集火':'失衡　·　伤害提升'
  if (b.action==='flee') return '携能逃跑'
  if (b.action==='recover') return '破绽'
  if (b.enraged) return '狂暴追猎'
  return multiple?'追击'+victim:''
}

// 一场战斗内敌人顺序固定。倒地后保留原席位，避免剩余血条突然换边。
export function enemyBars(root: HTMLElement, enemies: Boss[], alley: boolean) {
  const template = root.querySelector<HTMLElement>('.foe')!
  const multiple = enemies.length>1
  root.classList.toggle('multiple',multiple)
  const bars = enemies.map((_,index) => {
    const item = template.cloneNode(true) as HTMLElement
    const find = (selector:string) => item.querySelector<HTMLElement>(selector)!
    if (alley) {
      set(find('strong'),'油鬼仔')
      set(find('em'),'ORANG MINYAK')
    } else if (multiple) {
      set(find('strong'),(twinNames[index] ?? String(index+1))+'小鬼')
      find('em').remove()
    }
    return {item,hp:find('.boss-hp'),value:find('.boss-txt'),stagger:find('.stagger'),
      shadow:find('.shadow'),marked:find('.marked'),poison:find('.poison'),slowed:find('.slowed'),
      rage:find('.rage'),intent:find('.intent'),debuff:find('.debuff')}
  })
  root.replaceChildren(...bars.map(bar=>bar.item))
  return (foes:Boss[],target:number,shades:number) => {
    for (const [index, b] of foes.entries()) {
      const bar=bars[index]
      const dead=!b.hp
      const warning=b.action==='windup' || b.action==='pounce'
      bar.item.classList.toggle('locked',multiple && !dead && index===target)
      bar.item.classList.toggle('defeated',dead)
      set(bar.value,multiple && dead?'已击败':Math.ceil(100*b.hp/b.maxHp)+'%')
      bar.hp.style.transform='scaleX('+b.hp/b.maxHp+')'
      bar.stagger.style.transform='scaleX('+(dead?0:b.stagger/b.maxStagger)+')'
      bar.rage.hidden=!b.enraged || dead
      bar.debuff.hidden=dead || !(b.ward>0 || b.mark>0 || b.poison>0 || b.slow>0)
      if (!bar.debuff.hidden) {
        timed(bar.shadow,multiple?'影盾':'暗影护盾',b.ward)
        timed(bar.marked,multiple?'弱点':'弱点 +25%',b.mark)
        timed(bar.poison,'中毒',b.poison)
        bar.slowed.hidden=!b.slow
      }
      if (alley) continue
      bar.intent.classList.toggle('warning',warning)
      set(bar.intent,toyolIntent(b,multiple,shades))
    }
  }
}
