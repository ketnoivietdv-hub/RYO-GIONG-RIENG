import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dispatch} from './engine.mjs'

// The ledger is local to each test. Time, conditional writes and conflicts are controlled.
const start = Date.parse('2026-10-01T09:00:00+07:00')
const minute = 60_000
const privateNote = 'Chỉ báo người nhận chuyến: gặp ở cổng màu tím.'
const buyList = '2kg gạo, 1 lốc sữa'
function fakeBucket() {
  let key, raw, etag, writes = 0, pending
  return {
    get writes() { return writes },
    beforeNextWrite(fn) { pending = fn },
    async get(name) {
      if (!raw) return null
      assert.equal(name, key)
      const value = raw
      return {etag, json:async () => JSON.parse(value)}
    },
    async put(name, value, {onlyIf, httpMetadata}) {
      assert.equal(httpMetadata.cacheControl, 'private, no-store')
      assert.ok(onlyIf instanceof Headers)
      // Let another request commit between this request's snapshot read and CAS.
      if (pending) {
        const next = pending
        pending = null
        await next()
      }
      if (onlyIf.get('If-None-Match') === '*') {
        if (raw) return null
      } else if (!etag || onlyIf.get('If-Match') !== '"'+etag+'"') return null
      key = name
      raw = value
      etag = 'v'+ ++writes
      return {etag}
    }
  }
}
const admin = (bucket,action='list',data={},now=start) =>
  dispatch({action,...data},true,bucket,now)
const driver = (bucket,d,action='me',data={},now=start) =>
  dispatch({action,code:d.code,...(action==='me'?{}:{id:d.id,version:d.version}),...data},false,bucket,now)
const team = (bucket,m,action='list',data={},now=start) =>
  dispatch({action,code:m.code,...(action==='list'?{}:{teamVersion:m.version}),...data},'team',bucket,now)
const target = d => ({id:d.id,version:d.version})
const rejected = (reply,...statuses) => assert.rejects(reply,err =>
  err instanceof Error && !!err.message && statuses.includes(err.status))
const noLeak = (reply,...terms) => {
  const text=JSON.stringify(reply)
  for (const value of terms) assert.ok(!text.includes(value),'restricted data in response')
}
const senderPhone = '0912000111'
const receiverPhone = '0987000222'
const job = (changes={}) => ({
  requestId:crypto.randomUUID(), from:'Khu chợ', to:'Khu trường học',
  senderPhone, receiverPhone, contents:buyList,
  details:privateNote, fare:24000, rate:2000, minutes:10, ...changes
})
const post = (b,changes={},at=start) => admin(b,'offerPost',job({teamId:null,...changes}),at)
const byId = (rows,id) => rows.find(r=>r.id===id)
const offers = reply => reply.offers || []
const clocks = (o,at) => {
  assert.equal(o.created, at)
  assert.equal(o.expires, at+10*minute)
}
async function addDriver(b,name,ready=true) {
  const {issued}=await admin(b,'add',{name})
  const d={code:issued.code,id:issued.id}
  d.version=(await driver(b,d)).driver.version
  if(ready)d.version=(await driver(b,d,'status',{status:'free'})).driver.version
  return d
}
async function addTeam(b,name,members,rights=['broadcast']) {
  const saved=await admin(b,'teamSave',{name,members:members.map(d=>d.id),rights})
  const {id,code}=saved.issuedTeam
  return {...byId(saved.teams,id),code}
}
async function prepare() {
  const b=fakeBucket()
  const a=await addDriver(b,'Tài xế A')
  const z=await addDriver(b,'Tài xế B')
  return {b,a,z}
}
async function groups(rights=['broadcast','done','cancel','status']) {
  const f=await prepare()
  const first=await addTeam(f.b,'Nhóm một',[f.a],rights)
  const other=await addTeam(f.b,'Nhóm hai',[f.z],['broadcast','done','cancel'])
  return {...f,first,other}
}
async function take(b,d,offer,now=start+1000) {
  const reply=await driver(b,d,'offerTake',{offerId:offer.id},now)
  assert.equal(reply.driver.status,'outside')
  const {currentOffer}=await driver(b,d,'me',{},now)
  assert.equal(currentOffer.id,offer.id)
  return {...d,version:reply.driver.version}
}

test('posting requires a free driver within the selected audience, including for teams',async()=>{
  const b=fakeBucket()
  await rejected(post(b),400,409)
  const off=await addDriver(b,'Ngoài ca',false)
  const m=await addTeam(b,'Chưa vào ca',[off])
  await addDriver(b,'Nhóm ngoài')
  const writes=b.writes
  await rejected(post(b,{teamId:m.id}),400,409)
  await rejected(team(b,m,'offerPost',job()),400,409)
  assert.equal(b.writes,writes)
  const [o]=(await post(b)).offers
  assert.equal(o.state,'open')
  const me=await driver(b,off)
  assert.equal(offers(me).length,0)
  assert.equal(me.currentOffer,null)
  noLeak(me,o.id,privateNote)
})

test('public route, duration, rate, fare and note are validated before committing',async()=>{
  const {b}=await prepare()
  const writes=b.writes
  for(const invalid of [
    {from:''},{to:'   '},{to:'a'.repeat(71)},{from:'b'.repeat(71)},
    {from:'Chợ 0900000000'},{to:'0900000000 gần trường'},{details:'c'.repeat(301)},
    {contents:'c'.repeat(201)},{contents:'Gọi 0901234567 lấy gạo'},
    {senderPhone:''},{receiverPhone:'   '},{senderPhone:'12'},{receiverPhone:'abcdefghij'},
    {senderPhone:'0900 000 000 extra'},{fare:-1},{fare:0.5},{fare:'20000'},{rate:1500},{rate:-1},{minutes:7},{minutes:0}
  ])await rejected(post(b,invalid),400)
  assert.equal(b.writes,writes)
  assert.equal((await admin(b)).offers.length,0)
  const created=await post(b,{from:'x'.repeat(70),to:'y'.repeat(70),details:'z'.repeat(300),fare:0,rate:null,
    senderPhone:'+84 912 000 111',receiverPhone:'0987.000.222'})
  assert.equal(created.offers[0].fare,0)
  assert.equal(created.offers[0].rate,null)
  assert.equal(created.offers[0].contents,buyList)
  assert.equal(created.offers[0].senderPhone,senderPhone)
  assert.equal(created.offers[0].receiverPhone,receiverPhone)
})

test('buy contents stay on waiting cards for shippers and on office records',async()=>{
  const {b,a}=await prepare()
  const empty=(await post(b,{contents:''})).offers[0]
  assert.equal(empty.contents,'')
  const [o]=(await post(b)).offers
  assert.equal(o.contents,buyList)
  const waiting=await driver(b,a)
  const card=byId(waiting.offers,o.id)
  assert.equal(card.contents,buyList)
  assert.equal(card.details,undefined)
  noLeak(waiting,privateNote,senderPhone,receiverPhone)
  const own=await driver(b,await take(b,a,o),'me',{},start+2000)
  assert.equal(own.currentOffer.contents,buyList)
  assert.equal(own.currentOffer.details,privateNote)
  const office=await admin(b,'list',{},start+2000)
  assert.equal(byId(office.offers,o.id).contents,buyList)
})

test('owner broadcast shows only open jobs to free drivers and keeps details private until claim',async()=>{
  const {b,a,z}=await prepare()
  const [o]=(await post(b)).offers
  assert.ok(o.id && o.ref && o.createdBy)
  assert.equal(o.teamId,null)
  assert.equal(o.details,privateNote)
  assert.equal(o.senderPhone,senderPhone)
  assert.equal(o.receiverPhone,receiverPhone)
  assert.equal(o.state,'open')
  clocks(o,start)
  for(const person of [a,z]){
    const view=await driver(b,person)
    const card=byId(view.offers,o.id)
    assert.equal(card.from,o.from)
    assert.equal(card.to,o.to)
    assert.equal(card.contents,buyList)
    assert.equal(card.fare,o.fare)
    assert.equal(card.rate,o.rate)
    assert.equal(view.currentOffer,null)
    noLeak(view,privateNote,senderPhone,receiverPhone,a.code,z.code)
  }
  const active=await take(b,a,o)
  const own=await driver(b,active,'me',{},start+2000)
  assert.equal(own.currentOffer.details,privateNote)
  assert.equal(own.currentOffer.senderPhone,senderPhone)
  assert.equal(own.currentOffer.receiverPhone,receiverPhone)
  assert.equal(own.currentOffer.state,'taken')
  assert.equal(offers(own).length,0)
  const next=await driver(b,z,'me',{},start+2000)
  assert.equal(offers(next).length,0)
  assert.equal(next.currentOffer,null)
  noLeak(next,privateNote,senderPhone,receiverPhone,a.id)
  const state=await admin(b,'list',{},start+2000)
  assert.equal(state.offers[0].driverId,a.id)
  assert.equal(state.offers[0].driverName,'Tài xế A')
  assert.equal(state.offers[0].taken,start+1000)
  assert.equal(state.offers[0].details,privateNote)
})

test('owner can assign a free driver on post; others never see the offer',async()=>{
  const {b,a,z}=await prepare()
  await rejected(post(b,{driverId:'not-a-uuid'}),400)
  const idle=await addDriver(b,'Chưa vào ca',false)
  await rejected(post(b,{driverId:idle.id}),409)
  const [o]=(await post(b,{driverId:a.id,prioritySeconds:20})).offers
  assert.equal(o.state,'taken')
  assert.equal(o.driverId,a.id)
  assert.equal(o.driverName,'Tài xế A')
  assert.equal(o.prioritySeconds,0)
  assert.equal(o.taken,start)
  const own=await driver(b,a)
  assert.equal(own.driver.status,'outside')
  assert.equal(own.currentOffer.id,o.id)
  assert.equal(own.currentOffer.senderPhone,senderPhone)
  assert.equal(own.currentOffer.details,privateNote)
  assert.equal(offers(own).length,0)
  const other=await driver(b,z)
  assert.equal(other.currentOffer,null)
  assert.equal(offers(other).length,0)
  noLeak(other,privateNote,senderPhone,a.id)
  await rejected(driver(b,z,'offerTake',{offerId:o.id}),409)
  await rejected(post(b,{driverId:a.id}),409)
})

test('manager can assign only an idle member of own team',async()=>{
  const {b,a,z,first,other}=await groups()
  await rejected(team(b,first,'offerPost',job({driverId:z.id})),409)
  await rejected(post(b,{teamId:first.id,driverId:z.id}),409)
  const [o]=(await team(b,first,'offerPost',job({driverId:a.id}))).offers
  assert.equal(o.state,'taken')
  assert.equal(o.driverId,a.id)
  assert.equal(o.teamId,first.id)
  const listed=(await admin(b)).offers.find(row=>row.id===o.id)
  assert.ok(listed.authorTeam)
  assert.equal(listed.createdBy,first.name)
  const own=await driver(b,a)
  assert.equal(own.currentOffer.id,o.id)
  noLeak(await driver(b,z),privateNote,senderPhone)
  await rejected(team(b,other,'offerPost',job({driverId:a.id})),409)
})

test('assign alone grants no broadcast access; a stale team version cannot publish',async()=>{
  const {b,a,first}=await groups(['assign'])
  const scoped=(await post(b,{teamId:first.id})).offers[0]
  const view=await team(b,first)
  assert.equal(offers(view).length,0)
  noLeak(view,privateNote,scoped.id)
  await rejected(team(b,first,'offerPost',job()),403)
  await rejected(team(b,first,'offerWithdraw',{offerId:scoped.id}),403)
  await rejected(driver(b,a,'offerPost',job()),403)
  await rejected(driver(b,a,'offerWithdraw',{offerId:scoped.id}),403)
  await admin(b,'teamSave',{...target(first),members:first.members,name:first.name,rights:['broadcast']})
  await rejected(team(b,first,'offerPost',job()),409)
})

test('manager posts only to own team; no competing team sees the offer or can take action',async()=>{
  const {b,a,z,first,other}=await groups()
  const [o]=(await team(b,first,'offerPost',job())).offers
  assert.equal(o.teamId,first.id)
  assert.equal(o.teamName,first.name)
  assert.equal(o.details,privateNote)
  const office=await admin(b)
  assert.equal(byId(office.offers,o.id).details,privateNote)
  const card=await driver(b,a)
  assert.ok(byId(card.offers,o.id))
  noLeak(card,privateNote)
  for(const restricted of [await driver(b,z),await team(b,other)]){
    assert.equal(offers(restricted).length,0)
    noLeak(restricted,o.id,privateNote,o.from,o.to)
  }
  const writes=b.writes
  await rejected(driver(b,z,'offerTake',{offerId:o.id}),403,404,409)
  await rejected(team(b,other,'offerWithdraw',{offerId:o.id}),403,404,409)
  assert.equal(b.writes,writes)
  await take(b,a,o)
  await rejected(team(b,other,'offerFinish',{offerId:o.id}),403,404,409)
  await rejected(team(b,other,'offerCancel',{offerId:o.id}),403,404,409)
  await rejected(driver(b,z,'offerFinish',{offerId:o.id}),403,404,409)
  await rejected(driver(b,z,'offerCancel',{offerId:o.id}),403,404,409)
  const owner=await team(b,first,'list',{},start+2000)
  assert.equal(byId(owner.offers,o.id).details,privateNote)
  noLeak(await team(b,other),privateNote,o.id)
  await team(b,first,'offerFinish',{offerId:o.id},start+3000)
  assert.equal((await admin(b)).offers[0].state,'done')
})

test('owner-scoped broadcast never reveals private delivery notes to a non-originating manager',async()=>{
  const {b,a,first,other}=await groups()
  const [o]=(await post(b,{teamId:first.id})).offers
  assert.ok(byId((await driver(b,a)).offers,o.id))
  noLeak(await team(b,first),privateNote)
  noLeak(await team(b,other),privateNote,o.id)
  await take(b,a,o)
  noLeak(await team(b,first),privateNote)
  noLeak(await team(b,other),privateNote,o.id)
})

test('request id retries, including concurrent submissions, cannot create duplicate offers',async()=>{
  const {b}=await prepare()
  const payload=job({teamId:null})
  let concurrent
  b.beforeNextWrite(async()=>{concurrent=await admin(b,'offerPost',payload)})
  const retry=async()=>{
    try{await admin(b,'offerPost',payload)}catch(e){assert.equal(e.status,409)}
  }
  await retry()
  assert.ok(concurrent)
  await retry()
  const {offers:rows}=await admin(b)
  assert.equal(rows.length,1)
  assert.equal(rows[0].id,concurrent.offers[0].id)
  await admin(b,'offerWithdraw',{offerId:rows[0].id})
  await retry()
  const after=await admin(b)
  assert.equal(after.offers.length,1)
  assert.equal(after.offers[0].state,'cancelled')
})

test('two drivers race for one offer: exactly one winner, private details only for winner',async()=>{
  const {b,a,z}=await prepare()
  const [o]=(await post(b)).offers
  let winner
  b.beforeNextWrite(async()=>{winner=await driver(b,z,'offerTake',{offerId:o.id},start+500)})
  await rejected(driver(b,a,'offerTake',{offerId:o.id},start+1000),409)
  assert.equal(winner.driver.status,'outside')
  const after=await admin(b,'list',{},start+2000)
  assert.equal(byId(after.offers,o.id).driverId,z.id)
  assert.equal(byId(after.drivers,a.id).status,'free')
  assert.equal(byId(after.drivers,z.id).status,'outside')
  noLeak(await driver(b,a),privateNote)
  assert.equal((await driver(b,z)).currentOffer.details,privateNote)
})

test('withdrawal wins an in-flight claim; closed offer cannot be taken or completed',async()=>{
  const {b,a,first}=await groups()
  const [o]=(await team(b,first,'offerPost',job())).offers
  b.beforeNextWrite(()=>team(b,first,'offerWithdraw',{offerId:o.id}))
  await rejected(driver(b,a,'offerTake',{offerId:o.id}),409)
  const office=await admin(b)
  assert.equal(office.offers[0].state,'cancelled')
  assert.equal(byId(office.drivers,a.id).status,'free')
  assert.equal(byId(office.drivers,a.id).outside.length,0)
  await rejected(admin(b,'offerFinish',{offerId:o.id}),409)
  noLeak(await driver(b,a),privateNote,o.id)
})

test('expiry uses server time: never claim expired work, never expire a taken trip',async()=>{
  const {b,a}=await prepare()
  const [o]=(await post(b,{minutes:5})).offers
  assert.equal(o.expires,start+5*minute)
  assert.ok(byId((await driver(b,a,'me',{},o.expires-1)).offers,o.id))
  await rejected(driver(b,a,'offerTake',{offerId:o.id},o.expires),409,410)
  const late=await driver(b,a,'me',{},o.expires+1)
  assert.equal(offers(late).length,0)
  noLeak(late,privateNote,o.id)
  const office=await admin(b,'list',{},o.expires+1)
  assert.equal(byId(office.offers,o.id).state,'expired')
  const when=o.expires+minute
  const next=await post(b,{minutes:15,details:'Chuyến tiếp theo'},when)
  const fresh=next.offers.find(o=>o.state==='open')
  assert.equal(fresh.expires,when+15*minute)
  const active=await take(b,a,fresh,when+1)
  assert.equal((await driver(b,active,'me',{},fresh.expires+1)).currentOffer.id,fresh.id)
  await driver(b,active,'offerFinish',{offerId:fresh.id},fresh.expires+2)
  assert.equal(byId((await admin(b,'list',{},fresh.expires+3)).offers,fresh.id).state,'done')
})

test('busy driver, stale version and generic status commands cannot change active offer ownership',async()=>{
  const {b,a,first}=await groups()
  const [o]=(await post(b)).offers
  const rest=(await driver(b,a,'status',{status:'break'})).driver
  await rejected(driver(b,a,'offerTake',{offerId:o.id}),409)
  await rejected(driver(b,{...a,version:rest.version},'offerTake',{offerId:o.id}),403,409)
  const free=(await admin(b,'status',{...target(rest),status:'free'})).drivers
  const fresh={...a,version:byId(free,a.id).version}
  await rejected(driver(b,a,'offerTake',{offerId:o.id}),409)
  const active=await take(b,fresh,o)
  const change={...target(active),status:'free',count:1}
  await rejected(driver(b,active,'status',{status:'free',count:1}),409)
  await rejected(admin(b,'status',change),409)
  await rejected(team(b,first,'status',change),409)
  await rejected(driver(b,fresh,'offerFinish',{offerId:o.id}),409)
  await rejected(admin(b,'offerWithdraw',{offerId:o.id}),409)
  assert.equal((await driver(b,a)).currentOffer.id,o.id)
  const live=byId((await admin(b)).drivers,a.id)
  assert.equal(live.outside.length,0)
  assert.equal(live.status,'outside')
})

test('driver finish creates one outside charge and its configured commission; replay never bills twice',async()=>{
  const {b,a}=await prepare()
  await admin(b,'managerSave',{commissionVersion:0,manager:{
    name:'Đối soát thử',members:[],all:true,flow:'ryo',mode:'flat',low:300,high:800
  }})
  const [o]=(await post(b)).offers
  const active=await take(b,a,o)
  const closed=start+4*minute
  await driver(b,active,'offerFinish',{offerId:o.id},closed)
  await rejected(driver(b,active,'offerFinish',{offerId:o.id},closed+1),409)
  await rejected(admin(b,'offerFinish',{offerId:o.id},closed+1),409)
  const office=await admin(b,'list',{},closed+2)
  const d=byId(office.drivers,a.id)
  assert.equal(d.status,'free')
  assert.equal(d.outside.length,1)
  assert.equal(d.outside[0].count,1)
  assert.equal(d.outside[0].offerRef,o.ref)
  assert.equal(d.outside[0].rate,2000)
  assert.equal(d.outside[0].share.amount,800)
  assert.equal(d.outside[0].collected,null)
  assert.equal(d.orders.length,0)
  assert.equal(office.offers[0].state,'done')
  assert.equal(office.offers[0].closed,closed)
  const me=await driver(b,a,'me',{},closed+3)
  assert.equal(me.currentOffer,null)
  assert.equal(me.driver.outsideToday,1)
  noLeak(me,privateNote,'Đối soát thử')
})

test('concurrent owner and driver completion still writes exactly one trip, unpriced when rate is null',async()=>{
  const {b,a}=await prepare()
  const [o]=(await post(b,{rate:null,fare:null,minutes:30})).offers
  assert.equal(o.expires,start+30*minute)
  const active=await take(b,a,o)
  b.beforeNextWrite(()=>admin(b,'offerFinish',{offerId:o.id},start+2000))
  await rejected(driver(b,active,'offerFinish',{offerId:o.id},start+3000),409)
  const d=byId((await admin(b)).drivers,a.id)
  assert.equal(d.outside.length,1)
  assert.equal(d.outside[0].rate,null)
  assert.equal(d.outside[0].count,1)
  assert.equal(d.outside[0].offerRef,o.ref)
})

for(const actor of ['driver','owner','manager'])test(actor+' cancellation returns driver to free with no billable trip',async()=>{
  const {b,a,first}=await groups()
  const [o]=(await team(b,first,'offerPost',job({rate:1000}))).offers
  const active=await take(b,a,o)
  const payload={offerId:o.id}
  if(actor==='driver')await driver(b,active,'offerCancel',payload,start+2000)
  if(actor==='owner')await admin(b,'offerCancel',payload,start+2000)
  if(actor==='manager')await team(b,first,'offerCancel',payload,start+2000)
  const data=await admin(b,'list',{},start+3000)
  const d=byId(data.drivers,a.id)
  assert.equal(d.status,'free')
  assert.equal(d.outside.reduce((n,t)=>n+t.count,0),0)
  assert.ok(d.outside.every(t=>!t.share?.amount&&!t.collected))
  assert.equal(data.offers[0].state,'cancelled')
  const me=await driver(b,a,'me',{},start+4000)
  assert.equal(me.currentOffer,null)
  assert.equal(me.driver.outsideToday,0)
  noLeak(me,privateNote)
})

test('broadcast alone cannot close work; removing broadcast revokes offer access despite done and cancel rights',async()=>{
  const {b,a,first}=await groups(['broadcast'])
  const [o]=(await team(b,first,'offerPost',job())).offers
  await take(b,a,o)
  for(const action of ['offerFinish','offerCancel'])await rejected(team(b,first,action,{offerId:o.id}),403)
  const change=await admin(b,'teamSave',{...target(first),name:first.name,members:first.members,rights:['done','cancel']})
  const next={...byId(change.teams,first.id),code:first.code}
  noLeak(await team(b,next),o.id,privateNote)
  for(const action of ['offerFinish','offerCancel'])await rejected(team(b,next,action,{offerId:o.id}),403)
  assert.equal((await admin(b)).offers[0].state,'taken')
})

test('concurrent team revocation prevents the in-flight manager post from being committed',async()=>{
  const {b,first}=await groups()
  b.beforeNextWrite(()=>admin(b,'teamRevoke',target(first)))
  await rejected(team(b,first,'offerPost',job()),401)
  assert.equal((await admin(b)).offers.length,0)
})

test('only current group members can claim and manager does not select an external team',async()=>{
  const {b,a,z,first,other}=await groups()
  await rejected(team(b,first,'offerPost',job({teamId:other.id})),403)
  await rejected(team(b,first,'broadcast',{...target(a),ref:'INJECT'}),403)
  const [o]=(await team(b,first,'offerPost',job())).offers
  b.beforeNextWrite(()=>admin(b,'teamSave',{...target(first),name:first.name,members:[],rights:first.rights}))
  await rejected(driver(b,a,'offerTake',{offerId:o.id}),409)
  noLeak(await driver(b,a),o.id,privateNote)
  noLeak(await driver(b,z),o.id,privateNote)
  assert.equal((await admin(b)).offers[0].state,'open')
})

test('revocation withdraws pending offers permanently and active deliveries remain finishable',async()=>{
  const {b,a,first}=await groups()
  const [o]=(await team(b,first,'offerPost',job())).offers
  const [pending]=(await team(b,first,'offerPost',job())).offers
  const courier=await take(b,a,o)
  const revoked=await admin(b,'teamRevoke',target(first),start+2000)
  assert.equal(byId(revoked.offers,pending.id).state,'cancelled')
  assert.equal(byId(revoked.offers,pending.id).details,'')
  assert.equal(byId(revoked.offers,pending.id).senderPhone,'')
  assert.equal(byId(revoked.offers,pending.id).receiverPhone,'')
  await admin(b,'teamRotate',target(byId(revoked.teams,first.id)),start+3000)
  const done=await driver(b,courier,'offerFinish',{offerId:o.id},start+4000)
  assert.equal(done.driver.outsideToday,1)
  noLeak(done,privateNote,pending.id)
  noLeak(await admin(b),privateNote)
})

test('trip amount can be confirmed later but manual count cannot double a completed broadcast',async()=>{
  const {b,a}=await prepare()
  const [o]=(await post(b,{rate:null})).offers
  const courier=await take(b,a,o)
  await rejected(driver(b,courier,'offerFinish',{offerId:o.id,count:2}),403)
  await driver(b,courier,'offerFinish',{offerId:o.id})
  const d=byId((await admin(b)).drivers,a.id)
  const args={...target(d),trip:d.outside[0].id,rate:2000}
  await rejected(admin(b,'outsideRate',{...args,count:2}),409)
  const charged=await admin(b,'outsideRate',{...args,count:1})
  assert.equal(charged.offers[0].rate,2000)
  assert.equal(byId(charged.drivers,a.id).outside[0].count,1)
})

test('owner and manager can edit an open offer; driver sees the new route',async()=>{
  const {b,a,first}=await groups()
  const [o]=(await post(b)).offers
  const edited=await admin(b,'offerEdit',{offerId:o.id,from:'Chợ mới',to:'Bến mới',contents:'1kg đường',
    senderPhone,receiverPhone,details:privateNote,fare:26000,rate:2000,rateMode:'flat',rateBps:null})
  const row=edited.offers.find(x=>x.id===o.id)
  assert.equal(row.from,'Chợ mới')
  assert.equal(row.to,'Bến mới')
  assert.equal(row.contents,'1kg đường')
  assert.equal(row.fare,26000)
  const card=(await driver(b,a)).offers.find(x=>x.id===o.id)
  assert.equal(card.from,'Chợ mới')
  assert.equal(card.to,'Bến mới')
  assert.equal(card.contents,'1kg đường')
  const [mine]=(await team(b,first,'offerPost',job())).offers
  await team(b,first,'offerEdit',{offerId:mine.id,from:'Khu nhóm',to:'Cổng nhóm',contents:buyList,
    senderPhone,receiverPhone,details:privateNote,fare:24000,rate:1000,rateMode:'flat',rateBps:null})
  assert.equal(byId((await admin(b)).offers,mine.id).from,'Khu nhóm')
  await rejected(driver(b,a,'offerEdit',{offerId:o.id,from:'X',to:'Y',contents:buyList,senderPhone,receiverPhone,details:'',fare:1,rate:1}),403)
})

test('delete removes the offer from the ledger, including a taken job',async()=>{
  const {b,a,z}=await prepare()
  const [open]=(await post(b)).offers
  await admin(b,'offerDelete',{offerId:open.id})
  assert.equal((await admin(b)).offers.find(x=>x.id===open.id),undefined)
  const [live]=(await post(b)).offers
  const courier=await take(b,a,live)
  await admin(b,'offerDelete',{offerId:live.id})
  const office=await admin(b)
  assert.equal(office.offers.find(x=>x.id===live.id),undefined)
  const d=byId(office.drivers,a.id)
  assert.equal(d.status,'free')
  assert.equal(d.offerRef,undefined)
  assert.equal(d.outside.length,0)
  const me=await driver(b,{...a,version:d.version})
  assert.equal(me.currentOffer,null)
  const [done]=(await post(b)).offers
  const runner=await take(b,z,done)
  await driver(b,runner,'offerFinish',{offerId:done.id},start+2000)
  const billed=byId((await admin(b)).drivers,z.id)
  assert.equal(billed.outside.length,1)
  await admin(b,'offerDelete',{offerId:done.id})
  const after=await admin(b)
  assert.equal(after.offers.find(x=>x.id===done.id),undefined)
  assert.equal(byId(after.drivers,z.id).outside.length,0)
})
