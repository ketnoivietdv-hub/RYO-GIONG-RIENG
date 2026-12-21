(() => {
  'use strict'
  const $=id=>document.getElementById(id)
  const safe=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const norm=s=>s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('đ','d')
  const codes=/^[A-Z0-9]{26}$/, key='ryo-manager-session'
  const modes={all:'Tất cả',free:'Rảnh',outside:'Đơn ngoài',ryo:'Giao Ryo',break:'Nghỉ ngắn',off:'Ngoài ca'}
  const options={free:'Rảnh',outside:'Đi đơn ngoài',break:'Nghỉ ngắn',off:'Kết thúc ca'}
  const names={assign:'Giao đơn Ryo',status:'Đổi trạng thái',done:'Hoàn tất',cancel:'Hủy đơn',broadcast:'Tạo đơn'}
  const time=(ms,day=false)=>new Date(ms).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hour12:false,...(day?{day:'2-digit',month:'2-digit'}:{})})
  const storage=value=>{try{if(value)sessionStorage.setItem(key,value);else sessionStorage.removeItem(key)}catch{}}
  let data=null,secret='',filter='all',request=null,edit=null,blocked=false,timer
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
    $('ref').value='';$('tripCount').value='1';$('status').replaceChildren()
  }
  function reset(message=''){
    request?.abort();request=null
    storage('');secret='';data=null;filter='all';blocked=false
    close();closeOffer();clearOffers();closeHandoff()
    $('sortDrivers').value='status'
    renderCommission()
    $('shiftSchedule').open=false
    $('shiftSchedule').hidden=$('longTrips').hidden=true
    $('longTrips').setAttribute('aria-pressed','false')
    for(const id of ['longMessage','longLabel','shiftTitle','shiftRows','teamMix','teamCompleted','barCaption'])$(id).replaceChildren()
    $('board').hidden=$('logout').hidden=true;$('login').hidden=false
    $('shell').classList.remove('active')
    $('code').value=$('search').value=''
    for(const id of ['drivers','teamName','rights','filters','outsideTotal','ryoTotal','working','synced','result'])$(id).replaceChildren()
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
      members.has(s.driverId)&&Number.isFinite(s.start)&&Number.isFinite(s.end)&&s.end>now&&s.end>s.start&&(!s.state||s.state==='approved')
    ).sort((a,b)=>a.start-b.start)
    const active=shifts.filter(s=>s.start<=now)
    const upcoming=shifts.length-active.length
    const missing=active.filter(s=>members.get(s.driverId).status==='off').length
    $('shiftSchedule').hidden=!shifts.length
    if(!shifts.length)$('shiftSchedule').open=false
    $('shiftTitle').textContent=shifts.length?'Ca đã duyệt · '+active.length+' hiện tại · '+upcoming+' sắp tới'+(missing?' · '+missing+' chưa vào ca':''):''
    const html=shifts.map(s=>{
      const d=members.get(s.driverId)
      const current=s.start<=now,late=current&&d.status==='off'
      const label=current?(late?'Chưa vào ca':'Trong ca'):'Sắp tới'
      const stamp=(ms)=>time(ms,day(ms)!==day(now))
      return '<div><div><strong>'+safe(d.name)+'</strong><small>'+stamp(s.start)+' – '+stamp(s.end)+'</small></div>'+
        '<span class="badge '+(late?'outside':current?'free':'')+'">'+label+'</span></div>'
    }).join('')
    if($('shiftRows').innerHTML!==html)$('shiftRows').innerHTML=html
  }
  function card(d,highest){
    const ref=d.active?.ref,actions=available(d)
    const initials=d.name.trim().split(/\s+/).slice(-2).map(s=>s[0]).join('').toUpperCase()
    const buttons=actions.map(a=>'<button type="button" data-action="'+a+'" class="action '+(a==='cancel'?'end':a==='status'?'':'main')+'">'+names[a]+'</button>').join('')
    const warning=delayed(d)
    return '<article class="card'+(warning?' overdue':'')+'" data-id="'+safe(d.id)+'"><div class="person"><div><span aria-hidden="true" class="avatar">'+safe(initials)+'</span><h3>'+safe(d.name)+'</h3></div><span class="badge '+safe(d.status)+'">'+modes[d.status]+'</span></div>'+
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
    const stats=workload(drivers)
    const total=stats.outsideDone+stats.ryoDone
    $('working').textContent=drivers.length-stats.off+' / '+drivers.length
    $('outsideTotal').textContent=stats.outsideDone
    $('ryoTotal').textContent=stats.ryoDone
    $('teamMix').innerHTML=bar(stats.outsideDone,stats.ryoDone,total)
    $('teamCompleted').textContent='Đã giao '+total+' đơn hôm nay · '+stats.free+' tài xế rảnh'
    schedule()
    renderCommission(data.commission)
    if($('handoffDialog').open)updateHandoff()
    $('synced').textContent='Cập nhật '+time(now)+' · giờ VN'
    $('guideStatus').hidden=!can('status')
    $('guideAssign').hidden=!can('assign')
    $('guideActive').hidden=!can('done')&&!can('cancel')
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
    for(const id of ['code','enter','paste','refresh'])$(id).disabled=busy
    $('enter').textContent=busy?'Đang kiểm tra…':'Đăng nhập'
    $('handoff').disabled=busy||blocked||!data
    for(const b of $('drivers').querySelectorAll('button'))b.disabled=busy||blocked
    for(const b of $('offerLive').querySelectorAll('button'))b.disabled=busy||blocked
    $('offerNew').disabled=busy||blocked||!data||!can('broadcast')||!freeCount()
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
    $('tripHint').textContent=!ok?'Nhập số nguyên từ 0 đến 30.':!v?'Chuyến sẽ được ghi nhận là đã hủy, không cộng đơn hoàn tất.':'Chọn từ 1 đến 30 đơn. Chỉ chọn 0 nếu hủy chuyến.'
    $('confirm').textContent=ok&&!v?'Xác nhận hủy':'Xác nhận'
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
    if(!$('trip').hidden)trip()
    lock();$('review').showModal()
  }
  // Each broadcast is scoped by the server to this manager's current team.
  // Private notes are never copied to the announcement or rendered on the board.
  const offerSuccess={offerPost:'Đã tạo đơn cho nhóm. Bạn có thể sao chép lời mời để gửi qua Zalo.',offerWithdraw:'Đã thu hồi đơn.',offerFinish:'Đã cộng một đơn ngoài cho tài xế.',offerCancel:'Đã hủy đơn, không tính phí.'}
  const states={open:'Đang chờ nhận',taken:'Đang giao',expired:'Hết hạn',done:'Hoàn tất',cancelled:'Đã hủy'}
  const actionText={copy:'Sao chép tin Zalo',offerWithdraw:'Thu hồi',offerFinish:'Hoàn tất',offerCancel:'Hủy đơn'}
  const freeCount=()=>data.drivers.filter(d=>d.status==='free'&&!d.active&&!d.offerRef).length
  const vnd=n=>Number(n).toLocaleString('vi-VN')+' ₫'
  const rateLabel=o=>o.rateMode==='percent'&&Number.isInteger(o.rateBps)?' ('+(o.rateBps/100).toLocaleString('vi-VN')+'%)':''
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
  const route=o=>'<div class="offer-route">'+safe(o.from)+' <span>→</span> '+safe(o.to)+'</div>'
  let offerEdit=null,offset=0,priorityTimer
  const stateOf=o=>o.state==='open'&&o.expires<=Date.now()+offset?'expired':o.state
  const published=()=>Array.isArray(data?.offers)?data.offers:[]
  const findOffer=id=>published().find(o=>o.id===id)
  function controls(o){
    if(!data||!can('broadcast')||!o)return []
    if(stateOf(o)==='open')return ['copy','offerWithdraw']
    if(o.state!=='taken'||!data.drivers.some(d=>d.id===o.driverId))return []
    return [...(can('done')?['offerFinish']:[]),...(can('cancel')?['offerCancel']:[])]
  }
  function offerCard(o){
    const state=stateOf(o),actions=controls(o)
    const priority=state==='open'?'<small class="offer-priority" data-priority-until="'+(Number(o.priorityUntil)||0)+'" data-priority-count="'+(Number(o.priorityCount)||0)+'"></small>':''
    const person=o.driverName?safe(o.driverName)+' · ':''
    const stamp=state==='open'?'Nhận trước '+time(o.expires,true):
      state==='taken'?person+'Nhận lúc '+time(o.taken,true):
      state==='expired'?'Hết hạn lúc '+time(o.expires,true):person+time(o.closed||o.created,true)
    const tag=state==='open'?'free':state==='taken'?'outside':state==='done'?'ryo':''
    const title=state==='cancelled'&&!o.taken?'Đã thu hồi':states[state]
    const buttons=actions.map(k=>'<button type="button" class="action '+(k==='offerFinish'?'main':k==='offerCancel'?'end':'')+'" data-offer="'+k+'">'+actionText[k]+'</button>').join('')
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
  function audience(){
    $('offerAudience').textContent='Nhóm '+data.team.name+' · '+freeCount()+' tài xế đang rảnh. Ai nhận thành công trước sẽ giữ đơn.'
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
    audience()
    setFeeMode(offerEdit.rateMode||'flat')
    offerStep('Tạo đơn')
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
    if(offerEdit?.action!=='offerPost')return
    const values=fees(),out=$('offerFeeSummary')
    $('offerError').hidden=true
    if(values.error)out.textContent=values.error
    else out.innerHTML=cost(values)
    out.classList.toggle('warn',!!values.error&&!!$(values.id).value.trim())
    for(const b of $('feeFlat').querySelectorAll('[data-fast-fee]'))
      b.setAttribute('aria-pressed',String(amount('offerRate')===Number(b.dataset.fastFee)))
  }
  function setFeeMode(mode){
    if(offerEdit?.action!=='offerPost')return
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
  function reviewPost(){
    const from=$('offerFrom').value.trim().normalize('NFKC'),to=$('offerTo').value.trim().normalize('NFKC'),details=$('offerDetails').value.trim()
    for(const [area,id] of [[from,'offerFrom'],[to,'offerTo']]){
      if(!area||area.length>70)return offerWarning('Nhập khu vực từ 1 đến 70 ký tự.',id)
      if(area.replace(/\D/g,'').length>=8||/https?:|www\.|@/i.test(area))return offerWarning('Hãy bỏ thông tin liên hệ và đường dẫn khỏi khu vực công khai.',id)
    }
    const price=fees(),minutes=Number($('offerMinutes').value)
    if(price.error)return offerWarning(price.error,price.id)
    if(![5,10,15,30].includes(minutes))return offerWarning('Chọn thời hạn nhận đơn.','offerMinutes')
    if(!freeCount())return offerWarning('Hiện không còn tài xế rảnh. Hãy thử lại khi có người rảnh.')
    const payload={action:'offerPost',teamVersion:offerEdit.teamVersion,requestId:crypto.randomUUID(),from,to,details,
      ...price,minutes,prioritySeconds:$('offerPriority').checked?20:0}
    offerEdit.payload=payload
    offerStep('Xem lại đơn',
      '<p>Nhóm <b>'+safe(data.team.name)+'</b> · Nhận trong '+minutes+' phút</p>'+
      '<small class="offer-mode">'+(payload.prioritySeconds?'Ưu tiên shipper ít đơn trong 20 giây đầu, sau đó mở cho mọi shipper rảnh trong nhóm. Nếu tất cả bằng nhau hoặc nhóm ưu tiên không còn ai rảnh, đơn mở ngay.':'Mở ngay cho mọi shipper rảnh trong nhóm.')+'</small>'+
      '<div class="order">'+route(payload)+cost(payload)+'</div>'+
      (details?'<p>Ghi chú riêng · '+safe(details)+'</p>':'')+
      '<small>Chỉ tài xế rảnh trong nhóm mới được nhận. Không tự gửi tin Zalo.</small>','Tạo đơn')
  }
  function confirmOffer(action,o){
    const finish=action==='offerFinish',withdraw=action==='offerWithdraw'
    const message=withdraw?'Dừng phát đơn này ngay? Tài xế sẽ không thể nhận đơn.':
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
  $('offerLive').onclick=e=>{
    const b=e.target.closest('button[data-offer]')
    if(!b||!data||request||blocked)return
    const o=findOffer(b.closest('[data-offer-id]').dataset.offerId),action=b.dataset.offer
    if(!controls(o).includes(action)){notice('Đơn vừa thay đổi. Vui lòng kiểm tra lại.');return send()}
    if(action==='copy')return copyOffer(o)
    confirmOffer(action,o)
  }
  $('offerBack').onclick=()=>{
    if(offerEdit?.action==='offerPost'&&offerEdit.payload)return compose()
    closeOffer()
  }
  $('offerDialog').oncancel=closeOffer
  $('offerForm').onsubmit=e=>{
    e.preventDefault()
    if(request||blocked||!offerEdit||offerEdit.action==='copy')return
    if(!validEdit()){closeOffer();notice('Đơn hoặc quyền vừa thay đổi. Hãy kiểm tra lại danh sách.');return send()}
    if(offerEdit.action==='offerPost'){
      if(!offerEdit.payload)return reviewPost()
      if(!freeCount())return offerWarning('Hiện không còn tài xế rảnh. Vui lòng đợi nhóm cập nhật.')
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
      const res=await fetch('/api/team',{method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'same-origin',signal:controller.signal,headers:{'Content-Type':'application/json','X-Ryo-Dispatch':'1'},body:JSON.stringify({...params,code})})
      const result=await res.json().catch(()=>null)
      if(request!==controller)return
      if(res.status===401||res.status===403)return reset('Mã quản lý không hợp lệ hoặc đã bị thu hồi. Vui lòng đăng nhập lại.')
      if(!res.ok||!result?.team||!Array.isArray(result.team.rights)||!Array.isArray(result.drivers)){
        if(res.status===409&&write)reconcile=true
        throw Error('api',{cause:typeof result?.error==='string'?result.error:null})
      }
      if(data&&result.team.id!==data.team.id)return reset('Nhóm đã thay đổi. Vui lòng đăng nhập lại.')
      secret=code;storage(code);$('code').value=''
      const old=data,priorBlock=blocked
      data=result;blocked=false
      if(edit&&!current()){
        close();notice('Trạng thái hoặc quyền vừa thay đổi. Hãy kiểm tra lại trước khi tiếp tục.')
      }else if(write)notice(offerSuccess[params.action]||'Đã cập nhật nhóm.',true)
      else if(afterConflict)notice('Dữ liệu đã thay đổi. Đã tải lại danh sách, hãy kiểm tra trước khi thực hiện lại.')
      else if(!old||priorBlock)notice()
      draw()
    }catch(err){
      if(request!==controller)return
      blocked=true;close();closeOffer();closeHandoff();renderCommission()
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
    const b=e.target.closest('[data-action]')
    if(!b||!data)return
    open(data.drivers.find(d=>String(d.id)===b.closest('article').dataset.id),b.dataset.action)
  }
  $('filters').onclick=e=>{
    const b=e.target.closest('[data-filter]')
    if(!b)return
    filter=b.dataset.filter
    for(const button of $('filters').children)button.setAttribute('aria-pressed',String(button===b))
    rows()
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
    const code=$('code').value.trim().toUpperCase()
    if(!codes.test(code))return notice('Mã quản lý cần đủ 26 chữ cái và chữ số. Vui lòng dán lại mã.')
    send({action:'list'},code)
  }
  $('paste').onclick=async()=>{
    try{
      const code=(await navigator.clipboard.readText()).trim().toUpperCase()
      if(request||data)return
      if(!codes.test(code))return notice('Hãy sao chép đúng mã quản lý 26 ký tự.')
      $('code').value=code;notice('Đã dán mã. Bấm Đăng nhập để tiếp tục.',true)
    }catch{$('code').focus();notice('Nhấn giữ trong ô mã, sau đó chọn Dán.')}
  }
  const refresh=()=>{if(!document.hidden&&secret)send()}
  $('refresh').onclick=refresh
  document.addEventListener('visibilitychange',refresh)
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh()})
  setInterval(refresh,20000)
  if(/zalo|; wv\)/i.test(navigator.userAgent))$('browser').hidden=false
  try{const code=sessionStorage.getItem(key);if(code&&codes.test(code))send({action:'list'},code)}catch{}
})()
