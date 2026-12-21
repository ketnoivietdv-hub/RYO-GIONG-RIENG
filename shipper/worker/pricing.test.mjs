import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dispatch, quoteFare, officeRates, officePricing, DEFAULT_OUTSIDE_RATES} from './engine.mjs'

async function fixture(){
  let raw,rev=0,now=Date.parse('2026-12-21T09:00:00+07:00')
  const bucket={
    async get(){const text=raw;return text?{etag:String(rev),json:async()=>JSON.parse(text)}:null},
    async put(key,value,{onlyIf}){
      if(rev?onlyIf.get('If-Match')!=='"'+rev+'"':onlyIf.get('If-None-Match')!=='*')return null
      raw=value
      return {etag:String(++rev)}
    }
  }
  const admin=(action='list',fields={})=>dispatch({action,...fields},true,bucket,++now)
  const {issued}=await admin('add',{name:'Nam thử'})
  async function driver(action,fields={}){
    const {driver:{version}}=await dispatch({action:'me',code:issued.code},false,bucket,++now)
    return dispatch({action,...issued,version,...fields},false,bucket,++now)
  }
  await driver('status',{status:'free'})
  return {admin,bucket,issued,driver,clock:()=>++now}
}
const reject=(p,status=400)=>assert.rejects(p,e=>e.status===status)
const tiers=(rows,mode='tiers')=>({mode,base:0,perKm:0,tiers:rows})

test('empty ledger exposes default 1.000/2.000 rates and an empty km table',async()=>{
  const {admin}=await fixture()
  const view=await admin()
  assert.deepEqual(view.outsideRates,DEFAULT_OUTSIDE_RATES)
  assert.deepEqual(view.pricing,{mode:'tiers',base:0,perKm:0,tiers:[]})
  assert.deepEqual(officeRates({}),DEFAULT_OUTSIDE_RATES)
  assert.equal(quoteFare(view.pricing,'3').error,'Chưa có bảng giá km.')
})

test('owner can change the two self-claim rates; other amounts stay rejected',async()=>{
  const {admin,issued,bucket}=await fixture()
  await admin('pricingSave',{commissionVersion:0,outsideRates:{low:1500,high:3000},pricing:tiers([])})
  const view=await admin()
  assert.deepEqual(view.outsideRates,{low:1500,high:3000})
  const d=view.drivers[0]
  await admin('status',{id:d.id,version:d.version,status:'outside'})
  const busy=(await admin()).drivers[0]
  const ended=(await admin('status',{id:busy.id,version:busy.version,status:'free',count:2})).drivers[0]
  const trip=ended.outside[0].id
  await reject(admin('outsideAll',{id:ended.id,version:ended.version,trips:[trip],rate:1000}))
  await reject(admin('outsideAll',{id:ended.id,version:ended.version,trips:[trip],rate:2000}))
  const priced=(await admin('outsideAll',{id:ended.id,version:ended.version,trips:[trip],rate:1500})).drivers[0]
  assert.equal(priced.outside[0].rate,1500)
  await reject(dispatch({action:'pricingSave',commissionVersion:1,outsideRates:{low:1500,high:3000},pricing:tiers([]),code:issued.code},false,bucket),403)
})

test('legacy two-price selector follows the configured pair',async()=>{
  const {admin,driver}=await fixture()
  await admin('pricingSave',{commissionVersion:0,outsideRates:{low:1500,high:3000},pricing:tiers([])})
  const o=(await admin('offerPost',{requestId:crypto.randomUUID(),from:'Chợ',to:'Bến',senderPhone:'0912000111',
    receiverPhone:'0987000222',details:'',minutes:10,prioritySeconds:0,teamId:null,fare:20000,rate:1500})).offers[0]
  assert.equal(o.rate,1500)
  await reject(admin('offerPost',{requestId:crypto.randomUUID(),from:'Chợ',to:'Bến',senderPhone:'0912000111',
    receiverPhone:'0987000222',details:'',minutes:10,prioritySeconds:0,teamId:null,rate:1000}))
  await driver('offerTake',{offerId:o.id})
})

test('manager commission low/high caps follow the configured rates',async()=>{
  const {admin}=await fixture()
  await reject(admin('managerSave',{commissionVersion:0,manager:{name:'A',mode:'flat',flow:'ryo',low:1001,high:2000,all:true,members:[]}}))
  await admin('pricingSave',{commissionVersion:0,outsideRates:{low:1500,high:3000},pricing:tiers([])})
  const saved=await admin('managerSave',{commissionVersion:1,manager:{name:'A',mode:'flat',flow:'ryo',low:400,high:900,all:true,members:[]}})
  assert.equal(saved.managers[0].low,400)
  await reject(admin('managerSave',{commissionVersion:2,manager:{...saved.managers[0],high:3001}}))
  const d=saved.drivers[0]
  await admin('status',{id:d.id,version:d.version,status:'outside'})
  const ended=(await admin('status',{id:d.id,version:(await admin()).drivers[0].version,status:'free',count:2})).drivers[0]
  const trip=ended.outside[0]
  assert.equal(trip.share.rateLow,1500)
  assert.equal(trip.share.rateHigh,3000)
  const rated=(await admin('outsideAll',{id:ended.id,version:ended.version,trips:[trip.id],rate:1500})).drivers[0]
  assert.equal(rated.outside[0].share.amount,800)
})

test('km quote uses inclusive tiers and per-km rounding up',async()=>{
  const table=tiers([{from:0,to:30,price:15000},{from:31,to:50,price:25000}])
  assert.equal(quoteFare(table,'0').fare,15000)
  assert.equal(quoteFare(table,'3').fare,15000)
  assert.equal(quoteFare(table,3.1).fare,25000)
  assert.equal(quoteFare(table,'5').fare,25000)
  assert.equal(quoteFare(table,'6').error,'Không có mức giá cho số km này.')
  const perKm={mode:'perKm',base:10000,perKm:3000,tiers:[]}
  assert.equal(quoteFare(perKm,'0').fare,10000)
  assert.equal(quoteFare(perKm,'0.1').fare,13000)
  assert.equal(quoteFare(perKm,'2').fare,16000)
  assert.equal(quoteFare(perKm,'2.1').fare,19000)
})

test('pricingSave rejects overlap, bad money, and manager writes',async()=>{
  const {admin,issued,bucket,clock}=await fixture()
  await reject(admin('pricingSave',{commissionVersion:0,outsideRates:{low:1000,high:1000},pricing:tiers([])}))
  await reject(admin('pricingSave',{commissionVersion:0,outsideRates:{low:1000,high:2000},
    pricing:tiers([{from:0,to:30,price:15000},{from:30,to:50,price:20000}])}))
  await reject(admin('pricingSave',{commissionVersion:0,outsideRates:{low:-1,high:2000},pricing:tiers([])}))
  const ok=await admin('pricingSave',{commissionVersion:0,outsideRates:{low:1200,high:2500},
    pricing:{mode:'perKm',base:8000,perKm:2000,tiers:[]}})
  assert.equal(ok.pricing.mode,'perKm')
  assert.equal(ok.outsideRates.low,1200)
  const team=await admin('teamSave',{name:'Nhóm giá',members:[ok.drivers[0].id],rights:['broadcast']})
  const {code}=team.issuedTeam
  await reject(dispatch({action:'pricingSave',code,teamVersion:1,commissionVersion:1,
    outsideRates:{low:1200,high:2500},pricing:ok.pricing},'team',bucket,clock()),403)
  const roster=await dispatch({action:'list',code},'team',bucket,clock())
  assert.deepEqual(roster.outsideRates,{low:1200,high:2500})
  assert.equal(roster.pricing.perKm,2000)
  await reject(dispatch({action:'pricingSave',code:issued.code,commissionVersion:1,
    outsideRates:{low:1200,high:2500},pricing:ok.pricing},false,bucket,clock()),403)
})

test('officePricing ignores a damaged stored table without throwing',()=>{
  assert.deepEqual(officePricing({pricing:{mode:'nope'}}),{mode:'tiers',base:0,perKm:0,tiers:[]})
  assert.deepEqual(officePricing({pricing:{mode:'tiers',tiers:[{from:0,to:10,price:-1}]}}),{mode:'tiers',base:0,perKm:0,tiers:[]})
})
