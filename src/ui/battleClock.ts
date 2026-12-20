// 固定步累加可能在整秒处差一个浮点尾数，战报和战斗时钟应显示同一秒。
export function battleClock(t:number) {
  const seconds=Math.floor(t+1e-8)
  return [Math.floor(seconds/60),seconds%60].map(n=>String(n).padStart(2,'0')).join(':')
}
