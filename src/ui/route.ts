import { chart } from '../scene/chart.js'
import { KITS, companionFor } from '../game/combat'
import { getProfession, type Character } from '../game/character'
import { guide } from './skills'
import { cleared, readBest, type Stage } from '../game/progress'
import './route.css'

const route = [
  ['壹','村口夜市','小鬼','Toyol','独行 · 可双人协战','单人迎战一只小鬼，双人迎战金瞳与紫瞳。'],
  ['贰','雨后巷道','油鬼仔','Orang Minyak','双人 · 可带 AI 伙伴',''],
  ['叁','高脚屋','飞头降','Penanggal','四人讨伐','循着水面的月印点亮灯架，截断飞头降的追击。'],
  ['肆','芭蕉林','芭蕉女鬼','Pontianak','四人讨伐','循花瓣与蕉叶的摇动找到真身，打断她的吟唱。'],
  ['伍','月下山径','虎人','Harimau Jadian','六人讨伐','避开连续扑击，引虎人撞向山路旁的石柱。'],
  ['陆','珍尼湖','珍尼湖巨龙','Naga Tasik Chini','八人团本','登上发光石台避开湖浪，合力击碎巨龙的护体鳞片。'],
]

export function setupRoute(character:Character, launch:(id:Stage,pursuit?:boolean)=>void, invite:(id:Stage)=>void) {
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
      <h3 id="map-enemy"></h3><p id="map-brief"></p>
      <p id="map-team"></p>
      <div class="map-record"><p id="map-status"></p>
        <button id="map-single" title="只挑战夜市，记录个人最佳用时。小鬼不会求援或逃往雨巷。">单关计时</button>
      </div>
      <button class="primary" id="map-start"></button>
      <button id="map-invite">双人协战　<kbd>T</kbd></button>
    </section>
  </div><p class="map-guide"><kbd>←</kbd> <kbd>→</kbd> 切换关卡　　 <kbd>Enter</kbd> 出发</p>`
  dialog.querySelector('img')!.src=camp.querySelector<HTMLImageElement>('.brand img')!.src
  document.body.append(dialog)
  const get=(id:string)=>dialog.querySelector<HTMLElement>('#'+id)!
  const islands=get('islands'), start=get('map-start'), coop=get('map-invite'), single=get('map-single')
  let index=1, view:ReturnType<typeof chart>|undefined
  const pins=route.map(([num,name],i)=>{
    const pin=document.createElement('button')
    pin.innerHTML='<span>'+num+'</span><strong>'+name+'</strong>'
    pin.onclick=()=>select(i)
    islands.append(pin)
    return pin
  })
  function select(i:number) {
    index=i
    view?.select(i)
    const [,name,boss,english,slots,brief]=route[i]
    const stage=i===1?2:1
    const practice=i===1 && !cleared(1)
    pins.forEach((pin,k)=>{
      pin.setAttribute('aria-pressed',String(i===k))
      pin.classList.toggle('future',k>=2)
      pin.classList.toggle('passed',k<2 && cleared(k===0?1:2))
    })
    get('map-meta').textContent='第'+'一二三四五六'[i]+'关　 /　'+slots
    get('map-name').textContent=name
    get('map-enemy').innerHTML=boss+' <em>'+english+'</em>'
    const job=character.profession
    const tips=guide(job,KITS[job],matchMedia('(pointer:coarse)').matches)
    get('map-brief').textContent=i===0 ? brief+tips.opening+'。联战中小鬼可召来油鬼仔，残血时可逃往雨巷。' :
      i===1 ? '靠近金色绳索，'+tips.sand+'。引油鬼仔滑过巷心，等它跌倒后，'+tips.pressure+'。' : brief
    get('map-team').hidden=i>=2
    get('map-team').textContent=getProfession(job).name+(i===1?'　＋　AI '+getProfession(companionFor(job)).name:'　·　独行')
    const best=readBest(stage)
    get('map-status').textContent=i>=2?'尚未开放':practice?'首关通关后解锁战绩，现可演练':
      best?'已通关　·　个人最佳 '+best.toFixed(1)+' 秒':cleared(stage)?'已通关':'已开放'
    start.hidden=coop.hidden=i>=2
    single.hidden=i!==0
    start.textContent=stage===1?'单人联战':practice?'携 AI 伙伴演练':'携 AI 伙伴出发'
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
    try { view=chart(canvas,pins) }
    catch (error) { console.error(error); canvas.remove() }
    select(1)
    start.focus({preventScroll:true})
  }
  trigger.onclick=show
  get('map-close').onclick=close
  dialog.oncancel=e=>{ e.preventDefault(); close() }
  start.onclick=()=>{if(index<2){close(); launch(index===1?2:1)}}
  single.onclick=()=>{if(index===0){close(); launch(1,false)}}
  coop.onclick=()=>{if(index<2){close(); invite(index===1?2:1)}}
  dialog.onkeydown=e=>{
    if(e.altKey||e.metaKey||e.ctrlKey||e.isComposing)return
    if(['ArrowLeft','ArrowRight'].includes(e.code)){
      e.preventDefault()
      select((index+(e.code==='ArrowLeft'?-1:1)+route.length)%route.length)
      pins[index].focus({preventScroll:true})
    } else if(!e.repeat && e.code==='KeyT'){
      e.preventDefault()
      coop.click()
    } else if(!e.repeat && (e.code==='Enter'||e.code==='NumpadEnter') && pins[index]===document.activeElement){
      e.preventDefault()
      start.click()
    }
  }
  return {show,trigger}
}
