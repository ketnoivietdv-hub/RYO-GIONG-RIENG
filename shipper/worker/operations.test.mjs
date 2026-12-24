import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dispatch} from './engine.mjs'

const hr=3600000, day=24*hr
const at=Date.parse('2026-12-16T10:00:00+07:00')
const deny=(p,status=409)=>assert.rejects(p,e=>e.status===status)
const slot={start:at+hr,end:at+4*hr}
const named={...slot,name:'Ca sáng'}
function office(){
  let saved,rev=0,interleave
  const bucket={
    async get(){
      const data=saved
      return data ? {etag:String(rev),json:async()=>JSON.parse(data)} : null
    },
    async put(key,text,{onlyIf}){
      if(interleave){const run=interleave;interleave=null;await run()}
      if(rev ? onlyIf.get('If-Match')!=='"'+rev+'"' : onlyIf.get('If-None-Match')!=='*')return null
      saved=text
      return {etag:String(++rev)}
    }
  }
  const admin=(action,body={},now=at)=>dispatch({action,...body},true,bucket,now)
  const list=(now=at)=>admin('list',{},now)
  async function add(name,when=at){
    const {issued:{id,code}}=await admin('add',{name},when)
    const driver=(action='myBook',body={},now=at)=>dispatch({code,action,...body},false,bucket,now)
    const own=(now=at)=>driver('myBook',{},now)
    const get=async(now=at)=>(await list(now)).drivers.find(d=>d.id===id)
    const change=async(action,fields={},now=at,asDriver=false)=>{
      const version=(await get(now)).version
      return (asDriver ? driver : admin)(action,{id,version,...fields},now)
    }
    const act=(action,fields,now)=>change(action,fields,now,true)
    const status=(status,fields={},now)=>act('status',{status,...fields},now)
    return {id,code,driver,own,get,change,act,status}
  }
  return {admin,list,add,team:(code,action='list',fields={},now=at)=>dispatch({action,code,...fields},'team',bucket,now),
    data:()=>JSON.parse(saved), before:fn=>{interleave=fn}, replace:data=>{saved=JSON.stringify(data);rev++}}
}

test('Own book is opt-in, private, VN-dated, and covers carry-over status and older amounts due',async()=>{
  const f=office(),a=await f.add('Mai',at-45*day), b=await f.add('Thành')
  await a.status('free',{},at-44*day)
  for (const ref of ['OLD-CLOSED','OLD-DUE']){
    await a.change('assign',{ref,cod:5000,fee:2000,pay:1400},at-42*day)
    await a.act('done',{ref},at-41*day)
    if(ref==='OLD-CLOSED')await a.change('settle',{ref},at-40*day)
  }
  await a.status('outside',{},at-37*day)
  await a.status('free',{count:1},at-37*day+hr)
  await f.admin('managerSave',{commissionVersion:0,manager:{name:'Manager-X',mode:'flat',flow:'ryo',low:150,high:250,members:[],all:true}})
  const offered=await f.admin('offerPost',{teamId:null,requestId:crypto.randomUUID(),from:'Chợ',to:'Bến xe',senderPhone:'0912000111',receiverPhone:'0987000222',details:'Private-Notes',minutes:5,fare:25000,rate:2500,rateMode:'percent',rateBps:1000})
  const offerId=offered.offers[0].id
  await a.act('offerTake',{offerId})
  assert(!JSON.stringify(await a.own()).includes('Private-Notes'))
  await a.act('offerFinish',{offerId},at+1000)
  await a.change('assign',{ref:'NEW',cod:30000,fee:2000,pay:1450},at+1500)
  const v=await a.own(at+2000),book=v.book
  assert.equal(book.from,Date.parse('2026-11-17T00:00:00+07:00'))
  assert.deepEqual(book.orders.map(o=>o.ref),['OLD-DUE','NEW'])
  assert.equal(book.orders[1].pay,1450)
  assert.equal(book.events.filter(e=>e.at<book.from).length,1)
  assert.deepEqual(book.events[0],{at:at-37*day+hr,status:'free'})
  assert.equal(book.outside.length,2)
  assert.equal(book.outside[1].rate,2500)
  assert.equal(book.outside[1].offerFare,25000)
  assert.equal(book.outside[1].rateBps,1000)
  for(const secret of [a.code,b.id,'Manager-X','Private-Notes','0912000111','0987000222','share','digest','actor','team','details','offerIssuer'])
    assert(!JSON.stringify(v).includes(secret))
  assert(!Object.hasOwn(await a.driver('me'),'book'))
  assert.deepEqual((await b.own()).book.orders,[])
  await deny(a.driver('myBook',{id:b.id}),403)
  await deny(a.driver('myBook',{owner:true}),403)
  await a.change('rotate')
  await deny(a.own(),401)
})

test('COD report cannot alter amount, authorize settlement, or apply to another courier',async()=>{
  const f=office(),a=await f.add('A'),b=await f.add('B')
  const row={ref:'COD42',cod:42100,fee:3000,pay:2200}
  const paid={ref:row.ref,amount:row.cod}
  await a.status('free')
  await a.change('assign',row)
  await deny(a.act('reportPaid',paid))
  await a.act('done',{ref:row.ref})
  await deny(a.act('reportPaid',{...paid,id:b.id}),403)
  await deny(b.act('reportPaid',paid))
  await deny(a.act('reportPaid',{...paid,settled:at}),403)
  await deny(a.act('reportPaid',{...paid,amount:42100.5}),400)
  await deny(a.act('reportPaid',{...paid,amount:42000}))
  await deny(a.act('reportPaid',{...paid,version:0}))
  await deny(a.act('reportPaid',{...paid,trip:'ambiguous'}),400)
  await deny(a.act('rejectPayment',{ref:row.ref}),403)
  await deny(a.change('reportPaid',paid),400)
  const result=await a.act('reportPaid',paid)
  assert.equal(result.book.orders[0].paidAt,at)
  assert.equal(result.book.orders[0].settled,null)
  await deny(a.act('reportPaid',paid))
  await deny(a.change('edit',{...row,cod:3}))
  await deny(a.act('settle',{ref:row.ref}),403)
  assert.equal((await a.get()).orders[0].paidAt,at)
  await a.change('rejectPayment',{ref:row.ref},at+1)
  const rejected=(await a.own()).book.orders[0]
  assert.equal(rejected.rejectedAt,at+1)
  assert.equal(rejected.paidAt,null)
  await deny(a.change('rejectPayment',{ref:row.ref}))
  await a.change('edit',{...row,cod:43000},at+2)
  await a.act('reportPaid',{...paid,amount:43000},at+3)
  await a.change('settle',{ref:row.ref},at+4)
  const settled=(await a.own()).book.orders[0]
  assert.equal(settled.settled,at+4)
  assert.equal(settled.paidAt,at+3)
  assert.equal(settled.rejectedAt,null)
  await deny(a.change('rejectPayment',{ref:row.ref}))
  const reports=(await f.list()).audit.filter(e=>e.action==='reportPaid')
  assert.deepEqual(reports.map(e=>[e.actor,e.ref,e.amount,e.paymentKind]),[['A','COD42',43000,'cod'],['A','COD42',42100,'cod']])
})

test('Trip fees require a known rate and exact total, stay due until collected and lock edits',async()=>{
  const f=office(),a=await f.add('A'),b=await f.add('B')
  await a.status('free')
  await a.status('outside')
  await a.status('free',{count:3})
  const trip=(await a.get()).outside[0].id
  await deny(a.act('reportPaid',{trip,amount:3000}))
  await a.change('outsideRate',{trip,rate:1000,count:3})
  await deny(b.act('reportPaid',{trip,amount:3000}))
  await deny(a.act('reportPaid',{trip,amount:1000}))
  await deny(a.act('reportPaid',{trip,amount:3000,count:1}),403)
  await a.act('reportPaid',{trip,amount:3000})
  assert.equal((await a.own()).book.outside[0].collected,null)
  await deny(a.change('outsideRate',{trip,rate:2000,count:3}))
  await a.change('rejectPayment',{trip})
  await a.change('outsideRate',{trip,rate:2000,count:3})
  await a.act('reportPaid',{trip,amount:6000})
  await a.change('outsideCollect',{trips:[trip]},at+3000)
  await deny(a.change('rejectPayment',{trip}))
  await deny(a.act('reportPaid',{trip,amount:6000}))
  assert.equal((await a.own()).book.outside[0].collected,at+3000)
  const audit=(await f.list()).audit[0]
  assert.equal(audit.amount,6000)
  assert.equal(audit.paymentKind,'outside')
})

test('Shift requests and owner decisions are separate from attendance and cannot overlap',async()=>{
  const f=office(),a=await f.add('A'),b=await f.add('B')
  for(const bad of [
    {start:at,end:at+hr},{...slot,end:slot.start+29*60000},{...slot,end:slot.start+17*hr},
    {start:at+91*day,end:at+91*day+hr},{...slot,start:'10:00'}])
    await deny(a.act('shiftRequest',bad),400)
  await deny(a.act('shiftCreate',slot),403)
  await deny(a.act('shiftRequest',{...slot,state:'approved'}),403)
  const r=await a.act('shiftRequest',slot)
  const shift=r.book.shifts[0].id
  assert.equal(r.book.shifts[0].state,'pending')
  assert.equal(r.driver.status,'off')
  assert.equal(r.book.events.length,1)
  await deny(a.act('shiftRequest',slot))
  await deny(a.change('shiftCreate',{...named,start:slot.start+1}))
  await b.change('shiftCreate',named)
  assert.equal((await b.own()).book.shifts.length,1)
  await deny(b.act('shiftCancel',{shift}))
  await deny(a.act('shiftApprove',{shift}),403)
  await a.act('shiftCancel',{shift})
  await deny(a.change('shiftApprove',{shift}))
  const next=(await a.act('shiftRequest',slot)).book.shifts.find(s=>s.state==='pending')
  await a.change('shiftReject',{shift:next.id})
  const last=(await a.act('shiftRequest',slot)).book.shifts.find(s=>s.state==='pending')
  await a.change('shiftApprove',{shift:last.id})
  await deny(a.act('shiftCancel',{shift:last.id}))
  await deny(a.change('shiftCancel',{shift:last.id},slot.start))
  await deny(a.change('shiftApprove',{shift:last.id}))
  await a.change('shiftCreate',{name:'Ca tối',start:slot.end,end:slot.end+10*hr})
  assert.equal((await a.own()).book.shifts.filter(s=>s.state==='approved').length,2)
  await a.change('shiftCancel',{shift:last.id})
  const mine=(await a.own()).book
  assert.equal(mine.shifts.filter(s=>s.state==='approved').length,1)
  assert.equal(mine.events.length,1)
  assert.equal((await a.driver('me')).shifts,undefined)
})

test('Expired pending shifts stop blocking replacement at start, but approved shifts stay reserved',async()=>{
  const f=office(),a=await f.add('A'),b=await f.add('B')
  const first=(await a.act('shiftRequest',slot)).book.shifts[0]
  await b.act('shiftRequest',slot)
  const replacement={start:slot.start+hr,end:slot.end}
  await deny(a.act('shiftRequest',replacement,slot.start-1))
  await deny(a.change('shiftApprove',{shift:first.id},slot.start))
  const res=await a.act('shiftRequest',replacement,slot.start)
  const next=res.book.shifts.find(s=>s.start===replacement.start)
  assert.equal(next.state,'pending')
  assert.equal(res.book.shifts.length,2)
  await a.change('shiftApprove',{shift:next.id},slot.start)
  await b.change('shiftCreate',{...replacement,name:'Ca sáng'},slot.start+1)
  const overlap={...replacement,start:replacement.start+hr}
  await deny(a.act('shiftRequest',overlap,replacement.start))
  await deny(b.change('shiftCreate',{...overlap,name:'Ca sáng'},replacement.start+1))
})

test('Team sees approved unexpired shifts for active assigned members only, never financial book or audit',async()=>{
  const f=office(),a=await f.add('A'),b=await f.add('B')
  const {issuedTeam:{code}}=await f.admin('teamSave',{name:'Sáng',members:[a.id],rights:['status']})
  await b.change('shiftCreate',named)
  const request=(await a.act('shiftRequest',slot)).book.shifts[0]
  assert(!(await f.team(code)).shifts)
  for(const action of ['reportPaid','rejectPayment','myBook','shiftCreate','shiftApprove','shiftCancel','shiftRequest'])
    await deny(f.team(code,action,{shift:request.id}),403)
  await a.change('shiftApprove',{shift:request.id})
  const team=await f.team(code)
  assert.equal(team.shifts.length,1)
  assert.equal(team.shifts[0].driverId,a.id)
  assert.equal(team.shifts[0].start,slot.start)
  assert.equal(team.shifts[0].end,slot.end)
  assert.equal(team.shifts[0].state,'approved')
  assert.equal(typeof team.shifts[0].id,'string')
  assert(!('book' in team||'audit' in team))
  assert.equal((await f.team(code,'list',{},slot.end)).shifts,undefined)
  await f.team(code,'status',{id:a.id,version:team.drivers[0].version,teamVersion:team.team.version,status:'free'})
  const entry=(await f.list()).audit[0]
  assert.equal(entry.actor,'Sáng')
  assert.equal(entry.by,'team')
  assert.equal(entry.driverId,a.id)
  await a.change('disable')
  assert(!(await f.team(code)).shifts)
  await a.change('shiftCancel',{shift:request.id})
  await deny(a.change('shiftCreate',named))
  await deny(a.own(),401)
})

test('Owner can open vacant slots then assign a shipper later',async()=>{
  const f=office(),a=await f.add('A'),b=await f.add('B')
  await deny(a.act('shiftOpen',slot),403)
  await deny(f.admin('shiftOpen',{id:a.id,...slot}),403)
  await deny(f.admin('shiftOpen',slot),400)
  const opened=await f.admin('shiftOpen',named)
  const vacant=opened.shifts.find(s=>s.state==='open'&&!s.driverId)
  assert.ok(vacant)
  assert.equal(vacant.start,slot.start)
  assert.equal(vacant.end,slot.end)
  assert.equal(vacant.name,'Ca sáng')
  assert.equal((await a.own()).book.shifts.length,0)
  await deny(a.act('shiftAssign',{shift:vacant.id}),403)
  const twice=await f.admin('shiftOpen',{...named,name:'Ca tối'})
  assert.equal(twice.shifts.filter(s=>s.state==='open').length,2)
  await deny(a.change('shiftAssign',{shift:vacant.id}),400)
  const filled=await a.change('shiftAssign',{shift:vacant.id,name:'Ca sáng'})
  const row=filled.shifts.find(s=>s.id===vacant.id)
  assert.equal(row.driverId,a.id)
  assert.equal(row.state,'approved')
  assert.equal(row.name,'Ca sáng')
  assert.equal((await a.own()).book.shifts.find(s=>s.id===vacant.id).name,'Ca sáng')
  await deny(b.change('shiftAssign',{shift:vacant.id,name:'Ca tối'}))
  await deny(a.change('shiftCreate',named))
  const other=filled.shifts.find(s=>s.state==='open')
  const taken=await b.change('shiftAssign',{shift:other.id,name:'Ca tối'})
  assert.equal(taken.shifts.find(s=>s.id===other.id).driverId,b.id)
  assert.equal(taken.shifts.find(s=>s.id===other.id).name,'Ca tối')
  const leftover=(await f.admin('shiftOpen',{name:'Ca đêm',start:slot.end,end:slot.end+hr})).shifts.find(s=>s.state==='open')
  assert.ok(leftover)
  await deny(f.admin('shiftCancel',{shift:leftover.id,note:'x'}),403)
  await f.admin('shiftCancel',{shift:leftover.id})
  assert.equal((await f.list()).shifts.find(s=>s.id===leftover.id).state,'cancelled')
  await deny(f.admin('shiftOpen',{start:at,end:at+hr}),400)
})

test('Conditional race commits one shift and one audit entry; no stale credential is retried',async()=>{
  const f=office(),a=await f.add('A')
  f.before(()=>a.change('shiftCreate',named))
  await deny(a.act('shiftRequest',slot))
  const view=await f.list()
  assert.equal(view.shifts.length,1)
  assert.deepEqual(view.audit.map(e=>e.action),['shiftCreate','add'])
  f.before(()=>a.change('rotate'))
  await deny(a.act('shiftRequest',{start:slot.end,end:slot.end+hr}),401)
  assert.equal((await f.list()).shifts.length,1)
})

test('Schema 1 histories migrate on next mutation. Audit keeps latest 500 and excludes secrets and private notes',async()=>{
  const f=office(),a=await f.add('A'),data=f.data()
  delete data.shifts
  delete data.audit
  f.replace(data)
  assert.deepEqual((await f.list()).audit,[])
  await a.status('free')
  const before=f.data()
  before.audit=Array.from({length:500},(_,i)=>({at:at-i,action:'old',by:'admin',actor:'Văn phòng'}))
  f.replace(before)
  const oid=crypto.randomUUID()
  const result=await f.admin('offerPost',{teamId:null,requestId:oid,from:'Chợ',to:'Cổng',senderPhone:'0912000111',receiverPhone:'0987000222',details:'Never Publish',minutes:10,fare:30000,rate:1000})
  assert.equal(result.audit.length,500)
  assert.equal(result.audit[0].ref,result.offers[0].ref)
  assert.equal(result.audit.at(-1).at,at-498)
  assert.deepEqual(result.shifts,[])
  for (const forbidden of [a.code,'Never Publish','0912000111','0987000222',oid,'digest','details','senderPhone','receiverPhone','code'])
    assert(!JSON.stringify(result.audit).includes(forbidden),'audit leaked '+forbidden)
})

test('Team commission is opt-in and limited to eligible historical shares of current enabled team members',async()=>{
  const f=office(),a=await f.add('An'),b=await f.add('Bảo'),c=await f.add('Chi')
  await f.admin('managerSave',{commissionVersion:0,manager:{name:'Mai',mode:'flat',flow:'ryo',low:150,high:250,members:[],all:true}})
  const commissionId=(await f.list()).managers[0].id
  const team={name:'Mai',members:[a.id,c.id],rights:[]}
  const {issuedTeam:{code,id}}=await f.admin('teamSave',team)
  const data=f.data()
  function trip(end,flow='ryo',amount=150,collected=end,settled=null,managerId=commissionId){
    return {id:crypto.randomUUID(),count:1,start:end-hr,end,rate:1000,collected,share:{managerId,amount,flow,settled}}
  }
  data.drivers.find(d=>d.id===a.id).outside=[
    trip(Date.parse('2026-11-30T16:59:59Z')),trip(Date.parse('2026-11-30T17:00:00Z'),'manager'),
    trip(at-11*hr,'ryo',150,at,at),trip(at-10*hr,'confirmed',125,null),
    trip(at,'ryo',150,null),trip(at,'ryo',185),trip(at,'ryo',null),
    trip(at,'ryo',150,at,null,crypto.randomUUID()),trip(at,'manager',200,at,at)
  ]
  data.drivers.find(d=>d.id===b.id).outside=[trip(at)]
  Object.assign(data.drivers.find(d=>d.id===c.id),{enabled:false,outside:[trip(at)]})
  f.replace(data)
  assert(!('commission' in await f.team(code,'list',{commissionId})))
  const grant={...team,id,version:1,commissionId,commissionVersion:1}
  await deny(f.team(code,'teamSave',grant),403)
  await deny(f.admin('teamSave',{...grant,commissionId:'unknown'}),400)
  await deny(f.admin('teamSave',{...grant,commissionVersion:0}))
  await f.admin('teamSave',grant)
  assert.equal((await f.list()).teams[0].commissionId,commissionId)
  await deny(f.admin('teamSave',{name:'Khác',members:[b.id],rights:[],commissionId,commissionVersion:1}))
  const view=await f.team(code)
  assert.deepEqual(view.commission,{today:510,month:810,ryoDue:335,confirmedDue:125,managerDue:850})
  assert(!JSON.stringify(view).includes(commissionId))
  await f.admin('teamSave',{...grant,version:2,members:[c.id]})
  assert.deepEqual((await f.team(code)).commission,{today:0,month:0,ryoDue:0,confirmedDue:0,managerDue:0})
  await f.admin('teamSave',{...grant,version:3,commissionId:null})
  assert(!('commission' in await f.team(code)))
  await f.admin('teamSave',{...grant,version:4})
  await f.admin('teamRevoke',{id,version:5})
  await deny(f.team(code),401)
  assert(!('commissionId' in (await f.list()).teams[0]))
  const {issuedTeam}=await f.admin('teamRotate',{id,version:6})
  assert(!('commission' in await f.team(issuedTeam.code)))
})

test('Manager phone powers: xếp ca, tạo đơn ngoài, thêm khóa xóa shipper; view-only still blocked',async()=>{
  const f=office(),a=await f.add('An'),other=await f.add('Bình')
  const {issuedTeam:{code}}=await f.admin('teamSave',{name:'Ca sáng',members:[a.id],rights:['assign','status','done']})
  const listed=(await f.list()).teams[0]
  for(const right of ['broadcast','shift','crew'])assert(listed.rights.includes(right))
  const team=()=>f.data().teams[0]
  const driver=id=>f.data().drivers.find(d=>d.id===id)
  const act=(action,fields={})=>f.team(code,action,{teamVersion:team().version,...fields})
  const created=await act('shiftCreate',{id:a.id,version:driver(a.id).version,...named})
  const row=created.shifts.find(s=>s.driverId===a.id&&s.start===slot.start)
  assert.equal(row.state,'approved')
  assert.equal(row.by,'team')
  assert.equal(row.name,'Ca sáng')
  await deny(act('shiftCreate',{id:other.id,version:driver(other.id).version,name:'Ca tối',start:slot.end,end:slot.end+hr}),403)
  const added=await act('add',{name:'Chi mới'})
  assert.equal(added.issued.name,'Chi mới')
  assert.match(added.issued.code,/^[A-HJ-NP-Z2-9]{26}$/)
  assert(added.drivers.some(d=>d.id===added.issued.id&&d.enabled!==false))
  assert(!JSON.stringify(f.data()).includes(added.issued.code))
  const chi=added.issued.id
  await deny(act('add',{name:'Chi mới'}),409)
  const locked=await act('disable',{id:chi,version:driver(chi).version})
  assert.equal(locked.drivers.find(d=>d.id===chi).enabled,false)
  const opened=await act('enable',{id:chi,version:driver(chi).version})
  assert.equal(opened.issued.id,chi)
  assert.notEqual(opened.issued.code,added.issued.code)
  await act('disable',{id:chi,version:driver(chi).version})
  const gone=await act('remove',{id:chi,version:driver(chi).version})
  assert(!gone.drivers.some(d=>d.id===chi))
  assert(driver(chi)&&driver(chi).enabled===false)
  assert(!team().members.includes(chi))
  await a.status('free')
  const posted=await act('offerPost',{requestId:crypto.randomUUID(),from:'Chợ',to:'Bến xe',senderPhone:'0912000111',receiverPhone:'0987000222',details:'Gặp cổng sau',minutes:10,fare:20000,rate:1000})
  assert.equal(posted.offers[0].from,'Chợ')
  assert.equal(posted.offers[0].details,'Gặp cổng sau')
  const {issuedTeam:{code:viewCode}}=await f.admin('teamSave',{name:'Chỉ xem',members:[other.id],rights:[]})
  await deny(f.team(viewCode,'add',{teamVersion:1,name:'Không'}),403)
  await deny(f.team(viewCode,'shiftCreate',{id:other.id,version:driver(other.id).version,teamVersion:1,...named}),403)
  await deny(f.team(viewCode,'offerPost',{teamVersion:1,requestId:crypto.randomUUID(),from:'Chợ',to:'Bến',senderPhone:'0912000111',receiverPhone:'0987000222',details:'',minutes:10,fare:20000,rate:1000}),403)
})
