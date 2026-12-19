import { INTRO } from '../scene/opening.js'

// 与三维场景共用时间轴，后台挂起时题字、音效与动作不会错位。
const cards = [
  { start: 0, end: INTRO.sword, sub:'第一关', title:'村口夜市', caption:'PASAR MALAM', side:'left' },
  { start: INTRO.landing-.05, end: INTRO.split+.34, sub:'窃能者', title:'小鬼', caption:'TOYOL', side:'right' },
]
const notes = [
  [0, 147, .68, .06], [0, 221, .86, .042], [.7, 294, .8, .03],
  [INTRO.sword, 98, .36, .05], [INTRO.slash, 1175, .28, .05], [INTRO.slash+.035, 1760, .37, .03],
  [INTRO.arrival, 220, .58, .05], [INTRO.landing, 86, .82, .14], [INTRO.landing, 130, .62, .08],
  [INTRO.split, 294, .45, .042], [INTRO.split+.16, 440, .5, .043], [INTRO.split+.32, 587, .6, .041],
]
export function prologue(root: HTMLElement, sound: () => AudioContext | undefined, skip: () => void, alley=false) {
  const scenes = alley ? [
    {...cards[0],sub:'第二关',title:'雨后巷道',caption:'LORONG HUJAN'},
    {...cards[1],sub:'潜行者',title:'油鬼仔',caption:'ORANG MINYAK'},
  ] : cards
  const screen=root.querySelector<HTMLElement>('#prologue')!
  const card=screen.querySelector<HTMLElement>('#scene-card')!
  const line=screen.querySelector<HTMLElement>('#scene-line')!
  const name=screen.querySelector<HTMLElement>('#scene-name')!
  const caption=screen.querySelector<HTMLElement>('#scene-caption')!
  const button=screen.querySelector('button')!
  button.onclick=skip
  let next=0
  const voices=new Set<OscillatorNode>()
  function score(t:number) {
    const ctx=sound()
    while(next<notes.length && notes[next][0]<=t) {
      const [,frequency,duration,amplitude]=notes[next++]
      if (!ctx || ctx.state!=='running') continue
      const tone=ctx.createOscillator(), gain=ctx.createGain(), now=ctx.currentTime
      tone.type='sine'
      tone.frequency.value=frequency
      if (frequency<135) tone.frequency.exponentialRampToValueAtTime(44,now+duration)
      gain.gain.setValueAtTime(.0001,now)
      gain.gain.exponentialRampToValueAtTime(amplitude,now+.016)
      gain.gain.exponentialRampToValueAtTime(.0001,now+duration)
      tone.connect(gain).connect(ctx.destination)
      voices.add(tone)
      tone.onended=()=>voices.delete(tone)
      tone.start()
      tone.stop(now+duration)
    }
  }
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
      score(t)
    },
    hide(){
      screen.hidden=true
      voices.forEach(voice=>voice.stop())
    },
  }
}
