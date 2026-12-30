import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'
import {readFileSync,existsSync} from 'node:fs'
import {runInContext} from 'node:vm'
import {setTimeout as sleep} from 'node:timers/promises'
import {JSDOM,VirtualConsole} from 'jsdom'
import {indexedDB} from 'fake-indexeddb'

// Run in the QA kit (ui-tests/ next to van-phong/ and shipper/), or from
// work/team-qa in the workspace. All requests are routed to the in-memory engine.
const locationOf=path=>fileURLToPath(new URL(path,import.meta.url))
const packaged=existsSync(locationOf('../shipper/worker/engine.mjs'))
const office=locationOf(packaged?'../van-phong/dist/':'../../sites/ryo-giong-rieng/dist/')
const portal=locationOf(packaged?'../shipper/driver/':'../../sites/shipper-ryo-giong-rieng/driver/')
const {dispatch}=await import(new URL(packaged?'../shipper/worker/engine.mjs':'../../sites/shipper-ryo-giong-rieng/worker/engine.mjs',import.meta.url))
const one={name:'Hùng thử',manager:'Nhóm Sáng',pass:'HungThu@1368',teamPass:'NhomSang@1368'},two={name:'Ngọc thử',manager:'Nhóm Chiều',pass:'NgocThu@1368',teamPass:'NhomChieu@1368'}
const store=new Map(),codes=new Set(),pages=[],errors=[],actions=[]
let clock=Date.parse('2026-12-15T08:00:00+07:00'),seq=0,clipboard='',pending=0
const bucket={
  async get(key){
    const entry=store.get(key)
    return entry?{etag:entry.etag,json:async()=>JSON.parse(entry.body)}:null
  },
  async put(key,body,{onlyIf,httpMetadata}){
    assert.equal(httpMetadata.cacheControl,'private, no-store')
    const current=store.get(key)
    if(onlyIf.get('If-None-Match')==='*'){
      if(current)return null
    }else if(!current||onlyIf.get('If-Match')!=='"'+current.etag+'"')return null
    const etag='version-'+ ++seq
    store.set(key,{etag,body})
    return {etag}
  }
}
const snapshot=()=>dispatch({action:'list'},true,bucket,clock)
const driverState=async person=>(await snapshot()).drivers.find(d=>d.name===person.name)
function excludes(haystack,values,reason){
  for(const value of values)if(value)assert(!haystack.includes(value),reason)
}
function checkResponse(role,person,data){
  const text=JSON.stringify(data)
  assert(!/["'](?:digest|codeHash|accessHash|teamHash)["']:/i.test(text),'private hash in API response')
  if(role===true){
    excludes(text,codes,'previously issued credential in office response')
    return
  }
  const other=person===one?two:one
  excludes(text,[other.id,other.name,other.manager,other.teamId], 'other team data in API response')
  excludes(text,codes,'raw access code in API response')
  if(role==='team'){
    const fields=['id','name','status','since','version','active','today','outsideToday','enabled','offerRef']
    const allowed=new Set(['now','drivers','team','commission','offers','shifts','issued','outsideRates','pricing'])
    if(person.expectedCommission){
      assert.deepEqual(data.commission,person.expectedCommission,'unexpected commission details')
    }
    assert([...Object.keys(data)].every(k=>allowed.has(k)),'unexpected manager response fields')
    assert(Object.keys(data.team).every(k=>['name','id','version','rights'].includes(k)),'unexpected manager metadata')
    assert(data.team.id===person.teamId,'response for wrong team')
    assert(data.drivers.every(d=>d.id===person.id),'unassigned driver in manager response')
    for(const d of data.drivers){
      assert(Object.keys(d).every(k=>fields.includes(k)),'unexpected manager driver field')
      if(d.active)assert(Object.keys(d.active).every(k=>k==='ref'),'active order exposes money')
    }
  }
  if(role===false){
    const fields=['id','name','status','since','version','active','today','outsideToday']
    assert(data.driver&&!data.drivers&&!data.managers,'driver response included supervisor data')
    assert(Object.keys(data.driver).every(k=>fields.includes(k)),'unexpected driver field')
    excludes(text,[person.manager,person.teamId],'driver can see manager details')
  }
}
function remember(code){
  assert(typeof code==='string'&&code.length>10,'expected private access code')
  assert(!codes.has(code),'access code was reused')
  codes.add(code)
  for(const item of store.values())excludes(item.body,codes,'plaintext credentials stored in ledger')
}
async function idle(){
  for(let i=0;i<100;i++){
    await sleep(6)
    if(errors.length)throw errors[0]
    if(!pending)return
  }
  throw Error('A simulated UI request did not complete')
}
function page(role,person){
  const admin=role===true,team=role==='team'
  const stagedLeader=team&&!packaged&&!existsSync(portal+'manager.js')
  const base=admin?office:stagedLeader?locationOf('../leader-ui/'):portal
  const filename=team?'manager.html':'index.html'
  const virtualConsole=new VirtualConsole()
  virtualConsole.on('jsdomError',e=>errors.push(e.cause||e))
  const dom=new JSDOM(readFileSync(base+filename,'utf8'),{
    url:(admin?'https://office.example/':'https://courier.example/')+filename,
    virtualConsole,runScripts:'outside-only',pretendToBeVisual:true
  })
  const w=dom.window,doc=w.document,ctx=dom.getInternalVMContext()
  pages.push(w)
  w.Date.now=()=>clock
  const $=selector=>doc.querySelector(selector)
  const all=selector=>[...doc.querySelectorAll(selector)]
  const modal=()=>$('dialog[open]')
  Object.assign(w,{indexedDB,Blob,TextEncoder,TextDecoder,Uint8Array,structuredClone,scrollTo(){},
    async fetch(url,opts){
      pending++
      try{
        assert.equal(url,admin?'/api/dispatch':team?'/api/team':'/api/shipper')
        assert.equal(opts.method,'POST')
        assert.equal(opts.headers['X-Ryo-Dispatch'],'1')
        const req=JSON.parse(opts.body)
        actions.push((admin?'office':team?'team':'driver')+'.'+req.action)
        if(!['me','list'].includes(req.action))clock+=60000
        const reply=await dispatch(req,role,bucket,clock)
        checkResponse(role,person,reply)
        return Response.json(reply)
      }catch(e){
        if(!e.status)errors.push(e)
        return Response.json({error:e.message},{status:e.status||500})
      }finally{pending--}
    }
  })
  Object.assign(w.HTMLDialogElement.prototype,{
    showModal(){this.open=true},
    close(){if(this.open){this.open=false;queueMicrotask(()=>this.dispatchEvent(new w.Event('close')))}}
  })
  w.Element.prototype.scrollIntoView=()=>{}
  w.navigator.clipboard={writeText:async value=>{clipboard=value},readText:async()=>clipboard}
  for(const script of doc.scripts){
    const src=script.getAttribute('src')
    if(src)runInContext(readFileSync(base+src.replace(/^\//,'').split('?')[0],'utf8'),ctx,{filename:src})
  }
  function find(selector){
    const el=typeof selector==='string'?(modal()||doc).querySelector(selector):selector
    assert(el,'Missing control '+selector)
    assert(!el.closest('[hidden]')&&!el.disabled,'Unavailable control '+selector)
    return el
  }
  async function click(selector){
    find(selector).click()
    await idle()
  }
  function fill(selector,value){
    const el=find(selector)
    if(el.type==='checkbox'||el.type==='radio'){
      if(el.checked!==Boolean(value))el.click()
      return
    }
    el.value=String(value)
    if(el.tagName==='SELECT')assert(el.value===String(value),'Missing option '+selector)
    for(const event of ['input','change'])el.dispatchEvent(new w.Event(event,{bubbles:true}))
  }
  return {w,doc,$,all,modal,find,click,fill}
}
const admin=page(true)
const {click,fill,$}=admin
const fleet=(name,id)=>click('[data-fleet="'+name+'"]'+(id?'[data-id="'+id+'"]':''))
const tab=name=>fleet('tab',name)
const teamButton=(name,person)=>{
  const buttons=admin.all('[data-team="'+name+'"]')
  if(!person)return click('[data-team="'+name+'"]')
  const item=buttons.find(button=>Object.values(button.dataset).includes(person.teamId))||
    buttons.find(button=>button.closest('article')?.textContent.includes(person.manager))
  assert(item,'missing team action '+name)
  return click(item)
}
async function addDriver(person){
  await fleet('add')
  fill('#fl-name',person.name)
  fill('#fl-password',person.pass)
  await fleet('create')
  await fleet('copyCode')
  remember(clipboard)
  await fleet('close')
  person.id=(await driverState(person)).id
  person.page=page(false,person)
  person.page.fill('#who',person.name)
  await person.page.click('#paste')
  clipboard=''
  await person.page.click('#enter')
  assert(person.page.$('#driverName').textContent===person.name,'driver login failed')
  await person.page.click('#free')
  assert.equal((await driverState(person)).status,'free')
}

const teamState=async person=>(await snapshot()).teams.find(t=>t.name===person.manager)
async function takeIssuedCode(person){
  assert($('#fl-secret')?.value,'no new access code displayed')
  await fleet('copyCode')
  remember(clipboard)
  person.code=clipboard
  clipboard=''
  await fleet('close')
  assert(!$('#fl-secret')?.value,'code remains visible after dismissal')
}
async function addTeam(person){
  await teamButton('add')
  assert.equal($('#team-commission').value,'','commission sharing should be off by default')
  if(person===one){
    fill('#team-prefill',one.commissionId)
    assert.equal($('#team-commission').value,'','importing members must not grant commission access')
  }
  fill('#team-name',person.manager)
  const selector='input[name="team-member"]'
  const options=admin.all(selector)
  assert(options.some(o=>o.value===person.id&&!o.disabled),'driver missing from team editor')
  for(const option of options)if(!option.disabled&&option.checked!==(option.value===person.id))fill(option,option.value===person.id)
  for(const role of ['assign','done','status','broadcast','shift','crew'])assert($('[name="team-right"][value="'+role+'"]')?.checked,'default permission absent')
  assert(!$('[name="team-right"][value="cancel"]')?.checked,'cancel enabled by default')
  await click('#team-save')
  if($('#modal[open] #team-confirm')){
    fill('#tm-password',person.teamPass)
    await click('#team-confirm')
  }
  await takeIssuedCode(person)
  const team=await teamState(person)
  assert(team&&team.enabled,'team not enabled')
  assert(team.members.length===1&&team.members[0]===person.id,'incorrect team scope')
  assert.deepEqual([...team.rights].sort(),['assign','broadcast','crew','done','shift','status'])
  person.teamId=team.id
}
async function setup(){
  for(let attempt=0;attempt<100&&!$('a[href="#fleet"]');attempt++)await sleep(8)
  await click('a[href="#fleet"]')
  for(const d of [one,two])await addDriver(d)
  // Matching names and members must not grant access automatically.
  const seeded=await dispatch({action:'managerSave',commissionVersion:(await snapshot()).commissionVersion,
    manager:{name:one.manager,mode:'flat',flow:'confirmed',low:340,high:650,members:[one.id],all:false}},true,bucket,clock)
  one.commissionId=seeded.managers[0].id
  await fleet('refresh')
  await tab('teams')
  for(const person of [one,two])await addTeam(person)
  assert.equal((await snapshot()).teams.length,2)
  console.log('Office created two distinct single-driver teams with limited rights.')
}
function scopedView(person){
  const team=person.leader
  assert.equal(team.w.sessionStorage.length,0)
  const saved=JSON.parse(team.w.localStorage.getItem('ryo-manager-session')||'{}')
  assert.equal(saved.secret, person.code, 'manager password should persist on this device')
  assert.equal(saved.login, person.manager, 'manager name should persist on this device')
  const other=person===one?two:one
  assert(!team.$('#board').hidden,'manager not signed in')
  assert(team.$('#teamName').textContent.includes(person.manager),'wrong team name')
  assert(team.$('#drivers').textContent.includes(person.name),'missing assigned driver')
  assert.equal(team.all('#drivers article[data-id]').length,1)
  assert(team.$('#teamStatus'),'missing manager status board')
  assert.match(team.$('#teamStatus').textContent,/Trạng thái shipper/)
  assert.match(team.$('#teamStatus').textContent,/Rảnh/)
  assert.match(team.$('#teamStatus').textContent,/Đi đơn ngoài/)
  excludes(team.doc.body.innerHTML,[other.id,other.name,other.manager,other.teamId,...codes],'private data in manager DOM')
  assert(!team.$('[data-fleet]'),'unexpected office controls')
}
async function login(person){
  const p=person.leader??=page('team',person)
  p.fill('#who',person.manager)
  clipboard=person.code
  await p.click('#paste')
  clipboard=''
  await p.click('#enter')
  scopedView(person)
}
const driverButton=(d,action)=>'#drivers article[data-id="'+d.id+'"] button[data-action="'+action+'"]'
async function managerAction(d,action){
  await d.leader.click(driverButton(d,action))
  assert(d.leader.$('#review').open,'missing confirmation for '+action)
}
async function testStatus(){
  const t=one.leader
  await managerAction(one,'status')
  t.fill('#status','outside')
  await t.click('#confirm')
  assert.equal((await driverState(one)).status,'outside')
  await managerAction(one,'status')
  t.fill('#status','free')
  t.fill('#tripCount','1')
  await t.click('#plus')
  await t.click('#confirm')
  const driver=await driverState(one)
  assert.equal(driver.status,'free')
  await t.click('#refresh')
  assert.equal(t.$('#freeTotal').textContent,'1')
  assert(t.$('#statusCols').textContent.includes(one.name))
  assert.equal(driver.outside.at(-1).count,2)
  assert.equal(driver.outside.at(-1).rate,null)
  assert.equal(driver.outside.at(-1).teamId,one.teamId)
  await one.page.click('#refresh')
  await two.page.click('#refresh')
  assert.equal(one.page.$('#outsideCount').textContent,'2')
  assert.equal(two.page.$('#outsideCount').textContent,'0')
  console.log('Manager status and outside count reached only the assigned driver.')
}
async function testOrders(){
  const t=one.leader,p=one.page
  await managerAction(one,'assign')
  t.fill('#ref','TEAM-RYO-A')
  await t.click('#confirm')
  const order=(await driverState(one)).orders.at(-1)
  assert.equal(order.ref,'TEAM-RYO-A')
  assert.equal(order.state,'active')
  assert.equal(order.assignedByTeam,one.teamId)
  assert(order.fee==null&&order.cod==null&&order.pay==null,'manager assignment set monetary fields')
  assert(!t.$(driverButton(one,'cancel'))||t.$(driverButton(one,'cancel')).disabled,'manager can cancel without required right')
  await p.click('#refresh')
  assert.equal(p.$('#activeRef').textContent,order.ref)
  await p.click('#done')
  await p.click('#confirm')
  await t.click('#refresh')
  scopedView(one)
  assert.equal((await driverState(one)).orders.at(-1).state,'done')
  await tab('orders')
  await fleet('refresh')
  await fleet('edit',one.id)
  fill('#fl-fee',19000)
  fill('#fl-cod',58700)
  fill('#fl-pay',5000)
  await fleet('saveOrder')
  assert.equal((await driverState(one)).orders.at(-1).cod,58700)
  await fleet('settle',one.id)
  await fleet('doSettle',one.id)
  assert((await driverState(one)).orders.at(-1).settled,'office did not record handback')
  await t.click('#refresh')
  excludes(t.doc.body.textContent,['58700','58.700','19.000'],'manager saw office-only financial detail')
  await two.leader.click('#refresh')
  scopedView(two)
  await tab('board')
  await fleet('refresh')
  await fleet('assign',one.id)
  fill('#fl-ref','TEAM-RYO-B')
  fill('#fl-fee',21500)
  fill('#fl-cod',62000)
  await fleet('saveOrder')
  await t.click('#refresh')
  assert(t.$('#drivers').textContent.includes('TEAM-RYO-B'))
  excludes(t.doc.body.textContent,['62000','62.000','21.500'],'manager saw private order amounts')
  await managerAction(one,'done')
  await t.click('#confirm')
  const second=(await driverState(one)).orders.at(-1)
  assert(second.state==='done'&&!second.settled,'completion should not settle COD')
  assert.equal(second.cod,62000)
  assert.equal(second.closedByTeam,one.teamId)
  assert.equal((await driverState(two)).orders.length,0)
  await tab('teams')
  await fleet('refresh')
  console.log('Manager assignment, driver completion, office COD handback and manager completion OK.')
}
// Verify authorization at the storage boundary, independently of hidden controls.
// Only fictional in-memory accounts created above participate in these checks.
async function denied(body,status){
  const before=seq
  await assert.rejects(dispatch(body,'team',bucket,clock),err=>err.status===status)
  assert.equal(seq,before,'a denied request changed the ledger')
}
async function testScopes(){
  const team=await teamState(one), other=await driverState(two)
  await denied({action:'status',id:two.id,version:other.version,teamVersion:team.version,code:one.code,status:'break'},403)
  const self=await driverState(one)
  await denied({action:'cancel',id:one.id,version:self.version,teamVersion:team.version,code:one.code,ref:'TEAM-RYO-A'},403)
  await denied({action:'settle',id:one.id,version:self.version,teamVersion:team.version,code:one.code,ref:'TEAM-RYO-B'},403)
  assert.equal((await driverState(two)).status,'free')
  const t=one.leader
  t.fill('#search',two.name)
  assert.equal(t.all('#drivers article[data-id]').length,0,'search exposed an unassigned driver')
  t.fill('#search','')
  await t.click('[data-filter="free"]')
  scopedView(one)
  await t.click('[data-filter="all"]')
  console.log('Other team excluded from search and updates. No cancellation or financial permissions.')
}
async function testCommissionAccess(){
  const t=one.leader, panel=t.$('#teamCommission'), totals=t.$('#commissionTotals')
  assert(panel.hidden && !panel.open && !totals.textContent,'manager saw totals without owner consent')
  const d=await driverState(one)
  const priced=await dispatch({action:'outsideRate',id:d.id,version:d.version,trip:d.outside.at(-1).id,
    rate:2000,count:2,commissionVersion:(await snapshot()).commissionVersion},true,bucket,clock)
  assert.equal(priced.drivers.find(x=>x.id===one.id).outside.at(-1).share.amount,1300)
  await fleet('refresh')
  await t.click('#refresh')
  assert(panel.hidden && !totals.textContent,'recorded earnings must not grant access')
  const before=await teamState(one)
  assert(!before.commissionId)
  await teamButton('edit',one)
  assert.equal($('#team-commission').value,'')
  fill('#team-commission',one.commissionId)
  await click('#team-save')
  const review=$('#tm-confirm').textContent
  assert(review.includes('Cấp quyền xem') && review.includes(one.manager) && review.includes('mọi kỳ'))
  assert(!(await teamState(one)).commissionId,'review alone granted access')
  await click('#team-confirm')
  assert.equal((await teamState(one)).commissionId,one.commissionId)
  one.expectedCommission={today:1300,month:1300,ryoDue:0,confirmedDue:1300,managerDue:0}
  assert($('[data-team="unlink"]').closest('article').textContent.includes('Chỉ xem tổng của '+one.manager))
  await t.click('#refresh')
  scopedView(one)
  assert(!panel.hidden,'missing commission panel after grant')
  await t.click('#teamCommission summary')
  assert(panel.open)
  assert.deepEqual(t.all('#commissionTotals b').map(b=>b.textContent),['1.300 ₫','1.300 ₫','0 ₫','1.300 ₫','0 ₫'])
  assert(!panel.querySelector('input,button,a,form,select'),'manager received commission write controls')
  excludes(t.doc.body.innerHTML,[one.commissionId,d.outside.at(-1).id],'commission linkage leaked into team DOM')
  await t.click('#handoff')
  excludes(t.$('#handoffText').value,['Hoa hồng','1.300','1300','₫'],'handoff exposed manager totals')
  await t.click('#handoffClose')
  await two.leader.click('#refresh')
  assert(two.leader.$('#teamCommission').hidden)
  assert.equal(two.leader.$('#commissionTotals').textContent,'')
  await teamButton('unlink',one)
  assert($('#tm-confirm').textContent.includes('Ngừng chia sẻ'))
  assert.equal((await teamState(one)).commissionId,one.commissionId,'review alone revoked access')
  await click('#team-confirm')
  delete one.expectedCommission
  const after=await teamState(one)
  assert(!after.commissionId && after.enabled)
  assert.deepEqual(after.rights,before.rights)
  assert.deepEqual(after.members,before.members)
  assert(!$('[data-team="unlink"]'))
  await t.click('#refresh')
  scopedView(one)
  assert(panel.hidden && !panel.open && !totals.textContent,'revoked totals remained in manager DOM')
  assert.equal((await driverState(one)).outside.at(-1).share.amount,1300)
  console.log('Owner review, opt-in read-only manager totals, private handoff and independent revocation OK.')
}
async function testAccess(){
  const t=one.leader
  await teamButton('edit',one)
  fill('[name="team-right"][value="assign"]',false)
  await click('#team-save')
  if($('#modal[open] #team-confirm'))await click('#team-confirm')
  assert(!(await teamState(one)).rights.includes('assign'))
  await t.click('#refresh')
  assert(!t.$(driverButton(one,'assign'))||t.$(driverButton(one,'assign')).disabled,'assignment remained enabled after removal')
  const original=one.code
  const tNow=await teamState(one), current=await driverState(one)
  await denied({action:'assign',id:one.id,version:current.version,teamVersion:tNow.version,code:original,ref:'REVOKED'},403)
  await teamButton('rotate',one)
  fill('#tm-password','NhomMoi@1368')
  await click('#team-confirm')
  await takeIssuedCode(one)
  await t.click('#refresh')
  assert(t.$('#board').hidden,'rotated code still signed in')
  assert.equal(t.w.localStorage.length,0)
  await denied({action:'list',code:original},401)
  await login(one)
  await teamButton('revoke',one)
  await click('#team-confirm')
  assert(!(await teamState(one)).enabled,'revoked team remains enabled')
  await t.click('#refresh')
  assert(t.$('#board').hidden,'revoked code still signed in')
  await denied({action:'list',code:one.code},401)
  assert.equal(t.w.localStorage.length,0)
  assert.equal(t.$('#drivers').textContent.trim(),'')
  const audit=(await snapshot()).teamAudit.filter(row=>row.teamId===one.teamId)
  for(const action of ['teamCreate','status','assign','done','teamSave','teamRotate','teamRevoke']){
    assert(audit.some(row=>row.action===action),'audit missing '+action)
  }
  await two.leader.click('#refresh')
  scopedView(two)
  await two.leader.click('#logout')
  assert(two.leader.$('#board').hidden,'logout did not clear board')
  assert.equal(two.leader.w.localStorage.length,0)
  for(const d of [one,two])await d.page.click('#refresh')
  console.log('Rights change, rotation, old session expiry, revocation and independent logout OK.')
}
async function test(){
  await setup()
  await login(one)
  await login(two)
  await testScopes()
  await testStatus()
  await testOrders()
  await testCommissionAccess()
  await testAccess()
}
try{
  await test()
  await idle()
  for(const item of store.values())excludes(item.body,codes,'plaintext access code in storage')
  console.log(actions.length+' local requests completed.')
}catch(e){
  const message=String(e.message||'Unexpected error').replace(/[A-Z2-9]{12,}/g,'[private]')
  const frame=e.stack?.split('\n').find(line=>line.includes('team.mjs:'))
  console.error(message.slice(0,160),frame||'')
  console.error('Last actions',actions.slice(-5))
  process.exitCode=1
}finally{
  for(const w of pages)w.close()
}
