/* Shipper settlement sheet. Read-only totals and line items; daily chốt stays on Đối soát. */
;(() => {
  'use strict'
  const dayMs=864e5
  const date=ms=>local(ms).slice(0,10)
  const nice=s=>s.split('-').reverse().join('/')
  const clock=ms=>local(ms).slice(11)
  const stamp=ms=>nice(date(ms))+' · '+clock(ms)
  const money=n=>n.toLocaleString('vi-VN')+' ₫'
  const kinds={ryo:'App Ryo',office:'VP giao',self:'Tự đi'}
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
  function workLines(d,from,to){
    const lines=[]
    for(const o of d.orders||[]){
      if(o.state!=='done')continue
      const closed=date(o.closed)
      if(!inRange(closed,from,to))continue
      const miss=o.cod==null||o.fee==null
      const got=o.settled!=null
      lines.push({
        at:o.closed,kind:'ryo',ref:o.ref||'',count:1,
        cod:o.cod||0,fee:0,
        due:!miss&&o.cod>0&&!got?o.cod:0,
        got:got&&o.cod>0?o.cod:0,
        miss,status:miss?'Thiếu COD/cước':got?'Đã thu COD':o.cod>0?'Còn thu COD':'Không COD'
      })
    }
    for(const t of d.outside||[]){
      if(!(t.count>0))continue
      const ended=date(t.end)
      if(!inRange(ended,from,to))continue
      const self=!t.offerRef
      const fee=t.rate==null?null:t.rate*t.count
      const got=t.collected!=null
      lines.push({
        at:t.end,kind:self?'self':'office',ref:t.offerRef||'',count:t.count,
        cod:0,fee:fee||0,
        due:fee!=null&&!got?fee:0,
        got:got&&fee!=null?fee:0,
        miss:fee==null,
        status:fee==null?'Chưa chốt phí':got?'Đã thu phí':'Còn thu phí'
      })
    }
    lines.sort((a,b)=>a.at-b.at||a.kind.localeCompare(b.kind)||a.ref.localeCompare(b.ref))
    return lines
  }
  function tally(d,from,to){
    const row={
      d,ryo:0,self:0,office:0,
      cod:0,feeSelf:0,feeOffice:0,
      dueCod:0,dueSelf:0,dueOffice:0,
      gotCod:0,gotSelf:0,gotOffice:0,
      missSelf:0,missOffice:0,missCod:0,
      lines:workLines(d,from,to)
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
  function csvText(head,body){
    return '\uFEFF'+[head,...body].map(line=>line.map(csvCell).join(',')).join('\r\n')
  }
  function chip(id,label,on){
    return `<button type="button" class="chip${on?' active':''}" data-settle="${id}" aria-pressed="${on}">${esc(label)}</button>`
  }
  function metric(label,value){
    return `<div class="sr-metric"><small>${esc(label)}</small><b>${esc(value)}</b></div>`
  }
  function num(n){return n.toLocaleString('vi-VN')}
  function missNote(r){
    const miss=[]
    if(r.missSelf)miss.push(r.missSelf+' đơn tự đi chưa chốt phí')
    if(r.missOffice)miss.push(r.missOffice+' đơn VP chưa chốt phí')
    if(r.missCod)miss.push(r.missCod+' đơn Ryo thiếu COD hoặc cước')
    return miss
  }
  function lineRow(line){
    const label=line.ref||(line.kind==='self'?line.count+' đơn':'')
    return `<tr>
      <td>${stamp(line.at)}</td>
      <td>${esc(kinds[line.kind])}</td>
      <td>${esc(label)}</td>
      <td class="st-num">${num(line.count)}</td>
      <td class="st-num">${line.kind==='ryo'?money(line.cod):'—'}</td>
      <td class="st-num">${line.kind==='ryo'?'—':line.miss?'Chưa chốt':money(line.fee)}</td>
      <td>${esc(line.status)}</td>
    </tr>`
  }
  function person(r,open){
    const miss=missNote(r)
    return `<section class="card sr-section st-person" data-driver="${esc(r.d.id)}">
      <header class="between wrap"><h3>${esc(r.d.name)}${r.d.enabled?'':' <span class="small">· Đã khóa</span>'}</h3>
        <small>${r.self} đơn tự đi · ${r.office} đơn VP · ${r.ryo} đơn Ryo</small></header>
      <div class="st-person-money">
        <div><small>COD kỳ này</small><b>${money(r.cod)}</b></div>
        <div><small>Phí VP giao</small><b>${money(r.feeOffice)}</b></div>
        <div><small>Phí tự đi</small><b>${money(r.feeSelf)}</b></div>
        <div class="st-need"><small>Cần thu</small><b>${money(r.due)}</b></div>
      </div>
      <p class="small st-split">Đã thu ${money(r.got)} · COD ${money(r.gotCod)} · phí VP ${money(r.gotOffice)} · phí tự đi ${money(r.gotSelf)}. Còn COD ${money(r.dueCod)} · phí VP ${money(r.dueOffice)} · phí tự đi ${money(r.dueSelf)}.</p>
      ${miss.length?`<p class="small rc-miss">${miss.join(' · ')}. Không gộp vào cần thu.</p>`:''}
      ${r.lines.length?`<details class="st-lines"${open?' open':''}>
        <summary>Chi tiết ${r.lines.length} dòng · từng đơn để cộng sổ</summary>
        <div class="st-scroll"><table class="st-sheet st-detail">
          <thead><tr><th>Ngày</th><th>Loại</th><th>Mã / ghi nhận</th><th>Số đơn</th><th>COD</th><th>Phí</th><th>Trạng thái</th></tr></thead>
          <tbody>${r.lines.map(lineRow).join('')}</tbody>
        </table></div>
      </details>`:''}
    </section>`
  }
  function sheet(rows){
    const cells=r=>`<td class="st-num">${num(r.ryo)}</td><td class="st-num">${num(r.office)}</td><td class="st-num">${num(r.self)}</td>
      <td class="st-num">${money(r.cod)}</td><td class="st-num">${money(r.feeOffice)}</td><td class="st-num">${money(r.feeSelf)}</td>
      <td class="st-num">${money(r.got)}</td><td class="st-num st-need">${money(r.due)}</td><td class="st-num">${r.miss?num(r.miss):'—'}</td>`
    return `<div class="st-scroll"><table class="st-sheet" id="st-table">
      <thead><tr>
        <th>STT</th><th>Shipper</th><th>App Ryo</th><th>VP giao</th><th>Tự đi</th>
        <th>COD</th><th>Phí VP</th><th>Phí tự đi</th><th>Đã thu</th><th>Còn phải thu</th><th>Thiếu SL</th>
      </tr></thead>
      <tbody>${rows.map((r,i)=>`<tr>
        <td class="st-num">${i+1}</td><td>${esc(r.d.name)}</td>${cells(r)}
      </tr>`).join('')}</tbody>
      <tfoot><tr><th colspan="2">Tổng cộng</th>${cells({
        ryo:sum(rows,'ryo'),office:sum(rows,'office'),self:sum(rows,'self'),
        cod:sum(rows,'cod'),feeOffice:sum(rows,'feeOffice'),feeSelf:sum(rows,'feeSelf'),
        got:sum(rows,'got'),due:sum(rows,'due'),miss:sum(rows,'miss')
      })}</tr></tfoot>
    </table></div>`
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
    if(view.span==='day')return 'Đang lọc một ngày. Đổi ô ngày để xem ngày khác. Bảng dưới là từng đơn để cộng sổ với đối tác. Tổng quan vẫn chỉ hôm nay.'
    if(view.span==='week')return 'Tuần = 7 ngày gần nhất. Đổi ô ngày sẽ chuyển sang khoảng tự chọn. Từng dòng = một đơn app, một chuyến VP hoặc một lần tự đi.'
    if(view.span==='month')return 'Tháng = từ mùng 1 đến hôm nay. Đổi ô ngày sẽ chuyển sang khoảng tự chọn. Chốt từng khoản ở Đối soát.'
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
      metric('Đơn app Ryo',String(sum(shown,'ryo')))+
      metric('Đơn VP giao',String(sum(shown,'office')))+
      metric('Đơn tự đi',String(self))+
      metric('COD',money(sum(shown,'cod')))+
      metric('Phí VP giao',money(sum(shown,'feeOffice')))+
      metric('Phí tự đi',money(sum(shown,'feeSelf')))+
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
      view.rows=[]
      return
    }
    const open=shown.length<=4||!!view.driver
    $('#st-list').innerHTML=sheet(shown)+shown.map(r=>person(r,open)).join('')
    view.rows=shown
  }
  function render(drivers,now){
    const today=date(now)
    const week=weekBounds(today,now)
    return `<div id="st-board" class="stack sr-board" data-span="week">
      <section class="card pad stack">
        <div class="between wrap">
          <div><h2>Bảng kê</h2><p class="small" id="st-span">Cộng sổ với từng shipper · từng loại đơn · không chốt tiền ở đây</p></div>
          <div class="wrap">
            <button type="button" class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>
            <button type="button" class="btn sm" data-settle="print">${icon('file-text',16)} In</button>
            <button type="button" class="btn sm" data-settle="csv">${icon('download',16)} CSV tổng</button>
            <button type="button" class="btn sm" data-settle="csv-lines">${icon('download',16)} CSV chi tiết</button>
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
        <p class="small" id="st-hint">Ngày = một ngày. Tuần = 7 ngày gần nhất. Tháng = từ mùng 1. Từ ngày đến ngày = tự chọn khoảng. Giờ Việt Nam, theo ngày kết thúc chuyến / hoàn tất đơn. Từng dòng chi tiết để cộng sổ với đối tác. Tổng quan vẫn chỉ hôm nay. Chốt từng khoản ở Đối soát.</p>
        <div class="sr-metrics" id="st-metrics"></div>
      </section>
      <div id="st-list" class="stack"></div>
    </div>`
  }
  function printSheet(view){
    const rows=view.rows||[]
    if(!rows.length)return notify('Không có dòng phù hợp để in.')
    const win=window.open('','st-print','width=980,height=720')
    if(!win)return notify('Cho phép cửa sổ in.')
    const title='Bảng kê shipper · RYO Giồng Riềng · '+caption(view)
    win.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
      <style>
        body{font:13px/1.45 system-ui,sans-serif;color:#123;margin:16px}
        h1{font-size:18px;margin:0 0 4px}p{margin:0 0 12px;color:#456}
        table{border-collapse:collapse;width:100%;margin:0 0 18px}
        th,td{border:1px solid #c5d0d8;padding:6px 8px;text-align:left}
        th,.num,tfoot td{font-variant-numeric:tabular-nums}
        .num,td:nth-child(n+3){text-align:right}
        tfoot{font-weight:700;background:#f4f7f8}
        h2{font-size:14px;margin:16px 0 6px}
        small{color:#567}
      </style></head><body>
      <h1>Bảng kê cộng sổ shipper</h1>
      <p>${esc(caption(view))} · Chỉ số liệu, không chốt tiền trên trang in.</p>
      ${sheet(rows)}
      ${rows.map(r=>`<h2>${esc(r.d.name)} · ${r.self} đơn tự đi · ${r.office} đơn VP · ${r.ryo} đơn Ryo · Cần thu ${money(r.due)}</h2>
        <table><thead><tr><th>Ngày</th><th>Loại</th><th>Mã / ghi nhận</th><th>Số đơn</th><th>COD</th><th>Phí</th><th>Trạng thái</th></tr></thead>
        <tbody>${r.lines.map(line=>{
          const label=line.ref||(line.kind==='self'?line.count+' đơn':'')
          return `<tr><td>${stamp(line.at)}</td><td>${esc(kinds[line.kind])}</td><td>${esc(label)}</td>
            <td class="num">${num(line.count)}</td><td class="num">${line.kind==='ryo'?money(line.cod):'—'}</td>
            <td class="num">${line.kind==='ryo'?'—':line.miss?'Chưa chốt':money(line.fee)}</td><td>${esc(line.status)}</td></tr>`
        }).join('')||'<tr><td colspan="7">Không có dòng chi tiết.</td></tr>'}</tbody></table>`).join('')}
      </body></html>`)
    win.document.close()
    win.focus()
    win.print()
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
      if(cmd==='print')return printSheet(view)
      const rows=view.rows||[]
      if(!rows.length)return notify('Không có dòng phù hợp để xuất.')
      if(cmd==='csv'){
        const head=['STT','Shipper','Từ','Đến','Đơn app Ryo','Đơn VP giao','Đơn tự đi','COD kỳ này','Phí VP giao','Phí tự đi','Cần thu','COD còn thu','Phí VP còn','Phí tự đi còn','Đã thu trong kỳ','Đã thu COD','Đã thu phí VP','Đã thu phí tự đi','Đơn tự đi thiếu phí','Đơn VP thiếu phí','Đơn Ryo thiếu số']
        const body=rows.map((r,i)=>[i+1,r.d.name,view.from,view.to,r.ryo,r.office,r.self,r.cod,r.feeOffice,r.feeSelf,r.due,r.dueCod,r.dueOffice,r.dueSelf,r.got,r.gotCod,r.gotOffice,r.gotSelf,r.missSelf,r.missOffice,r.missCod])
        return giveBlob(new Blob([csvText(head,body)],{type:'text/csv;charset=utf-8'}),'Bang-ke-shipper-'+view.from+'-'+view.to+'.csv')
      }
      if(cmd!=='csv-lines')return
      const head=['Shipper','Ngày','Giờ','Loại','Mã','Số đơn','COD','Phí','Còn thu','Trạng thái','Từ','Đến']
      const body=rows.flatMap(r=>r.lines.map(line=>[r.d.name,date(line.at),clock(line.at),kinds[line.kind],line.ref,line.count,line.cod,line.miss?'':line.fee,line.due,line.status,view.from,view.to]))
      if(!body.length)return notify('Không có dòng chi tiết để xuất.')
      giveBlob(new Blob([csvText(head,body)],{type:'text/csv;charset=utf-8'}),'Bang-ke-chi-tiet-'+view.from+'-'+view.to+'.csv')
    }
  }
  globalThis.ryoSettleReport={render,init,tally}
})()
