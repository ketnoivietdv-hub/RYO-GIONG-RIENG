import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
import {dispatch} from '../worker/engine.mjs'

// The Worker and the fixture share a per-test in-memory bucket. All outbound
// fetches terminate in a mock. Only routing metadata is recorded, never payloads.
const origin='https://courier.example'
function memoryBucket(){
  const objects=new Map()
  let sequence=0
  return {
    async get(name){
      const entry=objects.get(name)
      if(!entry)return null
      return {etag:entry.etag,json:async()=>JSON.parse(entry.body),text:async()=>entry.body}
    },
    async put(name,body,{onlyIf}={}){
      const prev=objects.get(name)
      if(onlyIf){
        const h=new Headers(onlyIf)
        if(h.get('If-None-Match')==='*'&&prev)return null
        if(h.has('If-Match')&&(!prev||h.get('If-Match')!=='"'+prev.etag+'"'))return null
      }
      const etag='mock-'+ ++sequence
      objects.set(name,{etag,body})
      return {etag}
    }
  }
}
async function subscription(){
  const pair=await crypto.subtle.generateKey({name:'ECDH',namedCurve:'P-256'},true,['deriveBits'])
  const raw=await crypto.subtle.exportKey('raw',pair.publicKey)
  return {
    endpoint:'https://fcm.googleapis.com/fcm/send/'+crypto.randomUUID(),
    keys:{p256dh:Buffer.from(raw).toString('base64url'),auth:Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('base64url')}
  }
}
function fixture(t,status=201){
  const env={BUCKET:memoryBucket()},posts=[]
  t.mock.method(globalThis,'fetch',async(url,options)=>{
    const h=new Headers(options.headers)
    posts.push({endpoint:String(url),method:options.method,redirect:options.redirect,
      ttl:Number(h.get('TTL')),type:h.get('Content-Type'),encoding:h.get('Content-Encoding'),
      signed:/^vapid t=\S+, k=\S+$/.test(h.get('Authorization')||'')})
    return new Response(null,{status})
  })
  const owner=(action='list',fields={})=>dispatch({action,...fields},true,env.BUCKET)
  async function post(path,body,expected=200,override={}){
    const jobs=[]
    const headers={'Content-Type':'application/json','X-Ryo-Dispatch':'1',Origin:origin,...override}
    const req=new Request(origin+path,{method:'POST',headers,body:JSON.stringify(body)})
    const res=await worker.fetch(req,env,{waitUntil:promise=>jobs.push(promise)})
    while(jobs.length)await Promise.all(jobs.splice(0))
    assert.equal(res.status,expected,path+' '+body.action)
    const data=await res.json()
    if(expected>=400)assert.deepEqual(Object.keys(data),['error'])
    return data
  }
  const alert=(driver,action,expected=200,override={})=>post('/api/alerts',{
    action,code:driver.code,...(action==='key'?{}:{subscription:driver.sub})
  },expected,override)
  async function courier(name){
    const {issued}=await owner('add',{name})
    const profile=await post('/api/shipper',{action:'me',code:issued.code})
    await post('/api/shipper',{action:'status',...issued,version:profile.driver.version,status:'free'})
    return {...issued,sub:await subscription()}
  }
  async function enable(d){
    const keys=await alert(d,'key')
    assert.deepEqual(Object.keys(keys),['publicKey'])
    assert.equal(Buffer.from(keys.publicKey,'base64url').length,65)
    assert.deepEqual(await alert(d,'subscribe'),{enabled:true})
    assert.deepEqual(await alert(d,'check'),{enabled:true})
    return keys.publicKey
  }
  return {posts,owner,post,alert,courier,enable}
}
function assertDelivery(list,sub){
  assert.equal(list.length,1,'one push expected')
  const [p]=list
  assert(p.endpoint===sub.endpoint,'wrong push recipient')
  assert.equal(p.method,'POST')
  assert.equal(p.redirect,'manual')
  assert(Number.isInteger(p.ttl)&&p.ttl>0&&p.ttl<=300,'invalid TTL or exceeds 5-minute offer')
  assert.equal(p.encoding,'aes128gcm')
  assert.equal(p.type,'application/octet-stream')
  assert(p.signed,'missing VAPID header')
}
function publicOnly(data,driver){
  const text=JSON.stringify(data)
  for(const secret of [driver.code,driver.sub.endpoint,driver.sub.keys.p256dh,driver.sub.keys.auth,'"privateKey"','"digest"'])
    assert(!text.includes(secret),'push capability or credential in API response')
}

test('alert actions require a driver code, matching origin and request marker',async t=>{
  const {alert,courier,posts}=fixture(t)
  const d=await courier('Thử quyền')
  for(const action of ['key','subscribe','check','test','unsubscribe']){
    await alert({...d,code:'invalid'},action,401)
    await alert(d,action,403,{Origin:'https://elsewhere.example'})
    await alert(d,action,403,{'X-Ryo-Dispatch':''})
  }
  await alert(d,'key')
  const invalid={...d.sub,endpoint:'https://unsupported.example/alerts'}
  await alert({...d,sub:invalid},'subscribe',400)
  assert.equal(posts.length,0)
})

test('subscription is private, can be turned off and is revoked by code rotation',async t=>{
  const {owner,post,alert,courier,enable,posts}=fixture(t)
  const d=await courier('Thử đăng ký')
  const key=await enable(d)
  assert.equal((await alert(d,'key')).publicKey,key)
  const listed=await owner()
  assert.equal(listed.drivers.find(row=>row.id===d.id).pushOn,true)
  publicOnly(listed,d)
  publicOnly(await post('/api/shipper',{action:'me',code:d.code}),d)
  assert.deepEqual(await alert(d,'unsubscribe'),{enabled:false})
  assert.deepEqual(await alert(d,'check'),{enabled:false})
  await enable(d)
  const {version}=(await owner()).drivers.find(row=>row.id===d.id)
  const rotated=await owner('rotate',{id:d.id,version})
  publicOnly(rotated,d)
  await alert(d,'check',401)
  assert.deepEqual(await alert({...d,code:rotated.issued.code},'check'),{enabled:false})
  assert.equal(posts.length,0)
})

test('manual test sends a signed, expiring notification once and throttles a second tap',async t=>{
  const {courier,enable,alert,posts}=fixture(t)
  const d=await courier('Thử báo')
  await enable(d)
  assert.deepEqual(await alert(d,'test'),{sent:true})
  await alert(d,'test',429)
  assertDelivery(posts,d.sub)
})

test('a gone push endpoint is automatically removed',async t=>{
  const {courier,enable,alert,posts}=fixture(t,410)
  const d=await courier('Thử hết hạn')
  await enable(d)
  assert.deepEqual(await alert(d,'test'),{sent:false})
  assertDelivery(posts,d.sub)
  assert.deepEqual(await alert(d,'check'),{enabled:false})
})

test('a group broadcast only notifies free opted-in members of that group',async t=>{
  const {owner,post,courier,enable,posts}=fixture(t)
  const free=await courier('Nhận tin'),busy=await courier('Đang bận')
  const other=await courier('Khác nhóm'),muted=await courier('Không bật báo')
  for(const d of [free,busy,other])await enable(d)
  const {version}=(await owner()).drivers.find(d=>d.id===busy.id)
  await owner('status',{id:busy.id,version,status:'outside'})
  await owner('teamSave',{name:'Nhóm khác',members:[other.id],rights:['broadcast']})
  const created=await owner('teamSave',{name:'Nhóm phát',members:[free.id,busy.id,muted.id],rights:['broadcast']})
  const {code,id}=created.issuedTeam
  const teamVersion=created.teams.find(row=>row.id===id).version
  const message={action:'offerPost',code,teamVersion,requestId:crypto.randomUUID(),
    from:'Khu chợ',to:'Khu trường học',senderPhone:'0912000111',receiverPhone:'0987000222',fare:20000,rate:1000,minutes:5,prioritySeconds:0}
  const result=await post('/api/team',message)
  assert.equal(result.offers.length,1)
  for(const d of [free,busy,other])publicOnly(result,d)
  assertDelivery(posts,free.sub)
  await post('/api/team',message,409)
  assert.equal(posts.length,1,'retry must not resend the alert')
})

async function unequalTeam(t){
  const fx=fixture(t)
  const {owner,courier,enable}=fx
  const a=await courier('Nhận trước'),b=await courier('Nhận sau')
  await Promise.all([enable(a),enable(b)])
  await owner('status',{id:b.id,version:2,status:'outside'})
  await owner('status',{id:b.id,version:3,status:'free',count:1})
  const created=await owner('teamSave',{name:'Nhóm có ưu tiên',members:[a.id,b.id],rights:['broadcast']})
  const postBody={action:'offerPost',code:created.issuedTeam.code,teamVersion:1,requestId:crypto.randomUUID(),
    from:'Chợ',to:'Bến xe',senderPhone:'0912000111',receiverPhone:'0987000222',rate:1000,minutes:5,prioritySeconds:20}
  return {...fx,a,b,postBody}
}
function holdRelease(t){
  let now=Date.parse('2026-10-01T02:00:00Z')
  const timers=[]
  const set=globalThis.setTimeout
  t.mock.method(Date,'now',()=>now)
  t.mock.method(globalThis,'setTimeout',(resolve,ms,...args)=>{
    if(ms>19000&&ms<21000){timers.push(()=>{now+=ms;resolve()});return 0}
    return set(resolve,ms,...args)
  })
  return async(posts)=>{
    for(let round=0;round<200&&(!timers.length||!posts.length);round++)
      await new Promise(resolve=>set(resolve,4))
    assert.equal(timers.length,1,'one scheduled second attempt')
    return timers[0]
  }
}
for(const action of ['release','take','withdraw','break','unsubscribe']){
  test('20s push wave rechecks eligibility and avoids duplicates on '+action,async t=>{
    const hold=holdRelease(t)
    const {a,b,post,posts,owner,alert,postBody}=await unequalTeam(t)
    const sent=post('/api/team',postBody)
    const release=await hold(posts)
    assertDelivery(posts,a.sub)
    const o=(await owner()).offers[0]
    assert.equal(o.priorityCount,1)
    assert.equal(o.priorityUntil,Date.now()+20000)
    if(action==='take')await post('/api/shipper',{action:'offerTake',id:a.id,code:a.code,version:2,offerId:o.id})
    if(action==='withdraw')await owner('offerWithdraw',{offerId:o.id})
    if(action==='break')await post('/api/shipper',{action:'status',id:a.id,code:a.code,version:2,status:'break'})
    if(action==='unsubscribe')await alert(b,'unsubscribe')
    assert.equal(posts.length,action==='break'?2:1)
    release()
    await sent
    await post('/api/shipper',{action:'me',code:b.code})
    if(action==='release'||action==='break')assertDelivery(posts.slice(1),b.sub)
    else assert.equal(posts.length,1)
  })
}

test('the same browser never receives on behalf of an earlier driver and stale logout is safe',async t=>{
  const {courier,enable,alert}=fixture(t)
  const a=await courier('Ca 1')
  const b={...await courier('Ca 2'),sub:a.sub}
  const k=await enable(a)
  assert.equal(k,await enable(b))
  assert.equal((await alert(a,'check')).enabled,false)
  await alert(a,'unsubscribe')
  assert.equal((await alert(b,'check')).enabled,true)
})

test('web app manifest, root-scoped worker and icons are available as browser assets',async()=>{
  const get=path=>worker.fetch(new Request(origin+path),{})
  const workerAsset=await get('/sw.js')
  assert.match(workerAsset.headers.get('content-type'),/javascript/)
  assert.match(workerAsset.headers.get('cache-control'),/no-store/)
  const manifest=await get('/manifest.webmanifest')
  assert.match(manifest.headers.get('content-type'),/manifest\+json/)
  const app=await manifest.json()
  assert.equal(app.scope,'/')
  assert.equal(app.display,'standalone')
  for(const item of app.icons){
    const res=await get(item.src)
    assert.equal(res.headers.get('content-type'),'image/png')
    const image=Buffer.from(await res.arrayBuffer())
    assert.equal(image.readUInt32BE(16)+'x'+image.readUInt32BE(20),item.sizes)
  }
})
