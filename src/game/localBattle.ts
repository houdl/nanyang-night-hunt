import { beginTeamwork } from './challenge.ts'
import { createAlleyBattle, createBattle, createDuoBattle, createGroveBattle, createRidgeBattle, createLakeBattle, createPursuitBattle, createStiltBattle, type Battle } from './combat.ts'
import { companionFor } from './rules.ts'
import type { Profession } from './character'
import type { Stage, LocalMode } from './progress'

// 关卡决定机关，出战方式决定队伍。重试追击时复用入场状态，避免重复补血或扣除援军伤势。
export function localBattle(job:Profession, mode:LocalMode, stage:Stage, pursuit:boolean|Battle=false):Battle {
  const state=typeof pursuit==='object'?structuredClone(pursuit):
    startStage(job,mode==='ai'?companionFor(job):null,stage,pursuit)
  if(mode==='ai')state.teamwork=beginTeamwork()
  if(state.stilts || state.lake)state.movement={still:0,running:0,paired:0}
  return state
}

function startStage(job:Profession,partner:Profession|null,stage:Stage,pursuit:boolean):Battle {
  switch(stage) {
    case 1:
      if(pursuit)return createPursuitBattle(job,partner??undefined)
      return partner ? createDuoBattle(job,partner) : createBattle({opening:true,job})
    case 2:return createAlleyBattle(job,partner)
    case 3:return createStiltBattle(job,partner)
    case 4:return createLakeBattle(job,partner)
    case 5:return createGroveBattle(job,partner)
    case 6:return createRidgeBattle(job,partner)
  }
}
