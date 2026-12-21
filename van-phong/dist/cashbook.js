// Private manual cashbook. Order data and local cash entries are independent.
;(() => {
  'use strict'
  const DAY=86400000, OFFSET=25200000, MAX=1000000000
  const date=t=>new Date(t+OFFSET).toISOString().slice(0,10)
  const format=d=>d.split('-').reverse().join('/')
  const shift=(d,n)=>new Date(Date.parse(d)+n*DAY).toISOString().slice(0,10)
  const validDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&d>='1900-01-01'&&Number.isFinite(Date.parse(d))&&shift(d,0)===d
  const value=n=>Number.isSafeInteger(n)&&n>=0
  const money=n=>Number.isSafeInteger(n)?n.toLocaleString('vi-VN')+' ₫':'Chưa đủ dữ liệu'
  const check=(ok,text)=>{if(!ok)throw Error(text)}
  const total=(rows,fn)=>rows.reduce((a,b)=>a+fn(b),0)
  const sum=(rows,kind)=>total(rows,r=>r.kind===kind?r.amount:0)
  const clean=(s,n)=>typeof s==='string'&&s.length<=n&&!/[\p{Cc}\u202A-\u202E\u2066-\u2069]/u.test(s)
  const amount=s=>{
    const text=s.trim().replace(/\s*(?:vn[đd]|[đ₫])$/iu,'')
    const num=/^(?:\d+|\d{1,3}([. ,\u00a0\u202f])\d{3}(?:\1\d{3})*)$/.test(text)?Number(text.replace(/\D/g,'')):0
    return num>0&&num<=MAX?num:0
  }
  function parseCashbook(raw=[]){
    check(Array.isArray(raw)&&raw.length<=20000,'Sổ thu chi chỉ nhận tối đa 20.000 phiếu.')
    const ids=new Set()
    return raw.map(r=>{
      check(r&&typeof r.id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(r.id)&&!ids.has(r.id)&&value(r.updated)&&r.updated<8640000000000000-OFFSET,'Mã phiếu bị trùng hoặc không hợp lệ.')
      check(validDate(r.date)&&['in','out'].includes(r.kind),'Kiểm tra lại ngày và loại phiếu.')
      check(value(r.amount)&&r.amount>0&&r.amount<=MAX,'Số tiền phải từ 1 đến 1.000.000.000 đồng.')
      check(clean(r.category,50)&&r.category.trim()&&clean(r.note,240),'Kiểm tra lại hạng mục và ghi chú.')
      ids.add(r.id)
      return {id:r.id,date:r.date,kind:r.kind,category:r.category.trim(),amount:r.amount,note:r.note.trim(),updated:r.updated}
    })
  }
  function savedRates(){
    try{
      const r=JSON.parse(localStorage.getItem('ryo-payroll-preferences-v1'))
      return {perOrder:r?.perOrder,percent:r?.percent,hourly:r?.hourly}
    }catch{return {}}
  }
  function calculate(drivers,entries,day,now,rates=savedRates()){
    check(validDate(day)&&day<=date(now),'Chọn ngày không muộn hơn hôm nay.')
    const week=Array.from({length:7},(_,i)=>({date:shift(day,i-6),income:0,expense:0,ryo:0,outside:0}))
    const days=new Map(week.map(d=>[d.date,d]))
    const bucket=ms=>value(ms)&&ms<=now?days.get(date(ms)):undefined
    const current=week[6]
    for(const r of entries){
      const d=days.get(r.date)
      if(d)d[r.kind==='in'?'income':'expense']+=r.amount
    }
    let pay
    try{pay=globalThis.ryoPayroll.calculate(drivers,{...rates,from:day,to:day,now})}
    catch{throw Error('Chưa đọc được mức công. Kiểm tra lại trong Chấm công và tiền công.')}
    const flow={gross:0,split:0,pendingSplit:0,managerDue:0,ryoDue:0,noManager:0}
    const people=drivers.map((d,i)=>{
      const x=pay.rows[i]
      let cancelled=0
      for(const o of d.orders||[]){
        const b=bucket(o.closed)
        if(b&&o.state==='done')b.ryo++
        if(b===current&&o.state==='cancelled')cancelled++
      }
      for(const t of d.outside||[]){
        if(!value(t.count)||!t.count||t.count>30)continue
        const b=bucket(t.end)
        if(!b)continue
        b.outside+=t.count
        if(b!==current||!value(t.rate)||!t.rate||t.rate>100000000)continue
        const gross=t.count*t.rate,s=t.share
        flow.gross+=gross
        if(!s){flow.noManager+=t.count;continue}
        if(!value(s.amount)||s.amount>gross){flow.pendingSplit+=t.count;continue}
        flow.split+=s.amount
        const collected=value(t.collected)&&t.collected<=now
        if(value(s.settled)&&s.settled<=now)continue
        if(s.flow==='manager'){
          if(collected)flow.managerDue+=gross-s.amount
        }else if(collected||s.flow==='confirmed')flow.ryoDue+=s.amount
      }
      const ryo=x.orders.length,closed=ryo+cancelled
      return {name:x.name,ryo,cancelled,outside:x.jobs,clock:x.clockMs,
        rate:closed?Math.round(1000*ryo/closed)/10:null}
    }).filter(x=>x.ryo||x.cancelled||x.outside||x.clock).sort((a,b)=>b.ryo+b.outside-a.ryo-a.outside||a.name.localeCompare(b.name,'vi'))
    const list=entries.filter(e=>e.date===day).sort((a,b)=>b.updated-a.updated)
    const fee=total(pay.rows,r=>r.fee), missing=total(pay.rows,r=>r.feeMissing)
    const warnings=[
      missing&&missing+' đơn Ryo thiếu cước',
      pay.partial&&pay.partial+' đơn chưa tính đủ công',
      pay.unrated&&pay.unrated+' đơn ngoài chưa chốt phí',
      flow.pendingSplit&&flow.pendingSplit+' đơn chưa có mức chia',
      pay.missingDate&&pay.missingDate+' đơn Ryo thiếu giờ hoàn tất'
    ].filter(Boolean)
    const margin=warnings.length?null:fee+flow.gross-pay.total-flow.split
    return {day,now,week,list,...current,balance:current.income-current.expense,flow,people,fee,margin,missing,pay,warnings,cancelled:total(people,p=>p.cancelled)}
  }
  const btn=(key,label,glyph='',cls='btn sm',id='',disabled=false)=>`<button type="button" data-cb="${key}" data-id="${esc(id)}" class="${cls}" ${disabled?'disabled':''}>${glyph?icon(glyph,16):''}${esc(label)}</button>`
  const info=(name,text)=>`<div class="cb-line"><span>${esc(name)}</span><b>${esc(text)}</b></div>`
  const metric=(key,caption,n,hint,kind='')=>`<div class="card cb-metric ${kind}"><span>${caption}</span><strong id="cb-${key}">${esc(money(n))}</strong><small>${esc(hint)}</small></div>`
  const partial=(n,count)=>!count?money(n):money(n)+' + ?'
  const cap=(n,text)=>n+' '+text
  function operating(r){
    const {flow:f,pay:p}=r
    return [
      ['Cước giao Ryo',partial(r.fee,r.missing)],
      ['Phí đơn ngoài',partial(f.gross,p.unrated)],
      ['Công shipper tạm tính',partial(p.total,p.partial)],
      ['Hoa hồng dự kiến',partial(f.split,f.pendingSplit+p.unrated)],
      ['Tạm còn từ đơn',money(r.margin)]
    ]
  }
  function outstanding(r){
    const {flow:f,pay:p}=r
    return [
      ['COD còn bàn giao',partial(p.pending,p.codMissing)],
      ['Phí ngoài còn thu từ shipper',partial(p.due,p.unrated)],
      ['Quản lý còn nộp Ryo',partial(f.managerDue,f.pendingSplit)],
      ['Ryo còn trả quản lý',partial(f.ryoDue,f.pendingSplit)]
    ]
  }
  function caution(r){
    const x=[...r.warnings]
    if(r.pay.codMissing)x.push(r.pay.codMissing+' đơn chưa nhập COD')
    if(r.flow.noManager)x.push(r.flow.noManager+' đơn chưa gán quản lý, đang tính không chia')
    return x.join(' · ')
  }
  function summary(r){
    return ['TỔNG KẾT NGÀY '+format(r.day),'Cập nhật '+local(r.now).slice(11)+' ngày '+format(date(r.now))+' · Giờ Việt Nam',
      '','Phiếu thực thu, thực chi trên máy',
      'Thu · '+money(r.income),'Chi · '+money(r.expense),'Chênh lệch · '+money(r.balance),
      '','Theo ngày kết thúc đơn và chuyến',
      'Đã giao · '+r.ryo+' đơn Ryo và '+r.outside+' đơn ngoài','Đã hủy · '+r.cancelled+' đơn Ryo',
      ...operating(r).map(x=>x.join(' · ')),
      '','Còn đối soát của các đơn trên đến lúc cập nhật',
      ...outstanding(r).map(x=>x.join(' · ')),
      ...(caution(r)?['',caution(r)]:[]),
      '','Tiền thu hộ tách riêng. Tạm còn từ đơn chưa trừ chi phí văn phòng. Không cộng hai bảng với nhau.'
    ].join('\n')
  }
  const cell=val=>{
    let text=String(val)
    if(typeof val==='string'&&/^[\s\p{Cf}\p{Cc}]*[=+@\-＝＋＠－]/u.test(text))text="'"+text
    return '"'+text.replaceAll('"','""')+'"'
  }
  function exportCSV(r){
    const rows=[['Ngày','Loại phiếu','Hạng mục','Thu (đ)','Chi (đ)','Ghi chú','Sửa lần cuối (GMT+7)','Mã phiếu'],
      ...r.list.map(x=>[x.date,x.kind==='in'?'Thu':'Chi',x.category,x.kind==='in'?x.amount:0,x.kind==='out'?x.amount:0,x.note,local(x.updated).replace('T',' '),x.id])]
    return '\ufeff'+rows.map(row=>row.map(cell).join(',')).join('\r\n')+'\r\n'
  }
  let selected='',snapshotDay='',mode='cash',limit=12,kind='all',saving=false
  function render(drivers,now){
    const today=date(now)
    if(snapshotDay!==today){selected=snapshotDay=today;limit=12;kind='all'}
    return `<div id="cb-book" class="stack">
      <section class="card pad cb-header">
       <div class="between wrap"><div><h2>Sổ thu chi</h2><p class="small">Giờ Việt Nam · Dữ liệu điều phối lúc ${local(now).slice(11)}</p></div>
        <div class="wrap">${btn('income','Phiếu thu','plus','btn primary')}${btn('expense','Phiếu chi','minus','btn')}</div>
       </div>
       <div class="between wrap">
        <div class="wrap cb-dates">${btn('yesterday','Hôm qua','','chip')}${btn('today','Hôm nay','','chip')}
         <input type="date" id="cb-date" aria-label="Ngày ghi sổ" min="1900-01-01" max="${today}" value="${selected}">
        </div>
        <div class="wrap"><button type="button" data-fleet="refresh" class="btn sm">${icon('refresh-cw',16)} Làm mới</button>${btn('summary','Tổng kết ngày','file-text','btn sm soft')}</div>
       </div>
      </section>
      <div id="cb-day" class="stack"></div>
    </div>`
  }
  function trend(r){
    const cash=mode==='cash',a=cash?'income':'ryo',b=cash?'expense':'outside'
    const labelA=cash?'Thu':'Ryo',labelB=cash?'Chi':'Đơn ngoài'
    const display=n=>cash?money(n):n.toLocaleString('vi-VN')+' đơn'
    const max=Math.max(1,...r.week.flatMap(d=>[d[a],d[b]]))
    const legend=(name,key,cls)=>`<span><i class="cb-dot ${cls}"></i>${name} <b>${display(total(r.week,d=>d[key]))}</b></span>`
    const bar=(n,color)=>`<span class="cb-bar ${color}" style="height:${n?Math.max(2,100*n/max):0}%"></span>`
    return `<div class="between wrap"><h3>Xu hướng 7 ngày</h3><div class="row">${btn('cash','Thu chi','','chip'+(cash?' active':''))}${btn('orders','Đơn giao','','chip'+(cash?'':' active'))}</div></div>
    <div class="cb-legend">${legend(labelA,a,'')}${legend(labelB,b,'cb-alt')}</div>
    <div class="cb-chart">
      ${r.week.map(d=>{
        const caption=format(d.date)+' · '+labelA+' '+display(d[a])+' · '+labelB+' '+display(d[b])
        return `<button type="button" data-cb="date" data-id="${d.date}" title="${caption}" aria-label="${caption}" aria-pressed="${d.date===r.day}">
          <span class="cb-bars">${bar(d[a],'')}${bar(d[b],'cb-alt')}</span><span>${format(d.date).slice(0,5)}</span>
        </button>`
      }).join('')}
    </div>
    <p class="small">${max===1&&r.week.every(d=>!d[a]&&!d[b])?'Chưa có số liệu trong 7 ngày này. ':''}Chọn một ngày để xem chi tiết.</p>`
  }
  function register(r){
    const rows=r.list.filter(e=>kind==='all'||e.kind===kind)
    return `<section class="card cb-register pad">
      <div class="between wrap"><h2>Phiếu ngày ${format(selected)}</h2>${btn('csv','Xuất CSV','download','btn sm','',!r.list.length)}</div>
      <div class="wrap cb-filter">${[['all','Tất cả'],['in','Thu'],['out','Chi']].map(([k,l])=>btn('filter',l,'','chip'+(kind===k?' active':''),k)).join('')}</div>
      ${rows.slice(0,limit).map(e=>`<div class="cb-entry">
        <div class="cb-cat"><span class="cb-symbol cb-${e.kind}">${icon(e.kind==='in'?'arrow-down':'arrow-up',17)}</span>
          <div><strong>${esc(e.category)}</strong><small>${esc(e.note||'Không ghi chú')}</small></div></div>
        <b class="cb-${e.kind}">${e.kind==='in'?'+':'−'}${money(e.amount)}</b>
        <div class="wrap">${btn('edit','Sửa','','btn sm',e.id)}${btn('delete','Xóa','','btn sm danger',e.id)}</div>
      </div>`).join('')||`<p class="cb-empty">Chưa có phiếu ${kind==='out'?'chi ':kind==='in'?'thu ':''}trong ngày này.</p>`}
      ${rows.length>limit?btn('more','Xem thêm','chevron-down','link'):''}
      <p class="small">CSV gồm tất cả phiếu của ngày đã chọn, kể cả ghi chú. Chỉ chia sẻ với người phụ trách sổ.</p>
    </section>`
  }
  function performance(r){
    const mins=t=>Math.floor(t/3600000)+' giờ '+Math.floor(t/60000%60)+' phút'
    return `<section class="card pad"><div class="between wrap"><h2>Hiệu suất theo shipper</h2>
      <button type="button" class="link" data-fleet="tab" data-id="payroll">Bảng công ${icon('arrow-right',16)}</button></div>
      <p class="small">Tỷ lệ giao Ryo tính trên đơn đã giao và đã hủy trong ngày. Không tính đơn đang giao và đơn ngoài.</p>
      ${r.people.length?`<div class="cb-table" tabindex="0" role="region" aria-label="Hiệu suất giao đơn">
       <table><thead><tr><th>Shipper</th><th>Trong ca</th><th>Giao Ryo</th><th>Hủy Ryo</th><th>Tỷ lệ giao Ryo</th><th>Đơn ngoài</th></tr></thead>
       <tbody>${r.people.map(p=>`<tr><th scope="row">${esc(p.name)}</th><td>${mins(p.clock)}</td><td>${p.ryo}</td><td>${p.cancelled}</td><td>${p.rate==null?'—':p.rate.toLocaleString('vi-VN')+'%'}</td><td>${p.outside}</td></tr>`).join('')}</tbody></table>
      </div>`:'<p class="cb-empty">Chưa có ca hoặc đơn đã kết thúc trong ngày.</p>'}
    </section>`
  }
  function dashboard(r){
    const count=r.list.filter(x=>x.kind==='in').length
    return `<div class="cb-totals">
      ${metric('income','Thực thu',r.income,cap(count,'phiếu thu'),'cb-in')}
      ${metric('expense','Thực chi',r.expense,cap(r.list.length-count,'phiếu chi'),'cb-out')}
      ${metric('balance','Chênh lệch thu chi',r.balance,'Theo phiếu trên máy này','cb-net')}
    </div>
    <div class="cb-note">${icon('info',17)}<span>Chỉ phiếu thu, chi bạn nhập mới thay đổi sổ. Cước, tiền công, hoa hồng và COD hiển thị riêng để đối chiếu. Ghi mỗi khoản một lần khi thực nhận hoặc thực trả.</span></div>
    <div class="cb-columns">
     <section class="card pad" id="cb-trend">${trend(r)}</section>
     <section class="card pad cb-sum">
       <div class="between wrap"><h3>Đơn đã giao trong ngày</h3>${pill(r.ryo+r.outside+' đơn','green')}</div>
       <p class="small">${r.ryo} đơn Ryo · ${r.outside} đơn ngoài · ${r.cancelled} đơn Ryo đã hủy</p>
       ${operating(r).map(x=>info(...x)).join('')}
       <p class="small">Tạm còn bằng cước Ryo cộng phí ngoài, trừ công và hoa hồng dự kiến. Chưa trừ chi phí văn phòng. Công theo thiết lập đã lưu trên máy.</p>
     </section>
    </div>
    <section class="card pad cb-debt">
      <div class="between wrap"><h3>Còn đối soát cho đơn trong ngày</h3>
       <button type="button" class="link" data-fleet="tab" data-id="commission">Hoa hồng ${icon('arrow-right',16)}</button></div>
      <div class="cb-dues">${outstanding(r).map(x=>info(...x)).join('')}</div>
      <p class="small">Số còn lại đến lúc cập nhật cho đơn, chuyến kết thúc ngày ${format(r.day)}. COD là tiền thu hộ.</p>
      ${caution(r)?`<p class="cb-warning">${esc(caution(r))}.</p>`:''}
    </section>
    ${register(r)}${performance(r)}`
  }
  const suggestions={in:['Cước giao hàng','Phí đơn ngoài','Thu dịch vụ','Hoàn ứng','Thu khác'],out:['Tiền công shipper','Hoa hồng quản lý','Quảng cáo','Văn phòng','Xăng xe','Chi khác']}
  function init(drivers,now){
    const root=$('#cb-book'),today=date(now)
    let report
    function display(){
      $('#cb-date').value=selected
      for(const b of root.querySelectorAll('.cb-dates [data-cb]')){
        const chosen=selected===(b.dataset.cb==='today'?today:shift(today,-1))
        b.classList.toggle('active',chosen)
        b.setAttribute('aria-pressed',String(chosen))
      }
      try{
        report=calculate(drivers,state.cashbook||[],selected,now)
        $('#cb-day').innerHTML=dashboard(report)
      }catch(error){
        report=null
        $('#cb-day').innerHTML=line(esc(error.message))
      }
    }
    function setDate(d){
      if(!validDate(d)||d>today){$('#cb-date').value=selected;return notify('Chọn ngày hợp lệ từ hôm nay trở về trước.')}
      selected=d;limit=12;kind='all';display()
    }
    function showSummary(){
      if(!report)return
      const text=summary(report)
      modal('Tổng kết ngày',`<div class="cb-summary" id="cb-summary">${esc(text)}</div>
        <p class="small">Bản tổng kết chỉ gồm số liệu chung. Số liệu có thể thay đổi sau khi bổ sung phiếu hoặc đối soát.</p>
        <div class="wrap end">${op('close','Đóng')}<button type="button" class="btn" id="cb-print">${icon('file-text',16)} In / Lưu PDF</button>
        <button type="button" class="btn primary" id="cb-copy">${icon('copy',16)} Sao chép</button></div>`)
      $('#cb-copy').onclick=()=>clipboard(text).catch(()=>notify('Không sao chép được. Chọn văn bản để sao chép.'))
      $('#cb-print').onclick=()=>{
        try{window.print()}catch{notify('Hãy dùng menu In của trình duyệt.')}
      }
    }
    async function commit(next,day,message,button){
      if(saving||!root.isConnected||!button.isConnected)return
      const owner=state,previous=owner.cashbook
      const checkNext=parseCashbook(next)
      saving=true;button.disabled=true
      const cancel=e=>e.preventDefault()
      const box=$('#modal')
      const closing=box.querySelectorAll('[data-act="close"]')
      closing.forEach(b=>b.disabled=true)
      box.addEventListener('cancel',cancel)
      try{
        owner.cashbook=checkNext
        if(!await persist())throw Error()
      }catch{
        owner.cashbook=previous
        return notify('Không lưu được phiếu. Sổ cũ vẫn được giữ nguyên. Kiểm tra bộ nhớ rồi thử lại.')
      }finally{
        saving=false;button.disabled=false
        closing.forEach(b=>b.disabled=false)
        box.removeEventListener('cancel',cancel)
      }
      if(!root.isConnected||!button.isConnected||state!==owner)return
      closeModal();setDate(day);notify(message)
    }
    function editor(which,existing){
      const incoming=which==='in',title=incoming?'thu':'chi'
      const old=existing||{}
      const saveLabel=existing?'Lưu thay đổi':'Lưu phiếu '+title
      const recents=[...new Set([...suggestions[which],...(state.cashbook||[]).filter(e=>e.kind===which).slice(0,16).map(e=>e.category)])]
      modal((existing?'Sửa':'Thêm')+' phiếu '+title,`<div class="stack" id="cb-editor">
        <div class="fields">${field('Ngày ghi sổ',`<input type="date" id="cb-entry-date" min="1900-01-01" max="${today}" value="${old.date||selected}">`)}
          ${field('Số tiền (₫)',`<input id="cb-amount" type="text" inputmode="numeric" maxlength="18" placeholder="Ví dụ, 250.000" autocomplete="off" value="${old.amount??''}">`)}
        </div>
        ${field('Hạng mục',`<input id="cb-category" maxlength="50" value="${esc(old.category||'')}" placeholder="Chọn hoặc nhập hạng mục" autocomplete="off" list="cb-choices"><datalist id="cb-choices">${recents.map(x=>`<option value="${esc(x)}"></option>`).join('')}</datalist>`)}
        <div class="wrap cb-examples">${suggestions[which].map(x=>`<button type="button" class="chip" data-cat="${esc(x)}">${esc(x)}</button>`).join('')}</div>
        ${field('Ghi chú (tùy chọn)',textInput('cb-note',old.note||'','Không ghi thông tin riêng của khách',240))}
        <div class="cb-confirm cb-${which}" id="cb-confirm" role="status"></div>
        <p class="small">Chỉ ghi tiền đã ${incoming?'nhận':'chi'} thực tế. Không nhập COD vào đây. Phiếu chỉ được lưu trên trình duyệt này cho đến khi bạn sao lưu.</p>
        <div class="wrap end">${op('close','Hủy')}<button type="button" id="cb-save" class="btn primary">${icon('check',16)} ${saveLabel}</button></div>
       </div>`)
      const input=$('#cb-amount'),category=$('#cb-category'),save=$('#cb-save')
      const preview=()=>{
        const n=amount(input.value)
        $('#cb-confirm').textContent=n?(incoming?'Thu vào ':'Chi ra ')+money(n):'Nhập số tiền nguyên từ 1 đến 1.000.000.000 đồng.'
      }
      preview()
      input.oninput=preview
      for(const b of $('#cb-editor').querySelectorAll('[data-cat]'))b.onclick=()=>{category.value=b.dataset.cat}
      save.onclick=async()=>{
        try{
          const n=amount(input.value),day=$('#cb-entry-date').value
          check(validDate(day)&&day<=today,'Chọn ngày hợp lệ từ hôm nay trở về trước.')
          check(n,'Nhập số tiền nguyên từ 1 đến 1.000.000.000 đồng.')
          check(category.value.trim(),'Chọn hoặc nhập hạng mục thu chi.')
          const record={id:old.id||uid(),date:day,kind:which,category:category.value.trim(),amount:n,note:$('#cb-note').value.trim(),updated:Date.now()}
          const rows=state.cashbook||[]
          if(existing)check(rows.includes(existing),'Phiếu đã thay đổi. Hãy mở lại phiếu.')
          await commit([record,...rows.filter(r=>r!==existing)],day,'Đã lưu phiếu '+title+' '+money(n)+'.',save)
        }catch(err){notify(err.message)}
      }
    }
    function remove(r){
      const kind=r.kind==='in'?'thu':'chi'
      modal('Xóa phiếu '+kind+'?',`<p>${esc(r.category)} · ${format(r.date)} · <b>${money(r.amount)}</b></p>
       <p class="muted">Phiếu sẽ bị xóa khỏi sổ thu chi trên máy này. Dữ liệu điều phối và đối soát vẫn được giữ nguyên.</p>
       <div class="wrap end">${op('close','Giữ lại')}<button type="button" id="cb-delete" class="btn danger">Xóa phiếu</button></div>`)
      const button=$('#cb-delete')
      button.onclick=async()=>{
        try{
          check(state.cashbook.includes(r),'Phiếu đã thay đổi. Hãy mở lại phiếu.')
          await commit(state.cashbook.filter(e=>e!==r),selected,'Đã xóa phiếu '+kind+'.',button)
        }catch(err){notify(err.message)}
      }
    }
    $('#cb-date').onchange=e=>setDate(e.target.value)
    root.onclick=e=>{
      const button=e.target.closest('[data-cb]')
      if(!button||button.disabled||saving)return
      const {cb:action,id}=button.dataset
      const old=report?.list.find(r=>r.id===id)
      switch(action){
        case 'today':return setDate(today)
        case 'yesterday':return setDate(shift(today,-1))
        case 'date':return setDate(id)
        case 'cash':case 'orders':mode=action;$('#cb-trend').innerHTML=trend(report);break
        case 'filter':kind=id;limit=12;display();break
        case 'more':limit+=12;display();break
        case 'income':return editor('in')
        case 'expense':return editor('out')
        case 'edit':if(old)editor(old.kind,old);break
        case 'delete':if(old)remove(old);break
        case 'summary':return showSummary()
        case 'csv':if(report?.list.length)giveBlob(new Blob([exportCSV(report)],{type:'text/csv;charset=utf-8'}),'Ryo-Thu-Chi-'+selected+'.csv');break
      }
    }
    display()
  }
  globalThis.parseCashbook=parseCashbook
  globalThis.ryoCashbook={render,init,calculate,summary,exportCSV}
})()
