import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInContext} from 'node:vm'
import {setTimeout as sleep} from 'node:timers/promises'
import {JSDOM, VirtualConsole} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'
import {dispatch} from '../shipper/worker/engine.mjs'

// All state, DOMs, files and secrets used by this test stay in memory.
// Never print objects returned by dispatch or values of private form fields.
const root=fileURLToPath(new URL('../van-phong/dist/',import.meta.url))
const driverRoot=fileURLToPath(new URL('../shipper/driver/',import.meta.url))
const managerName='Điều phối thử'
const fixture=[
  {name:'Hùng thử', count:2, rate:1000},
  {name:'Ngọc thử', count:3, rate:2000}
]
const gross=fixture.reduce((sum,d)=>sum+d.count*d.rate,0)
const orderCount=fixture.reduce((sum,d)=>sum+d.count,0)
const money=n=>n.toLocaleString('vi-VN')
let clock=Date.parse('2026-12-15T07:00:00+07:00'), revision=0, clipboard=''
const store=new Map(),urls=new Map(),downloads=[],errors=[],pages=[],requests=[]
const bucket={
  async get(key) {
    const entry=store.get(key)
    if (!entry) return null
    return {etag:entry.etag,json:async()=>JSON.parse(entry.body)}
  },
  async put(key,body,{onlyIf,httpMetadata}) {
    assert.equal(httpMetadata.cacheControl,'private, no-store')
    const existing=store.get(key)
    if (onlyIf.get('If-None-Match')==='*') {
      if (existing) return null
    } else if (!existing || onlyIf.get('If-Match')!=='"'+existing.etag+'"') return null
    const etag='v'+ ++revision
    store.set(key,{etag,body})
    return {etag}
  }
}
const snapshot=()=>dispatch({action:'list'},true,bucket,clock)
const driverState=async person=>(await snapshot()).drivers.find(d=>d.name===person.name)
const verifyOwnResponse=data=>{
  assert(!('drivers' in data),'driver should only receive their own activity')
  assert(!('managers' in data || 'commission' in data),'manager data leaked')
  const keys=['id','name','status','since','version','active','today','outsideToday']
  assert(Object.keys(data.driver).every(key=>keys.includes(key)),'unexpected driver fields')
  assert(!JSON.stringify(data).includes(managerName),'manager name visible in driver response')
}

function openPage(admin) {
  const path=admin?root:driverRoot
  const virtualConsole=new VirtualConsole()
  virtualConsole.on('jsdomError',e=>errors.push(e.cause||e))
  const dom=new JSDOM(readFileSync(path+'index.html','utf8'),{
    url:admin?'https://office.example/':'https://driver.example/',
    virtualConsole,runScripts:'outside-only',pretendToBeVisual:true
  })
  const w=dom.window,doc=w.document,ctx=dom.getInternalVMContext()
  pages.push(w)
  w.Date.now=()=>clock
  const $=s=>doc.querySelector(s),all=s=>[...doc.querySelectorAll(s)]
  Object.assign(w,{indexedDB,Blob,structuredClone,TextEncoder,TextDecoder,Uint8Array,scrollTo(){},
    async fetch(url,opts){
      try {
        assert.equal(url,admin?'/api/dispatch':'/api/shipper')
        assert.equal(opts.method,'POST')
        assert.equal(opts.headers['X-Ryo-Dispatch'],'1')
        const body=JSON.parse(opts.body)
        requests.push({action:body.action,admin})
        if(!['list','me'].includes(body.action)) clock+=60000
        const data=await dispatch(body,admin,bucket,clock)
        if(!admin) verifyOwnResponse(data)
        return Response.json(data)
      } catch(e) {
        if(!e.status) errors.push(e)
        return Response.json({error:e.message},{status:e.status||500})
      }
    }
  })
  Object.assign(w.HTMLDialogElement.prototype,{
    showModal(){this.open=true},
    close(){
      if(!this.open)return
      this.open=false
      queueMicrotask(()=>this.dispatchEvent(new w.Event('close')))
    }
  })
  w.Element.prototype.scrollIntoView=()=>{}
  w.navigator.clipboard={writeText:async value=>{clipboard=value},readText:async()=>clipboard}
  w.URL.createObjectURL=blob=>{const key='blob:'+crypto.randomUUID();urls.set(key,blob);return key}
  w.URL.revokeObjectURL=key=>urls.delete(key)
  w.HTMLAnchorElement.prototype.click=function(){
    if(this.download)downloads.push({name:this.download,blob:urls.get(this.href)})
    else w.HTMLElement.prototype.click.call(this)
  }
  for(const script of doc.scripts) {
    const src=script.getAttribute('src')
    if(src)runInContext(readFileSync(path+src.split('?')[0],'utf8'),ctx,{filename:src})
  }
  function find(selector){
    const element=($('dialog[open]')||doc).querySelector(selector)
    assert(element,'Missing control '+selector)
    assert(!element.disabled,'Disabled '+selector)
    assert(!element.closest('[hidden]'),'Hidden '+selector)
    return element
  }
  async function click(selector) {
    find(selector).click()
    await sleep(50)
    if(errors.length)throw errors[0]
  }
  function fill(selector,value) {
    const element=find(selector)
    if(element.type==='checkbox'||element.type==='radio') {
      if(element.checked!==Boolean(value))element.click()
      return
    }
    element.value=String(value)
    if(element.tagName==='SELECT')assert(element.value===String(value),'No matching option '+selector)
    for(const evt of ['input','change'])element.dispatchEvent(new w.Event(evt,{bubbles:true}))
  }
  return {w,$,all,click,fill,find}
}
const admin=openPage(true)
const {click,fill,$,all}=admin
const fleet=(action,id)=>click('[data-fleet="'+action+'"]'+(id?'[data-id="'+id+'"]':''))
const tab=name=>fleet('tab',name)
const ox=(action,person)=>click('[data-ox="'+action+'"][data-driver="'+person.id+'"]')
const visibleText=selector=>$(selector)?.textContent.replace(/\s+/g,' ').trim()||''
async function createDriver(person) {
  await fleet('add')
  fill('#fl-name',person.name)
  fill('#fl-password',person.pass||'ShipThu@1368')
  await fleet('create')
  await fleet('copyCode')
  assert(clipboard.length>=8,'missing private password')
  await fleet('close')
  assert(!$('#fl-secret')?.value)
  person.id=(await driverState(person)).id
  person.page=openPage(false)
  person.page.fill('#who',person.name)
  await person.page.click('#paste')
  clipboard=''
  await person.page.click('#enter')
  assert(person.page.$('#driverName').textContent===person.name,'wrong driver after login')
  await person.page.click('#free')
  assert.equal((await driverState(person)).status,'free')
}
async function trip(person,count=person.count) {
  const p=person.page
  await p.click('#outside')
  assert.equal(p.$('#board').dataset.mode,'outside')
  await p.click('#free')
  assert(p.$('#review').open)
  p.fill('#tripCount',count)
  await p.click('#confirm')
  assert.equal(p.$('#board').dataset.mode,'free')
  const d=await driverState(person)
  assert.equal(d.outside.at(-1).count,count)
  assert.equal(d.outside.at(-1).rate,null)
}
async function price(person) {
  await ox('rate'+person.rate/1000,person)
  assert(visibleText('#modal').includes(money(person.count*person.rate)),'incorrect proposed gross')
  await click('#ox-apply')
  const t=(await driverState(person)).outside.at(-1)
  assert.equal(t.rate,person.rate)
  assert.equal(t.collected,null)
}
async function collect(person) {
  await ox('collect',person)
  assert(visibleText('#modal').includes(money(person.count*person.rate)),'incorrect proposed collection')
  await click('#ox-apply')
  const t=(await driverState(person)).outside.at(-1)
  assert(t.collected,'collection missing')
}
async function verifyIsolation() {
  for(const person of fixture) {
    const p=person.page
    await p.click('#refresh')
    assert.equal(p.$('#outsideCount').textContent,String(person.count))
    const text=p.w.document.body.textContent
    assert(!text.includes(managerName),'manager displayed to driver')
    assert(!text.includes(fixture.find(d=>d!==person).name),'another driver displayed')
    assert(!p.$('[data-fleet]'),'office controls visible to driver')
  }
}
async function downloadCSV(selector) {
  const before=downloads.length
  await click(selector)
  assert.equal(downloads.length,before+1)
  const file=downloads.at(-1)
  assert(file.name.endsWith('.csv'))
  const text=await file.blob.text()
  assert(text.split(/\r?\n/).length>=2,'missing CSV rows')
  assert(!/[A-Z2-9]{26}/.test(text),'unexpected private code in CSV')
  return text
}

async function setup() {
  for(let i=0;i<60&&!$('a[href="#fleet"]');i++)await sleep(50)
  await click('a[href="#fleet"]')
  assert.equal(requests[0].action,'list')
  for(const person of fixture) await createDriver(person)
  await fleet('refresh')
  assert.equal(all('.fl-driver').length,2)
  console.log('Two drivers signed in independently')
}


const args=new Set(process.argv.slice(2))
const existing=args.has('--existing')
const percent=args.has('--percent')
const flow=args.has('--manager')?'manager':args.has('--confirmed')?'confirmed':'ryo'
const mode=percent?'percent':'flat'
const low=300, high=800, pct=25
const shareFor=person=>percent?Math.round(person.count*person.rate*pct/100):
    person.count*(person.rate===1000?low:high)
const shareTotal=fixture.reduce((sum,person)=>sum+shareFor(person),0)
const cmSelector=action=>'[data-cm="'+action+'"]'
const cm=action=>click(cmSelector(action))
const allTrips=async()=>(await snapshot()).drivers.flatMap(driver=>driver.outside)
async function addManager() {
  await cm('add')
  assert($('#cm-all').checked,'First manager should be assigned to all by default')
  fill('#cm-name',managerName)
  fill('#cm-mode',mode)
  fill('#cm-flow',flow)
  if(percent)fill('#cm-pct',pct)
  else {
    fill('#cm-low',low)
    fill('#cm-high',high)
  }
  await click('#cm-save')
  assert(!$('#modal').open,'Manager dialog still open')
  const data=await snapshot()
  assert.equal(data.managers.length,1)
  const m=data.managers[0]
  assert.equal(m.name,managerName)
  assert.equal(m.flow,flow)
  assert(m.all,'default manager not active')
  assert.equal(m.mode,mode)
  if(percent)assert.equal(m.bps,100*pct)
  else {assert.equal(m.low,low);assert.equal(m.high,high)}
  assert(visibleText('#fl-commission').includes(managerName),'Manager missing on dashboard')
  return m.id
}
async function assignExisting(id) {
  assert((await allTrips()).every(t=>t.share==null),'manager assigned retroactively')
  await cm('assign')
  fill('#cm-target',id)
  await click('#cm-confirm')
  assert((await allTrips()).every(t=>t.share?.managerId===id),'not all existing trips assigned')
}
async function verifyTrips(id,priced,collected,settled) {
  const data=await snapshot()
  for(const person of fixture) {
    const driver=data.drivers.find(d=>d.id===person.id)
    assert.equal(driver.outside.length,1)
    const t=driver.outside[0]
    assert.equal(Boolean(t.collected),collected)
    assert(t.share && t.share.managerId===id,'manager not assigned')
    assert.equal(t.share.flow,flow)
    assert.equal(t.share.amount,priced?shareFor(person):null)
    assert.equal(Boolean(t.share.settled),settled)
    assert.equal(Boolean(t.share.batch),settled)
  }
}
async function modalSettlement() {
  const totalBefore=revision
  await cm('settle')
  const proposed=visibleText('#modal')
  const payout=flow==='manager'?gross-shareTotal:shareTotal
  assert(proposed.includes(money(payout)),'Missing proposed settlement '+money(payout))
  assert.equal(revision,totalBefore,'Unexpected immediate settlement')
  await click('#cm-confirm')
  assert.equal(revision,totalBefore+1,'Settlement not committed exactly once')
  const trips=await allTrips()
  assert.equal(new Set(trips.map(t=>t.share.batch)).size,1,'expected one shared batch')
  assert(trips.every(t=>Number.isFinite(t.share.settled)))
}
async function verifyCsv() {
  const text=await downloadCSV(cmSelector('csv'))
  assert(text.includes(managerName),'missing manager in CSV')
  const [head,...rows]=text.trim().split(/\r?\n/).map(line=>
    [...line.matchAll(/"((?:[^"]|"")*)"(?:,|$)/g)].map(cell=>cell[1].replaceAll('""','"')))
  assert.equal(rows.length,2)
  const col=prefix=>{
    const n=head.findIndex(name=>name.startsWith(prefix))
    assert(n>=0,'missing column '+prefix)
    return n
  }
  const total=prefix=>rows.reduce((sum,row)=>sum+Number(row[col(prefix)]),0)
  assert.equal(total('Số đơn ngoài'),orderCount)
  assert.equal(total('Tổng phí gốc'),gross)
  assert.equal(total('Đã thu từ shipper'),gross)
  assert.equal(total('Hoa hồng cả chuyến'),shareTotal)
  assert.equal(total('Ryo đã trả quản lý'),flow==='manager'?0:shareTotal)
  assert.equal(total('Quản lý đã giữ'),flow==='manager'?shareTotal:0)
  assert.equal(total('Quản lý đã chuyển Ryo'),flow==='manager'?gross-shareTotal:0)
  assert.equal(total('Ryo còn trả quản lý'),0)
  assert.equal(total('Quản lý còn chuyển Ryo'),0)
  assert.equal(total('Phần Ryo theo phí gốc'),gross-shareTotal)
  for(const d of fixture){
    const row=rows.find(values=>values[col('Shipper')]===d.name)
    assert(row,'missing driver in CSV')
    assert.equal(Number(row[col('Hoa hồng cả chuyến')]),shareFor(d))
  }
}
async function verifyNote() {
  clipboard=''
  await cm('note')
  const note=clipboard||$('#modal textarea')?.value||visibleText('#modal')
  assert(note.includes(managerName),'missing manager in summary')
  assert(note.includes(money(gross)) && note.includes(money(shareTotal)),'incorrect note figures')
  assert(fixture.every(d=>note.includes(d.name)),'missing driver summary')
  assert(!/[A-Z2-9]{26}/.test(note),'unexpected private code')
  if($('#modal').open)await click('[data-act="close"]')
}
async function editAfterSettlement(){
  const settled=JSON.stringify(await allTrips())
  await cm('edit')
  assert.equal($('#cm-name').value,managerName)
  if(percent)fill('#cm-pct',10)
  else {fill('#cm-low',400);fill('#cm-high',900)}
  await click('#cm-save')
  const m=(await snapshot()).managers[0]
  assert.equal(percent?m.bps:m.low,percent?1000:400)
  assert.equal(JSON.stringify(await allTrips()),settled,'prior trips changed after rate update')
}
async function accountingChecks() {
  await setup()
  let managerId
  if(!existing) {
    await tab('commission')
    managerId=await addManager()
  }
  for(const person of fixture) {
    await person.page.click('#refresh')
    await trip(person)
  }
  await fleet('refresh')
  if(existing) {
    await tab('commission')
    managerId=await addManager()
    await assignExisting(managerId)
  }
  await verifyTrips(managerId,false,false,false)
  console.log(existing?'Existing trips assigned':'Automatic assignment','OK',flow,mode)
  await tab('outside')
  for(const person of fixture)await price(person)
  assert(visibleText('.ox-stats').includes(money(gross)))
  await verifyTrips(managerId,true,false,false)
  await tab('commission')
  if(flow!=='confirmed') {
    assert(!all(cmSelector('settle')).some(el=>!el.disabled&&!el.closest('[hidden]')),'should wait for collection')
    await tab('outside')
    for(const person of fixture)await collect(person)
    await verifyTrips(managerId,true,true,false)
    await tab('commission')
  }
  assert(visibleText('#fl-commission').includes(money(shareTotal)),'manager total not displayed')
  await modalSettlement()
  await verifyTrips(managerId,true,flow!=='confirmed',true)
  if(flow==='confirmed'){
    await tab('outside')
    for(const person of fixture)await collect(person)
    await tab('commission')
    await verifyTrips(managerId,true,true,true)
  }
  await verifyCsv()
  await verifyNote()
  await editAfterSettlement()
  await verifyIsolation()
  const settled=JSON.stringify(await allTrips())
  await fleet('refresh')
  assert(!all(cmSelector('settle')).some(el=>!el.disabled&&!el.closest('[hidden]')),'settled trips offered twice')
  assert.equal(JSON.stringify(await allTrips()),settled)
  console.log('Two trips, '+orderCount+' orders, '+money(gross)+' collected, '+money(shareTotal)+' share. CSV, isolation and settlement OK.')
}
try {
  await accountingChecks()
  if(errors.length)throw errors[0]
  console.log(requests.length+' local UI requests completed.')
} catch(e) {
  const message=String(e.message||'Unexpected error').replace(/[A-Z2-9]{26,}/g,'[private]')
  const frame=e.stack?.split('\n').find(line=>line.includes('commission.mjs:'))
  console.error(message.slice(0,220),frame||'')
  console.error('Last actions',requests.slice(-5).map(r=>r.action))
  process.exitCode=1
} finally {
  for(const page of pages)page.close()
}
