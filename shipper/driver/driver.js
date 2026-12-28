(() => {
  'use strict'
  const $ = id => document.getElementById(id)
  const sessionKey = 'ryo-driver-session'
  const labels = {off:'Ngoài ca',free:'Rảnh',ryo:'Đang giao Ryo',outside:'Đi đơn ngoài',break:'Nghỉ'}
  const references = /^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/
  const validLogin = value => {
    const n = String(value || '').normalize('NFC').replace(/ +/g, ' ').trim()
    return n && n.length <= 48 ? n : ''
  }
  const validSecret = value => {
    if (typeof value !== 'string') return ''
    const raw = value.trim()
    const code = raw.toUpperCase().replace(/[\s-]/g, '')
    if (code.length === 26 && /^[A-HJ-NP-Z2-9]+$/.test(code)) return code
    return /^[\x21-\x7e]{8,80}$/.test(raw) ? raw : ''
  }
  let me = null, token = '', loginName = '', pending = null, request = null, ask = null, unsure = false, timer
  let offers=[], currentOffer=null, reviewing=null, serverOffset=0, lastList='', expiryTimer
  const seenOffers=new Map()
  const money=n=>Number.isFinite(n)?n.toLocaleString('vi-VN')+' đ':''
  const prettyPhone=v=>{
    const d=String(v||'').replace(/\D/g,'')
    return d==='0944896959'||d==='84944896959'?'0944.89.69.59':String(v||'').replace(/^(\d{4})(\d{3})(\d{3})$/,'$1 $2 $3')
  }
  const fare=o=>money(o.fare)||'Chưa báo giá'
  const percent=o=>o.rateMode==='percent'&&Number.isInteger(o.rateBps)?' ('+(o.rateBps/100).toLocaleString('vi-VN')+'%)':''
  const rate=o=>money(o.rate)?money(o.rate)+percent(o):'Chốt sau'
  const earnings=o=>Number.isFinite(o.fare)&&Number.isFinite(o.rate)?o.fare-o.rate:null
  const escape=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
  const remember = (login, secret) => {
    try {
      if (secret) {
        localStorage.setItem(sessionKey, JSON.stringify({login: login || '', secret}))
        sessionStorage.removeItem(sessionKey)
      } else {
        localStorage.removeItem(sessionKey)
        sessionStorage.removeItem(sessionKey)
      }
    } catch {}
  }
  const recalled = () => {
    try {
      const raw = localStorage.getItem(sessionKey) || sessionStorage.getItem(sessionKey) || ''
      if (!raw) return {login: '', secret: ''}
      try {
        const o = JSON.parse(raw)
        if (o && typeof o.secret === 'string') return {login: validLogin(o.login || ''), secret: validSecret(o.secret)}
      } catch {}
      return {login: '', secret: validSecret(raw)}
    } catch { return {login: '', secret: ''} }
  }
  const time = (ms,full=false) => new Date(ms).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hour12:false,...(full?{day:'2-digit',month:'2-digit'}:{})})
  // The statement is requested only when opening a private panel, never persisted.
  const dayMs=86400000, dayOf=t=>new Date(t+7*3600000).toISOString().slice(0,10)
  const midnight=day=>Date.parse(day+'T00:00:00+07:00')
  const vnNow=()=>Date.now()+serverOffset
  const localDate=t=>dayOf(t).split('-').reverse().join('/')
  const span=ms=>{
    const m=Math.floor(ms/60000)
    return m<1&&ms>0?'Dưới 1 phút':(m>=60?Math.floor(m/60)+' giờ ':'')+(m%60)+' phút'
  }
  const clockSpan=(a,b)=>time(a)+' – '+time(b)+(dayOf(a)!==dayOf(b)?' ngày '+localDate(b):'')
  const when=t=>localDate(t)+' · '+time(t)
  const value=n=>money(n)||'Chưa chốt'
  const sum=(rows,get)=>rows.reduce((total,row)=>total+(get(row)??0),0)
  const part=(label,v)=>'<div class="book-pair"><span>'+escape(label)+'</span><strong>'+escape(v)+'</strong></div>'
  const tag=(label,tone='')=>'<span class="book-tag '+tone+'">'+escape(label)+'</span>'
  const more=(kind,list,limit)=>list.length>limit?'<button class="action book-more" type="button" data-more="'+kind+'">Xem thêm ('+(list.length-limit)+')</button>':''
  const setHTML=(id,html)=>{if($(id).innerHTML!==html)$(id).innerHTML=html}
  const selectors=[...$('panels').querySelectorAll('[data-panel]')]
  let panel='work',book=null,bookTime=0,range=1,stage='due',incomeLimit=12,payLimit=12
  let recentShifts=false
  function selectGroup(group,key,val){
    for(const b of $(group).querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset[key]===String(val)))
  }
  function clearPrivate(){
    book=null;bookTime=0;range=1;stage='due';incomeLimit=payLimit=12;recentShifts=false
    $('bookContent').hidden=true
    $('requestForm').reset();$('requestBox').open=false
    for(const id of ['shiftDay','historyDay']){$(id).value='';$(id).removeAttribute('min');$(id).removeAttribute('max')}
    for(const id of ['history','income','balance','payList','shiftList','shiftLength','bookLoading'])$(id).textContent=''
  }
  function selectPanel(key){
    panel=key
    const working=panel==='work'
    $('board').dataset.panel=panel
    $('workPage').hidden=!working
    $('personal').hidden=working
    $('incomePage').hidden=panel!=='income'
    $('shiftPage').hidden=panel!=='shifts'
    $('payPage').hidden=panel!=='pay'
    selectGroup('panels','panel',key)
    if(working)clearPrivate()
    updateMode()
  }
  function updateMode(){
    const count=offers.filter(stillOpen).length
    $('newCount').hidden=!count||panel==='work'
    $('newCount').textContent=count?String(count):''
    const elapsed=me?.status==='outside'?Math.max(0,vnNow()-me.since):0
    $('outsideWarning').hidden=elapsed<45*60000
    $('outsideWarning').textContent=elapsed<45*60000?'':'Đã đi đơn ngoài '+span(elapsed)+'. '+(currentOffer?'Nếu đã giao xong, hãy hoàn tất đơn trong mục Giao đơn.':'Nếu đã về, hãy báo Rảnh và xác nhận số đơn trong mục Giao đơn.')
  }
  for(const b of selectors)b.onclick=()=>{
    if(!me||request||pending||$('review').open||panel===b.dataset.panel)return
    selectPanel(b.dataset.panel)
    if(panel!=='work'){
      if(book)renderPersonal()
      else $('bookLoading').textContent='Đang lấy dữ liệu của bạn…'
      send('myBook')
    }
  }
  function renderPersonal(){
    if(!book||panel==='work')return
    $('bookContent').hidden=false
    $('bookLoading').textContent=''
    if(panel==='shifts'){showShifts();attendance()}
    if(panel==='income')showIncome()
    if(panel==='pay')showPayments()
  }
  function showShifts(){
    const awaitingApproval=s=>s.state==='pending'&&s.start>bookTime
    const day=dayOf(bookTime),future=book.shifts.filter(s=>awaitingApproval(s)||(s.state==='approved'&&s.end>bookTime)).sort((a,b)=>a.start-b.start)
    const past=book.shifts.filter(s=>!future.includes(s)).sort((a,b)=>b.updated-a.updated)
    const names={pending:'Chờ duyệt',approved:'Đã duyệt',rejected:'Không duyệt',cancelled:'Đã hủy'}
    const row=s=>'<div class="book-row"><div class="book-title"><b>'+localDate(s.start)+'</b>'+tag(s.state==='pending'&&!awaitingApproval(s)?'Quá hạn duyệt':names[s.state],awaitingApproval(s)?'amber':s.state==='approved'?'green':'')+'</div>'+
      '<p>'+(s.name?escape(s.name)+' · ':'')+clockSpan(s.start,s.end)+'</p>'+
      (awaitingApproval(s)?'<button type="button" data-work class="drop-shift" data-cancel-shift="'+escape(s.id)+'">Rút đăng ký</button>':'')+'</div>'
    setHTML('shiftList',(future.map(row).join('')||'<p class="blank">Chưa có ca sắp tới.</p>')+
      (past.length?'<button id="pastShifts" aria-expanded="'+recentShifts+'" type="button">'+(recentShifts?'Thu gọn lịch sử':'Lịch sử đăng ký')+' ('+past.length+')</button>'+(recentShifts?past.map(row).join(''):''):''))
    $('historyDay').min=dayOf(book.from)
    $('historyDay').max=day
    if(!$('historyDay').value||$('historyDay').value<$('historyDay').min)$('historyDay').value=day
    $('shiftDay').min=day
    $('shiftDay').max=dayOf(bookTime+90*dayMs)
    if(!$('shiftDay').value)$('shiftDay').value=dayOf(bookTime+dayMs)
    previewLength()
  }
  function attendance(){
    if(!book)return
    const start=midnight($('historyDay').value),stop=Math.min(start+dayMs,bookTime)
    if(!Number.isFinite(start)||start<book.from||start>bookTime){$('history').textContent='Chọn ngày trong 30 ngày gần nhất.';return}
    const entries=[...book.events].sort((a,b)=>a.at-b.at)
    const names={ryo:'Giao Ryo',outside:'Đơn ngoài',free:'Rảnh',break:'Nghỉ ngắn'}
    let total=0,working=0,away=0,rest=0,lines=''
    entries.forEach((e,i)=>{
      const a=Math.max(start,e.at),b=Math.min(stop,entries[i+1]?.at??stop)
      if(!names[e.status]||a>b||e.at>=start+dayMs||b<=start)return
      total+=b-a
      if(e.status==='break')rest+=b-a
      else if(e.status==='outside')away+=b-a
      else working+=b-a
      if(a===b&&i+1<entries.length)return
      const end=i===entries.length-1&&stop===bookTime?'hiện tại':b===start+dayMs?'24:00':time(b)
      lines+='<div class="book-pair log-entry"><span>'+time(a)+' – '+end+'</span><b>'+names[e.status]+'</b></div>'
    })
    setHTML('history',lines?'<div class="breakdown">'+part('Trong ca',span(total))+part('Rảnh và giao Ryo',span(working))+part('Đi đơn ngoài',span(away))+part('Nghỉ ngắn',span(rest))+'</div><h3>Diễn biến trong ngày</h3>'+lines:'<p class="blank">Chưa có giờ trực trong ngày này.</p>')
  }
  $('historyDay').onchange=attendance
  function shiftValues(){
    const date=$('shiftDay').value
    const at=id=>Date.parse(date+'T'+$(id).value+':00+07:00')
    const start=at('shiftStart')
    let end=at('shiftEnd')
    if(end<start)end+=dayMs
    return {start,end}
  }
  function previewLength(){
    const {start,end}=shiftValues()
    const msg=!Number.isFinite(end-start)?'Chọn ngày, giờ bắt đầu và kết thúc.':
      start<=vnNow()||start>vnNow()+90*dayMs?'Chọn giờ bắt đầu trong 90 ngày tới.':
      end-start<30*60000||end-start>16*3600000?'Ca phải dài từ 30 phút đến 16 giờ.':''
    $('shiftLength').textContent=msg||span(end-start)+(dayOf(start)!==dayOf(end)?' · Kết thúc vào hôm sau.':' · Giờ Việt Nam')
    $('shiftLength').classList.toggle('invalid',!!msg)
    return !msg
  }
  $('requestForm').oninput=previewLength
  $('requestForm').onsubmit=e=>{
    e.preventDefault()
    if(!previewLength()){tell($('shiftLength').textContent);return}
    const {start,end}=shiftValues()
    bookConfirm('shiftRequest',{start,end},'Đăng ký ca ngày '+localDate(start)+'?',clockSpan(start,end)+' · '+span(end-start)+'.\nCa cần được văn phòng duyệt. Bạn vẫn phải tự vào ca khi bắt đầu.','Đăng ký')
  }
  function showIncome(){
    const from=Math.max(book.from,midnight(dayOf(bookTime))-(range-1)*dayMs)
    const orders=book.orders.filter(o=>o.closed>=from)
    const done=orders.filter(o=>o.state==='done'),trips=book.outside.filter(t=>t.end>=from)
    const completed=trips.filter(t=>t.count>0)
    const paidFare=t=>Number.isFinite(t.offerFare)&&Number.isFinite(t.rate)
    const known=completed.filter(paidFare)
    const net=t=>t.offerFare-t.count*t.rate
    const manual=completed.length-known.length
    const missing=done.filter(o=>o.pay==null).length
    const pendingRates=completed.filter(t=>t.rate==null).length
    const pay=sum(done,o=>o.pay),outside=sum(known,net)
    const list=[...orders,...trips].sort((a,b)=>(b.closed??b.end)-(a.closed??a.end))
    selectGroup('bookRange','range',range)
    const rows=list.slice(0,incomeLimit).map(x=>{
      const trip=x.end!=null,closed=trip?x.count>0:x.state==='done'
      const title=trip?(x.offerRef?'Đơn ngoài · '+x.offerRef:'Tự nhận · '+x.count+' đơn'):'Ryo · '+x.ref
      const figure=trip?(paidFare(x)?money(net(x)):'Chưa rõ cước hoặc phí'):value(x.pay)
      return '<article class="book-row"><small>'+when(x.closed??x.end)+'</small><div class="book-title"><b>'+escape(title)+'</b>'+tag(closed?figure:'Đã hủy',closed?'green':'')+'</div>'+
        (closed&&trip?'<small>Cước khách trả '+(money(x.offerFare)||'chưa ghi')+' · Phí '+value(x.rate==null?null:x.rate*x.count)+'</small>':'')+'</article>'
    }).join('')
    setHTML('income','<section class="card book-block"><h2>Thu nhập đã biết</h2><small>'+localDate(from)+' – '+localDate(bookTime)+'</small>'+
      '<strong class="book-figure">'+money(pay+outside)+'</strong>'+
      part('Công riêng '+done.length+' đơn Ryo',money(pay))+
      part('Đơn ngoài sau phí ('+known.length+' chuyến)',money(outside))+
      '<small class="book-note">Chỉ cộng tiền công Ryo đã nhập và cước ngoài có đủ giá, phí. Không gồm COD, lương giờ hoặc công tính riêng khi chốt ca.</small>'+
      (missing||manual?'<p class="book-attention">Chưa tính '+[missing?missing+' đơn Ryo chưa chốt công':'',manual?manual+' chuyến ngoài thiếu cước hoặc phí':''].filter(Boolean).join(' và ')+'.</p>':'')+
      '<div class="book-fees">'+part('Tổng phí đơn ngoài đã biết',money(sum(completed,t=>t.rate*t.count)))+
        (pendingRates?'<small>'+pendingRates+' chuyến còn chờ chốt phí.</small>':'')+'<small>Gồm cả phí đã nộp. Xem số còn thiếu ở mục Bàn giao.</small></div></section>'+
      '<section class="card book-block"><h2>Lịch sử giao hàng</h2><small>Đơn Ryo có mã và chuyến ngoài đã kết thúc.</small>'+
      (rows||'<p class="blank">Chưa có chuyến nào trong kỳ.</p>')+more('income',list,incomeLimit)+'</section>')
  }
  $('bookRange').onclick=e=>{
    const b=e.target.closest('[data-range]')
    if(b&&book){range=Number(b.dataset.range);incomeLimit=12;showIncome()}
  }
  function payments(){
    const rows=book.orders.filter(o=>o.state==='done').map(o=>({
      name:'COD · '+o.ref,at:o.closed,amount:o.cod,ref:o.ref,paid:o.paidAt,received:o.settled,rejected:o.rejectedAt
    }))
    for(const t of book.outside)if(t.count>0)rows.push({
      name:'Phí ngoài · '+(t.offerRef||t.count+' đơn tự đi'),at:t.end,amount:t.rate==null?null:t.count*t.rate,
      trip:t.id,paid:t.paidAt,received:t.collected,rejected:t.rejectedAt
    })
    return rows.filter(r=>r.amount!==0).map(r=>({...r,stage:r.received!=null?'closed':r.paid!=null?'waiting':'due'})).sort((a,b)=>b.at-a.at)
  }
  function showPayments(){
    const rows=payments(),list=rows.filter(r=>r.stage===stage),due=rows.filter(r=>r.stage==='due')
    const total=(group,cod)=>money(sum(rows.filter(r=>r.stage===group&&!!r.ref===cod),r=>r.amount))
    const missing=due.filter(r=>r.amount==null).length
    selectGroup('payRange','stage',stage)
    setHTML('balance','<section class="card book-block"><h2>Đối chiếu với văn phòng</h2>'+
      '<div class="account-table"><div></div><b>COD</b><b>Phí ngoài</b>'+
      '<span>Cần nộp</span><strong>'+total('due',true)+'</strong><strong>'+total('due',false)+'</strong>'+
      '<span>Chờ xác nhận</span><b>'+total('waiting',true)+'</b><b>'+total('waiting',false)+'</b></div>'+
      (missing?'<small class="book-attention">'+missing+' khoản chưa chốt số tiền, chưa tính vào tổng.</small>':'')+
      '<small>Gồm cả khoản cũ chưa chốt. Khi đã giao tiền, bấm báo bên dưới để văn phòng kiểm tra. Chỉ kết thúc đối soát khi văn phòng xác nhận.</small></section>')
    const titles={due:'Khoản chưa báo nộp',waiting:'Đã báo nộp',closed:'Đã thu · 30 ngày'}
    const details=list.slice(0,payLimit).map(r=>{
      const att=r.ref?'ref="'+escape(r.ref)+'"':'trip="'+escape(r.trip)+'"'
      const note=r.received!=null?'Văn phòng đã thu '+when(r.received):r.paid!=null?'Bạn đã báo '+when(r.paid):r.rejected!=null?'Văn phòng chưa xác nhận. Kiểm tra lại trước khi báo nộp.':''
      return '<article class="book-row"><small>'+when(r.at)+'</small><div class="book-title"><b>'+escape(r.name)+'</b><strong>'+value(r.amount)+'</strong></div>'+
       (note?'<small class="'+(r.stage==='due'?'invalid':'')+'">'+note+'</small>':'')+
       (stage==='due'&&r.amount>0?'<button type="button" class="action report-money" data-work data-report-'+att+'>Báo đã nộp '+money(r.amount)+'</button>':'')+'</article>'
    }).join('')
    setHTML('payList','<h2>'+titles[stage]+' ('+list.length+')</h2>'+
       (stage==='closed'?'<small>Theo ngày hoàn tất giao hàng.</small>':'')+
       (details||'<p class="blank">Không có khoản nào trong mục này.</p>')+more('pay',list,payLimit))
  }
  $('payRange').onclick=e=>{
    const b=e.target.closest('[data-stage]')
    if(b&&book){stage=b.dataset.stage;payLimit=12;showPayments();lock()}
  }
  $('bookContent').onclick=e=>{
    const b=e.target.closest('button')
    if(!b||!book||b.disabled)return
    if(b.id==='pastShifts'){recentShifts=!recentShifts;showShifts();lock();return}
    if(b.dataset.more){
      if(b.dataset.more==='income'){incomeLimit+=12;showIncome()}
      else{payLimit+=12;showPayments();lock()}
    }
    if(b.dataset.cancelShift){
      const item=book.shifts.find(s=>s.id===b.dataset.cancelShift)
      if(item)bookConfirm('shiftCancel',{shift:item.id},'Rút đăng ký ca?',localDate(item.start)+' · '+clockSpan(item.start,item.end)+'.','Rút đăng ký')
    }
    const {reportRef,reportTrip}=b.dataset
    if(!reportRef&&!reportTrip)return
    const r=payments().find(x=>reportRef?x.ref===reportRef:x.trip===reportTrip)
    if(!r||r.stage!=='due'||!(r.amount>0))return
    bookConfirm('reportPaid',{amount:r.amount,...(r.ref?{ref:r.ref}:{trip:r.trip})},
      'Đã nộp '+money(r.amount)+'?',r.name+' · '+when(r.at)+'\nChỉ báo sau khi đã giao đủ số tiền này. Hệ thống không chuyển tiền. Văn phòng sẽ xác nhận riêng.','Báo đã nộp')
  }
  function bookConfirm(action,fields,title,body,submit){
    if(!me||request||pending||unsure||!book||book.driverVersion!==me.version||$('review').open)return
    const payload={id:me.id,version:book.driverVersion,...fields}
    confirmChange(title,body,submit,()=>{
      if(!me||me.version!==payload.version||pending||unsure||request)return
      send(action,payload)
    })
  }
  function tell(message='',ok=false){
    clearTimeout(timer)
    $('notice').textContent=message
    $('notice').dataset.ok=String(ok)
    $('notice').hidden=!message
    if(ok) timer=setTimeout(()=>tell(),3700)
  }
  function lock(){
    const busy=Boolean(request)
    for(const b of selectors)b.disabled=busy||!!pending
    $('enter').disabled=busy
    $('enter').textContent=busy?'Đang kiểm tra…':'Đăng nhập'
    $('who').disabled=busy
    $('code').disabled=busy
    $('paste').disabled=busy
    $('refresh').disabled=busy
    $('accept').disabled=busy
    if(reviewing)$('confirm').disabled=busy||!!pending||unsure
    for(const b of document.querySelectorAll('[data-work]'))b.disabled=busy||!!pending||unsure
    if(me)$('ref').disabled=!!pending||unsure
  }
  function reset(message){
    request?.abort();request=null
    window.ryoAlerts?.end()
    seenOffers.clear()
    if($('review').open)$('review').close()
    token='';loginName='';remember('');me=null;pending=null;unsure=false;ask=null
    clearOffers()
    selectPanel('work')
    $('board').hidden=true;$('logout').hidden=true;$('login').hidden=false
    $('code').value='';$('who').value='';$('ref').value='';$('conflict').hidden=true
    for(const field of ['driverName','count','outsideCount','activeRef','reviewBody','reviewTitle','changed'])$(field).textContent=''
    tell(message);lock()
  }
  function clearOffers(){
    clearTimeout(expiryTimer)
    reviewing=null;currentOffer=null;offers=[];lastList=''
    $('currentOffer').hidden=$('offers').hidden=$('offerPrivate').hidden=$('offerContacts').hidden=true
    $('deliveryInfo').textContent=$('offerDetails').textContent=$('offerContacts').textContent=$('offerList').textContent=''
  }
  function itinerary(o,available){
    const net=earnings(o)
    const netRow=net==null?'':'<div class="offer-net'+(net<0?' net-warning':'')+'">Bạn thực nhận<b>'+money(net)+'</b>'+
      (net<0?'<span>Phí cao hơn cước. Hãy kiểm tra lại với điều phối.</span>':'')+'</div>'
    const deadline=available?'<span>Nhận trước '+new Date(o.expires).toLocaleTimeString('vi-VN',{hour12:false,timeZone:'Asia/Ho_Chi_Minh'})+'</span>':''
    const priority=available&&Number.isFinite(o.priorityUntil)&&o.priorityUntil>Date.now()+serverOffset
      ?'<div class="offer-priority"><b>Ưu tiên nhận đơn</b><span data-priority-until="'+o.priorityUntil+'"></span></div>':''
    return priority+'<div class="offer-meta"><b>'+escape(o.ref)+'</b>'+deadline+'</div>'+
      '<dl class="itinerary"><dt>Lấy</dt><dd>'+escape(o.from)+'</dd><dt>Giao</dt><dd>'+escape(o.to)+'</dd></dl>'+
      (o.contents?'<div class="offer-contents"><small>Cần mua</small><p>'+escape(o.contents)+'</p></div>':'')+
      '<div class="offer-price"><div>Khách trả bạn<b>'+fare(o)+'</b></div><div>Phí nộp Ryo<b>'+rate(o)+'</b></div>'+netRow+'</div>'
  }
  function contactLinks(o){
    const row=(label,n)=>{
      if(!n)return ''
      const digits=String(n).replace(/\D/g,'')
      if(!/^\d{8,15}$/.test(digits))return ''
      return '<a class="call-party" href="tel:'+digits+'"><svg aria-hidden="true"><use href="#phone"/></svg>'+escape(label)+'<b>'+escape(prettyPhone(digits))+'</b></a>'
    }
    return row('SĐT người gửi',o.senderPhone)+row('SĐT người nhận',o.receiverPhone)
  }
  function updatePriority(){
    for(const node of $('offerList').querySelectorAll('[data-priority-until]')){
      const seconds=Math.ceil((Number(node.dataset.priorityUntil)-Date.now()-serverOffset)/1000)
      if(seconds<=0)node.parentElement.remove()
      else node.textContent='Còn '+seconds+' giây'
    }
  }
  function stillOpen(o){return o.expires>Date.now()+serverOffset}
  function closeDialog(){
    ask=null;reviewing=null
    if($('review').open)$('review').close()
    $('reviewBody').textContent=$('reviewTitle').textContent=''
  }
  function removeExpired(){
    if(!offers.length)return
    offers=offers.filter(stillOpen)
    if(reviewing?.take&&!stillOpen(reviewing.offer)){
      closeDialog()
      tell('Đã hết thời gian nhận đơn này. Hãy chọn đơn khác.')
    }
    drawList()
  }
  function drawList(newIds){
    clearTimeout(expiryTimer)
    if(offers.length){
      const first=offers.reduce((ms,o)=>Math.min(ms,o.expires),Infinity)
      expiryTimer=setTimeout(removeExpired,Math.max(1,first-Date.now()-serverOffset))
    }
    if($('offerCount').textContent!==String(offers.length))$('offerCount').textContent=String(offers.length)
    $('offerEmpty').hidden=!!offers.length
    const markup=offers.map(o=>'<article class="card delivery">'+itinerary(o,true)+
      '<button type="button" data-work class="action main" data-offer-take="'+escape(o.id)+'" aria-label="Nhận đơn '+escape(o.ref)+'">Nhận đơn</button></article>').join('')
    if(lastList!==markup){
      lastList=markup
      $('offerList').innerHTML=markup
      if(newIds?.size)for(const b of $('offerList').querySelectorAll('[data-offer-take]')){
        if(newIds.has(b.dataset.offerTake))b.closest('article').classList.add('arrived')
      }
    }
    updatePriority();updateMode()
  }
  function drawOffers(result){
    serverOffset=Number.isFinite(result.now)?result.now-Date.now():0
    currentOffer=result.currentOffer||null
    const available=!currentOffer&&me.status==='free'&&!me.active?.ref
    // Keep a short in-memory record through status changes, never across logins.
    for(const [id,expires] of seenOffers)if(expires<=result.now)seenOffers.delete(id)
    offers=available&&Array.isArray(result.offers)?result.offers.filter(stillOpen):[]
    const added=new Set(offers.filter(o=>!seenOffers.has(o.id)).map(o=>String(o.id)))
    for(const o of offers)seenOffers.set(o.id,o.expires)
    $('offers').hidden=!available
    $('controls').hidden=!!currentOffer
    $('currentOffer').hidden=!currentOffer
    const route=currentOffer?itinerary(currentOffer,false):''
    if($('deliveryInfo').innerHTML!==route)$('deliveryInfo').innerHTML=route
    const phones=currentOffer?contactLinks(currentOffer):''
    $('offerContacts').hidden=!phones
    if($('offerContacts').innerHTML!==phones)$('offerContacts').innerHTML=phones
    $('offerPrivate').hidden=!currentOffer?.details
    const details=currentOffer?.details||''
    if($('offerDetails').textContent!==details)$('offerDetails').textContent=details
    drawList(added)
    return added.size
  }
  function offerMessage(action,o){
    if(action==='offerCancel')return ['Hủy đơn '+o.ref+'?','Chuyến này sẽ được ghi nhận là đã hủy. Bạn không phải nộp phí và không được cộng đơn hoàn tất.','Hủy đơn']
    const net=earnings(o)
    const fee=(money(o.rate)?'Phí nộp Ryo khi hoàn tất là '+rate(o)+'.':'Điều phối sẽ xác nhận phí nộp Ryo sau.')+
      (net==null?'':'\nBạn thực nhận '+money(net)+'.')+(net<0?' Phí cao hơn cước. Hãy kiểm tra lại với điều phối.':'')
    if(action==='offerFinish')return ['Đã giao xong đơn '+o.ref+'?','Xác nhận để cộng 1 đơn ngoài hôm nay. '+fee,'Hoàn tất']
    const price=money(o.fare)?'Khách trả bạn '+fare(o)+'.':'Chưa có giá khách trả.'
    return ['Nhận đơn '+o.ref+'?',o.from+' → '+o.to+(o.contents?'\nCần mua: '+o.contents:'')+'\n'+price+' '+fee+
      ($('ref').value.trim()?'\nMã đơn Ryo đang nhập sẽ được xóa nếu nhận thành công.':''),'Nhận đơn']
  }
  function offerAction(action,o){
    if(!me||!o||request||pending||unsure||$('review').open)return
    const take=action==='offerTake'
    if(take&&(!stillOpen(o)||me.status!=='free'||currentOffer)){
      tell('Đơn đã hết hạn hoặc không còn nhận được. Hãy xem danh sách mới.')
      send('me');return
    }
    const payload={offerId:o.id,id:me.id,version:me.version}
    const [title,body,label]=offerMessage(action,o)
    const submit=()=>{
      if(!me||request||pending||unsure)return
      if(me.version!==payload.version||(take?!stillOpen(o)||!offers.some(item=>item.id===o.id):currentOffer?.id!==o.id)){
        tell('Đơn đã thay đổi hoặc hết hạn. Vui lòng kiểm tra lại.')
        send('me');return
      }
      send(action,payload)
    }
    confirmChange(title,body,label,submit)
    if($('review').open){
      reviewing={take,offer:o}
      $('confirm').classList.toggle('end',action==='offerCancel')
    }
  }
  $('offerList').onclick=e=>{
    const b=e.target.closest('[data-offer-take]')
    if(b)offerAction('offerTake',offers.find(o=>String(o.id)===b.dataset.offerTake))
  }
  $('offerFinish').onclick=()=>offerAction('offerFinish',currentOffer)
  $('offerCancel').onclick=()=>offerAction('offerCancel',currentOffer)
  function display(result){
    me=result.driver
    pending=null;unsure=false
    const s=me.status, active=!!me.active?.ref, off=s==='off'
    $('board').hidden=false;$('logout').hidden=false;$('login').hidden=true;$('conflict').hidden=true
    $('board').dataset.panel=panel
    $('driverName').textContent=me.name
    $('board').dataset.mode=s
    $('count').textContent=String(me.today)
    $('outsideCount').textContent=String(me.outsideToday??0)
    $('current').textContent=labels[s]
    $('since').textContent=me.since?'Từ '+time(me.since,true):'Giờ Việt Nam'
    $('synced').textContent='Cập nhật '+time(result.now)+' · giờ VN'
    $('activeOrder').hidden=!active
    $('activeRef').textContent=active?me.active.ref:''
    $('done').hidden=!active
    $('job').hidden=active||s!=='free'
    $('free').hidden=active||s==='free'
    $('free').querySelector('span').textContent=off?'Vào ca':'Rảnh'
    for(const key of ['outside','break','off'])$(key).hidden=active||off||s===key
    const arrived=drawOffers(result)
    if(panel!=='work'&&result.book){
      book={...result.book,driverVersion:me.version}
      bookTime=result.now
      renderPersonal()
    }
    return arrived
  }
  function checkCount(){
    const str=$('tripCount').value.trim()
    const n=Number(str)
    const valid=/^\d{1,2}$/.test(str)&&Number.isInteger(n)&&n>=0&&n<=30
    $('minus').disabled=valid&&n===0
    $('plus').disabled=valid&&n===30
    $('confirm').disabled=!valid
    $('confirm').textContent=!valid?'Nhập số đơn':n===0?'Xác nhận hủy':'Ghi '+n+' đơn'
    $('tripHint').textContent=!str?'Nhập số đơn vừa giao trong chuyến này (0 nếu hủy).':!valid?'Nhập số nguyên từ 0 đến 30.':n===0?'Chuyến này sẽ được ghi nhận là đã hủy, không cộng đơn hoàn tất.':'Ghi '+n+' đơn của chuyến vừa xong, không phải cả ngày.'
    $('tripHint').classList.toggle('warning-text',!valid||n===0)
    return valid?n:null
  }
  $('tripCount').oninput=checkCount
  for(const [id,delta] of [['plus',1],['minus',-1]])$(id).onclick=()=>{
    $('tripCount').value=String(Math.max(0,Math.min(30,Math.floor(Number($('tripCount').value)||0)+delta)))
    checkCount()
  }
  function confirmChange(title,body,yes,callback,counting=false){
    $('confirm').classList.remove('end')
    $('trip').hidden=!counting
    $('confirm').disabled=false
    if(typeof $('review').showModal!=='function'){
      if(counting){
        const raw=window.prompt(body+' Nhập số đơn vừa giao từ 0 đến 30. Để trống rồi hủy nếu chưa xong.','')
        if(raw===null)return
        $('tripCount').value=raw
        const count=checkCount()
        if(count===null){tell('Nhập số nguyên từ 0 đến 30.');return}
        if(window.confirm(count?'Xác nhận ghi '+count+' đơn chuyến này?':'Xác nhận ghi nhận chuyến đã hủy?'))callback(count)
        return
      }
      if(window.confirm(title+'\n\n'+body))callback()
      return
    }
    $('reviewTitle').textContent=title;$('reviewBody').textContent=body
    $('confirm').textContent=yes;ask=callback
    if(counting){$('tripCount').value='';checkCount()}
    $('review').showModal()
  }
  function acceptLatest(){
    if(!pending)return
    const existing=$('ref').value
    display(pending)
    if(panel!=='work'&&book?.driverVersion!==me.version)send('myBook')
    lock()
    if(existing && $('job').hidden){
      $('ref').value=''
      tell('Trạng thái mới chưa cho phép nhận chuyến. Hãy kiểm tra mã đơn khi sẵn sàng.')
    }else tell(existing?'Đã giữ lại mã bạn nhập. Hãy kiểm tra lại trước khi xác nhận.':'Đã cập nhật trạng thái.',!existing)
  }
  async function send(action,extra={},secret=token,afterConflict=''){
    if(!secret||request)return
    const ctrl=new AbortController()
    const forBook=['myBook','shiftRequest','shiftCancel','reportPaid'].includes(action)
    const work=action!=='me'&&action!=='myBook'
    const isOffer=action.startsWith('offer')
    const signing=!me
    request=ctrl;lock()
    const deadline=setTimeout(()=>ctrl.abort(),18000)
    let reconcile=false,retryNotice='',refreshBook=false
    try{
      const response=await fetch('/api/shipper',{
        method:'POST',mode:'same-origin',redirect:'error',cache:'no-store',referrerPolicy:'same-origin',
        signal:ctrl.signal,headers:{'Content-Type':'application/json','X-Ryo-Dispatch':'1'},
        body:JSON.stringify({action,code:secret,...(loginName?{login:loginName}:{}),...extra})
      })
      const result=await response.json().catch(()=>null)
      if(request!==ctrl)return
      if(response.status===401){reset('Mật khẩu hoặc tên đăng nhập chưa đúng. Kiểm tra lại hoặc liên hệ điều phối viên.');return}
      if(!response.ok||!result?.driver||!Object.hasOwn(labels,result.driver.status)||(forBook&&!result.book)){
        if(forBook&&!book)$('bookLoading').textContent='Chưa tải được dữ liệu cá nhân. Vui lòng làm mới.'
        const msg=typeof result?.error==='string'?result.error:'Chưa nhận được dữ liệu hợp lệ từ máy chủ.'
        if(work && (response.status===409 || response.status>=500 || !result?.error || isOffer)){
          unsure=true;reconcile=response.status===409||isOffer
          if(isOffer||forBook)retryNotice=msg
        }
        if(reviewing)closeDialog()
        tell(msg+(unsure?' Làm mới trước khi tiếp tục.':''))
        return
      }
      const d=result.driver
      if(forBook){
        // Book replies deliberately omit addresses and offers. Only retain
        // existing offers while the driver has the same current assignment.
        const sameTask=me&&me.status===d.status&&me.since===d.since
        result.currentOffer=sameTask?currentOffer:null
        result.offers=sameTask?offers:[]
        if(!sameTask)reconcile=true
      }
      if(me && d.id!==me.id){reset('Thông tin tài xế đã thay đổi. Vui lòng đăng nhập lại.');return}
      if(signing){
        token=secret;remember(loginName,secret);$('code').value='';$('who').value=''
        window.ryoAlerts?.begin(secret,refresh,loginName)
      }
      // Never apply a status action to a version that the driver has not seen.
      const changed=me&&(d.version!==me.version||d.status!==me.status||d.active?.ref!==me.active?.ref||result.currentOffer?.id!==currentOffer?.id)
      let closedReview=''
      if(reviewing){
        const {take,offer}=reviewing
        if(changed||(take&&!(result.offers||[]).some(o=>o.id===offer.id&&o.expires>result.now))){
          closeDialog()
          closedReview=take?'Đơn này không còn nhận được hoặc trạng thái của bạn đã đổi. Hãy kiểm tra danh sách mới.':'Đơn vừa được cập nhật. Hãy kiểm tra trạng thái mới.'
        }
      }
      if(!work && changed && (pending||$('ref').value.trim()||document.activeElement===$('ref')||$('review').open||unsure)){
        if($('review').open)closeDialog()
        clearOffers()
        pending=result
        $('changed').textContent='Điều phối hiện ghi nhận “'+labels[d.status]+'”'+(d.active?.ref?' cho đơn '+d.active.ref:'')+'. Kiểm tra trước khi tiếp tục.'
        $('conflict').hidden=false
        tell('Có thay đổi mới. Thao tác trước chưa được gửi lại.')
        return
      }
      if(work&&!forBook)$('ref').value=''
      const rechecking=unsure
      if(action==='reportPaid'){stage='waiting';payLimit=12}
      if(action==='shiftRequest')$('requestBox').open=false
      const arrived=display(result)
      refreshBook=panel!=='work'&&!forBook&&(!book||book.driverVersion!==me.version||result.now-bookTime>=30000)
      if(forBook&&work)reconcile=true
      if(work){
        const n=extra.count
        tell(action==='status'&&Number.isInteger(n)
          ?(n?'Đã ghi '+n+' đơn chuyến này. Hôm nay tổng '+(d.outsideToday??0)+' đơn ngoài.':'Đã ghi nhận hủy chuyến. Không cộng đơn.')
          :({
        reportPaid:'Đã báo nộp tiền. Vui lòng chờ văn phòng xác nhận.',
        shiftRequest:'Đã đăng ký ca. Vui lòng chờ văn phòng duyệt.',
        shiftCancel:'Đã rút đăng ký ca.',
        done:'Đã ghi nhận hoàn tất đơn.',
        offerTake:'Bạn đã nhận đơn. Xem thông tin giao hàng bên dưới.',
        offerFinish:'Đã ghi nhận 1 đơn ngoài. Bạn đã trở lại trạng thái rảnh.',
        offerCancel:'Đã hủy đơn. Không tính phí cho chuyến này.'
      })[action]||'Đã cập nhật trạng thái.',true)
      }
      else if(afterConflict||closedReview)tell(afterConflict||closedReview)
      else if(arrived&&!signing&&!document.hidden&&!$('review').open){
        tell('Có '+arrived+' đơn ngoài mới. Chỉ thao tác khi đã dừng xe.',true)
        if(window.ryoAlerts)window.ryoAlerts.arrived()
        else try{navigator.vibrate?.(90)}catch{}
      }
      else if(signing||changed||rechecking||!$('notice').dataset.ok||$('notice').dataset.ok==='false')tell()
    }catch{
      if(request!==ctrl)return
      if(reviewing)closeDialog()
      if(work)unsure=true
      if(forBook&&!book)$('bookLoading').textContent='Chưa tải được dữ liệu cá nhân. Vui lòng làm mới.'
      tell(work?'Chưa xác nhận thao tác. Bấm Làm mới kiểm tra trước khi thử lại.':'Chưa kết nối được máy chủ. Hãy kiểm tra mạng và thử lại.')
    }finally{
      clearTimeout(deadline)
      if(request===ctrl){request=null;lock();if(reconcile)send('me',{},token,retryNotice);else if(refreshBook)send('myBook')}
    }
  }
  function setStatus(status,ref=''){
    if(!me||pending||unsure||request||me.active?.ref||currentOffer)return
    if(me.status==='off' && status!=='free'||status==='ryo'&&me.status!=='free')return
    const payload={id:me.id,version:me.version,status,...(ref?{ref}:{})}
    if(me.status==='outside'){
      const elapsed=Math.max(0,vnNow()-me.since)
      let body='Nhập số đơn vừa giao trong chuyến này, không phải cả ngày. Sau xác nhận, trạng thái là “'+labels[status]+'”.'
      if(elapsed>=45*60000)body='Chuyến này đã '+span(elapsed)+'. '+body
      return confirmChange('Kết thúc chuyến ngoài?',body,'Nhập số đơn',count=>send('status',{...payload,count}),true)
    }
    const submit=()=>send('status',payload)
    if(status==='off')return confirmChange('Kết thúc ca?','Bạn sẽ ngừng nhận đơn cho đến khi vào ca trở lại.','Kết thúc ca',submit)
    if(status==='ryo'&&!ref)return confirmChange('Báo bận không kèm mã đơn?','Chuyến này sẽ không được tính vào số đơn hoàn tất.','Báo bận',submit)
    if(status!=='ryo'&&$('ref').value.trim())return confirmChange('Bỏ mã đơn đang nhập?','Mã chưa nhận sẽ bị xóa.','Tiếp tục',submit)
    submit()
  }
  $('signin').addEventListener('submit',e=>{
    e.preventDefault()
    loginName=validLogin($('who').value)
    const value=validSecret($('code').value)
    if(!loginName){tell('Nhập tên đăng nhập.');$('who').focus();return}
    if(!value){tell('Mật khẩu 8–80 ký tự.');$('code').focus();return}
    tell();send('me',{},value)
  })
  $('paste').onclick=async()=>{
    try{
      const clipboard=(await navigator.clipboard.readText()).trim()
      if(me||request)return
      const value=validSecret(clipboard)
      if(!value){tell('Dán mật khẩu 8–80 ký tự.');return}
      $('code').value=value;tell('Đã dán mật khẩu. Bấm Đăng nhập để tiếp tục.',true)
    }catch{$('code').focus();tell('Nhấn giữ trong ô mật khẩu rồi chọn Dán.')}
  }
  $('job').addEventListener('submit',e=>{
    e.preventDefault()
    const ref=$('ref').value.trim()
    if(ref&&!references.test(ref)){tell('Mã đơn tối đa 40 ký tự, bắt đầu bằng chữ hoặc số. Chỉ dùng thêm dấu gạch ngang và gạch dưới.');$('ref').focus();return}
    setStatus('ryo',ref)
  })
  for(const key of ['free','outside','break','off'])$(key).onclick=()=>setStatus(key)
  $('done').onclick=()=>{
    if(!me?.active?.ref||request||pending||unsure)return
    const payload={id:me.id,version:me.version,ref:me.active.ref}
    confirmChange('Đã giao xong đơn '+payload.ref+'?','Xác nhận để ghi nhận một đơn hoàn tất cho bạn.','Hoàn tất',()=>send('done',payload))
  }
  $('logout').onclick=()=>confirmChange('Đăng xuất trên thiết bị này?','Đăng xuất xóa mã khỏi thẻ này và tắt báo nền trên thiết bị. Nếu ngừng làm việc, hãy kết thúc ca trước.','Đăng xuất',()=>reset(''))
  $('review').oncancel=closeDialog
  $('cancel').onclick=closeDialog
  $('confirm').onclick=()=>{
    if(reviewing&&(request||pending||unsure))return
    const count=$('trip').hidden?undefined:checkCount()
    if(count===null)return
    const callback=ask;closeDialog();callback?.(count)
  }
  $('accept').onclick=acceptLatest
  $('refresh').onclick=()=>send(panel==='work'||pending?'me':'myBook')
  function refresh(){
    if(me&&token&&!document.hidden&&!request&&(!$('review').open||reviewing))send('me')
  }
  document.addEventListener('visibilitychange',refresh)
  window.addEventListener('pageshow',e=>{if(e.persisted)refresh()})
  const watching=()=>me?.status==='free'||!!currentOffer
  setInterval(()=>{if(offers.length&&!document.hidden)updatePriority()},1000)
  setInterval(()=>{if(watching())refresh()},8000)
  setInterval(()=>{if(!watching())refresh()},30000)
  if(/zalo|; wv\)/i.test(navigator.userAgent))$('browser').hidden=false
  try{
    const saved=recalled()
    if(saved.secret){loginName=saved.login;send('me',{},saved.secret)}
  }catch{}
})()

