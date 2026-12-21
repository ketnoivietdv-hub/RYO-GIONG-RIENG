// Dispatch data is read-only. Use in-memory IndexedDB and a fixed Vietnam date.
import {JSDOM, VirtualConsole} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'
import {readFileSync} from 'node:fs'
import {runInContext} from 'node:vm'
import {setTimeout as delay} from 'node:timers/promises'
import assert from 'node:assert/strict'

const root=new URL('../van-phong/dist/',import.meta.url)
const read=file=>readFileSync(new URL(file,root),'utf8')
const day='2026-12-15',now=Date.parse(day+'T20:00:00+07:00')
const closed=now-60000,midnight=Date.parse(day+'T00:00:00+07:00')
const driver={
  id:'test-only',name:'Shipper nội bộ',enabled:true,status:'free',version:1,
  events:[{at:now-3600000,status:'free',by:'driver'}],since:now-3600000,
  orders:[
    {state:'done',ref:'TEST-COD',closed,fee:25000,cod:150000,pay:10000,settled:null},
    {state:'cancelled',ref:'TEST-CANCEL',closed,fee:98000,cod:300000,pay:50000},
    {state:'active',ref:'TEST-OPEN',closed:null,fee:123000,cod:500000},
    {state:'done',ref:'TEST-PRIOR',closed:midnight-1,fee:50000,cod:700000,pay:25000}
  ],
  outside:[
    {id:'X1',count:2,end:midnight,rate:2000,collected:null,share:{amount:600,flow:'ryo'}},
    {id:'X2',count:1,end:closed,rate:2500,collected:now,share:{amount:500,flow:'manager'}},
    {id:'X3',count:1,end:closed,rate:0,collected:null,share:null}
  ]
}
let calls=0,clip=''
const errors=[],virtualConsole=new VirtualConsole()
virtualConsole.on('jsdomError',e=>errors.push(e.cause||e))
const dom=new JSDOM(read('index.html'),{url:'https://office.example/#cashbook',runScripts:'outside-only',pretendToBeVisual:true,virtualConsole})
const w=dom.window,doc=w.document,$=s=>doc.querySelector(s)
const query=s=>runInContext(s,dom.getInternalVMContext())
w.Date.now=()=>now
Object.assign(w,{indexedDB,Blob,TextEncoder,TextDecoder,Uint8Array,structuredClone,scrollTo(){},
  async fetch(path,options){
    calls++
    try{
      assert.equal(path,'/api/dispatch')
      assert.equal(options.method,'POST')
      assert.deepEqual(JSON.parse(options.body),{action:'list'})
      return Response.json({drivers:[driver],now,offers:[],teams:[],managers:[],commissionVersion:0})
    }catch(e){errors.push(e);throw e}
  }
})
Object.assign(w.HTMLDialogElement.prototype,{showModal(){this.open=true},close(){this.open=false}})
w.navigator.clipboard={writeText:async value=>{clip=value}}
function find(s){
  const e=($('dialog[open]')||doc).querySelector(s)
  assert(e&&!e.disabled&&!e.closest('[hidden]'),'Missing control '+s)
  return e
}
async function waitFor(check,label){
  for(let i=0;i<250;i++){
    await delay(8)
    if(errors.length)throw errors[0]
    if(check())return
  }
  throw Error('Timed out: '+label)
}
function fill(s,v){
  const el=find(s)
  el.value=v
  for(const type of ['input','change'])el.dispatchEvent(new w.Event(type,{bubbles:true}))
}
const action=name=>find('[data-cb="'+name+'"]').click()
async function submit(){
  find('#cb-save').click()
  await waitFor(()=>!$('dialog[open]'),'cash entry commit')
}
const amount=id=>$('#cb-'+id).textContent.replace(/[^0-9-]/g,'')
try{
  for(const el of doc.scripts){
    const src=el.getAttribute('src')
    if(src)runInContext(read(src),dom.getInternalVMContext(),{filename:src})
  }
  await waitFor(()=>$('#cb-income'),'cashbook dashboard')
  const calc=d=>w.ryoCashbook.calculate([d],[],day,now,{})
  const report=calc(driver)
  assert.equal(report.ryo,1)
  assert.equal(report.week[5].ryo,1)
  assert.equal(report.cancelled,1)
  assert.equal(report.people[0].rate,50)
  assert.equal(report.outside,4)
  assert.equal(report.pay.pending,150000)
  assert.equal(report.pay.due,4000)
  assert.equal(report.pay.collected,2500)
  assert.equal(report.flow.gross,6500)
  assert.equal(report.flow.managerDue,2000)
  assert.equal(report.flow.ryoDue,0)
  assert.equal(report.flow.split,1100)
  assert.equal(report.fee,25000)
  assert.equal(report.pay.total,10000)
  assert.equal(report.margin,20400)
  assert.equal(report.balance,0)
  assert.equal(report.pay.unrated,0,'a zero fee is not an unpriced trip')
  const pending=calc({...driver,outside:[...driver.outside,{count:2,rate:null,end:closed}]})
  assert.equal(pending.pay.unrated,2)
  assert.equal(pending.margin,null)
  assert.equal(pending.flow.gross,6500)
  assert.equal(pending.pay.due,4000)
  const missing=calc({...driver,orders:[...driver.orders,{state:'done',closed,fee:null,cod:null}]})
  assert.equal(missing.missing,1)
  assert.equal(missing.pay.codMissing,1)
  assert.equal(missing.margin,null)
  assert.equal(amount('balance'),'0')
  assert.equal(doc.querySelectorAll('[data-cb="date"]').length,7)
  action('income')
  fill('#cb-amount','0')
  fill('#cb-note','=HIDDEN()')
  fill('#cb-category','Thu dịch vụ')
  find('#cb-save').click()
  await waitFor(()=>$('.modal-error'),'reject 0')
  assert.equal(query('state.cashbook.length'),0)
  fill('#cb-amount','100.000')
  await submit()
  action('expense')
  fill('#cb-amount','30000')
  fill('#cb-category','Điện <img>')
  await submit()
  assert.equal(amount('balance'),'70000')
  assert(!$('.cb-entry img'))
  const expenseId=query('state.cashbook.find(r=>r.kind==="out").id')
  find('[data-cb="edit"][data-id="'+expenseId+'"]').click()
  fill('#cb-amount','25.000')
  await submit()
  assert.equal(amount('income'),'100000')
  assert.equal(amount('expense'),'25000')
  assert.equal(amount('balance'),'75000')
  assert.equal(query('state.cashbook.length'),2)
  const entries=query('state.cashbook')
  const csv=w.ryoCashbook.exportCSV(w.ryoCashbook.calculate([driver],entries,day,now,{}))
  assert(csv.includes("'=HIDDEN()"))
  assert(!csv.includes('150000'),'COD leaked into manual CSV')
  action('summary')
  find('#cb-copy').click()
  await waitFor(()=>clip.length,'summary copy')
  for(const text of ['75.000','20.400','150.000','4.000','2.000'])assert(clip.includes(text),text)
  assert(!clip.includes('HIDDEN')&&!clip.includes(driver.name)&&!clip.includes('TEST-COD'))
  find('[data-act="close"]').click()
  action('yesterday')
  assert.equal(amount('balance'),'0')
  action('today')
  find('[data-cb="delete"][data-id="'+expenseId+'"]').click()
  assert.equal(query('state.cashbook.length'),2)
  find('#cb-delete').click()
  await waitFor(()=>!$('dialog[open]'),'confirmed deletion')
  assert.equal(amount('balance'),'100000')
  assert.equal(query('state.cashbook.length'),1)
  assert.equal(calls,1,'cashbook changes must stay local')
  assert.equal(errors.length,0)
  console.log('Cashbook receipts, edits, deletion, daily summary, private CSV, payroll, COD and outside fees OK.')
}finally{w.close()}
