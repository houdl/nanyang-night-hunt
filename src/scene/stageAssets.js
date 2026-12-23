// 每关单独一个动态入口。只缓存模块和并发中的请求，不共享场景、材质或战斗状态。
const loaders=[
  ()=>import('./stages/market.js'),
  ()=>import('./stages/alley.js'),
  ()=>import('./stages/stilts.js'),
  ()=>import('./stages/lake.js'),
  ()=>import('./stages/grove.js'),
  ()=>import('./stages/ridge.js'),
]
const stages=new Map()

/**
 * @param {number} stage
 * @returns {Promise<void>}
 */
export function preloadStage(stage) {
  if(!Number.isInteger(stage) || !loaders[stage-1])return Promise.reject(new RangeError('无效的关卡编号'))
  if(stages.has(stage))return stages.get(stage).ready
  const entry={}
  entry.ready=loaders[stage-1]().then(assets=>{entry.assets=assets},error=>{
    stages.delete(stage)
    throw error
  })
  stages.set(stage,entry)
  return entry.ready
}

export function stageAssets(stage) {
  const assets=stages.get(stage)?.assets
  if(!assets)throw new Error('第 '+stage+' 关资源尚未就绪，请先等待 preloadStage('+stage+')')
  return assets
}
