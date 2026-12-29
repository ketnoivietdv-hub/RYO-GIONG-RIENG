/* Bảng điều phối riêng. Dữ liệu điều hành chỉ tồn tại trong phiên xem. */
;(() => {
  'use strict'
  const states = {free:'Rảnh', ryo:'Đang giao Ryo', outside:'Đi đơn ngoài', break:'Tạm nghỉ', off:'Ngoài ca', locked:'Đã khóa'}
  const orderStates = {active:'Đang giao', done:'Đã giao', cancelled:'Đã hủy'}
  const labels={glance:'Tổng quan',board:'Điều phối',offers:'Tạo đơn',shifts:'Lịch ca',orders:'Đơn & COD',outside:'Đơn ngoài',pricing:'Bảng giá',receipts:'Đối soát',report:'Bảng kê',commission:'Hoa hồng',payroll:'Chấm công',cashbook:'Thu chi',teams:'Phân quyền',history:'Nhật ký'}
  const glyphs={glance:'layout-dashboard',board:'layout-grid',offers:'plus',shifts:'calendar-clock',orders:'package',outside:'route',pricing:'settings-2',receipts:'file-check',report:'calendar-range',commission:'badge-check',payroll:'clock',cashbook:'panels-top-left',teams:'shield-check',history:'notebook-tabs'}
  const money = n => n == null ? 'Chưa nhập' : n.toLocaleString('vi-VN')+' ₫'
  const fmtTime = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'})
  const fmtDay = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'})
  const dateTime = n => fmtTime.format(n)+' · '+fmtDay.format(n)
  const duration = n => {
    const m = Math.floor(Math.max(0,n)/60000)
    if (!m) return 'Vừa đổi'
    return (m>=60?Math.floor(m/60)+' giờ ':'')+(m%60?m%60+' phút':'')
  }
  const folded = str => str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/g,'d')
  const getState = d => d.enabled ? d.status : 'locked'
  const active = d => d.orders.find(o=>o.state==='active')
  const due = o => o.state==='done' && !o.settled && o.cod > 0
  const missing = o => o.state!=='cancelled' && (o.fee == null || o.cod == null)
  const fail = s => { throw Error(s) }
  const button = (action,label,glyph='',style='btn',id='',ref='',extra='') =>
    `<button type="button" class="${style}" data-fleet="${esc(action)}" data-id="${esc(id)}" data-ref="${esc(ref)}" ${extra}>${glyph?icon(glyph,17):''}${esc(label)}</button>`
  const dismiss = label => button('close',label||'Đóng')
  const input = (label,id,value='',placeholder='',max=48,attrs='') =>
    field(label,`<input id="fl-${id}" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="${max}" autocomplete="off" ${attrs}>`)
  const costField = (title,key,v,ph='0') => input(title,key,v==null?'':v.toLocaleString('vi-VN'),ph,18,'inputmode="numeric"')
  const amount = (key,optional=false) => {
    let raw = $('#fl-'+key).value.trim()
    if (!raw && optional) return null
    if (/^\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(raw)) raw=raw.replace(/\D/g,'')
    if (!/^\d+$/.test(raw) || !Number.isSafeInteger(+raw)) fail('Nhập số tiền bằng đồng, dùng số nguyên từ 0. Nếu không thu hộ, nhập 0.')
    return +raw
  }
  function safeLink(raw) {
    try {
      const url = new URL(raw)
      if (url.protocol==='https:' && !url.username && !url.password) return url.href
    } catch { /* Trang shipper đang riêng tư. */ }
    return ''
  }

  function driverCard(d,now,rosterManagers) {
    const st = getState(d), live = active(d)
    const initials = d.name.trim().split(/\s+/).slice(-2).map(s=>s.charAt(0)).join('').toUpperCase()
    const buttonFor = (action,text,glyph,style='btn sm') => button(action,text,glyph,style,d.id,live?.ref)
    const menu = button('manage','','ellipsis','ic',d.id,'','aria-label="Quản lý '+esc(d.name)+'"')
    const stateTime = d.since && st!=='locked'
      ? `<small title="${dateTime(d.since)}">Từ ${fmtTime.format(d.since)} · ${duration(now-d.since)}</small>`
      : '<small>Đã ngừng truy cập</small>'
    let actions
    if (d.offerRef) actions = button('tab','Xem đơn đang giao','package','btn sm soft','offers')
    else if (live) actions = buttonFor('done','Hoàn tất','check','btn sm primary')+buttonFor('edit','Sửa đơn','pen-line')+buttonFor('erase','Xóa đơn','','link red')
    else if (!d.enabled) actions = buttonFor('enable','Mở khóa','lock-keyhole','btn sm soft')+buttonFor('purge','Xóa hẳn','trash','link red')
    else if (st==='off') actions = buttonFor('start','Vào ca','clock','btn sm soft')
    else actions = (st==='free' ? buttonFor('assign','Giao đơn','package','btn sm primary') : buttonFor('ready','Báo rảnh','check','btn sm soft'))+buttonFor('status','Đổi trạng thái','refresh-cw')
    const trips = (d.outside||[]).filter(t=>local(t.end).slice(0,10)===local(now).slice(0,10))
    const walked=trips.filter(t=>!t.offerRef).reduce((n,t)=>n+t.count,0)
    const sent=trips.filter(t=>t.offerRef).reduce((n,t)=>n+t.count,0)
    const missingRate=trips.filter(t=>t.rate==null).reduce((n,t)=>n+t.count,0)
    const walkedDebt=trips.filter(t=>!t.offerRef&&!t.collected&&t.rate).reduce((n,t)=>n+t.count*t.rate,0)
    const sentDebt=trips.filter(t=>t.offerRef&&!t.collected&&t.rate).reduce((n,t)=>n+t.count*t.rate,0)
    const debt = d.orders.filter(due).reduce((v,o)=>v+o.cod,0)
    const todayBits=[st==='outside'&&!d.offerRef?'Chưa ghi số đơn lượt này':'',walked?walked+' đơn tự đi':'',sent?sent+' đơn VP':'',walkedDebt?'phí tự đi còn '+money(walkedDebt):'',sentDebt?'phí VP còn '+money(sentDebt):'',missingRate?missingRate+' đơn chưa chốt phí':'',trips.some(t=>!t.count)?'Có chuyến 0 đơn':''].filter(Boolean)
    return `<article class="card fl-driver${st==='outside'&&now-d.since>=2700000?' flagged':''}">
      ${st==='outside'&&now-d.since>=2700000?'<div class="ops-flag">'+icon('timer',16)+'Cần kiểm tra · '+duration(now-d.since)+'</div>':''}
      <div class="row"><span class="initials">${esc(initials)}</span><div class="grow"><h3>${esc(d.name)}</h3>${stateTime}</div>${menu}</div>
      ${window.ryoCommission?.roster?.(d,rosterManagers)||''}
      <div class="wrap fl-state"><span class="pill fl-${st}"><i class="dot"></i>${states[st]}</span>
      ${d.pushOn?'<span class="pill">Báo nền</span>':''}
      ${d.offerRef?'<b>'+esc(d.offerRef)+'</b>':live?'<b>'+esc(live.ref)+'</b>':st==='ryo'?'<small>Chưa ghi mã đơn</small>':''}</div>
      ${live?`<div class="small fl-values">Cước ${money(live.fee)} · COD ${money(live.cod)}</div>`:''}
      ${todayBits.length?`<div class="small fl-values">Hôm nay · ${todayBits.join(' · ')}</div>`:''}
      ${debt?button('debt','Còn phải nộp COD '+money(debt),'package','link fl-debt',d.id):''}
      <div class="wrap fl-actions">${actions}</div>
    </article>`
  }

  function orderRow(d,o) {
    const action = (act,label,ico,style='btn sm') => button(act,label,ico,style,d.id,o.ref)
    const stamp = o.closed || o.created
    const settled = o.settled ? 'Đã nộp COD' : due(o) ? 'Chờ nộp COD' : ''
    const edit = !o.settled && o.state!=='cancelled'
    const canErase = o.settled == null
    return `<article class="fl-order">
      <div class="fl-ident"><b>${esc(o.ref)}</b><span>${esc(d.name)}</span><small>${dateTime(stamp)}</small>${o.assignedByName?'<small>Giao đơn · '+esc(o.assignedByName)+'</small>':''}${o.closedByName?'<small>Chốt trạng thái · '+esc(o.closedByName)+'</small>':''}</div>
      <div class="fl-finance">
        <span><small>Cước giao</small>${money(o.fee)}</span>
        <span><small>Thu hộ COD</small>${money(o.cod)}</span>
        <span><small>Tiền công</small>${o.pay==null?'Theo cài đặt':money(o.pay)}</span>
      </div>
      <div class="fl-tags"><span class="pill ${o.state==='active'?'blue':o.state==='done'?'green':''}">${orderStates[o.state]}</span>
        ${missing(o)?'<small class="fl-debt">Thiếu số tiền</small>':''}
        ${settled?`<small class="${o.settled?'teal':'fl-debt'}">${settled}${o.settled?' · '+dateTime(o.settled):''}</small>`:''}
      </div>
      ${edit||canErase?`<div class="wrap fl-order-actions">
        ${edit&&o.state==='active'?action('done','Hoàn tất','check','btn sm soft'):''}
        ${edit&&due(o)&&!missing(o)?action('settle','Nhận COD','check-check','btn sm soft'):''}
        ${edit?action('edit',missing(o)?'Bổ sung':'Sửa','pen-line'):''}
        ${canErase?action('erase','Xóa đơn','','link red'):''}
        ${edit&&o.state==='active'?action('cancel','Hủy đơn','','link red'):''}
      </div>`:''}
    </article>`
  }

  let endSession
  function fleetView() {
    return '<div id="fleet"><div class="card empty" role="status">'+icon('refresh-cw',25)+'Đang tải danh sách shipper…</div></div>'
  }
  function fleetInit() {
    endSession?.()
    const root = $('#fleet')
    if (!root) return
    const lifecycle = new AbortController()
    const opts = {signal:lifecycle.signal}
    let direct=false, data,tab=Object.hasOwn(labels,location.hash.slice(1))?location.hash.slice(1):'board',scope='all',search='',person='',limit=30,tick,reading=false,writing=false,stale='',readRequest
    const canPoll = () => ['offers','shifts','receipts','report','glance'].includes(tab) || !usesModule()
    const usesModule=()=>!['board','orders'].includes(tab)
    const waitFor = () => tab==='board'||tab==='orders'?3000:tab==='offers'?4000:8000
    let held=false
    const digest = d => !d ? '' : [
      d.commissionVersion,
      ...(d.drivers||[]).flatMap(x=>[x.id,x.version,x.status,x.enabled,x.offerRef||'',x.since,
        ...(x.orders||[]).flatMap(o=>[o.ref,o.state,o.fee,o.cod,o.settled,o.closed,o.paidAt]),
        ...(x.outside||[]).flatMap(t=>[t.end,t.count,t.rate,t.collected])]),
      ...(d.shifts||[]).flatMap(s=>[s.id,s.state,s.driverId||'',s.name||'']),
      ...(d.offers||[]).flatMap(o=>[o.id,o.state,o.driverId||'',o.expires])
    ].join('\x1f')
    const stampTime = () => {
      const el = root.querySelector('.fl-updated .small')
      if (el && data) el.textContent = `Cập nhật lúc ${fmtTime.format(data.now)} · Tự cập nhật`
    }
    const release = () => {
      if (!held || !mounted() || writing || inputActive() || openDialog()) return
      held=false
      if (data) paint()
    }
    const mounted = () => root.isConnected && !lifecycle.signal.aborted
    const openDialog = () => $('#modal')?.open
    const inputActive = () => root.contains(document.activeElement) && document.activeElement.matches('input,select,textarea')
    const lookup = id => data?.drivers.find(d=>d.id===id)
    const watcher = new MutationObserver(()=>{if (!root.isConnected) stop()})
    function clearSecret() {
      const secret = $('#fl-secret')
      if (secret) { secret.value=''; secret.removeAttribute('value') }
    }
    function stop() {
      clearTimeout(tick)
      watcher.disconnect()
      lifecycle.abort()
      readRequest?.abort()
      clearSecret()
      window.ryoOps.forget(data)
      data = undefined
    }
    endSession = stop
    watcher.observe($('#content'),{childList:true})
    $('#modal').addEventListener('close',()=>{if (!openDialog()) { clearSecret(); release() }},opts)
    function poll() {
      clearTimeout(tick)
      if (mounted() && canPoll()) tick = setTimeout(()=>load(false),waitFor())
    }
    async function request(body,isRead=false) {
      const controller = new AbortController()
      if (isRead) readRequest=controller
      const timeout=setTimeout(()=>controller.abort(),18000)
      try {
        let res = await fetch('/api/dispatch',{
          method:'POST',referrerPolicy:'same-origin',cache:'no-store',credentials:'same-origin',signal:controller.signal,
          headers:{'Content-Type':'application/json','X-Ryo-Dispatch':'1',...(direct?{'X-Ryo-Direct':'1'}:{})},body:JSON.stringify(body)
        })
        let result = await res.json().catch(()=>null)
        if(res.status===202 && typeof result?.bridge==='string'){
          direct=true
          res=await fetch('https://shipper.ryo.local/api/manage',{
            method:'POST',credentials:'omit',signal:controller.signal,redirect:'error',
            headers:{'Content-Type':'application/json','X-Ryo-Signature':result.bridge},body:JSON.stringify(body)
          })
          result=await res.json().catch(()=>null)
        }
        if (!res.ok || !Array.isArray(result?.drivers) || !Number.isFinite(result.now)) {
          const err = Error(result?.error || 'Chưa tải được dữ liệu điều phối. Vui lòng kiểm tra kết nối.')
          err.retry = res.status===409 || res.status===401 || res.status>=500 || !result?.error
          throw err
        }
        return result
      } catch (e) {
        if ('retry' in e) throw e
        const err = Error(isRead?'Mất kết nối với máy chủ.':'Chưa xác nhận được kết quả. Hãy tải lại và kiểm tra trước khi thử lại.')
        err.retry = true
        throw err
      } finally { clearTimeout(timeout) }
    }
    function warning() {
      const box = $('#fl-warning')
      if (box) {
        box.hidden = !stale
        box.innerHTML = stale ? `<span>${esc(stale)} Dữ liệu có thể đã cũ.</span>${button('refresh','Tải lại','refresh-cw','link')}` : ''
      }
    }
    async function load(force) {
      if (!mounted() || reading || writing) return
      if ((!canPoll() && !force) || (!force && document.hidden)) return poll()
      reading=true
      try {
        const result = await request({action:'list'},true)
        if (!mounted() || writing || readRequest.signal.aborted || (!canPoll()&&!force)) return
        const changed = force || digest(data) !== digest(result)
        data=result
        stale=''
        if (!changed) { stampTime(); warning(); return }
        const field = document.activeElement
        const typing = field && root.contains(field) && field.matches('input,select,textarea')
        if (!force && typing && (tab==='board'||tab==='orders') && field.id==='fl-search') {
          drawList()
          stampTime()
          warning()
          window.ryoOps.watch(data)
          return
        }
        if (!force && (typing || openDialog())) { held=true; stampTime(); warning(); return }
        held=false
        paint()
      } catch(e) {
        if (!mounted() || readRequest.signal.aborted || (!canPoll()&&!force)) return
        stale=e.message
        if (data) warning()
        else root.innerHTML=`<div class="card empty" role="alert">${icon('cloud',28)}<h2>Chưa thể mở bảng điều phối</h2><p>${esc(stale)}</p>${button('refresh','Thử lại','refresh-cw','btn primary')}</div>`
      } finally {
        reading=false
        poll()
      }
    }
    function toolbar() {
      const link = safeLink(data.groupUrl)
      return `<div class="fl-toolbar between wrap">
        <div class="wrap fl-tabs">${Object.entries(labels).map(([key,text])=>button('tab',text,glyphs[key],'fl-tab'+(key===tab?' selected':''),key,'','aria-pressed="'+(key===tab)+'"')).join('')}</div>
        ${usesModule()?(tab==='payroll'?button('refresh','Làm mới','refresh-cw','btn sm'):''):`<div class="wrap fl-top-actions">
          ${link?button('group','Sao chép link nhóm','copy')+button('invitation','Lời nhắn Zalo','message-circle'):''}
          ${data.drivers.length?button('add','Thêm shipper','plus','btn primary'):''}
        </div>`}
      </div>
      <div id="fl-warning" class="fl-alert between wrap" role="status" hidden></div>
      ${usesModule()?'':`<div class="between wrap fl-updated">
        <span class="small">Cập nhật lúc ${fmtTime.format(data.now)} · Tự cập nhật</span>${button('refresh','Làm mới','refresh-cw','link')}
      </div>`}
      ${tab==='board'&&!link?`<div class="notice fl-private">${icon('lock-keyhole',17)}<span>Trang shipper đang riêng tư. Bạn có thể chấm công và điều phối tại đây.</span><a href="/shipper/" target="_blank" rel="noopener noreferrer" class="link">Thử trang shipper ${icon('external-link',15)}</a></div>`:''}`
    }
    function paint() {
      if (!mounted()) return
      const drivers=data.drivers
      window.ryoOps.watch(data)
      if (usesModule()) {
        const current=tab
        const module={offers:window.ryoOffers,teams:window.ryoTeams,outside:window.ryoOutside,pricing:window.ryoPricing,commission:window.ryoCommission,payroll:window.ryoPayroll,shifts:window.ryoShifts,receipts:window.ryoReceipts,report:window.ryoSettleReport,cashbook:window.ryoCashbook,history:window.ryoOps.history,glance:window.ryoOps.day}[tab]
        root.innerHTML=toolbar()+'<div id="fl-'+tab+'">'+module.render(drivers,data.now,data)+'</div>'+(tab==='teams'?auditPanel(data.teamAudit||[]):'')
        warning()
        if (tab!=='payroll') module.init(drivers,data.now,async (body,message)=>{
          if (!mounted() || tab!==current || writing) return false
          if (stale) { notify('Hãy tải lại danh sách trước khi thao tác.'); return false }
          return write(['offers','shifts','history'].includes(current)||body.action==='rejectPayment'?body:{...body,commissionVersion:data.commissionVersion},message||'Đã cập nhật đơn ngoài.')
        },data,request)
        else module.init(drivers,data.now)
        return
      }
      if (!drivers.length) {
        root.innerHTML=toolbar()+`<section class="card fl-empty stack"><span class="badge-icon green">${icon('map-pin',26)}</span>
          <h2>Thêm shipper đầu tiên</h2>
          <p>Ghi nhận giờ vào ca, giao đơn và theo dõi tiền thu hộ của từng người. Mỗi shipper có một mã truy cập riêng.</p>
          ${button('add','Thêm shipper','plus','btn primary')}
        </section>`
        warning()
        return
      }
      const roster = tab==='board'
      const filters = roster ? {all:'Tất cả',...states} : {all:'Tất cả',active:'Đang giao',due:'Chờ nộp COD',missing:'Thiếu số tiền',done:'Đã giao',cancelled:'Đã hủy'}
      const orders = roster ? [] : drivers.flatMap(d=>d.orders)
      const outstanding = orders.filter(due)
      const tally = key => roster ? drivers.filter(d=>key==='all'||getState(d)===key).length : orders.filter(o=>matches(o,key)).length
      const filtersHTML = Object.entries(filters).map(([key,text])=>`<button type="button" class="chip ${scope===key?'active':''}" data-fleet="filter" data-id="${key}" aria-pressed="${scope===key}">${text} <b>${tally(key)}</b></button>`).join('')
      root.innerHTML=toolbar()+`
        ${roster?window.ryoOps.overview(data):`<div class="card fl-cod"><span class="badge-icon green">${icon('package-check',23)}</span><div class="grow"><small>Tổng COD chưa nộp · ${outstanding.length} đơn đã giao</small>
        <h2>${money(outstanding.reduce((v,o)=>v+o.cod,0))}</h2></div>
        ${orders.some(o=>o.state==='done' && o.cod==null)?'<span class="small fl-debt">Chưa gồm đơn thiếu COD</span>':''}</div>`}
        <div class="fl-filters"><div class="wrap gap6">${filtersHTML}</div>
        <label class="fl-search">${icon('search',17)}<input type="search" value="${esc(search)}" id="fl-search" aria-label="Tìm shipper hoặc mã đơn" placeholder="Tìm shipper, mã đơn" maxlength="80"></label></div>
        <div id="fl-list"></div>`
      warning()
      drawList()
    }
    function matches(o,key) {
      return key==='all' || (key==='due' ? due(o) : key==='missing' ? missing(o) : o.state===key)
    }
    function drawList() {
      const list = $('#fl-list')
      if (!list) return
      const query = folded(search.trim())
      const board = tab==='board'
      const found = board ? data.drivers.filter(d=>(scope==='all'||getState(d)===scope) && folded(d.name+' '+(active(d)?.ref||'')+' '+(d.offerRef||'')).includes(query))
        : data.drivers.filter(d=>!person || d.id===person).flatMap(d=>d.orders.filter(o=>matches(o,scope)&&folded(d.name+' '+o.ref).includes(query)).map(o=>({d,o}))).sort((a,b)=>(b.o.closed||b.o.created)-(a.o.closed||a.o.created))
      if (!found.length) {
        const noFilter = scope==='all' && !query
        list.innerHTML=`<div class="empty card">${icon(noFilter?'package':'search',27)}<p>${noFilter?'Chưa có đơn nào. Chọn shipper sẵn sàng để giao đơn.':'Không có kết quả phù hợp.'}</p>${noFilter?button('tab','Điều phối','map-pin','link','board'):button('clear','Xóa bộ lọc','','link')}</div>`
        return
      }
      list.innerHTML=`<div class="${board?'fl-grid':'card fl-orders'}">${found.slice(0,limit).map(r=>board?driverCard(r,data.now,data.managers||[]):orderRow(r.d,r.o)).join('')}</div>${found.length>limit?'<div class="center spaced">'+button('more','Xem thêm ('+(found.length-limit)+')','chevron-down')+'</div>':''}`
    }

    function teamKey({id,code}){
      const record=data.teams.find(t=>t.id===id)
      const base=safeLink(data.groupUrl),url=base?new URL('/quan-ly',base).href:''
      modal('Mật khẩu quản lý · '+record.name,`
        ${line('Quản lý đăng nhập tại /quan-ly bằng tên đăng nhập ngắn và mật khẩu này.','lock-keyhole')}
        ${url?`<label class="field"><span>Trang quản lý nhóm</span><input readonly id="fl-team-url" value="${esc(url)}"></label>
        <div>${button('copyTeamLink','Sao chép link quản lý','copy','btn sm')}</div>`:''}
        <label class="field"><span>Tên đăng nhập</span>
        <input readonly value="${esc(record.username||record.name)}"></label>
        <label class="field"><span>Mật khẩu</span>
        <input aria-label="Mật khẩu quản lý" id="fl-secret" readonly spellcheck="false" autocomplete="off" value="${esc(code)}"></label>
        <div class="wrap end">${dismiss('Đóng')}${button('copyCode','Sao chép mật khẩu','copy','btn primary')}</div>`)
    }
    function auditPanel(events) {
      if(!events.length)return ''
      const titles={offerPost:'Tạo đơn',offerEdit:'Sửa đơn ngoài',offerDelete:'Xóa đơn ngoài',offerWithdraw:'Thu hồi đơn ngoài',offerFinish:'Giao xong đơn ngoài',offerCancel:'Hủy đơn ngoài',teamCreate:'Chủ cấp mã',teamSave:'Chủ sửa quyền',teamRevoke:'Chủ thu hồi',teamRotate:'Chủ cấp mã mới',status:'Đổi trạng thái',assign:'Giao đơn',done:'Hoàn tất đơn',cancel:'Hủy đơn',erase:'Xóa đơn Ryo',add:'Thêm shipper',disable:'Khóa shipper',enable:'Mở khóa shipper',remove:'Xóa shipper khỏi nhóm',outsideDrop:'Xóa chuyến ngoài',collectDue:'Chốt thu shipper',shiftOpen:'Tạo ca trống',shiftAssign:'Gắn shipper vào ca',shiftCreate:'Xếp ca',shiftApprove:'Duyệt ca',shiftReject:'Từ chối ca',shiftCancel:'Hủy ca'}
      const permissions={broadcast:'Tạo đơn ngoài',assign:'Giao đơn',status:'Đổi trạng thái',done:'Hoàn tất',cancel:'Hủy',shift:'Sắp ca',crew:'Shipper'}
      const lineFor=a=>{
        if(a.driverName){
          const bits=[]
          if(states[a.before]&&states[a.after])bits.push(states[a.before]+' đến '+states[a.after])
          if(a.name)bits.push(a.name)
          if(Number.isFinite(a.start)&&Number.isFinite(a.end))bits.push(dateTime(a.start)+' – '+(fmtDay.format(a.start)===fmtDay.format(a.end)?fmtTime.format(a.end):dateTime(a.end)))
          if(Number.isInteger(a.count))bits.push(a.count+' đơn ngoài')
          return `${esc(a.driverName)}${a.ref?' · '+esc(a.ref):''}${bits.length?'<small>'+esc(bits.join(' · '))+'</small>':''}`
        }
        if(a.ref)return esc(a.ref)
        const rights=Array.isArray(a.rights)?a.rights.map(k=>permissions[k]).filter(Boolean).join(', '):''
        return `${a.memberCount??0} shipper<small>${a.action==='teamRevoke'?'Đã ngừng truy cập':esc(rights||'Chỉ xem')}</small>`
      }
      return `<section class="card pad stack"><div class="between wrap"><div><h3>Nhật ký điều phối nhóm</h3><p class="small">Tối đa 240 thao tác gần nhất · Giờ Việt Nam</p></div>${button('refresh','Làm mới','refresh-cw','btn sm')}</div>
      <div class="fl-audit">${events.map(a=>`<article>
        <time>${dateTime(a.at)}</time>
        <div><b>${esc(a.teamName)}</b><small>${esc(titles[a.action]||'Cập nhật')}</small></div>
        <div>${lineFor(a)}</div></article>`).join('')}</div></section>`
    }

    function issue(issued) {
      const person = lookup(issued.id)
      modal('Mật khẩu của '+person.name,`
        <p class="muted">Shipper mở trang tài xế, gõ tên đăng nhập <b>${esc(person.username||person.name)}</b> và mật khẩu này. Không gõ họ tên trên bảng.</p>
        <input aria-label="Mật khẩu tài xế" id="fl-secret" value="${esc(issued.code)}" autocomplete="off" spellcheck="false" readonly>
        <div class="wrap end">${dismiss()}${button('copyCode','Sao chép mật khẩu','copy','btn primary')}</div>
        ${line(safeLink(data.groupUrl)?'Đường dẫn nhóm dùng chung. Mỗi người gõ tên và mật khẩu của mình.':'Trang shipper đang riêng tư. Bạn có thể chấm công và điều phối tại đây.')}`)
    }
    async function write(body,success) {
      if (writing) return
      if (stale) fail('Dữ liệu có thể đã thay đổi. Hãy tải lại trước khi tiếp tục.')
      writing=true
      readRequest?.abort()
      clearTimeout(tick)
      const dialog = $('#modal')
      const held = [...dialog.querySelectorAll('button,input,select')].filter(el=>!el.disabled)
      held.forEach(el=>el.disabled=true)
      try {
        const result = await request(body)
        if (!mounted()) return
        const {issued,issuedTeam,...next} = result
        data=next
        if (body.action==='add') { scope='all'; search=''; person=''; limit=Math.max(30,data.drivers.length) }
        if (body.action==='status'||body.action==='assign'||body.action==='enable'||body.action==='disable'||body.action==='purge') scope='all'
        paint()
        if (issuedTeam) teamKey(issuedTeam)
        else if (issued) issue(issued)
        else { closeModal(); notify(success) }
        return true
      } catch(e) {
        if (!mounted()) return
        if (e.retry) {
          stale=e.message
          warning()
          const parent=dialog.querySelector('.modal-body')
          if (openDialog() && parent && !$('#fl-reload')) parent.insertAdjacentHTML('beforeend',`<div id="fl-reload" class="fl-alert stack"><p>${esc(stale)}</p>${button('reload','Bỏ thay đổi và tải lại','refresh-cw')}</div>`)
        } else notify(e.message)
        return false
      } finally {
        writing=false
        held.forEach(el=>el.disabled=false)
        poll()
      }
    }
    function change(d,action,fields={}) {
      return write({action,id:d.id,version:d.version,...fields},'Đã cập nhật '+d.name+'.')
    }
    function confirm(d,action,title,description,cta,danger=false,ref='') {
      modal(title,`<p class="muted">${esc(description)}</p><div class="wrap end">${dismiss('Quay lại')}${button(action,cta,'',danger?'btn danger':'btn primary',d.id,ref)}</div>`)
    }
    function statusDialog(d,proposal) {
      const options = Object.entries(states).filter(([key])=>key!=='locked' && key!==d.status && (d.status!=='off'||key==='free') && (key!=='ryo'||d.status==='free'))
      modal('Đổi trạng thái · '+d.name,`
        <p class="small">Hiện tại · ${states[d.status]} từ ${dateTime(d.since)}</p>
        ${field('Trạng thái mới','<select id="fl-status">'+options.map(([key,text])=>'<option value="'+key+'" '+(key===proposal?'selected':'')+'>'+text+'</option>').join('')+'</select>')}
        ${d.status==='outside'?input('Số đơn vừa giao trong lượt này','count','','Nhập số, không mặc định 1',2,'inputmode="numeric"')+line('Bắt buộc nhập số đơn của lượt vừa xong (0 nếu hủy). Đang đi từ '+dateTime(d.since)+(data?.now?' · '+duration(data.now-d.since):'')+'.') : ''}
        ${options.some(([key])=>key==='ryo')?line('Chọn Đang giao Ryo để báo bận khi chưa có mã. Dùng Giao đơn để ghi cước, công và tiền thu hộ.'):''}
        <div class="wrap end">${dismiss('Hủy')}${button('saveStatus','Xác nhận','check','btn primary',d.id)}</div>`)
    }
    function orderDialog(d,o) {
      modal((o?'Sửa đơn · ':'Giao đơn · ')+d.name,`
        ${o?'<strong>Mã đơn '+esc(o.ref)+'</strong>':input('Mã đơn Ryo','ref','','Ví dụ, GR-1234',40)}
        <div class="fields">${costField('Cước giao hàng (đ)','fee',o?.fee)}${costField('Thu hộ COD (đ)','cod',o?.cod)}</div>
        ${costField('Tiền công riêng (đ, nếu có)','pay',o?.pay,'Để trống để tính theo cài đặt')}
        <p class="small">Nhập 0 nếu không thu hộ. Chỉ dùng mã đơn, không ghi tên, số điện thoại hay địa chỉ khách.</p>
        <div class="wrap end">${dismiss('Quay lại')}${button('saveOrder',o?'Lưu thay đổi':'Giao đơn','check','btn primary',d.id,o?.ref)}</div>`)
    }
    function manage(d) {
      modal('Quản lý · '+d.name,`
        <p class="small">Trạng thái hiện tại · ${states[getState(d)]}</p>
        ${button('history','Xem đơn và tiền thu hộ','package','btn',d.id)}
        ${d.enabled?button('rotate','Đổi mật khẩu','lock-keyhole','btn',d.id)+button('disable','Khóa shipper','user-round','btn danger',d.id):button('enable','Mở khóa và đặt mật khẩu','lock-keyhole','btn primary',d.id)+button('purge','Xóa hẳn','trash','btn danger',d.id)}
        ${line(d.enabled?'Shipper đăng nhập bằng tên đăng nhập ngắn và mật khẩu. Đổi mật khẩu thì mật khẩu cũ hết hiệu lực.':'Mở khóa nếu shipper quay lại. Xóa hẳn gỡ khỏi danh sách điều phối, không hoàn tác.')}`)
    }
    function selectTab(key) {
      readRequest?.abort()
      if(!Object.hasOwn(labels,key))return
      if(location.hash==='#fleet'||Object.hasOwn(labels,location.hash.slice(1))){
        const target=key==='board'?'fleet':key
        history.replaceState(null,'','#'+target)
      }
      tab=key; scope='all'; search=''; person=''; limit=30
      paint()
      if (canPoll()) { poll(); load(false) }
    }
    async function handle(el) {
      const {fleet:action,id,ref} = el.dataset
      const d = lookup(id)
      const o = ref ? d?.orders.find(v=>v.ref===ref) : null
      if (action==='close') { clearSecret(); return closeModal() }
      if (action==='copyTeamLink') return clipboard($('#fl-team-url').value)
      if (action==='copyCode') return clipboard($('#fl-secret').value)
      if (action==='invitation') {
        const text='Chào anh em Ryo Giồng Riềng! Từ hôm nay, mình báo ca qua link này nhé.\n'+safeLink(data.groupUrl)+'\n\nGõ tên đăng nhập ngắn (không phải họ tên) và mật khẩu đã nhận, bấm Vào ca khi bắt đầu. Trong mục Báo đơn mới, chọn Bật chuông, Bật báo nền và Gửi thử. Dùng Chrome trên Android. Với iPhone, mở bằng Safari và thêm vào Màn hình chính, sau đó mở từ biểu tượng Ryo.\n\nKhi bật ưu tiên, những người rảnh đã giao ít đơn nhất hôm nay được nhận trước 20 giây. Để nhận đơn văn phòng phát, mở trang khi đang Rảnh, bấm Nhận đơn, sau khi giao xong bấm Hoàn tất. Mỗi đơn này được tính tự động. Khi tự đi đơn ngoài, bấm Đi đơn ngoài. Khi quay lại, bấm Rảnh và xác nhận đúng số đơn đã giao trong chuyến. Nếu chuyến bị hủy thì nhập 0. Cuối ca nhớ bấm Kết thúc ca.\n\nChỉ thao tác khi đã dừng xe. Mọi người giữ kín mật khẩu, cần hỗ trợ gọi 0944.89.69.59.'
        return modal('Lời nhắn cho nhóm Zalo',`<textarea id="fl-note" rows="10" aria-label="Lời nhắn nhóm">${esc(text)}</textarea><div class="wrap end">${dismiss()}${button('copyNote','Sao chép lời nhắn','copy','btn primary')}</div>`)
      }
      if (action==='copyNote') return clipboard($('#fl-note').value)
      if (action==='group') return clipboard(safeLink(data.groupUrl))
      if (action==='refresh'||action==='reload') {
        if (action==='reload') closeModal()
        return load(true)
      }
      if (action==='tab') {if(openDialog())closeModal();if (tab!==id)selectTab(id);return}
      if(action==='focus'){closeModal();tab='board';scope='all';search=d.name;person='';history.replaceState(null,'','#fleet');paint();poll();return}
      if(action==='live'){
        closeModal()
        tab='board'
        scope=id||'all'
        search='';person='';limit=30
        history.replaceState(null,'','#fleet')
        paint()
        if(canPoll())poll()
        return
      }
      if(action==='attention')return window.ryoOps.show(data)
      if (action==='filter'||action==='clear') {
        scope=action==='clear'?'all':id
        if (action==='clear') { search=''; person='' }
        limit=30; return paint()
      }
      if (action==='more') { limit+=30; return drawList() }
      if (action==='history'||action==='debt') {
        closeModal()
        tab='orders'; scope=action==='debt'?'due':'all'; person=d.id; search=d.name; limit=30
        return paint()
      }
      if (stale) fail('Hãy tải lại danh sách trước khi thao tác.')
      switch(action) {
        case 'add':
          return modal('Thêm shipper',input('Tên hiển thị','name','','Nhập họ tên hoặc tên thường gọi')+
            input('Tên đăng nhập','username','','Ví dụ shipper1',24,'spellcheck="false" autocapitalize="off"')+
            field('Mật khẩu đăng nhập','<input id="fl-password" type="password" minlength="8" maxlength="80" autocomplete="new-password" placeholder="Ít nhất 8 ký tự, ví dụ khóa văn phòng">')+
            line('Tên đăng nhập là chữ thường không dấu, ví dụ shipper1. Không dùng họ tên trên bảng.')+'<div class="wrap end">'+dismiss('Hủy')+button('create','Thêm shipper','plus','btn primary')+'</div>')
        case 'create': {
          const name=$('#fl-name').value.trim()
          const username=$('#fl-username').value.trim().toLowerCase()
          const password=$('#fl-password').value.trim()
          if (!name || name.length>48) fail('Nhập tên shipper từ 1 đến 48 ký tự.')
          if (username && !/^[a-z][a-z0-9]{1,23}$/.test(username)) fail('Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, ví dụ shipper1.')
          if (password.length<8 || password.length>80) fail('Mật khẩu 8–80 ký tự.')
          return write({action:'add',name,password,...(username?{username}:{})},'Đã thêm shipper.')
        }
        case 'manage': return manage(d)
        case 'rotate': return modal('Đổi mật khẩu · '+d.name,input('Tên đăng nhập','username',d.username||'','Ví dụ shipper1',24,'spellcheck="false" autocapitalize="off"')+field('Mật khẩu mới','<input id="fl-password" type="password" minlength="8" maxlength="80" autocomplete="new-password">')+line('Mật khẩu cũ hết hiệu lực ngay. Để trống tên đăng nhập nếu giữ nguyên.')+'<div class="wrap end">'+dismiss('Quay lại')+button('doRotate','Lưu mật khẩu','','btn primary',d.id)+'</div>')
        case 'doRotate': {
          const username=$('#fl-username').value.trim().toLowerCase()
          const password=$('#fl-password').value.trim()
          if (username && !/^[a-z][a-z0-9]{1,23}$/.test(username)) fail('Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, ví dụ shipper1.')
          if (password.length<8 || password.length>80) fail('Mật khẩu 8–80 ký tự.')
          return change(d,'rotate',{password,...(username?{username}:{})})
        }
        case 'disable':
          if (d.status==='outside') fail('Hãy kết thúc lượt chạy ngoài và ghi số đơn trước khi khóa.')
          if (active(d)) fail('Cần hoàn tất hoặc hủy đơn đang giao trước khi khóa.')
          return confirm(d,'doDisable','Khóa '+d.name+'?','Shipper sẽ mất quyền truy cập. Lịch sử đơn và thời gian làm việc vẫn được giữ.','Khóa shipper',true)
        case 'doDisable': return change(d,'disable')
        case 'enable': return modal('Mở khóa · '+d.name,input('Tên đăng nhập','username',d.username||'','Ví dụ shipper1',24,'spellcheck="false" autocapitalize="off"')+field('Mật khẩu đăng nhập','<input id="fl-password" type="password" minlength="8" maxlength="80" autocomplete="new-password">')+line('Shipper gõ tên đăng nhập ngắn và mật khẩu này.')+'<div class="wrap end">'+dismiss('Quay lại')+button('doEnable','Mở khóa','','btn primary',d.id)+'</div>')
        case 'doEnable': {
          const username=$('#fl-username').value.trim().toLowerCase()
          const password=$('#fl-password').value.trim()
          if (username && !/^[a-z][a-z0-9]{1,23}$/.test(username)) fail('Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, ví dụ shipper1.')
          if (password.length<8 || password.length>80) fail('Mật khẩu 8–80 ký tự.')
          return change(d,'enable',{password,...(username?{username}:{})})
        }
        case 'purge':
          if (d.enabled) fail('Hãy khóa shipper trước khi xóa hẳn.')
          return confirm(d,'doPurge','Xóa hẳn '+d.name+'?','Gỡ khỏi danh sách điều phối. Người này không đăng nhập được nữa. Không hoàn tác. Nếu họ quay lại, hãy thêm shipper mới.','Xóa hẳn',true)
        case 'doPurge': return write({action:'purge',id:d.id,version:d.version},'Đã xóa '+d.name+' khỏi danh sách.')
        case 'start': return statusDialog(d,'free')
        case 'ready': return statusDialog(d,'free')
        case 'status': return statusDialog(d,'')
        case 'saveStatus': {
          const next={status:$('#fl-status').value}
          if (d.status==='outside') {
            const count=$('#fl-count').value.trim()
            if (!/^\d{1,2}$/.test(count) || +count>30) fail('Số đơn ngoài phải là số nguyên từ 0 đến 30.')
            next.count=+count
          }
          return change(d,'status',next)
        }
        case 'assign': return orderDialog(d)
        case 'edit': return orderDialog(d,o)
        case 'saveOrder': {
          const code=ref||$('#fl-ref').value.trim()
          if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/.test(code)) fail('Mã đơn gồm 1–40 chữ hoặc số, có thể dùng dấu gạch ngang và gạch dưới, bắt đầu bằng chữ hoặc số.')
          return change(d,ref?'edit':'assign',{ref:code,fee:amount('fee'),cod:amount('cod'),pay:amount('pay',true)})
        }
        case 'done': return confirm(d,'doDone','Hoàn tất đơn '+ref+'?',d.name+' đã giao thành công đơn này?'+(o.cod?' Tiền thu hộ cần được xác nhận riêng khi shipper nộp tiền.':''),'Đã giao',false,ref)
        case 'doDone': return change(d,'done',{ref})
        case 'cancel': return confirm(d,'doCancel','Hủy đơn '+ref+'?','Đơn của '+d.name+' sẽ được ghi nhận là đã hủy. Hãy kiểm tra trước khi xác nhận.','Hủy đơn',true,ref)
        case 'doCancel': return change(d,'cancel',{ref})
        case 'erase': return confirm(d,'doErase','Xóa đơn '+ref+'?','Gỡ hẳn đơn khỏi danh sách của '+d.name+'. Không hoàn tác.'+(o?.state==='active'?' Shipper trở lại rảnh.':''),'Xóa đơn',true,ref)
        case 'doErase': return change(d,'erase',{ref})
        case 'settle': return confirm(d,'doSettle','Đã nhận '+money(o.cod)+'?', 'Chỉ xác nhận sau khi đã nhận đủ COD của đơn '+ref+' từ '+d.name+'. Sau đó bạn không thể sửa số tiền của đơn này.','Xác nhận đã nhận',false,ref)
        case 'doSettle': return change(d,'settle',{ref})
      }
    }
    document.addEventListener('click',async e=>{
      const btn=e.target.closest('[data-fleet]')
      if (!mounted() || !btn || btn.disabled || writing || (!root.contains(btn) && !$('#modal').contains(btn))) return
      e.preventDefault()
      btn.disabled=true
      try { await handle(btn) }
      catch (err) { if (mounted()) notify(err.message) }
      finally { btn.disabled=false }
    },opts)
    document.addEventListener('input',e=>{
      if (e.target.id==='fl-search') { search=e.target.value; person=''; limit=30; drawList() }
    },opts)
    document.addEventListener('focusout',()=>queueMicrotask(release),opts)
    $('#modal').addEventListener('cancel',e=>{if (writing) e.preventDefault()},opts)
    document.addEventListener('visibilitychange',()=>{if (!document.hidden && canPoll()) load(false)},opts)
    load(true)
  }
  Object.assign(globalThis,{fleetView,fleetInit})
})()
