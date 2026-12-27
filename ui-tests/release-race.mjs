import {JSDOM,VirtualConsole} from 'jsdom'
import {readFileSync} from 'node:fs'
import {runInContext} from 'node:vm'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {dispatch} from '../shipper/worker/engine.mjs'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../shipper/driver/',import.meta.url))
const errors=[],calls=[]
let now=Date.parse('2026-10-01T09:00:00+07:00'),raw='',etag='',seq=0
const bucket={
  async get(){if(raw){const copy=raw;return {etag,json:async()=>JSON.parse(copy)}}return null},
  async put(k,v,{onlyIf}){await delay(3); if(onlyIf.get('If-None-Match')==='*'){if(raw)return null}else if(onlyIf.get('If-Match')!=='"'+etag+'"')return null;raw=v;etag='e'+(++seq);return {etag}}
}
const admin=(action,props={})=>dispatch({action,...props},true,bucket,now)
async function driver(name){
 const {issued}=await admin('add',{name})
 const vc=new VirtualConsole()
 vc.on('jsdomError',e=>errors.push(e.cause||e))
 const dom=new JSDOM(readFileSync(root+'index.html','utf8'),{url:'https://driver.example/',runScripts:'outside-only',virtualConsole:vc,pretendToBeVisual:true})
 const w=dom.window,doc=w.document,$=selector=>doc.querySelector(selector)
 const ctx=dom.getInternalVMContext()
 const pollers=new Map()
 Object.assign(w,{
  setInterval(fn,ms){pollers.set(ms,fn);return ms},
  async fetch(path,opts){
   try{
    assert.equal(path,'/api/shipper')
    const req=JSON.parse(opts.body)
    calls.push(name+'.'+req.action)
    return Response.json(await dispatch(req,false,bucket,now))
   }catch(e){if(!e.status)errors.push(e);return Response.json({error:e.message},{status:e.status||500})}
  }
 })
 Object.assign(w.HTMLDialogElement.prototype,{showModal(){this.open=true},close(){this.open=false}})
 runInContext(readFileSync(root+'alerts.js','utf8'),ctx,{filename:'alerts.js'});runInContext(readFileSync(root+'driver.js','utf8'),ctx,{filename:'driver.js'})
 const assertOK=async()=>{await delay(40);if(errors.length)throw errors[0]}
 const click=async s=>{const el=$(s);assert(el,s);assert(!el.disabled,'disabled '+s);assert(!el.closest('[hidden]'),'hidden '+s);el.click();await assertOK()}
 const poll=async()=>{pollers.get(8000)();await assertOK()}
 $('#who').value=name
 $('#code').value=issued.code
 await click('#enter')
 await click('#free')
 return {w,$,poll,click,name}
}
const a=await driver('A')
const b=await driver('B')
const both=[a,b]
const post=()=>admin('offerPost',{teamId:null,from:'Chợ sáng',to:'Khu trung tâm',senderPhone:'0912000111',receiverPhone:'0987000222',details:'ghi chú bí mật',fare:15000,rate:2000,minutes:5,requestId:crypto.randomUUID()})
const take='[data-offer-take]'
try{
 const [offer]=(await post()).offers
 for(const x of both){await x.poll();assert(!x.w.document.body.textContent.includes(offer.details));assert(!x.w.document.body.textContent.includes(offer.senderPhone));await x.click(take)}
 await Promise.all(both.map(x=>x.click('#confirm')))
 const accepted=both.filter(x=>!x.$('#currentOffer').hidden)
 assert.equal(accepted.length,1)
 const [winner]=accepted
 const [loser]=both.filter(x=>x!==winner)
 assert.equal(winner.$('#offerDetails').textContent,offer.details)
 assert(winner.$('#offerContacts a[href="tel:'+offer.senderPhone+'"]'))
 assert(winner.$('#offerContacts a[href="tel:'+offer.receiverPhone+'"]'))
 assert(!loser.w.document.body.textContent.includes(offer.details))
 assert(!loser.w.document.body.textContent.includes(offer.senderPhone))
 assert(!loser.$(take))
 assert(loser.$('#notice').textContent.includes('đã có người nhận'))
 assert(winner.$('#controls').hidden)
 now+=20*60000
 await winner.poll()
 assert.equal(winner.$('#offerDetails').textContent,offer.details)
 await winner.click('#offerFinish')
 await winner.click('#confirm')
 assert.equal(winner.$('#outsideCount').textContent,'1')
 assert.equal(winner.$('#offerDetails').textContent,'')
 const result=await admin('list')
 const trips=result.drivers.flatMap(x=>x.outside)
 assert.equal(trips.length,1)
 assert.equal(trips[0].offerRef,offer.ref)
 assert.equal(trips[0].rate,2000)
 assert.equal(result.offers[0].driverName,winner.name)
 assert.equal(result.offers[0].state,'done')
 assert.equal(result.offers[0].details,'')
 assert.equal(result.offers[0].senderPhone,'')
 assert.equal(result.offers[0].receiverPhone,'')
 const [next]=(await post()).offers
 await loser.poll();await loser.click(take);await loser.click('#confirm')
 await loser.click('#offerCancel');await loser.click('#confirm')
 assert.equal(loser.$('#outsideCount').textContent,'0')
 assert.equal((await admin('list')).drivers.flatMap(x=>x.outside).length,1)
 assert.equal((await admin('list')).offers.find(o=>o.id===next.id).state,'cancelled')
 const [last]=(await post()).offers
 await loser.poll(); await winner.poll()
 assert(loser.$('.offer-priority'))
 assert(!winner.$(take))
 now+=21000
 await loser.poll();assert(!loser.$('.offer-priority'))
 await winner.poll();await winner.click(take)
 await admin('offerWithdraw',{offerId:last.id})
 await winner.poll()
 assert(!winner.$(take));assert(!winner.$('#review').open)
 console.log('Two linked driver DOMs, middleware engine, competing claims, payout, privacy, cancellation and withdrawal passed. Total',calls.length,'driver requests.')
}finally{both.forEach(x=>x.w.close())}
