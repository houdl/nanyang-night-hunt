import { createProductionServer } from './production.mjs'

const port = Number(process.env.PORT || 3000)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT 需要是 1–65535 的整数')

const server = createProductionServer()
server.listen(port, '0.0.0.0', () => console.log('南洋夜狩已监听 0.0.0.0:' + port))
process.once('SIGTERM', server.shutdown)
process.once('SIGINT', server.shutdown)
