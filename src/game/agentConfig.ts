// 服务端额度由所有房间和 Agent 共享。其余三项仅控制 AI 队友询问战术的节奏。
export const AGENT_CONFIG = {
  hourlyLimit: 1000,
  maxConcurrent: 10,
  normalInterval: 8, // 战斗秒数
  urgentInterval: 5,
  urgentHpRatio: 0.35,
} as const
