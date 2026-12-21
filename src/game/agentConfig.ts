// 服务端额度由所有房间和 Agent 共享。间隔按战斗时钟计算，低血量阈值仅用于队友。
export const AGENT_CONFIG = {
  hourlyLimit: 1000,
  maxConcurrent: 10,
  normalInterval: 8,
  urgentInterval: 5,
  bossRageInterval: 3,
  bossPressureRatio: .6, // 油鬼仔、飞头降的中段选招，不改变战斗数值
  urgentHpRatio: 0.35,
} as const
