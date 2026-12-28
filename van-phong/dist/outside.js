;(()=>{
'use strict'
const vnd=n=>n.toLocaleString('vi-VN')+' ₫'
const dt=n=>local(n).slice(0,10)
const time=n=>local(n).slice(11,16)
const stamp=n=>dt(n).split('-').reverse().join('/')+' '+time(n)
const sum=(list,f)=>list.reduce((n,t)=>n+f(t),0)
const cost=t=>t.count*(t.rate||0)
const feeType=t=>t.rate==null?'Chốt sau':t.rateMode==='percent'?'Phần trăm':'Tiền'
const pct=t=>t.rateMode==='percent'&&Number.isInteger(t.rateBps)?(t.rateBps/100).toLocaleString('vi-VN'):''
const net=t=>t.offerFare!=null&&t.rate!=null?t.offerFare-cost(t):null
function offerFeeEditor(t){
 const deferred=t.rate==null, byPercent=t.rateMode==='percent'
 return `<div class="stack" id="ox-fees"><p class="small">Cước khách trả shipper · ${t.offerFare==null?'Chưa nhập':vnd(t.offerFare)}</p>
 <div class="fields">
 <label>Cách tính phí<select id="ox-mode"><option value="flat">Tiền (₫)</option><option value="percent" ${byPercent?'selected':''} ${t.offerFare>0?'':'disabled'}>Phần trăm (%)</option><option value="later" ${deferred?'selected':''}>Chốt sau</option></select></label>
 <label id="ox-flat">Số tiền nộp Ryo (₫)<input id="ox-rate" inputmode="numeric" maxlength="15" value="${byPercent||deferred?'':t.rate}"></label>
 <label id="ox-pct">Tỷ lệ trên cước (%)<input id="ox-percent" inputmode="decimal" maxlength="8" value="${pct(t)}"></label>
 </div>
 <div class="notice" id="ox-preview" role="status"></div>
 ${t.offerFare>0?'':'<p class="small">Đơn này chưa có cước lớn hơn 0 để tính phí theo phần trăm.</p>'}
 </div>`
}
function editOffer(t){
 const mode=$('#ox-mode').value
 $('#ox-flat').hidden=mode!=='flat'
 $('#ox-pct').hidden=mode!=='percent'
 const fee=window.ryoOffers.calcFee(mode,String(t.offerFare??''),$('#ox-rate').value.trim(),$('#ox-percent').value.trim())
 const box=$('#ox-preview')
 box.textContent=fee.error||(mode==='later'?'Chờ xác nhận phí':('Phí nộp Ryo '+vnd(fee.rate)+(t.offerFare!=null?' · Shipper còn '+vnd(t.offerFare-fee.rate):'')))
 $('#ox-apply').disabled=!!fee.error
 return fee
}
const btn=(key,txt,cls='btn sm',id='',trip='')=>`<button type="button" data-ox="${key}" data-driver="${esc(id)}" data-trip="${esc(trip)}" class="${cls}">${esc(txt)}</button>`
let filter={},lastDay=''
function render(drivers,now){
  const today=dt(now)
  if(lastDay!==today){filter={from:today,to:today,id:'',kind:'',origin:''};lastDay=today}
  if(!drivers.some(d=>d.id===filter.id))filter.id=''
  return `<div id="ox" class="stack">
   <section class="card pad stack">
   <div class="between wrap"><div><h2>Đơn ngoài</h2><p class="small">Số đơn và phí · Tách shipper tự đi với đơn văn phòng phát · Ngày kết thúc chuyến · ${time(now)}</p></div>
   <div class="wrap"><button type="button" data-fleet="refresh" class="btn sm">${icon('refresh-cw',16)} Làm mới</button><button type="button" data-fleet="tab" data-id="receipts" class="btn sm">Đối soát</button><button type="button" data-fleet="tab" data-id="report" class="btn sm">Bảng kê</button><button type="button" data-fleet="tab" data-id="commission" class="btn sm">Hoa hồng</button>${btn('csv','Xuất CSV','btn sm primary')}</div></div>
   <div class="ox-filters">
   <label>Từ ngày<input type="date" id="ox-from" value="${filter.from}"></label>
   <label>Đến ngày<input type="date" id="ox-to" value="${filter.to}"></label>
   <label>Shipper<select id="ox-id"><option value="">Tất cả shipper</option>${drivers.map(d=>`<option value="${esc(d.id)}" ${filter.id===d.id?'selected':''}>${esc(d.name)}</option>`).join('')}</select></label>
   <label>Nguồn<select id="ox-origin">${Object.entries({'':'Tất cả nguồn',self:'Shipper tự đi',office:'Văn phòng phát'}).map(([k,v])=>`<option value="${k}" ${filter.origin===k?'selected':''}>${v}</option>`).join('')}</select></label>
   <label>Tình trạng<select id="ox-kind">${Object.entries({'':'Tất cả chuyến',rate:'Chưa tính phí',due:'Chưa thu',free:'Miễn phí',paid:'Đã thu',zero:'Không giao được'}).map(([k,v])=>`<option value="${k}" ${filter.kind===k?'selected':''}>${v}</option>`).join('')}</select></label></div>
   <div class="wrap">${btn('today','Hôm nay','chip')}${btn('week','7 ngày qua','chip')}${btn('all','Từ đầu','chip')}</div>
   <div id="ox-live"></div></section>
   <div id="ox-body" class="stack"></div>
   <p class="small">Số đơn tự đi do shipper gõ khi bấm Rảnh — số của chuyến vừa xong, không mặc định 1. Số đơn VP giao lấy từ Tạo đơn. Phí tự đi dùng hai mức Bảng giá, tách COD. Chưa chốt phí thì tiền 0₫ nhưng số đơn vẫn hiện.</p>
  </div>`
}
function init(drivers,now,send,data={}){
  const feeRates=window.ryoPricing?.rates(data)||{low:1000,high:2000}
  const root=$('#ox')
  const lookup=id=>drivers.find(d=>d.id===id)
  let selected=[]
  const pending=t=>!t.collected&&t.count>0&&t.rate==null
  const due=t=>!t.collected&&t.count>0&&t.rate>0
  const kind=t=>t.collected?'paid':!t.count?'zero':pending(t)?'rate':t.rate===0?'free':'due'
  const state=t=>({paid:'Đã thu',zero:'0 đơn · Cần kiểm tra',rate:'Chưa tính phí',due:'Chưa thu',free:'Miễn phí'})[kind(t)]
  const amount=t=>t.count===0?'0 ₫':t.rate!=null?vnd(cost(t)):'Chưa tính phí'
  function card({d,trips}){
    const open=trips.filter(pending),ready=trips.filter(due)
    const actions=`<div class="wrap gap6">${open.length?btn('rate1',vnd(feeRates.low).replace(' ₫',' đ/đơn'),'btn sm',d.id)+btn('rate2',vnd(feeRates.high).replace(' ₫',' đ/đơn'),'btn sm',d.id):''}
    ${ready.length?btn('collect','Ghi đã thu '+vnd(sum(ready,cost)),'btn primary sm',d.id):''}</div>`
    const selfN=sum(trips.filter(t=>!t.offerRef),t=>t.count),offN=sum(trips.filter(t=>t.offerRef),t=>t.count)
    return `<section class="card pad stack">
    <div class="between wrap"><div class="grow"><h3>${esc(d.name)} · ${sum(trips,t=>t.count)} đơn</h3>
    <p class="small">Tự đi ${selfN} đơn · VP giao ${offN} đơn · ${trips.length} chuyến · Còn thu ${vnd(sum(ready,cost))}${open.length?' · '+sum(open,t=>t.count)+' đơn chưa chốt phí':''}</p></div>${actions}</div>
    <details ${filter.id||selected.length<=3?'open':''}><summary>Xem số đơn và phí từng chuyến</summary>${trips.map(t=>`<div class="ox-trip">
     <div><strong>${stamp(t.start)} – ${dt(t.start)===dt(t.end)?time(t.end):stamp(t.end)}</strong>
     ${t.offerRef?'<small>Văn phòng phát · '+esc(t.offerRef)+' · '+esc(t.offerIssuer)+'</small>':'<small>Shipper tự đi · không có mã đơn VP</small>'}
     <small>${Math.max(0,Math.round((t.end-t.start)/60000))} phút · ${t.by==='driver'?'Shipper báo số đơn':t.by==='team'?'Quản lý · '+esc(t.teamName):'Điều phối báo'}${t.reported!=null?' · Ban đầu '+t.reported+' đơn':''}</small></div>
     <div><strong>${t.count} đơn${t.rate&&t.count?' × '+vnd(t.rate):''}</strong><small>${amount(t)}${pct(t)?' · '+pct(t)+'% cước':''}</small>${net(t)!=null?'<small>Shipper còn '+vnd(net(t))+'</small>':''}${t.share?'<small>'+esc(t.share.name)+(t.share.amount!=null?' · Hoa hồng '+vnd(t.share.amount):t.rate>0?' · Chờ cài mức chia':'')+'</small>':''}</div>
     <div>${pill(state(t),t.collected||t.rate===0?'green':'orange')}${t.collected?'<small>'+stamp(t.collected)+'</small>':''}</div>
     <div class="wrap gap6">${!t.collected&&!t.share?.settled?btn('edit','Sửa chuyến','btn sm',d.id,t.id)+btn('drop','Xóa chuyến','btn sm danger',d.id,t.id):''}${due(t)?btn('one','Đã thu','btn sm',d.id,t.id):''}</div>
    </div>`).join('')}</details>
    </section>`
  }
  function update(){
    const body=$('#ox-body')
    const people=drivers.filter(d=>!filter.id||filter.id===d.id)
    const active=people.filter(d=>d.status==='outside')
    $('#ox-live').innerHTML=active.length?line('<b>Đang đi đơn ngoài</b> · '+active.map(d=>esc(d.name)+' ('+Math.max(0,Math.floor((now-d.since)/60000))+' phút)').join(', ')+'. Chưa tính số đơn đến khi kết thúc chuyến.','clock'):''
    selected=[]
    if(!filter.from||!filter.to||filter.from>filter.to){body.innerHTML=line('Hãy chọn khoảng ngày hợp lệ.');return}
    const originOf=t=>t.offerRef?'office':'self'
    selected=people.map(d=>({d,trips:(d.outside||[]).filter(t=>dt(t.end)>=filter.from&&dt(t.end)<=filter.to&&(!filter.kind||filter.kind===kind(t))&&(!filter.origin||filter.origin===originOf(t))).sort((a,b)=>b.end-a.end)})).filter(g=>g.trips.length)
    const trips=selected.flatMap(g=>g.trips)
    const self=trips.filter(t=>!t.offerRef),office=trips.filter(t=>t.offerRef)
    const missing=sum(trips.filter(pending),t=>t.count)
    const cards=[['Tự đi',sum(self,t=>t.count)+' đơn'],['Phí tự đi còn thu',vnd(sum(self.filter(due),cost))],['VP giao',sum(office,t=>t.count)+' đơn'],['Phí VP còn thu',vnd(sum(office.filter(due),cost))],['Chưa chốt phí',missing+' đơn'],['Đã thu',vnd(sum(trips.filter(t=>t.collected),cost))]]
    body.innerHTML=`<div class="ox-stats">${cards.map(([name,v])=>`<div class="card"><span>${name}</span><strong>${v}</strong></div>`).join('')}</div>`+
    (missing?line('Chọn mức phí cạnh tên shipper để áp dụng cho các chuyến chưa tính phí đang hiển thị. Có thể sửa từng chuyến trước khi ghi nhận đã thu.'):'')+
    (selected.map(card).join('')||'<section class="card pad stack"><h3>Chưa có chuyến đã kết thúc trong bộ lọc</h3><p>Shipper bấm Đi đơn ngoài, khi về bấm Rảnh và ghi số đơn. Đơn văn phòng phát hiện khi Tạo đơn đã giao xong. Số đơn và phí tự đi nằm ở đây và trên Tổng quan / Đối soát.</p></section>')
  }
  function csv(){
    if(!selected.length)return notify('Không có chuyến nào trong khoảng đã chọn.')
    const rows=[['Shipper','Nguồn','Bắt đầu','Kết thúc','Phút','Đơn báo ban đầu','Đơn xác nhận','Phí mỗi đơn','Tổng phí','Đã thu','Chưa thu','Trạng thái','Ghi nhận thu lúc','Người báo','Mã đơn','Người tạo','Cước khách trả shipper','Cách tính phí','Tỷ lệ phí (%)','Shipper còn lại']]
    for(const {d,trips} of selected)for(const t of trips)rows.push([d.name,t.offerRef?'Văn phòng phát':'Shipper tự đi',stamp(t.start),stamp(t.end),Math.round((t.end-t.start)/60000),t.reported??t.count,t.count,t.rate??'',pending(t)?'':cost(t),t.collected?cost(t):0,pending(t)?'':due(t)?cost(t):0,state(t),t.collected?stamp(t.collected):'',t.by==='admin'?'Điều phối':t.by==='team'?'Quản lý · '+t.teamName:'Shipper',t.offerRef||'',t.offerIssuer||'',t.offerFare??'',feeType(t),pct(t),net(t)??''])
    const quote=s=>'"'+String(s).replace(/^\s*[=+@-]/,m=>"'"+m).replaceAll('"','""')+'"'
    giveBlob(new Blob(['\ufeff'+rows.map(r=>r.map(quote).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'Ryo-don-ngoai-'+filter.from+'_'+filter.to+'.csv')
  }
  root.onchange=e=>{const k=e.target.id.slice(3);if(Object.hasOwn(filter,k)){filter[k]=e.target.value;update()}}
  root.onclick=e=>{
    const button=e.target.closest('[data-ox]')
    if(!button)return
    const {ox,driver,trip}=button.dataset
    if(ox==='csv')return csv()
    if(['today','week','all'].includes(ox)){
      filter.from=$('#ox-from').value=ox==='all'?drivers.flatMap(d=>d.outside.map(t=>dt(t.end))).sort()[0]||dt(now):dt(now-(ox==='week'?6:0)*864e5)
      filter.to=$('#ox-to').value=dt(now)
      if(ox==='all')filter.kind=$('#ox-kind').value=''
      update();return
    }
    const d=lookup(driver),trips=selected.find(g=>g.d===d)?.trips
    if(!trips?.length)return
    const t=trips.find(t=>t.id===trip)
    if(ox==='drop'){
      if(!t||t.collected||t.share?.settled)return notify('Chuyến đã thu hoặc đã chốt, không thể xóa.')
      modal('Xóa chuyến ngoài?',`<p><b>${esc(d.name)}</b>${t.offerRef?' · '+esc(t.offerRef):''} · ${t.count} đơn</p>
        <p>Gỡ hẳn chuyến khỏi Đơn ngoài. Nếu đây là đơn phát, đơn cũng bị xóa. Không hoàn tác.</p>
        <div class="wrap end">${op('close','Quay lại')}<button type="button" id="ox-apply" class="btn danger">Xóa chuyến</button></div>`)
      $('#ox-apply').onclick=async()=>{
        try{await send({action:'outsideDrop',id:d.id,version:d.version,trip:t.id})}
        catch(err){notify(err.message)}
      }
      return
    }
    const rating=ox==='rate1'||ox==='rate2'
    const rate=ox==='rate1'?feeRates.low:feeRates.high, editing=ox==='edit'
    const list=t?[t]:trips.filter(rating?pending:due)
    const n=sum(list,t=>t.count)
    if(!list.length)return
    const total=rating?n*rate:sum(list,cost)
    const title=editing?'Kiểm tra chuyến ngoài':rating?'Áp phí '+vnd(rate)+' mỗi đơn?':'Đã nhận đủ '+vnd(total)+'?'
    modal(title,`<p><b>${esc(d.name)}</b> · ${list.length} chuyến · ${n} đơn${editing?'':' · '+vnd(total)}</p>
     ${editing?`<p class="small">${stamp(t.start)} – ${stamp(t.end)}</p><label>${t.offerRef?'Đã giao · '+esc(t.offerRef):'Số đơn đã giao (0 nếu hủy)'}<input ${t.offerRef?'readonly':''} type="number" min="0" max="30" id="ox-count" value="${t.count}"></label>
     ${t.offerRef?offerFeeEditor(t):`<label>Phí mỗi đơn<select id="ox-rate"><option value="">Chọn mức phí</option>${[feeRates.low,feeRates.high].map(r=>`<option value="${r}" ${t.rate===r?'selected':''}>${vnd(r)}</option>`).join('')}</select></label>`} `:rating?line('Chỉ tính phí cho những chuyến chưa có mức phí trong bộ lọc hiện tại.'):line('Chỉ xác nhận khi bên phụ trách đã thu đủ tiền từ shipper. Nếu quản lý thu, ghi nhận phần nộp lại cho Ryo ở mục Hoa hồng. Sau khi xác nhận, phí của những chuyến này sẽ được khóa.')}
     <div class="wrap end">${op('close','Quay lại')}<button type="button" id="ox-apply" class="btn primary">${editing?'Lưu thay đổi':rating?'Áp phí':'Xác nhận đã thu'}</button></div>`)
    if(editing&&t.offerRef){
      const fields=$('#ox-fees')
      fields.oninput=fields.onchange=()=>editOffer(t)
      editOffer(t)
    }
    $('#ox-apply').onclick=async()=>{
      const body={id:d.id,version:d.version}
      if(editing&&t.offerRef){
        const fee=editOffer(t)
        if(fee.error)return notify(fee.error)
        Object.assign(body,{action:'outsideRate',trip:t.id,count:1,rateMode:fee.rateMode,rate:fee.rate,rateBps:fee.rateBps})
      }else if(editing){
        const count=$('#ox-count').value
        const rate=Number($('#ox-rate').value)
        if(!/^\d{1,2}$/.test(count)||+count>30||!rate)return notify('Nhập số đơn từ 0 đến 30 và chọn mức phí.')
        Object.assign(body,{action:'outsideRate',trip:t.id,count:+count,rate})
      }else{
        Object.assign(body,{action:rating?'outsideAll':'outsideCollect',trips:list.map(t=>t.id)})
        if(rating)body.rate=rate
      }
      try{await send(body)}catch(err){notify(err.message)}
    }
  }
  update()
}
globalThis.ryoOutside={render,init}
})()
