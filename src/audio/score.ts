import type { Instrument } from './instruments'
export type Place = 'camp' | 'market' | 'alley' | 'stilts' | 'lake' | 'grove' | 'ridge'
export type Section = 'intro' | 'ready' | 'battle' | 'rage' | 'won' | 'lost'
export type Note = (id:Instrument, pitch:number, level:number, pan?:number, delay?:number, length?:number)=>void

// 八小节一段，八分音符一步。拨弦和铜片琴左右应答，笛声只在长句处进入。
const camp = [
  [0,7,12,19], [0,7,15,12], [-2,5,10,17], [-2,5,12,10],
  [-5,3,7,15], [3,10,15,19], [5,12,17,22], [0,7,12,19],
]
const flute = new Map([
  [2,[19,1.12]], [5,[17,.48]], [7,[15,1.32]], [11,[12,.85]],
  [21,[10,.48]], [22,[12,1.28]], [25,[17,.86]], [28,[15,.68]], [30,[12,.76]],
  [36,[15,.65]], [38,[17,.62]], [40,[19,1.26]], [44,[22,.86]],
  [48,[24,1]], [51,[22,.54]], [53,[19,.9]], [56,[12,1.45]],
])
const market = [[0,7,12,15],[0,7,12,19],[-2,5,10,17],[5,10,17,12]]
const lake = [[0,7,12,19],[-5,2,10,17],[3,10,15,22],[-2,5,12,17]]
const stilts = [[0,7,14,19],[-5,2,10,15],[-2,5,12,17],[-7,0,7,14]]
const grove = [[0,7,12,15],[-5,2,10,14],[-2,5,10,17],[-7,0,7,14]]
const ridge = [[0,7,12,19],[3,10,15,22],[-2,5,10,17],[0,7,15,19]]
const alley = [[0,7,15,12],[-5,3,7,10],[5,12,10,17],[-2,5,10,7]]

const scores={market,alley,stilts,lake,grove,ridge}
const tempo={lake:114,market:108,stilts:100,alley:94,grove:88,ridge:118}

export function stepSeconds(place:Place, section:Section) {
  const bpm=place==='camp'?72:section==='ready'?78:
    tempo[place]
  return 30/(bpm+(section==='rage'?22:0))
}

export function score(place:Place, section:Section, step:number, note:Note) {
  const at=step%64, bar=Math.floor(at/8), beat=at%8
  if (section==='intro' || section==='won' || section==='lost') return
  if (place==='camp') {
    const [bass,mid,upper,reply]=camp[bar]
    if (at===0 || at===32) note('gong',bass-12,.105,.05)
    if (beat===0) note('lute',bass,.205,-.32)
    if (beat===2 || beat===6) note('lute',mid,beat===2 ? .122 : .096,-.18,.018)
    if (beat===3) note('lute',upper,.143,-.35,.023)
    if (beat===5 && bar%2===0) note('wood',reply,.093,.42,.01)
    if (beat===7 && bar%2===1) note('bronze',upper,.078,.41,.016)
    const phrase=flute.get(at)
    if (phrase) note('flute',phrase[0],.086,.19,.027,phrase[1])
    return
  }

  const wet=place==='alley', rage=section==='rage'
  const [bass,mid,upper,reply]=scores[place][bar%4]
  if (section==='ready') {
    if (beat===0) note('lute',bass,.15,-.25)
    if (beat===3) note('lute',mid,.1,-.14)
    if (beat===5 && bar%2===0) note('bronze',upper,.078,.32)
    return
  }
  if (place==='grove') {
    if (beat===0) note('lute',bass,.21,-.26)
    if (beat===2 || beat===5) note('wood',beat===2?upper:mid,.105,beat===2?.44:-.44)
    if (bar%2===0 && beat===1) note('flute',reply,.098,.12,.02,1.52)
    if (beat===6 || (rage && beat===3)) note('bronze',upper,.083,-.25)
    if (beat===4 || (rage && beat===0)) note('drum',-4,.21,0)
    return
  }
  if (place==='ridge') {
    if (at%16===0) note('gong',bass-12,.14,.07)
    if (beat===0 || beat===3 || beat===5) note('drum',beat===5?-6:1,beat===5?.32:.23,-.18)
    if (beat===1 || beat===4 || beat===7) note('lute',beat===7?upper:mid,.143,.21)
    if (beat===6 || (rage && beat%2)) note('rim',1,.146,.32,.02)
    if (bar%2===1 && beat===0) note('bronze',reply,.12,-.34)
    return
  }
  if (place==='lake') {
    // 湖面大鼓压住强拍，铜片琴在两岸应答。留出空拍给破水和碎岸声。
    if (at%16===0) note('gong',bass-12,.17,0)
    if (beat===0 || beat===3 || beat===6 || (rage && beat===7)) note('drum',beat===0?-4:1,beat===0?.32:.205,-.08)
    if (beat===2 || beat===5) note('lute',beat===2?mid:upper,.145,-.35)
    if (beat===4 || (rage && beat===1)) note('rim',1,.14,.25)
    if (beat===7 || (bar%2===0 && beat===1)) note('bronze',beat===1?upper:reply,.10,beat===1?-.4:.4,.018)
    if (bar%2===1 && beat===0) note('flute',reply,.089,.12,.02,1.22)
    return
  }
  if (place==='stilts') {
    // 栈桥下的低鼓与水面两侧的琴音交替，给月印和点灯留出空拍。
    if (at%32===0) note('gong',bass-12,.14,.07)
    if (beat===0 || beat===5 || (rage && beat===3)) note('drum',beat===0?-3:0,.25,-.1)
    if (beat===2 || beat===6) note('lute',beat===2?mid:upper,.14,-.38)
    if (beat===4 || (rage && beat===7)) note('wood',reply,.095,.44,.02)
    if (bar%2===0 && beat===7) note('bronze',upper,.112,.24)
    if (bar%2===1 && beat===1) note('flute',reply,.078,.17,.01,1.3)
    return
  }
  if (at%32===0) note('gong',bass-12,.165,-.17)
  if (beat===0) note('lute',bass,.17,-.25)
  if (beat===3 || beat===6) note('lute',beat===3?mid:upper,.115,-.26,.012)
  if (beat===(wet?5:2) && bar%2===0) note('bronze',reply,.09,.36)

  // 雨巷留出半拍给水声；夜市用木击切分。狂暴时加密鼓花。
  if (beat===0 || beat===(wet?5:3) || (rage && beat===6)) {
    note('drum',beat===0?-2:2,beat===0 ? .31 : .225,-.07)
  }
  if (beat===4 || (beat===7 && bar%2===1)) note('rim',wet?-3:1,.17,.26,.012)
  if (beat===1 || beat===5 || (rage && beat%2)) {
    note('wood',beat===1?upper:reply,wet ? .064 : .103,.37,.022)
  }
  if (bar%2===1 && beat===6) note('bronze',upper,.105,-.23,.008)
  if (at===6 || at===38) note('flute',wet?15:19,.071,.13,.02,.62)
  if (at===8 || at===40) note('flute',wet?12:22,.067,.11,.03,.95)
  if (at===22 || at===54) note('flute',wet?10:15,.066,.13,.02,.94)
  if (rage && beat===7) note('rim',4,.104,-.3,.105)
}

// 结算只奏一次，最后一声锣自然衰减。
export function cadence(won:boolean, note:Note) {
  if (!won) {
    note('gong',-14,.225)
    note('lute',10,.147,-.2,.12)
    note('lute',7,.14,.12,.48)
    note('flute',12,.084,.22,.81,1.2)
    return
  }
  note('drum',-1,.23,0,.07)
  note('rim',2,.13,.16,.28)
  for (const [i,pitch] of [7,12,15,19,22,24].entries()) {
    note('bronze',pitch,.148,-.36+i*.14,.1+i*.145)
  }
  note('gong',-12,.235,0,.82)
  note('lute',0,.25,-.17,.84)
  note('lute',7,.18,.23,.88)
  note('flute',19,.1,.16,.91,1.37)
  note('bronze',12,.112,-.21,1.36)
  note('lute',12,.184,-.24,1.58)
  note('bronze',24,.114,.21,1.69)
}
