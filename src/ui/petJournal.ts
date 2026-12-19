import { getProfession, type Profession } from '../game/character'
import { petFor, petNames, petSpecies } from '../game/petPlans'
import { conditions, memories } from '../game/petMemory'
import { petPortrait } from '../scene/petPortrait'
import './petJournal.css'

export function petJournal(button:HTMLButtonElement) {
  const dialog=document.createElement('dialog')
  dialog.id='pet-journal'
  dialog.setAttribute('aria-labelledby','journal-title')
  dialog.innerHTML=`
    <button class="journal-close" aria-label="关闭灵宠成长"><svg viewBox="0 0 24 24"><path d="M5 5l14 14M19 5 5 19"/></svg></button>
    <div class="journal-body">
      <section class="journal-pet">
        <p id="journal-owner"></p>
        <h2 id="journal-title"></h2>
        <div class="journal-model"><canvas aria-label="拖动旋转灵宠"></canvas></div>
        <p class="journal-gift">天生本领　预警 · 自动拾球</p>
        <button id="journal-switch"></button>
      </section>
      <section class="journal-lessons">
        <div class="journal-head"><h3>AI 战术记忆</h3><strong></strong></div>
        <div id="journal-track"></div>
        <div id="journal-list"></div>
        <p id="journal-note"></p>
      </section>
    </div>`
  document.body.append(dialog)
  const get=(selector:string)=>dialog.querySelector<HTMLElement>(selector)!
  let job:Profession='pendekar',guest=false
  let dispose:(()=>void)|undefined
  function update(kind:Profession) {
    job=kind
    const rows=memories.list(job,job)
    const total=rows.filter(row=>row.text).length
    button.dataset.pet=job
    button.querySelector('b')!.textContent=petSpecies[job]+'「'+petNames[job]+'」'
    button.querySelector('span')!.textContent='成长 '+total+'/'+rows.length+' ›'
    button.title='查看灵宠成长和已领悟的战术'
  }
  function render(){
    const kind=petFor(job,job,guest?1:0)
    const rows=memories.list(kind,job)
    const total=rows.filter(row=>row.text).length
    get('#journal-owner').textContent=getProfession(job).name+'　·　'+(guest?'同职协战':'灵宠成长')
    get('#journal-title').textContent=petSpecies[kind]+'「'+petNames[kind]+'」'
    get('#journal-switch').textContent=guest?'‹ 查看默认灵宠':'查看同职协战灵宠 ›'
    get('.journal-head strong').textContent='已掌握 '+total+' / '+rows.length
    const track=get('#journal-track')
    track.replaceChildren()
    const list=get('#journal-list')
    list.replaceChildren()
    for(const {stage,situation,text} of rows){
      const mark=document.createElement('i')
      if(text) mark.className='learned'
      track.append(mark)
      if(situation==='engage'){
        const title=document.createElement('h4')
        title.textContent=stage===1?'壹　村口夜市':'贰　雨后巷道'
        list.append(title)
      }
      const line=document.createElement('p')
      const label=document.createElement('span')
      const advice=document.createElement('b')
      label.textContent=conditions[situation]
      advice.textContent=text??'待领悟'
      if(text) line.className='learned'
      line.append(label,advice)
      list.append(line)
    }
    get('#journal-note').textContent=guest
      ? '两人选择同一职业时，队友携带这只灵宠。战术按你的职业学习。'
      : total ? '已学战术在相同战况下立即提示，离线也能使用。'
              : '出战时，灵宠会从 AI 建议中学习。遇到相同战况就能直接提醒你。'
    dispose?.()
    dispose=petPortrait(dialog.querySelector('canvas')!,kind)
  }
  button.onclick=()=>{
    guest=false
    dialog.showModal()
    render()
  }
  get('#journal-switch').onclick=()=>{guest=!guest;render()}
  get('.journal-close').onclick=()=>dialog.close()
  dialog.onclose=()=>{dispose?.();dispose=undefined}
  window.addEventListener('storage',event=>{
    if(event.key===null || event.key.startsWith('nanyang-night-hunt.pet.')) {
      update(job)
      if(dialog.open) render()
    }
  })
  return {dialog,update}
}
