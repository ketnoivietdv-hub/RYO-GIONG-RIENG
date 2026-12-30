(() => {
  'use strict'
  const $=id=>document.getElementById(id)
  const safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const norm=s=>s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d')
  const key='ryo-manager-session'
  const validLogin=value=>{
    const n=String(value||'').normalize('NFC').replace(/ +/g,' ').trim()
    return n&&n.length<=48?n:''
  }
  const validSecret=value=>{
    if(typeof value!=='string')return ''
    const raw=value.trim()
    const code=raw.toUpperCase().replace(/[\s-]/g,'')
    if(code.length===26&&/^[A-HJ-NP-Z2-9]+$/.test(code))return code
    return /^[\x21-\x7e]{8,80}$/.test(raw)?raw:''
  }
  const modes={all:'Tất cả',free:'Rảnh',outside:'Đơn ngoài',ryo:'Giao Ryo',break:'Nghỉ ngắn',off:'Ngoài ca'}
  const options={free:'Rảnh',outside:'Đi đơn ngoài',break:'Nghỉ ngắn',off:'Kết thúc ca'}
  const names={assign:'Giao đơn Ryo',status:'Đổi trạng thái',done:'Hoàn tất',cancel:'Hủy đơn',broadcast:'Tạo đơn ngoài',shift:'Sắp ca',crew:'Shipper'}
  const time=(ms,day=false)=>new Date(ms).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hour12:false,...(day?{day:'2-digit',month:'2-digit'}:{})})
  const prettyPhone=v=>{
    const d=String(v||'').replace(/\D/g,'')
    return d==='0944896959'||d==='84944896959'?'0944.89.69.59':String(v||'').replace(/^(\d{4})(\d{3})(\d{3})$/,'$1 $2 $3')
  }
  const parsePhone=s=>{
    const value=String(s||'').trim()
    if(!value||value.length>24||/[^\d .()+-]/.test(value))return ''
    const digits=value.replace(/[ .()-]/g,'').replace(/^\+84/,'0').replace(/^84(?=\d{8,})/,'0')
    return /^\d{8,15}$/.test(digits)?digits:''
  }
  const clipArea=s=>{
    const text=String(s||'').replace(/https?:\/\/\S+/gi,' ').replace(/\s+/g,' ').trim()
    if(!text)return ''
    const cut=text.length>70?text.slice(0,70).trim():text
    return cut.replace(/\D/g,'').length>7?cut.replace(/\d{6,}/g,' ').replace(/\s+/g,' ').trim():cut
  }
  const clipGoods=s=>{
    const text=String(s||'').replace(/https?:\/\/\S+/gi,' ').replace(/\s+/g,' ').trim()
    if(!text)return ''
    const cut=text.length>200?text.slice(0,200).trim():text
    return cut.replace(/\D/g,'').length>7?cut.replace(/\d{8,}/g,' ').replace(/\s+/g,' ').trim():cut
  }
  function parseInbound(raw){
    const text=String(raw||'').normalize('NFC').replace(/\r/g,'')
    if(!text.trim())return {error:'Dán tin khách từ Fanpage hoặc Zalo.'}
    const phones=[]
    const phoneRe=/(?:\+?84|0)(?:\d[\d .()-]*){7,14}/g
    const withoutPhones=text.replace(phoneRe,match=>{
      const p=parsePhone(match)
      if(p&&!phones.includes(p))phones.push(p)
      return '\n'
    })
    const lines=withoutPhones.split(/\n+/).map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean)
    let from='',to='',contents=''
    const rest=[]
    for(const line of lines){
      const take=/^(?:lấy|đón|đi lấy|đi đón)\s*[:\-–]?\s*(.+)$/i.exec(line)
      const drop=/^(?:giao|trả|đi giao)\s*[:\-–]?\s*(.+)$/i.exec(line)
      const buy=/^(?:mua|cần mua|hàng|nội dung)\s*[:\-–]?\s*(.+)$/i.exec(line)
      if(take&&!from)from=clipArea(take[1])
      else if(drop&&!to)to=clipArea(drop[1])
      else if(buy&&!contents)contents=clipGoods(buy[1])
      else rest.push(line)
    }
    if(!from||!to){
      const pair=/(?:lấy|đón)\s+(.+?)\s+(?:giao|trả)\s+(.+)/i.exec(withoutPhones.replace(/\n+/g,' '))
      if(pair){
        if(!from)from=clipArea(pair[1])
        if(!to)to=clipArea(pair[2])
      }
    }
    if(!contents)contents=clipGoods(rest.filter(s=>!/^(fanpage|facebook|zalo|messenger)\b/i.test(s)).join(' '))
    return {from,to,contents,senderPhone:phones[0]||'',receiverPhone:phones[1]||phones[0]||''}
  }
  const storage=(login,secret)=>{
    try{
      if(secret){localStorage.setItem(key,JSON.stringify({login:login||'',secret}));sessionStorage.removeItem(key)}
      else{localStorage.removeItem(key);sessionStorage.removeItem(key)}
    }catch{}
  }
  const recalled=()=>{
    try{
      const raw=localStorage.getItem(key)||sessionStorage.getItem(key)||''
      if(!raw)return {login:'',secret:''}
      try{
        const o=JSON.parse(raw)
        if(o&&typeof o.secret==='string')return {login:validLogin(o.login||''),secret:validSecret(o.secret)}
      }catch{}
      return {login:'',secret:validSecret(raw)}
    }catch{return {login:'',secret:''}}
  }
  let data=null,secret='',loginName='',filter='all',request=null,edit=null,blocked=false,timer
  function notice(message='',ok=false){
    clearTimeout(timer)
    $('notice').textContent=message
    $('notice').hidden=!message
    $('notice').dataset.ok=String(ok)
    if(ok)timer=setTimeout(()=>notice(),4300)
  }
  function close(){
    if($('review').open)$('review').close()
    edit=null
    for(const k of ['reviewBody','warning','reviewTitle'])$(k).textContent=''
    $('ref').value='';$('tripCount').value='';$('status').replaceChildren()
  }
  function reset(message=''){
    request?.abort();request=null
    storage('');secret='';loginName='';data=null;filter='all';blocked=false
    close();closeOffer();clearOffers();closeHandoff();closeShift();closeCrew()
    $('sortDrivers').value='status'
    renderCommission()
    $('shiftSchedule').hidden=$('longTrips').hidden=$('crewAdd').hidden=$('shiftNew').hidden=true
    $('longTrips').setAttribute('aria-pressed','false')
    for(const id of ['longMessage','longLabel','shiftTitle','shiftRows','teamMix','teamCompleted','barCaption','statusCols'])$(id).replaceChildren()
    $('board').hidden=$('logout').hidden=true;$('login').hidden=false
    $('shell').classList.remove('active')
    $('code').value=$('who').value=$('search').value=''
    for(const id of ['drivers','teamName','rights','filters','outsideTotal','ryoTotal','working','freeTotal','busyTotal','awayTotal','synced','result'])$(id).replaceChildren()
    notice(message);lock()
  }
  const can=action=>data.team.rights.includes(action)
  const available=d=>d.offerRef?[]:(d.active?.ref?['done','cancel']:d.status==='free'?['assign','status']:['status']).filter(can)
  const targets=d=>d.status==='off'?['free']:Object.keys(options).filter(s=>s!==d.status)
  const duration=ms=>{
    const m=Math.max(0,Math.floor((data.now-ms)/60000))
    return m<1?'Vừa xong':(m>=60?Math.floor(m/60)+' giờ ':'')+m%60+' phút'
  }
  // Compare elapsed time against the server's clock, never the device's.
  const delayed=d=>d.status==='outside'&&Number.isFinite(d.since)&&data.now-d.since>=45*60000
  const completed=d=>d.today+d.outsideToday
  const day=ms=>new Date(ms).toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'})
  const stateOrder=Object.keys(modes).slice(1)
  const workload=(drivers)=>drivers.reduce((s,d)=>{
    s[d.status]++
    s.delayed+=Number(delayed(d))
    s.ryoDone+=d.today
    s.outsideDone+=d.outsideToday
    s.highest=Math.max(s.highest,completed(d))
    return s
  },{free:0,outside:0,ryo:0,break:0,off:0,ryoDone:0,outsideDone:0,highest:0,delayed:0})
  const bar=(outside,ryo,total)=>{
    const width=n=>total?Math.max(0,Math.min(100,n/total*100)):0
    return '<span class="mix-outer" style="width:'+width(outside)+'%"></span><span class="mix-ryo" style="width:'+width(ryo)+'%"></span>'
  }
  function closeHandoff(){
    if($('handoffDialog').open)$('handoffDialog').close()
    $('handoffText').value=$('handoffTeam').textContent=$('handoffHint').textContent=''
  }
  function updateHandoff(){
    const {drivers,now}=data
    const stats=workload(drivers)
    const text=[
      'Ryo Giồng Riềng · Bàn giao ca',
      day(now)+' · '+time(now)+' (giờ Việt Nam)',
      '',
      'Đã giao hôm nay: '+(stats.ryoDone+stats.outsideDone)+' đơn',
      'Ryo '+stats.ryoDone+' · Đơn ngoài '+stats.outsideDone,
      '',
      'Trong ca: '+(drivers.length-stats.off)+'/'+drivers.length+' tài xế',
      'Rảnh '+stats.free+' · Nghỉ ngắn '+stats.break,
      'Đang giao Ryo '+stats.ryo+' · Đi đơn ngoài '+stats.outside,
      'Đi đơn ngoài từ 45 phút: '+stats.delayed+' tài xế'
    ].join('\n')
    $('handoffTeam').textContent=data.team.name
    if($('handoffText').value!==text){
      $('handoffText').value=text
      $('handoffHint').textContent='Chỉ sao chép số liệu của cả nhóm, không kèm tên tài xế, mã đơn hay thông tin khách.'
    }
  }
  $('handoff').onclick=()=>{
    if(!data||request||blocked)return
    if(!$('handoffDialog').showModal)return notice('Mở trang bằng Chrome hoặc Safari phiên bản mới để xem bàn giao.')
    updateHandoff()
    $('handoffDialog').showModal()
  }
  $('handoffCopy').onclick=async()=>{
    if(!data||blocked||!$('handoffDialog').open)return
    const text=$('handoffText').value
    try{
      await navigator.clipboard.writeText(text)
      if($('handoffText').value===text)$('handoffHint').textContent='Đã sao chép. Bạn có thể dán vào tin nhắn bàn giao.'
    }catch{
      if($('handoffText').value!==text)return
      $('handoffText').focus()
      $('handoffText').select()
      $('handoffHint').textContent='Hãy chọn Sao chép trên thiết bị để lấy nội dung đã bôi đen.'
    }
  }
  $('handoffClose').onclick=closeHandoff
  $('handoffDialog').oncancel=closeHandoff
  function schedule(){
    const {now,drivers}=data
    const members=new Map(drivers.map(d=>[d.id,d]))
    const shifts=(Array.isArray(data.shifts)?data.shifts:[]).filter(s=>
      members.has(s.driverId)&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>now&&s.end>s.start
    ).sort((a,b)=>a.start-b.start)
    const manage=can('shift')
    $('shiftSchedule').hidden=!manage&&!shifts.length
    $('shiftNew').hidden=!manage
    if($('shiftSchedule').hidden)return
    const pending=shifts.filter(s=>s.state==='pending').length
    const active=shifts.filter(s=>s.state==='approved'&&s.start<=now)
    const upcoming=shifts.filter(s=>s.state==='approved'&&s.start>now).length
    $('shiftTitle').textContent='Lịch ca nhóm'
    $('shiftStats').textContent=pending+' chờ duyệt · '+active.length+' đang ca · '+upcoming+' sắp tới'
    const stamp=(ms)=>time(ms,day(ms)!==day(now))
    const html=shifts.map(s=>{
      const d=members.get(s.driverId)
      const current=s.state==='approved'&&s.start<=now,late=current&&d.status==='off'
      const waiting=s.state==='pending'
      const label=waiting?'Chờ duyệt':current?(late?'Chưa vào ca':'Trong ca'):'Sắp tới'
      const buttons=manage?(waiting?
        '<button type="button" data-shift="shiftApprove" class="action main">Duyệt</button><button type="button" data-shift="shiftReject" class="action">Từ chối</button>':
        (s.state==='approved'&&s.start>now?'<button type="button" data-shift="shiftCancel" class="action end">Hủy ca</button>':'')):''
      return '<div data-shift-id="'+safe(s.id)+'" data-driver="'+safe(d.id)+'"><div><strong>'+safe(s.name||d.name)+'</strong><small>'+(s.name?safe(d.name)+' · ':'')+stamp(s.start)+' – '+stamp(s.end)+(waiting?' · Shipper đăng ký':s.by==='team'?' · Quản lý xếp':'')+'</small></div>'+
        '<span class="badge '+(late||waiting?'outside':current?'free':'')+'">'+label+'</span>'+
        (buttons?'<div class="shift-actions">'+buttons+'</div>':'')+'</div>'
    }).join('')||(manage?'<p class="empty">Chưa có ca. Chọn Xếp ca để sắp lịch cho nhóm.</p>':'')
    if($('shiftRows').innerHTML!==html)$('shiftRows').innerHTML=html
  }
  function card(d,highest){
    const locked=d.enabled===false
    const ref=d.active?.ref,actions=locked?[]:available(d)
    const crew=can('crew')?(locked?[['enable','Mở khóa'],['remove','Xóa']]:[['disable','Khóa'],['remove','Xóa']]):[]
    const initials=d.name.trim().split(/\s+/).slice(-2).map(s=>s[0]).join('').toUpperCase()
    const buttons=actions.map(a=>'<button type="button" data-action="'+a+'" class="action '+(a==='cancel'?'end':a==='status'?'':'main')+'">'+names[a]+'</button>').join('')+
      crew.map(([a,label])=>'<button type="button" data-crew="'+a+'" class="action '+(a==='enable'?'main':'end')+'">'+label+'</button>').join('')
    const warning=delayed(d)
    return '<article class="card'+(warning?' overdue':'')+(locked?' locked':'')+'" data-id="'+safe(d.id)+'" data-version="'+safe(d.version)+'"><div class="person"><div><span aria-hidden="true" class="avatar">'+safe(initials)+'</span><h3>'+safe(d.name)+'</h3></div><span class="badge '+(locked?'':'')+safe(locked?'off':d.status)+'">'+(locked?'Đã khóa':modes[d.status])+'</span></div>'+
      '<small class="elapsed">'+(warning?'<svg aria-hidden="true"><use href="#clock-icon"/></svg>Kiểm tra · ':'')+(d.since?duration(d.since)+' · Từ '+time(d.since,true):'Chưa có thời điểm bắt đầu')+'</small>'+
      (ref?'<p class="order">Mã đơn <b>'+safe(ref)+'</b></p>':'')+
      (d.offerRef?'<div class="order">Đơn ngoài <b>'+safe(d.offerRef)+'</b><small>Tài xế hoặc chủ văn phòng có thể kết thúc đơn.</small></div>':'')+
      '<div class="stat"><span><b>'+safe(completed(d))+'</b> đã giao</span><span class="outside-stat"><b>'+safe(d.outsideToday)+'</b> ngoài</span><span class="ryo-stat"><b>'+safe(d.today)+'</b> Ryo</span></div>'+
      '<div class="mix" aria-hidden="true">'+bar(d.outsideToday,d.today,highest)+'</div>'+
      (buttons?'<div class="actions">'+buttons+'</div>':'')+'</article>'
  }
  function rows(){
    if(!data)return
    const query=norm($('search').value)
    const list=data.drivers.filter(d=>(filter==='all'||filter===d.status||filter==='long'&&delayed(d))&&norm(d.name+' '+(d.active?.ref||d.offerRef||'')).includes(query))
    const compare={
      status:(a,b)=>stateOrder.indexOf(a.status)-stateOrder.indexOf(b.status)||completed(a)-completed(b),
      fewest:(a,b)=>completed(a)-completed(b),
      most:(a,b)=>completed(b)-completed(a),
      longest:(a,b)=>(a.since||Infinity)-(b.since||Infinity),
      name:()=>0
    }[$('sortDrivers').value]
    list.sort((a,b)=>compare(a,b)||a.name.localeCompare(b.name,'vi'))
    const stats=workload(data.drivers)
    const showLong=filter==='long'
    $('longTrips').hidden=!stats.delayed&&!showLong
    $('longTrips').setAttribute('aria-pressed',String(showLong))
    $('longMessage').textContent=stats.delayed+' tài xế đi đơn ngoài từ 45 phút'
    $('longLabel').textContent=showLong?'Bỏ lọc':'Xem ngay'
    $('result').textContent=(showLong?'Cần kiểm tra':'Tài xế')+' ('+list.length+')'
    $('barCaption').textContent=stats.highest?'Mốc so sánh hôm nay · '+stats.highest+' đơn cao nhất nhóm':'Hôm nay chưa có đơn hoàn tất.'
    const html=list.map(d=>card(d,stats.highest)).join('')||'<p class="card empty">'+(data.drivers.length?'Không tìm thấy tài xế phù hợp. Hãy đổi bộ lọc hoặc từ khóa.':'Nhóm chưa có tài xế.')+'</p>'
    if($('drivers').innerHTML!==html)$('drivers').innerHTML=html
    lock()
  }
  function renderCommission(sums){
    const panel=$('teamCommission'), totals=$('commissionTotals')
    const row=(label,key)=>'<div><span>'+label+'</span><b>'+sums[key].toLocaleString('vi-VN')+' ₫</b></div>'
    const available=sums && ['today','month','ryoDue','confirmedDue','managerDue'].every(k=>Number.isSafeInteger(sums[k])&&sums[k]>=0)
    panel.hidden=!available
    if(!available){panel.open=false;totals.replaceChildren();return}
    const html='<h3>Hoa hồng đủ điều kiện</h3>'+row('Hôm nay','today')+row('Tháng này','month')+
      '<h3>Chưa đối soát · tất cả các kỳ</h3>'+row('Ryo trả sau khi thu phí','ryoDue')+
      row('Ryo trả khi xác nhận phí','confirmedDue')+row('Tôi còn nộp Ryo sau khi giữ hoa hồng','managerDue')
    if(totals.innerHTML!==html)totals.innerHTML=html
  }
  function draw(){
    const {drivers,team,now}=data
    $('login').hidden=true;$('board').hidden=$('logout').hidden=false
    $('shell').classList.add('active')
    $('teamName').textContent=team.name
    $('rights').textContent=Object.keys(names).filter(can).map(a=>names[a]).join(' · ')||'Chỉ xem'
    $('crewAdd').hidden=!can('crew')
    const live=drivers.filter(d=>d.enabled!==false)
    const stats=workload(live)
    const total=stats.outsideDone+stats.ryoDone
    const on=live.filter(d=>d.status!=='off')
    const free=on.filter(d=>d.status==='free')
    const busy=on.filter(d=>d.status==='ryo')
    const away=on.filter(d=>d.status==='outside')
    const rest=on.filter(d=>d.status==='break')
    $('working').textContent=on.length+' / '+live.length
    $('freeTotal').textContent=String(free.length)
    $('busyTotal').textContent=String(busy.length)
    $('awayTotal').textContent=String(away.length)
    $('outsideTotal').textContent=stats.outsideDone
    $('ryoTotal').textContent=stats.ryoDone
    $('teamMix').innerHTML=bar(stats.outsideDone,stats.ryoDone,total)
    $('teamCompleted').textContent='Đã giao '+total+' đơn hôm nay · '+stats.free+' tài xế rảnh'
    const pills=list=>list.length?list.map(d=>'<button type="button" class="status-pill" data-focus-driver="'+safe(d.id)+'">'+safe(d.name)+'</button>').join(''):'<span class="status-none">Không ai</span>'
    const col=(title,count,list,tone,key)=>'<div class="status-col '+tone+'"><button type="button" class="status-head" data-filter="'+key+'"><span>'+safe(title)+'</span><b>'+count+'</b></button><div class="status-pills">'+pills(list)+'</div></div>'
    const statusHtml=col('Rảnh',free.length,free,'green','free')+col('Bận · đơn Ryo',busy.length,busy,'blue','ryo')+col('Đi đơn ngoài',away.length,away,'orange','outside')+col('Nghỉ',rest.length,rest,'','break')
    if($('statusCols').innerHTML!==statusHtml)$('statusCols').innerHTML=statusHtml
    schedule()
    renderCommission(data.commission)
    if($('handoffDialog').open)updateHandoff()
    $('synced').textContent='Cập nhật '+time(now)+' · giờ VN'
    $('guideStatus').hidden=!can('status')
    $('guideAssign').hidden=!can('assign')
    $('guideActive').hidden=!can('done')&&!can('cancel')
    $('guideShift').hidden=!can('shift')
    $('guideCrew').hidden=!can('crew')
    $('filters').innerHTML=Object.keys(modes).map(s=>'<button type="button" data-filter="'+s+'" aria-pressed="'+(s===filter)+'">'+modes[s]+'<b>'+drivers.filter(d=>s==='all'||d.status===s).length+'</b></button>').join('')
    drawOffers()
    rows()
  }
  function validCount(){
    const v=$('tripCount').value
    return /^\d{1,2}$/.test(v)&&Number(v)<=30
  }
  function lock(){
    const busy=!!request
    for(const id of ['who','code','enter','paste','refresh'])$(id).disabled=busy
    $('enter').textContent=busy?'Đang kiểm tra…':'Đăng nhập'
    $('handoff').disabled=busy||blocked||!data
    for(const b of $('drivers').querySelectorAll('button'))b.disabled=busy||blocked
    for(const b of $('offerLive').querySelectorAll('button'))b.disabled=busy||blocked
    for(const b of $('shiftRows').querySelectorAll('button'))b.disabled=busy||blocked
    $('offerNew').disabled=busy||blocked||!data||!can('broadcast')||!freeCount()
    $('shiftNew').disabled=busy||blocked||!data||!can('shift')||!data.drivers.some(d=>d.enabled!==false)
    $('crewAdd').disabled=busy||blocked||!data||!can('crew')
    $('shiftConfirm').disabled=busy||blocked||!$('shiftDialog').open||!$('shiftError').hidden
    $('crewConfirm').disabled=busy||blocked||$('crewConfirm').hidden
    $('crewCopy').disabled=busy||blocked
    $('offerReview').disabled=busy||blocked||$('offerReview').hidden
    $('offerConfirm').disabled=busy||blocked||$('offerConfirm').hidden
    $('confirm').disabled=busy||blocked||(!$('trip').hidden&&!validCount())
  }
  function current(){
    const d=data?.drivers.find(d=>d.id===edit?.id)
    return edit&&d&&edit.teamVersion===data.team.version&&d.version===edit.version&&d.status===edit.from&&d.active?.ref===edit.ref&&available(d).includes(edit.action)
  }
  function trip(){
    const v=Number($('tripCount').value),ok=validCount()
    $('minus').disabled=ok&&v===0;$('plus').disabled=ok&&v===30
    $('tripHint').classList.toggle('warning-text',!ok||!v)
    $('tripHint').textContent=!ok?'Nhập số đơn vừa giao trong chuyến này (0 nếu hủy).':!v?'Chuyến sẽ được ghi nhận là đã hủy, không cộng đơn hoàn tất.':'Ghi '+v+' đơn của chuyến vừa xong, không phải cả ngày.'
    $('confirm').textContent=ok&&!v?'Xác nhận hủy':ok?'Ghi '+v+' đơn':'Nhập số đơn'
    lock()
  }
  function open(d,action){
    if(request||blocked||!d||!available(d).includes(action))return
    if(!$('review').showModal)return notice('Vui lòng mở bằng Chrome hoặc Safari phiên bản mới để tiếp tục.')
    edit={id:d.id,version:d.version,teamVersion:data.team.version,action,from:d.status,ref:d.active?.ref}
    $('reviewTitle').textContent=names[action]+' · '+d.name
    $('reviewBody').textContent=({status:'Hiện tại · '+modes[d.status],assign:'Kiểm tra tên tài xế và mã trước khi giao đơn.',done:'Xác nhận đã giao xong đơn '+edit.ref+'?',cancel:'Hủy đơn '+edit.ref+'? Đơn này sẽ không tính vào số đơn đã hoàn tất.'})[action]
    $('assignment').hidden=$('ref').disabled=action!=='assign'
    $('ref').required=action==='assign'
    $('switch').hidden=$('status').disabled=action!=='status'
    if(action==='status')$('status').innerHTML=targets(d).map(s=>'<option value="'+s+'">'+options[s]+'</option>').join('')
    $('trip').hidden=$('tripCount').disabled=action!=='status'||d.status!=='outside'
    $('warning').hidden=true
    $('confirm').className='action '+(action==='cancel'?'end':'main')
    $('confirm').textContent=action==='status'?'Xác nhận':names[action]
    if(!$('trip').hidden){$('tripCount').value='';trip()}
    lock();$('review').showModal()
  }
  // Each broadcast is scoped by the server to this manager's current team.
  // Private notes are never copied to the announcement or rendered on the board.
  const offerSuccess={offerPost:'Đã tạo đơn cho nhóm. Bạn có thể sao chép lời mời để gửi qua Zalo.',offerEdit:'Đã lưu thay đổi đơn.',offerDelete:'Đã xóa đơn khỏi danh sách.',offerWithdraw:'Đã thu hồi đơn.',offerFinish:'Đã cộng một đơn ngoài cho tài xế.',offerCancel:'Đã hủy đơn, không tính phí.',
    offerAssign:'Đã giao đơn cho shipper đã chọn. Đơn đang hiện trên trang chấm công.',
    shiftCreate:'Đã xếp ca cho shipper.',shiftApprove:'Đã duyệt ca đăng ký.',shiftReject:'Đã từ chối đăng ký ca.',shiftCancel:'Đã hủy ca.',
    add:'Đã thêm shipper vào nhóm.',disable:'Đã khóa shipper.',enable:'Đã mở khóa. Gửi mật khẩu cho đúng người.',remove:'Đã xóa shipper khỏi nhóm.'}
  const dayMs=86400000,minuteMs=60000
  const vnStamp=ms=>new Date(ms).toLocaleString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}).replace(' ','T')
  const vnDay=ms=>vnStamp(ms).slice(0,10)
  let shiftEdit=null,crewEdit=null
  function closeShift(){
    shiftEdit=null
    if($('shiftDialog').open)$('shiftDialog').close()
    $('shiftError').hidden=true
    $('shiftPreview').replaceChildren()
    $('shiftForm').reset()
  }
  function closeCrew(){
    crewEdit=null
    if($('crewDialog').open)$('crewDialog').close()
    $('crewError').hidden=true
    $('crewBody').textContent=''
    $('crewName').value=$('crewUsername').value=$('crewPassword').value=$('crewCode').value=''
    $('crewAddFields').hidden=$('crewSecret').hidden=$('crewCopy').hidden=true
    $('crewConfirm').hidden=false
  }
  function liveDrivers(){
    return (data?.drivers||[]).filter(d=>d.enabled!==false)
  }
  function readShift(){
    const d=liveDrivers().find(x=>x.id===$('shiftDriver').value)
    if(!d)throw Error('Hãy chọn shipper đang hoạt động.')
    const name=$('shiftName').value.trim().normalize('NFC').replace(/ +/g,' ')
    if(!name||name.length>40)throw Error('Nhập tên ca, tối đa 40 ký tự. Ví dụ Ca sáng, Ca tối.')
    const dt=$('shiftDate').value,from=$('shiftStart').value,to=$('shiftEnd').value
    if(!dt||!from||!to||from===to)throw Error('Điền ngày, giờ vào và giờ ra khác nhau.')
    const start=Date.parse(dt+'T'+from+'+07:00')
    const end=Date.parse(dt+'T'+to+'+07:00')+(to<from?dayMs:0)
    if(!Number.isFinite(start)||!Number.isFinite(end)||start<=data.now||start>data.now+90*dayMs)
      throw Error('Chọn giờ bắt đầu trong tương lai, tối đa 90 ngày tới.')
    if(end-start<30*minuteMs||end-start>16*3600000)throw Error('Thời lượng ca từ 30 phút đến 16 giờ.')
    const clash=(data.shifts||[]).find(s=>s.driverId===d.id&&(s.state==='approved'||s.state==='pending')&&s.start<end&&s.end>start)
    if(clash)throw Error('Trùng ca '+time(clash.start,true)+' – '+time(clash.end,true)+'.')
    return {action:'shiftCreate',id:d.id,version:d.version,teamVersion:data.team.version,name,start,end}
  }
  function previewShift(){
    if(!data||!shiftEdit)return
    try{
      const {start,end,name}=readShift()
      const overnight=vnDay(start)!==vnDay(end)
      $('shiftPreview').textContent=name+' · '+(overnight?'Qua ngày · ':'')+time(start,true)+' – '+time(end,true)
      $('shiftError').hidden=true
      $('shiftConfirm').disabled=false
    }catch(err){
      $('shiftPreview').textContent=''
      $('shiftError').textContent=err.message
      $('shiftError').hidden=false
      $('shiftConfirm').disabled=true
    }
    lock()
  }
  function openShift(){
    if(request||blocked||!data||!can('shift')||!liveDrivers().length)return
    if(!$('shiftDialog').showModal)return notice('Vui lòng mở bằng Chrome hoặc Safari phiên bản mới để tiếp tục.')
    shiftEdit={teamVersion:data.team.version}
    const people=liveDrivers()
    $('shiftDriver').innerHTML=people.map(d=>'<option value="'+safe(d.id)+'">'+safe(d.name)+'</option>').join('')
    const tomorrow=vnDay(data.now+dayMs)
    $('shiftDate').min=vnDay(data.now)
    $('shiftDate').max=vnDay(data.now+90*dayMs)
    $('shiftDate').value=tomorrow
    $('shiftName').value='Ca sáng'
    $('shiftStart').value='06:00'
    $('shiftEnd').value='14:00'
    $('shiftError').hidden=true
    $('shiftDialog').showModal()
    previewShift()
  }
  function openCrew(action,d){
    if(request||blocked||!data||!can('crew'))return
    if(action!=='add'&&!d)return
    if(!$('crewDialog').showModal)return notice('Vui lòng mở bằng Chrome hoặc Safari phiên bản mới để tiếp tục.')
    crewEdit=action==='add'?{action:'add',teamVersion:data.team.version}:{action,id:d.id,version:d.version,teamVersion:data.team.version,name:d.name}
    const titles={add:'Thêm shipper',disable:'Khóa '+d?.name,enable:'Mở khóa '+d?.name,remove:'Xóa '+d?.name+' khỏi nhóm'}
    $('crewTitle').textContent=titles[action]
    $('crewBody').textContent=({
      add:'Nhập tên hiển thị, tên đăng nhập ngắn và mật khẩu. Shipper gõ tên đăng nhập, không gõ họ tên.',
      disable:'Shipper sẽ mất quyền đăng nhập. Lịch sử đơn vẫn được giữ ở văn phòng.',
      enable:'Đặt mật khẩu mới. Gửi riêng cho đúng người.',
      remove:'Khóa tài khoản nếu đang mở, gỡ khỏi nhóm này. Sổ văn phòng vẫn giữ lịch sử. Không xóa được nếu còn COD hoặc phí ngoài chưa đối soát.'
    })[action]
    $('crewAddFields').hidden=action!=='add'&&action!=='enable'
    $('crewNameWrap').hidden=action!=='add'
    $('crewName').required=action==='add'
    $('crewName').disabled=action!=='add'
    $('crewPassword').required=action==='add'||action==='enable'
    $('crewPassword').disabled=action!=='add'&&action!=='enable'
    $('crewSecret').hidden=$('crewCopy').hidden=true
    $('crewConfirm').hidden=false
    $('crewConfirm').textContent=action==='add'?'Thêm shipper':action==='enable'?'Mở khóa':action==='disable'?'Khóa shipper':'Xóa khỏi nhóm'
    $('crewConfirm').className='action '+(action==='remove'||action==='disable'?'end':'main')
    $('crewError').hidden=true
    $('crewDialog').showModal()
    if(action==='add')$('crewName').focus()
    else if(action==='enable')$('crewPassword').focus()
  }
  function showIssued(issued){
    if(!issued?.code)return
    crewEdit={action:'issued'}
    $('crewTitle').textContent='Mật khẩu của '+(issued.name||'shipper')
    $('crewBody').textContent='Gửi tên đăng nhập và mật khẩu riêng cho đúng người. Không đăng vào nhóm Zalo.'
    $('crewAddFields').hidden=true
    $('crewSecret').hidden=false
    $('crewCode').value=issued.code
    $('crewCopy').hidden=false
    $('crewConfirm').hidden=true
    $('crewError').hidden=true
    if(!$('crewDialog').open)$('crewDialog').showModal()
    $('crewCode').focus()
    $('crewCode').select()
  }
  const states={open:'Đang chờ nhận',taken:'Đang giao',expired:'Hết hạn',done:'Hoàn tất',cancelled:'Đã hủy'}
  const actionText={copy:'Sao chép tin Zalo',offerEdit:'Sửa đơn',offerDelete:'Xóa đơn',offerWithdraw:'Thu hồi',offerFinish:'Hoàn tất',offerCancel:'Hủy đơn'}
  const idlePeople=()=>data.drivers.filter(d=>d.status==='free'&&!d.active&&!d.offerRef)
  const freeCount=()=>idlePeople().length
  const vnd=n=>Number(n).toLocaleString('vi-VN')+' ₫'
  const rateLabel=o=>o.rateMode==='percent'&&Number.isInteger(o.rateBps)?' ('+(o.rateBps/100).toLocaleString('vi-VN')+'%)':''
  function feeRates(){
    const r=data?.outsideRates
    if(r&&Number.isInteger(r.low)&&Number.isInteger(r.high)&&r.low!==r.high&&r.low>=0&&r.high>=0)
      return {low:r.low,high:r.high}
    return {low:1000,high:2000}
  }
  function parseKm(value){
    if(value==null||value==='')return null
    const text=String(value).trim().replace(',','.')
    if(!/^\d{1,3}(?:\.\d)?$/.test(text))return NaN
    const n=Number(text)
    if(!Number.isFinite(n)||n<0||n>200)return NaN
    return Math.round(n*10)
  }
  function quoteKm(text){
    const tenths=parseKm(text)
    if(tenths==null)return {fare:null}
    if(Number.isNaN(tenths))return {error:'Nhập số km từ 0 đến 200, tối đa một chữ thập phân.'}
    const table=data?.pricing
    if(table?.mode==='perKm'){
      const base=Number.isInteger(table.base)?table.base:0
      const per=Number.isInteger(table.perKm)?table.perKm:0
      const amount=base+Math.max(0,Math.ceil(tenths/10))*per
      if(!Number.isSafeInteger(amount)||amount>100000000)return {error:'Giá vượt 100.000.000 ₫.'}
      return {fare:amount}
    }
    const tiers=Array.isArray(table?.tiers)?table.tiers:[]
    if(!tiers.length)return {error:'Chưa có bảng giá km.'}
    const row=tiers.find(t=>tenths>=t.from&&tenths<=t.to)
    if(!row)return {error:'Không có mức giá cho số km này.'}
    return {fare:row.price}
  }
  function paintFastFees(){
    const {low,high}=feeRates()
    const buttons=[...$('feeFlat').querySelectorAll('[data-fast-fee]')]
    if(buttons[0]){buttons[0].dataset.fastFee=String(low);buttons[0].textContent=low.toLocaleString('vi-VN')+' ₫'}
    if(buttons[1]){buttons[1].dataset.fastFee=String(high);buttons[1].textContent=high.toLocaleString('vi-VN')+' ₫'}
  }
  function applyKmQuote(){
    if(offerEdit?.action!=='offerPost'&&offerEdit?.action!=='offerEdit')return
    const result=quoteKm($('offerKm').value)
    const hint=$('offerKmHint')
    hint.textContent=result.error||(result.fare==null?'Nhập km để hiện giá. Có thể sửa cước.':'Bảng giá · '+vnd(result.fare))
    if(result.fare!=null)$('offerFare').value=result.fare.toLocaleString('vi-VN')
    feePreview()
  }
  function cost(o){
    const cancelled=['expired','cancelled'].includes(stateOf(o))
    const known=!cancelled&&o.fare!=null&&o.rate!=null
    const over=known&&o.rate>o.fare
    return '<div class="fee-total'+(over?' warn':'')+'">'+
      '<div>Khách trả shipper<b>'+(o.fare==null?'Chưa rõ cước':vnd(o.fare))+'</b></div>'+
      '<div>Phí nộp Ryo'+(cancelled?'':rateLabel(o))+'<b>'+(cancelled?'Không tính phí':o.rate==null?'Chốt sau':vnd(o.rate))+'</b></div>'+
      (known?'<div class="net">Shipper thực nhận<b>'+vnd(o.fare-o.rate)+'</b></div>':'')+
      (over?'<span>Phí cao hơn cước. Hãy kiểm tra lại với shipper.</span>':'')+'</div>'
  }
  const route=o=>{
    const call=(label,n)=>n?'<div><small>'+label+'</small><a href="tel:'+safe(n)+'">'+safe(prettyPhone(n))+'</a></div>':''
    return '<div class="offer-route">'+safe(o.from)+' <span>→</span> '+safe(o.to)+'</div>'+
      (o.contents?'<div class="offer-contents"><small>Cần mua</small><p>'+safe(o.contents)+'</p></div>':'')+
      (o.senderPhone||o.receiverPhone?'<div class="offer-phones">'+call('SĐT người gửi',o.senderPhone)+call('SĐT người nhận',o.receiverPhone)+'</div>':'')
  }
  let offerEdit=null,offset=0,priorityTimer
  const stateOf=o=>o.state==='open'&&o.expires<=Date.now()+offset?'expired':o.state
  const published=()=>Array.isArray(data?.offers)?data.offers:[]
  const findOffer=id=>published().find(o=>o.id===id)
  function controls(o){
    if(!data||!can('broadcast')||!o)return []
    if(stateOf(o)==='open')return ['copy','offerEdit','offerDelete']
    if(o.state==='taken'&&data.drivers.some(d=>d.id===o.driverId))
      return [...(can('done')?['offerFinish']:[]),'offerEdit',...(can('cancel')?['offerDelete']:[])]
    if(['expired','cancelled','done'].includes(stateOf(o)))
      return (o.state==='done'&&!can('cancel'))?[]:['offerDelete']
    return []
  }
  function offerCard(o){
    const state=stateOf(o),actions=controls(o)
    const priority=state==='open'?'<small class="offer-priority" data-priority-until="'+(Number(o.priorityUntil)||0)+'" data-priority-count="'+(Number(o.priorityCount)||0)+'"></small>':''
    const person=o.driverName?safe(o.driverName)+' · ':''
    const stamp=state==='open'?'Nhận trước '+time(o.expires,true):
      state==='taken'?person+(o.taken===o.created?'Giao thẳng ':'Nhận lúc ')+time(o.taken,true):
      state==='expired'?'Hết hạn lúc '+time(o.expires,true):person+time(o.closed||o.created,true)
    const tag=state==='open'?'free':state==='taken'?'outside':state==='done'?'ryo':''
    const title=state==='cancelled'&&!o.taken?'Đã thu hồi':states[state]
    const buttons=actions.map(k=>'<button type="button" class="action '+(k==='offerFinish'?'main':k==='offerDelete'||k==='offerCancel'?'end':'')+'" data-offer="'+k+'">'+actionText[k]+'</button>').join('')
    return '<article data-offer-id="'+safe(o.id)+'"><div class="offer-top"><b>'+safe(o.ref)+'</b><span class="badge '+tag+'">'+safe(title)+'</span></div>'+
      route(o)+'<small>'+stamp+'</small>'+cost(o)+priority+
      (buttons?'<div class="offer-controls">'+buttons+'</div>':'')+'</article>'
  }
  function priorityClock(){
    clearTimeout(priorityTimer)
    let running=false
    const now=Date.now()+offset
    for(const el of $('offerLive').querySelectorAll('[data-priority-until]')){
      const seconds=Math.ceil((Number(el.dataset.priorityUntil)-now)/1000)
      const active=seconds>0 && Number(el.dataset.priorityCount)>0
      el.classList.toggle('offer-first',active)
      el.textContent=active ? 'Ưu tiên '+el.dataset.priorityCount+' shipper ít đơn · Hết ưu tiên sau '+seconds+' giây' : 'Mọi shipper rảnh trong nhóm đều có thể nhận.'
      if(active)running=true
    }
    if(running)priorityTimer=setTimeout(priorityClock,1000)
  }
  function clearOffers(){
    clearTimeout(priorityTimer)
    $('broadcast').hidden=$('guideOffer').hidden=$('offerPast').hidden=true
    $('offerPast').open=false
    for(const id of ['offerStats','offerLive','offerHistory','offerPastTitle'])$(id).replaceChildren()
  }
  function drawOffers(){
    offset=data.now-Date.now()
    if(offerEdit&&!validEdit()){
      closeOffer()
      notice('Đơn hoặc quyền của nhóm vừa thay đổi. Hãy kiểm tra lại danh sách.')
    }
    if(!can('broadcast'))return clearOffers()
    $('broadcast').hidden=$('guideOffer').hidden=false
    const live=[],past=[]
    for(const o of published())(['open','taken'].includes(stateOf(o))?live:past).push(o)
    const waiting=live.filter(o=>o.state==='open').length
    $('offerStats').textContent=freeCount()+' tài xế rảnh · '+waiting+' chờ nhận · '+(live.length-waiting)+' đang giao'
    $('offerPast').hidden=!past.length
    $('offerPastTitle').textContent='Đơn đã kết thúc ('+past.length+')'
    for(const [id,list] of [['offerLive',live],['offerHistory',past]]){
      const html=list.sort((a,b)=>b.created-a.created).map(offerCard).join('')
      if($(id).innerHTML!==html)$(id).innerHTML=html
    }
    priorityClock()
    if(offerEdit?.action==='offerPost')audience()
  }
  function closeOffer(){
    offerEdit=null
    if($('offerDialog').open)$('offerDialog').close()
    $('offerForm').reset()
    $('offerFields').hidden=$('offerFields').disabled=$('offerError').hidden=true
    for(const id of ['offerPreview','offerTitle','offerAudience','offerError','offerFeeSummary'])$(id).replaceChildren()
  }
  function validEdit(){
    if(!data||!offerEdit||!can('broadcast')||offerEdit.teamVersion!==data.team.version)return false
    return offerEdit.action==='offerPost'||controls(findOffer(offerEdit.offerId)).includes(offerEdit.action)
  }
  function fillDriver(){
    const rows=idlePeople()
    const pick=$('offerDriver')
    const keep=rows.some(d=>d.id===pick.value)?pick.value:rows.some(d=>d.id===offerEdit?.driverId)?offerEdit.driverId:''
    pick.innerHTML='<option value="">Ai nhận trước · '+rows.length+' rảnh</option>'+
      rows.map(d=>'<option value="'+safe(d.id)+'">'+safe(d.name)+'</option>').join('')
    pick.value=keep
  }
  function chosenDriver(){
    return idlePeople().find(d=>d.id===$('offerDriver').value)||null
  }
  function audience(){
    fillDriver()
    const assigned=chosenDriver()
    $('offerWaitMinutes').hidden=$('offerWaitFair').hidden=!!assigned
    $('offerAudience').textContent=assigned?
      'Nhóm '+data.team.name+' · Giao thẳng cho '+assigned.name+'. Đơn hiện ngay trên trang chấm công.':
      'Nhóm '+data.team.name+' · '+freeCount()+' tài xế đang rảnh. Ai nhận thành công trước sẽ giữ đơn.'
  }
  function offerStep(title,summary='',label='',danger=false){
    const fields=!summary
    $('offerTitle').textContent=title
    $('offerError').hidden=true
    $('offerPreview').hidden=fields
    $('offerPreview').innerHTML=summary
    $('offerFields').hidden=$('offerFields').disabled=$('offerReview').hidden=!fields
    $('offerConfirm').hidden=!label
    $('offerConfirm').textContent=label
    $('offerConfirm').className='action '+(danger?'end':'main')
    $('offerReview').type=fields?'submit':'button'
    $('offerBack').textContent=fields||!label?'Đóng':'Quay lại'
    lock()
    if(!$('offerDialog').open)$('offerDialog').showModal()
    $('offerDialog').scrollTop=0
    $(fields?'offerFrom':'offerBack').focus()
  }
  function compose(){
    offerEdit.payload=null
    $('offerDriver').disabled=false
    audience()
    paintFastFees()
    $('offerKm').value=''
    $('offerKmHint').textContent='Nhập km để hiện giá. Có thể sửa cước.'
    setFeeMode(offerEdit.rateMode||'flat')
    offerStep('Tạo đơn')
  }
  function fillEdit(o){
    const money=n=>n==null?'':Number(n).toLocaleString('vi-VN')
    offerEdit={action:'offerEdit',offerId:o.id,teamVersion:data.team.version,rateMode:o.rateMode==='percent'?'percent':o.rate==null?'later':'flat',payload:null}
    $('offerFrom').value=o.from||''
    $('offerTo').value=o.to||''
    $('offerSenderPhone').value=o.senderPhone||''
    $('offerReceiverPhone').value=o.receiverPhone||''
    $('offerContents').value=o.contents||''
    $('offerDetails').value=o.details||''
    $('offerKm').value=''
    $('offerFare').value=money(o.fare)
    $('offerRate').value=o.rateMode==='percent'||o.rate==null?'':money(o.rate)
    $('offerPercent').value=o.rateMode==='percent'&&Number.isInteger(o.rateBps)?(o.rateBps/100).toLocaleString('vi-VN'):''
    $('offerDriver').value=''
    $('offerDriver').disabled=true
    $('offerWaitMinutes').hidden=$('offerWaitFair').hidden=true
    $('offerAudience').textContent='Giữ nguyên người nhận. Chỉ sửa khu vực, nội dung, SĐT và phí.'
    paintFastFees()
    setFeeMode(offerEdit.rateMode)
    offerStep('Sửa đơn · '+o.ref)
  }
  function offerWarning(message,id){
    $('offerError').textContent=message
    $('offerError').hidden=false
    if(id)$(id).focus()
  }
  function amount(id){
    let raw=$(id).value.trim()
    if(!raw)return null
    if(/^\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(raw))raw=raw.replace(/\D/g,'')
    return /^\d+$/.test(raw)&&Number(raw)<=100000000?Number(raw):NaN
  }
  function fees(){
    const rateMode=offerEdit.rateMode,fare=amount('offerFare')
    const invalid=(id,error)=>({id,error})
    if(Number.isNaN(fare))return invalid('offerFare','Nhập cước bằng đồng từ 0 đến 100.000.000 ₫.')
    let rate=null,rateBps=null
    if(rateMode==='flat'){
      rate=amount('offerRate')
      if(rate===null)return invalid('offerRate','Nhập phí nộp Ryo hoặc chọn một mức phí nhanh.')
      if(Number.isNaN(rate))return invalid('offerRate','Nhập phí bằng đồng từ 0 đến 100.000.000 ₫.')
    }else if(rateMode==='percent'){
      if(!(fare>0))return invalid('offerFare','Nhập cước khách trả lớn hơn 0 ₫ để tính theo phần trăm.')
      const pct=$('offerPercent').value.trim()
      const parts=/^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(pct)
      if(!parts)return invalid('offerPercent','Nhập từ 0 đến 100%, tối đa hai chữ số thập phân.')
      rateBps=Number(parts[1])*100+Number((parts[2]||'').padEnd(2,'0'))
      if(rateBps>10000)return invalid('offerPercent','Tỷ lệ tối đa là 100% cước khách trả.')
      rate=Math.floor((fare*rateBps+5000)/10000)
    }
    return {rateMode,rateBps,rate,fare}
  }
  function feePreview(){
    if(offerEdit?.action!=='offerPost'&&offerEdit?.action!=='offerEdit')return
    const values=fees(),out=$('offerFeeSummary')
    $('offerError').hidden=true
    if(values.error)out.textContent=values.error
    else out.innerHTML=cost(values)
    out.classList.toggle('warn',!!values.error&&!!$(values.id).value.trim())
    for(const b of $('feeFlat').querySelectorAll('[data-fast-fee]'))
      b.setAttribute('aria-pressed',String(amount('offerRate')===Number(b.dataset.fastFee)))
  }
  function setFeeMode(mode){
    if(offerEdit?.action!=='offerPost'&&offerEdit?.action!=='offerEdit')return
    offerEdit.rateMode=mode
    const percent=mode==='percent'
    for(const b of $('feeModes').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.feeMode===mode))
    $('feeFlat').hidden=$('offerRate').disabled=mode!=='flat'
    $('feePercent').hidden=$('offerPercent').disabled=!percent
    $('offerFareHint').textContent=percent?'Tính trên cước giao hàng, không gồm tiền thu hộ.':'Chỉ nhập cước giao hàng. Có thể để trống nếu chưa biết cước.'
    feePreview()
  }
  for(const b of $('feeModes').querySelectorAll('button'))b.onclick=()=>setFeeMode(b.dataset.feeMode)
  for(const b of $('feeFlat').querySelectorAll('[data-fast-fee]'))b.onclick=()=>{
    $('offerRate').value=Number(b.dataset.fastFee).toLocaleString('vi-VN')
    feePreview()
  }
  for(const id of ['offerRate','offerFare','offerPercent'])$(id).oninput=feePreview
  $('offerKm').oninput=applyKmQuote
  $('offerDriver').onchange=()=>{if(offerEdit?.action==='offerPost')audience()}
  function reviewPost(){
    const from=$('offerFrom').value.trim().normalize('NFKC'),to=$('offerTo').value.trim().normalize('NFKC')
    const contents=$('offerContents').value.trim().normalize('NFC'),details=$('offerDetails').value.trim()
    for(const [area,id] of [[from,'offerFrom'],[to,'offerTo']]){
      if(!area||area.length>70)return offerWarning('Nhập khu vực từ 1 đến 70 ký tự.',id)
      if(area.replace(/\D/g,'').length>=8||/https?:|www\.|@/i.test(area))return offerWarning('Hãy dùng ô SĐT riêng, không ghi số điện thoại vào khu vực.',id)
    }
    if(!contents||contents.length>200)return offerWarning('Nhập nội dung cần mua từ 1 đến 200 ký tự.','offerContents')
    if(contents.replace(/\D/g,'').length>=8||/https?:|www\.|@/i.test(contents))return offerWarning('Không ghi số điện thoại, email hoặc đường dẫn vào nội dung cần mua.','offerContents')
    const senderPhone=parsePhone($('offerSenderPhone').value),receiverPhone=parsePhone($('offerReceiverPhone').value)
    if(!senderPhone)return offerWarning('Nhập SĐT người gửi gồm 8 đến 15 chữ số.','offerSenderPhone')
    if(!receiverPhone)return offerWarning('Nhập SĐT người nhận gồm 8 đến 15 chữ số.','offerReceiverPhone')
    const price=fees()
    if(price.error)return offerWarning(price.error,price.id)
    if(offerEdit.action==='offerEdit'){
      offerEdit.payload={action:'offerEdit',teamVersion:offerEdit.teamVersion,offerId:offerEdit.offerId,from,to,contents,senderPhone,receiverPhone,details,...price}
      offerStep('Xem lại sửa đổi','<div class="order">'+route(offerEdit.payload)+cost(offerEdit.payload)+'</div>'+
        (details?'<p>Ghi chú riêng · '+safe(details)+'</p>':'')+'<small>Shipper đang xem đơn sẽ thấy nội dung mới sau khi làm mới.</small>','Lưu thay đổi')
      return
    }
    const minutes=Number($('offerMinutes').value)
    if(![5,10,15,30].includes(minutes))return offerWarning('Chọn thời hạn nhận đơn.','offerMinutes')
    if(!freeCount())return offerWarning('Hiện không còn tài xế rảnh. Hãy thử lại khi có người rảnh.')
    const assigned=chosenDriver()
    if($('offerDriver').value&&!assigned)return offerWarning('Shipper đã chọn không còn rảnh. Hãy chọn lại.','offerDriver')
    const payload={action:'offerPost',teamVersion:offerEdit.teamVersion,requestId:crypto.randomUUID(),from,to,contents,senderPhone,receiverPhone,details,
      ...price,minutes,prioritySeconds:assigned?0:$('offerPriority').checked?20:0}
    if(assigned)payload.driverId=assigned.id
    offerEdit.payload=payload
    offerEdit.driverId=assigned?.id||''
    offerStep('Xem lại đơn',
      (assigned?
        '<p>Giao thẳng cho <b>'+safe(assigned.name)+'</b>. Đơn vào Đang giao ngay.</p>'+
        '<small class="offer-mode">Người này thấy đơn ngay trên trang chấm công. Người khác trong nhóm không nhận được đơn này.</small>':
        '<p>Nhóm <b>'+safe(data.team.name)+'</b> · Nhận trong '+minutes+' phút</p>'+
        '<small class="offer-mode">'+(payload.prioritySeconds?'Ưu tiên shipper ít đơn trong 20 giây đầu, sau đó mở cho mọi shipper rảnh trong nhóm. Nếu tất cả bằng nhau hoặc nhóm ưu tiên không còn ai rảnh, đơn mở ngay.':'Mở ngay cho mọi shipper rảnh trong nhóm.')+'</small>')+
      '<div class="order">'+route(payload)+cost(payload)+'</div>'+
      (details?'<p>Ghi chú riêng · '+safe(details)+'</p>':'')+
      '<small>'+(assigned?'Xác nhận để giao đơn cho '+safe(assigned.name)+'.':'Chỉ tài xế rảnh trong nhóm mới được nhận. Không tự gửi tin Zalo.')+'</small>','Tạo đơn')
  }
  function confirmOffer(action,o){
    const finish=action==='offerFinish',withdraw=action==='offerWithdraw',remove=action==='offerDelete'
    const message=remove?'Xóa hẳn đơn này khỏi danh sách. Không hoàn tác.'+(o.state==='taken'?' Tài xế trở lại Rảnh, không cộng đơn.':''):
      withdraw?'Dừng phát đơn này ngay? Tài xế sẽ không thể nhận đơn.':
      finish?'Chỉ xác nhận khi đã giao thành công. Hệ thống sẽ cộng một đơn ngoài và đưa vào báo cáo phí.':
      'Hủy chuyến này và chuyển tài xế về Rảnh? Chuyến hủy không tính phí và không cộng đơn.'
    offerEdit={action,offerId:o.id,teamVersion:data.team.version}
    offerStep(actionText[action]+' · '+o.ref,
      '<div class="order">'+route(o)+(o.driverName?'<b>'+safe(o.driverName)+'</b>':'')+
      cost(o)+'</div><p>'+message+'</p>',actionText[action],!finish)
  }
  async function copyOffer(o){
    const ref=String(o.ref).replace(/[^a-zA-Z0-9_-]/g,'').slice(0,40)
    const text='Ryo Giồng Riềng có đơn ngoài '+ref+'. Anh em đang rảnh, dừng xe và mở trang chấm công trước '+time(o.expires,true)+' để xem và nhận đơn.\n'+location.origin+'/'
    const version=data.team.version
    try{
      await navigator.clipboard.writeText(text)
      if(data&&can('broadcast'))notice('Đã sao chép lời mời. Hãy dán vào nhóm Zalo của bạn.',true)
    }catch{
      if(!data||data.team.version!==version||offerEdit||edit||!controls(findOffer(o.id)).includes('copy'))return
      offerEdit={action:'copy',offerId:o.id,teamVersion:version}
      offerStep('Sao chép lời mời','<small>Hãy sao chép đoạn này rồi dán vào nhóm Zalo của bạn.</small><textarea id="offerText" readonly aria-label="Lời mời Zalo"></textarea>')
      $('offerText').value=text;$('offerText').select()
    }
  }
  $('offerNew').onclick=()=>{
    if(request||blocked||!data||!can('broadcast')||!freeCount())return
    if(!$('offerDialog').showModal||!crypto.randomUUID)return notice('Hãy mở trang bằng Chrome hoặc Safari phiên bản mới.')
    offerEdit={action:'offerPost',teamVersion:data.team.version}
    compose()
  }
  $('offerParse').onclick=()=>{
    const parsed=parseInbound($('offerPaste').value)
    if(parsed.error)return offerWarning(parsed.error,'offerPaste')
    if(parsed.from)$('offerFrom').value=parsed.from
    if(parsed.to)$('offerTo').value=parsed.to
    if(parsed.contents)$('offerContents').value=parsed.contents
    if(parsed.senderPhone)$('offerSenderPhone').value=parsed.senderPhone
    if(parsed.receiverPhone)$('offerReceiverPhone').value=parsed.receiverPhone
    if(parsed.from&&parsed.to&&parsed.senderPhone){
      $('offerError').hidden=true
      notice('Đã điền từ tin. Hãy kiểm tra rồi xem lại đơn.',true)
    }else offerWarning('Chưa đủ khu vực hoặc SĐT. Hãy sửa tay các ô còn trống.','offerFrom')
  }
  function onOfferClick(e){
    const b=e.target.closest('button[data-offer]')
    if(!b||!data||request||blocked)return
    const o=findOffer(b.closest('[data-offer-id]').dataset.offerId),action=b.dataset.offer
    if(!controls(o).includes(action)){notice('Đơn vừa thay đổi. Vui lòng kiểm tra lại.');return send()}
    if(action==='copy')return copyOffer(o)
    if(action==='offerEdit')return fillEdit(o)
    confirmOffer(action,o)
  }
  $('offerLive').onclick=$('offerHistory').onclick=onOfferClick
  $('offerBack').onclick=()=>{
    if(offerEdit?.action==='offerEdit'&&offerEdit.payload){
      const o=findOffer(offerEdit.offerId)
      return o?fillEdit(o):closeOffer()
    }
    if(offerEdit?.action==='offerPost'&&offerEdit.payload)return compose()
    closeOffer()
  }
  $('offerDialog').oncancel=closeOffer
  $('offerForm').onsubmit=e=>{
    e.preventDefault()
    if(request||blocked||!offerEdit||offerEdit.action==='copy')return
    if(!validEdit()){closeOffer();notice('Đơn hoặc quyền vừa thay đổi. Hãy kiểm tra lại danh sách.');return send()}
    if(offerEdit.action==='offerPost'||offerEdit.action==='offerEdit'){
      if(!offerEdit.payload)return reviewPost()
      if(offerEdit.action==='offerPost'){
        if(offerEdit.payload.driverId){
          if(!idlePeople().some(d=>d.id===offerEdit.payload.driverId))
            return offerWarning('Shipper đã chọn không còn rảnh. Hãy chọn lại.','offerDriver')
        }else if(!freeCount())return offerWarning('Hiện không còn tài xế rảnh. Vui lòng đợi nhóm cập nhật.')
      }
    }
    const payload=offerEdit.payload||offerEdit
    closeOffer();send(payload)
  }
  async function send(params={action:'list'},code=secret,afterConflict=false){
    if(!code||request)return
    const write=params.action!=='list'
    const controller=new AbortController()
    request=controller;lock()
    const deadline=setTimeout(()=>controller.abort(),15000)
    let reconcile=false
    try{
      const res=await fetch('/api/team',{method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'same-origin',signal:controller.signal,headers:{'Content-Type':'application/json','X-Ryo-Dispatch':'1'},body:JSON.stringify({...params,code,...(loginName?{login:loginName}:{})})})
      const result=await res.json().catch(()=>null)
      if(request!==controller)return
      if(res.status===401||res.status===403)return reset('Mật khẩu hoặc tên đăng nhập chưa đúng, hoặc quyền đã bị thu hồi.')
      if(!res.ok||!result?.team||!Array.isArray(result.team.rights)||!Array.isArray(result.drivers)){
        const msg=typeof result?.error==='string'?result.error:''
        if(res.status===409&&write&&msg.includes('Dữ liệu đã thay đổi'))reconcile=true
        throw Error('api',{cause:msg||null})
      }
      if(data&&result.team.id!==data.team.id)return reset('Nhóm đã thay đổi. Vui lòng đăng nhập lại.')
      secret=code;storage(loginName,code);$('code').value='';$('who').value=''
      const old=data,priorBlock=blocked
      const issued=result.issued
      data=result;blocked=false
      if(edit&&!current()){
        close();notice('Trạng thái hoặc quyền vừa thay đổi. Hãy kiểm tra lại trước khi tiếp tục.')
      }else if(issued){
        notice(offerSuccess[params.action]||'Đã đặt mật khẩu shipper.',true)
        showIssued(issued)
      }else if(write){
        const n=params.count
        notice(params.action==='status'&&Number.isInteger(n)
          ?(n?'Đã ghi '+n+' đơn chuyến này cho shipper.':'Đã ghi nhận hủy chuyến, không cộng đơn.')
          :(offerSuccess[params.action==='offerPost'&&params.driverId?'offerAssign':params.action]||'Đã cập nhật nhóm.'),true)
      }
      else if(afterConflict)notice('Dữ liệu đã thay đổi. Đã tải lại danh sách, hãy kiểm tra trước khi thực hiện lại.')
      else if(!old||priorBlock)notice()
      draw()
    }catch(err){
      if(request!==controller)return
      blocked=true;close();closeOffer();closeHandoff();closeShift()
      if(crewEdit?.action!=='issued')closeCrew()
      renderCommission()
      notice((err.cause||'Chưa nhận được xác nhận từ máy chủ.')+(data?' Hãy làm mới và kiểm tra trước khi tiếp tục.':' Hãy kiểm tra kết nối và thử lại.'))
    }finally{
      clearTimeout(deadline)
      if(request===controller){request=null;lock();if(reconcile)send({action:'list'},secret,true)}
    }
  }
  $('edit').onsubmit=e=>{
    e.preventDefault()
    if(request||blocked||!edit)return
    if(!current()){close();notice('Dữ liệu đã thay đổi. Hãy kiểm tra lại.');return}
    const {action,id,version,teamVersion,ref}=edit
    const payload={action,id,version,teamVersion}
    if(action==='assign'){
      payload.ref=$('ref').value.trim()
      if(!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(payload.ref)){
        $('warning').hidden=false;$('warning').textContent='Mã đơn không hợp lệ. Hãy kiểm tra ký tự và độ dài.';$('ref').focus();return
      }
    }else if(action==='status'){
      payload.status=$('status').value
      if(!targets({status:edit.from}).includes(payload.status))return
      if(edit.from==='outside'){
        if(!validCount())return trip()
        payload.count=Number($('tripCount').value)
      }
    }else payload.ref=ref
    close();send(payload)
  }
  $('drivers').onclick=e=>{
    const crew=e.target.closest('[data-crew]')
    if(crew&&data){
      const d=data.drivers.find(x=>String(x.id)===crew.closest('article').dataset.id)
      return openCrew(crew.dataset.crew,d)
    }
    const b=e.target.closest('[data-action]')
    if(!b||!data)return
    open(data.drivers.find(d=>String(d.id)===b.closest('article').dataset.id),b.dataset.action)
  }
  $('shiftNew').onclick=openShift
  $('shiftBack').onclick=closeShift
  $('shiftDialog').oncancel=closeShift
  $('shiftForm').oninput=previewShift
  $('shiftForm').onchange=previewShift
  $('shiftForm').onclick=e=>{
    const preset=e.target.closest('[data-shift-preset]')?.dataset.shiftPreset
    if(!preset)return
    $('shiftStart').value=preset
    $('shiftEnd').value=preset==='06:00'?'14:00':'22:00'
    $('shiftName').value=preset==='06:00'?'Ca sáng':'Ca tối'
    previewShift()
  }
  $('shiftForm').onsubmit=e=>{
    e.preventDefault()
    if(request||blocked||!shiftEdit||!can('shift'))return
    try{
      const payload=readShift()
      closeShift();send(payload)
    }catch(err){
      $('shiftError').textContent=err.message
      $('shiftError').hidden=false
    }
  }
  $('shiftRows').onclick=e=>{
    const b=e.target.closest('[data-shift]')
    if(!b||!data||request||blocked||!can('shift'))return
    const row=b.closest('[data-shift-id]')
    const d=data.drivers.find(x=>x.id===row.dataset.driver)
    const shift=(data.shifts||[]).find(s=>s.id===row.dataset.shiftId)
    if(!d||!shift)return notice('Ca vừa thay đổi. Hãy làm mới danh sách.')
    send({action:b.dataset.shift,id:d.id,version:d.version,teamVersion:data.team.version,shift:shift.id})
  }
  $('crewAdd').onclick=()=>openCrew('add')
  $('crewBack').onclick=closeCrew
  $('crewDialog').oncancel=closeCrew
  $('crewCopy').onclick=async()=>{
    const text=$('crewCode').value
    if(!text)return
    try{
      await navigator.clipboard.writeText(text)
      $('crewSecretHint').textContent='Đã sao chép. Gửi riêng cho đúng shipper.'
    }catch{
      $('crewCode').focus();$('crewCode').select()
      $('crewSecretHint').textContent='Hãy sao chép mật khẩu đã bôi đen trên thiết bị.'
    }
  }
  $('crewForm').onsubmit=e=>{
    e.preventDefault()
    if(request||blocked||!crewEdit||crewEdit.action==='issued'||!can('crew'))return
    if(crewEdit.action==='add'||crewEdit.action==='enable'){
      const password=validSecret($('crewPassword').value)
      if(!password||password.length<8){
        $('crewError').textContent='Mật khẩu 8–80 ký tự.'
        $('crewError').hidden=false
        $('crewPassword').focus()
        return
      }
      if(crewEdit.action==='add'){
        const name=$('crewName').value.trim().normalize('NFC').replace(/ +/g,' ')
        if(!name||name.length>48){
          $('crewError').textContent='Nhập tên shipper từ 1 đến 48 ký tự.'
          $('crewError').hidden=false
          $('crewName').focus()
          return
        }
        const username=$('crewUsername').value.trim().toLowerCase()
        if(username&&!/^[a-z][a-z0-9]{1,23}$/.test(username)){
          $('crewError').textContent='Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, ví dụ shipper1.'
          $('crewError').hidden=false
          $('crewUsername').focus()
          return
        }
        closeCrew();send({action:'add',teamVersion:data.team.version,name,password,...(username?{username}:{})})
        return
      }
      const {id,version,teamVersion}=crewEdit
      closeCrew();send({action:'enable',id,version,teamVersion,password})
      return
    }
    const {action,id,version,teamVersion}=crewEdit
    closeCrew();send({action,id,version,teamVersion})
  }
  $('filters').onclick=e=>{
    const b=e.target.closest('[data-filter]')
    if(!b)return
    filter=b.dataset.filter
    $('search').value=''
    for(const button of $('filters').children)button.setAttribute('aria-pressed',String(button.dataset.filter===filter))
    rows()
  }
  $('statusCols').onclick=e=>{
    const pill=e.target.closest('[data-focus-driver]')
    if(pill&&data){
      const d=data.drivers.find(x=>String(x.id)===pill.dataset.focusDriver)
      filter='all'
      $('search').value=d?d.name:''
      for(const button of $('filters').children)button.setAttribute('aria-pressed',String(button.dataset.filter==='all'))
      rows()
      $('result').scrollIntoView?.({block:'start'})
      return
    }
    const head=e.target.closest('[data-filter]')
    if(!head)return
    filter=head.dataset.filter
    $('search').value=''
    for(const button of $('filters').children)button.setAttribute('aria-pressed',String(button.dataset.filter===filter))
    rows()
    $('result').scrollIntoView?.({block:'start'})
  }
  $('search').oninput=rows
  $('sortDrivers').onchange=rows
  $('longTrips').onclick=()=>{
    if(!data)return
    filter=filter==='long'?'all':'long'
    $('search').value=''
    for(const b of $('filters').children)b.setAttribute('aria-pressed',String(b.dataset.filter===filter))
    rows()
    $('result').scrollIntoView?.({block:'start'})
  }
  $('tripCount').oninput=trip
  for(const [key,step] of [['minus',-1],['plus',1]])$(key).onclick=()=>{
    $('tripCount').value=String(Math.max(0,Math.min(30,Math.floor(Number($('tripCount').value)||0)+step)));trip()
  }
  $('back').onclick=close;$('review').oncancel=close
  $('logout').onclick=()=>reset()
  $('signin').onsubmit=e=>{
    e.preventDefault()
    loginName=validLogin($('who').value)
    const code=validSecret($('code').value)
    if(!loginName)return notice('Nhập tên đăng nhập.')
    if(!code)return notice('Mật khẩu 8–80 ký tự.')
    send({action:'list'},code)
  }
  $('paste').onclick=async()=>{
    try{
      const pasted=(await navigator.clipboard.readText()).trim()
      if(request||data)return
      const code=validSecret(pasted)
      if(!code)return notice('Dán mật khẩu 8–80 ký tự.')
      $('code').value=code;notice('Đã dán mật khẩu. Bấm Đăng nhập để tiếp tục.',true)
    }catch{$('code').focus();notice('Nhấn giữ trong ô mật khẩu, sau đó chọn Dán.')}
  }
  const refresh=()=>{if(!document.hidden&&secret)send()}
  $('refresh').onclick=refresh
  document.addEventListener('visibilitychange',refresh)
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh()})
  setInterval(refresh,20000)
  if(/zalo|; wv\)/i.test(navigator.userAgent))$('browser').hidden=false
  try{const saved=recalled();if(saved.secret){loginName=saved.login;send({action:'list'},saved.secret)}}catch{}
})()
