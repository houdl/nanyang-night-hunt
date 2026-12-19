import { attachCoop } from './server/network.mjs'

function connect({ httpServer }) {
  if (httpServer) attachCoop(httpServer)
}

export default {
  plugins: [{
    name: 'night-hunt-rooms',
    configureServer: connect,
    configurePreviewServer: connect,
  }],
}
