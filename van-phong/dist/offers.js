/* Tạo đơn · chỉ trang của chủ văn phòng. */
;(() => {
  'use strict'
  const stages = {
    open:['Chờ nhận','orange'],taken:['Đang giao','blue'],done:['Đã giao','green'],
    expired:['Hết hạn',''],cancelled:['Đã hủy','']
  }
  const time = new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'})
  const date = new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'Asia/Ho_Chi_Minh'})
  const stamp = n => time.format(n)+' · '+date.format(n)
  const vnd = n => n.toLocaleString('vi-VN')+' ₫'
  const percent = bps => (bps/100).toLocaleString('vi-VN',{maximumFractionDigits:2})
  const prettyPhone = v => {
    const d=String(v||'').replace(/\D/g,'')
    return d==='0944896959'||d==='84944896959'?'0944.89.69.59':String(v||'').replace(/^(\d{4})(\d{3})(\d{3})$/,'$1 $2 $3')
  }
  const parsePhone = s => {
    const value=String(s||'').trim()
    if(!value||value.length>24||/[^\d .()+-]/.test(value))return ''
    const digits=value.replace(/[ .()-]/g,'').replace(/^\+84/,'0').replace(/^84(?=\d{8,})/,'0')
    return /^\d{8,15}$/.test(digits)?digits:''
  }
  const clipArea = s => {
    const text=String(s||'').replace(/https?:\/\/\S+/gi,' ').replace(/\s+/g,' ').trim()
    if(!text)return ''
    const cut=text.length>70?text.slice(0,70).trim():text
    return cut.replace(/\D/g,'').length>7?cut.replace(/\d{6,}/g,' ').replace(/\s+/g,' ').trim():cut
  }
  const clipGoods = s => {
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
    if(!contents){
      contents=clipGoods(rest.filter(s=>!/^(fanpage|facebook|zalo|messenger)\b/i.test(s)).join(' '))
    }
    return {
      from,to,contents,
      senderPhone:phones[0]||'',
      receiverPhone:phones[1]||phones[0]||'',
      channel:/zalo/i.test(text)?'Zalo':/(face|fanpage|messenger)/i.test(text)?'Fanpage':''
    }
  }
  const labelRate = o => o.rate==null?'Chốt sau':vnd(o.rate)+(o.rateMode==='percent' && Number.isInteger(o.rateBps)?' ('+percent(o.rateBps)+'%)':'')
  const parseMoney = s => {
    if(!s)return null
    if(!/^(?:\d+|\d{1,3}([., \u00A0\u202F])\d{3}(?:\1\d{3})*)$/.test(s))return NaN
    const n=Number(s.replace(/\D/g,''))
    return n<=100000000?n:NaN
  }
  function calcFee(mode,fareText,flatText,percentText){
    const fare=parseMoney(fareText)
    if(Number.isNaN(fare))return {error:'Nhập số tiền cước nguyên từ 0 đến 100.000.000 ₫.',field:'fare'}
    let rate=null,rateBps=null
    if(mode==='flat'){
      rate=parseMoney(flatText)
      if(rate==null)return {error:'Nhập số tiền nộp Ryo hoặc chọn Chốt sau.',field:'rate',empty:true}
      if(Number.isNaN(rate))return {error:'Nhập phí nguyên từ 0 đến 100.000.000 ₫.',field:'rate'}
    }else if(mode==='percent'){
      if(!fare)return {error:'Nhập cước khách trả lớn hơn 0 ₫ để tính phần trăm.',field:'fare',empty:fare==null}
      if(!percentText)return {error:'Nhập tỷ lệ tính trên cước khách trả.',field:'percent',empty:true}
      const parts=/^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(percentText)
      rateBps=parts?Number(parts[1])*100+Number((parts[2]||'').padEnd(2,'0')):NaN
      if(!Number.isInteger(rateBps)||rateBps>10000)return {error:'Nhập từ 0 đến 100% với tối đa hai chữ số thập phân.',field:'percent'}
      rate=Math.floor((fare*rateBps+5000)/10000)
    }
    return {fare,rateMode:mode,rateBps,rate}
  }
  const idle = (drivers,team) => drivers.filter(d=>d.enabled && d.status==='free' && !d.offerRef && !d.orders?.some(o=>o.state==='active') && (!team || team.members.includes(d.id)))
  const free = (drivers,team) => idle(drivers,team).length
  const refresh = '<button type="button" class="btn sm" data-fleet="refresh">'+icon('refresh-cw',16)+' Làm mới</button>'
  const button = (action,label,id='',style='btn sm',glyph='') => `<button type="button" class="${style}" data-offer="${action}" data-id="${esc(id)}">${glyph?icon(glyph,16):''}${esc(label)}</button>`
  const tab = (id,label) => `<button class="link" type="button" data-fleet="tab" data-id="${id}">${label}${icon('arrow-right',15)}</button>`
  const audience = o => o.teamId ? 'Nhóm '+(o.teamName||'đã chọn') : 'Toàn đội'
  const fold = s => s.trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d')
  const stateOf = (o,now) => o.state==='open'&&o.expires<=now?'expired':o.state
  // Only the public portal root can appear in a group message.
  function publicLink(base){
    try {
      const url=new URL(base)
      return url.protocol==='https:'&&!url.username&&!url.password?url.origin+'/':''
    } catch { return '' }
  }
  function route(o){
    const call=(label,n)=>n?`<div><small>${label}</small><a href="tel:${esc(n)}">${esc(prettyPhone(n))}</a></div>`:''
    return `<div class="of-route">
      <div><small>Lấy</small><strong>${esc(o.from)}</strong></div>
      <div><small>Giao</small><strong>${esc(o.to)}</strong></div>
    </div>${o.contents?`<div class="of-goods"><small>Cần mua</small><strong>${esc(o.contents)}</strong></div>`:''}${o.senderPhone||o.receiverPhone?`<div class="of-phones">
      ${call('SĐT người gửi',o.senderPhone)}${call('SĐT người nhận',o.receiverPhone)}
    </div>`:''}`
  }
  function cost(o,state){
    const closed=['expired','cancelled'].includes(state)
    const net=!closed&&o.fare!=null&&o.rate!=null?o.fare-o.rate:null
    return `<div class="of-price">
      <div><small>Khách trả shipper</small><b>${o.fare==null?'Chưa báo cước':vnd(o.fare)}</b></div>
      <div><small>Phí nộp Ryo</small><b>${closed?'Không thu':labelRate(o)}</b></div>
      ${net==null?'':`<div class="of-take-home${net<0?' of-warn':''}"><small>${net<0?'Phí vượt cước':'Shipper thực nhận'}</small><b>${vnd(net)}</b></div>`}
    </div>`
  }
  function card(o,state){
    const [label,color]=stages[state]
    const open=state==='open',taken=state==='taken'
    return `<article class="card of-card" data-offer-state="${state}">
      <div class="between wrap">
        <div class="row"><b>${esc(o.ref)}</b><span class="pill ${color}"><i class="dot"></i>${label}</span></div>
        ${open?`<span class="of-deadline">${icon('timer',15)}<span data-offer-until="${o.expires}"></span></span>`:`<small>${stamp(o.closed||o.taken||o.expires)}</small>`}
      </div>
      ${route(o)}
      ${cost(o,state)}
      ${open?`<small class="of-priority" data-priority-until="${Number(o.priorityUntil)||0}" data-priority-count="${Number(o.priorityCount)||0}"></small>`:''}
      <div class="of-meta">
        ${o.driverName?`<div class="row">${icon('user-round',16)} <b>${esc(o.driverName)}</b><small>${o.taken===o.created?'Giao thẳng':'Nhận lúc'} ${time.format(o.taken)}</small></div>`:''}
        <small>${esc(audience(o))} · ${o.authorTeam?`<span class="pill orange">Quản lý</span> ${esc(o.createdBy)}`:`<span class="pill">Văn phòng</span>`} tạo lúc ${stamp(o.created)}</small>
        ${o.closedBy?`<small>${state==='done'?'Hoàn tất':o.driverId?'Hủy đơn':'Thu hồi'} · ${esc(o.closedBy)}</small>`:''}
        ${o.details&&['open','taken'].includes(state)?button('private','Xem ghi chú riêng',o.id,'link','lock-keyhole'):''}
      </div>
      ${open?`<footer class="wrap">${button('copy','Sao chép tin Zalo',o.id,'btn sm soft','copy')}${button('edit','Sửa đơn',o.id,'btn sm','pen-line')}${button('remove','Xóa đơn',o.id,'btn sm danger','trash')}</footer>`:
        taken?`<footer class="wrap">${button('finish','Hoàn tất',o.id,'btn sm soft','check')}${button('edit','Sửa đơn',o.id,'btn sm','pen-line')}${button('remove','Xóa đơn',o.id,'btn sm danger','trash')}</footer>`:
        state==='done'?`<footer class="wrap">${tab('outside','Đối soát đơn ngoài')}${button('remove','Xóa đơn',o.id,'btn sm danger','trash')}</footer>`:
        `<footer class="wrap">${button('again','Soạn lại',o.id,'link','rotate-ccw')}${button('remove','Xóa đơn',o.id,'link red','trash')}</footer>`}
    </article>`
  }
  function render(drivers,now,data={}){
    if(!Array.isArray(data.offers))return `<section class="card pad stack"><div class="between wrap"><h2>Tạo đơn</h2>${refresh}</div>${line('Chưa tải được tính năng tạo đơn. Hãy làm mới để lấy dữ liệu điều phối.')}</section>`
    const n=free(drivers)
    return `<div id="of-board" class="stack">
      <section class="card pad stack">
        <div class="between wrap">
          <div><h2>Tạo đơn</h2><p class="small">Cập nhật lúc ${time.format(now)} · Giờ Việt Nam · Tự cập nhật</p></div>
          <div class="wrap">${refresh}${button('add','Tạo đơn','','btn primary','plus')}</div>
        </div>
        <div class="of-guide">
          <div class="of-ready"><b>${n}</b><span>shipper rảnh</span></div>
          <div class="grow">${n?'Có thể chọn một shipper rảnh để giao thẳng, hoặc để ai nhận trước trên trang chấm công sẽ giữ đơn.':'Cần có ít nhất một shipper vào ca và báo rảnh để tạo đơn.'}
            ${n?'<p class="small">Dán tin Fanpage/Zalo vào form tạo đơn để điền SĐT và khu vực. Tự nhận tin từ app Meta/Zalo OA chưa bật — cần khóa riêng, hỏi trước khi mở. Shipper bật báo nền trên trang chấm công để nhận đơn mới khi khóa màn hình.</p>':tab('board','Mở Điều phối')}</div>
        </div>
        ${data.offers.length?`<div class="fl-filters">
          <label class="fl-search">${icon('search',16)}<input id="offer-search" type="search" aria-label="Tìm đơn ngoài" placeholder="Mã, khu vực, nội dung, SĐT, shipper, quản lý" maxlength="80" autocomplete="off"></label>
          <div class="wrap gap6" id="offer-filters"></div>
          <div class="wrap gap6" id="offer-origin"></div></div>`:''}
      </section>
      <div id="offer-list"></div>
      <div class="center" id="offer-more" hidden>${button('more','Xem thêm','','btn sm','chevron-down')}</div>
    </div>`
  }
  // Keep only the filter and search across the automatic refresh of this board.
  const filters=new WeakMap()
  function init(drivers,now,send,data={}){
    const root=$('#of-board')
    if(!root)return
    const fleet=root.closest('#fleet') || root
    const view=filters.get(fleet)||{state:'all',origin:'all',query:'',limit:24}
    filters.set(fleet,view)
    const teams=(data.teams||[]).filter(t=>t.enabled)
    const groupUrl=publicLink(data.groupUrl)
    const finalRates=new Map()
    for(const d of drivers)for(const t of d.outside||[])if(t.offerRef)finalRates.set(t.offerRef,{rate:t.rate,rateMode:t.rateMode??(t.rate==null?'later':'flat'),rateBps:t.rateBps??null})
    const offers=data.offers.map(o=>o.state==='done'&&finalRates.has(o.ref)?{...o,...finalRates.get(o.ref)}:o)
    const board=$('#offer-list'), chips=$('#offer-filters'), origin=$('#offer-origin'), query=$('#offer-search')
    const fromTeam=o=>!!o.authorTeam
    const offset=Date.now()-now
    const clock=()=>Date.now()-offset
    const order={open:0,taken:1,done:2,cancelled:2,expired:2}
    function countdown(){
      const at=clock()
      for(const el of board.querySelectorAll('[data-offer-until]')){
        const seconds=Math.ceil((Number(el.dataset.offerUntil)-at)/1000)
        if(seconds<=0)return draw()
        el.textContent='Còn '+Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
      }
      for(const el of board.querySelectorAll('[data-priority-until]')){
        const seconds=Math.ceil((Number(el.dataset.priorityUntil)-at)/1000)
        const active=seconds>0 && Number(el.dataset.priorityCount)>0
        el.classList.toggle('of-first',active)
        el.textContent=active ? 'Ưu tiên '+el.dataset.priorityCount+' shipper ít đơn · Hết ưu tiên sau '+seconds+' giây' : 'Mọi shipper đang rảnh trong nhóm đã chọn đều có thể nhận.'
      }
    }
    function draw(){
      const at=clock()
      const rows=offers.map(o=>({o,state:stateOf(o,at)})).filter(r=>Object.hasOwn(stages,r.state))
      const q=fold(view.query)
      const scoped=rows.filter(({o})=>view.origin==='all'||(view.origin==='team'?fromTeam(o):!fromTeam(o)))
      const list=scoped.filter(({o,state})=>(view.state==='all'||view.state===state)&&
        (!q||fold([o.ref,o.from,o.to,o.contents,o.senderPhone,o.receiverPhone,o.teamName,o.driverName,o.createdBy].join(' ')).includes(q)))
      list.sort((a,b)=>order[a.state]-order[b.state]||b.o.created-a.o.created)
      if(chips)chips.innerHTML=Object.entries({all:['Tất cả'],...stages}).map(([key,[label]])=>{
        const on=key===view.state
        const count=key==='all'?scoped.length:scoped.filter(r=>r.state===key).length
        return `<button type="button" class="chip${on?' active':''}" aria-pressed="${on}" data-offer-filter="${key}">${label}<b>${count}</b></button>`
      }).join('')
      if(origin){
        const nTeam=rows.filter(({o})=>fromTeam(o)).length, nOffice=rows.length-nTeam
        origin.innerHTML=[['all','Tất cả nguồn',rows.length],['team','Quản lý tạo',nTeam],['office','Văn phòng tạo',nOffice]].map(([key,label,count])=>{
          const on=key===view.origin
          return `<button type="button" class="chip${on?' active':''}" aria-pressed="${on}" data-offer-origin="${key}">${label}<b>${count}</b></button>`
        }).join('')
      }
      board.innerHTML=list.length ? list.slice(0,view.limit).map(({o,state})=>card(o,state)).join('') :
        `<section class="card empty of-empty">${icon('package',28)}${!offers.length?
          '<h3>Chưa tạo đơn nào</h3><p>Chọn Tạo đơn để nhập khu vực, nội dung cần mua, SĐT, phí và shipper sẽ chạy đơn. Bạn sẽ xem lại trước khi gửi.</p>':
          view.origin==='team'?'<h3>Chưa có đơn quản lý tạo</h3><p>Đơn quản lý tạo trên /quan-ly hiện ở đây. Chọn Tất cả nguồn nếu đang lọc.</p>'+button('clear','Xóa bộ lọc','','link'):
          '<h3>Không có đơn phù hợp</h3>'+button('clear','Xóa bộ lọc','','link')}</section>`
      $('#offer-more').hidden=list.length<=view.limit
      countdown()
    }
    if(query){
      query.value=view.query
      query.oninput=()=>{view.query=query.value;view.limit=24;draw()}
    }
    draw()
    if(offers.some(o=>stateOf(o,now)==='open')){
      const timer=setInterval(()=>{
        if(!root.isConnected||!offers.some(o=>o.state==='open'&&o.expires>clock()-1500)){clearInterval(timer);if(root.isConnected)draw();return}
        if(!document.hidden)countdown()
      },1000)
    }
    function confirm(title,content,body,submit,message,back=closeModal,danger=false){
      modal(title,`<div id="of-check" class="stack">${content}
        <div class="wrap end"><button type="button" class="btn" id="offer-back">Quay lại</button>
        <button type="button" class="btn ${danger?'danger':'primary'}" id="offer-confirm">${submit}</button></div></div>`)
      $('#offer-back').onclick=back
      const apply=$('#offer-confirm')
      apply.onclick=async()=>{
        if(apply.disabled)return
        if(!root.isConnected)return notify('Dữ liệu đã thay đổi. Hãy mở lại bảng tạo đơn.')
        apply.disabled=true
        try{
          if(body.action==='offerPost')Object.assign(view,{state:'all',query:'',limit:24})
          await send(body,message)
        }catch(e){notify(e?.message||'Chưa thể cập nhật đơn. Hãy làm mới để kiểm tra.')}
        finally{if(apply.isConnected)apply.disabled=false}
      }
      $('#offer-back').focus()
    }
    function editor(draft={}){
      const editing=!!draft.editing
      const selected=(a,b)=>a===b?' selected':''
      const priorTeam=draft.teamId&&!teams.some(t=>t.id===draft.teamId)
      const input=(id,value,placeholder,max=70,extra='')=>`<input autocomplete="off" id="offer-${id}" value="${esc(value)}" placeholder="${esc(placeholder)}" maxlength="${max}" ${extra}>`
      let mode=draft.rateMode==='percent'?'percent':draft.rate===null?'later':'flat'
      const format=n=>n==null?'':n.toLocaleString('vi-VN')
      const modes=[['flat','Tiền (₫)'],['percent','Phần trăm (%)'],['later','Chốt sau']]
      const presets=(list,unit,attr)=>list.map(n=>`<button type="button" data-fee-${attr}="${n}">${format(n)}${unit}</button>`).join('')
      const feeRates=window.ryoPricing?.rates(data)||{low:1000,high:2000}
      modal(editing?'Sửa đơn':'Tạo đơn',`<div id="of-form" class="stack">
        <div id="offer-audience" ${editing?'hidden':''}>
        <div class="fields">
          ${field('Gửi cho',`<select id="offer-team">
            ${priorTeam?'<option value="?" selected disabled>Chọn lại nhóm</option>':''}
            <option value="">Toàn đội · ${free(drivers)} rảnh</option>
            ${teams.map(t=>`<option value="${esc(t.id)}"${selected(draft.teamId,t.id)}>${esc(t.name)} · ${free(drivers,t)} rảnh</option>`).join('')}
          </select>`)}
          ${field('Shipper chạy đơn',`<select id="offer-driver"></select>`)}
        </div>
        <p id="offer-eligible" role="status"></p>
        <div id="offer-wait">
          ${field('Thời gian chờ nhận',`<select id="offer-minutes">${[5,10,15,30].map(m=>`<option value="${m}"${selected(draft.minutes??10,m)}>${m} phút</option>`).join('')}</select>`)}
          <div class="of-fair">
            <label><input type="checkbox" id="offer-priority" aria-describedby="offer-priority-help" ${draft.prioritySeconds===0?'':'checked'}>Ưu tiên shipper ít đơn</label>
            <p id="offer-priority-help" class="small">Ưu tiên 20 giây cho người giao ít đơn Ryo và đơn ngoài nhất hôm nay. Nếu bằng nhau hoặc hết người ưu tiên, mọi shipper rảnh trong nhóm đều có thể nhận.</p>
          </div>
        </div>
        </div>
        <details class="of-paste"${editing?'':' open'}>
          <summary>Dán tin Fanpage / Zalo</summary>
          <p class="small">Sao chép tin khách rồi dán. Ứng dụng điền SĐT, khu vực và hàng cần mua. Bạn kiểm tra rồi mới tạo đơn. Chưa kết nối Fanpage hay Zalo OA tự kéo tin — việc đó cần app secret, hỏi trước vì Meta/Zalo có thể tính phí xét duyệt.</p>
          <textarea id="offer-paste" rows="4" maxlength="2000" placeholder="Ví dụ, Zalo: lấy chợ Giồng Riềng giao bến xe. Gửi 0912 345 678 nhận 0987 654 321. Mua 2kg gạo."></textarea>
          <button type="button" class="btn sm" id="offer-parse">Điền vào đơn</button>
        </details>
        <div class="of-entry">
          <div class="fields">
            ${field('Khu vực lấy hàng',input('from',draft.from,'Ví dụ, chợ Giồng Riềng'))}
            ${field('Khu vực giao',input('to',draft.to,'Ví dụ, gần bến xe'))}
            ${field('SĐT người gửi',input('sender-phone',draft.senderPhone,'Ví dụ, 0912 345 678',24,'type="tel" inputmode="tel"'))}
            ${field('SĐT người nhận',input('receiver-phone',draft.receiverPhone,'Ví dụ, 0987 654 321',24,'type="tel" inputmode="tel"'))}
          </div>
          ${field('Nội dung / cần mua',`<textarea id="offer-contents" maxlength="200" rows="2" placeholder="Ví dụ, 2kg gạo, 1 lốc sữa">${esc(draft.contents||'')}</textarea>`)}
          <p class="small">Shipper thấy nội dung này trên trang chấm công trước khi nhận đơn. Không ghi số điện thoại vào đây. Nếu giao thẳng, shipper thấy đơn ngay. Nếu để ai nhận trước, SĐT hiện sau khi nhận. Ghi chú riêng cho thông tin khác.</p>
        </div>
        <section class="of-fees" aria-labelledby="offer-fee-title">
          <div class="of-fee-head">
            <h3 id="offer-fee-title">Phí shipper nộp Ryo</h3>
            <div class="of-fee-modes" role="group" aria-label="Cách tính phí">
              ${modes.map(([key,title])=>`<button type="button" data-fee-mode="${key}" aria-pressed="${mode===key}">${title}</button>`).join('')}
            </div>
          </div>
          <div class="fields">
            ${field('Số km',input('km',draft.km||'','Ví dụ, 4,5',6,'inputmode="decimal"'))}
            ${field('Cước khách trả shipper (₫)',input('fare',format(draft.fare),'Có thể để trống',15,'inputmode="numeric"'))}
            <p id="offer-km-hint" class="small">Nhập km để hiện giá. Có thể sửa cước.</p>
            <div id="of-flat" class="of-fee-value">
              ${field('Số tiền nộp Ryo (₫)',input('rate',mode==='flat'?format(draft.rate):'','Nhập số tiền',15,'inputmode="numeric"'))}
              <div class="of-presets">${presets([feeRates.low,feeRates.high],' ₫','amount')}</div>
            </div>
            <div id="of-percent" class="of-fee-value" hidden>
              ${field('Tỷ lệ trên cước (%)',input('percent',mode==='percent'&&draft.rateBps!=null?percent(draft.rateBps):'','Ví dụ, 7,5',8,'inputmode="decimal"'))}
              <div class="of-presets">${presets([5,10,15],'%','percent')}</div>
            </div>
            <p id="of-later" class="small" hidden>Bạn có thể xác nhận phí ở mục Đơn ngoài sau khi giao xong.</p>
          </div>
          <div id="offer-fee-preview" aria-live="polite" aria-atomic="true"></div>
        </section>
        <div class="of-entry">
          ${field('Ghi chú riêng (tùy chọn)',input('details',draft.details,'Thông tin cần thiết để giao hàng',300))}
          <p class="small row">${icon('lock-keyhole',15)}Chỉ bạn và shipper nhận đơn thấy ghi chú. Tin Zalo không kèm ghi chú.</p>
        </div>
        <div class="wrap end">${op('close','Hủy')}<button class="btn primary" type="button" id="offer-review">${editing?'Xem lại sửa đổi':'Xem lại đơn'} ${icon('arrow-right',16)}</button></div>
      </div>`,true)
      const select=$('#offer-team'),pick=$('#offer-driver'),info=$('#offer-eligible'),review=$('#offer-review'),wait=$('#offer-wait')
      const scope=()=>teams.find(t=>t.id===select.value)
      const people=()=>select.value&&!scope()?[]:idle(drivers,scope())
      function fillDrivers(){
        const rows=people()
        const keep=rows.some(d=>d.id===pick.value)?pick.value:rows.some(d=>d.id===draft.driverId)?draft.driverId:''
        pick.innerHTML=`<option value="">Ai nhận trước · ${rows.length} rảnh</option>`+
          rows.map(d=>`<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')
        pick.value=keep
      }
      function check(){
        if(editing){
          review.disabled=false
          wait.hidden=true
          info.textContent='Giữ nguyên người nhận và thời hạn. Chỉ sửa khu vực, nội dung, SĐT và phí.'
          return
        }
        fillDrivers()
        const rows=people()
        const assigned=rows.find(d=>d.id===pick.value)
        const n=rows.length
        review.disabled=!n||(pick.value&&!assigned)
        wait.hidden=!!assigned
        info.classList.toggle('of-warn',!n)
        const pushed=rows.filter(d=>d.pushOn).length
        info.textContent=assigned ? 'Giao thẳng cho '+assigned.name+'. Đơn hiện ngay trên trang chấm công của người đó.'+(assigned.pushOn?' Máy người đó đã bật báo nền.':' Người này chưa bật báo nền.') :
          n ? n+' shipper đang rảnh có thể nhận đơn.'+(pushed?' '+pushed+' đã bật báo nền.':' Chưa ai bật báo nền — nhắc Bật báo nền trên trang chấm công.') :
          select.value&&!scope() ? 'Nhóm cũ đã ngừng hoạt động. Hãy chọn lại nơi phát.' :
          'Chưa có shipper rảnh. Hãy chọn nhóm khác hoặc làm mới danh sách.'
      }
      const fare=$('#offer-fare'),fixed=$('#offer-rate'),pct=$('#offer-percent')
      const estimate=$('#offer-fee-preview')
      const fees=()=>calcFee(mode,fare.value.trim(),fixed.value.trim(),pct.value.trim())
      window.ryoPricing?.bindQuote($('#offer-km'),fare,$('#offer-km-hint'),data,format)
      function preview(){
        const values=fees()
        const {rate,fare:amount,error}=values
        const net=amount==null||rate==null?null:amount-rate
        estimate.classList.toggle('of-warn',error?!values.empty:net<0)
        if(error)estimate.textContent=error
        else if(mode==='later')estimate.textContent='Đơn chưa chốt phí. Tiền thu hộ COD được tính riêng.'
        else estimate.innerHTML=`<span>Phí nộp Ryo <b>${labelRate(values)}</b></span>
          <span>${net==null?'Nhập cước để xem tiền thực nhận':(net<0?'Phí vượt cước · ':'')+'Shipper thực nhận <b>'+vnd(net)+'</b>'}</span>`
        for(const b of document.querySelectorAll('#of-form .of-presets button')){
          const selected=values.rateMode==='flat'?Number(b.dataset.feeAmount)===rate:
            values.rateMode==='percent'&&Number(b.dataset.feePercent)*100===values.rateBps
          b.setAttribute('aria-pressed',String(selected))
        }
      }
      function choose(key){
        mode=key
        for(const b of document.querySelectorAll('#of-form [data-fee-mode]'))b.setAttribute('aria-pressed',String(b.dataset.feeMode===mode))
        $('#of-flat').hidden=fixed.disabled=mode!=='flat'
        $('#of-percent').hidden=pct.disabled=mode!=='percent'
        $('#of-later').hidden=mode!=='later'
        fare.required=mode==='percent'
        fare.placeholder=fare.required?'Nhập cước để tính phí':'Có thể để trống'
        preview()
      }
      const box=$('#of-form .of-fees')
      box.oninput=box.onchange=preview
      box.onclick=e=>{
        const b=e.target.closest('button')
        if(!b)return
        if(b.dataset.feeMode)return choose(b.dataset.feeMode)
        if(b.dataset.feeAmount)fixed.value=format(Number(b.dataset.feeAmount))
        if(b.dataset.feePercent)pct.value=b.dataset.feePercent
        preview()
      }
      choose(mode)
      select.onchange=pick.onchange=check
      check()
      $('#offer-parse').onclick=()=>{
        const parsed=parseInbound($('#offer-paste').value)
        if(parsed.error)return notify(parsed.error)
        const put=(id,value)=>{if(value)$('#offer-'+id).value=value}
        put('from',parsed.from)
        put('to',parsed.to)
        put('contents',parsed.contents)
        put('sender-phone',parsed.senderPhone)
        put('receiver-phone',parsed.receiverPhone)
        notify(parsed.from&&parsed.to&&parsed.senderPhone?'Đã điền từ tin '+((parsed.channel||'kênh'))+'. Hãy kiểm tra rồi xem lại đơn.':'Chưa đủ khu vực hoặc SĐT. Hãy sửa tay các ô còn trống.')
      }
      review.onclick=()=>{
        const warn=(name,msg)=>{$('#offer-'+name).focus();notify(msg)}
        const values={}
        for(const key of ['from','to','contents','details']){
          const value=$('#offer-'+key).value.trim().normalize(key==='from'||key==='to'?'NFKC':'NFC')
          if(key==='from'||key==='to'){
            if(!value||value.length>70)return warn(key,'Nhập khu vực từ 1 đến 70 ký tự.')
            if(value.replace(/\D/g,'').length>7||/https?:|www\.|@/i.test(value))return warn(key,'Không ghi số điện thoại, email hoặc đường dẫn ở khu vực công khai. Hãy dùng ô SĐT người gửi và SĐT người nhận.')
          }
          if(key==='contents'){
            if(!value||value.length>200)return warn(key,'Nhập nội dung cần mua từ 1 đến 200 ký tự.')
            if(value.replace(/\D/g,'').length>7||/https?:|www\.|@/i.test(value))return warn(key,'Không ghi số điện thoại, email hoặc đường dẫn vào nội dung cần mua.')
          }
          if(value.length>(key==='contents'?200:300)||/[\u0000-\u001F\u007F]/.test(value))return warn(key,'Chỉ nhập một dòng, tối đa '+(key==='contents'?200:300)+' ký tự.')
          values[key]=value
        }
        const senderPhone=parsePhone($('#offer-sender-phone').value)
        const receiverPhone=parsePhone($('#offer-receiver-phone').value)
        if(!senderPhone)return warn('sender-phone','Nhập SĐT người gửi gồm 8 đến 15 chữ số.')
        if(!receiverPhone)return warn('receiver-phone','Nhập SĐT người nhận gồm 8 đến 15 chữ số.')
        values.senderPhone=senderPhone
        values.receiverPhone=receiverPhone
        const fee=fees()
        if(fee.error)return warn(fee.field,fee.error)
        Object.assign(values,fee)
        if(editing){
          const body={action:'offerEdit',offerId:draft.id,...values}
          confirm('Xác nhận sửa đơn '+esc(draft.ref||'')+'?',`<div class="of-review">
            ${route(body)}${cost(body)}
            ${body.details?line('<b>Ghi chú riêng</b><p>'+esc(body.details)+'</p>','lock-keyhole'):''}
          </div>
          <p>Shipper đang xem đơn sẽ thấy nội dung mới sau khi làm mới.</p>`,
          body,'Lưu thay đổi','Đã lưu thay đổi đơn '+(draft.ref||'')+'.',()=>editor({...draft,...body,editing:true,km:$('#offer-km')?.value||draft.km}))
          return
        }
        const target=scope()
        const rows=people()
        const assigned=rows.find(d=>d.id===pick.value)
        if(select.value&&!target||!rows.length||pick.value&&!assigned)return check()
        const minutes=Number($('#offer-minutes').value)
        const prioritySeconds=assigned?0:$('#offer-priority').checked?20:0
        const body={action:'offerPost',requestId:crypto.randomUUID(),...values,teamId:target?.id||null,minutes,prioritySeconds}
        if(assigned)body.driverId=assigned.id
        confirm('Xác nhận tạo đơn',`<div class="of-review">
          <h3>${assigned?'Giao thẳng cho '+esc(assigned.name):((target?'Nhóm '+esc(target.name):'Toàn đội')+' · '+rows.length+' người đang rảnh')}</h3>
          ${assigned?'<span class="small">Đơn vào Đang giao ngay, không chờ nhận.</span>':`<span class="small">Chờ nhận trong ${minutes} phút</span>`}
          <p class="of-mode">${assigned?'Shipper đã chọn thấy đơn ngay trên trang chấm công. Người khác trong nhóm không nhận được đơn này.':
            prioritySeconds?'Ưu tiên shipper ít đơn trong 20 giây đầu, sau đó mở cho mọi shipper rảnh trong nhóm đã chọn. Nếu tất cả bằng nhau hoặc nhóm ưu tiên không còn ai rảnh, đơn mở ngay.':'Mở ngay cho mọi shipper rảnh trong nhóm đã chọn.'}</p>
          ${route(body)}${cost(body)}
          ${body.details?line('<b>Ghi chú riêng</b><p>'+esc(body.details)+'</p>','lock-keyhole'):''}
        </div>
        <p>${assigned?'Xác nhận để giao đơn cho '+esc(assigned.name)+'.':'Người nhận thành công đầu tiên trên trang chấm công sẽ giữ đơn.'} Máy chủ gửi thông báo đẩy cho shipper đã bật báo nền.</p>`,
        body,'Tạo đơn',assigned?'Đã giao đơn cho '+assigned.name+'. Đơn đang hiện trên trang chấm công.':'Đã tạo đơn và gửi tới shipper. Bạn có thể sao chép tin để gửi vào nhóm Zalo.',()=>editor({...body,km:$('#offer-km')?.value||draft.km}))
      }
    }
    root.onclick=async e=>{
      const b=e.target.closest('[data-offer],[data-offer-filter],[data-offer-origin]')
      if(!b)return
      const {offer:action,id,offerFilter,offerOrigin}=b.dataset
      if(offerFilter){view.state=offerFilter;view.limit=24;draw();return}
      if(offerOrigin){view.origin=offerOrigin;view.limit=24;draw();return}
      if(action==='clear'){view.state='all';view.origin='all';view.query=query.value='';view.limit=24;draw();return}
      if(action==='more'){view.limit+=24;return draw()}
      if(action==='add')return editor()
      const o=offers.find(item=>item.id===id)
      if(!o)return notify('Hãy làm mới để kiểm tra lại đơn.')
      const state=stateOf(o,clock())
      if(action==='private')return modal('Ghi chú riêng · '+o.ref,`<p class="pre">${esc(o.details)}</p><div class="wrap end">${op('close','Đóng')}</div>`)
      if(action==='again'&&['expired','cancelled'].includes(state))return editor({...o,details:'',minutes:10})
      if(action==='edit'&&['open','taken'].includes(state))return editor({...o,editing:true,minutes:10})
      if((action==='copy'||action==='withdraw')&&state!=='open'){draw();return notify('Đơn không còn chờ nhận. Hãy làm mới để kiểm tra.')}
      if(action==='copy'){
        const text=['Ryo Giồng Riềng có đơn ngoài '+o.ref+' đang chờ nhận đến '+stamp(o.expires)+'.',
          'Anh em đang rảnh hãy dừng xe an toàn, mở trang chấm công và bấm Nhận đơn nếu đơn còn hiện.',
          groupUrl].filter(Boolean).join('\n')
        try{await clipboard(text)}catch{modal('Tin nhắn nhóm Zalo',`<textarea readonly rows="7">${esc(text)}</textarea>`)}
        return
      }
      const commands={
        withdraw:['offerWithdraw','Thu hồi đơn','Đơn sẽ ngừng hiển thị cho shipper. Bạn có thể tạo lại nếu cần.'],
        cancel:['offerCancel','Hủy đơn','Chỉ hủy sau khi đã trao đổi với shipper. Shipper sẽ trở lại trạng thái rảnh, không cộng đơn và không thu phí.'],
        finish:['offerFinish','Hoàn tất đơn','Xác nhận giao thành công sẽ cộng một đơn ngoài và chuyển shipper về trạng thái rảnh. '+(o.rate==null?'Hãy xác nhận mức phí sau tại Đơn ngoài.':o.rate===0?'Đơn này được miễn phí nộp Ryo.':'Phí cần thu là '+vnd(o.rate)+'.')],
        remove:['offerDelete','Xóa đơn','Xóa hẳn đơn khỏi danh sách. Không hoàn tác.'+(state==='taken'?' Shipper đang giao sẽ trở lại rảnh, không cộng đơn và không thu phí.':state==='done'?' Chuyến Đơn ngoài chưa thu cũng bị gỡ.':'')]
      }
      if(!Object.hasOwn(commands,action)||(action==='finish'||action==='cancel')&&state!=='taken'||action==='withdraw'&&state!=='open')return
      const [name,title,message]=commands[action]
      confirm(title+' '+o.ref+'?',`${o.driverName?'<h3>'+esc(o.driverName)+'</h3>':''}${route(o)}${cost(o)}<p>${message}</p>`,
        {action:name,offerId:o.id},title,action==='remove'?'Đã xóa '+o.ref+' khỏi danh sách.':'Đã '+title.toLowerCase()+' '+o.ref+'.',closeModal,action!=='finish')
    }
  }
  globalThis.ryoOffers={render,init,calcFee}
})()
