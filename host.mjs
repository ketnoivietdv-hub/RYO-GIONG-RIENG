/**
 * Host độc lập: hai app Node (văn phòng + shipper), FLEET_BRIDGE cố định,
 * kho tệp (không R2 Sites). Không dùng host ChatGPT Sites.
 *
 *   node build.mjs
 *   node host.mjs
 *
 * Cần biến môi trường trong .env.host.example. Không mua tên miền/VPS ở đây.
 */
import { createServer } from 'node:http'
import { createServer as createHttpsServer } from 'node:https'
import { createHmac, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { readFileSync, existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createDemo, httpHandler } from './local.mjs'
import { hostOrigins, requireBridge, requireLoginKey } from './ryo-origins.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const COOKIE = 'ryo_vp'
const OWNER = 'office-owner'
const SESSION_MS = 30 * 24 * 60 * 60 * 1000

export function loginPage(error='') {
  const note = error ? `<p class="err">${escapeHtml(error)}</p>` : ''
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#009578">
<title>Đăng nhập · Văn phòng Ryo Giồng Riềng</title>
<style>
  body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#f3faf7;color:#123}
  main{max-width:26rem;margin:12vh auto;padding:1.5rem;background:#fff;border-radius:12px;
    box-shadow:0 8px 28px #0b3d3326}
  h1{margin:0 0 .4rem;font-size:1.25rem;color:#075c51}
  p{margin:.4rem 0 1rem;color:#456}
  label{display:block;font-weight:650;margin-bottom:.35rem}
  input{width:100%;box-sizing:border-box;padding:.7rem .8rem;border:1px solid #b7d4cc;border-radius:8px;font:inherit}
  button{margin-top:1rem;width:100%;padding:.75rem;border:0;border-radius:8px;background:#009578;color:#fff;font:650 1rem system-ui;cursor:pointer}
  .err{color:#9b1c1c;background:#fde8e8;padding:.6rem .75rem;border-radius:8px}
  .hint{font-size:.9rem;color:#567}
</style></head><body><main>
<h1>Văn phòng Ryo Giồng Riềng</h1>
<p>Đăng nhập bằng tên admin và mật khẩu chủ. Trang shipper không dùng khóa này.</p>
${note}
<form method="post" action="/dang-nhap" autocomplete="on">
<label for="ten_dang_nhap">Tên đăng nhập</label>
<input id="ten_dang_nhap" name="ten_dang_nhap" type="text" value="admin" required minlength="4" maxlength="24" autocomplete="username" spellcheck="false" autocapitalize="off">
<label for="mat_khau">Mật khẩu</label>
<input id="mat_khau" name="mat_khau" type="password" required minlength="8" autocomplete="current-password" autofocus>
<button type="submit">Vào văn phòng</button>
</form>
<p class="hint">Máy này nhớ đăng nhập 30 ngày. F5 hoặc đóng tab rồi mở lại không cần gõ khóa. Bấm Đăng xuất khi dùng máy chung.</p>
</main></body></html>`
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
}

function html(status, body, extra={}) {
  const headers = new Headers({
    'Content-Type':'text/html; charset=utf-8',
    'Cache-Control':'private, no-store',
    'X-Content-Type-Options':'nosniff',
    'Referrer-Policy':'no-referrer',
    'X-Frame-Options':'DENY',
    'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    ...extra
  })
  if (extra['Set-Cookie']) headers.set('Set-Cookie', extra['Set-Cookie'])
  return new Response(body, {status, headers})
}

function json(status, message) {
  return Response.json({error:message},{status,headers:{'Cache-Control':'private, no-store'}})
}

function cookieHeader(value, origin, clear=false) {
  const secure = new URL(origin).protocol === 'https:' ? '; Secure' : ''
  // Lax: cookie gửi khi mở từ Zalo/chat (GET top-level). Strict bị trình duyệt nuốt.
  if (clear) return COOKIE+'=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'+secure
  return COOKIE+'='+value+'; Path=/; HttpOnly; SameSite=Lax; Max-Age='+Math.floor(SESSION_MS/1000)+secure
}

export function signSession(bridge, now=Date.now()) {
  const exp = String(now + SESSION_MS)
  const nonce = randomBytes(16).toString('hex')
  const mac = createHmac('sha256', bridge).update('ryo-office-v1\n'+exp+'\n'+nonce).digest('base64url')
  return exp+'.'+nonce+'.'+mac
}

export function readSession(bridge, cookieHeaderValue, now=Date.now()) {
  if (typeof cookieHeaderValue !== 'string' || !bridge) return null
  const part = cookieHeaderValue.split(/;\s*/).find(p => p.startsWith(COOKIE+'='))
  if (!part) return null
  const token = part.slice(COOKIE.length+1)
  const match = /^(\d+)\.([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec(token)
  if (!match) return null
  const [,exp,nonce,mac] = match
  if (Number(exp) < now) return null
  const expected = createHmac('sha256', bridge).update('ryo-office-v1\n'+exp+'\n'+nonce).digest('base64url')
  const a = Buffer.from(mac)
  const b = Buffer.from(expected)
  if (a.length !== b.length || !timingSafeEqual(a,b)) return null
  return OWNER
}

function readPassword(body) {
  const raw = Buffer.isBuffer(body) ? body.toString('utf8') : String(body||'')
  try { return new URLSearchParams(raw).get('mat_khau') || '' } catch { return '' }
}

function readOfficeUser(body) {
  const raw = Buffer.isBuffer(body) ? body.toString('utf8') : String(body||'')
  try { return (new URLSearchParams(raw).get('ten_dang_nhap') || '').trim().toLowerCase() } catch { return '' }
}

function officeUserOk(value) {
  return value === '' || value === 'admin' || value === 'van-phong'
}

function keyDigest(value) {
  return createHash('sha256').update(value).digest()
}

const attempts = new Map()
function tooSoon(ip) {
  if (!ip) return false
  const prev = attempts.get(ip) || 0
  const now = Date.now()
  if (now - prev < 800) return true
  attempts.set(ip, now)
  if (attempts.size > 2000) attempts.clear()
  return false
}

function wantsHtml(incoming, method) {
  if (method !== 'GET' && method !== 'HEAD') return false
  const accept = incoming.get('accept') || ''
  return accept.includes('text/html') || accept === '' || accept.includes('*/*')
}

export function officeAuth({bridge, loginKey, origin}) {
  const expected = keyDigest(loginKey)
  async function beforeOffice({path, method, incoming, origin: reqOrigin, body, url}) {
    const remote = incoming.get('x-ryo-remote') || ''
    if (path === '/dang-xuat' && (method === 'POST' || method === 'GET')) {
      return html(302, '', {Location: origin+'/dang-nhap', 'Set-Cookie': cookieHeader('', origin, true)})
    }
    if (path === '/dang-nhap') {
      if (method === 'GET' || method === 'HEAD') {
        if (readSession(bridge, incoming.get('cookie'))) {
          return html(302, '', {Location: origin+'/#fleet', 'Set-Cookie': cookieHeader(signSession(bridge), origin)})
        }
        return html(200, loginPage())
      }
      if (method === 'POST') {
        if (!officeUserOk(readOfficeUser(body))) {
          if (tooSoon(remote)) return html(429, loginPage('Thử lại sau một lát.'))
          return html(401, loginPage('Tên đăng nhập chưa đúng.'))
        }
        const got = keyDigest(readPassword(body))
        if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
          if (tooSoon(remote)) return html(429, loginPage('Thử lại sau một lát.'))
          return html(401, loginPage('Khóa chưa đúng.'))
        }
        return html(302, '', {Location: origin+'/#fleet', 'Set-Cookie': cookieHeader(signSession(bridge), origin)})
      }
    }
    if (readSession(bridge, incoming.get('cookie'))) return
    if (wantsHtml(incoming, method) && !path.startsWith('/api/')) {
      return html(302, '', {Location: origin+'/dang-nhap'})
    }
    return json(401, 'Hãy đăng nhập lại vào Văn phòng Ryo.')
  }
  async function identifyOffice(incoming) {
    return readSession(bridge, incoming.get('cookie'))
  }
  return {beforeOffice, identifyOffice}
}

function loadTls(env) {
  const cert = env.TLS_CERT, key = env.TLS_KEY
  if (!cert && !key) return null
  if (!cert || !key) throw Error('Cần cả TLS_CERT và TLS_KEY (đường dẫn file PEM).')
  if (!existsSync(cert) || !existsSync(key)) throw Error('Không đọc được file TLS_CERT / TLS_KEY.')
  return {cert: readFileSync(cert), key: readFileSync(key)}
}

function dataDir(env) {
  return env.RYO_DATA_DIR || join(here, '.ryo-data')
}

export async function createHost({
  env = process.env,
  sites,
  bridge,
  loginKey,
  dataDirectory,
  officeDir = join(here,'van-phong'),
  driverDir = join(here,'shipper'),
  apps = ['office','driver']
} = {}) {
  const resolvedSites = sites || hostOrigins(env)
  const resolvedBridge = requireBridge(bridge || env.FLEET_BRIDGE)
  const resolvedKey = requireLoginKey(loginKey || env.OFFICE_LOGIN_KEY, resolvedBridge)
  const auth = officeAuth({bridge: resolvedBridge, loginKey: resolvedKey, origin: resolvedSites.office})
  const handle = await createDemo({
    sites: resolvedSites,
    dataDir: dataDirectory || dataDir(env),
    officeDir, driverDir,
    hosted: true,
    demo: false,
    strictHost: true,
    bridge: resolvedBridge,
    apps,
    denyMessage: 'Yêu cầu không hợp lệ.',
    beforeOffice: auth.beforeOffice,
    identifyOffice: auth.identifyOffice
  })
  return {handle, sites: resolvedSites, bridge: resolvedBridge, apps}
}

function listen(server, port, bindHost) {
  return new Promise((ok, fail) => {
    server.once('error', fail)
    server.listen(port, bindHost, ok)
  })
}

function attachRemote(handler) {
  return (req, res) => {
    const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim()
    const real = String(req.headers['x-real-ip'] || '').trim()
    req.headers = {...req.headers, 'x-ryo-remote': forwarded || real || req.socket.remoteAddress || ''}
    return handler(req, res)
  }
}

export async function startHost(env = process.env) {
  if (Number(process.versions.node.split('.')[0]) < 22) throw Error('Cần Node.js 22 trở lên.')
  const which = env.RYO_APP || 'both'
  if (!['both','office','shipper','driver'].includes(which)) throw Error('RYO_APP phải là office, shipper, hoặc bỏ trống để chạy cả hai.')
  const apps = which === 'both' ? ['office','driver'] : [which === 'shipper' ? 'driver' : which]
  const {handle, sites} = await createHost({env, apps})
  const tls = loadTls(env)
  const bindHost = env.HOST || '0.0.0.0'
  const officePort = Number(env.OFFICE_PORT || env.PORT || 4310)
  const driverPort = Number(env.SHIPPER_PORT || 4311)
  const make = (app, port) => {
    if (!Number.isInteger(port) || port <= 0 || port > 65535) throw Error('Cổng không hợp lệ.')
    const onRequest = attachRemote(httpHandler(app, handle, {hosted:true}))
    const server = tls
      ? createHttpsServer({...tls, requestTimeout:30000, headersTimeout:10000}, onRequest)
      : createServer({requestTimeout:30000, headersTimeout:10000}, onRequest)
    return {server, port, app}
  }
  const servers = []
  try {
    if (apps.includes('office')) {
      const item = make('office', officePort)
      await listen(item.server, item.port, bindHost)
      servers.push(item)
    }
    if (apps.includes('driver')) {
      const item = make('driver', driverPort)
      await listen(item.server, item.port, bindHost)
      servers.push(item)
    }
  } catch (e) {
    for (const item of servers) item.server.close()
    if (e.code === 'EADDRINUSE') throw Error('Cổng đang bận. Đóng tiến trình cũ rồi chạy lại.')
    throw e
  }
  const scheme = tls ? 'https' : 'http'
  console.log('\nRYO GIỒNG RIỀNG · HOST ĐỘC LẬP')
  if (apps.includes('office')) {
    console.log('Văn phòng (khóa chủ): '+sites.office+'/')
    console.log('Đăng nhập: '+sites.office+'/dang-nhap')
  }
  if (apps.includes('driver')) {
    console.log('Shipper: '+sites.driver+'/')
    console.log('Quản lý nhóm: '+sites.driver+'/quan-ly')
  }
  console.log('Gắn '+bindHost+' · kho '+dataDir(env)+' · TLS '+(tls?'có':'không (cần HTTPS cho Web Push)'))
  if (!tls) console.log('Gợi ý: TLS_CERT + TLS_KEY, hoặc Caddy/nginx trước Node. Origin công khai vẫn là RYO_*_ORIGIN.')
  console.log('Không dùng ChatGPT Sites. grok.bot chỉ là mẫu. Ctrl+C để dừng.\n')
  return {servers, sites, scheme}
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startHost().catch(e => {
    console.error(e.message || e)
    process.exitCode = 1
  })
}
