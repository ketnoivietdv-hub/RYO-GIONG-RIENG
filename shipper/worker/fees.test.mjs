import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dispatch} from './engine.mjs'

// One isolated conditional storage object and a controllable clock per test.
// All actions run through the same role boundary as in production.
async function fixture(){
  let raw,rev=0,now=Date.parse('2026-10-01T09:00:00+07:00')
  const bucket={
    async get(){const text=raw;return text?{etag:String(rev),json:async()=>JSON.parse(text)}:null},
    async put(key,value,{onlyIf}){
      if(rev?onlyIf.get('If-Match')!=='"'+rev+'"':onlyIf.get('If-None-Match')!=='*')return null
      raw=value
      return {etag:String(++rev)}
    }
  }
  const admin=(action='list',fields={})=>dispatch({action,...fields},true,bucket,++now)
  async function ready(name){
    const {issued}=await admin('add',{name})
    const me=()=>dispatch({action:'me',code:issued.code},false,bucket,++now)
    async function update(action,fields={}){
      const {driver:{version}}=await me()
      return dispatch({action,...issued,version,...fields},false,bucket,++now)
    }
    await update('status',{status:'free'})
    return {id:issued.id,me,update}
  }
  const a=await ready('Giao thử A')
  const post=async fields=>(await admin('offerPost',{...job(),teamId:null,...fields})).offers[0]
  async function finish(fields){
    const o=await post(fields)
    await a.update('offerTake',{offerId:o.id})
    const state=await admin('offerFinish',{offerId:o.id})
    return state.drivers.find(d=>d.id===a.id).outside.at(-1)
  }
  async function setManager(data){
    const {commissionVersion}=await admin()
    const manager={name:'Nhóm thử',all:true,members:[],flow:'ryo',...data}
    return (await admin('managerSave',{commissionVersion,manager})).managers[0]
  }
  async function edit(trip,fee,count=1){
    const {drivers,commissionVersion}=await admin()
    const {version}=drivers.find(d=>d.id===a.id)
    return admin('outsideRate',{id:a.id,version,commissionVersion,trip:trip.id,count,...fee})
  }
  return {admin,ready,a,post,finish,setManager,edit,bucket,revisions:()=>rev,clock:()=>++now}
}
const job=()=>({requestId:crypto.randomUUID(),from:'Gần chợ',to:'Khu trường học',senderPhone:'0912000111',receiverPhone:'0987000222',fare:24000,minutes:10,prioritySeconds:0})
const flat=rate=>({rateMode:'flat',rateBps:null,rate})
const pct=(rateBps,rate)=>({rateMode:'percent',rateBps,rate})
const later={rateMode:'later',rateBps:null,rate:null}
const sameFee=(row,expected)=>{
  const {rateMode,rateBps,rate}=row
  assert.deepEqual({rateMode,rateBps,rate},expected)
}
const reject=(request,...statuses)=>assert.rejects(request,e=>statuses.includes(e.status)&&!!e.message)

test('percentage fee persists from preview through driver claim, owner completion, collection and commission settlement',async()=>{
  const {admin,a,setManager,post,edit}=await fixture()
  const manager=await setManager({mode:'percent',bps:2500})
  const expected=pct(1250,3000) // 12.50% of 24,000. Commission is 25% of 3,000.
  const o=await post(expected)
  sameFee(o,expected)
  sameFee((await a.me()).offers[0],expected)
  const taken=await a.update('offerTake',{offerId:o.id})
  sameFee(taken.currentOffer,expected)
  assert.equal(taken.currentOffer.fare-taken.currentOffer.rate,21000)
  const done=await admin('offerFinish',{offerId:o.id})
  const d=done.drivers[0],t=d.outside[0]
  sameFee(done.offers[0],expected)
  sameFee(t,expected)
  assert.equal(t.offerFare,24000)
  assert.equal(t.share.amount,750)
  assert.equal(t.collected,null)
  const paid=await admin('outsideCollect',{id:d.id,version:d.version,trip:t.id,commissionVersion:done.commissionVersion})
  assert(paid.drivers[0].outside[0].collected)
  await reject(edit(t,flat(1500)),409)
  const settled=await admin('shareSettle',{managerId:manager.id,flow:'ryo',trips:[t.id],
    expectedGross:3000,expectedShare:750,commissionVersion:paid.commissionVersion})
  assert(settled.drivers[0].outside[0].share.settled)
  sameFee(settled.offers[0],expected)
})

test('percentage rounds half up once to a whole đồng, including fractional percentages and boundaries',async()=>{
  const {post}=await fixture()
  for(const [fare,bps,fee] of [[10001,5000,5001],[10001,4999,4999],[19500,750,1463],
    [1,1,0],[100000000,10000,100000000],[100000000,1,10000],[20000,0,0]]){
    const expected=pct(bps,fee)
    sameFee(await post({fare,...expected}),expected)
  }
})

test('fixed prices are independent of the fare and legacy requests remain compatible',async()=>{
  const {post,finish}=await fixture()
  for(const amount of [0,1,1500,3000,100000000]){
    sameFee(await finish({fare:null,...flat(amount)}),flat(amount))
  }
  for(const rate of [null,1000,2000])assert.equal((await post({rate})).rate,rate)
  await reject(post({rate:1500}),400)
})

test('invalid amounts, precision, modes, missing fare or forged percentage totals never change storage',async()=>{
  const {post,revisions}=await fixture()
  const start=revisions()
  for(const data of [
    flat(-1),flat(1.5),flat('1000'),flat(null),flat(100000001),{...flat(1000),rateBps:10},
    pct(-1,0),pct(10001,24002),pct(500.1,1200),pct('500',1200),pct(null,0),pct(500,1201),
    {...pct(500,0),fare:null},{...pct(500,0),fare:0},{...pct(1000,0),fare:1.5},
    {...later,rate:1000},{...later,rateBps:500},{...flat(2000),rateMode:'unknown'}
  ])await reject(post(data),400,409)
  assert.equal(revisions(),start)
})

test('group creation uses the same fee checks and only the intended group can claim',async()=>{
  const {admin,ready,a,bucket,clock}=await fixture()
  const b=await ready('Giao thử B')
  const group=await admin('teamSave',{name:'Quản lý thử',members:[a.id],rights:['broadcast','done']})
  const {code,id}=group.issuedTeam
  const teamVersion=group.teams.find(t=>t.id===id).version
  const lead=(action,extra={})=>dispatch({action,code,teamVersion,...extra},'team',bucket,clock())
  await reject(lead('offerPost',{...job(),...pct(750,1234)}),400,409)
  const expected=pct(750,1800)
  const [o]=(await lead('offerPost',{...job(),...expected})).offers
  sameFee(o,expected)
  assert.equal((await b.me()).offers.length,0)
  await reject(b.update('offerTake',{offerId:o.id}),403,404,409)
  await reject(a.update('offerTake',{offerId:o.id,...flat(0)}),403)
  sameFee((await a.update('offerTake',{offerId:o.id})).currentOffer,expected)
  sameFee((await lead('offerFinish',{offerId:o.id})).offers[0],expected)
  sameFee((await admin()).drivers.find(d=>d.id===a.id).outside[0],expected)
})

test('deferred fee edits use the original fare and keep the offer, trip and commission in sync',async()=>{
  const {setManager,finish,edit}=await fixture()
  await setManager({mode:'percent',bps:1000})
  const t=await finish(later)
  sameFee(t,later)
  assert.equal(t.share.amount,null)
  await reject(edit(t,pct(1250,3000),2),409)
  await reject(edit(t,{...pct(1250,1250),fare:10000}),400,409)
  const revised=await edit(t,pct(1250,3000))
  sameFee(revised.offers[0],pct(1250,3000))
  sameFee(revised.drivers[0].outside[0],pct(1250,3000))
  assert.equal(revised.drivers[0].outside[0].share.amount,300)
  const fixed=await edit(t,flat(1750))
  sameFee(fixed.offers[0],flat(1750))
  sameFee(fixed.drivers[0].outside[0],flat(1750))
  assert.equal(fixed.drivers[0].outside[0].share.amount,175)
  const noFare=await finish({fare:null,...later})
  await reject(edit(noFare,pct(1000,0)),400,409)
})

test('legacy flat commissions never silently apply a 2,000 tier to custom fees; owner can assign a capped fallback',async()=>{
  const {admin,setManager,finish}=await fixture()
  const rules={mode:'flat',low:300,high:800,flow:'confirmed'}
  const m=await setManager(rules)
  const t=await finish(flat(1500))
  assert.equal(t.share.amount,null)
  await reject(admin('shareSettle',{managerId:m.id,flow:rules.flow,trips:[t.id],commissionVersion:(await admin()).commissionVersion,
    expectedGross:1500,expectedShare:0}),409)
  await setManager({...rules,id:m.id,other:600})
  assert.equal((await admin()).drivers[0].outside[0].share.amount,null)
  const assigned=await admin('shareAssign',{trips:[t.id],managerId:m.id,commissionVersion:(await admin()).commissionVersion})
  assert.equal(assigned.drivers[0].outside[0].share.amount,600)
  for(const [fee,amount] of [[flat(350),350],[flat(0),0],[pct(0,0),0],[pct(1250,3000),600],
    [pct(500,1000),300],[pct(1000,2000),800]]){
    const trip=await finish({fare:fee.rate===3000?24000:20000,...fee})
    assert.equal(trip.share.amount,amount)
  }
})

test('invalid flat fallback settings are rejected without modifying the saved manager',async()=>{
  const {setManager,revisions}=await fixture()
  const rules={mode:'flat',low:200,high:500}
  const {id}=await setManager({...rules,other:0})
  const start=revisions()
  for(const other of [-1,1.1,'150',100000001])await reject(setManager({...rules,id,other}),400)
  assert.equal(revisions(),start)
})
