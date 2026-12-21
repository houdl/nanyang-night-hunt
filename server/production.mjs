import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { brotliCompressSync, constants } from 'node:zlib'
import { useAssetOrigin } from './assets.mjs'
import { attachCoop } from './network.mjs'
import { publicOrigins } from './origin.mjs'
import { petMiddleware, petPlanner, readPetModel } from './pet.mjs'

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
}

// 启动时加载网页和 Vite 生成的资源，缺少构建产物时直接报错。请求路径只用于查表。
function loadSite(dist) {
  const files = new Map()
  function add(name) {
    const type = types[extname(name)]
    const hashed = /^assets\/[\w-]+(?:\.[\w-]+)*-[\w-]{6,}\.(js|css)$/.test(name)
    const cache = hashed ? 'public, max-age=31536000, immutable' : 'no-cache'
    if (!type) return
    const body = readFileSync(join(dist, name))
    files.set('/' + name, { type, cache, hashed, body })
  }
  add('index.html')
  add('emblem.svg')
  for (const file of readdirSync(join(dist, 'assets'), { withFileTypes: true })) {
    if (file.isFile()) add('assets/' + file.name)
  }
  files.set('/', files.get('/index.html'))
  files.set('/healthz', { type: 'text/plain', cache: 'no-store', body: Buffer.from('ok\n') })
  return files
}

export function createProductionServer({ env = process.env, dist = fileURLToPath(new URL('../dist/', import.meta.url)) } = {}) {
  const origins = publicOrigins(env)
  const files = loadSite(dist)
  useAssetOrigin(files, env.NIGHT_HUNT_ASSET_ORIGIN)
  const page = files.get('/index.html')
  // 入口内容或 CDN 版本变化都会更新标签。压缩前后内容等价，GET 和 HEAD 共用弱验证器。
  const tag = '"' + createHash('sha256').update(page.body).digest('base64url') + '"'
  // 首页与脚本都在注入 CDN 配置后压缩。根路径与 index.html 指向同一对象，只压缩一次。
  for (const file of new Set(files.values())) {
    if (file.hashed || file.type === types['.html'] || file.type === types['.js']) {
      file.br = brotliCompressSync(file.body, { params: { [constants.BROTLI_PARAM_QUALITY]: 10 } })
    }
  }
  const planner = petPlanner(readPetModel(undefined, env))
  const api = petMiddleware(planner, undefined, origins)
  const server = createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    api(req, res, () => {
      const file = files.get(req.url.split('?', 1)[0])
      if (!file) return res.writeHead(404).end()
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        return res.writeHead(405, { Allow: 'GET, HEAD' }).end()
      }
      let body = file.body
      if (file.hashed) res.setHeader('Access-Control-Allow-Origin', '*')
      if (file.br) res.setHeader('Vary', 'Accept-Encoding')
      if (file === page) {
        res.setHeader('ETag', 'W/' + tag)
        const matches = req.headers['if-none-match']?.split(',').some(value => {
          const candidate = value.trim()
          return candidate === '*' || candidate === tag || candidate === 'W/' + tag
        })
        if (matches) return res.writeHead(304, { 'Cache-Control': file.cache }).end()
      }
      if (file.br) {
        const encodings = req.headers['accept-encoding'] ?? ''
        if (encodings.split(',').some(item => {
          const match = /^br(?:\s*;\s*q=([\d.]+))?$/i.exec(item.trim())
          return match && (match[1] === undefined || Number(match[1]) > 0)
        })) {
          res.setHeader('Content-Encoding', 'br')
          body = file.br
        }
      }
      res.writeHead(200, {
        'Content-Type': file.type,
        'Content-Length': body.length,
        'Cache-Control': file.cache,
      })
      res.end(body)
    })
  })
  server.on('upgrade', (req, socket) => {
    if (req.url !== '/coop') socket.destroy()
  })
  const dispose = attachCoop(server, undefined, planner, origins)
  server.shutdown = () => {
    server.close()
    dispose()
  }
  return server
}
