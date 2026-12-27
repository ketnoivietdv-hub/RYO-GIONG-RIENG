import {JSDOM,VirtualConsole} from 'jsdom'
import {readFileSync} from 'node:fs'
import {runInContext,runInNewContext} from 'node:vm'
import assert from 'node:assert/strict'
import {setTimeout as delay} from 'node:timers/promises'
import {test} from 'node:test'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('../shipper/driver/',import.meta.url))
const fakePublicKey=Buffer.from([4,...Array(64).fill(7)]).toString('base64url')
const stored={endpoint:'https://push.example/private',expirationTime:null,keys:{p256dh:'WebPushKey',auth:'AuthSecret'}}
const secret='A'.repeat(26)
const now=Date.now()
function setup({url='https://driver.example/',grant='default',linked=false,mobile=false,ua='Ryo test',fail=false}={}){
 const errors=[],pollers=new Map(),events=[],calls=[],pitches=[]
 let data={driver:{name:'Trí',status:'free',id:'A',version:1,today:1,outsideToday:0,since:now},now,offers:[job(1)],currentOffer:null}
 function job(id){return {id:'r'+id,from:'khu chợ',to:'trường học',ref:'GR-'+id,fare:10000,rate:1000,expires:now+900000,priorityUntil:now+20000,created:now}}
 let enabled=linked,sent=false
 const vc=new VirtualConsole()
 vc.on('jsdomError',e=>errors.push(e.cause||e))
 const dom=new JSDOM(readFileSync(root+'index.html','utf8'),{url,runScripts:'outside-only',virtualConsole:vc,pretendToBeVisual:true})
 const w=dom.window,doc=w.document,$=selector=>doc.querySelector(selector)
 const ctx=dom.getInternalVMContext()
 Object.assign(w,{
  setInterval(fn,ms){pollers.set(ms,fn);return ms},
  matchMedia(){return {matches:mobile}},
  AudioContext:class {
    state='running';currentTime=1;destination={};
    createOscillator(){return {frequency:{setValueAtTime(hz){pitches.push(hz)}},connect(){},start(){},stop(){}}}
    createGain(){return {gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){}}}
    close(){events.push('closeAudio');return Promise.resolve()}
  },
  PushManager:class {},
  Notification:{permission:grant,async requestPermission(){events.push('requestPermission');return this.permission='granted'}},
  async fetch(path,opts){
   try{
    const req=JSON.parse(opts.body)
    assert.equal(req.code,secret)
    calls.push(req.action)
    assert.equal(opts.headers['X-Ryo-Dispatch'],'1')
    if(path==='/api/shipper')return Response.json(data)
    assert.equal(path,'/api/alerts')
    if(req.action==='key'){assert(!req.subscription);return Response.json({publicKey:fakePublicKey})}
    assert.deepEqual(req.subscription,stored)
    switch(req.action){
      case 'check':return Response.json({enabled})
      case 'subscribe':enabled=true;return Response.json({enabled})
      case 'unsubscribe':enabled=false;return Response.json({enabled})
      case 'test':
        if(sent)return Response.json({error:'30s'},{status:429})
        sent=true;return Response.json({sent:true})
    }
    throw Error(req.action)
   }catch(e){errors.push(e);return Response.json({error:e.message},{status:500})}
  }
 })
 const subscription={toJSON(){return structuredClone(stored)},async unsubscribe(){events.push('unsubscribed');sub=null;return true}}
 let sub=linked?subscription:null
 const registration={pushManager:{
  async getSubscription(){return sub},
  async subscribe({applicationServerKey,userVisibleOnly}){
    events.push('subscribeDevice')
    assert.equal(Buffer.from(applicationServerKey).toString('base64url'),fakePublicKey)
    assert(userVisibleOnly)
    sub=subscription
    return sub
  }},
  async getNotifications(){return [{tag:'ryo-offer',close(){events.push('closeAlert')}}]}
 }
 const worker=new w.EventTarget()
 Object.assign(worker,{ready:Promise.resolve(registration),async register(path,options){assert.equal(path.split('?')[0],'/sw.js');assert.equal(options.scope,'/');events.push('register');return registration},async getRegistration(){return sub?registration:null}})
 Object.defineProperty(w.navigator,'serviceWorker',{value:worker})
 Object.defineProperty(w.navigator,'userAgent',{value:ua})
 w.navigator.vibrate=n=>events.push('vibrate')
 Object.assign(w.HTMLDialogElement.prototype,{showModal(){this.open=true},close(){this.open=false}})
 for(const name of ['alerts.js','driver.js'])runInContext(readFileSync(root+name,'utf8'),ctx,{filename:name})
 const tick=async()=>{await delay(16);if(errors.length)throw errors[0]}
 const click=async s=>{const el=$(s);assert(el,s);assert(!el.disabled,'disabled '+s);assert(!el.closest('[hidden]'),'hidden '+s);el.click();await tick()}
 const poll=async()=>{pollers.get(8000)();await tick()}
 const hide=value=>Object.defineProperty(doc,'hidden',{configurable:true,value})
 const pushMsg=async(data)=>{worker.dispatchEvent(new w.MessageEvent('message',{data,origin:w.location.origin}));await tick()}
 const login=async()=>{$('#who').value='Trí';$('#code').value=secret;await click('#enter')}
 return {pitches,calls,data,events,worker,w,doc,$,poll,tick,hide,login,job,pushMsg,click}
}
test('explicit opt-in only, deduplicated foreground bell, background push and logout',async()=>{
 const {w,doc,$,pitches,data,events,calls,poll,login,job,pushMsg,click,hide}=setup()
 try{
  await login()
  assert.deepEqual(events,[]);assert.equal(pitches.length,0)
  assert(!$('#alertSettings').hidden)
  await click('#alertSettings>summary')
  assert.deepEqual(events,[])
  await click('#bellTest');assert.equal(pitches.length,2);assert.equal($('#bellToggle').textContent,'Bật chuông')
  await click('#bellToggle');assert.equal(pitches.length,4);assert.equal($('#bellToggle').textContent,'Tắt chuông')
  await poll();assert.equal(pitches.length,4)
  data.offers=[job(2),job(1)]
  await poll();assert.equal(pitches.length,6)
  await poll();assert.equal(pitches.length,6)
  data.offers=[];await poll()
  data.offers=[job(2)];await poll();assert.equal(pitches.length,6)
  hide(true)
  data.offers=[job(3)];await poll();assert.equal(pitches.length,6)
  hide(false);await poll();assert.equal(pitches.length,8)
  await click('#pushToggle')
  assert.deepEqual(events.slice(-3),['requestPermission','register','subscribeDevice'])
  assert.deepEqual(calls.slice(-2),['key','subscribe'])
  assert.equal($('#pushToggle').textContent,'Tắt báo nền')
  assert.deepEqual([...Array(w.localStorage.length)].map((_,i)=>w.localStorage.key(i)),['ryo-driver-session'])
  assert.equal(w.sessionStorage.length,0)
  await click('#pushTest');assert($('#pushStatus').textContent.includes('Đã gửi yêu cầu thử'))
  await click('#pushTest');assert($('#pushStatus').textContent.includes('30 giây'))
  data.offers=[job(4)]
  await pushMsg('ryo-offer');assert.equal(pitches.length,10)
  await pushMsg('ryo-offer');assert.equal(pitches.length,10)
  data.offers=[job(5)]
  await pushMsg('ryo-background');await pushMsg('ryo-open');assert.equal(pitches.length,10)
  await click('#pushToggle')
  assert.equal(calls.at(-1),'unsubscribe');assert(events.includes('unsubscribed'));assert(events.includes('closeAlert'))
  await click('#pushToggle')
  assert.equal(calls.at(-1),'subscribe')
  await click('#logout');await click('#confirm')
  assert.equal(calls.at(-1),'unsubscribe');assert.equal(w.localStorage.length,0)
  assert.equal(events.filter(k=>k==='unsubscribed').length,2)
  assert.equal(events.filter(k=>k==='requestPermission').length,1)
 }finally{w.close()}
})
test('linked browser, no permission prompt, check on sign-in and disconnect',async()=>{
 const {w,$,login,events,calls,pitches,click}=setup({linked:true,grant:'granted'})
 try{
  await login()
  assert.deepEqual(events,[]);assert.equal(pitches.length,0);assert.equal(calls.at(-1),'check')
  assert.equal($('#pushToggle').textContent,'Tắt báo nền')
  await click('#logout');await click('#confirm')
  assert.equal(calls.at(-1),'unsubscribe')
 }finally{w.close()}
})
test('local demos, permission refusal and iOS home screen prompt',async()=>{
 for(const [cfg,expected] of [
  [{url:'http://127.0.0.1:4311/'},'Bản thử'],
  [{grant:'denied'},'đã chặn'],
  [{ua:'iPhone Safari'},'Màn hình chính']
 ]){
  const {w,$,login,events,calls}=setup(cfg)
  try{
   await login()
   assert($('#pushStatus').textContent.includes(expected))
   assert.deepEqual(calls,['me']);assert.deepEqual(events,[])
  }finally{w.close()}
 }
})
test('push notification payload is generic, expires and clicks focus only the driver origin',async()=>{
 const handlers={},shown=[],messages=[],clicks=[]
 let windows=[]
 const self={
  location:{origin:'https://driver.example'},
  addEventListener:(ev,cb)=>handlers[ev]=cb,
  registration:{async showNotification(title,body){shown.push({title,body})}},
  clients:{async matchAll(){return windows},async openWindow(url){clicks.push(url)}}
 }
 runInNewContext(readFileSync(root+'sw.js','utf8'),{self,URL,Date})
 const deliver=(type,expires=now+400000)=>new Promise((resolve,reject)=>{
  let accepted=false
  handlers.push({data:{json(){return {type,expires,tag:secret,details:'private',name:'Trí',phone:'0900000000'}}},waitUntil(p){accepted=true;p.then(resolve,reject)}})
  if(!accepted)resolve()
 })
 const click=()=>new Promise((resolve,reject)=>handlers.notificationclick({notification:{close(){}},waitUntil(p){p.then(resolve,reject)}}))
 await deliver('offer',now-1000);await deliver('bogus');assert(!shown.length)
 windows=[{url:self.location.origin+'/quan-ly',visibilityState:'visible'}]
 await deliver('offer')
 assert.equal(shown[0].body.silent,false)
 assert.equal(JSON.stringify(shown).includes(secret),false)
 assert.equal(JSON.stringify(shown).includes('private'),false)
 assert.equal(JSON.stringify(shown).includes('Trí'),false)
 assert.equal(JSON.stringify(shown).includes('0900000000'),false)
 await click();assert.deepEqual(clicks,['/'])
 const active={visibilityState:'visible',url:self.location.origin+'/',postMessage:msg=>messages.push(msg),async focus(){clicks.push('focus')}}
 windows.push(active)
 await deliver('offer');assert.equal(shown.at(-1).body.silent,true)
 assert.equal(messages.at(-1),'ryo-offer')
 active.visibilityState='hidden'
 await deliver('offer');assert.equal(shown.at(-1).body.silent,false);assert.equal(messages.at(-1),'ryo-background')
 await click();assert.equal(clicks.at(-1),'focus');assert.equal(messages.at(-1),'ryo-open')
 await deliver('test');assert.equal(shown.at(-1).body.silent,false);assert(shown.at(-1).title.includes('thử'))
 assert(!('fetch' in handlers))
})
