import {fileURLToPath} from 'node:url'
import {JSDOM, VirtualConsole} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'
import {readFileSync} from 'node:fs'
import {runInContext} from 'node:vm'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {dispatch} from '../shipper/worker/engine.mjs'
// Two DOMs, no external requests. Exercise real admin and driver handlers through
// the shared engine on a local, in-memory object with conditional writes.
const root=fileURLToPath(new URL('../van-phong/dist/',import.meta.url)),driverRoot=fileURLToPath(new URL('../shipper/driver/',import.meta.url))
const errors=[],calls=[],downloads=[],urls=new Map()
let key,body,etag,rev=0,clock=Date.parse('2026-12-15T07:00:00+07:00'),clip=''
const bucket={
 async get(name){if(!body)return null;assert.equal(name,key);const copy=body;return {etag,json:async()=>JSON.parse(copy)}},
 async put(name,value,{onlyIf,httpMetadata}){
  assert.equal(httpMetadata.cacheControl,'private, no-store')
  if(onlyIf.get('If-None-Match')==='*'){if(body)return null}
  else if(onlyIf.get('If-Match')!=='"'+etag+'"')return null
  key=name;body=value;etag='v'+(++rev);return {etag}
 }
}
const driverState=async()=> (await dispatch({action:'list'},true,bucket,clock)).drivers[0]
function environment(admin){
 const base=admin?root:driverRoot
 const vc=new VirtualConsole()
 vc.on('jsdomError',e=>errors.push(e.cause||e))
 const dom=new JSDOM(readFileSync(base+'index.html','utf8'),{url:admin?'https://admin.example/':'https://driver.example/',runScripts:'outside-only',virtualConsole:vc,pretendToBeVisual:true})
 const w=dom.window,doc=w.document,$=selector=>doc.querySelector(selector),ctx=dom.getInternalVMContext()
 Object.assign(w,{indexedDB,Blob,structuredClone,TextEncoder,TextDecoder,Uint8Array,scrollTo(){},async fetch(path,opts){
  try{
   assert.equal(path,admin?'/api/dispatch':'/api/shipper');assert.equal(opts.method,'POST');assert.equal(opts.headers['X-Ryo-Dispatch'],'1')
   const req=JSON.parse(opts.body)
   calls.push((admin?'office':'shipper')+'.'+req.action+(req.status?'.'+req.status:''))
   if(!['list','me'].includes(req.action))clock+=60000
   const data=await dispatch(req,admin,bucket,clock)
   if(!admin)assert(!('drivers' in data)&&!('orders' in data.driver)&&!('outside' in data.driver))
   return Response.json(data)
  }catch(e){if(!e.status)errors.push(e);return Response.json({error:e.message},{status:e.status||500})}
 }})
 Object.assign(w.HTMLDialogElement.prototype,{showModal(){this.open=true},close(){if(this.open){this.open=false;queueMicrotask(()=>this.dispatchEvent(new w.Event('close')))}}})
 w.Element.prototype.scrollIntoView=()=>{}
 w.navigator.clipboard={writeText:async s=>{clip=s},readText:async()=>clip}
 w.URL.createObjectURL=b=>{const u='blob:'+crypto.randomUUID();urls.set(u,b);return u}
 w.URL.revokeObjectURL=u=>urls.delete(u)
 w.HTMLAnchorElement.prototype.click=function(){if(this.download)downloads.push({name:this.download,blob:urls.get(this.href)});else w.HTMLElement.prototype.click.call(this)}
 for(const script of doc.scripts){
  const src=script.getAttribute('src').split('?')[0]
  runInContext(readFileSync(base+src,'utf8'),ctx,{filename:src})
 }
 const find=s=>{const el=($('dialog[open]')||doc).querySelector(s);assert(el,'Missing control '+s);return el}
 const click=async s=>{const el=find(s);assert(!el.disabled,'Disabled '+s);assert(!el.closest('[hidden]'),'Hidden '+s);el.click();await delay(15);if(errors.length)throw errors[0]}
 const fill=(s,v)=>{const el=find(s);el.value=String(v);for(let evt of ['input','change'])el.dispatchEvent(new w.Event(evt,{bubbles:true}))}
 return {dom,w,$,click,fill}
}
const a=environment(true),d=environment(false)
const f=(act,id)=>a.click('[data-fleet="'+act+'"]'+(id?'[data-id="'+id+'"]':'')),tab=name=>f('tab',name),dc=id=>d.click('#'+id)
async function test(){
 await delay(80)
 await a.click('a[href="#fleet"]');assert.equal(calls[0],'office.list')
 const pass='NamThu@1368', pass2='NgocThu@1368', pass3='XoaThu@1368', passNew='NamMoi@1368'
 const signin=(name,secret)=>{d.fill('#who',name);clip=secret}
 await f('add');a.fill('#fl-name','Nam thử');a.fill('#fl-password',pass);await f('create')
 assert(a.$('#fl-secret'));const code=a.$('#fl-secret').value;assert.equal(code,pass);assert(!body.includes(code))
 await f('copyCode');assert(clip===code);await f('close');assert(!a.$('#fl-secret')?.value)
 assert.equal((await driverState()).status,'off')
 await f('start');assert.equal(a.$('#fl-status').value,'free');await f('saveStatus');assert.equal((await driverState()).status,'free')
 await f('status');a.fill('#fl-status','outside');await f('saveStatus');assert.equal((await driverState()).status,'outside')
 await f('ready');a.fill('#fl-count',31);await f('saveStatus');assert.equal((await driverState()).status,'outside')
 a.fill('#fl-count',2);await f('saveStatus');assert.equal((await driverState()).outside[0].count,2);assert.equal((await driverState()).status,'free')
 console.log('Office add, code copy, ready → outside → 2 trips, count validation OK')
 signin('Nam thử',code);await dc('paste');await dc('enter');assert.equal(d.$('#driverName').textContent,'Nam thử');assert.equal(d.$('#outsideCount').textContent,'2')
 assert.equal(d.$('#board').dataset.panel,'work')
 assert(!d.w.document.body.textContent.includes('Đổi trạng thái'))
 assert(!d.w.document.body.textContent.includes('Đơn tự tìm'))
 assert(!d.w.document.body.textContent.includes('Đơn ngoài chờ nhận'))
 assert(d.$('#outside').textContent.includes('Đi đơn ngoài'))
 assert(d.$('#break').textContent.includes('Nghỉ'))
 assert(d.$('#off').textContent.includes('Kết thúc ca'))
 await dc('outside');assert.equal(d.$('#board').dataset.mode,'outside');await dc('free');assert(d.$('#review').open)
 assert.equal(d.$('#tripCount').value,'')
 assert(d.$('#confirm').disabled,'must type this-round count')
 d.fill('#tripCount','31');assert(d.$('#confirm').disabled);d.fill('#tripCount','1');await dc('plus');assert.equal(d.$('#tripCount').value,'2');await dc('confirm')
 assert.match(d.$('#notice').textContent,/Đã ghi 2 đơn chuyến này/)
 assert.equal(d.$('#outsideCount').textContent,'4');assert.equal((await driverState()).outside[1].count,2)
 console.log('Driver sign-in, outside → 2 more, accumulated 4 OK')
 await f('refresh');await f('assign');a.fill('#fl-ref','GR-TEST');a.fill('#fl-fee','17.000');a.fill('#fl-cod','90.000');await f('saveOrder')
 const assigned=(await driverState()).orders[0];assert.equal(assigned.cod,90000);assert.equal(assigned.fee,17000);assert.equal(assigned.state,'active')
 await dc('refresh');assert.equal(d.$('#activeRef').textContent,'GR-TEST');await dc('done');await dc('confirm')
 assert.equal(d.$('#count').textContent,'1');await f('refresh');assert(a.$('.fl-debt').textContent.includes('90.000'));await f('debt');await f('settle');await f('doSettle')
 assert((await driverState()).orders[0].settled);assert(!a.$('#fl-list [data-fleet="settle"]'));console.log('Office assignment, driver delivery, separate COD settlement OK')
 await tab('payroll');assert(a.$('#ryo-payroll'));a.$('.pw-rates').open=true;a.fill('[data-pw-rate="perOrder"]',5000);a.fill('[data-pw-rate="percent"]',10);await a.click('[data-pw="save"]')
 assert(a.$('.pw-results').textContent.includes('6.700'));for(const kind of ['summary','attendance','orders'])await a.click('[data-pw="'+kind+'"]')
 assert.equal(downloads.length,3);assert((await downloads[2].blob.text()).includes('GR-TEST'))
 console.log('Payroll calculation 5,000 + 10% × 17,000 and 3 CSV downloads OK')
 await checkOutside()
 await tab('board');await f('manage');await f('rotate');a.fill('#fl-password',passNew);await f('doRotate');assert.equal(a.$('#fl-secret')?.value,passNew)
  await f('copyCode');await f('close');await dc('refresh');assert(d.$('#board').hidden);assert.equal(d.w.localStorage.length,0)
 signin('Nam thử',passNew);await dc('paste');await dc('enter');assert(!d.$('#board').hidden);await dc('off');await dc('confirm');assert.equal((await driverState()).status,'off')
 await dc('free');assert.equal((await driverState()).status,'free')
 await f('refresh')
 assert.match(a.$('.fl-state').textContent,/Rảnh/)
 a.fill('#fl-search','Nam')
 a.$('#fl-search').focus()
 await dc('break')
 assert.equal((await driverState()).status,'break')
 a.w.document.dispatchEvent(new a.w.Event('visibilitychange'))
 await delay(40)
 assert.match(a.$('#fleet').textContent,/Tạm nghỉ/,'office board must show shipper status without F5')
 assert.equal(a.$('#fl-search').value,'Nam')
 a.$('#fl-search').blur()
 a.fill('#fl-search','')
 await dc('free')
 a.w.document.dispatchEvent(new a.w.Event('visibilitychange'))
 await delay(40)
 await f('assign');a.fill('#fl-ref','GR-RACE');a.fill('#fl-fee','18.000');a.fill('#fl-cod','0');await f('saveOrder')
 await dc('outside');assert(!d.$('#conflict').hidden);assert(d.$('#outside').disabled);assert.equal((await driverState()).status,'ryo')
 await dc('accept');assert.equal(d.$('#activeRef').textContent,'GR-RACE');assert.equal(d.$('#board').dataset.mode,'ryo')
 await f('erase');await f('doErase');await dc('refresh');assert.equal(d.$('#board').dataset.mode,'free')
 d.fill('#ref','GR-TEST2');await dc('take');assert.equal((await driverState()).status,'ryo');await dc('done');await dc('confirm');assert.equal(d.$('#count').textContent,'2')
 await f('refresh');await tab('orders');await f('filter','missing');await f('edit');a.fill('#fl-fee','14000');a.fill('#fl-cod','0');await f('saveOrder')
 assert.equal((await driverState()).orders.find(o=>o.ref==='GR-TEST2').fee,14000)
 await dc('refresh');await dc('outside');await dc('free');await dc('minus');assert.equal(d.$('#tripCount').value,'0');await dc('confirm')
 assert.equal(d.$('#outsideCount').textContent,'4');assert.equal((await driverState()).outside.at(-1).count,0)
 await tab('board');await f('refresh');await f('status');a.fill('#fl-status','outside');await dc('break');await f('saveStatus');assert(a.$('#fl-reload'));await f('reload');assert(a.$('.fl-break'));await dc('free')
 console.log('Stale actions on both devices, cancel, shipper-entered order, missing fee edit, zero trip OK')
  await dc('logout');await dc('confirm');assert(d.$('#board').hidden);assert.equal(d.w.localStorage.length,0)
 await f('refresh');await a.click('a[href="#home"]');await a.click('a[href="#fleet"]');assert(a.$('#fleet .fl-driver'));assert.equal(errors.length,0)
 // A second driver should see a clean account and no history from another driver.
 await f('add');a.fill('#fl-name','Ngọc thử');a.fill('#fl-password',pass2);await f('create');assert.equal(a.$('#fl-secret')?.value,pass2)
 await f('copyCode');await f('close');signin('Ngọc thử',pass2);await dc('paste');await dc('enter')
 assert.equal(d.$('#driverName').textContent,'Ngọc thử');assert.equal(d.$('#count').textContent,'0');assert.equal(d.$('#outsideCount').textContent,'0');assert(!d.w.document.body.textContent.includes('Nam thử'))
 a.fill('#fl-search','ngoc');assert.equal(a.w.document.querySelectorAll('.fl-driver').length,1);assert(a.$('.fl-driver').textContent.includes('Ngọc thử'))
 await f('manage');await f('disable');await f('doDisable');await dc('refresh');assert(d.$('#board').hidden)
 await f('filter','locked');assert.equal(a.w.document.querySelectorAll('.fl-driver').length,1);await f('enable');a.fill('#fl-password',pass2);await f('doEnable');assert.equal(a.$('#fl-secret')?.value,pass2);await f('close')
 console.log('Two-driver isolation, search, disabling, and restoring access OK')
 await f('add');a.fill('#fl-name','Thử xóa');a.fill('#fl-password',pass3);await f('create');await f('close')
 a.fill('#fl-search','thu xoa');assert.equal(a.w.document.querySelectorAll('.fl-driver').length,1)
 await f('manage');await f('disable');await f('doDisable')
 await f('filter','locked');assert.equal(a.w.document.querySelectorAll('.fl-driver').length,1)
 assert(a.$('.fl-driver').textContent.includes('Thử xóa'))
 assert(a.$('.fl-driver').textContent.includes('Mở khóa'))
 assert(a.$('.fl-driver').textContent.includes('Xóa hẳn'))
 await f('purge');assert(a.$('#modal').textContent.includes('Không hoàn tác'))
 await f('doPurge')
 assert(![...a.w.document.querySelectorAll('.fl-driver')].some(el=>el.textContent.includes('Thử xóa')))
 assert(a.$('#toast').textContent.includes('Đã xóa Thử xóa'))
 const leftover=(await dispatch({action:'list'},true,bucket,clock)).drivers
 assert.ok(!leftover.some(row=>row.name==='Thử xóa'))
 console.log('Permanent delete of a locked shipper OK')
 console.log('Code rotation, revocation, login + logout, repeated mounting OK',calls.length,'local engine calls')
}
async function checkOutside(){
 const ox=act=>a.click('[data-ox="'+act+'"]'),apply=()=>a.click('#ox-apply')
 await tab('outside');assert(a.$('#fl-outside'));assert.equal(a.w.document.querySelectorAll('.ox-trip').length,2)
 assert(a.$('.ox-stats').textContent.includes('4 đơn'))
 await ox('rate1');assert(a.$('#modal').textContent.includes('4.000'));await apply()
 assert((await driverState()).outside.every(t=>t.rate===1000 && !t.collected));assert(a.$('.ox-stats').textContent.includes('4.000'))
 await ox('edit');a.fill('#ox-count','31');await apply();assert(a.$('#modal').open);a.fill('#ox-count','2');a.fill('#ox-rate','2000');await apply()
 let trips=(await driverState()).outside;assert.equal(trips[1].rate,2000);assert.equal(trips[1].count,2);assert(a.$('.ox-stats').textContent.includes('6.000'))
 await ox('one');assert(a.$('#modal').textContent.includes('4.000'));await apply()
 trips=(await driverState()).outside;assert(trips[1].collected && !trips[0].collected);assert.equal(a.w.document.querySelectorAll('[data-ox="edit"]').length,1)
 await ox('collect');assert(a.$('#modal').textContent.includes('2.000'));await apply()
 trips=(await driverState()).outside;assert(trips.every(t=>t.collected));assert(!a.$('[data-ox="edit"]'));assert(!a.$('[data-ox="collect"]'))
 a.fill('#ox-kind','due');assert(!a.$('.ox-trip'));a.fill('#ox-kind','paid');assert.equal(a.w.document.querySelectorAll('.ox-trip').length,2)
 await ox('csv');const csv=await downloads.at(-1).blob.text();assert(csv.includes('4000'));assert(csv.includes('2000'));assert.equal(csv.split('\r\n').length,3)
 await ox('all');assert.equal(a.$('#ox-kind').value,'');assert((await driverState()).orders[0].settled)
 console.log('Outside: 4 orders × 1,000, adjust one pair to 2,000 each, collect 4,000 then 2,000, filter + CSV OK')
}
try{await test()}catch(e){console.error(e,errors,calls);console.error('Admin notice',a.$('#toast').textContent,'driver notice',d.$('#notice').textContent);process.exitCode=1}
finally{a.w.close();d.w.close()}
