import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {runInContext} from 'node:vm'
import {setTimeout as sleep} from 'node:timers/promises'
import {JSDOM,VirtualConsole} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'

// Open four independent pages in jsdom. All POSTs run against the same local
// engine and conditional in-memory store. Nothing is sent to any server.
const path=rel=>fileURLToPath(new URL(rel,import.meta.url))
const kit=existsSync(path('../shipper/worker/engine.mjs'))
const office=path(kit?'../van-phong/dist/':'../../sites/ryo-giong-rieng/dist/')
const portal=path(kit?'../shipper/driver/':'../../sites/shipper-ryo-giong-rieng/driver/')
const {dispatch}=await import(new URL(kit?'../shipper/worker/engine.mjs':'../../sites/shipper-ryo-giong-rieng/worker/engine.mjs',import.meta.url))
let raw,etag=0,clock=Date.parse('2026-12-15T09:30:00+07:00'),clipboard='',pending=0
const bucket={
  async get(){const body=raw;return body?{etag:String(etag),json:async()=>JSON.parse(body)}:null},
  async put(key,body,{onlyIf}){
    if(etag?onlyIf.get('If-Match')!=='"'+etag+'"':onlyIf.get('If-None-Match')!=='*')return null
    raw=body
    return {etag:String(++etag)}
  }
}
const pages=[],errors=[],actions=[],rejections=[]
const admin=(action='list',fields={})=>dispatch({action,...fields},true,bucket,clock)
const url='https://courier.example/'
const note='Gặp khách tại cổng <A> & điểm hẹn riêng',note2='Ghi chú nội bộ chuyến thứ hai'
const goods='2kg gạo, 1 lốc sữa'
const senderPhone='0912000111',receiverPhone='0987000222'
async function idle(){
  for(let i=0;i<100;i++){
    await sleep(8)
    if(errors.length)throw errors[0]
    if(!pending)return
  }
  throw Error('Outstanding request')
}
function page(role){
  const owner=role===true,team=role==='team',base=owner?office:portal
  const virtualConsole=new VirtualConsole()
  virtualConsole.on('jsdomError',e=>errors.push(e.cause||e))
  const dom=new JSDOM(readFileSync(base+(team?'manager.html':'index.html'),'utf8'),{
    url:owner?'https://office.example/#offers':url+(team?'quan-ly':''),
    runScripts:'outside-only',pretendToBeVisual:true,virtualConsole
  })
  const w=dom.window,doc=w.document
  pages.push(w)
  w.Date.now=()=>clock
  Object.assign(w,{indexedDB,Blob,TextEncoder,TextDecoder,Uint8Array,structuredClone,scrollTo(){},
    async fetch(endpoint,opts){
      pending++
      try{
        assert.equal(endpoint,owner?'/api/dispatch':team?'/api/team':'/api/shipper')
        assert.equal(opts.method,'POST')
        assert.equal(opts.headers['X-Ryo-Dispatch'],'1')
        const req=JSON.parse(opts.body)
        actions.push(req.action)
        clock+=1000
        const reply=await dispatch(req,role,bucket,clock)
        if(owner)reply.groupUrl=url
        else {
          const text=JSON.stringify(reply)
          assert(!text.includes('digest')&&!text.includes(req.code),'secret exposed')
          if(!team&&!reply.currentOffer)assert(!text.includes(note)&&!text.includes(note2)&&!text.includes(senderPhone)&&!text.includes(receiverPhone),'notes leaked to an unassigned driver')
          if(team)assert(!text.includes(note),'owner notes exposed to manager')
        }
        return Response.json(reply)
      }catch(e){
        if(!e.status)errors.push(e)
        rejections.push(e.status)
        return Response.json({error:e.message},{status:e.status||500})
      }finally{pending--}
    }
  })
  Object.assign(w.HTMLDialogElement.prototype,{
    showModal(){this.open=true},
    close(){if(this.open){this.open=false;queueMicrotask(()=>this.dispatchEvent(new w.Event('close')))}}
  })
  w.Element.prototype.scrollIntoView=()=>{}
  w.navigator.clipboard={writeText:async value=>{clipboard=value}}
  for(const script of doc.scripts){
    const src=script.getAttribute('src')
    if(src)runInContext(readFileSync(base+src.replace(/^\//,'').split('?')[0],'utf8'),dom.getInternalVMContext(),{filename:src})
  }
  const $=s=>doc.querySelector(s)
  const find=s=>{
    const el=($('dialog[open]')||doc).querySelector(s)
    assert(el&&!el.closest('[hidden]')&&!el.disabled,'Unavailable control '+s)
    return el
  }
  async function click(s){find(s).click();await idle()}
  function fill(s,v){
    const el=find(s)
    el.value=String(v)
    assert.equal(el.value,String(v))
    for(const type of ['input','change'])el.dispatchEvent(new w.Event(type,{bubbles:true}))
  }
  return {$,click,fill}
}

async function login(role,code,name){
  const p=page(role)
  p.fill('#who',name)
  p.fill('#code',code)
  await p.click('#enter')
  assert(!p.$('#board').hidden)
  return p
}
async function add(name){
  const {issued:{id,code}}=await admin('add',{name})
  const p=await login(false,code,name)
  await p.click('#free')
  return {...p,id}
}
function checkCopy(o){
  assert(clipboard.includes(url)&&clipboard.includes(o.ref),'invitation must point to driver portal')
  for(const value of [note,note2,goods,o.from,o.to,o.id,o.senderPhone,o.receiverPhone,senderPhone,receiverPhone])assert(!clipboard.includes(value),'sensitive details in group invitation')
  clipboard=''
}
async function run(){
  const a=await add('Mai thử'),b=await add('Thảo thử')
  await admin('managerSave',{commissionVersion:0,manager:{name:'Nhóm hưởng phí',members:[],all:true,flow:'ryo',mode:'flat',low:300,high:800}})
  const {$,click,fill}=page(true)
  const tab=key=>click('[data-fleet="tab"][data-id="'+key+'"]')
  for(let i=0;i<100&&!$('[data-offer=add]');i++)await idle()
  await click('[data-offer=add]')
  assert($('#offer-priority').checked)
  assert($('#offer-driver'))
  assert.equal($('#offer-driver').value,'')
  assert.match($('#offer-eligible').textContent,/Chưa ai bật báo nền/)
  fill('#offer-paste','Zalo\nLấy chợ Giồng Riềng\nGiao bến xe\nGửi 0912 000 111 nhận 0987 000 222\nMua 2kg gạo, 1 lốc sữa')
  await click('#offer-parse')
  assert.equal($('#offer-from').value,'chợ Giồng Riềng')
  assert.equal($('#offer-to').value,'bến xe')
  assert.equal($('#offer-sender-phone').value,senderPhone)
  assert.equal($('#offer-receiver-phone').value,receiverPhone)
  assert.equal($('#offer-contents').value,goods)
  fill('#offer-from','Chợ thử')
  fill('#offer-to','Khu dân cư thử')
  fill('#offer-sender-phone',senderPhone)
  fill('#offer-receiver-phone',receiverPhone)
  fill('#offer-contents',goods)
  fill('#offer-fare','24.000')
  fill('#offer-rate','2000')
  fill('#offer-details',note)
  await click('#offer-review')
  assert($('#of-check').textContent.includes(goods))
  assert.equal((await admin()).offers.length,0,'posted before confirmation')
  await click('#offer-confirm')
  const o=(await admin()).offers[0]
  assert.equal(o.prioritySeconds,20)
  assert(o&&o.state==='open'&&o.teamId===null&&o.fare===24000&&o.rate===2000)
  assert.equal(o.contents,goods)
  assert.equal(o.senderPhone,senderPhone)
  assert.equal(o.receiverPhone,receiverPhone)
  assert($('[data-offer-state=open]').textContent.includes(goods))
  assert($('[data-offer-state=open] a[href="tel:'+senderPhone+'"]'))
  assert($('[data-offer-state=open] a[href="tel:'+receiverPhone+'"]'))
  await click('[data-offer=copy]')
  checkCopy(o)
  for(const p of [a,b]){
    await p.click('#refresh')
    const card=p.$('#offerList').textContent
    assert(card.includes(o.from)&&card.includes(o.to)&&card.includes(o.ref)&&card.includes(goods))
    assert(!card.includes(note)&&!card.includes(senderPhone)&&!card.includes(receiverPhone))
    await p.click('[data-offer-take]')
  }
  await a.click('#confirm')
  assert.equal(a.$('#offerDetails').textContent,note)
  assert(a.$('#deliveryInfo').textContent.includes(goods))
  assert(a.$('#offerContacts a[href="tel:'+senderPhone+'"]'))
  assert(a.$('#offerContacts a[href="tel:'+receiverPhone+'"]'))
  assert(!a.$('#offerDetails a'),'notes must be rendered as plain text')
  assert(a.$('#controls').hidden)
  await b.click('#confirm')
  assert.deepEqual(rejections,[409])
  assert(!b.$('[data-offer-take]')&&b.$('#currentOffer').hidden)
  await click('[data-fleet=refresh]')
  assert($('[data-offer-state=taken]').textContent.includes('Mai thử'))
  assert($('[data-offer-state=taken]').textContent.includes('0912 000 111'))
  assert($('[data-offer-state=taken]').textContent.includes('0987 000 222'))
  await a.click('#offerFinish')
  await a.click('#confirm')
  assert.equal(a.$('#outsideCount').textContent,'1')
  assert.equal(a.$('#offerDetails').textContent,'')
  assert(a.$('#offerContacts').hidden)
  const first=await admin()
  const winner=first.drivers.find(d=>d.id===a.id)
  assert.equal(winner.status,'free')
  assert.equal(winner.outside.length,1)
  const trip=winner.outside[0]
  assert(trip.offerRef===o.ref&&trip.count===1&&trip.rate===2000&&trip.share.amount===800)
  await click('[data-fleet=refresh]')
  assert($('[data-offer-state=done]'))
  await tab('outside')
  assert.equal($('#ox-body .ox-trip').querySelector('[data-ox=one]').dataset.trip,trip.id)
  assert($('#ox-body').textContent.includes('2.000')&&$('#ox-body').textContent.includes('800'))
  console.log('Owner broadcast, safe invitation, two competing claims, driver completion and fee report OK.')

  await tab('teams')
  await click('[data-team=add]')
  fill('#team-name','Nhóm điều phối')
  await click('[name=team-member][value="'+a.id+'"]')
  assert($('[name=team-right][value=broadcast]').checked)
  await click('#team-save')
  fill('#tm-password','NhomDieu@1368')
  await click('#team-confirm')
  const t=await login('team',$('#fl-secret').value,'Nhóm điều phối')
  await click('[data-fleet=close]')
  await t.click('#offerNew')
  assert(t.$('#offerPriority').checked)
  assert(t.$('#offerDriver'))
  assert.equal(t.$('#offerDriver').value,'')
  await t.click('#offerPriority')
  t.fill('#offerFrom','Khu hàng thử')
  t.fill('#offerTo','Cổng khu thử')
  t.fill('#offerSenderPhone',senderPhone)
  t.fill('#offerReceiverPhone',receiverPhone)
  t.fill('#offerContents',goods)
  await t.click('[data-fee-mode=later]')
  t.fill('#offerDetails',note2)
  await t.click('#offerReview')
  assert(t.$('#offerPreview').textContent.includes(goods))
  assert.equal((await admin()).offers.length,1)
  await t.click('#offerConfirm')
  const next=(await admin()).offers.find(row=>row.state==='open')
  assert.equal(next.contents,goods)
  assert.ok(next.authorTeam)
  await click('[data-fleet=refresh]')
  await tab('offers')
  assert.match($('#offer-list').textContent, /Quản lý/)
  assert.match($('#offer-list').textContent, /Nhóm điều phối/)
  await click('[data-offer-origin=team]')
  assert.match($('#offer-list').textContent, /Khu hàng thử/)
  await click('[data-offer-origin=office]')
  assert(!$('#offer-list').textContent.includes('Khu hàng thử'))
  assert.match($('#offer-list').textContent, /Văn phòng/)
  await click('[data-offer-origin=all]')
  await tab('teams')
  assert.equal(next.prioritySeconds,0)
  assert(next?.teamId&&next.rate===null)
  await t.click('[data-offer=copy]')
  checkCopy(next)
  await b.click('#refresh')
  assert(!b.$('[data-offer-take]'))
  await a.click('#refresh')
  await a.click('[data-offer-take]')
  await a.click('#confirm')
  assert.equal(a.$('#offerDetails').textContent,note2)
  await t.click('#refresh')
  assert(t.$('#offerLive').textContent.includes(goods))
  assert(!t.$('[data-action=status]'),'manual status cannot override an offer')
  await t.click('[data-offer=offerFinish]')
  await t.click('#offerConfirm')
  await a.click('#refresh')
  assert(a.$('#currentOffer').hidden)
  assert.equal(a.$('#outsideCount').textContent,'2')
  await click('[data-fleet=refresh]')
  assert($('.fl-audit').textContent.includes(next.ref))
  await tab('outside')
  await click('[data-ox=rate1]')
  await click('#ox-apply')
  const final=await admin()
  const records=final.drivers.find(d=>d.id===a.id).outside
  assert.equal(records.length,2)
  assert(records[1].rate===1000&&records[1].share.amount===300)
  assert.equal(final.offers.find(row=>row.id===next.id).rate,1000)
  assert.equal(final.drivers.find(d=>d.id===b.id).outside.length,0)
  assert.deepEqual(rejections,[409])
  console.log('Opt-in team posting, group boundaries, manager completion and later pricing OK.')
  await tab('offers')
  await click('[data-offer=add]')
  fill('#offer-from','Chợ thử')
  fill('#offer-to','Khu dân cư thử')
  fill('#offer-sender-phone',senderPhone)
  fill('#offer-receiver-phone',receiverPhone)
  fill('#offer-contents',goods)
  await click('[data-fee-mode=percent]')
  fill('#offer-fare','25.000')
  fill('#offer-percent','10')
  assert($('#offer-fee-preview').textContent.includes('2.500')&&$('#offer-fee-preview').textContent.includes('22.500'))
  await click('#offer-review')
  await click('#offer-confirm')
  const percent=(await admin()).offers.find(row=>row.state==='open')
  assert.equal(percent.rate,2500)
  assert.equal(percent.rateBps,1000)
  await b.click('#refresh')
  assert(b.$('#offerList').textContent.includes('22.500'))
  await b.click('[data-offer-take]')
  await b.click('#confirm')
  await b.click('#offerFinish')
  await b.click('#confirm')
  await click('[data-fleet=refresh]')
  await tab('outside')
  const priced=(await admin()).drivers.find(d=>d.id===b.id).outside[0]
  assert.equal(priced.share.amount,null)
  await click('[data-ox=edit][data-trip="'+priced.id+'"]')
  assert.equal($('#ox-mode').value,'percent')
  fill('#ox-percent','7,5')
  assert($('#ox-preview').textContent.includes('1.875'))
  await click('#ox-apply')
  assert.equal((await admin()).offers.find(row=>row.id===percent.id).rate,1875)
  assert.deepEqual(rejections,[409])
  console.log('Percentage preview, driver net amount, completion and fee correction OK.')

  await tab('offers')
  await click('[data-offer=add]')
  fill('#offer-from','Chợ giao thẳng')
  fill('#offer-to','Khu giao thẳng')
  fill('#offer-sender-phone',senderPhone)
  fill('#offer-receiver-phone',receiverPhone)
  fill('#offer-contents',goods)
  fill('#offer-driver',a.id)
  assert($('#offer-wait').hidden)
  fill('#offer-fare','18.000')
  fill('#offer-rate','1000')
  await click('#offer-review')
  assert($('#of-check').textContent.includes('Mai thử'))
  assert($('#of-check').textContent.includes('Giao thẳng'))
  await click('#offer-confirm')
  const assigned=(await admin()).offers.find(row=>row.from==='Chợ giao thẳng')
  assert.equal(assigned.state,'taken')
  assert.equal(assigned.driverId,a.id)
  assert.equal(assigned.prioritySeconds,0)
  await click('[data-fleet=refresh]')
  assert($('[data-offer-state=taken]').textContent.includes('Giao thẳng'))
  await a.click('#refresh')
  assert(!a.$('#currentOffer').hidden)
  assert(a.$('#offerContacts a[href="tel:'+senderPhone+'"]'))
  await b.click('#refresh')
  assert(!b.$('[data-offer-take]'))
  await a.click('#offerFinish')
  await a.click('#confirm')
  await a.click('#refresh')
  assert(a.$('#currentOffer').hidden)

  await t.click('#refresh')
  await t.click('#offerNew')
  t.fill('#offerDriver',a.id)
  assert(t.$('#offerWaitFair').hidden)
  t.fill('#offerFrom','Khu giao quản lý')
  t.fill('#offerTo','Cổng giao quản lý')
  t.fill('#offerSenderPhone',senderPhone)
  t.fill('#offerReceiverPhone',receiverPhone)
  t.fill('#offerContents',goods)
  await t.click('[data-fee-mode=later]')
  await t.click('#offerReview')
  assert(t.$('#offerPreview').textContent.includes('Mai thử'))
  await t.click('#offerConfirm')
  const handed=(await admin()).offers.find(row=>row.from==='Khu giao quản lý')
  assert.equal(handed.state,'taken')
  assert.equal(handed.driverId,a.id)
  await a.click('#refresh')
  assert(!a.$('#currentOffer').hidden)
  await t.click('#refresh')
  assert(t.$('#offerLive').textContent.includes('Giao thẳng'))
  console.log('Office and manager assign-on-create, other driver excluded, phones on taken order OK.')

  await tab('pricing')
  await click('[data-fleet=refresh]')
  fill('#px-low','1.500')
  fill('#px-high','3.000')
  await click('#px-add')
  fill('[data-px=from]','0')
  fill('[data-px=to]','5')
  fill('[data-px=price]','25.000')
  fill('#px-km','3')
  assert($('#px-quote-out').textContent.includes('25.000'),'office km quote')
  await click('#px-save')
  const table=await admin()
  assert.deepEqual(table.outsideRates,{low:1500,high:3000})
  assert.equal(table.pricing.tiers[0].price,25000)
  await tab('offers')
  await click('[data-offer=add]')
  fill('#offer-km','3')
  assert.equal($('#offer-fare').value,'25.000')
  assert($('#offer-km-hint').textContent.includes('25.000'))
  assert($('#of-form [data-fee-amount="1500"]')&&$('#of-form [data-fee-amount="3000"]'))
  await click('[data-act=close]')
  await a.click('#offerFinish')
  await a.click('#confirm')
  await a.click('#refresh')
  assert(a.$('#currentOffer').hidden)
  await t.click('#refresh')
  await t.click('#offerNew')
  t.fill('#offerKm','3')
  assert.equal(t.$('#offerFare').value,'25.000')
  assert(t.$('#offerKmHint').textContent.includes('25.000'))
  console.log('Office bảng giá, km quote on Tạo đơn, manager quote OK.')

  await t.click('#offerBack')
  await tab('offers')
  await click('[data-offer=add]')
  fill('#offer-from','Chợ sửa VP')
  fill('#offer-to','Khu sửa VP')
  fill('#offer-sender-phone',senderPhone)
  fill('#offer-receiver-phone',receiverPhone)
  fill('#offer-contents',goods)
  fill('#offer-fare','20.000')
  fill('#offer-rate','1000')
  await click('#offer-review')
  await click('#offer-confirm')
  const drafted=(await admin()).offers.find(row=>row.from==='Chợ sửa VP')
  assert(drafted&&drafted.state==='open')
  await click('[data-fleet=refresh]')
  const card=$('[data-offer=edit][data-id="'+drafted.id+'"]')
  assert(card)
  await click('[data-offer=edit][data-id="'+drafted.id+'"]')
  fill('#offer-to','Khu đã sửa VP')
  await click('#offer-review')
  await click('#offer-confirm')
  assert.equal((await admin()).offers.find(row=>row.id===drafted.id).to,'Khu đã sửa VP')
  await click('[data-fleet=refresh]')
  assert($('[data-offer-state=open]').textContent.includes('Khu đã sửa VP'))
  await click('[data-offer=remove][data-id="'+drafted.id+'"]')
  await click('#offer-confirm')
  assert.equal((await admin()).offers.find(row=>row.id===drafted.id),undefined)
  await click('[data-fleet=refresh]')
  assert(!$('[data-id="'+drafted.id+'"]'))
  console.log('Office Sửa đơn then Xóa đơn removes the offer.')
}
try{
  await run()
  await idle()
  console.log(actions.length+' mocked requests including one expected conflict.')
}finally{
  for(const w of pages)w.close()
}
