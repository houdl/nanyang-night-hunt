import { getProfession, type Character } from '../game/character'
import { nightRoute } from '../game/nightRoute'
import { cleared, previousStage, type LocalMode, type Stage } from '../game/progress'
import { companionFor, PURSUIT } from '../game/rules'
import { warmHunt } from './expedition'
import { symbols } from './skills'
import './sortie.css'

export function setupSortie(character:Character,launch:(stage:Stage,pursuit:boolean,mode:LocalMode)=>void) {
  const dialog=document.querySelector<HTMLDialogElement>('#sortie')!
  const solo=dialog.querySelector<HTMLButtonElement>('#fight-solo')!
  const ai=dialog.querySelector<HTMLButtonElement>('#fight-ai')!
  const rules=dialog.querySelector<HTMLDetailsElement>('#pursuit-rules')!
  dialog.querySelector('#pursuit-times')!.textContent=`独行 ${PURSUIT.soloAt} 秒、携 AI 队友 ${PURSUIT.duoAt} 秒后，最后一只小鬼可求援。油鬼仔最多助战 ${PURSUIT.assistance} 秒，伤势带入雨巷。`
  dialog.querySelector<HTMLButtonElement>('#sortie-back')!.onclick=()=>dialog.close()
  dialog.onkeydown=e=>{
    if(e.altKey || e.metaKey || e.ctrlKey || e.isComposing || e.repeat)return
    const next=e.code==='Digit1'?solo:e.code==='Digit2'?ai:undefined
    if(next) {
      e.preventDefault()
      next.click()
    } else if(e.code==='ArrowUp' || e.code==='ArrowDown') {
      e.preventDefault()
      const other=document.activeElement===solo?ai:solo
      other.focus()
    }
  }
  // 地图留在弹窗下，取消选择时保留当前关卡。确定出发后才销毁海图。
  function open(stage:Stage,pursuit:boolean,depart?:()=>void,showRules=false) {
    if(dialog.open)return
    const job=getProfession(character.profession)
    const companion=getProfession(companionFor(job.id))
    const gate=previousStage(stage)
    const tag=stage>4?'番外':pursuit?'两关联战':stage===1?'单关计时':gate && !cleared(gate)?'演练':'讨伐'
    dialog.querySelector('#sortie-stage')!.textContent=nightRoute[stage-1].name+'　·　'+tag
    solo.querySelector('path')!.setAttribute('d',symbols[job.id])
    ai.querySelector('path')!.setAttribute('d',symbols[companion.id])
    dialog.querySelector('#solo-detail')!.textContent=job.name+'与灵宠'+(stage===1?'迎战一只小鬼':'同行')
    dialog.querySelector('#ai-detail')!.textContent=companion.name+'与你'+(stage===1?'迎战双生小鬼':'并肩作战')
    rules.hidden=!pursuit
    rules.open=showRules
    const start=(mode:LocalMode)=>{
      dialog.close()
      depart?.()
      launch(stage,pursuit,mode)
    }
    solo.onclick=()=>start('solo')
    ai.onclick=()=>start('ai')
    dialog.showModal()
    warmHunt(stage)
  }
  return {dialog,open}
}
