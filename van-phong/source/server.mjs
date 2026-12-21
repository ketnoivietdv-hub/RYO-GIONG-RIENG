import { createServer } from 'node:http'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { realpath, readFile } from 'node:fs/promises'
import { resolve, sep, extname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { generate, facebook, OfficeError, sameSecret } from './providers.mjs'

const directory = fileURLToPath(new URL('.', import.meta.url))
const published = resolve(directory, 'public')
const types = new Map(Object.entries({
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.webp': 'image/webp', '.woff2': 'font/woff2',
  '.zip': 'application/zip', '.txt': 'text/plain; charset=utf-8', '.pdf': 'application/pdf',
  '.md': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json'
}))
const notFound = () => new OfficeError(404, 'Không tìm thấy nội dung.')

async function serveStatic(pathname, res) {
  let path
  try { path = decodeURIComponent(pathname) } catch { throw notFound() }
  if (path === '/') path = '/index.html'
  if (path.includes('\\') || path.includes('\0') || path.split('/').some(part => part.startsWith('.'))) throw notFound()
  const type = types.get(extname(path).toLowerCase())
  if (!type) throw notFound()
  const file = await realpath(resolve(published, '.' + path)).catch(() => null)
  if (!file?.startsWith(published + sep)) throw notFound()
  const data = await readFile(file).catch(() => null)
  if (!data) throw notFound()
  res.writeHead(200, {
    'Content-Type': type, 'Content-Length': data.length,
    'Cache-Control': path.startsWith('/assets/') ? 'private, max-age=3600' : 'no-cache'
  })
  res.end(data)
}

async function buffer(req, max) {
  if (Number(req.headers['content-length']) > max) throw new OfficeError(413, 'Dữ liệu quá lớn.')
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > max) throw new OfficeError(413, 'Dữ liệu quá lớn.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function config(env) {
  const needsKey = Boolean(env.ADMIN_KEY || env.OPENAI_API_KEY || env.FB_PAGE_TOKEN)
  const ready = Boolean(env.ADMIN_KEY && /^[\x21-\x7e]{32,240}$/.test(env.ADMIN_KEY))
  const page = Boolean(ready && /^\d{1,32}$/.test(env.FB_PAGE_ID) && env.FB_PAGE_TOKEN &&
    /^v\d+\.\d+$/.test(env.FB_GRAPH_VERSION || 'v26.0'))
  return {
    requiresAdmin: needsKey, ready, openai: Boolean(ready && env.OPENAI_API_KEY), facebook: page, zalo: false,
    facebookMessages: Boolean(page && env.FB_APP_SECRET && env.FB_VERIFY_TOKEN && env.FB_VERIFY_TOKEN !== env.ADMIN_KEY),
    zaloMessages: false
  }
}

// Avoid accidental double submissions and limit costs for one branch. A failed
// network request is never automatically retried.
function safeguards() {
  const recent = new Map()
  const attempts = []
  let active = 0
  return async function run(path, body, action) {
    const now = Date.now()
    for (const [id, until] of recent) if (until < now) recent.delete(id)
    const key = createHash('sha256').update(path).update(JSON.stringify(body)).digest('hex')
    if (recent.has(key)) throw new OfficeError(409, 'Yêu cầu trùng lặp. Hãy kiểm tra kết quả trước khi thử lại.')
    while (attempts.length && attempts[0] < now - 60000) attempts.shift()
    if (active >= 4 || attempts.length >= 30) throw new OfficeError(429, 'Đang có nhiều yêu cầu, vui lòng thử lại sau ít phút.')
    attempts.push(now)
    recent.set(key, Infinity)
    active++
    try {
      const result = await action()
      if (path !== '/api/ai') recent.set(key, Date.now() + 60000)
      return result
    } finally {
      active--
      if (recent.get(key) === Infinity) recent.delete(key)
    }
  }
}

export function createRyoServer({ env = process.env, fetchApi = fetch } = {}) {
  const { ready, ...channels } = config(env)
  const fb = facebook(env, fetchApi)
  const run = safeguards()
  const server = createServer(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    res.setHeader('Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com")
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://localhost')
      const method = req.method
      if (!pathname.startsWith('/api/')) {
        if (!['GET', 'HEAD'].includes(method)) throw notFound()
        return await serveStatic(pathname, res)
      }

      if (pathname === '/api/webhook/facebook' && channels.facebookMessages) {
        if (method === 'GET') {
          const challenge = searchParams.get('hub.challenge')
          if (searchParams.get('hub.mode') !== 'subscribe' || !/^\d{1,80}$/.test(challenge) ||
              !sameSecret(searchParams.get('hub.verify_token'), env.FB_VERIFY_TOKEN))
            throw new OfficeError(403, 'Xác minh webhook thất bại.')
          res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' })
          return res.end(challenge)
        }
        if (method === 'POST')
          return json(res, 200, fb.receive(await buffer(req, 1024 * 1024), req.headers['x-hub-signature-256']))
        throw notFound()
      }

      const authenticated = !channels.requiresAdmin || (ready && sameSecret(req.headers['x-admin-key'], env.ADMIN_KEY))
      if (method === 'GET' && pathname === '/api/status') return json(res, 200, {
        ...channels, authenticated,
        facebookPageId: authenticated && channels.facebook ? env.FB_PAGE_ID : undefined
      })
      if (!authenticated) throw new OfficeError(401, 'Vui lòng kiểm tra khóa quản trị trong phần cài đặt.')
      if (method === 'GET' && pathname === '/api/messages') return json(res, 200, fb.list())
      if (method !== 'POST' || !['/api/ai', '/api/reply', '/api/publish'].includes(pathname)) throw notFound()
      if (pathname === '/api/ai' && !channels.openai) throw new OfficeError(503, 'Chưa cấu hình OpenAI trên máy chủ.')
      if (pathname === '/api/reply' && !channels.facebookMessages) throw new OfficeError(503, 'Chưa cấu hình Messenger trên máy chủ.')
      if (pathname === '/api/publish' && !channels.facebook) throw new OfficeError(503, 'Chưa cấu hình Fanpage trên máy chủ.')
      if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] ?? ''))
        throw new OfficeError(415, 'Yêu cầu cần ở định dạng JSON.')
      const raw = await buffer(req, pathname === '/api/publish' ? 6 * 1024 * 1024 : 96 * 1024)
      let body
      try { body = JSON.parse(raw) } catch { throw new OfficeError(400, 'Nội dung JSON không hợp lệ.') }
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new OfficeError(400, 'Thiếu thông tin yêu cầu.')
      const action = () => {
        if (pathname === '/api/ai') return generate(body, env, fetchApi)
        if (pathname === '/api/reply') return fb.reply(body)
        return fb.publish(body)
      }
      return json(res, 200, await run(pathname, body, action))
    } catch (error) {
      if (res.headersSent) return res.end()
      if (error instanceof OfficeError) return json(res, error.status, { error: error.message })
      return json(res, 500, { error: 'Máy chủ gặp lỗi khi xử lý yêu cầu.' })
    }
  })
  const cleanup = setInterval(fb.trim, 60000)
  cleanup.unref()
  server.on('close', () => clearInterval(cleanup))
  return server
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const filename = join(directory, '.env')
  if (existsSync(filename)) process.loadEnvFile(filename)
  if (config(process.env).requiresAdmin && !config(process.env).ready)
    console.warn('Đã tắt kết nối thật. Đặt ADMIN_KEY dài 32–240 ký tự ASCII không chứa khoảng trắng.')
  const port = Number(process.env.PORT || 3000)
  const host = process.env.HOST || '0.0.0.0'
  createRyoServer().listen(port, host, () => console.log('Văn phòng Ryo đang chạy ở cổng ' + port))
}
