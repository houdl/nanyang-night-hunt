import { getProfession, type Profession } from '../game/character'
import { PET_COOLDOWN, petMoves, petSkills, type PetMove } from '../game/petSkills'
import { petReport } from '../game/petExperience'
import { petFor, petNames, petSpecies } from '../game/petPlans'
import { conditions, memories } from '../game/petMemory'
import './petJournal.css'

const icons:Record<PetMove,string>={
  claw:'M3 22Q7 11 15 6L5 22ZM7 28Q12 14 24 3L10 28ZM16 27Q21 15 29 10L19 27Z',
  pounce:'M6 12 4 4l9 4h6l9-4-2 8v9l-10 7-10-7ZM16 8v5M6 12l6 5H9m17-5-6 5h3m-10 4h6l-3 3Z',
  roar:'M3 13h4l9-7v20l-9-7H3ZM20 11q5 5 0 10m4-15q9 10 0 20',
  crescent:'M21 3A13 13 0 1 0 29 21 12 12 0 0 1 21 3ZM23 8l1.5 3.5L28 13l-3.5 1.5L23 18l-1.5-3.5L18 13l3.5-1.5Z',
  dust:'M13 3q1 7 8 9-7 2-8 9-1-7-8-9 7-2 8-9ZM23 16l2 4 4 2-4 2-2 4-2-4-4-2 4-2ZM4 25h6m-3-3v6m17-23h4m-2-2v4',
  eclipse:'M5 19a12 12 0 1 0 22-6M6 22A12 12 0 0 1 26 10M3 27l8-10 3 1 6-8 2 1 7-7M9 7l4 4m6 10 4 4',
  dive:'m4 3 24 13-8 2 3 11L4 12l8 1ZM4 19l8 7M3 24l4 4',
  feathers:'m16 26 4-15-4-8-4 8Zm-5 2-1-12-7-6 1 9Zm10 0 1-12 7-6-1 9Z',
  gale:'M3 12h19a4 4 0 1 0-4-4M6 16h20a3 3 0 1 1-3 3M4 20h11a4 4 0 1 1-4 4',
  ram:'m10 4 18 12-18 12 6-12ZM3 8l6 8-6 8M3 16h3',
  stomp:'M16 3v14m-6-6 6 6 6-6M6 9l2 4m18-4-2 4M9 17q-14 4 0 8 7 2 14 0 14-4 0-8m-11 4h8',
  thorns:'M4 28 16 4v12h4ZM17 28l4-9 5-2-1-3 4-6-1 13ZM4 16l4-9v6Z',
}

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
        <p class="journal-gift">协同攻击 · 预警 · 自动拾球</p>
        <button id="journal-switch"></button>
      </section>
      <section class="journal-lessons">
        <div class="journal-head" role="tablist" aria-label="灵宠成长">
          <button role="tab" id="moves-tab" aria-controls="journal-attacks">出击招式</button>
          <button role="tab" id="lessons-tab" aria-controls="journal-tactics">AI 战术记忆 <strong></strong></button>
        </div>
        <div class="journal-pages">
          <section id="journal-attacks" role="tabpanel" aria-labelledby="moves-tab">
            <p class="journal-trigger">持续命中首领，灵宠会自动轮换出招。冷却 ${PET_COOLDOWN} 秒，不耗能，优先拾球。</p>
            <div id="journal-moves"></div>
            <p class="journal-note">每次出击命中获得 1 点经验，多段命中只计一次。AI 和经验可调整出招顺序。你的灵宠经验保存在此浏览器。</p>
          </section>
          <section id="journal-tactics" role="tabpanel" aria-labelledby="lessons-tab">
            <div id="journal-track"></div>
            <div id="journal-list"></div>
            <p class="journal-note" id="journal-note"></p>
          </section>
        </div>
      </section>
    </div>`
  document.body.append(dialog)
  const get=(selector:string)=>dialog.querySelector<HTMLElement>(selector)!
  let job:Profession='pendekar',guest=false
  let portraitKind:Profession|undefined
  let dispose:(()=>void)|undefined
  const tabs=[...dialog.querySelectorAll<HTMLButtonElement>('[role=tab]')]
  function selectPage(index:number) {
    tabs.forEach((tab,i)=>{
      const current=i===index
      tab.setAttribute('aria-selected',String(current))
      tab.tabIndex=current ? 0 : -1
      const panel=get('#'+tab.getAttribute('aria-controls'))
      panel.setAttribute('aria-hidden',String(!current))
      panel.tabIndex=tab.tabIndex
    })
  }
  tabs.forEach((tab,i)=>{
    tab.onclick=()=>selectPage(i)
    tab.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return
      e.preventDefault()
      const next=e.key==='Home'?0:e.key==='End'?1:1-i
      selectPage(next)
      tabs[next].focus()
    }
  })
  function update(kind:Profession) {
    job=kind
    const rows=memories.list(job,job)
    const total=rows.filter(row=>row.text).length
    const report=petReport(job,job)
    const xp=petMoves[job].reduce((sum,move)=>sum+report[move].hits,0)
    button.dataset.pet=job
    button.querySelector('b')!.textContent=petSpecies[job]+'「'+petNames[job]+'」'
    button.querySelector('span')!.textContent='经验 '+xp+' · 战术 '+total+'/'+rows.length+' ›'
    button.title='查看灵宠成长、出击招式与战术记忆'
  }
  function renderMoves(kind:Profession) {
    const report=petReport(kind,job)
    const list=get('#journal-moves')
    list.replaceChildren()
    for(const move of petMoves[kind]) {
      const skill=petSkills[move]
      const {hits,casts,agent}=report[move]
      const row=document.createElement('article')
      const damage=skill.damage.length>1 ? skill.damage[0]+' × '+skill.damage.length : skill.damage[0]
      const type=skill.kind==='area'?'范围':skill.kind==='contact'?'近战':'远程'
      row.innerHTML=`<svg viewBox="0 0 32 32" aria-hidden="true"><path d="${icons[move]}"/></svg>
        <h3>${skill.name}<span>${type}　基础伤害 ${damage}</span></h3>
        <p>${skill.description}</p>
        <div><b>经验 ${hits}</b><span>出击 ${casts} 次</span><span>AI 指挥 ${agent} 次</span></div>`
      list.append(row)
    }
  }
  function render(){
    const kind=petFor(job,job,guest?1:0)
    const rows=memories.list(kind,job)
    const total=rows.filter(row=>row.text).length
    get('#journal-owner').textContent=getProfession(job).name+'　·　'+(guest?'历史记录':'灵宠成长')
    get('#journal-title').textContent=petSpecies[kind]+'「'+petNames[kind]+'」'
    // 曾同职协战的玩家仍可查阅旧记录，当前 AI 队友始终使用互补职业。
    const alternate=petFor(job,job,1)
    const toggle=get('#journal-switch')
    toggle.hidden=!guest && !memories.list(alternate,job).some(row=>row.text) &&
      !Object.values(petReport(alternate,job)).some(row=>row.casts)
    toggle.textContent=guest?'‹ 查看当前灵宠':'查看旧灵宠记录 ›'
    get('.journal-head strong').textContent=total+'/'+rows.length
    renderMoves(kind)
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
        title.textContent=stage===1?'壹　村口夜市':stage===2?'贰　雨后巷道':stage===3?'叁　高脚屋':'肆　珍尼湖'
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
      ? '这是该职业过去的协战记录，当前灵宠单独记录经验和战术。'
      : total ? '已学战术在相同战况下立即提示，离线也能使用。'
              : '出战时，灵宠会从 AI 建议中学习。遇到相同战况就能直接提醒你。'
    if(portraitKind!==kind){
      dispose?.()
      dispose=undefined
      portraitKind=kind
      void import('../scene/petPortrait.js').then(({petPortrait})=>{
        if(dialog.open && portraitKind===kind && !dispose)dispose=petPortrait(dialog.querySelector('canvas')!,kind)
      }).catch(error=>{console.error(error)})
    }
  }
  button.onclick=()=>{
    guest=false
    selectPage(0)
    dialog.showModal()
    dialog.scrollTop=0
    render()
  }
  get('#journal-switch').onclick=()=>{guest=!guest;render()}
  get('.journal-close').onclick=()=>dialog.close()
  dialog.onclose=()=>{dispose?.();dispose=undefined;portraitKind=undefined}
  window.addEventListener('storage',event=>{
    if(event.key===null || event.key.startsWith('nanyang-night-hunt.pet.')) {
      update(job)
      if(dialog.open) render()
    }
  })
  return {dialog,update}
}
