import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createECDH,randomBytes,createPublicKey,verify,hkdfSync,createDecipheriv} from 'node:crypto'
import {createVapid,validateSubscription,sendWebPush} from './webpush.mjs'

// No service is contacted. The receiver deliberately uses node:crypto
// primitives rather than the Worker's Web Crypto implementation.
const endpoints = [
  'https://fcm.googleapis.com/fcm/send/a012:APA91-X_y',
  'https://fcm.googleapis.com/wp/test-endpoint',
  'https://updates.push.services.mozilla.com/wpush/v2/Test-Endpoint_99==',
  'https://web.push.apple.com/Q0-apple_test',
  'https://wns2-test01.notify.windows.com/w/?token=ABC%2Bxyz%2F123%3D'
]
function browser(endpoint=endpoints[0]) {
  const key = createECDH('prime256v1')
  const p256dh = key.generateKeys('base64url','uncompressed')
  const auth = randomBytes(16).toString('base64url')
  return {key,sub:{endpoint,keys:{p256dh,auth}}}
}
const decode = text=>Buffer.from(text,'base64url')
function decrypt(user,bytes) {
  const body = Buffer.from(bytes)
  assert.equal(body.readUInt32BE(16),4096)
  assert.equal(body[20],65)
  const salt = body.subarray(0,16)
  const server = body.subarray(21,86)
  assert.equal(server[0],4)
  const info = Buffer.concat([Buffer.from('WebPush: info\0'),user.key.getPublicKey(),server])
  const ikm = hkdfSync('sha256',user.key.computeSecret(server),decode(user.sub.keys.auth),info,32)
  const key = hkdfSync('sha256',ikm,salt,'Content-Encoding: aes128gcm\0',16)
  const nonce = hkdfSync('sha256',ikm,salt,'Content-Encoding: nonce\0',12)
  const decipher = createDecipheriv('aes-128-gcm',key,nonce)
  decipher.setAuthTag(body.subarray(-16))
  const record = Buffer.concat([decipher.update(body.subarray(86,-16)),decipher.final()])
  assert.equal(record.at(-1),2)
  return JSON.parse(record.subarray(0,-1).toString())
}
function checkAuthorization(header,endpoint,vapid) {
  const match = /^vapid t=([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+), k=([A-Za-z0-9_-]+)$/.exec(header)
  assert.ok(match,'missing VAPID JWT')
  const [,head,claims,signature,k] = match
  const raw = decode(k)
  assert.equal(k,vapid.publicKey)
  assert.equal(raw[0],4)
  assert.equal(raw.length,65)
  assert.equal(decode(signature).length,64)
  const key = createPublicKey({format:'jwk',key:{
    kty:'EC',crv:'P-256',x:raw.subarray(1,33).toString('base64url'),y:raw.subarray(33).toString('base64url')
  }})
  assert.ok(verify('sha256',Buffer.from(head+'.'+claims),{key,dsaEncoding:'ieee-p1363'},decode(signature)))
  assert.deepEqual(JSON.parse(decode(head)),{typ:'JWT',alg:'ES256'})
  const auth = JSON.parse(decode(claims))
  const now = Math.floor(Date.now()/1000)
  assert.equal(auth.aud,new URL(endpoint).origin)
  assert.equal(auth.sub,'https://shipper-ryo-giong-rieng.airysandpiper64.chatgpt.site/')
  assert.ok(auth.exp>now && auth.exp<=now+86400)
}

test('VAPID and encrypted Web Push are interoperable across supported endpoints',async()=>{
  const vapid = JSON.parse(JSON.stringify(await createVapid()))
  const payload = {type:'offer',title:'Đơn ngoài mới',id:'demo'}
  const headersSeen = new Set()
  for (const endpoint of endpoints) {
    const user = browser(endpoint)
    const sub = {...user.sub,expirationTime:null,extra:true,keys:{...user.sub.keys,extra:1}}
    assert.deepEqual(await validateSubscription(sub),user.sub)
    for (let attempt=0;attempt<2;attempt++) {
      let posted
      const status = await sendWebPush(sub,vapid,payload,undefined,async(url,init)=>{
        posted = {url,...init}
        return new Response(null,{status:201})
      })
      assert.equal(status,201)
      assert.equal(posted.url,endpoint)
      assert.equal(posted.method,'POST')
      assert.equal(posted.redirect,'manual')
      const headers = new Headers(posted.headers)
      assert.equal(headers.get('ttl'),'40')
      assert.equal(headers.get('urgency'),'high')
      assert.equal(headers.get('content-type'),'application/octet-stream')
      assert.equal(headers.get('content-encoding'),'aes128gcm')
      checkAuthorization(headers.get('authorization'),endpoint,vapid)
      assert.deepEqual(decrypt(user,posted.body),payload)
      const bytes = Buffer.from(posted.body)
      assert(!bytes.includes(Buffer.from(payload.title)))
      assert(!bytes.subarray(21,86).equals(decode(vapid.publicKey)))
      for (const field of [bytes.subarray(0,16),bytes.subarray(21,86)]) {
        const id = field.toString('hex')
        assert(!headersSeen.has(id),'salt or ephemeral key reused')
        headersSeen.add(id)
      }
      bytes[90]^=1
      assert.throws(()=>decrypt(user,bytes))
    }
  }
})

test('rejects invalid endpoints and invalid receiver keys without sending',async()=>{
  const {sub} = browser()
  const vapid = await createVapid()
  let calls = 0
  async function reject(candidate) {
    await assert.rejects(validateSubscription(candidate),e=>e.status===400 && !e.message.includes('https://'))
    assert.equal(await sendWebPush(candidate,vapid,{},40,()=>{calls++}),0)
  }
  for (const endpoint of [
    undefined,null,{},'', 'https://127.0.0.1/fcm/send/a',
    'http://fcm.googleapis.com/fcm/send/a',
    'https://@fcm.googleapis.com/fcm/send/a',
    'https://user:pass@fcm.googleapis.com/fcm/send/a',
    'https://fcm.googleapis.com:443/fcm/send/a',
    'https://fcm.googleapis.com:1234/fcm/send/a',
    'https://fcm.googleapis.com/fcm/send/../a',
    'https://fcm.googleapis.com/v1/projects/test',
    'https://fcm.googleapis.com.evil.test/fcm/send/a',
    'https://updates.push.services.mozilla.com/another/path',
    'https://web.push.apple.com/some/path',
    'https://evilnotify.windows.com/w/?token=fake',
    'https://x.y.notify.windows.com/w/?token=fake',
    'https://wns2-abc.notify.windows.com.evil.test/w/?token=fake',
    endpoints[4]+'&target=example',endpoints[0]+'?',endpoints[0]+'?a=1',
    endpoints[0]+'#',endpoints[0]+'#fragment',endpoints[0]+'\n',endpoints[0]+'a'.repeat(4096)
  ]) await reject({...sub,endpoint})
  await reject(null)
  await reject({endpoint:endpoints[0]})
  const badPoint = Buffer.alloc(65)
  badPoint[0]=4
  for (const bad of [
    {p256dh:null},{p256dh:sub.keys.p256dh.slice(1)},
    {p256dh:badPoint.toString('base64url')},{p256dh:Buffer.alloc(65).toString('base64url')},
    {auth:'a'},{auth:Buffer.alloc(15).toString('base64url')},{auth:sub.keys.auth+'=='},
    {auth:'!'+sub.keys.auth.slice(1)},{auth:'A'.repeat(21)+'B'}
  ]) await reject({...sub,keys:{...sub.keys,...bad}})
  assert.equal(calls,0)
})

test('does not follow redirects or retry ambiguous deliveries, preserves stale subscription status',async()=>{
  const {sub} = browser()
  const vapid = await createVapid()
  const attempts = []
  for (const status of [307,404,410,429,503]) {
    const actual = await sendWebPush(sub,vapid,{type:'offer'},17,async(url,options)=>{
      attempts.push({url,options})
      return new Response('ignored',{status,headers:{Location:'https://example.org/'}})
    })
    assert.equal(actual,status)
  }
  assert.equal(attempts.length,5)
  for (const {url,options} of attempts) {
    assert.equal(url,sub.endpoint)
    assert.equal(options.redirect,'manual')
    assert.equal(new Headers(options.headers).get('ttl'),'17')
    assert.ok(options.signal instanceof AbortSignal)
  }
  const broken = async()=>{throw Error('unreachable')}
  assert.equal(await sendWebPush(sub,vapid,{},15,broken),0)
})

test('rejects mismatched VAPID keys, malformed TTL and oversized single-record messages',async()=>{
  const {sub} = browser()
  const vapid = await createVapid()
  const other = await createVapid()
  const sizes = []
  const capture = async(_,options)=>{
    sizes.push(options.body.length)
    return new Response(null,{status:202})
  }
  assert.equal(await sendWebPush(sub,{...vapid,publicKey:other.publicKey},{},10,capture),0)
  for (const ttl of [-1,0.5,Infinity,'10'])assert.equal(await sendWebPush(sub,vapid,{},ttl,capture),0)
  const full = {x:'z'.repeat(3993-JSON.stringify({x:''}).length)}
  assert.equal(await sendWebPush(sub,vapid,{x:full.x+'a'},15,capture),0)
  assert.equal(await sendWebPush(sub,vapid,full,15,capture),202)
  assert.deepEqual(sizes,[4096])
})
