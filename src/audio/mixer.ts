import { ambience, type Ambience } from './ambience.ts'
import { foley, type Effect } from './foley.ts'
import { instrument, roots, type Instrument } from './instruments.ts'
import { cadence, score, stepSeconds, type Note, type Place, type Section } from './score.ts'

const rate=24000
type Sample = Ambience | Effect | Instrument
const beds:Record<Place,Ambience> = {camp:'shore',market:'breeze',alley:'rain',stilts:'shore',lake:'shore',grove:'breeze',ridge:'breeze'}
const nature = new Set<Sample>([...Object.values(beds),'cricket','drip','thunder'])
const levels:Record<Effect,number> = {
  slash:.185, dash:.28, dodge:.185, hit:.36, heavy:.448, hurt:.29, guard:.375, break:.345,
  critical:.402, fracture:.365,
  steal:.207, pickup:.16, summon:.36, cackle:.155, slide:.226, sand:.237, slip:.42,
  warning:.176, rage:.22, splash:.23,
  kindle:.166, blowpipe:.137, seed:.153, vines:.216, lightning:.355, bloom:.16, ward:.203,
  vanish:.167, blink:.314, block:.184, burst:.328,
  thread:.208, leech:.31, gaze:.16, night:.26, walker:.295, wisps:.178, ritual:.22,
}

// 短促的双声道混响。左右侧有不同的早期反射，音尾衰减后留出脚步与格挡的空间。
function reflections(ctx:BaseAudioContext) {
  const room=ctx.createConvolver()
  const ir=ctx.createBuffer(2,Math.ceil(ctx.sampleRate*.85),ctx.sampleRate)
  for (let ch=0;ch<2;ch++) {
    const x=ir.getChannelData(ch)
    let seed=ch+13, low=0
    for (let i=Math.floor(ctx.sampleRate*(.022+ch*.008));i<x.length;i++) {
      seed=Math.imul(seed,1664525)+1013904223|0
      low+=.38*(seed/2147483648-low)
      x[i]=low*Math.exp(-7.7*i/ctx.sampleRate)*.053*Math.sqrt(48000/ctx.sampleRate)
    }
    x[Math.floor(ctx.sampleRate*(.062+.019*ch))]=.47
    x[Math.floor(ctx.sampleRate*(.124-.012*ch))]=.26
  }
  room.normalize=false
  room.buffer=ir
  return room
}

export function createMixer(ctx:BaseAudioContext) {
  const master=ctx.createGain(), music=ctx.createGain(), fx=ctx.createGain(), air=ctx.createGain()
  const limiter=ctx.createDynamicsCompressor()
  limiter.threshold.value=-11
  limiter.knee.value=9
  limiter.ratio.value=6
  limiter.attack.value=.003
  limiter.release.value=.21
  limiter.connect(master).connect(ctx.destination)
  const room=reflections(ctx)
  room.connect(limiter)
  for (const [bus,amount] of [[music,.32],[fx,.144],[air,.07]] as const) {
    const send=ctx.createGain()
    send.gain.value=amount
    bus.connect(limiter)
    bus.connect(send).connect(room)
  }
  master.gain.value=0
  const cache=new Map<Sample,AudioBuffer>()
  // 每次调度至多预热一种音色，避免第一波连招时临时合成多段音频。
  const pending:Sample[]=['drum','rim','wood','bronze','flute', ...Object.keys(levels) as Effect[]]
  function warm() {
    const id=pending.shift()
    if (id) buffer(id)
  }
  function buffer(id:Sample) {
    let audio=cache.get(id)
    if (!audio) {
      const pcm=id in roots ? instrument(id as Instrument,rate) :
        nature.has(id) ? ambience(id as Ambience,rate) : foley(id as Effect,rate)
      audio=ctx.createBuffer(1,pcm.length,rate)
      audio.getChannelData(0).set(pcm)
      cache.set(id,audio)
    }
    return audio
  }

  const voices=new Set<{source:AudioBufferSourceNode, gain:GainNode, bus:GainNode}>()
  function play(id:Sample, bus:GainNode, at:number, level:number, pan=0, speed=1, hold?:number, loop=false) {
    const source=ctx.createBufferSource(), gain=ctx.createGain(), stereo=ctx.createStereoPanner()
    source.buffer=buffer(id)
    source.playbackRate.value=speed
    source.loop=loop
    stereo.pan.value=Math.min(1,Math.max(-1,pan))
    gain.gain.value=level
    if (loop) {
      gain.gain.setValueAtTime(0,at)
      gain.gain.linearRampToValueAtTime(level,at+.54)
    } else if (hold) {
      gain.gain.setValueAtTime(level,at+hold*.74)
      gain.gain.linearRampToValueAtTime(0,at+hold)
    }
    source.connect(gain).connect(stereo).connect(bus)
    const voice={source,gain,bus}
    voices.add(voice)
    source.onended=()=>{
      voices.delete(voice)
      source.disconnect()
      gain.disconnect()
      stereo.disconnect()
    }
    source.start(at,loop && pan>0 ? source.buffer.duration*.43 : 0)
    if (hold) source.stop(at+hold)
  }
  function fade(bus:GainNode, at:number) {
    for (const v of voices) {
      if (v.bus!==bus) continue
      v.gain.gain.cancelScheduledValues(at)
      v.gain.gain.setTargetAtTime(0,at,.018)
      v.source.stop(at+.09)
      voices.delete(v)
    }
  }
  function player(at:number):Note {
    return (id,key,level,pan,delay=0,hold) => play(id,music,at+delay,level,pan,2**((key-roots[id])/12),hold)
  }

  let place:Place|undefined, section:Section='ready'
  let step=0, due=0
  const last=new Map<Effect,number>()
  let variation=0
  // 两人同帧命中只保留一个主瞬态，避免相同波形相加产生突兀的音量翻倍。
  function effect(id:Effect, pan=0, level=1, pitch=1, at=ctx.currentTime) {
    const gap=id==='warning' || id==='rage' || id==='cackle' ? .28 : .054
    if (at-(last.get(id) ?? -1)<gap) return
    last.set(id,at)
    const speed=pitch*[1,.966,1.037,.985,1.018][variation++ % 5]
    play(id,fx,at,levels[id]*level,pan,speed)
    if (['break','guard','warning','slip','heavy','critical','fracture','rage','lightning'].includes(id)) {
      music.gain.cancelScheduledValues(at)
      music.gain.setTargetAtTime(.55,at,.018)
      music.gain.setTargetAtTime(1,at+.145,.14)
    }
  }

  function scene(next:Place, part:Section, at=ctx.currentTime) {
    if (place===next && section===part) return
    const resuming=place===undefined && section===part
    const change=place!==next
    if (change) {
      fade(air,at)
      const id=beds[next]
      const level=next==='market' ? .065 : next==='alley' ? .103 : .082
      play(id,air,at,level,-.78,.98,undefined,true)
      play(id,air,at,level,.78,1.034,undefined,true)
    }
    if (change || part==='intro' || part==='ready') {
      fade(fx,at)
      last.clear()
    }
    if (part!=='rage' || change) {
      fade(music,at)
      due=at+.04
      step=0
    }
    place=next
    section=part
    if (resuming) return
    if (part==='won' || part==='lost') cadence(part==='won',player(at+.08))
    if (part==='intro') {
      const note=player(at)
      note('gong',-12,.215)
      note('lute',0,.16,-.28,.12)
      note('lute',7,.132,-.18,.51)
      note('bronze',next==='alley'?15:19,.094,.28,.94)
    }
  }

  // 用音频时钟提前排入短片段。卡顿后跳过过期的拍子，不集中补奏。
  function schedule(until:number) {
    if (!place || section==='intro' || section==='won' || section==='lost') return
    const spacing=stepSeconds(place,section)
    if (due<ctx.currentTime-.06) due=ctx.currentTime+.012
    while (due<until) {
      score(place,section,step,player(due))
      const beat=step%64
      if (place==='alley') {
        if (beat===1 || beat===26 || beat===43) play('drip',air,due,.058,beat===26?-.65:.55,beat===1?1:.87)
        if (beat===12) play('thunder',air,due,.134,-.28)
      } else if (beat===4 || beat===29 || beat===49) {
        play('cricket',air,due,place==='camp' ? .022 : .012,beat===29?-.63:.69,beat===4 ? .9 : 1.02)
      }
      due+=spacing
      step++
    }
  }
  function volume(level:number) {
    master.gain.setTargetAtTime(level,ctx.currentTime,.023)
  }
  function stop() {
    for (const bus of [music,air,fx]) fade(bus,ctx.currentTime)
    place=undefined
    last.clear()
  }
  return {scene,schedule,effect,volume,stop,warm}
}
