// Notification permissions and Web Audio are opt-in. No credentials or trip
// data go to the service worker. Only the browser and the dispatch service use the push subscription.
(() => {
  'use strict'
  const $=id=>document.getElementById(id)
  if(!$('alertSettings'))return
  const AudioEngine=window.AudioContext||window.webkitAudioContext
  const panel=$('alertSettings'), bell=$('bellToggle'), push=$('pushToggle')
  const isLocal=location.protocol!=='https:'||window.isSecureContext===false||
    !!$('ryo-local-demo')||['127.0.0.1','localhost','[::1]'].includes(location.hostname)
  const apple=/iPad|iPhone|iPod/.test(navigator.userAgent)||(/Macintosh/.test(navigator.userAgent)&&navigator.maxTouchPoints>1)
  const needsInstall=apple&&!navigator.standalone&&!window.matchMedia?.('(display-mode: standalone)').matches
  const canPush=!isLocal&&!needsInstall&&!!(navigator.serviceWorker&&window.PushManager&&window.Notification)
  let current=null, cleanup=Promise.resolve(), suppressUntil=0
  function note(id,text='',warning=false){
    const el=$(id)
    el.hidden=!text
    el.textContent=text
    el.classList.toggle('warn',warning)
  }
  const soundNote=(text,warn)=>note('bellStatus',text,warn)
  const pushNote=(text,warn)=>note('pushStatus',text,warn)
  function paint(s){
    if(s!==current)return
    $('alertSummary').textContent=s.bell?(s.enabled?'Chuông và báo nền':'Đã bật chuông'):(s.enabled?'Đã bật báo nền':'Chưa bật')
    panel.classList.toggle('active',s.bell||s.enabled)
    bell.textContent=s.bell?'Tắt chuông':'Bật chuông'
    bell.setAttribute('aria-pressed',String(s.bell))
    bell.disabled=$('bellTest').disabled=!AudioEngine||s.tuning
    push.textContent=s.working?'Đang kiểm tra…':s.enabled?'Tắt báo nền':'Bật báo nền'
    push.setAttribute('aria-pressed',String(s.enabled))
    push.disabled=!!s.working||!canPush
    $('pushTest').hidden=!s.enabled
    $('pushTest').disabled=!!s.working
  }
  // Oscillators play in the current tab only. A user gesture starts or
  // resumes the audio context, including on mobile browsers.
  async function sound(s,gesture=false){
    if(document.hidden||s!==current||(!gesture&&!s.bell))return
    try{
      if(gesture&&(!s.audio||s.audio.state==='closed'))s.audio=new AudioEngine()
      const audio=s.audio
      if(!audio)return
      if(audio.state!=='running')await audio.resume()
      if(s!==current||document.hidden||(!gesture&&!s.bell))return
      if(audio.state!=='running')throw Error()
      for(const [hz,offset] of [[659.26,0],[987.77,.16]]){
        const start=audio.currentTime+offset
        const tone=audio.createOscillator(),volume=audio.createGain()
        tone.type='sine'
        tone.frequency.setValueAtTime(hz,start)
        volume.gain.setValueAtTime(.0001,start)
        volume.gain.exponentialRampToValueAtTime(.18,start+.018)
        volume.gain.exponentialRampToValueAtTime(.0001,start+.48)
        tone.connect(volume)
        volume.connect(audio.destination)
        tone.start(start);tone.stop(start+.5)
      }
      return true
    }catch{
      if(s===current){
        s.bell=false
        soundNote('Chưa phát được chuông. Hãy kiểm tra âm lượng rồi bấm “Nghe thử”.',true)
        paint(s)
      }
      return false
    }
  }
  async function tune(toggle){
    const s=current
    if(!s||s.tuning)return
    if(toggle&&s.bell){s.bell=false;soundNote('Đã tắt chuông trên trang.');paint(s);return}
    s.tuning=true;paint(s)
    const ok=await sound(s,true)
    if(s!==current)return
    if(ok){
      if(toggle)s.bell=true
      soundNote(toggle?'Đã bật chuông trong thẻ này.':'Đã phát thử. Nếu không nghe thấy, hãy kiểm tra âm lượng đa phương tiện.')
    }
    s.tuning=false;paint(s)
  }
  bell.onclick=()=>tune(true)
  $('bellTest').onclick=()=>tune(false)
  function unavailable(){
    if(isLocal)return 'Bản thử trên máy không gửi thông báo nền. Bạn vẫn có thể dùng chuông trên trang.'
    if(needsInstall)return 'Hãy thêm trang này vào Màn hình chính qua Safari, sau đó mở từ biểu tượng Ryo.'
    if(!canPush)return 'Trình duyệt chưa hỗ trợ báo nền. Thử mở trang bằng Chrome trên Android hoặc xem hướng dẫn bên dưới.'
    if(Notification.permission==='denied')return 'Thiết bị đã chặn thông báo. Hãy cho phép thông báo trong cài đặt trang hoặc ứng dụng rồi thử lại.'
    return ''
  }
  async function api(s,action,subscription){
    const ctrl=new AbortController()
    const timer=setTimeout(()=>ctrl.abort(),12000)
    try{
      const res=await fetch('/api/alerts',{
        method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'same-origin',
        signal:ctrl.signal,keepalive:action==='unsubscribe',
        headers:{'Content-Type':'application/json','X-Ryo-Dispatch':'1'},
        body:JSON.stringify({action,code:s.code,...(s.login?{login:s.login}:{}),...(subscription?{subscription:subscription.toJSON()}:{})})
      })
      if(!res.ok){
        const err=Error()
        err.status=res.status
        throw err
      }
      return await res.json()
    }finally{clearTimeout(timer)}
  }
  function keyBytes(key){
    if(typeof key!=='string')throw Error()
    const value=key.replace(/-/g,'+').replace(/_/g,'/')
    const bytes=Uint8Array.from(atob(value+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0))
    if(bytes.length!==65||bytes[0]!==4)throw Error()
    return bytes
  }
  async function inspect(s){
    if(!canPush||s!==current)return
    if(Notification.permission!=='granted'){
      s.enabled=false
      pushNote(unavailable(),Notification.permission==='denied')
      return
    }
    s.reg=await navigator.serviceWorker.getRegistration('/')
    s.sub=await s.reg?.pushManager.getSubscription()
    const enabled=!!s.sub&&(await api(s,'check',s.sub)).enabled===true
    // A logout can arrive during 'check'. Keep the result for cleanup even
    // when this session has already gone off-screen.
    if(s!==current){s.enabled=enabled;return}
    if(s.enabled&&!enabled)pushNote('Thiết bị chưa được liên kết. Bấm “Bật báo nền” để kết nối lại.',true)
    else if(enabled&&!s.enabled)pushNote('Đã bật báo nền trên thiết bị này.')
    s.enabled=enabled
  }
  async function enable(s){
    const explanation=unavailable()
    if(explanation){pushNote(explanation,true);return}
    // Keep requestPermission directly in the click chain for iOS/Safari.
    const result=Notification.permission==='granted'?'granted':await Notification.requestPermission()
    if(s!==current)return
    if(result!=='granted'){pushNote(unavailable()||'Chưa cho phép thông báo. Bạn có thể bật lại bất cứ lúc nào.',true);return}
    const key=keyBytes((await api(s,'key')).publicKey)
    if(s!==current)return
    await navigator.serviceWorker.register('/sw.js?v=241227c',{scope:'/',updateViaCache:'none'})
    let timeout
    try{
      s.reg=await Promise.race([navigator.serviceWorker.ready,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error()),12000)
      })])
    }finally{clearTimeout(timeout)}
    if(s!==current)return
    const manager=s.reg.pushManager
    let sub=await manager.getSubscription()
    if(s!==current)return
    // A changed VAPID key requires a fresh browser subscription.
    const old=sub?.options?.applicationServerKey
    if(old&&(old.byteLength!==key.length||new Uint8Array(old).some((v,i)=>key[i]!==v))){
      await sub.unsubscribe()
      sub=null
    }
    if(s!==current)return
    s.sub=sub||await manager.subscribe({userVisibleOnly:true,applicationServerKey:key})
    s.enrolling=true
    if(s!==current)return
    const reply=await api(s,'subscribe',s.sub)
    if(reply.enabled!==true)throw Error()
    s.enabled=true;s.enrolling=false
    if(s===current)pushNote('Đã bật báo nền trên thiết bị này. Bấm “Gửi thử” để kiểm tra.')
  }
  async function disable(s){
    if(!s.sub)return
    const sub=s.sub
    const [server,device]=await Promise.allSettled([
      api(s,'unsubscribe',sub),Promise.resolve().then(()=>sub.unsubscribe())
    ])
    const removed=server.status==='fulfilled'&&server.value?.enabled===false
    const stopped=device.status==='fulfilled'&&device.value===true
    if(!removed&&!stopped)throw Error()
    s.enabled=false;s.enrolling=false;s.sub=null
    if(s===current)pushNote(stopped?'Đã tắt báo nền trên thiết bị này.':'Đã tắt báo nền cho tài khoản này.')
    try{
      const items=await s.reg?.getNotifications()
      for(const item of items||[])if(item.tag.startsWith('ryo-'))item.close()
    }catch{}
  }
  async function test(s){
    if(!s.sub||!s.enabled)return
    const result=await api(s,'test',s.sub)
    if(s!==current)return
    if(result.sent)pushNote('Đã gửi yêu cầu thử. Kiểm tra trung tâm thông báo trên thiết bị này.')
    else pushNote('Chưa gửi được thông báo thử. Hãy kiểm tra quyền thông báo và thử bật lại.',true)
  }
  function run(fn){
    const s=current
    if(!s||s.working||!canPush)return
    const task=fn(s)
    s.working=task;paint(s)
    task.catch(err=>{
      if(s!==current)return
      if(fn===test&&err?.status===409){
        s.enabled=false
        pushNote('Liên kết thiết bị đã thay đổi. Hãy bật báo nền lại trước khi gửi thử.',true)
        return
      }
      const explanation=unavailable()
      const message=err?.status===429?'Hãy đợi 30 giây trước khi gửi thử lại.':
        err?.status===401?'Mã truy cập đã thay đổi. Hãy đăng nhập lại.':
        err?.status===503?'Chưa kết nối được dịch vụ báo nền. Hãy dùng chuông trên trang và thử lại sau.':
        fn===disable?'Chưa tắt được báo nền. Hãy chặn thông báo trong cài đặt trang trên thiết bị.':
        'Chưa xác nhận được báo nền. Hãy kiểm tra mạng và quyền thông báo rồi thử lại.'
      pushNote(explanation||message,true)
    }).finally(()=>{s.working=null;paint(s)})
  }
  push.onclick=()=>run(current?.enabled?disable:enable)
  $('pushTest').onclick=()=>run(test)
  panel.addEventListener('toggle',()=>{if(panel.open&&current&&canPush)run(inspect)})
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden&&current&&canPush)run(inspect)
  })
  if(canPush)navigator.serviceWorker.addEventListener('message',event=>{
    if(!current||event.origin!==location.origin)return
    if(event.data==='ryo-background'||event.data==='ryo-open')suppressUntil=Date.now()+10000
    if(event.data==='ryo-offer'||event.data==='ryo-open')current.refresh()
  })
  function begin(code,refresh,login=''){
    const s={code,login,refresh,bell:false,tuning:false,working:null,enabled:false}
    current=s;suppressUntil=0
    panel.hidden=false
    soundNote(AudioEngine?'':'Trình duyệt chưa hỗ trợ chuông trên trang.',!AudioEngine)
    pushNote(unavailable(),canPush&&Notification.permission==='denied')
    paint(s)
    if(canPush&&Notification.permission==='granted'){
      cleanup.then(()=>{if(s===current)run(inspect)})
    }
  }
  function end(){
    const s=current
    current=null
    panel.hidden=true;panel.open=false
    if(!s)return
    try{s.audio?.close().catch(()=>{})}catch{}
    cleanup=Promise.allSettled([cleanup,s.working]).then(async()=>{
      if(s.sub&&(s.enabled||s.enrolling))await disable(s)
    }).catch(()=>{
      if(!current){
        $('notice').textContent='Đã đăng xuất. Chưa xác nhận tắt báo nền. Nếu dùng máy chung, hãy chặn thông báo trong cài đặt trang.'
        $('notice').hidden=false
        $('notice').dataset.ok='false'
      }
    })
  }
  function arrived(){
    if(!current||document.hidden)return
    if(suppressUntil>Date.now()){suppressUntil=0;return}
    try{navigator.vibrate?.(90)}catch{}
    if(current.bell)sound(current)
  }
  window.ryoAlerts=Object.freeze({begin,end,arrived})
})()
