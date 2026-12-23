import type { chart } from '../scene/chart.js'
import { mainRoute, nightRoute as route } from '../game/nightRoute'
import { KITS } from '../game/rules'
import { warmHunt } from './expedition'
import { getProfession, type Character } from '../game/character'
import { guide } from './skills'
import { aidBrief } from './aidBrief'
import { cleared, previousStage, readBest, type Stage } from '../game/progress'
import './route.css'

export function setupRoute(character:Character, choose:(stage:Stage,pursuit:boolean,depart:()=>void)=>void) {
  const camp=document.querySelector('main')!
  const trigger=document.querySelector<HTMLButtonElement>('#map-open')!
  const dialog=document.createElement('dialog')
  dialog.id='route'
  dialog.setAttribute('aria-label','夜狩地图')
  dialog.innerHTML=`<div class="route-top">
    <div><img alt=""><h2>夜狩地图<small>NANYANG NIGHT HUNT</small></h2></div>
    <button id="map-close">返回营地　<kbd>Esc</kbd></button>
  </div>
  <div class="map-layout">
    <div id="islands" aria-label="选择关卡"></div>
    <section id="stage-info" aria-live="polite">
      <p id="map-meta"></p><h2 id="map-name"></h2>
      <div class="map-band"><i></i></div>
      <h3 id="map-enemy"></h3><p id="map-brief"><span></span><span id="map-aid"></span></p>
      <p id="map-team"></p>
      <div class="map-record"><p id="map-status"></p>
        <button id="map-single" title="只挑战夜市，记录个人最佳用时。小鬼不会求援或逃往雨巷。">单关计时</button>
      </div>
      <button class="primary" id="map-start" aria-haspopup="dialog" aria-controls="sortie"></button>
    </section>
  </div><p class="map-guide"><kbd>←</kbd> <kbd>→</kbd> 切换关卡<span id="map-depart-hint">　　 <kbd>Enter</kbd> 出发</span></p>`
  dialog.querySelector('img')!.src=camp.querySelector<HTMLImageElement>('.brand img')!.src
  document.body.append(dialog)
  const get=(id:string)=>dialog.querySelector<HTMLElement>('#'+id)!
  const islands=get('islands'), start=get('map-start'), single=get('map-single')
  let index=1, view:ReturnType<typeof chart>|undefined
  const pins=route.map(({name,island:[x,z]},i)=>{
    const pin=document.createElement('button')
    // 3D 海图还在下载时，保留可点击的岛屿和按键导航。
    pin.style.left=(50+x*6.25)+'%'
    pin.style.top=(50+z*8)+'%'
    const extra=i>=mainRoute.length
    pin.classList.toggle('extra',extra)
    pin.innerHTML='<span>'+(extra?'番外':'壹贰叁肆'[i])+'</span><strong>'+name+'</strong>'
    pin.onclick=()=>select(i)
    islands.append(pin)
    return pin
  })
  function select(i:number) {
    index=i
    view?.select(i)
    const {stage,name,boss,english,slots,brief}=route[i]
    pins.forEach((pin,k)=>{
      const id=route[k].stage
      pin.setAttribute('aria-pressed',String(i===k))
      pin.classList.toggle('passed',cleared(id))
    })
    const chapter=i<mainRoute.length?'第'+'一二三四'[i]+'关':'番外'
    get('map-meta').textContent=chapter+'　 /　'+slots
    get('map-name').textContent=name
    get('map-enemy').innerHTML=boss+' <em>'+english+'</em>'
    single.hidden=stage!==1
    const gate=previousStage(stage)
    const practice=gate!==undefined && !cleared(gate)
    const job=character.profession
    const touch=matchMedia('(pointer:coarse)').matches
    const tips=guide(job,KITS[job],touch)
    const instructions={
      1:tips.opening+'。联战中小鬼可召来油鬼仔，残血时可逃往雨巷。',
      2:tips.sand+'。引油鬼仔滑过巷心，等它跌倒后，'+tips.pressure+'。',
      3:(touch?'点按灯架':'按 F 点灯')+'。普攻斩断血丝，背对飞头避开凝视，合体后进攻。',
      4:'巨龙剩一成血时进入最终狂暴，可继续攻击或'+(touch?'点按合击。':'按 F 合击。'),
      5:'靠近真身'+tips.hold+'打断吟唱，在她身旁集合避开爆发。',
      6:'前两扑'+(touch?'侧闪避开':'按空格侧闪')+'，第三扑引向石柱。趁虎人失衡，'+tips.hold+'。',
    }
    get('map-brief').firstElementChild!.textContent=brief+instructions[stage]
    get('map-aid').textContent=stage===2 || stage===3 ? aidBrief(stage) : ''
    get('map-team').textContent='当前职业　·　'+getProfession(job).name
    const solo=readBest(stage,'solo'), ai=readBest(stage,'ai')
    const times=[solo && '独行 '+solo.toFixed(1)+' 秒',ai && '携 AI '+ai.toFixed(1)+' 秒'].filter(Boolean)
    get('map-status').textContent=practice?['','首关','第二关','第三关'][gate]+'通关后解锁战绩，现可演练':
      times.length?'最佳　'+times.join('　'):cleared(stage)?'已通关':'已开放'
    start.textContent=stage===1?'两关联战':practice?'选择出战方式 · 演练':'选择出战方式'
  }
  function close() {
    view?.dispose()
    view=undefined
    islands.querySelector('canvas')?.remove()
    dialog.close()
    camp.hidden=false
    trigger.focus({preventScroll:true})
  }
  function show(){
    if(dialog.open) return
    camp.hidden=true
    dialog.showModal()
    const canvas=document.createElement('canvas')
    islands.prepend(canvas)
    void import('../scene/chart.js').then(({chart})=>{
      if(!canvas.isConnected || !dialog.open)return
      view=chart(canvas,pins)
      view.select(index)
    }).catch(error=>{console.error(error);canvas.remove()})
    select(1)
    start.focus({preventScroll:true})
  }
  start.onpointerenter=()=>warmHunt(route[index].stage)
  trigger.onclick=show
  get('map-close').onclick=close
  dialog.oncancel=e=>{ e.preventDefault(); close() }
  start.onclick=()=>choose(route[index].stage,route[index].stage===1,close)
  single.onclick=()=>{if(route[index].stage===1)choose(1,false,close)}
  dialog.onkeydown=e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return
    if(['ArrowLeft','ArrowRight'].includes(e.code)){
      e.preventDefault()
      select((index+(e.code==='ArrowLeft'?-1:1)+route.length)%route.length)
      pins[index].focus({preventScroll:true})
    } else if(!e.repeat && (e.code==='Enter'||e.code==='NumpadEnter') && pins[index]===document.activeElement){
      e.preventDefault()
      start.click()
    }
  }
  return {show,trigger}
}
