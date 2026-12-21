/**
 * node --test local.test.mjs
 * Không mở cổng, không gọi dịch vụ thật, chỉ dùng tệp thử tạm.
 */
import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { dirname,join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { createDemo, origins, localBucket } from './local.mjs'

const root=dirname(fileURLToPath(import.meta.url))
const demoDir=join(root,'.ryo-demo')
mkdirSync(demoDir,{recursive:true,mode:0o700})
const dataDir=mkdtempSync(join(demoDir,'test-'))
const options={
  dataDir,
  officeDir:process.env.RYO_TEST_OFFICE||join(root,'van-phong'),
  driverDir:process.env.RYO_TEST_DRIVER||join(root,'shipper')
}
const net=globalThis.fetch
let calls=0,handle
before(async()=>{
  globalThis.fetch=async()=>{calls++;throw Error('Không gọi mạng trong khi kiểm thử.')}
  handle=await createDemo(options)
})
after(()=>{
  globalThis.fetch=net
  rmSync(dataDir,{recursive:true,force:true})
  assert.equal(calls,0)
})
function request(which,path,content,options={}) {
  const origin=origins[which]
  const method=options.method|| (content ? 'POST':'GET')
  const headers=new Headers({Host:new URL(origin).host,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','X-Ryo-Dispatch':'1','X-Ryo-Sync':'1'})
  if (content) headers.set('Origin',origin)
  for (const [k,v] of Object.entries(options.headers||{})) {
    if (v===null) headers.delete(k)
    else headers.set(k,v)
  }
  return handle(which,{headers,remoteAddress:options.remoteAddress||'127.0.0.1',method,path,body:content?Buffer.from(JSON.stringify(content)):undefined})
}
const office=(path,data,opts)=>request('office',path,data,opts)
const driver=(path,data,opts)=>request('driver',path,data,opts)
async function result(r,status=200){
  const response=await r
  assert.equal(response.status,status)
  return response.json()
}

test('Trang thử, địa chỉ nội bộ và tệp giao diện', async()=>{
  for (const side of ['office','driver']) {
    const response=await request(side,'/')
    assert.equal(response.status,200)
    const csp=response.headers.get('Content-Security-Policy')
    assert.match(csp,/frame-ancestors 'none'/)
    assert.doesNotMatch(csp,/https:|chatgpt\.site/)
    const html=await response.text()
    assert.match(html,/Bản thử trên máy này/)
    assert.match(html,/127\.0\.0\.1:431[01]/)
    assert.doesNotMatch(html,/chatgpt\.site|href="tel:/)
    for (const match of html.matchAll(/(?:src|href)="\.\/([^"]+)"/g)) {
      const asset=await request(side,'/'+match[1])
      assert.equal(asset.status,200,match[1])
      if (match[1].endsWith('.js')) {
        const source=await asset.text()
        assert.doesNotMatch(source,/\.chatgpt\.site|https:\/\/tenant\.ryo\.com\.vn/)
        assert.doesNotThrow(()=>new Function(source),match[1])
      }
    }
  }
  const link=await office('/shipper/')
  assert.equal(link.headers.get('location'),origins.driver+'/')
  assert.equal((await office('/app.js',null,{method:'HEAD'})).body,null)
  assert.equal((await driver('/driver.css')).status,200)
  assert.equal((await office('/local-only')).status,200)
})

test('Chỉ nhận yêu cầu nội bộ đúng cổng, đúng nguồn và đúng phương thức',async()=>{
  for(const options of [
    {remoteAddress:'192.0.2.15'},
    {headers:{host:'example.com:4310'}},
    {headers:{origin:null}},
    {headers:{origin:'null'}},
    {headers:{origin:origins.driver}},
    {headers:{origin:'https://example.com'}},
    {headers:{'sec-fetch-site':'cross-site'}},
    {headers:{'sec-fetch-site':'same-site'}},
    {headers:{'x-ryo-dispatch':null}},
    {method:'DELETE'}
  ]) assert.equal((await office('/api/dispatch',{action:'list'},options)).status,403)
  for (const path of ['/api/manage','//example.com/','http://example.com','/a/../api/manage','/\\example.com']) {
    assert.equal((await office(path,{action:'list'})).status,403)
  }
  assert.equal((await driver('/api/manage',{action:'list'})).status,403)
  assert.equal((await office('/api/office',null,{headers:{'x-ryo-sync':null}})).status,403)
  assert.equal((await office('/api/office',null,{headers:{Origin:origins.driver}})).status,403)
  assert.equal((await office('/api/dispatch',{action:'list'},{remoteAddress:'::ffff:127.0.0.1'})).status,200)
  assert.equal((await office('/api/dispatch',{action:'list'},{
    remoteAddress:'192.168.1.8',
    headers:{host:'192.168.1.8:4310',origin:'http://192.168.1.8:4310'}
  })).status,200)
})

test('ETag duy nhất, điều kiện ghi nguyên tử và lưu qua lần mở sau',async()=>{
  const path=join(dataDir,'bucket')
  const bucket=localBucket(path)
  const opts={onlyIf:new Headers({'If-None-Match':'*'})}
  const key='san-pham/vi-du.json'
  const jobs=await Promise.all([bucket.put(key,'1',opts),bucket.put(key,'2',opts)])
  assert.equal(jobs.filter(Boolean).length,1)
  const original=await bucket.get(key)
  const replace={onlyIf:new Headers({'If-Match':original.httpEtag})}
  const changed=await Promise.all([bucket.put(key,'3',replace),bucket.put(key,'4',replace)])
  assert.equal(changed.filter(Boolean).length,1)
  const refreshed=await localBucket(path).get(key)
  assert.notEqual(refreshed.etag,original.etag)
  assert.equal(await refreshed.json(),3)
  await bucket.delete(key)
  assert.equal(await bucket.get(key),null)
})

test('Bản lưu văn phòng chỉ dùng danh tính thử và chống ghi đè',async()=>{
  const path='/api/office'
  assert.equal((await result(office(path))).revision,null)
  const payload={revision:null,data:{format:'ryo-1',profile:{name:'Văn phòng thử'},demo:false,posts:[],threads:[],images:[],reports:[],accounts:[]}}
  const saved=await result(office(path,payload,{method:'PUT'}))
  const actual=await result(office(path,null,{headers:{'oai-authenticated-user-id':'x'}}))
  assert.equal(actual.revision,saved.revision)
  assert.deepEqual(actual.data,payload.data)
  await result(office(path,payload,{method:'PUT'}),409)
})

test('Bản lưu trữ trên máy chủ dùng danh tính đã xác minh',async()=>{
  const hosted=await createDemo({...options,hosted:true})
  const call=(content,headers={})=>{
    const origin=origins.office
    const method=content?'PUT':'GET'
    const h=new Headers({Host:new URL(origin).host,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json','X-Ryo-Sync':'1'})
    if(content)h.set('Origin',origin)
    for(const [k,v] of Object.entries(headers))h.set(k,v)
    return hosted('office',{headers:h,remoteAddress:'127.0.0.1',method,path:'/api/office',body:content?Buffer.from(JSON.stringify(content)):undefined})
  }
  const payload={revision:null,data:{format:'ryo-1',profile:{name:'Chu so huu'},demo:false,posts:[],threads:[],images:[],reports:[],accounts:[]}}
  const saved=await result(call(payload))
  const spoofed=await result(call(null,{'oai-authenticated-user-id':'demo-on-this-machine'}))
  assert.equal(spoofed.revision,saved.revision)
  assert.deepEqual(spoofed.data,payload.data)
  const local=await result(office('/api/office'))
  assert.notEqual(local.revision,saved.revision)
  assert.equal(local.data.profile.name,'Văn phòng thử')
})

test('Chuyển việc trong tiến trình, tài xế chạy ngoài và không công bố mã riêng',async()=>{
  const send=body=>result(office('/api/dispatch',body,{headers:{'x-ryo-direct':'1'}}))
  const first=await send({action:'list'})
  assert.equal(first.groupUrl,origins.driver+'/')
  assert.deepEqual(first.drivers,[])
  const entry=await send({action:'add',name:'Shipper thử'})
  const {id,code}=entry.issued
  assert.ok(code)
  let latest=await result(driver('/api/shipper',{action:'me',code}))
  assert.equal(latest.driver.id,id)
  for (const status of ['free','outside','free']) {
    const version=latest.driver.version
    const data={action:'status',code,id,version,status}
    if (latest.driver.status==='outside') data.count=2
    latest=await result(driver('/api/shipper',data))
    assert.equal(latest.driver.status,status)
  }
  handle=await createDemo(options)
  const updated=await send({action:'list'})
  assert.equal(updated.drivers[0].outside[0].count,2)
  assert.ok(!JSON.stringify(updated).includes(code))
  assert.ok(!updated.issued)
  await result(driver('/api/shipper',{action:'me',code:'khong-dung'}),401)

  // Chốt phần chia của hai đơn mẫu mà không công bố số tiền cho tài xế.
  const trip=updated.drivers[0].outside[0].id
  const saved=await send({action:'managerSave',commissionVersion:updated.commissionVersion,
    manager:{name:'Quản lý thử',mode:'percent',low:0,high:0,bps:2500,flow:'confirmed',all:true,members:[]}})
  const managerId=saved.managers[0].id
  const assigned=await send({action:'shareAssign',commissionVersion:saved.commissionVersion,managerId,trips:[trip]})
  const rated=await send({action:'outsideRate',id,version:assigned.drivers[0].version,trip,rate:1000,count:2})
  assert.equal(rated.drivers[0].outside[0].share.amount,500)
  const settled=await send({action:'shareSettle',commissionVersion:rated.commissionVersion,
    managerId,trips:[trip],flow:'confirmed',expectedGross:2000,expectedShare:500})
  assert.ok(settled.drivers[0].outside[0].share.settled)
  const own=await result(driver('/api/shipper',{action:'me',code}))
  assert.doesNotMatch(JSON.stringify(own),/commission|manager|share|amount/)
})

test('Điều phối trong đúng nhóm, cấp mã riêng, thay đổi quyền và thu hồi',async()=>{
 const owner=body=>result(office('/api/dispatch',body))
 const path='/api/team'
 const page=await driver('/quan-ly')
 assert.equal(page.status,200)
 assert.match(await page.text(),/Bản thử trên máy này/)
 const added=await owner({action:'add',name:'Tài xế mới'})
 const id=added.issued.id
 const definition={name:'Nhóm thử',members:[id],rights:['assign','status']}
 const created=await owner({action:'teamSave',...definition})
 const tm=created.teams.find(t=>t.id===created.issuedTeam.id)
 const code=created.issuedTeam.code
 const call=(payload,status=200)=>result(driver(path,{code,...payload}),status)
 const before=await call({action:'list'})
 assert.deepEqual(before.drivers.map(t=>t.id),[id])
 assert.equal(before.team.name,tm.name)
 assert.equal(before.drivers[0].status,'off')
 const ready=await call({action:'status',teamVersion:tm.version,id,version:before.drivers[0].version,status:'free'})
 const busy=await call({action:'assign',teamVersion:tm.version,id,version:ready.drivers[0].version,ref:'T-4321'})
 assert.equal(busy.drivers[0].active.ref,'T-4321')
 assert.equal(busy.drivers[0].orders,undefined)
 assert.equal(busy.managers,undefined)
 await call({action:'cancel',teamVersion:tm.version,id,version:busy.drivers[0].version,ref:'T-4321'},403)
 const updated=await owner({...definition,rights:[],id:tm.id,version:tm.version,action:'teamSave'})
 assert.deepEqual((await call({action:'list'})).team.rights,[])
 await owner({action:'teamRevoke',id:tm.id,version:updated.teams.find(t=>t.id===tm.id).version})
 await call({action:'list'},401)
 assert.equal((await owner({action:'list'})).teamAudit[0].action,'teamRevoke')
})

test('Phát qua hai máy chủ, nhận đơn, lưu sau khởi động lại và chốt một phí',async()=>{
  const owner=body=>result(office('/api/dispatch',body))
  const {issued:{id,code}}=await owner({action:'add',name:'Tài xế nhận thử'})
  const me=(action='me',extra={},status=200)=>result(driver('/api/shipper',{action,code,id,...extra}),status)
  const ready=await me('status',{version:1,status:'free'})
  const reply=await owner({action:'offerPost',requestId:crypto.randomUUID(),from:'Khu vực A',to:'Khu vực B',
    senderPhone:'0912000111',receiverPhone:'0987000222',minutes:10,fare:22000,rate:1000,details:'Ghi chú chỉ để thử',teamId:null})
  const offerId=reply.offers[0].id
  assert.ok((await me()).offers.some(o=>o.id===offerId&&!o.details&&!o.senderPhone&&!o.receiverPhone))
  const taken=await me('offerTake',{version:ready.driver.version,offerId})
  assert.equal(taken.currentOffer.details,'Ghi chú chỉ để thử')
  assert.equal(taken.currentOffer.senderPhone,'0912000111')
  assert.equal(taken.currentOffer.receiverPhone,'0987000222')
  handle=await createDemo(options)
  assert.equal((await me()).currentOffer.id,offerId)
  const close={version:taken.driver.version,offerId}
  await me('offerFinish',close)
  await me('offerFinish',close,409)
  const latest=await owner({action:'list'})
  assert.equal(latest.offers.find(o=>o.id===offerId).details,'')
  assert.equal(latest.offers.find(o=>o.id===offerId).senderPhone,'')
  assert.equal(latest.offers.find(o=>o.id===offerId).receiverPhone,'')
  const saved=latest.drivers.find(d=>d.id===id)
  assert.equal(saved.outside.length,1)
  assert.equal(saved.outside[0].rate,1000)
  assert.equal(saved.outside[0].offerFare,22000)
  assert.equal(saved.status,'free')
})

test('Chỉ chủ xem và tải được bản đối chiếu, không xuất mã và ghi chú riêng',async()=>{
 const admin=(body,expected)=>result(office('/api/dispatch',body),expected)
 const {issued:{id,code}}=await admin({action:'add',name:'Kiểm tra báo cáo'})
 await result(driver('/api/shipper',{action:'archiveList',code}),403)
 await result(driver('/api/shipper',{action:'archiveSave',code}),403)
 const state=await admin({action:'archiveList'})
 assert.ok(state.archives.some(s=>s.slot!=='manual'))
 await result(driver('/api/shipper',{action:'status',code,id,version:1,status:'free'}))
 await admin({action:'offerPost',requestId:crypto.randomUUID(),from:'Khu A',to:'Khu B',senderPhone:'0912000111',receiverPhone:'0987000222',minutes:10,fare:26000,rate:2000,details:'Ghi chú riêng kho hàng',teamId:null})
 const listing=await admin({action:'archiveSave'})
 const {slot,at}=listing.archives.find(s=>s.slot==='manual')
 assert.equal(slot,'manual')
 await admin({action:'archiveDownload',slot,at:at-1},409)
 await admin({action:'archiveDownload',slot:'unknown',at},400)
 const {archiveCopy:copy}=await admin({action:'archiveDownload',slot,at})
 assert.ok(copy.drivers.some(d=>d.id===id))
 assert.ok(copy.audit.length)
 assert.equal(copy.at,at)
 for(const text of [code,'Ghi chú riêng kho hàng','0912000111','0987000222','"devices"','"digest"','"details"','"senderPhone"','"receiverPhone"','"alertQueue"'])
   assert(!JSON.stringify(copy).includes(text))
 await result(driver('/api/shipper',{action:'archiveDownload',code,slot,at}),403)
})
