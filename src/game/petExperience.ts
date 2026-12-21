import type { Profession } from './character'
import type { BattleEvent } from './combat'
import { petMoves, type PetMove } from './petSkills.ts'

type RecordEntry={casts:number,hits:number,agent:number}
type Report=Record<PetMove,RecordEntry>
type Store=Pick<Storage,'getItem'|'setItem'>
export const petRecordKey='nanyang-night-hunt.pet.stats.v1.'
const temporary=new Map<string,string>()
const browserStore:Store={
  getItem(key) {
    if(temporary.has(key)) return temporary.get(key)!
    try {return localStorage.getItem(key)} catch {return null}
  },
  setItem(key,value) {
    try {localStorage.setItem(key,value)} catch {temporary.set(key,value)}
  },
}

function parse(raw:string|null):RecordEntry {
  if(raw) try {
    const {casts,hits,agent}=JSON.parse(raw)
    if([casts,hits,agent].every(n=>Number.isSafeInteger(n) && n>=0 && n<=1e9) && hits<=casts && agent<=casts)
      return {casts,hits,agent}
  } catch { /* 损坏的一项不影响其他招式。 */ }
  return {casts:0,hits:0,agent:0}
}

// 房间单独使用内存账本。客户端记录只用于展示和单机选招，联机不接受客户端报送战绩。
export function petLedger(kind:Profession,job:Profession,store?:Store) {
  const moves:readonly PetMove[]=petMoves[kind]
  const prefix=petRecordKey+kind+'.'+job+'.'
  const local=new Map<PetMove,RecordEntry>()
  function read(move:PetMove) {
    return store ? parse(store.getItem(prefix+move)) : local.get(move)??parse(null)
  }
  function report():Report {
    return Object.fromEntries(moves.map(move=>[move,read(move)])) as Report
  }
  function record(e:BattleEvent) {
    const move=e.petMove
    if(!move || !moves.includes(move) || (e.type!=='petCast' && !(e.type==='hit' && e.petFirst))) return
    const entry=read(move)
    if(e.type==='petCast') {
      entry.casts++
      if(e.petSource==='agent') entry.agent++
    } else if(entry.hits<entry.casts) entry.hits++
    if(store) store.setItem(prefix+move,JSON.stringify(entry))
    else local.set(move,entry)
  }
  return {record,report}
}

export const browserLedger=(kind:Profession,job:Profession)=>petLedger(kind,job,browserStore)
export const petReport=(kind:Profession,job:Profession)=>browserLedger(kind,job).report()
