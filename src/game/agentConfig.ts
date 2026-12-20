// 服务端额度由所有房间和 Agent 共享。AI 队友与巨龙共用决策间隔，低血量阈值仅用于队友。
export const AGENT_CONFIG = {
  hourlyLimit: 1000,
  maxConcurrent: 10,
  normalInterval: 8, // 战斗秒数
  urgentInterval: 5,
  urgentHpRatio: 0.35,
} as const
