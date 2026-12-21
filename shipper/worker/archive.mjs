// Seven rotating snapshots in the private bucket. Run after a committed action.
// No reusable access codes, device subscriptions or delivery notes are exported.
const archiveSlot = n => 'ryo/dispatch/v1/snapshots/'+n+'.json'
const vnIndex = now => Math.floor((now+25200000)/86400000)
function cleanArchive(data,now){
  const view=adminView(data,now)
  const {drivers,managers,teams,teamAudit,offers,shifts=[],audit=[],commissionVersion,outsideRates,pricing}=view
  return {format:'ryo-ledger-report-1',at:now,drivers,managers,teams,teamAudit,shifts,audit,commissionVersion,
    outsideRates,pricing,offers:offers.map(({details,senderPhone,receiverPhone,...rest})=>rest)}
}
async function storeArchive(bucket,now,manual=false){
  const index=manual?'manual':String(vnIndex(now)%7)
  const key=archiveSlot(index)
  const prev=await bucket.get(key),last=prev?await prev.json():null
  if(!manual&&last&&now-last.at<15*60000)return
  const ledger=await readLedger(bucket)
  if(!ledger.etag)return
  const copy=cleanArchive(ledger,now)
  const stored=await bucket.put(key,JSON.stringify(copy),{
    onlyIf:new Headers(prev?{'If-Match':'"'+prev.etag+'"'}:{'If-None-Match':'*'}),
    httpMetadata:{contentType:'application/json',cacheControl:'private, no-store'}
  })
  if(!stored&&manual)conflict()
}
async function archiveRequest(body,bucket,now){
  if(body.action==='archiveSave')await storeArchive(bucket,now,true)
  const ledger=await readLedger(bucket)
  const result=adminView(ledger,now)
  delete result[pendingAlertIds]
  if(body.action==='archiveDownload'){
    if(typeof body.slot!=='string'||!/^([0-6]|manual)$/.test(body.slot))fail(400,'Bản sao không hợp lệ.')
    const saved=await bucket.get(archiveSlot(body.slot))
    const copy=saved&&await saved.json()
    if(!copy||body.at!==copy.at||copy.format!=='ryo-ledger-report-1')conflict()
    result.archiveCopy=copy
    return result
  }
  result.archives=[]
  for(const slot of ['manual','0','1','2','3','4','5','6']){
    const obj=await bucket.get(archiveSlot(slot))
    if(!obj)continue
    const c=await obj.json()
    if(c?.format!=='ryo-ledger-report-1')continue
    result.archives.push({slot,at:c.at,drivers:c.drivers.length,
      orders:c.drivers.reduce((v,d)=>v+d.orders.length,0),trips:c.drivers.reduce((v,d)=>v+d.outside.length,0)})
  }
  result.archives.sort((a,b)=>b.at-a.at)
  return result
}
