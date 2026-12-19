import { defineConfig, loadEnv } from 'vite'
import { attachCoop } from './server/network.mjs'

export default defineConfig(({ mode }) => {
  const { NIGHT_HUNT_FUNNEL_HOST: host } = loadEnv(mode, process.cwd(), 'NIGHT_HUNT_')
  if (host && !/^[a-z0-9-]+\.[a-z0-9-]+\.ts\.net$/.test(host)) {
    throw new Error('NIGHT_HUNT_FUNNEL_HOST 需要完整的 Funnel 主机名，不含协议、端口或路径')
  }
  const allowedHosts = host ? [host] : []
  function connect({ httpServer }) {
    if (httpServer) attachCoop(httpServer, host)
  }

  return {
    server: { allowedHosts },
    preview: { allowedHosts },
    plugins: [{
      name: 'night-hunt-rooms',
      configureServer: connect,
      configurePreviewServer: connect,
    }],
  }
})
