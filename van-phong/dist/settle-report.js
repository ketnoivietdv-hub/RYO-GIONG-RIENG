/* Shipper settlement sheet. Read-only totals; daily chốt stays on Đối soát. */
;(() => {
  'use strict'
  const dayMs=864e5
  const date=ms=>local(ms).slice(0,10)
  const nice=s=>s.split('-').reverse().join('/')
  const money=n=>n.toLocaleString('vi-VN')+' ₫'
  function monthBounds(today){
    return {from:today.slice(0,7)+'-01',to:today}
  }
  function weekBounds(today,now){
    return {from:date(now-6*dayMs),to:today}
  }
  function dayBounds(today){
    return {from:today,to:today}
  }
  function inRange(day,from,to){
    return !!day&&(!from||day>=from)&&(!to||day<=to)
  }
  function tally(d,from,to){
    const row={
      d,ryo:0,self:0,office:0,
      cod:0,feeSelf:0,feeOffice:0,
      dueCod:0,dueSelf:0,dueOffice:0,
      gotCod:0,gotSelf:0,gotOffice:0,
      missSelf:0,missOffice:0,missCod:0
    }
    for(const o of d.orders||[]){
      if(o.state!=='done')continue
      const closed=date(o.closed)
      if(inRange(closed,from,to)){
        row.ryo++
        if(o.cod==null||o.fee==null)row.missCod++
        if(o.cod>0){
          row.cod+=o.cod
          if(o.settled==null)row.dueCod+=o.cod
        }
      }
      if(o.settled!=null&&o.cod>0&&inRange(date(o.settled),from,to))row.gotCod+=o.cod
    }
    for(const t of d.outside||[]){
      if(!(t.count>0))continue
      const self=!t.offerRef
      const ended=date(t.end)
      const fee=t.rate==null?null:t.rate*t.count
      if(inRange(ended,from,to)){
        if(self)row.self+=t.count
        else row.office+=t.count
        if(fee==null){
          if(self)row.missSelf+=t.count
          else row.missOffice+=t.count
        }else{
          if(self)row.feeSelf+=fee
          else row.feeOffice+=fee
          if(t.collected==null){
            if(self)row.dueSelf+=fee
            else row.dueOffice+=fee
          }
        }
      }
      if(t.collected!=null&&fee!=null&&inRange(date(t.collected),from,to)){
        if(self)row.gotSelf+=fee
        else row.gotOffice+=fee
      }
    }
    row.due=row.dueCod+row.dueSelf+row.dueOffice
    row.got=row.gotCod+row.gotSelf+row.gotOffice
    row.miss=row.missSelf+row.missOffice+row.missCod
    row.active=row.ryo||row.self||row.office||row.got||row.miss
    return row
  }
  function sum(rows,key){return rows.reduce((n,r)=>n+(r[key]||0),0)}
  function csvCell(value){
    let text=String(value??'')
    if(/^\s*[=+@-]/.test(text))text="'"+text
    return '"'+text.replaceAll('"','""')+'"'
  }
  function chip(id,label,on){
    return `<button type="button" class="chip${on?' active':''}" data-settle="${id}" aria-pressed="${on}">${esc(label)}</button>`
  }
  function metric(label,value){
    return `<div class="sr-metric"><small>${esc(label)}</small><b>${esc(value)}</b></div>`
  }
  function cell(label,value,total=false){
    return `<div${total?' class="rc-due-total"':''}><small>${esc(label)}</small><b>${esc(value)}</b></div>`
  }
  function person(r){
    const miss=[]
    if(r.missSelf)miss.push(r.missSelf+' đơn tự đi chưa chốt phí')
    if(r.missOffice)miss.push(r.missOffice+' đơn VP chưa chốt phí')
    if(r.missCod)miss.push(r.missCod+' đơn Ryo thiếu COD hoặc cước')
    return `<section class="card sr-section st-person">
      <header class="between wrap"><h3>${esc(r.d.name)}${r.d.enabled?'':' <span class="small">· Đã khóa</span>'}</h3>
        <small>${r.self} đơn tự đi · ${r.office} đơn VP · ${r.ryo} đơn Ryo</small></header>
      <div class="rc-due">
        ${cell('COD kỳ này',money(r.cod))}
        ${cell('Phí tự đi',money(r.feeSelf))}
        ${cell('Phí VP giao',money(r.feeOffice))}
        ${cell('Cần thu',money(r.due),true)}
      </div>
      <p class="small">Đã thu trong kỳ ${money(r.got)} · COD còn ${money(r.dueCod)} · phí tự đi còn ${money(r.dueSelf)} · phí VP còn ${money(r.dueOffice)}.</p>
      ${miss.length?`<p class="small rc-miss">${miss.join(' · ')}. Không gộp vào cần thu.</p>`:''}
    </section>`
  }
  function bounds(span,now,from,to){
    const today=date(now)
    if(span==='day')return dayBounds(today)
    if(span==='week')return weekBounds(today,now)
    if(span==='month')return monthBounds(today)
    return {from,to}
  }
  function caption(view){
    if(!view.from||!view.to)return 'Giờ Việt Nam'
    if(view.from===view.to)return nice(view.from)+' · Giờ Việt Nam'
    return nice(view.from)+' – '+nice(view.to)+' · Giờ Việt Nam'
  }
  function hint(view){
    if(view.span==='day')return 'Đang lọc một ngày. Đổi ô ngày để xem ngày khác. Tổng quan vẫn chỉ hôm nay.'
    if(view.span==='week')return 'Tuần = 7 ngày gần nhất. Đổi ô ngày sẽ chuyển sang khoảng tự chọn.'
    if(view.span==='month')return 'Tháng = từ mùng 1 đến hôm nay. Đổi ô ngày sẽ chuyển sang khoảng tự chọn.'
    return 'Tự chọn từ ngày đến ngày. Ngày kết thúc phải bằng hoặc sau ngày bắt đầu. Chốt từng khoản ở Đối soát.'
  }
  function draw(root,drivers,now,view){
    const today=date(now)
    root.dataset.span=view.span
    if(view.from&&view.to&&view.from>view.to){
      $('#st-metrics').innerHTML=''
      $('#st-list').innerHTML='<div class="fl-alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</div>'
      return
    }
    const rows=drivers.map(d=>tally(d,view.from,view.to)).filter(r=>r.active)
      .sort((a,b)=>b.due-a.due||b.self-a.self||a.d.name.localeCompare(b.d.name,'vi'))
    const shown=view.driver?rows.filter(r=>r.d.id===view.driver):rows
    const due=sum(shown,'due'),got=sum(shown,'got'),self=sum(shown,'self')
    const miss=sum(shown,'miss')
    $('#st-metrics').innerHTML=
      metric('Đơn tự đi',String(self))+
      metric('Phí tự đi',money(sum(shown,'feeSelf')))+
      metric('COD',money(sum(shown,'cod')))+
      metric('Cần thu',money(due))+
      metric('Đã thu trong kỳ',money(got))+
      (miss?metric('Thiếu số liệu',miss+' đơn'):'')+
      metric('Shipper',String(shown.length))
    for(const b of root.querySelectorAll('#st-ranges [data-settle]')){
      const on=b.dataset.settle===view.span
      b.classList.toggle('active',on)
      b.setAttribute('aria-pressed',String(on))
    }
    $('#st-from').value=view.from
    $('#st-to').value=view.to
    $('#st-to').max=today
    $('#st-from').max=today
    $('#st-span').textContent=caption(view)
    $('#st-hint').textContent=hint(view)
    if(!shown.length){
      $('#st-list').innerHTML=`<div class="card empty">${icon('calendar-range',28)}<h3>${view.driver?'Shipper này không phát sinh trong kỳ đã chọn':'Kỳ này chưa có đơn để cộng sổ'}</h3>
        <p>Chọn Ngày, Tuần, Tháng hoặc Từ ngày đến ngày. Số đơn tự đi lấy khi shipper bấm Rảnh. COD và phí giống Đối soát — khoản thiếu số liệu không gộp vào cần thu.</p>
        <div class="wrap"><button type="button" class="btn sm" data-fleet="tab" data-id="receipts">Mở Đối soát</button>
        <button type="button" class="btn sm" data-fleet="tab" data-id="outside">Đơn ngoài</button></div></div>`
      return
    }
    $('#st-list').innerHTML=shown.map(person).join('')
    view.rows=shown
  }
  function render(drivers,now){
    const today=date(now)
    const week=weekBounds(today,now)
    return `<div id="st-board" class="stack sr-board" data-span="week">
      <section class="card pad stack">
        <div class="between wrap">
          <div><h2>Bảng kê</h2><p class="small" id="st-span">Cộng sổ với từng shipper · không chốt tiền ở đây</p></div>
          <div class="wrap">
            <button type="button" class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>
            <button type="button" class="btn sm" data-settle="csv">${icon('download',16)} CSV</button>
            <button type="button" class="btn sm" data-fleet="tab" data-id="receipts">Đối soát ngày</button>
          </div>
        </div>
        <div class="wrap gap6" id="st-ranges">${chip('day','Ngày',false)}${chip('week','Tuần',true)}${chip('month','Tháng',false)}${chip('range','Từ ngày đến ngày',false)}</div>
        <div class="sr-filters st-scan">
          ${field('Từ ngày',`<input type="date" id="st-from" value="${week.from}" max="${today}">`)}
          ${field('Đến hết ngày',`<input type="date" id="st-to" value="${week.to}" max="${today}">`)}
          ${field('Shipper',`<select id="st-driver"><option value="">Tất cả shipper</option>${
            [...drivers].sort((a,b)=>a.name.localeCompare(b.name,'vi')).map(d=>`<option value="${esc(d.id)}">${esc(d.name)}</option>`).join('')
          }</select>`)}
        </div>
        <p class="small" id="st-hint">Ngày = một ngày. Tuần = 7 ngày gần nhất. Tháng = từ mùng 1. Từ ngày đến ngày = tự chọn khoảng. Giờ Việt Nam, theo ngày kết thúc chuyến / hoàn tất đơn. Tổng quan vẫn chỉ hôm nay. Chốt từng khoản ở Đối soát.</p>
        <div class="sr-metrics" id="st-metrics"></div>
      </section>
      <div id="st-list" class="stack"></div>
    </div>`
  }
  function init(drivers,now){
    const root=$('#st-board')
    if(!root)return
    const today=date(now)
    const view={span:'week',driver:'',...weekBounds(today,now),rows:[]}
    function paint(){draw(root,drivers,now,view)}
    paint()
    $('#st-from').onchange=()=>{
      const val=$('#st-from').value
      if(view.span==='day'){view.from=val;view.to=val}
      else{view.from=val;view.span='range'}
      paint()
    }
    $('#st-to').onchange=()=>{
      const val=$('#st-to').value
      if(view.span==='day'){view.from=val;view.to=val}
      else{view.to=val;view.span='range'}
      paint()
    }
    $('#st-driver').onchange=()=>{view.driver=$('#st-driver').value;paint()}
    root.onclick=e=>{
      const b=e.target.closest('[data-settle]')
      if(!b)return
      const cmd=b.dataset.settle
      if(cmd==='day'||cmd==='week'||cmd==='month'||cmd==='range'){
        view.span=cmd
        Object.assign(view,bounds(cmd,now,view.from,view.to))
        paint()
        if(cmd==='range')$('#st-from').focus()
        return
      }
      if(cmd!=='csv')return
      const rows=view.rows||[]
      if(!rows.length)return notify('Không có dòng phù hợp để xuất.')
      const head=['Shipper','Từ','Đến','Đơn tự đi','Đơn VP giao','Đơn Ryo','COD kỳ này','Phí tự đi','Phí VP giao','Cần thu','COD còn thu','Phí tự đi còn','Phí VP còn','Đã thu trong kỳ','Đơn tự đi thiếu phí','Đơn VP thiếu phí','Đơn Ryo thiếu số']
      const body=rows.map(r=>[r.d.name,view.from,view.to,r.self,r.office,r.ryo,r.cod,r.feeSelf,r.feeOffice,r.due,r.dueCod,r.dueSelf,r.dueOffice,r.got,r.missSelf,r.missOffice,r.missCod])
      const text='\uFEFF'+[head,...body].map(line=>line.map(csvCell).join(',')).join('\r\n')
      giveBlob(new Blob([text],{type:'text/csv;charset=utf-8'}),'Bang-ke-shipper-'+view.from+'-'+view.to+'.csv')
    }
  }
  globalThis.ryoSettleReport={render,init,tally}
})()
