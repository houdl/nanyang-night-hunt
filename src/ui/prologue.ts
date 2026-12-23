import type { GameAudio } from '../audio/gameAudio'
import type { Profession } from '../game/character'
import type { Stage } from '../game/progress'
import { INTRO } from '../scene/opening.js'

// 与三维场景共用时间轴，后台挂起时题字、音效与动作不会错位。
const cards = [
  { start: 0, end: INTRO.sword, sub:'第一关', title:'村口夜市', caption:'PASAR MALAM', side:'left' },
  { start: INTRO.landing-.05, end: INTRO.split+.34, sub:'窃能者', title:'小鬼', caption:'TOYOL', side:'right' },
]
export function prologue(root: HTMLElement, sound: GameAudio, skip: () => void, job:Profession, stage:Stage, twins=false) {
  const alley=stage===2, stilts=stage===3, lake=stage===4
  const scenes = stage===5 ? [
    {...cards[0],sub:'番外',title:'芭蕉林',caption:'KEBUN PISANG'},
    {...cards[1],sub:'逆风蕉叶',title:'芭蕉女鬼',caption:'PONTIANAK'},
  ] : stage===6 ? [
    {...cards[0],sub:'番外',title:'月下山径',caption:'DENAI BULAN'},
    {...cards[1],sub:'满月化形',title:'虎人',caption:'HARIMAU JADIAN'},
  ] : lake ? [
    {...cards[0],sub:'终章',title:'珍尼湖',caption:'TASIK CHINI'},
    {...cards[1],sub:'巨龙苏醒',title:'湖中巨龙',caption:'NAGA TASIK CHINI'},
  ] : stilts ? [
    {...cards[0],sub:'第三关',title:'高脚屋',caption:'RUMAH PANGGUNG'},
    {...cards[1],sub:'月印追魂',title:'飞头降',caption:'PENANGGAL'},
  ] : alley && twins ? [
    {...cards[0],sub:'两关联战',title:'追入雨巷',caption:'LORONG HUJAN'},
    {...cards[1],sub:'油鬼仔 · 小鬼',title:'双敌夹击',caption:'追上小鬼，击败两名首领'},
  ] : alley ? [
    {...cards[0],sub:'第二关',title:'雨后巷道',caption:'LORONG HUJAN'},
    {...cards[1],sub:'潜行者',title:'油鬼仔',caption:'ORANG MINYAK'},
  ] : twins ? [cards[0], {...cards[1],side:'center',sub:'金瞳 · 紫瞳',title:'双生小鬼'}] : cards
  const screen=root.querySelector<HTMLElement>('#prologue')!
  const card=screen.querySelector<HTMLElement>('#scene-card')!
  const line=screen.querySelector<HTMLElement>('#scene-line')!
  const name=screen.querySelector<HTMLElement>('#scene-name')!
  const caption=screen.querySelector<HTMLElement>('#scene-caption')!
  const button=screen.querySelector('button')!
  button.onclick=skip
  let next=0
  const draw = {pendekar:'guard',bomoh:'summon',ranger:'dodge',healer:'bloom'} as const
  const strike = {pendekar:'slash',bomoh:'kindle',ranger:'blowpipe',healer:'seed'} as const
  const cues: [number, () => void][] = [
    [INTRO.sword, ()=>sound.play(draw[job],-.25,.52,.89)],
    [INTRO.slash-.05, ()=>sound.play(strike[job],.1,job==='pendekar'?1.2:1)],
    [INTRO.arrival, ()=>sound.play('summon',0,.94)],
    [INTRO.landing, ()=>sound.play(lake?'splash':stilts?'ward':alley?'splash':'heavy',0,.92)],
    [INTRO.landing+.3, ()=>sound.play(stage===5?'vanish':stage===6?'rage':lake?'rage':stilts?'vanish':alley?'rage':'cackle',twins?-.43:0,.87)],
    [INTRO.split, ()=>sound.play(stage===5?'ward':stage===6?'slash':lake?'lightning':stilts?'summon':alley?'slide':twins?'cackle':'steal',twins ? .47 : 0,.71,twins?1.21:.91)],
  ]
  return {
    draw(t:number){
      screen.hidden=false
      const shot=scenes.find(s=>t>=s.start && t<s.end)
      card.hidden=!shot
      if (shot) {
        if (card.dataset.side!==shot.side) {
          card.dataset.side=shot.side
          line.textContent=shot.sub
          name.textContent=shot.title
          caption.textContent=shot.caption
        }
        const shown=Math.min(1,(t-shot.start)/.27,(shot.end-t)/.25)
        card.style.opacity=String(shown)
        card.style.transform='translateY('+12*(1-shown)+'px)'
      }
      screen.style.opacity=String(Math.min(1,(INTRO.end-t)/.56))
      while (next<cues.length && cues[next][0]<=t) cues[next++][1]()
    },
    hide(){
      screen.hidden=true
    },
  }
}
