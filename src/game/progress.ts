// 单机战绩与角色外观分开存，换装和战败都不会抹掉首通记录。
export const stageKey = 'nanyang-night-hunt.toyol.v1'

export function readBest(): number | null {
  try {
    const seconds = Number(localStorage.getItem(stageKey))
    return Number.isFinite(seconds) && seconds > 0 ? seconds : null
  } catch {
    return null
  }
}

export function recordWin(seconds: number): number | null {
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  const best = Math.min(seconds, readBest() ?? Infinity)
  try {
    localStorage.setItem(stageKey, String(best))
    return best
  } catch {
    return null
  }
}
