// End-to-end owner and shipper flows with independent DOMs, an in-memory
// dispatch engine and deterministic Vietnam dates. No real accounts or HTTP.
import {JSDOM,VirtualConsole} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'
import {readFileSync} from 'node:fs'
import {runInContext} from 'node:vm'
import {setTimeout as sleep} from 'node:timers/promises'
import assert from 'node:assert/strict'
import {dispatch} from '../shipper/worker/engine.mjs'

let raw,etag=0,now=Date.parse('2026-12-15T09:30:00+07:00'),pending=0
const bucket={
  async get(){
    const saved=raw
    return saved?{etag:String(etag),json:async()=>JSON.parse(saved)}:null
  },
  async put(key,body,{onlyIf}){
    const current=etag?onlyIf.get('If-Match')==='"'+etag+'"':onlyIf.get('If-None-Match')==='*'
    if(!current)return null
    raw=body
    return {etag:String(++etag)}
  }
}
const state=()=>dispatch({action:'list'},true,bucket,now)
const driverRecord=async()=> (await state()).drivers[0]
const pages=[],failures=[]
async function waitFor(check,label){
  for(let i=0;i<250;i++){
    await sleep(8)
    if(failures.length)throw failures[0]
    if(!pending&&check())return
  }
  throw Error('Timed out waiting for '+label)
}

function page(owner){
  const base=new URL(owner?'../van-phong/dist/':'../shipper/driver/',import.meta.url)
  const read=name=>readFileSync(new URL(name,base),'utf8')
  const virtualConsole=new VirtualConsole()
  virtualConsole.on('jsdomError',e=>failures.push(e.cause||e))
  const dom=new JSDOM(read('index.html'),{
    url:owner?'https://office.example/#fleet':'https://shipper.example/',
    runScripts:'outside-only',pretendToBeVisual:true,virtualConsole
  })
  const w=dom.window,doc=w.document,$=s=>doc.querySelector(s)
  pages.push(w)
  w.Date.now=()=>now
  Object.assign(w,{indexedDB,Blob,TextEncoder,TextDecoder,Uint8Array,structuredClone,scrollTo(){},
    async fetch(endpoint,opts){
      pending++
      try{
        assert.equal(endpoint,owner?'/api/dispatch':'/api/shipper')
        assert.equal(opts.method,'POST')
        assert.equal(opts.headers['X-Ryo-Dispatch'],'1')
        const req=JSON.parse(opts.body)
        now+=1000
        const data=await dispatch(req,owner,bucket,now)
        if(owner)data.groupUrl='https://shipper.example/'
        else{
          const text=JSON.stringify(data)
          assert(!text.includes(req.code)&&!text.includes('digest'))
          for(const key of ['drivers','managers','audit','teamAudit','teams'])assert(!Object.hasOwn(data,key))
          if(data.book)assert(!text.includes('"share"'))
        }
        return Response.json(data)
      }catch(e){
        failures.push(e)
        return Response.json({error:e.message},{status:e.status||500})
      }finally{pending--}
    }
  })
  Object.assign(w.HTMLDialogElement.prototype,{
    showModal(){this.open=true},
    close(){if(this.open){this.open=false;queueMicrotask(()=>this.dispatchEvent(new w.Event('close')))}}
  })
  w.Element.prototype.scrollIntoView=()=>{}
  for(const script of doc.scripts){
    const src=script.getAttribute('src')
    if(src)runInContext(read(src),dom.getInternalVMContext(),{filename:src})
  }
  const find=s=>{
    const el=($('dialog[open]')||doc).querySelector(s)
    assert(el&&!el.closest('[hidden]')&&!el.disabled,'Unavailable control '+s)
    return el
  }
  const click=async s=>{find(s).click();await waitFor(()=>true,s)}
  const fill=(s,v)=>{
    const el=find(s)
    el.value=v
    assert.equal(el.value,v)
    for(const type of ['input','change'])el.dispatchEvent(new w.Event(type,{bubbles:true}))
  }
  return {$,click,fill,text:s=>$(s).textContent}
}

async function test(){
  const {issued}=await dispatch({action:'add',name:'Phương thử'},true,bucket,now)
  const d=page(false)
  const panel=k=>d.click('[data-panel="'+k+'"]')
  d.fill('#who','Phương thử')
  d.fill('#code',issued.code)
  await d.click('#enter')
  await panel('shifts')
  await d.click('#requestBox summary')
  d.fill('#shiftDay','2026-12-16')
  d.fill('#shiftStart','06:00')
  d.fill('#shiftEnd','14:00')
  await d.click('#requestShift')
  assert.equal((await state()).shifts.length,0,'unexpected shift before confirmation')
  await d.click('#confirm')
  const shift=(await state()).shifts[0]
  assert.equal(shift.start,Date.parse('2026-12-16T06:00:00+07:00'))
  assert.equal(shift.state,'pending')
  assert.match(d.text('#shiftList'),/Chờ duyệt/)

  const a=page(true)
  const fleet=(act,id='')=>a.click('[data-fleet="'+act+'"]'+(id?'[data-id="'+id+'"]':''))
  const tab=name=>fleet('tab',name)
  await waitFor(()=>a.$('#fleet .fl-driver'),'office roster')
  assert.match(a.text('.ops-stats'), /Đơn hôm nay/)
  assert.match(a.text('.ops-stats'), /Còn thu/)
  assert(!a.text('.ops-stats').includes('Phí ngoài còn thu'))
  await tab('glance')
  assert(a.$('#op-day-board'))
  assert.match(a.text('#op-day-board'), /Trong ca/)
  assert.match(a.text('#op-day-board'), /Rảnh/)
  assert.match(a.text('#op-day-board'), /Bận/)
  assert.match(a.text('#op-day-board'), /Đi ngoài/)
  assert.match(a.text('#op-status'), /Trạng thái shipper/)
  assert.match(a.text('#op-status'), /Đi đơn ngoài/)
  assert.match(a.text('#op-day-board'), /Doanh thu hôm nay/)
  assert.match(a.text('#op-day-board'), /Đơn app Ryo/)
  assert.match(a.text('#op-day-board'), /Đơn văn phòng giao ngoài/)
  assert.match(a.text('#op-day-board'), /Đơn shipper tự đi/)
  assert.match(a.text('#op-day-board'), /Phí tự đi/)
  assert.match(a.text('#op-day-board'), /Phí VP giao/)
  assert.match(a.text('#op-day-board'), /Đã thu từ shipper hôm nay/)
  assert.match(a.text('#op-day-board'), /Bảng kê/)
  await tab('report')
  assert(a.$('#st-board'))
  assert(a.$('[data-settle=day]'))
  assert(a.$('[data-settle=range]'))
  assert.match(a.text('#st-list'), /chưa có đơn để cộng sổ/)
  await a.click('[data-settle=day]')
  assert.equal(a.$('#st-board').dataset.span,'day')
  assert.equal(a.$('#st-from').value,'2026-12-15')
  assert.equal(a.$('#st-to').value,'2026-12-15')
  assert.match(a.text('#st-span'), /15\/12\/2026/)
  await a.click('[data-settle=month]')
  assert.match(a.text('#st-span'), /01\/12\/2026/)
  await tab('shifts')
  await a.click('[data-shift=add]')
  assert(a.$('#sh-driver'))
  assert.equal(a.$('#sh-driver').value,'')
  assert.equal(a.$('#sh-name').value,'Ca sáng')
  a.fill('#sh-date','2026-12-16')
  a.fill('#sh-start','14:00')
  a.fill('#sh-end','22:00')
  a.fill('#sh-name','Ca tối')
  await a.click('#sh-save')
  const vacant=(await state()).shifts.find(s=>s.state==='open')
  assert.equal(vacant.start,Date.parse('2026-12-16T14:00:00+07:00'))
  assert.equal(vacant.driverId,null)
  assert.equal(vacant.name,'Ca tối')
  assert.match(a.text('#sh-list'),/Ca tối/)
  await a.click('[data-shift=fill]')
  assert.equal(a.$('#sh-fill-driver').value,'')
  assert.equal(a.$('#sh-fill-name').value,'Ca tối')
  assert.equal(a.$('#sh-fill').disabled,true)
  assert.match(a.text('#sh-suggest'),/Chưa có gợi ý/)
  a.fill('#sh-fill-driver',issued.id)
  await a.click('#sh-fill')
  assert.equal((await state()).shifts.find(s=>s.id===vacant.id).name,'Ca tối')
  assert.equal((await state()).shifts.find(s=>s.id===vacant.id).driverId,issued.id)
  assert.equal((await state()).shifts.find(s=>s.id===vacant.id).state,'approved')
  await a.click('[data-shift=add]')
  a.fill('#sh-date','2026-12-17')
  a.fill('#sh-start','14:00')
  a.fill('#sh-end','22:00')
  a.fill('#sh-name','Ca tối')
  assert.match(a.text('#sh-suggest'),/Phương thử/)
  await a.click('[data-suggest]')
  assert.equal(a.$('#sh-driver').value,issued.id)
  await a.click('#sh-save')
  await a.click('[data-shift=approve]')
  assert.equal((await state()).shifts[0].state,'pending')
  await a.click('#sh-confirm')
  await d.click('#refresh')
  assert.match(d.text('#shiftList'),/Đã duyệt/)
  assert.equal((await driverRecord()).status,'off','shift approval must not clock the driver in')
  now=shift.start+5*60000
  await panel('work')
  await d.click('#free')
  await fleet('refresh')
  assert.match(a.text('#sh-list'),/Trễ 5 phút/)

  await d.click('#outside')
  now+=46*60000
  await d.click('#refresh')
  assert(!d.$('#outsideWarning').hidden)
  await d.click('#free')
  d.fill('#tripCount','2')
  await d.click('#confirm')
  assert(d.$('#outsideWarning').hidden)
  assert.match(d.text('#notice'), /Đã ghi 2 đơn chuyến này/)
  await fleet('refresh')
  await tab('glance')
  assert.match(a.text('#op-day-board'), /Phương thử 2/)
  assert.match(a.text('#op-status'), /Phương thử/)
  assert.match(a.text('#op-status'), /Rảnh/)
  await tab('outside')
  assert.match(a.text('#ox'), /Tự đi/)
  assert.match(a.text('#ox'), /Shipper tự đi/)
  await a.click('[data-ox=rate2]')
  await a.click('#ox-apply')
  assert.equal((await driverRecord()).outside[0].rate,2000)
  assert.match(a.text('#ox'), /4\.000/)
  await tab('glance')
  assert.match(a.text('#op-day-board'), /Đơn shipper tự đi/)
  assert.match(a.text('#op-day-board'), /Phí còn thu 4\.000/)
  assert.match(a.text('#op-day-board'), /Phí tự đi 4\.000/)
  await tab('report')
  await a.click('[data-settle=day]')
  assert.equal(a.$('#st-board').dataset.span,'day')
  assert.match(a.text('#st-list'), /Phương thử/)
  assert.match(a.text('#st-list'), /2 đơn tự đi/)
  assert(a.$('#st-table'))
  assert.match(a.text('#st-table'), /Tự đi/)
  assert.match(a.text('#st-table'), /VP giao/)
  assert.match(a.text('#st-table'), /App Ryo/)
  assert.match(a.text('#st-list'), /Tự đi/)
  assert.match(a.text('#st-list'), /Còn thu phí/)
  await a.click('[data-settle=week]')
  assert.match(a.text('#st-list'), /2 đơn tự đi/)
  assert.match(a.text('#st-metrics'), /Đơn tự đi/)
  assert.match(a.text('#st-metrics'), /Đơn VP giao/)
  assert.match(a.text('#st-metrics'), /4\.000/)
  assert.match(a.text('#st-list'), /Cần thu/)
  await a.click('[data-settle=month]')
  assert.match(a.text('#st-list'), /2 đơn tự đi/)
  await a.click('[data-settle=range]')
  assert.equal(a.$('#st-board').dataset.span,'range')
  a.fill('#st-from','2026-12-01')
  a.fill('#st-to','2026-12-14')
  assert.match(a.text('#st-list'), /chưa có đơn để cộng sổ/)
  a.fill('#st-to','2026-12-16')
  assert.match(a.text('#st-list'), /2 đơn tự đi/)
  console.log('Shift approval, separate check-in, late attendance and long-trip warning OK.')

  await tab('board')
  await fleet('assign')
  a.fill('#fl-ref','GR-V9')
  a.fill('#fl-fee','16.000')
  a.fill('#fl-cod','90.000')
  a.fill('#fl-pay','5.000')
  await fleet('saveOrder')
  await d.click('#refresh')
  await d.click('#done')
  await d.click('#confirm')
  await panel('income')
  assert.match(d.text('#income .book-figure'),/5\.000/)
  assert(!d.text('#income').includes('90.000'),'COD is not income')
  await panel('pay')
  assert(d.text('#balance').includes('90.000')&&d.text('#balance').includes('4.000'))
  await d.click('[data-report-ref="GR-V9"]')
  assert.match(d.text('#reviewTitle'),/90\.000/)
  assert.equal((await driverRecord()).orders[0].paidAt??null,null)
  await d.click('#confirm')
  await d.click('[data-stage=due]')
  await d.click('[data-report-trip]')
  assert.match(d.text('#reviewTitle'),/4\.000/)
  await d.click('#confirm')
  const claimed=await driverRecord()
  assert(claimed.orders[0].paidAt&&claimed.outside[0].paidAt)
  assert.equal(claimed.orders[0].settled,null)
  assert.equal(claimed.outside[0].collected,null)

  await fleet('refresh')
  await tab('receipts')
  assert(a.$('[data-receipt=chot]'))
  assert(a.text('#rc-list').includes('Phải nộp COD')&&a.text('#rc-list').includes('Phí tự đi'))
  assert.match(a.text('#rc-list'), /2 đơn tự đi/)
  assert.match(a.text('#rc-metrics'), /Phí tự đi/)
  assert(!a.text('#rc-metrics').includes('Thiếu số liệu'))
  await a.click('[data-receipt=pending]')
  const cod='[data-receipt-kind=cod]',outside='[data-receipt-kind=outside]'
  assert.equal(a.$(cod).dataset.receiptState,'pending')
  assert.equal(a.$(outside).dataset.receiptState,'pending')
  assert(a.text('#rc-metrics').includes('90.000')&&a.text('#rc-metrics').includes('4.000'))
  await a.click(cod+' [data-receipt=reject]')
  await a.click('#rc-confirm')
  const rejected=await driverRecord()
  assert(rejected.orders[0].rejectedAt&&!rejected.orders[0].settled&&!rejected.orders[0].paidAt)
  assert.equal(rejected.outside[0].paidAt,claimed.outside[0].paidAt)

  await d.click('#refresh')
  await d.click('[data-stage=due]')
  assert.match(d.text('#payList'),/chưa xác nhận/)
  await d.click('[data-report-ref]')
  await d.click('#confirm')
  await fleet('refresh')
  await a.click(cod+' [data-receipt=settle]')
  assert.match(a.text('#rc-confirm'),/90\.000/)
  assert.equal((await driverRecord()).orders[0].settled,null)
  await a.click('#rc-confirm')
  const partial=await driverRecord()
  assert(partial.orders[0].settled&&!partial.outside[0].collected)
  await a.click(outside+' [data-receipt=settle]')
  assert.match(a.text('#rc-confirm'),/4\.000/)
  await a.click('#rc-confirm')
  assert((await driverRecord()).outside[0].collected)
  a.fill('#rc-stage','paid')
  assert.equal(a.$(cod).dataset.receiptState,'paid')
  assert.equal(a.$(outside).dataset.receiptState,'paid')
  assert.match(a.text('#rc-metrics'), /90\.000/)
  assert.match(a.text('#rc-metrics'), /4\.000/)
  await tab('glance')
  assert.match(a.text('#op-day-board'), /90\.000/)
  assert.match(a.text('#op-day-board'), /Phí tự đi 4\.000/)
  assert.match(a.text('#op-day-board'), /Đơn app Ryo/)
  await tab('report')
  await a.click('[data-settle=week]')
  assert.match(a.text('#st-list'), /1 đơn Ryo/)
  assert.match(a.text('#st-list'), /90\.000/)
  assert.match(a.text('#st-list'), /GR-V9/)
  assert.match(a.text('#st-list'), /App Ryo/)
  assert.match(a.text('#st-metrics'), /94\.000/)
  assert.match(a.text('#st-metrics'), /Đã thu trong kỳ/)
  assert(a.$('[data-settle=csv-lines]'))
  assert(a.$('[data-settle=print]'))
  await d.click('#refresh')
  await d.click('[data-stage=closed]')
  assert(d.text('#payList').includes('90.000')&&d.text('#payList').includes('4.000'))
  assert(!d.$('[data-report-ref]')&&!d.$('[data-report-trip]'))
  const audit=(await state()).audit
  assert.equal(audit.filter(e=>e.action==='reportPaid').length,3)
  assert.equal(audit.filter(e=>e.action==='settle').length,1)
  assert.equal(audit.filter(e=>e.action==='outsideCollect').length,1)
  await d.click('#logout')
  await d.click('#confirm')
  assert(!d.text('body').includes('GR-V9')&&!d.text('body').includes('90.000'))
  console.log('COD and outside fees, rejection and resubmission, separate receipts, audit and logout OK.')
}

try{await test()}finally{for(const w of pages)w.close()}
