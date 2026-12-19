// 每件乐器只合成一枚原音。音高由播放器调整，单位为相对 D3 的半音。
export const roots = { gong:-12, bronze:12, wood:12, lute:5, flute:17, drum:0, rim:0 }
export type Instrument = keyof typeof roots
const lengths = { gong:3.6, bronze:1.65, wood:.43, lute:1.6, flute:1.65, drum:.52, rim:.2 }
const tau = 2*Math.PI

// [频率比，强度，衰减时间]。敲击铜片时高频先消失，轻微失谐的两道余音缓慢拍动。
type Partial = [number,number,number]
const modes: Record<'gong'|'bronze'|'wood'|'lute',Partial[]> = {
  gong: [[1,.57,1.12],[1.47,.18,.81],[2.003,.35,.8],[2.031,.23,.91],[2.88,.11,.27],[4.13,.08,.5],[6.17,.04,.28]],
  bronze: [[1,.56,.52],[1.009,.24,.44],[2.01,.16,.25],[2.78,.1,.24],[4.18,.08,.14],[6.49,.045,.059]],
  wood: [[1,.7,.095],[2.002,.11,.044],[3.87,.23,.052],[7.43,.08,.015]],
  lute: [[1,.54,.49],[2.001,.35,.32],[3.004,.22,.26],[4.01,.073,.16],[5.024,.13,.089],[7.05,.062,.055]],
}

export function instrument(id:Instrument, rate:number):Float32Array {
  const length=lengths[id]
  const data=new Float32Array(Math.ceil(length*rate))
  const freq=146.8324*2**(roots[id]/12)
  let seed=9823, breath=0, phase=0, peak=.001
  for (let i=0; i<data.length; i++) {
    const t=i/rate
    seed=(Math.imul(seed,1664525)+1013904223)>>>0
    const noise=seed/2147483648-1
    breath+=.24*(noise-breath)
    let x=0
    if (id==='flute') {
      const vibrato=.0045*Math.sin(tau*5.2*t)*Math.min(1,t*2.4)
      phase+=tau*freq/rate*(1+vibrato-.029*Math.exp(-t*29)+.004*breath)
      const air=(.082+.21*Math.exp(-24*t))*breath+.008*noise
      x=(.7*Math.sin(phase)+.16*Math.sin(2*phase)+.075*Math.sin(3*phase)+air)
        * Math.min(1,t/.085,(length-t)/.43) * (.87+.09*Math.sin(t*13))
    } else if (id==='drum'||id==='rim') {
      const rim=id==='rim'
      const f=rim?241:89
      const angle=tau*f*(t+.013*(1-Math.exp(-t*51)))
      x=(.8*Math.sin(angle)+.32*Math.sin(1.53*angle)+.12*Math.sin(2.16*angle))*Math.exp(-t*(rim?25:10))
        +(rim ? .44 : .27)*breath*Math.exp(-t*66)
    } else {
      const angle=tau*freq*(t+.00026*(1-Math.exp(-t*42)))
      for (const [ratio,level,decay] of modes[id]) x+=level*Math.sin(angle*ratio)*Math.exp(-t/decay)
      x+=breath*(id==='lute' ? .14 : .23)*Math.exp(-t*115)
    }
    const attack=id==='gong' ? .018 : id==='bronze' ? .005 : .0018
    data[i]=x*Math.min(1,t/attack,(data.length-1-i)/(rate*.036))
    peak=Math.max(peak,Math.abs(data[i]))
  }
  for (let i=0; i<data.length; i++) data[i]*=.82/peak
  return data
}
