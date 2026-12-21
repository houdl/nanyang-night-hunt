import { defineConfig, loadEnv } from 'vite'
import { attachCoop } from './server/network.mjs'
import { petMiddleware, petPlanner, readPetModel } from './server/pet.mjs'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['NIGHT_HUNT_', 'MODEL_'])
  const host = env.NIGHT_HUNT_FUNNEL_HOST
  if (host && !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host)) {
    throw new Error('NIGHT_HUNT_FUNNEL_HOST 需要完整的 Funnel 主机名，不含协议、端口或路径')
  }
  const allowedHosts = host ? [host] : []
  function connect({ httpServer, middlewares }) {
    const planner=petPlanner(readPetModel(env.NIGHT_HUNT_PET_ENV,env))
    middlewares.use(petMiddleware(planner, host))
    if (httpServer) attachCoop(httpServer, host, planner)
  }

  return {
    server: { allowedHosts },
    preview: { allowedHosts },
    plugins: [{
      name: 'night-hunt-rooms',
      configureServer: connect,
      configurePreviewServer: connect,
    }, {
      name: 'paint-loading-screen-first',
      apply: 'build',
      transformIndexHtml: {
        order: 'post',
        handler(html) {
          // Vite 会把合并后的样式表提升到 head。保持内联首屏在它之前，弱网下也能先看见月夜。
          const link = html.match(/<link rel="stylesheet"[^>]*>/)?.[0]
          if (!link || !html.includes('<main inert>')) return html
          return html.replace(link, '').replace('<main inert>', link + '\n    <main inert>')
        },
      },
    }],
  }
})
