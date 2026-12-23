/**
 * Địa chỉ hai app. Bản dựng còn chuỗi giả (ryo.local); local.mjs và host.mjs
 * thay bằng origin thật lúc nạp. Không còn hostname ChatGPT Sites.
 */
export const PLACEHOLDER_OFFICE = 'https://van-phong.ryo.local'
export const PLACEHOLDER_SHIPPER = 'https://shipper.ryo.local'

export function parseOrigin(value, name) {
  if (typeof value !== 'string' || !value.trim()) throw Error('Thiếu '+name+'.')
  let url
  try { url = new URL(value.trim()) } catch { throw Error(name+' không phải URL hợp lệ.') }
  if (url.username || url.password || url.search || url.hash) throw Error(name+' không được chứa user, query hoặc hash.')
  if (url.pathname !== '/' && url.pathname !== '') throw Error(name+' phải là origin, không có đường dẫn.')
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw Error(name+' cần http hoặc https.')
  return url.origin
}

export function hostOrigins(env = process.env) {
  const office = parseOrigin(env.RYO_OFFICE_ORIGIN, 'RYO_OFFICE_ORIGIN')
  const driver = parseOrigin(env.RYO_SHIPPER_ORIGIN, 'RYO_SHIPPER_ORIGIN')
  if (office === driver) throw Error('RYO_OFFICE_ORIGIN và RYO_SHIPPER_ORIGIN phải khác nhau.')
  const allowHttp = env.RYO_ALLOW_HTTP === '1'
  if (!allowHttp && (new URL(office).protocol !== 'https:' || new URL(driver).protocol !== 'https:')) {
    throw Error('Host thật cần HTTPS. Chỉ đặt RYO_ALLOW_HTTP=1 khi thử trong LAN, không dùng Web Push.')
  }
  return Object.freeze({ office, driver })
}

export function requireBridge(value) {
  if (typeof value !== 'string' || value.length < 32 || value.length > 256) {
    throw Error('FLEET_BRIDGE cần 32–256 ký tự ngẫu nhiên, giống nhau trên hai app. Không đưa vào Git.')
  }
  if (/\s/.test(value)) throw Error('FLEET_BRIDGE không được chứa khoảng trắng.')
  return value
}

export function requireLoginKey(value, bridge) {
  if (typeof value !== 'string' || value.length < 12 || value.length > 256) {
    throw Error('OFFICE_LOGIN_KEY cần ít nhất 12 ký tự. Chỉ chủ văn phòng biết.')
  }
  if (value === bridge) throw Error('OFFICE_LOGIN_KEY phải khác FLEET_BRIDGE.')
  return value
}
