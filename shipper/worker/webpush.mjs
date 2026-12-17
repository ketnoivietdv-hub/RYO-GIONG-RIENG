// Web Push for a Worker with Web Crypto. The subscription URL is a capability.
// Never log the URL, auth secret, encrypted payload or private signing key.
const utf8 = new TextEncoder()
const curve = {name:'ECDH', namedCurve:'P-256'}
const signing = {name:'ECDSA', namedCurve:'P-256'}
const subject = 'https://shipper-ryo-giong-rieng.airysandpiper64.chatgpt.site/'
const base64url = bytes => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')
function decodeKey(text, size) {
  if (typeof text !== 'string' || text.length !== Math.ceil(size * 4 / 3) ||
      !/^[A-Za-z0-9_-]+$/.test(text)) throw Error()
  const bytes = Uint8Array.from(atob(text.replace(/-/g,'+').replace(/_/g,'/')), c=>c.charCodeAt(0))
  if (bytes.length !== size || base64url(bytes) !== text) throw Error()
  return bytes
}
function concat(...parts) {
  const result = new Uint8Array(parts.reduce((n,part)=>n+part.length,0))
  let offset = 0
  for (const part of parts) {
    result.set(part,offset)
    offset += part.length
  }
  return result
}

export async function createVapid() {
  const pair = await crypto.subtle.generateKey(signing,true,['sign','verify'])
  const raw = await crypto.subtle.exportKey('raw',pair.publicKey)
  return {
    publicKey:base64url(new Uint8Array(raw)),
    privateKey:await crypto.subtle.exportKey('jwk',pair.privateKey)
  }
}

function checkEndpoint(value) {
  if (typeof value !== 'string' || value.length > 4096 || !/^https:\/\/[!-~]+$/.test(value) ||
      /[#\\]/.test(value)) throw Error()
  const url = new URL(value)
  // Exact canonical form excludes aliases, explicit ports (including :443),
  // dot segments, userinfo and empty fragments before performing any request.
  if (url.href !== value || url.username || url.password || url.port) throw Error()
  const {hostname,pathname} = url
  if (/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.notify\.windows\.com$/.test(hostname)) {
    // WNS carries the opaque channel token as a single query parameter.
    if (!/^\/(?:w\/?)?$/.test(pathname) ||
        !/^\?token=(?:[A-Za-z0-9_~.+/=-]|%[0-9a-fA-F]{2})+$/.test(url.search)) throw Error()
  } else {
    if (value.includes('?')) throw Error()
    const valid = (hostname === 'fcm.googleapis.com' && /^\/(?:fcm\/send|wp)\/[A-Za-z0-9_:=-]+$/.test(pathname)) ||
      (hostname === 'updates.push.services.mozilla.com' && /^\/wpush\/v[12]\/[A-Za-z0-9_=-]+$/.test(pathname)) ||
      (hostname === 'web.push.apple.com' && /^\/[A-Za-z0-9_=-]+$/.test(pathname))
    if (!valid) throw Error()
  }
  return url
}

async function parseSubscription(sub) {
  try {
    const url = checkEndpoint(sub?.endpoint)
    const {p256dh,auth} = sub.keys
    const receiver = decodeKey(p256dh,65)
    const secret = decodeKey(auth,16)
    if (receiver[0] !== 4) throw Error()
    // Import verifies that the uncompressed point lies on P-256.
    const publicKey = await crypto.subtle.importKey('raw',receiver,curve,false,[])
    return {url,receiver,secret,publicKey,clean:{endpoint:url.href,keys:{p256dh,auth}}}
  } catch {
    throw Object.assign(Error('Đăng ký thông báo không hợp lệ hoặc trình duyệt chưa hỗ trợ.'),{status:400})
  }
}
export async function validateSubscription(sub) {
  return (await parseSubscription(sub)).clean
}

// RFC 8292. This signing key persists across messages. Each encrypted
// message below has a separate, one-time ECDH key and salt.
async function authorization(vapid,audience) {
  const key = vapid.privateKey
  const pub = base64url(concat(Uint8Array.of(4),decodeKey(key.x,32),decodeKey(key.y,32)))
  if (key.kty !== 'EC' || key.crv !== 'P-256' || pub !== vapid.publicKey) throw Error()
  const privateKey = await crypto.subtle.importKey('jwk',key,signing,false,['sign'])
  const encode = value => base64url(utf8.encode(JSON.stringify(value)))
  const claims = {aud:audience,exp:Math.floor(Date.now()/1000)+43200,sub:subject}
  const data = encode({typ:'JWT',alg:'ES256'})+'.'+encode(claims)
  const signature = await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},privateKey,utf8.encode(data))
  if (signature.byteLength !== 64) throw Error()
  return 'vapid t='+data+'.'+base64url(new Uint8Array(signature))+', k='+pub
}

async function hkdf(material,salt,info,bits) {
  const key = await crypto.subtle.importKey('raw',material,'HKDF',false,['deriveBits'])
  return crypto.subtle.deriveBits({name:'HKDF',hash:'SHA-256',salt,info},key,bits)
}

// RFC 8291 §3 and RFC 8188. One final record with a 16-byte GCM tag.
async function encrypt({receiver,secret,publicKey},payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw Error()
  const plain = utf8.encode(JSON.stringify(payload))
  if (!plain.length || plain.length > 3993) throw Error()
  const ephemeral = await crypto.subtle.generateKey(curve,true,['deriveBits'])
  const sender = new Uint8Array(await crypto.subtle.exportKey('raw',ephemeral.publicKey))
  const shared = await crypto.subtle.deriveBits({name:'ECDH',public:publicKey},ephemeral.privateKey,256)
  const info = concat(utf8.encode('WebPush: info\0'),receiver,sender)
  const ikm = await hkdf(shared,secret,info,256)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(ikm,salt,utf8.encode('Content-Encoding: aes128gcm\0'),128)
  const iv = await hkdf(ikm,salt,utf8.encode('Content-Encoding: nonce\0'),96)
  const aes = await crypto.subtle.importKey('raw',cek,'AES-GCM',false,['encrypt'])
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,tagLength:128},aes,concat(plain,Uint8Array.of(2)))
  // rs = 4096 (big endian), followed by the public-key length and key.
  return concat(salt,Uint8Array.of(0,0,16,0,65),sender,new Uint8Array(encrypted))
}

export async function sendWebPush(sub,vapid,payload,ttl=40,transport=fetch) {
  let timer
  try {
    if (!Number.isSafeInteger(ttl) || ttl < 0 || ttl > 2147483647) return 0
    const target = await parseSubscription(sub)
    const auth = await authorization(vapid,target.url.origin)
    const body = await encrypt(target,payload)
    const controller = new AbortController()
    const timeout = new Promise(resolve=>{
      timer = setTimeout(()=>{controller.abort(); resolve(null)},3000)
    })
    const response = await Promise.race([timeout,transport(target.url.href,{
      method:'POST',redirect:'manual',signal:controller.signal,
      headers:{Authorization:auth,TTL:String(ttl),Urgency:'high',
        'Content-Type':'application/octet-stream','Content-Encoding':'aes128gcm'},
      body
    })])
    if (!response || response.redirected) return 0
    if (response.body) await response.body.cancel().catch(()=>{})
    return Number.isInteger(response.status) ? response.status : 0
  } catch {
    return 0
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}
