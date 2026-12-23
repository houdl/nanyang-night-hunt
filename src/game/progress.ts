// 单机战绩与角色外观分开存，换装和战败都不会抹掉首通记录。
export const stageKey = 'nanyang-night-hunt.toyol.v1'

export type LocalMode = 'solo' | 'ai'
export type Stage = 1 | 2 | 3 | 4 | 5 | 6
const previous = {1:undefined,2:1,3:2,4:3,5:undefined,6:undefined} as const
export const previousStage = (stage:Stage) => previous[stage]
const bestKeys: Record<Stage,string> = {
  1: stageKey,
  2: 'nanyang-night-hunt.minyak.v1',
  3: 'nanyang-night-hunt.penanggal.v1',
  4: 'nanyang-night-hunt.naga.v1',
  5: 'nanyang-night-hunt.pontianak.v1',
  6: 'nanyang-night-hunt.harimau.v1',
}
// 旧版夜市计时是独行，后三关计时带 AI。沿用对应的旧记录，两个模式共享解锁进度。
function bestKey(stage:Stage,mode?:LocalMode) {
  const legacy=stage===1?'solo':'ai'
  return (mode==='solo' || mode==='ai') && mode!==legacy ? bestKeys[stage]+'.'+mode : bestKeys[stage]
}
const clearKey = (stage: Stage) => 'nanyang-night-hunt.cleared.'+stage+'.v1'
const thisSession = new Set<Stage>()

// 双人通关也点亮下一站。它不参与单人最佳用时排名。
export function markCleared(stage: Stage) {
  thisSession.add(stage)
  try { localStorage.setItem(clearKey(stage),'1') } catch { /* 禁用存储时允许本次继续。 */ }
}

export function cleared(stage: Stage) {
  if (thisSession.has(stage) || readBest(stage,'solo')!==null || readBest(stage,'ai')!==null) return true
  try { return localStorage.getItem(clearKey(stage))==='1' } catch { return false }
}

export function readBest(stage: Stage=1, mode?:LocalMode): number | null {
  try {
    const seconds = Number(localStorage.getItem(bestKey(stage,mode)))
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null
  } catch {
    return null
  }
}

export function recordWin(seconds: number, stage: Stage=1, mode?:LocalMode): number | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  const best = Math.min(seconds, readBest(stage,mode) ?? Infinity)
  try {
    localStorage.setItem(bestKey(stage,mode), String(best))
    return best
  } catch {
    return null
  }
}
