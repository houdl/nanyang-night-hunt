import { budgetStatus } from './modelBudget.mjs'

const yuan=micros=>'¥'+(micros/1_000_000).toFixed(6)
try {
  const {day,file,limit,micros,confirmed,remaining}=budgetStatus(process.env.NIGHT_HUNT_BUDGET_DIR)
  console.log(day+' 北京时间 · 全站模型日预算 '+yuan(limit))
  console.log('按完整回执估算 '+yuan(confirmed))
  console.log('在途或用量不全的预留 '+yuan(micros-confirmed))
  console.log('合计占用 '+yuan(micros)+'　剩余 '+yuan(remaining))
  console.log('账本 '+file)
} catch {
  console.error('无法读取预算账本，请检查数据目录和文件权限。')
  process.exitCode=1
}
