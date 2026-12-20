// 单机战绩与角色外观分开存，换装和战败都不会抹掉首通记录。
export const stageKey = 'nanyang-night-hunt.toyol.v1'

export type Stage = 1 | 2 | 3 | 4
const previous = {1:undefined,2:1,3:2,4:3} as const
export const previousStage = (stage:Stage) => previous[stage]
const bestKeys: Record<Stage,string> = {
  1: stageKey,
  2: 'nanyang-night-hunt.minyak.v1',
  3: 'nanyang-night-hunt.penanggal.v1',
  4: 'nanyang-night-hunt.naga.v1',
}
const clearKey = (stage: Stage) => 'nanyang-night-hunt.cleared.'+stage+'.v1'
const thisSession = new Set<Stage>()

// 双人通关也点亮下一站。它不参与单人最佳用时排名。
export function markCleared(stage: Stage) {
  thisSession.add(stage)
  try { localStorage.setItem(clearKey(stage),'1') } catch { /* 禁用存储时允许本次继续。 */ }
}

export function cleared(stage: Stage) {
  if (thisSession.has(stage) || readBest(stage)!==null) return true
  try { return localStorage.getItem(clearKey(stage))==='1' } catch { return false }
}

export function readBest(stage: Stage=1): number | null {
  try {
    const seconds = Number(localStorage.getItem(bestKeys[stage]))
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null
  } catch {
    return null
  }
}

export function recordWin(seconds: number, stage: Stage=1): number | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  const best = Math.min(seconds, readBest(stage) ?? Infinity)
  try {
    localStorage.setItem(bestKeys[stage], String(best))
    return best
  } catch {
    return null
  }
}
