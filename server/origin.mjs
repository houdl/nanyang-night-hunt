// Coolify 在容器外终止 TLS。只接受部署时配置的站点，不从转发头推断公网来源。
export function publicOrigins(env) {
  const value = env.NIGHT_HUNT_PUBLIC_ORIGIN || env.COOLIFY_URL
  if (!value) return []
  return value.split(',').map(entry => {
    const url = URL.parse(entry.trim())
    if (!url || !['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
        url.pathname !== '/' || url.search || url.hash || url.hostname.includes('*')) {
      throw new Error('NIGHT_HUNT_PUBLIC_ORIGIN 或 COOLIFY_URL 需要完整的 HTTP(S) 游戏站点地址，不含路径或通配符')
    }
    return url
  })
}

export function allowedOrigin(req, funnelHost, origins) {
  const { host, origin } = req.headers
  if (!host || !origin) return false
  if (origins?.length) return origins.some(url => host === url.host && origin === url.origin)
  if (origin === (req.socket.encrypted ? 'https://' : 'http://') + host) return true
  // Funnel 只允许本机代理转发配置过的 HTTPS 主机。
  return host === funnelHost && origin === 'https://' + host &&
    ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)
}
