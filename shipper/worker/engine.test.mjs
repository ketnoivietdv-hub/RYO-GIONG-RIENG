import {test} from 'node:test'
import assert from 'node:assert/strict'
import {createHash} from 'node:crypto'
import {dispatch} from './engine.mjs'

const instant = Date.parse('2026-10-01T16:59:57.000Z')
const lost = (p, status) => assert.rejects(p, err => err instanceof Error && err.status === status && !!err.message)
function fakeBucket() {
  let data, etag, key, counter = 0
  return {
    get raw() { return data },
    get writes() { return counter },
    async get(name) {
      if (!data) return null
      assert.equal(name, key)
      const copy = data
      return { etag, json: async () => JSON.parse(copy) }
    },
    async put(name, body, {onlyIf, httpMetadata}) {
      assert.equal(httpMetadata.cacheControl, 'private, no-store')
      assert.ok(onlyIf instanceof Headers)
      if (onlyIf.get('If-None-Match') === '*') {
        if (data) return null
      } else if (!etag || onlyIf.get('If-Match') !== '"' + etag + '"') return null
      key = name
      data = body
      etag = 'v' + ++counter
      return {etag}
    }
  }
}

const target = d => ({ id:d.id, version:d.version })
const admin = (b, d, action, fields = {}, t=instant) =>
  dispatch({ action, ...(d ? target(d) : {}), ...fields }, true, b, t)
const self = (b, code, d, action, fields = {}, t=instant) =>
  dispatch({ action, code, ...(d ? target(d) : {}), ...fields }, false, b, t)
const add = (b, name='Nam') => admin(b, null, 'add', {name})
const list = async b => (await admin(b,null,'list')).drivers
const me = async (b,c,t=instant) => (await self(b,c,null,'me',{},t)).driver
const info = {ref:'GR_2026-a',fee:17000,cod:90000,pay:null}
async function fixture() {
  const b = fakeBucket()
  const {issued:{code},drivers:[d]} = await add(b)
  return {b,code,d}
}
async function onDuty() {
  const {b,code,d} = await fixture()
  const started = await self(b, code, d, 'status', {status:'free'})
  return {b,code,d:started.driver}
}

test('only admin gets initial code, storage holds just SHA-256 and no digest leaks', async () => {
  const {b,code,d} = await fixture()
  assert.equal(code.length,26)
  assert.match(code,/^[A-HJ-NP-Z2-9]+$/)
  assert.ok(!b.raw.includes(code))
  const digest = createHash('sha256').update(code).digest('hex')
  assert.ok(b.raw.includes(digest))
  const data = await admin(b,null,'list')
  assert.deepEqual(data,{now:instant,drivers:[d],managers:[],commissionVersion:0,teams:[],teamAudit:[],offers:[],shifts:[],
    audit:[{at:instant,by:'admin',actor:'Văn phòng',action:'add',driverId:d.id,driverName:d.name}],
    outsideRates:{low:1000,high:2000},pricing:{mode:'tiers',base:0,perKm:0,tiers:[]}})
  assert.deepEqual(d.events,[{at:instant,status:'off',by:'admin'}])
  assert.deepEqual(Object.keys(d).sort(),['id','name','status','since','events','enabled','version','orders','outside'].sort())
  const view = await me(b,code.toLowerCase())
  assert.deepEqual(Object.keys(view).sort(),['id','name','status','since','version','active','today','outsideToday'].sort())
  assert.ok(!JSON.stringify([data,view]).includes(code))
  assert.ok(!JSON.stringify([data,view]).includes(digest))
  assert.equal(b.writes,1)
})

test('invalid, missing, revoked, disabled and re-enabled codes are checked on every request',async()=>{
  const {b,d,code} = await onDuty()
  for (const c of [null,'',undefined,'A'.repeat(26),'O'.repeat(26),code+'2']) await lost(me(b,c),401)
  const reset = await admin(b,d,'rotate')
  await lost(me(b,code),401)
  const c2 = reset.issued.code
  assert.notEqual(c2,code)
  assert.equal((await me(b,c2)).id,d.id)
  const locked = (await admin(b,reset.drivers[0],'disable')).drivers[0]
  assert.equal(locked.enabled,false)
  assert.equal(locked.status,'off')
  await lost(me(b,c2),401)
  await lost(admin(b,locked,'rotate'),409)
  const reopened = await admin(b,locked,'enable')
  const c3 = reopened.issued.code
  assert.notEqual(c3,c2)
  assert.equal((await me(b,c3)).status,'off')
  await lost(me(b,c2),401)
  await lost(admin(b,reopened.drivers[0],'enable'),409)
})

test('office can permanently delete a locked driver; enabled or unpaid accounts stay',async()=>{
  const {b,d,code}=await fixture()
  await lost(admin(b,d,'purge'),409)
  const locked=(await admin(b,d,'disable')).drivers[0]
  const gone=await admin(b,locked,'purge')
  assert.equal(gone.drivers.length,0)
  assert.equal(gone.audit[0].action,'purge')
  assert.equal(gone.audit[0].driverName,'Nam')
  await lost(me(b,code),401)
  await lost(admin(b,locked,'enable'),404)
  const {b:owed,d:busy}=await onDuty()
  const billed=(await admin(owed,busy,'assign',info)).drivers[0]
  const finished=(await admin(owed,billed,'done',{ref:info.ref})).drivers[0]
  const held=(await admin(owed,finished,'disable')).drivers[0]
  await lost(admin(owed,held,'purge'),409)
  const cleared=(await admin(owed,held,'settle',{ref:info.ref})).drivers[0]
  const empty=await admin(owed,cleared,'purge')
  assert.equal(empty.drivers.length,0)
})

test('a driver cannot see or alter someone else, set amounts, or access admin actions',async()=>{
  const {b,code,d} = await onDuty()
  const other = (await add(b,'Minh')).drivers[1]
  for (const op of ['list','assign','settle','edit','erase','disable','enable','purge','add','cancel','rotate','outsideDrop'])
    await lost(self(b,code,d,op,{admin:true}),403)
  await lost(self(b,code,other,'status',{status:'free'}),403)
  for (const k of ['fee','cod','pay']) await lost(self(b,code,d,'status',{status:'ryo',[k]:0}),403)
  assert.equal((await me(b,code)).status,'free')
  assert.ok(!JSON.stringify(await me(b,code)).includes(other.id))
  assert.equal(b.writes,3)
})

test('shift statuses, no-ref Ryo trip, actor names, server clocks and version enforcement', async()=>{
  let {b,d,code} = await fixture()
  for (const s of ['ryo','break','outside']) await lost(self(b,code,d,'status',{status:s}),409)
  await lost(self(b,code,d,'status',{status:'unknown'}),400)
  const before=d
  const step=async (status,i)=>{
    const res=await self(b,code,d,'status',{status,now:123,since:456,...(d.status==='outside'?{count:1}:{})},instant+i)
    assert.equal(res.now,instant+i)
    assert.equal(res.driver.since,instant+i)
    assert.equal(res.driver.version,d.version+1)
    d=res.driver
  }
  await step('free',1)
  await lost(admin(b,before,'status',{status:'break'}),409)
  await step('ryo',2)
  assert.equal(d.active,null)
  await step('outside',3)
  await lost(self(b,code,d,'status',{status:'ryo'}),409)
  await step('break',4)
  await step('off',5)
  const [record] = await list(b)
  assert.equal(record.orders.length,0)
  assert.deepEqual(record.events.map(e=>e.status),['off','free','ryo','outside','break','off'])
  assert.equal(record.events.at(-1).by,'driver')
  assert.equal(record.events.at(-1).at,instant+5)
})

test('admin assigns a Ryo order, driver can only see its ref, then closes and settles by VN date',async()=>{
  const {b,d,code} = await onDuty()
  const assigned=(await admin(b,d,'assign',info,instant+1)).drivers[0]
  assert.deepEqual(assigned.orders[0],{...info,created:instant+1,closed:null,settled:null,state:'active'})
  const current=await me(b,code)
  assert.deepEqual(current.active,{ref:info.ref})
  for (const s of ['free','off','break','outside','ryo']) {
    await lost(self(b,code,current,'status',{status:s}),409)
    await lost(admin(b,current,'status',{status:s}),409)
  }
  await lost(admin(b,current,'disable'),409)
  await lost(admin(b,current,'settle',{ref:info.ref}),409)
  await lost(self(b,code,current,'done',{ref:'wrong'}),404)
  const updated=(await admin(b,current,'edit',{...info,fee:21000,pay:19000},instant+4)).drivers[0]
  const closed=(await self(b,code,updated,'done',{ref:info.ref.toLowerCase()},instant+1000)).driver
  assert.equal(closed.today,1)
  assert.equal(closed.status,'free')
  assert.equal(closed.active,null)
  assert.equal((await me(b,code,instant+3000)).today,0)
  const settled=(await admin(b,closed,'settle',{ref:info.ref},instant+2000)).drivers[0]
  assert.deepEqual(settled.orders[0],{...info,fee:21000,pay:19000,state:'done',created:instant+1,closed:instant+1000,settled:instant+2000})
  for (const op of ['edit','settle','cancel','done']) await lost(admin(b,settled,op,info),409)
})

test('self-recorded order needs money confirmation before settlement, including after deactivation',async()=>{
  const {b,d,code} = await onDuty()
  const ref=info.ref
  const active=(await self(b,code,d,'status',{status:'ryo',ref})).driver
  const [record]=await list(b)
  assert.deepEqual(record.orders[0],{ref,state:'active',fee:null,cod:null,pay:null,created:instant,closed:null,settled:null})
  const done=(await admin(b,active,'done',{ref})).drivers[0]
  await lost(admin(b,done,'settle',{ref}),409)
  const locked=(await admin(b,done,'disable')).drivers[0]
  const edited=(await admin(b,locked,'edit',info)).drivers[0]
  const settled=(await admin(b,edited,'settle',{ref})).drivers[0]
  assert.equal(settled.orders[0].settled,instant)
  assert.equal(settled.enabled,false)
})

test('cancellation frees driver without completion and strictly reserves the reference',async()=>{
  const {b,d,code} = await onDuty()
  const active=(await admin(b,d,'assign',info)).drivers[0]
  const cancelled=(await admin(b,active,'cancel',{ref:info.ref})).drivers[0]
  assert.equal(cancelled.status,'free')
  assert.equal(cancelled.orders[0].state,'cancelled')
  assert.equal(cancelled.orders[0].closed,instant)
  assert.equal((await me(b,code)).today,0)
  await lost(admin(b,cancelled,'edit',info),409)
  await lost(admin(b,cancelled,'settle',info),409)
  const other = (await add(b,'Thư')).drivers[1]
  const free=(await admin(b,other,'status',{status:'free'})).drivers[1]
  await lost(admin(b,free,'assign',{...info,ref:info.ref.toLowerCase()}),409)
})

test('erase removes a Ryo order from the roster, including cancelled leftovers',async()=>{
  const {b,d}=await onDuty()
  const active=(await admin(b,d,'assign',info)).drivers[0]
  const gone=(await admin(b,active,'erase',{ref:info.ref})).drivers[0]
  assert.equal(gone.orders.length,0)
  assert.equal(gone.status,'free')
  const again=(await admin(b,gone,'assign',info)).drivers[0]
  const cancelled=(await admin(b,again,'cancel',{ref:info.ref})).drivers[0]
  const cleared=(await admin(b,cancelled,'erase',{ref:info.ref})).drivers[0]
  assert.equal(cleared.orders.length,0)
  await lost(admin(b,cleared,'erase',{ref:info.ref}),404)
})

test('invalid names, refs and amounts never commit', async()=>{
  const {b,d} = await onDuty()
  for (const name of ['',' ',null,'a'.repeat(49),'Hi\nNam']) await lost(add(b,name),400)
  await lost(add(b,' nam '),409)
  for (const ref of ['',null,'_abc','-abc','/a','x y','a'.repeat(41),'a\n']) await lost(admin(b,d,'assign',{...info,ref}),400)
  for (const key of ['fee','pay','cod']) {
    for (const value of ['1',true,1.2,-1,Number.MAX_SAFE_INTEGER+1,NaN])
      await lost(admin(b,d,'assign',{...info,[key]:value}),400)
  }
  assert.equal(b.writes,2)
  const order=(await admin(b,d,'assign',{...info,fee:0,cod:0,pay:0})).drivers[0].orders[0]
  assert.equal(order.pay,0)
})

test('concurrent first creation, version conflicts, duplicate refs and independent updates are atomic',async()=>{
  const b=fakeBucket()
  await Promise.all([add(b,'Thư'),add(b,'Hùng')])
  let [a,c]=await list(b)
  assert.ok(a&&c)
  await Promise.all([admin(b,a,'status',{status:'free'}),admin(b,c,'status',{status:'free'})])
  ;[a,c]=await list(b)
  assert.equal(a.status,'free')
  assert.equal(c.status,'free')
  const race=async ps=>{
    const results=await Promise.allSettled(ps)
    assert.equal(results.filter(r=>r.status==='fulfilled').length,1)
    assert.equal(results.find(r=>r.status==='rejected').reason.status,409)
  }
  await race([admin(b,a,'assign',info),admin(b,c,'assign',{...info,ref:info.ref.toLowerCase()})])
  const busy=(await list(b)).find(d=>d.status==='ryo')
  await race([admin(b,busy,'cancel',info),admin(b,busy,'done',info)])
  assert.equal((await list(b)).flatMap(d=>d.orders).length,1)
})

test('CAS checks authentication again after a concurrent reset, stops on repeated contention',async()=>{
  const {b,code,d}=await onDuty()
  const wrap={get:b.get,async put(){await admin(b,d,'rotate');return null}}
  await lost(self(wrap,code,d,'status',{status:'break'}),401)
  assert.equal((await list(b))[0].status,'free')
  let attempts=0
  await lost(add({get:async()=>null,put:async()=>{attempts++;return null}}),409)
  assert.equal(attempts,4)
})

test('storage failure and damaged ledger never expose upstream details or overwrite data',async()=>{
  const broken=()=>{throw Error('sensitive backend message')}
  for(const b of [{get:broken},{get:async()=>null,put:broken},{get:async()=>({json:async()=>({})}),put:broken}])
    await assert.rejects(add(b),err=>err.status===503&&!err.message.includes('sensitive'))
})

test('outside trips require a count even at shift end, UTC+7 assigns orders to completion day only',async()=>{
  const {b,code,d}=await onDuty()
  const started=(await self(b,code,d,'status',{status:'outside'},instant+1)).driver
  await lost(admin(b,started,'disable'),409)
  for(const count of [null,undefined,-1,1.1,31,'1',true])
    await lost(self(b,code,started,'status',{status:'off',count}),400)
  await lost(admin(b,started,'status',{status:'free'}),400)
  for(const action of ['outsideRate','outsideCollect','outsideAll'])
    await lost(self(b,code,started,action,{count:1,rate:1000}),403)
  for (const k of ['rate','collected','trip','outside'])
    await lost(self(b,code,started,'status',{status:'free',count:2,[k]:1000}),403)
  assert.deepEqual((await list(b))[0].outside,[])
  const closed=(await self(b,code,started,'status',{status:'off',count:30,start:0,end:1},instant+3000)).driver
  assert.equal(closed.outsideToday,30)
  assert.equal(closed.today,0)
  assert.equal(closed.outside,undefined)
  assert.equal((await me(b,code,instant+86400000+3000)).outsideToday,0)
  const [trip]=(await list(b))[0].outside
  assert.match(trip.id,/^[\da-f-]{36}$/)
  assert.deepEqual(trip,{id:trip.id,start:instant+1,end:instant+3000,count:30,by:'driver',rate:null,collected:null,share:null})
  await lost(self(b,code,started,'status',{status:'off',count:30}),409)
})

async function trips(counts) {
  let {b,code,d}=await onDuty()
  for(const count of counts){
    d=(await admin(b,d,'status',{status:'outside'})).drivers[0]
    d=(await admin(b,d,'status',{status:'free',count})).drivers[0]
  }
  return {b,d,code,ids:d.outside.map(t=>t.id)}
}

test('outside fees require explicit rate, editable count, positive count for collection and immutable payment',async()=>{
  let {b,d,code,ids:[trip,other]}=await trips([0,3])
  assert.equal(d.outside[0].by,'admin')
  assert.equal((await me(b,code)).outsideToday,3)
  await lost(admin(b,d,'outsideCollect',{trip:other}),409)
  for(const rate of [0,null,'1000',1500,3000])await lost(admin(b,d,'outsideRate',{trip,rate,count:3}),400)
  await lost(admin(b,d,'outsideRate',{trip,rate:1000,count:31}),400)
  d=(await admin(b,d,'outsideRate',{trip,rate:1000,count:0})).drivers[0]
  await lost(admin(b,d,'outsideCollect',{trip}),409)
  d=(await admin(b,d,'outsideRate',{trip,count:2,rate:2000})).drivers[0]
  assert.equal((await me(b,code)).outsideToday,5)
  d=(await admin(b,d,'outsideCollect',{trip,collected:0},instant+200)).drivers[0]
  assert.equal(d.outside[0].collected,instant+200)
  assert.equal(d.outside[0].rate,2000)
  assert.equal(d.outside[0].count,2)
  await lost(admin(b,d,'outsideRate',{trip,rate:1000,count:1}),409)
  await lost(admin(b,d,'outsideCollect',{trip}),409)
  await lost(admin(b,d,'outsideAll',{trips:[trip,other],rate:1000}),409)
})

test('batch rate is all or nothing, applies only to specified unpriced positive trips of one driver',async()=>{
  let {b,d,ids:[a,c,e,z]}=await trips([1,2,3,0])
  const batch=(trips,rate=1000)=>admin(b,d,'outsideAll',{trips,rate})
  await lost(batch([]),400)
  await lost(batch([a,a]),400)
  await lost(batch([a,c],500),400)
  await lost(batch([a,'invalid']),404)
  await lost(batch([a,z]),409)
  const other=(await add(b,'Linh')).drivers[1]
  await lost(admin(b,other,'outsideAll',{trips:[a],rate:1000}),404)
  assert.ok((await list(b))[0].outside.every(t=>t.rate===null))
  const current=(await batch([a,c],2000)).drivers[0]
  await lost(batch([e]),409)
  d=current
  assert.deepEqual(d.outside.map(t=>t.rate),[2000,2000,null,null])
  await lost(batch([e,a]),409)
  assert.equal((await list(b))[0].outside[2].rate,null)
  d=(await admin(b,d,'disable')).drivers[0]
  d=(await batch([e])).drivers[0]
  assert.equal(d.outside[2].rate,1000)
  const race=await Promise.allSettled([admin(b,d,'outsideCollect',{trip:e}),admin(b,d,'outsideRate',{trip:e,rate:2000,count:4})])
  assert.equal(race.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(race.find(r=>r.status==='rejected').reason.status,409)
})

test('collectDue chốt numbered COD and phí together, skips missing, one version bump',async()=>{
  const {b,d,code}=await onDuty()
  let cur=(await admin(b,d,'assign',info)).drivers[0]
  cur=(await admin(b,cur,'done',{ref:info.ref})).drivers[0]
  cur=(await admin(b,cur,'status',{status:'outside'})).drivers[0]
  cur=(await admin(b,cur,'status',{status:'free',count:2})).drivers[0]
  const trip=cur.outside[0].id
  await lost(self(b,code,cur,'collectDue',{expectedCod:info.cod,expectedFee:4000}),403)
  await lost(admin(b,cur,'collectDue',{expectedCod:info.cod,expectedFee:4000}),409)
  cur=(await admin(b,cur,'outsideRate',{trip,rate:2000,count:2})).drivers[0]
  await lost(admin(b,cur,'collectDue',{expectedCod:info.cod,expectedFee:0}),409)
  await lost(admin(b,cur,'collectDue',{expectedCod:0,expectedFee:4000}),409)
  const before=cur.version
  const done=(await admin(b,cur,'collectDue',{expectedCod:info.cod,expectedFee:4000},instant+400)).drivers[0]
  assert.equal(done.version,before+1)
  assert.equal(done.orders[0].settled,instant+400)
  assert.equal(done.outside[0].collected,instant+400)
  await lost(admin(b,done,'collectDue',{expectedCod:0,expectedFee:0}),409)
  const audit=(await admin(b,null,'list')).audit
  assert.equal(audit[0].action,'collectDue')
  assert.equal(audit[0].amount,94000)
  assert.equal(audit[0].count,2)
})

test('older snapshots with no outside array keep current outside start time without inventing trips',async()=>{
  const {b,d,code}=await onDuty()
  const start=(await self(b,code,d,'status',{status:'outside'},instant+4)).driver
  const old=JSON.parse(b.raw)
  delete old.drivers[0].outside
  const legacy={get:async()=>({etag:'v3',json:async()=>structuredClone(old)}),put:b.put}
  assert.deepEqual((await list(legacy))[0].outside,[])
  await self(legacy,code,start,'status',{status:'break',count:3},instant+7)
  const [trip]=(await list(b))[0].outside
  assert.equal(trip.start,instant+4)
  assert.equal(trip.end,instant+7)
})

const template = (data={}) => ({ name:'Quản lý A',mode:'flat',low:250,high:450,bps:5000,
  flow:'ryo',members:[],all:true,...data })
const commission = (b,v,action,fields={},time=instant) =>
  admin(b,null,action,{commissionVersion:v,...fields},time)
const manager = (b,v,m) => commission(b,v,'managerSave',{manager:m})
const assign = (b,v,managerId,trips) => commission(b,v,'shareAssign',{managerId,trips})
const settle = (b,v,m,trips,expectedGross,expectedShare,time=instant) =>
  commission(b,v,'shareSettle',{managerId:m.id,flow:m.flow,trips,expectedGross,expectedShare},time)

test('configuration is admin-only, bounded, versioned separately and keyed by unique names',async()=>{
  const {b,d,code}=await onDuty()
  for(const action of ['managerSave','pricingSave','shareAssign','shareSettle'])
    await lost(self(b,code,d,action,{commissionVersion:0}),403)
  for(const patch of [{name:''},{mode:'bad'},{low:-1},{low:1001},{high:2001},{low:3.2},{mode:'percent',bps:10001},
    {mode:'percent',bps:-1},{mode:'percent',bps:1.1},{flow:'other'},{members:[d.id,d.id]},{all:1}])
    await lost(manager(b,0,template(patch)),400)
  await lost(manager(b,0,template({members:['unknown']})),404)
  await lost(manager(b,undefined,template()),409)
  const {commissionVersion:v,managers:[m],drivers:[unchanged]}=await manager(b,0,template())
  assert.equal(v,1)
  assert.equal(unchanged.version,d.version)
  assert.equal(m.bps,0)
  await lost(manager(b,0,m),409)
  await lost(manager(b,1,template({name:'Other'})),409)
  await lost(manager(b,1,template({name:m.name.toLowerCase(),all:false})),409)
  await lost(manager(b,1,{...m,id:'unknown'}),404)
  const edited=await manager(b,1,{...m,mode:'percent',bps:10000})
  assert.equal(edited.managers[0].low,0)
  assert.equal(edited.managers[0].high,0)
  assert.equal(edited.managers[0].bps,10000)
  assert.equal(edited.commissionVersion,2)
  assert.deepEqual(await me(b,code),d)
})

test('specific membership beats default, reassignment only affects new trips, driver never sees accounting',async()=>{
  const {b,d,code}=await onDuty()
  const save=await manager(b,0,template())
  const first=save.managers[0]
  const john=await manager(b,1,template({name:'Anh Sơn',members:[d.id],all:false}))
  const second=john.managers[1]
  let actor=d
  async function run() {
    for (const status of ['outside','free']) {
      const out=await self(b,code,actor,'status',{status,count:2})
      assert.doesNotMatch(JSON.stringify(out),/manager|share|amount|commission|Quản lý|Anh Sơn/)
      actor=out.driver
    }
  }
  await run()
  const third=await manager(b,2,template({name:'Bé Hà',members:[d.id],all:false,flow:'manager'}))
  assert.deepEqual(third.managers[1].members,[])
  await run()
  await manager(b,3,{...third.managers[2],members:[]})
  await run()
  const led=await admin(b,null,'list')
  assert.equal(led.commissionVersion,4)
  const trips=led.drivers[0].outside
  assert.deepEqual(trips.map(t=>t.share.managerId),[second.id,third.managers[2].id,first.id])
  assert.ok(trips.every(t=>t.share.amount===null))
  await lost(self(b,code,actor,'status',{status:'outside',share:{amount:10}}),403)
})

test('flat amount is recalculated from the original snapshot on count and price changes',async()=>{
  const {b,ids:[a,c],d}=await trips([2,4])
  const [m]=(await manager(b,0,template())).managers
  const linked=await assign(b,1,m.id,[a,c])
  assert.equal(linked.drivers[0].version,d.version)
  await manager(b,2,{...m,name:'Tên mới',low:100,high:200})
  const rated=await admin(b,d,'outsideAll',{trips:[a,c],rate:1000})
  assert.equal(rated.commissionVersion,4)
  assert.deepEqual(rated.drivers[0].outside.map(t=>t.share.amount),[500,1000])
  const adjusted=await admin(b,rated.drivers[0],'outsideRate',{trip:a,count:3,rate:2000})
  const trip=adjusted.drivers[0].outside[0]
  assert.equal(trip.reported,2)
  assert.equal(trip.share.amount,1350)
  assert.equal(trip.share.name,m.name)
  assert.equal(trip.share.managerId,m.id)
  assert.equal(adjusted.commissionVersion,5)
  await lost(assign(b,4,m.id,[a]),409)
  const detached=await assign(b,5,null,[a])
  assert.equal(detached.drivers[0].outside[0].share,null)
  assert.equal(detached.drivers[0].outside[0].rate,2000)
  const relinked=await assign(b,6,m.id,[a])
  assert.equal(relinked.drivers[0].outside[0].share.amount,600)
  assert.equal(relinked.drivers[0].outside[0].share.name,'Tên mới')
})

test('rounds percentages once per trip half-up and freezes confirmed shares ahead of collection',async()=>{
  const {b,ids:[a,c],d}=await trips([3,0])
  const [m]=(await manager(b,0,template({mode:'percent',bps:3335,flow:'confirmed'}))).managers
  await assign(b,1,m.id,[a,c])
  await lost(settle(b,2,m,[a],0,0),409)
  const rated=await admin(b,d,'outsideRate',{trip:a,rate:1000,count:3})
  assert.equal(rated.drivers[0].outside[0].share.amount,1001)
  await lost(settle(b,3,m,[a,c],3000,1001),409)
  const batch=await settle(b,3,m,[a],3000,1001,instant+5)
  const [trip]=batch.drivers[0].outside
  assert.equal(trip.share.settled,instant+5)
  assert.equal(trip.collected,null)
  assert.ok(trip.share.batch)
  await lost(admin(b,rated.drivers[0],'outsideRate',{trip:a,rate:2000,count:2}),409)
  await lost(assign(b,4,null,[a]),409)
  await lost(settle(b,4,m,[a],3000,1001),409)
  const paid=await admin(b,rated.drivers[0],'outsideCollect',{trip:a},instant+10)
  assert.deepEqual(paid.drivers[0].outside[0].share,trip.share)
  assert.equal(paid.drivers[0].outside[0].collected,instant+10)
})

for(const flow of ['ryo','manager']) test(flow+' requires collected fees, checks both totals and gives one immutable batch',async()=>{
  const {b,d,ids:[a,c]}=await trips([1,2])
  const [m]=(await manager(b,0,template({flow}))).managers
  const rated=(await admin(b,d,'outsideAll',{trips:[a,c],rate:2000})).drivers[0]
  await assign(b,2,m.id,[a])
  await lost(settle(b,3,m,[a],2000,450),409)
  const paid=await admin(b,rated,'outsideCollect',{trips:[a,c]})
  assert.equal(paid.commissionVersion,4)
  await assign(b,4,m.id,[c])
  await lost(settle(b,5,m,[a,a],4000,900),400)
  await lost(settle(b,5,m,[a,'unknown'],2000,450),404)
  await lost(settle(b,5,m,[a,c],6000,1300),409)
  await lost(settle(b,5,m,[a,c],5000,1350),409)
  await lost(settle(b,5,{...m,flow:'confirmed'},[a,c],6000,1350),409)
  await lost(settle(b,5,{...m,id:'wrong'},[a,c],6000,1350),409)
  const sealed=await settle(b,5,m,[a,c],6000,1350,instant+5)
  const [first,second]=sealed.drivers[0].outside.map(t=>t.share)
  assert.ok(first.batch&&first.batch===second.batch)
  assert.equal(first.settled,instant+5)
  assert.equal(second.settled,instant+5)
  assert.equal(sealed.commissionVersion,6)
  await lost(assign(b,6,m.id,[a]),409)
  await lost(settle(b,6,m,[c],4000,900),409)
  const renamed=await manager(b,6,{...m,name:'Thay đổi',high:0})
  assert.deepEqual(renamed.drivers[0].outside.map(t=>t.share),[first,second])
})

test('cross-driver settlement is atomic and concurrent stale updates cannot pay twice',async()=>{
  const {b,d,ids:[a]}=await trips([3])
  const [m]=(await manager(b,0,template({flow:'confirmed'}))).managers
  let person=(await add(b,'Khánh')).drivers[1]
  for (const status of ['free','outside','free'])person=(await admin(b,person,'status',{status,count:1})).drivers[1]
  const c=person.outside[0].id
  await admin(b,d,'outsideAll',{trips:[a],rate:1000})
  await admin(b,person,'outsideAll',{trips:[c],rate:1000})
  await assign(b,3,m.id,[a,c])
  const result=await Promise.allSettled([settle(b,4,m,[a,c],4000,1000),settle(b,4,m,[a,c],4000,1000)])
  assert.equal(result.filter(r=>r.status==='fulfilled').length,1)
  assert.equal(result.find(r=>r.status==='rejected').reason.status,409)
  const [left,right]=(await list(b)).map(d=>d.outside[0].share)
  assert.ok(left.batch&&left.batch===right.batch)
})

test('legacy ledger upgrades without retroactive allocation or driver version changes',async()=>{
  const {b,d}=await trips([1])
  const old=JSON.parse(b.raw)
  delete old.managers
  delete old.commissionVersion
  delete old.drivers[0].outside[0].share
  const legacy={get:async()=>({etag:'v4',json:async()=>structuredClone(old)}),put:b.put}
  const before=await admin(legacy,null,'list')
  assert.equal(before.commissionVersion,0)
  assert.deepEqual(before.managers,[])
  await manager(legacy,0,template())
  const after=await admin(b,null,'list')
  assert.equal(after.commissionVersion,1)
  assert.equal(after.drivers[0].outside[0].share,null)
  assert.equal(after.drivers[0].version,d.version)
})

const teamCall=(b,code,fields={})=>dispatch({action:'list',code,...fields},'team',b,instant)
async function teamSet(rights=['assign','status','done','cancel']){
 const {b,d,code:driverKey}=await onDuty()
 const other=(await add(b,'Thúy')).drivers[1]
 const teamDef={name:'Ca sáng',rights,members:[d.id]}
 const start=await admin(b,null,'teamSave',teamDef)
 const {code}=start.issuedTeam
 const team=start.teams[0]
 const change=(action,driver,fields={})=>teamCall(b,code,{...target(driver),teamVersion:team.version,action,...fields})
 return {b,d,driverKey,other,team,teamDef,code,change}
}
test('management credentials are private, role-specific and never inferred from commission rules',async()=>{
 const {b,d,driverKey,other,team,code}=await teamSet()
 await lost(teamCall(b,driverKey),401)
 await lost(me(b,code),401)
 await lost(self(b,driverKey,d,'teamRevoke'),403)
 const adminState=await admin(b,null,'list')
 const visible=await teamCall(b,code)
 assert.equal(visible.drivers.length,1)
 assert.equal(visible.drivers[0].id,d.id)
 assert.deepEqual(Object.keys(visible.team).sort(),['id','name','rights','version'])
 assert.equal(visible.team.id,team.id)
 assert.equal(JSON.stringify(visible).includes(other.name),false)
 assert.ok(!JSON.stringify(adminState).includes('digest')&&!JSON.stringify(adminState).includes(code))
 assert.equal(b.raw.includes(code),false)
 await admin(b,null,'managerSave',{commissionVersion:0,manager:{name:'Nhóm khác',mode:'flat',flow:'manager',low:100,high:200,all:true,members:[]}})
 assert.equal((await teamCall(b,code)).drivers.length,1)
 assert.equal((await admin(b,null,'list')).teams.length,1)
})
test('group boundaries, read-only access, no hidden monetary fields or privileged operations',async()=>{
 const {b,d,other,team,teamDef,code,change}=await teamSet([])
 await lost(admin(b,null,'teamSave',{...teamDef,name:'Đội khác'}),409)
 await lost(admin(b,team,'teamSave',{...teamDef,rights:['settle']}),400)
 await lost(admin(b,team,'teamSave',{...teamDef,members:['missing']}),400)
 const before=b.writes
 for(const a of ['teamRotate','teamSave','teamRevoke','add','managerSave','outsideRate','outsideCollect','edit','erase','shareAssign','shareSettle','settle','assign','status','cancel','done','purge','outsideDrop','offerEdit','offerDelete'])await lost(change(a,d),403)
 assert.equal(b.writes,before)
 await admin(b,team,'teamSave',{...teamDef,rights:['assign','status']})
 await lost(change('assign',other,{ref:'B1'}),403)
 await lost(change('assign',d,{ref:'A1'}),409)
 for(const fields of [{action:'assign',ref:'A1',cod:1},{action:'status',status:'ryo'},{action:'status',status:'free',ref:'R1'},{action:'status',status:'outside',fee:0}]){
    await lost(teamCall(b,code,{...target(d),teamVersion:2,...fields}),403)
 }
})
test('assignment has no financial grant, a team cannot edit money or access past accounts',async()=>{
 const {b,d,change,driverKey}=await teamSet()
 const {drivers:[busy]}=await change('assign',d,{ref:'A-004'})
 assert.deepEqual(busy.active,{ref:'A-004'})
 assert.equal((await me(b,driverKey)).active.ref,'A-004')
 const assigned=(await list(b))[0]
 assert.equal(assigned.orders[0].fee,null)
 assert.equal(assigned.orders[0].cod,null)
 await lost(change('status',busy,{status:'free'}),409)
 await lost(change('done',d,{ref:'A-004'}),409)
 const {drivers:[ready]}=await change('done',busy,{ref:'A-004'})
 const owner=await admin(b,null,'list')
 assert.equal(owner.drivers[0].orders[0].state,'done')
 assert.equal(owner.teamAudit[0].action,'done')
 assert.equal(owner.teamAudit[0].teamName,'Ca sáng')
 assert.equal(owner.teamAudit[1].action,'assign')
 assert.equal(ready.today,1)
 assert.ok(!Object.hasOwn(ready,'orders'))
 const next=(await change('assign',ready,{ref:'A-005'})).drivers[0]
 const back=(await change('cancel',next,{ref:'A-005'})).drivers[0]
 assert.equal(back.today,1)
 const outside=(await change('status',back,{status:'outside'})).drivers[0]
 await lost(change('status',outside,{status:'free'}),400)
 const end=(await change('status',outside,{status:'free',count:3})).drivers[0]
 assert.equal(end.outsideToday,3)
 assert.equal((await list(b))[0].outside[0].teamName,'Ca sáng')
})
test('remove, shift driver to another team, and rotate or revoke access without losing log',async()=>{
 const {b,d,team,teamDef,code,change}=await teamSet()
 const empty=(await admin(b,team,'teamSave',{...teamDef,members:[]})).teams[0]
 assert.equal((await teamCall(b,code)).drivers.length,0)
 await lost(change('status',d,{status:'break'}),403)
 const other=await admin(b,null,'teamSave',{...teamDef,name:'Ca chiều'})
 const key2=other.issuedTeam.code
 assert.equal((await teamCall(b,key2)).drivers[0].id,d.id)
 const rotated=await admin(b,empty,'teamRotate')
 await lost(teamCall(b,code),401)
 const next=rotated.issuedTeam.code
 const revoked=await admin(b,rotated.teams[0],'teamRevoke')
 assert.equal(revoked.teams[0].enabled,false)
 await lost(teamCall(b,next),401)
 assert.equal((await teamCall(b,key2)).drivers.length,1)
 const locked=(await admin(b,d,'disable')).drivers[0]
 const roster=await teamCall(b,key2)
 assert.equal(roster.drivers.length,1)
 assert.equal(roster.drivers[0].enabled,false)
 await lost(teamCall(b,key2,{...target(locked),teamVersion:1,action:'status',status:'free'}),403)
 assert.deepEqual((await admin(b,null,'list')).teamAudit.map(e=>e.action),['teamRevoke','teamRotate','teamCreate','teamSave','teamCreate'])
})
test('password login matches name when several people share one password', async () => {
  const b = fakeBucket()
  const pass = 'Khanhlk@1368'
  await admin(b, null, 'add', {name: 'Nam', password: pass})
  const two = await admin(b, null, 'add', {name: 'Ngọc', password: pass})
  await lost(me(b, pass), 400)
  assert.equal((await self(b, pass, null, 'me', {login: 'Nam'})).driver.name, 'Nam')
  assert.equal((await self(b, pass, null, 'me', {login: 'Ngọc'})).driver.name, 'Ngọc')
  assert.equal((await self(b, pass, null, 'me', {login: 'ngoc'})).driver.name, 'Ngọc')
  await lost(self(b, pass, null, 'me', {login: 'Không có'}), 401)
  assert.equal(two.issued.code, pass)
  assert.ok(!b.raw.includes(pass))
})

test('password login uses username, not the roster display name', async () => {
  const b = fakeBucket()
  const pass = 'admin123'
  await admin(b, null, 'add', {name: 'CHÂU PHÚ HÀO', username: 'shipper2', password: pass})
  await admin(b, null, 'add', {name: 'TRẦN TẤN LỘC', username: 'loc', password: pass})
  await lost(admin(b, null, 'add', {name: 'Khác', username: 'shipper2', password: pass}), 409)
  await lost(me(b, pass), 400)
  assert.equal((await self(b, pass, null, 'me', {login: 'shipper2'})).driver.name, 'CHÂU PHÚ HÀO')
  assert.equal((await self(b, pass, null, 'me', {login: 'LOC'})).driver.name, 'TRẦN TẤN LỘC')
  await lost(self(b, pass, null, 'me', {login: 'CHÂU PHÚ HÀO'}), 401)
  await lost(self(b, pass, null, 'me', {login: 'shipper1'}), 401)
  const listed = await admin(b, null, 'list')
  assert.equal(listed.drivers[0].username, 'shipper2')
  assert.equal(listed.drivers[1].username, 'loc')
})

test('concurrent revocation or membership move wins over an in-flight change',async()=>{
 for(const revoke of [true,false]){
  const {b,d,team,teamDef,code}=await teamSet()
  const race={get:b.get,async put(){
    await admin(b,team,revoke?'teamRevoke':'teamSave',{...teamDef,members:[]})
    return null
  }}
  await lost(teamCall(race,code,{...target(d),teamVersion:1,action:'assign',ref:'A02'}),revoke?401:403)
  assert.equal((await list(b))[0].orders.length,0)
 }
})
