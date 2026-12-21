// Private notification service. Compiled alongside the ledger and Web Crypto.
// Only a validated browser subscription can be a destination. Notification
// contents never contain an offer identifier, route, names, codes or money.
const VAPID_KEY='ryo/dispatch/v1/push-identity.json'
async function getPushIdentity(bucket){
  const saved=await bucket.get(VAPID_KEY)
  if(saved)return saved.json()
  const candidate=await pushCrypto.createVapid()
  const first=await bucket.put(VAPID_KEY,JSON.stringify(candidate),{
    onlyIf:new Headers({'If-None-Match':'*'}),
    httpMetadata:{contentType:'application/json',cacheControl:'private, no-store'}
  })
  if(first)return candidate
  const canonical=await bucket.get(VAPID_KEY)
  if(!canonical)fail(503,'Chưa khởi tạo được dịch vụ thông báo. Vui lòng thử lại.')
  return canonical.json()
}
const sameDevice=(record,sub)=>record.sub.endpoint===sub.endpoint&&record.sub.keys.auth===sub.keys.auth&&
  record.sub.keys.p256dh===sub.keys.p256dh
async function forgetDeadDevices(bucket,dead){
  if(!dead.size)return
  for(let i=0;i<4;i++){
    const ledger=await readLedger(bucket)
    let changed=false
    for(const driver of ledger.drivers){
      if(!driver.devices?.some(record=>dead.has(record.id)))continue
      driver.devices=driver.devices.filter(record=>!dead.has(record.id))
      changed=true
    }
    if(!changed||await saveLedger(bucket,ledger))return
  }
}
async function handleAlertAction(body,bucket){
  const digest=await codeDigest(body?.code)
  const {action}=body
  let sub
  for(let i=0;i<4;i++){
    const ledger=await readLedger(bucket)
    const driver=ledger.drivers.find(d=>d.enabled&&matches(d.digest,digest))
    if(!driver)denyDriver()
    if(action==='key'){
      const {publicKey}=await getPushIdentity(bucket)
      return {publicKey}
    }
    if(!['subscribe','check','unsubscribe','test'].includes(action))
      fail(400,'Thao tác thông báo không hợp lệ.')
    sub??=await pushCrypto.validateSubscription(body.subscription)
    const record=driver.devices?.find(rec=>sameDevice(rec,sub))
    if(action==='check')return {enabled:!!record}
    if(action==='unsubscribe'){
      if(!record)return {enabled:false}
      driver.devices=driver.devices.filter(rec=>rec!==record)
    }else if(action==='subscribe'){
      if(record)return {enabled:true}
      await getPushIdentity(bucket)
      // A single browser may be shared on different shifts. Never continue
      // notifying an endpoint on behalf of a different login.
      for(const d of ledger.drivers)if(d.devices)
        d.devices=d.devices.filter(rec=>rec.sub.endpoint!==sub.endpoint)
      driver.devices=[{id:crypto.randomUUID(),sub},...(driver.devices||[])].slice(0,3)
    }else{
      if(!record)fail(409,'Hãy bật báo nền trên thiết bị này trước khi thử.')
      const now=Date.now()
      if(driver.lastPushTest!==undefined&&now-driver.lastPushTest<30000)
        fail(429,'Vui lòng đợi 30 giây giữa hai lần gửi thử.')
      driver.lastPushTest=now
      if(!await saveLedger(bucket,ledger))continue
      const vapid=await getPushIdentity(bucket)
      const status=await pushCrypto.sendWebPush(sub,vapid,{type:'test',tag:crypto.randomUUID(),expires:now+60000},60)
      if(status===404||status===410)await forgetDeadDevices(bucket,new Set([record.id]))
      return {sent:status>=200&&status<300}
    }
    if(await saveLedger(bucket,ledger))return {enabled:action==='subscribe'}
  }
  conflict()
}

// Conditional writes select a single worker to send each wave. Devices are
// checked again after waiting, even when the reservation ends early.
async function claimAlertWave(bucket,id){
  for(let i=0;i<4;i++){
    const ledger=await readLedger(bucket)
    const o=ledger.offers.find(o=>o.id===id)
    const now=Date.now()
    if(!o?.alertQueue||o.state!=='open'||now>=o.expires||now-o.created>90000)return null
    const until=priorityDeadline(o,now)
    if(o.alertQueue.sent&&until)return {until,devices:[]}
    const skip=new Set(o.alertQueue.sent||[])
    const devices=[]
    for(const d of ledger.drivers){
      if(!availableFor(o,d,ledger,now))continue
      for(const rec of d.devices||[])if(!skip.has(rec.id))devices.push(rec)
    }
    if(until)o.alertQueue={sent:devices.map(rec=>rec.id)}
    else delete o.alertQueue
    if(!await saveLedger(bucket,ledger,now))continue
    return {until,devices,expires:Math.min(o.expires,now+40000)}
  }
  return null
}
async function sendAlertWave(bucket,wave){
  if(!wave.devices.length)return
  const identity=await getPushIdentity(bucket)
  const dead=new Set()
  const payload={type:'offer',tag:crypto.randomUUID(),expires:wave.expires}
  let next=0
  async function sendNext(){
    while(next<wave.devices.length){
      const rec=wave.devices[next++]
      const ttl=Math.floor((wave.expires-Date.now())/1000)
      if(ttl<=0)return
      const status=await pushCrypto.sendWebPush(rec.sub,identity,payload,ttl)
      if(status===404||status===410)dead.add(rec.id)
    }
  }
  await Promise.all(Array.from({length:Math.min(5,wave.devices.length)},sendNext))
  await forgetDeadDevices(bucket,dead)
}
async function processAlerts(bucket,id,canWait){
  const wave=await claimAlertWave(bucket,id)
  if(!wave)return
  const next=async()=>{
    if(!wave.until||!canWait)return
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,wave.until-Date.now()+80)))
    const rest=await claimAlertWave(bucket,id)
    if(rest)await sendAlertWave(bucket,rest)
  }
  await Promise.allSettled([sendAlertWave(bucket,wave),next()])
}
async function scheduleAlerts(data,bucket,ctx){
  const ids=data[pendingAlertIds]
  if(!ids?.length)return
  // A successful post remains successful even if Web Push is unavailable.
  // A later authenticated refresh also picks up any unclaimed second wave.
  const background=typeof ctx?.waitUntil==='function'
  const tasks=Promise.allSettled(ids.map(id=>processAlerts(bucket,id,background)))
  if(background)ctx.waitUntil(tasks)
  else await tasks
}
