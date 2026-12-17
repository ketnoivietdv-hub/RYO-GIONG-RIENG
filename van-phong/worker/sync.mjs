// Private Site gateway supplies the user ID. Never take an identity or an
// object path from request JSON, cookies, query parameters or client settings.
const MAX_BYTES = 18 * 1024 * 1024
const FIELDS = new Set(['format', 'profile', 'demo', 'posts', 'threads', 'images', 'accounts', 'reports', 'replies', 'cashbook'])
const RESTRICTED = /(?:apikey|adminkey|privatekey|accesskey|password|passphrase|secret|token|authorization|credential|cookie|session|matkhau|^key$|^auth$|^proto$|^prototype$|^constructor$)/
const CREDENTIAL = /(?:\bsk-(?:proj-|svcacct-)?[a-zA-Z0-9_-]{24,}|\bEAA[A-Za-z0-9]{60,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[a-zA-Z0-9._~-]{20,})/

function result(body, status = 200, headers = {}) {
  return Response.json(body, {
    status, headers: {
      'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin', ...headers
    }
  })
}

function fail(status, error) {
  return result({ error }, status)
}

async function storageKey(id) {
  const bytes = new TextEncoder().encode('ryo-office-v1:' + id)
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const hash = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  return 'ryo/office/v1/' + hash + '.json'
}

const record = v => v != null && typeof v === 'object' && !Array.isArray(v)
function valid(data) {
  return record(data) && data.format === 'ryo-1' && record(data.profile)
    && typeof data.demo === 'boolean'
    && Object.keys(data).every(k => FIELDS.has(k))
    && ['posts', 'images', 'threads'].every(k => Array.isArray(data[k]) && data[k].every(record))
    && (!('cashbook' in data) || (Array.isArray(data.cashbook) && data.cashbook.length<=20000 &&
        data.cashbook.every(r=>record(r)&&Object.keys(r).every(k=>['id','category','date','kind','amount','note','updated'].includes(k))
        && typeof r.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(r.id)&&['in','out'].includes(r.kind)
        && typeof r.date==='string'&&/^\d{4}-\d\d-\d\d$/.test(r.date)&&Number.isFinite(Date.parse(r.date))&&new Date(r.date).toISOString().startsWith(r.date)
        && Number.isSafeInteger(r.amount)&&r.amount>=1&&r.amount<=1000000000&&Number.isSafeInteger(r.updated)
        && typeof r.category==='string'&&r.category.trim()&&r.category.length<=50&&typeof r.note==='string'&&r.note.length<=240)))
    && (!('replies' in data) || (Array.isArray(data.replies) && data.replies.length <= 40 &&
        data.replies.every(r => record(r) && Object.keys(r).every(k => ['id','title','text'].includes(k)) &&
          typeof r.id === 'string' && r.id.length <= 80 && typeof r.title === 'string' && r.title.trim() && r.title.length <= 80 &&
          typeof r.text === 'string' && r.text.trim() && r.text.length <= 1500)))
    && ['accounts', 'reports'].every(k => !(k in data) || Array.isArray(data[k]))
}

// Keep the single snapshot independent of provider credentials, sessions
// and authentication. Never add raw request headers to bucket metadata.
function safe(value, depth = 0) {
  if (depth > 12) return false
  if (typeof value === 'string') {
    // A base64 JPEG/PNG may be several MB. Do not mistake its bytes for tokens.
    if (/^data:image\/(?:jpeg|png);base64,[a-zA-Z0-9+/]+=*$/.test(value)) return true
    return !CREDENTIAL.test(value)
  }
  if (Array.isArray(value)) return value.every(item => safe(item, depth + 1))
  if (record(value)) return Object.keys(value).every(key =>
    !RESTRICTED.test(key.toLowerCase().replace(/[^a-z]/g, '')) && safe(value[key], depth + 1))
  return value === null || typeof value === 'boolean' || Number.isFinite(value)
}

const tooLarge = () => fail(413, 'Bản đồng bộ vượt quá 18 MB. Hãy bớt ảnh hoặc tải bản sao về máy.')
async function readSnapshot(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') || ''))
    return fail(415, 'Hãy gửi bản đồng bộ ở định dạng JSON.')
  if (Number(request.headers.get('content-length')) > MAX_BYTES) return tooLarge()
  if (!request.body) return fail(400, 'Thiếu bản đồng bộ.')
  // Check actual bytes too, including chunked bodies with no Content-Length.
  const reader = request.body.getReader()
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let text = '', count = 0, payload
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      count += value.byteLength
      if (count > MAX_BYTES) {
        await reader.cancel().catch(() => {})
        return tooLarge()
      }
      text += decoder.decode(value, { stream: true })
    }
    payload = JSON.parse(text + decoder.decode())
  } catch {
    return fail(400, 'Không đọc được dữ liệu đồng bộ.')
  } finally {
    reader.releaseLock()
  }
  if (!record(payload) || !valid(payload.data) || Object.keys(payload).some(k => k !== 'data' && k !== 'revision')
      || !(payload.revision === null || (typeof payload.revision === 'string' && /^[a-zA-Z0-9._:-]{1,128}$/.test(payload.revision))))
    return fail(400, 'Bản đồng bộ Ryo hoặc mã phiên bản không hợp lệ.')
  if (!safe(payload.data)) return fail(400, 'Vui lòng loại bỏ khóa truy cập, mật khẩu hoặc trường dữ liệu không an toàn trước khi đồng bộ.')
  return payload
}

export async function handleSync(request, env) {
  const id = request.headers.get('oai-authenticated-user-id')?.trim()
  if (!id || id.includes(',') || id.length > 512) return fail(401, 'Hãy đăng nhập vào trang riêng để đồng bộ dữ liệu.')
  const url = new URL(request.url)
  if (url.pathname !== '/api/office') return fail(404, 'Không tìm thấy đường dẫn.')
  if (request.method !== 'GET' && request.method !== 'PUT')
    return result({ error: 'Chỉ hỗ trợ đọc và lưu bản đồng bộ.' }, 405, { Allow: 'GET, PUT' })
  if (request.method === 'PUT' && (
      request.headers.get('origin') !== url.origin || request.headers.get('x-ryo-sync') !== '1'
      || (request.headers.has('sec-fetch-site') && request.headers.get('sec-fetch-site') !== 'same-origin')
    )) return fail(403, 'Hãy mở lại trang Ryo và đồng bộ trực tiếp từ ứng dụng.')
  if (!env?.BUCKET) return fail(503, 'Kho đồng bộ chưa được cấu hình.')
  try {
    const key = await storageKey(id)
    if (request.method === 'GET') {
      const item = await env.BUCKET.get(key)
      if (!item) return result({ revision: null, updatedAt: null, data: null })
      const { data, updatedAt } = await item.json()
      if (!valid(data) || !safe(data) || !Number.isFinite(Date.parse(updatedAt)))
        return fail(503, 'Bản lưu trên máy chủ không hợp lệ. Hãy giữ bản sao trên thiết bị.')
      return result({ revision: item.etag, updatedAt, data })
    }
    const payload = await readSnapshot(request)
    if (payload instanceof Response) return payload
    const { revision, data } = payload
    // R2 evaluates these conditions atomically with the write. A read followed
    // by an unconditional put would allow a concurrent device to lose edits.
    const onlyIf = revision === null
      ? new Headers({ 'If-None-Match': '*' })
      : new Headers({ 'If-Match': '"' + revision + '"' })
    const updatedAt = new Date().toISOString()
    // Unique contents also give a fresh ETag for identical saves in one ms.
    const body = JSON.stringify({ nonce: crypto.randomUUID(), updatedAt, data })
    const saved = await env.BUCKET.put(key, body, {
      onlyIf, httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' }
    })
    if (!saved) return fail(409, 'Bản lưu đã thay đổi trên thiết bị khác. Hãy tải bản mới nhất trước khi lưu lại.')
    return result({ revision: saved.etag, updatedAt })
  } catch {
    return fail(503, 'Chưa xác nhận được bản đồng bộ. Hãy giữ dữ liệu trên máy và kiểm tra lại sau.')
  }
}
