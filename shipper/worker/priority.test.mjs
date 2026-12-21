import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dispatch } from './engine.mjs'

const midnight=Date.parse('2026-12-16T00:00:00+07:00')
const at=midnight+3600000
const deny=(request,status=409)=>assert.rejects(request,error=>error.status===status)

// Dispatch through the same public actions as a phone. Advance the clock
// explicitly, including across midnight. The bucket checks conditional writes.
function fixture(){
  let saved, version=0, beforeWrite
  const bucket={
    async get(){const raw=saved;return raw?{etag:String(version),json:async()=>JSON.parse(raw)}:null},
    async put(key,raw,{onlyIf}){
      if(beforeWrite){const race=beforeWrite;beforeWrite=null;await race()}
      if(version===0?onlyIf.get('If-None-Match')!=='*':onlyIf.get('If-Match')!=='"'+version+'"')return null
      saved=raw
      return {etag:String(++version)}
    }
  }
  const admin=(body,now=at)=>dispatch(body,true,bucket,now)
  async function add(name){
    const {issued:{id,code}}=await admin({action:'add',name},midnight-120000)
    let version=1
    const read=(now=at)=>dispatch({action:'me',code},false,bucket,now)
    async function change(status,now,extra={}){
      const result=await dispatch({action:'status',status,id,code,version,...extra},false,bucket,now)
      version=result.driver.version
    }
    await change('free',midnight-110000)
    return {
      id,read,change,
      async outside(count,now=at-1000){
        await change('outside',now-1)
        await change('free',now,{count})
      },
      async order(state='done',now=at-1000){
        const ref=crypto.randomUUID()
        await change('ryo',now-1,{ref})
        const result=await admin({action:state,id,ref,version},now)
        version=result.drivers.find(d=>d.id===id).version
      },
      take:(o,now=at)=>dispatch({action:'offerTake',code,id,version,offerId:o.id},false,bucket,now)
    }
  }
  const data=()=>({action:'offerPost',from:'Chợ',to:'Cổng trường',senderPhone:'0912000111',receiverPhone:'0987000222',minutes:5,rate:1000,requestId:crypto.randomUUID()})
  const post=async(extra={},now=at)=>(await admin({...data(),teamId:null,...extra},now)).offers[0]
  async function team(...members){
    const properties={action:'teamSave',name:'Ca sáng',members:members.map(d=>d.id),rights:['broadcast']}
    const {issuedTeam:{code,id}}=await admin(properties,at-1)
    return {
      id,
      post:async(extra={},now=at)=>(await dispatch({...data(),teamVersion:1,code,...extra},'team',bucket,now)).offers[0],
      setMembers:(...members)=>admin({...properties,id,version:1,members:members.map(d=>d.id)},at+1)
    }
  }
  return {admin,add,post,team,race:fn=>{beforeWrite=fn},stored:()=>JSON.parse(saved)}
}

test('20s server priority combines Ryo and outside counts, shares ties, and rejects early manual claims',async()=>{
  const f=fixture()
  const a=await f.add('An'), b=await f.add('Bình'), c=await f.add('Châu')
  await a.order('cancel',at-5000)
  await a.order()
  await b.outside(1)
  await c.outside(2)
  const o=await f.post()
  assert.equal(o.prioritySeconds,20)
  assert.equal(o.priorityUntil,at+20000)
  assert.equal(o.priorityCount,2)
  assert.deepEqual(f.stored().offers[0].priorityIds,[a.id,b.id])
  assert(!Object.hasOwn(o,'priorityIds'))
  for(const d of [a,b]){
    const [card]=(await d.read()).offers
    assert.equal(card.priorityUntil,o.priorityUntil)
    assert.equal(card.id,o.id)
    assert(!/priorityIds|priorityCount|prioritySeconds/.test(JSON.stringify(card)))
    for(const {id} of [a,b,c])assert(!JSON.stringify(card).includes(id))
  }
  assert.deepEqual((await c.read(at+19999)).offers,[])
  await deny(c.take(o,at+19999))
  assert.equal((await c.read(at+20000)).offers[0].priorityUntil,null)
  assert.equal((await f.admin({action:'list'},at+20000)).offers[0].priorityUntil,null)
  const won=await c.take(o,at+20000)
  assert.equal(won.currentOffer.id,o.id)
  assert.equal(won.currentOffer.priorityUntil,null)
  assert(!JSON.stringify(won).includes(a.id))
  await deny(a.take(o,at+20001))
})

test('Vietnam day uses completed times at midnight and snapshots do not change on a new day',async()=>{
  const f=fixture()
  const a=await f.add('Một'), b=await f.add('Hai')
  await a.order('done',midnight-40000)
  await a.outside(4,midnight-30000)
  const earlier=await f.post({},midnight-10000)
  assert.equal((await a.read(midnight)).offers.length,0)
  assert.equal((await b.read(midnight)).offers[0].id,earlier.id)
  await b.order('done',midnight)
  const later=await f.post({},midnight+1)
  assert.equal(later.priorityCount,1)
  assert.equal((await a.read(midnight+2)).offers[0].id,later.id)
  assert(!(await b.read(midnight+2)).offers.some(o=>o.id===later.id))
})

test('inactive drivers, other teams, and late arrivals cannot displace the scoped priority cohort',async()=>{
  const f=fixture()
  const a=await f.add('A'), b=await f.add('B'), c=await f.add('C'), other=await f.add('D')
  await a.outside(1)
  await b.outside(4)
  await c.change('break',at-500)
  const leader=await f.team(a,b,c)
  const o=await leader.post({prioritySeconds:20})
  assert.equal(o.priorityCount,1)
  assert.equal(o.priorityUntil,at+20000)
  assert(!Object.hasOwn(o,'priorityIds'))
  assert.equal((await a.read()).offers.length,1)
  await c.change('free',at+1)
  for(const d of [b,c,other])assert.equal((await d.read(at+2)).offers.length,0)
  assert.equal((await c.read(at+20000)).offers[0].id,o.id)
  assert.equal((await other.read(at+20000)).offers.length,0)
  await deny(other.take(o,at+20001))
})

test('release is immediate and permanent when all priority drivers become busy',async()=>{
  const f=fixture()
  const a=await f.add('A'), b=await f.add('B'), c=await f.add('C')
  await c.outside(1)
  const o=await f.post()
  await a.change('break',at+1)
  assert.equal((await c.read(at+2)).offers.length,0)
  await b.change('outside',at+3)
  assert.equal((await c.read(at+4)).offers[0].priorityUntil,null)
  await a.change('free',at+5)
  assert.equal((await c.take(o,at+6)).currentOffer.id,o.id)
})

test('in-flight priority claim loses eligibility if the driver leaves the team',async()=>{
  const f=fixture()
  const a=await f.add('A'), b=await f.add('B')
  await b.outside(2)
  const leader=await f.team(a,b)
  const o=await f.post({teamId:leader.id})
  assert.equal(o.priorityCount,1)
  f.race(()=>leader.setMembers(b))
  await deny(a.take(o,at+2))
  assert.equal((await b.read(at+3)).offers[0].priorityUntil,null)
  assert.equal((await b.take(o,at+4)).currentOffer.id,o.id)
})

test('two tied priority drivers racing to accept still produce only one winner',async()=>{
  const f=fixture()
  const a=await f.add('A'), b=await f.add('B'), c=await f.add('C')
  await c.order()
  const o=await f.post()
  let won
  f.race(async()=>{won=await b.take(o,at+1)})
  await deny(a.take(o,at+2))
  assert.equal(won.currentOffer.id,o.id)
  assert.equal(won.currentOffer.priorityUntil,null)
  assert.equal((await a.read(at+5)).driver.status,'free')
  assert.equal((await c.read(at+25000)).offers.length,0)
})

test('opt-out and all tied have no reserved cohort, and priority never extends expiration',async()=>{
  const f=fixture()
  const a=await f.add('A'), b=await f.add('B')
  const t=await f.team(a,b)
  const all=await f.post()
  assert.equal(all.priorityUntil,null)
  assert.equal(all.priorityCount,0)
  await b.outside(3,at+1)
  const now=at+2
  const owner=await f.post({prioritySeconds:0},now)
  const manager=await t.post({prioritySeconds:0},now)
  for(const o of [owner,manager]){
    assert.equal(o.prioritySeconds,0)
    assert.equal(o.priorityUntil,null)
    assert.deepEqual(f.stored().offers.find(x=>x.id===o.id).priorityIds,[])
  }
  for(const d of [a,b])assert.equal((await d.read(now)).offers.length,3)
  await deny(a.take(owner,owner.expires))
})

test('priority settings are strict and the issuer cannot forge the minimum-count pool',async()=>{
  const f=fixture()
  const a=await f.add('A'), b=await f.add('B')
  await b.outside(2)
  const leader=await f.team(a,b)
  for(const value of [true,false,-1,1,21,19.5,null,'0','20',[],{}]){
    await deny(leader.post({prioritySeconds:value}),400)
    await deny(f.post({prioritySeconds:value}),400)
  }
  await deny(leader.post({priorityIds:[b.id],priorityUntil:at+300000}),403)
  const o=await f.post({priorityIds:[b.id],priorityUntil:at+300000})
  assert.equal(o.priorityUntil,at+20000)
  assert.deepEqual(f.stored().offers[0].priorityIds,[a.id])
  assert.equal(f.stored().offers.length,1)
})
