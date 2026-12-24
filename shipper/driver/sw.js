// Push-only worker. Never intercept page requests, cache data or handle login
// credentials. Notification text and click targets are constants.
const PWA_BUILD='241224c'
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
async function driverPages(){
  const pages=await self.clients.matchAll({type:'window',includeUncontrolled:true})
  return pages.filter(page=>{
    const url=new URL(page.url)
    return url.origin===self.location.origin&&['/','/index.html'].includes(url.pathname)
  })
}
self.addEventListener('push',event=>{
  let message
  try{message=event.data.json()}catch{return}
  if(!['test','offer'].includes(message?.type)||!Number.isFinite(message.expires)||message.expires<=Date.now())return
  event.waitUntil((async()=>{
    const test=message.type==='test'
    const pages=await driverPages()
    const visible=pages.some(page=>page.visibilityState==='visible')
    if(!test)for(const page of pages)page.postMessage(visible?'ryo-offer':'ryo-background')
    const silent=!test&&visible
    await self.registration.showNotification(test?'Ryo · Thông báo thử':'Ryo · Có đơn mới',{
      body:test?'Thiết bị này nhận được thông báo từ Ryo.':'Dừng xe an toàn rồi mở Ryo để kiểm tra.',
      lang:'vi',icon:'/icon-192.png',silent,
      tag:test?'ryo-test':'ryo-offer',renotify:!silent
    })
  })())
})
self.addEventListener('notificationclick',event=>{
  event.notification.close()
  event.waitUntil((async()=>{
    const pages=await driverPages()
    const page=pages.find(p=>p.visibilityState==='visible')||pages[0]
    if(page){
      page.postMessage('ryo-open')
      try{await page.focus();return}catch{}
    }
    await self.clients.openWindow('/')
  })())
})
