import { timeToImpact, type Battle, type BossSkill } from '../game/combat'

type Boss = Battle['boss']
export const twinNames = ['金瞳', '紫瞳']
export const skillNames: Record<BossSkill,string> = {
  slam:'坠影重砸', claws:'裂月爪', curse:'噬灵环',
  spin:'黑油旋刃', jets:'三重油浪', rush:'折返滑行', return:'回身反冲',
}

function set(node: HTMLElement, text: string) {
  if (node.textContent!==text) node.textContent=text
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
      const marked=b.mark>0 && !dead
      const slowed=b.slow>0 && !dead
      const mark=marked ? '弱点 '+b.mark.toFixed(1)+'s　+25%' : ''
      bar.debuff.hidden=!marked && !slowed
      set(bar.debuff, [mark, slowed?'减速':''].filter(Boolean).join(' · '))
      if (alley) continue
      bar.intent.classList.toggle('warning',warning)
      const remaining=timeToImpact(b).toFixed(1)+' 秒'
      let intent=''
      if (!dead) {
        if (shades) intent=multiple ? (b.targetSeat===0?'瞄准你':'瞄准队友') : '幻影 × '+shades
        else if (warning && b.skill) {
          const landing=b.skill==='slam' && b.action==='pounce'
          intent=skillNames[b.skill]+(landing || b.action==='windup'?' '+remaining:'')
        } else if (warning) {
          const victim=b.targetSeat===0?'你':'队友'
          const cue=multiple ? (b.stealing?'窃能 · ':'扑向')+victim : b.stealing?'窃能扑击':'扑击'
          intent=cue+(b.action==='windup'?' '+remaining:'')
        } else if (b.action==='stunned') intent=multiple?'失衡 · 集火':'失衡　·　伤害提升'
        else if (b.action==='flee') intent='携能逃跑'
        else if (b.action==='recover') intent='破绽'
        else if (multiple) intent=b.targetSeat===0?'追击你':'追击队友'
      }
      set(bar.intent,intent)
    }
  }
}
