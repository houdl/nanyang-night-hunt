import type { Battle, Boss, BossSkill, Player } from '../game/combat'
import type { Effect } from './foley'
import type { Ability } from '../game/roles'
import type { HauntMove } from '../game/haunt.ts'
import type { PetMove } from '../game/petCombat'
import { isMinyak } from '../game/pursuit.ts'
import { AID } from '../game/aid.ts'

export type PlayEffect = (id:Effect,pan?:number,level?:number,pitch?:number)=>void

type Layer = [sound:Effect, level:number, pitch:number]
// 一次出击只在第一次命中时点缀一声，双爪、羽阵以及同时命中两个目标都不叠音。
const petSounds:Record<PetMove,Layer>={
  claw:['slash',.44,1.32],pounce:['heavy',.41,1.12],roar:['burst',.39,.74],
  crescent:['ward',.48,1.35],dust:['bloom',.4,1.36],eclipse:['burst',.36,1.25],
  dive:['dash',.44,1.43],feathers:['blowpipe',.48,1.35],gale:['slash',.41,.83],
  ram:['heavy',.4,.85],stomp:['sand',.46,.8],thorns:['vines',.44,1.2],
}
const abilitySounds:Record<Ability,Layer|null> = {
  fire:['kindle',1,1], dart:['blowpipe',1,1], herb:['seed',1,1],
  bind:['summon',.44,1.43], thunder:['kindle',1.1,.58], net:['vines',1,1],
  seeker:['blowpipe',1.28,.74], mist:['bloom',1,1], shield:['ward',1,1],
  poison:null, venom:null,
}

// 同一个命中采样，短剑保留低频，符火偏沉，竹箭干脆，药籽较轻。
const strikeTone:Record<Player['job'],{level:number,pitch:number}> = {
  pendekar:{level:1,pitch:1}, bomoh:{level:.79,pitch:.86},
  ranger:{level:.71,pitch:1.34}, healer:{level:.69,pitch:1.14},
}

const hauntRelease:Record<HauntMove,Layer>={
  thread:['vines',.73,.81],leech:['steal',.73,.65],gaze:['ward',.72,1.28],
  night:['vanish',.74,.64],walker:['heavy',.45,.78],wisps:['kindle',.82,1.22],ritual:['summon',.78,.83],
}

// 起手保留统一的预警鼓点，用较轻的材质声提示招式。释放声按落点定位。
const skills:Record<BossSkill,{pitch:number, cue:Layer, release:Layer[]}> = {
  slam:   {pitch:.8,   cue:['summon',.18,1.23], release:[['heavy',.48,.74], ['dodge',.23,1.33]]},
  curse:  {pitch:1.21, cue:['steal',.30,.74],  release:[['break',.39,.71]]},
  claws:  {pitch:1.09, cue:['cackle',.25,1.23], release:[['slash',.82,.69], ['dash',.21,1.31]]},
  blink:  {pitch:1.43, cue:['vanish',.56,1], release:[['blink',.89,1]]},
  spin:   {pitch:.94,  cue:['slash',.34,.75],  release:[['dash',.51,.72], ['slash',.41,1.42]]},
  jets:   {pitch:.84,  cue:['splash',.28,.74], release:[['splash',.82,1.13]]},
  rush:   {pitch:1.08, cue:['slide',.26,1.4],  release:[['slide',.78,.98], ['dash',.23,1.12]]},
  return: {pitch:1.36, cue:['dodge',.31,1.46], release:[['slide',.73,1.34], ['slash',.37,.94]]},
}

// 本地模拟会原地改状态，联机则每次都换快照。只记上一步的动作，避免按帧重放。
export function combatCues(play:PlayEffect) {
  const swings = ['', '']
  const threats = ['', '']
  let lastEventTime=-1,guestStart=-1,aidWarning=-1,aidLaunch=-1,aidImpact=-1
  return (state:Battle, yaw:number) => {
    // 同一模拟时刻可能因重连重发。终结合击的两份分摊伤害只播一次雷爆。
    if (state.time>0 || state.stilts || state.aid?.called) {
      if(state.time===lastEventTime)return
      lastEventTime=state.time
    }
    if (state.events.some(e=>e.type==='finish')) {
      play('lightning',0,.95,.79)
      play('burst',0,.93,.81)
      return
    }
    const {player,partner,boss,twin}=state
    const listener=player.hp ? player : partner ?? player
    const pan = (p:{x:number,z:number}) => Math.max(-.8,Math.min(.8,
      ((p.x-listener.x)*Math.cos(yaw)-(p.z-listener.z)*Math.sin(yaw))*.24))
    function layer([effect,level,pitch]:Layer, side:number, gain:number) {
      play(effect,side,level*gain,pitch)
    }
    function release(skill:BossSkill, side:number, gain:number) {
      if (state.events.some(e=>e.type==='guard')) gain*=.52
      for (const sound of skills[skill].release) layer(sound,side,gain)
    }

    function motion(p:Player,seat:number) {
      const id=p.action==='attack' ? 'slash'+p.combo : p.action
      if (id===swings[seat]) return
      swings[seat]=id
      if (p.progress>.38) return
      const gain=seat ? .45 : 1
      const side=pan(p)
      if (p.action==='attack' && p.job==='pendekar') play('slash',side,gain, [1,1.08,1.19,.8][p.combo])
      if (p.action==='dash' || p.action==='dodge') play(p.action,side,gain)
      if (p.action==='counter') play('slash',side,gain,.87)
    }
    function enemy(b:Boss,id:number) {
      const cast=state.stilts?.cast
      const key=(b.kind??'')+b.action+(state.grove?.phase??'')+(cast?.move ?? b.skill ?? '')
      if (key===threats[id]) return
      threats[id]=key
      const gain=b.targetSeat===1 ? .54 : 1
      if(state.grove) {
        // 吟唱声从林中传来，不用声像泄露真身的位置。
        if(state.grove.phase==='chant')play('summon',0,.72,.8)
        if(state.grove.phase==='gather')play('warning',0,.71,1.22)
        if(state.grove.phase==='burst')play('burst',pan(b),.74,.85)
        return
      }
      if(state.ridge) {
        if(b.action==='windup')play('warning',pan(b),.8,1.4-.2*state.ridge.strike)
        if(b.action==='pounce')play('slash',pan(b),.9,.7)
        if(b.action==='chase')play('rage',pan(b),.75,.68)
        return
      }
      if(cast) {
        // 预警来自头部，发动声跟随鬼火、行尸、引魂灯或飞头，连线快照不重复起音。
        if(b.action==='windup') {
          play('warning',pan(b),.62,.82)
          play(cast.move,pan(b),.96)
        } else if(b.action==='pounce') {
          const at=cast.walker??cast.fires?.[0]??(cast.move==='night'?state.stilts!.lamp:b)
          layer(hauntRelease[cast.move],pan(at),1)
        }
        return
      }
      if (b.action==='escape') {
        play('warning',pan(b),1,.74)
        play('vanish',pan(b),.73,1.16)
      }
      if (b.kind==='minyak' && !state.alley && b.action==='chase' && !b.attacks)
        play('summon',pan(b),.8,.7)
      if (b.action==='windup') {
        const sound=b.skill && skills[b.skill]
        play('warning',pan(b),gain,sound?.pitch ?? (b.predicted ? 1.31 : b.stealing ? 1.15 : 1))
        if (sound) layer(sound.cue,pan(b),gain)
      }
      // 滑行在起滑时出声。范围招只听 cast，重砸的跳起与落地相隔约 440 毫秒。
      if (b.action==='pounce') {
        if (state.lake?.move) {
          if (!state.lake.success) play(state.lake.move==='wave'?'splash':'burst',pan(b),.62,.69)
        }
        else if (!b.skill) play(isMinyak(state,b)?'slide':'dash',pan(b),isMinyak(state,b)?1:.64,.81)
        else if (b.skill==='rush' || b.skill==='return') release(b.skill,pan(b),gain)
      }
    }

    motion(player,0)
    if (partner) motion(partner,1)
    // 同帧相同音效只留第一个，优先保留本机玩家的威胁与打击声。
    if (twin?.targetSeat===0 && boss.targetSeat===1) {
      enemy(twin,1)
      enemy(boss,0)
    } else {
      enemy(boss,0)
      if (twin) enemy(twin,1)
    }

    // 援军与主将独立发声。用模拟时间辨认同一次蓄力，快照重发不会重复预警。
    const guest=state.aid?.guest
    if(guest) {
      const c=guest.cast,dragon=state.aid!.stage===3
      if(guest.start!==guestStart) {
        guestStart=guest.start
        if(state.time-guest.start<.25)play('summon',pan(guest),.75,dragon?.7:1.24)
      }
      if(c && !c.resolved && c.at!==aidWarning) {
        aidWarning=c.at
        play('warning',pan(c),c.seat===0?.85:.54,dragon?.66:1.32)
      }
      if(!dragon && c && !c.resolved && state.time>=c.at+AID.curse.launch && c.at!==aidLaunch) {
        aidLaunch=c.at
        play('wisps',pan(guest),.74,.96)
      }
      if(c?.resolved && c.at!==aidImpact) {
        aidImpact=c.at
        play(dragon?'splash':'burst',pan(c),.76,dragon?.7:.85)
      }
    }
    const events=partner && state.events.length>1
      ? [...state.events].sort((a,b)=>(a.seat ?? 0)-(b.seat ?? 0)) : state.events
    let criticalPlayed=false
    for (const e of events) {
      const victim=e.bossId===1 && twin ? twin : boss
      const actor=e.seat===1 && partner ? partner : player
      const gain=e.seat===1 ? .53 : 1
      const side=pan(victim)
      const at=e.x!=null && e.z!=null ? pan({x:e.x,z:e.z}) : e.target==='boss' ? side : pan(actor)
      switch (e.type) {
        case 'interrupt': play('ward',at,.94,1.26); break
        case 'illusion': play('vanish',at,.6,1.17); break
        case 'hauntHit': play(e.hauntMove==='wisps'?'burst':'slash',at,.53,1.34); break
        case 'hauntBreak': play('bloom',at,.94,1.13); break
        case 'hauntFail': play('vanish',at,.78,.66); break
        case 'hauntHeal': play('steal',at,.62,.87); break
        case 'dragonPhase':
          play('splash',0,.91,.72)
          play('heavy',0,.6,.66)
          break
        case 'collapse':
          play('break',at,.84,.71)
          play('splash',at,.52,.67)
          break
        case 'resonate': play('summon',at,.73,gain===1?.91:1.34); break
        case 'dragonBreak':
          play(e.dragonMove==='mirror'?'vanish':'fracture',at,.8,1.32)
          play('ward',0,.68,1.24)
          break
        case 'dragonCast':
          if(e.dragonMove==='wave')play('splash',0,1,.56)
          if(e.dragonMove==='coil')play('heavy',at,.88,.58)
          if(e.dragonMove==='doom')play('rage',0,1,.59)
          if(e.dragonMove==='mirror')play('summon',0,.92,1.13)
          if(e.dragonMove==='storm')play('lightning',at,1,.8)
          if(e.dragonMove==='breath')play('kindle',at,1,.59)
          if(e.dragonMove==='vortex')play('splash',at,.91,1.2)
          break
        case 'lamp':
          play('ward',at,.75,1.24)
          play('summon',at,.48,1.04)
          break
        case 'ability': {
          const sound=e.ability && abilitySounds[e.ability]
          if (e.ability==='fire' && actor.charged) play('kindle',at,1.14*gain,.74)
          else if (sound) layer(sound,at,gain)
          if (e.ability==='seeker') play('ward',at,.46*gain,1.4)
          break
        }
        case 'block': play('block',at,gain); break
        case 'burst': play('burst',at,gain); break
        case 'bolt': play('lightning',at,gain); break
        case 'snare':
          play('vines',at,.82,.67)
          if(victim.action==='stunned')play('fracture',side,.61,.94)
          break
        case 'heal': play('bloom',at,.34*gain,1.28); break
        case 'absorb': play('ward',at,gain,.8); break
        case 'rally': play('ward',at,.85,1.15); break
        case 'cast':
          if (e.skill) release(e.skill,at,gain)
          break
        case 'hit':
          if(e.petMove) {
            if(e.petFirst) layer(petSounds[e.petMove],at,gain)
          } else if (e.target==='player') play('hurt',pan(actor),gain)
          else if (e.target==='boss' && e.amount!==0) {
            // 飞行途中角色可能已经换招。直接读取命中事件，毒伤和持续法阵保持安静。
            if (e.ability==='poison' || e.ability==='venom' || e.ability==='bind') break
            const area=e.ability==='thunder' || e.ability==='fire' &&
              events.some(other=>other.type==='burst' && other.seat===e.seat)
            const {level,pitch}=strikeTone[actor.job]
            // 落雷和蓄力火符已有爆炸低音，多目标暴击只补一声较轻的金属亮音。
            if (e.impact==='critical') {
              if (!criticalPlayed) play('critical',at,level*gain*(area ? .58 : 1),pitch)
              criticalPlayed=true
            } else if (!area) play(e.impact==='heavy'?'heavy':'hit',at,level*gain,pitch)
          }
          break
        case 'guard': play('guard',pan(actor),gain); break
        case 'break': play('break',pan(actor)); break
        case 'steal': play('steal',side,gain); break
        case 'drain': play('steal',pan(actor),gain*.43,1.24); break
        case 'pickup': play('pickup',pan(actor),gain); break
        case 'stun': play('fracture',side,.82,.94); break
        case 'defeat': play('summon',side,.62,1.25); break
        case 'finalRage': play('rage',side,.94,1.18); break
        case 'rage': play('rage',side); break
        case 'sand': play('sand',pan(actor)); break
        case 'slip': play('slip',side); break
      }
    }
  }
}
