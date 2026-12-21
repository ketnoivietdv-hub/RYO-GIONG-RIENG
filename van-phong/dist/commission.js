;(()=>{
'use strict'
const money=n=>(n??0).toLocaleString('vi-VN')+' ₫'
const date=n=>local(n).slice(0,10)
const label=s=>s.split('-').reverse().join('/')
const stamp=n=>label(date(n)).slice(0,5)+' · '+local(n).slice(11)
const add=(rows,fn)=>rows.reduce((n,r)=>n+fn(r),0)
const count=rows=>add(rows,({t})=>t.count)
const gross=({t})=>t.count*(t.rate||0)
const part=({t})=>t.share?.amount??0
const priced=({t})=>t.rate>0&&t.share?.amount!=null
const missingSplit=({t})=>t.rate>0&&t.share&&t.share.amount==null&&t.share.settled==null
const unassignedTrip=({t})=>!t.share&&t.rate!==0
const feePolicy=t=>t.rateMode==='percent'&&Number.isInteger(t.rateBps)
 ?(t.rateBps/100).toLocaleString('vi-VN')+'% cước '+money(t.offerFare)
 :t.offerRef&&t.rate!=null?'Mức tiền cố định':''
const eligible=r=>priced(r)&&(r.t.collected!=null||r.t.share.flow==='confirmed')
const pending=r=>eligible(r)&&r.t.share.settled==null
const paid=r=>r.t.share?.settled!=null
const flowLabel={
 ryo:'Ryo thu phí, trả hoa hồng khi đã thu',
 manager:'Quản lý thu phí, giữ hoa hồng và nộp lại cho Ryo',
 confirmed:'Ryo trả hoa hồng ngay khi xác nhận phí'
}
let bands={low:1000,high:2000}
const rule=m=>m.mode==='percent'?(m.bps/100).toLocaleString('vi-VN')+'% phí ngoài':money(m.low)+' trên '+money(bands.low)+' · '+money(m.high)+' trên '+money(bands.high)+(m.other!=null?' · '+money(m.other)+' cho mức phí khác':'')
const rosterManager=(d,ms)=>ms.find(m=>m.members.includes(d.id))||ms.find(m=>m.all)
function roster(d,ms){
 const m=rosterManager(d,ms)
 return m?`<div class="small cm-roster">Quản lý · ${esc(m.name)}</div>`:''
}
const button=(action,txt,id='',cls='btn sm',glyph='',extra='')=>`<button type="button" class="${cls}" data-cm="${action}" data-cmid="${esc(id)}" ${extra}>${glyph?icon(glyph,16):''}${esc(txt)}</button>`
const option=(v,k,txt)=>`<option value="${esc(v)}" ${v===k?'selected':''}>${esc(txt)}</option>`
const actions=(id,title)=>`<div class="wrap end">${op('close','Quay lại')}<button type="button" class="btn primary" id="${id}">${esc(title)}</button></div>`
const openOutside=`<button type="button" class="link" data-fleet="tab" data-id="outside">Mở Đơn ngoài</button>`
const number=s=>{
 const text=String(s||'').trim()
 if(!/^(?:\d+|\d{1,3}(?:[. ,]\d{3})+)$/.test(text))return NaN
 return Number(text.replace(/[. ,]/g,''))
}
function editor(drivers,managers,m,send){
 const taken=managers.find(a=>a.all&&a.id!==m?.id)
 const useAll=m?m.all:!taken
 const current=m?.flow||'ryo'
 const rate=(id,label,val,limit)=>field(label,`<input id="cm-${id}" type="text" value="${val??''}" placeholder="0 đến ${limit}" inputmode="numeric" autocomplete="off">`)
 modal(m?'Sửa cách chia hoa hồng':'Thêm quản lý nhóm',`<div id="cm-editor" class="stack">
   ${field('Tên quản lý',textInput('cm-name',m?.name||'','Nhập tên hoặc biệt danh',48))}
   ${field('Cách tính',`<select id="cm-mode">${option('flat',m?.mode||'flat','Số tiền trên mỗi đơn')}${option('percent',m?.mode,'Phần trăm phí đơn ngoài')}</select>`)}
   <div id="cm-flat" class="stack"><div class="cm-rates">${rate('low','Hoa hồng khi phí '+money(bands.low),m?.mode==='flat'?m.low:null,money(bands.low)) }
   ${rate('high','Hoa hồng khi phí '+money(bands.high),m?.mode==='flat'?m.high:null,money(bands.high))}</div>
   ${rate('other','Hoa hồng khi phí khác hai mức tự nhận (tùy chọn)',m?.mode==='flat'?m.other:null,'100.000.000')}
   <p class="small">Hoa hồng tối đa bằng phí nộp Ryo. Để trống để xử lý sau, nhập 0 nếu không chia cho các mức phí khác. Đơn miễn phí không tính hoa hồng.</p></div>
   <div id="cm-percent">${field('Hoa hồng của quản lý (%)',`<input id="cm-pct" type="text" value="${m?.mode==='percent'?m.bps/100:''}" placeholder="0 đến 100" inputmode="decimal">`)}
   <p class="small">Tính trên phí shipper nộp Ryo. Nhập tối đa hai chữ số sau dấu phẩy. Hoa hồng làm tròn đến đồng cho mỗi chuyến.</p></div>
   <div id="cm-preview" class="cm-preview" aria-live="polite"></div>
   ${field('Ai thu tiền và khi nào tính hoa hồng?',`<select id="cm-flow">${Object.entries(flowLabel).map(([k,v])=>option(k,current,v)).join('')}</select>`)}
   <div><b>Nhóm shipper</b>
   <label class="cm-choice"><input id="cm-all" type="checkbox" ${useAll?'checked':''} ${taken?'disabled':''}><span>Tính hoa hồng cho shipper chưa có nhóm, kể cả người mới</span></label>
   ${taken?`<p class="small">${esc(taken.name)} đang phụ trách người chưa có nhóm. Chọn bên dưới để chuyển shipper sang nhóm này.</p>`:''}
   <div id="cm-members">${drivers.map(d=>{
     const owner=rosterManager(d,managers)
     return `<label class="cm-choice"><input type="checkbox" name="cm-member" value="${esc(d.id)}" ${m?.members.includes(d.id)?'checked':''}><span>${esc(d.name)}${!d.enabled?' · Đã khóa':''}${owner&&owner.id!==m?.id?`<small> · Đang thuộc ${esc(owner.name)}</small>`:''}</span></label>`
   }).join('')||'<p class="small">Chưa có shipper để chọn.</p>'}</div></div>
   <p id="cm-impact" class="small"></p>
   ${line('Cách chia mới chỉ áp dụng cho chuyến kết thúc sau khi lưu. Quyền điều phối được cấp riêng ở Phân quyền. Với chuyến cũ chưa chốt, bạn có thể chọn lại quản lý hoặc mức chia trong bảng kê.')}
   ${actions('cm-save','Lưu quản lý')}
 </div>`)
 const editor=$('#cm-editor')
 function read(){
   const mode=$('#cm-mode').value,flat=mode==='flat',pct=$('#cm-pct').value.trim().replace(',','.')
   const all=$('#cm-all').checked
   const members=all?[]:[...editor.querySelectorAll('[name=cm-member]:checked')].map(e=>e.value)
   return {...(m?{id:m.id}:{}),name:$('#cm-name').value.trim(),mode,flow:$('#cm-flow').value,all,members,
    low:flat?number($('#cm-low').value):0,high:flat?number($('#cm-high').value):0,
    other:flat&&$('#cm-other').value.trim()?number($('#cm-other').value):null,
    bps:flat?0:/^\d{1,3}(?:\.\d{1,2})?$/.test(pct)?Math.round(Number(pct)*100):NaN}
 }
 const valid=r=>Number.isInteger(r.low)&&r.low<=bands.low&&Number.isInteger(r.high)&&r.high<=bands.high&&(r.other==null||Number.isInteger(r.other)&&r.other<=100000000)&&Number.isInteger(r.bps)&&r.bps<=10000
 function display(){
   const r=read()
   $('#cm-flat').hidden=r.mode!=='flat'
   $('#cm-percent').hidden=r.mode!=='percent'
   $('#cm-members').hidden=r.all
   const moved=drivers.filter(d=>r.members.includes(d.id)&&managers.some(a=>a.id!==m?.id&&a.members.includes(d.id)))
   $('#cm-impact').textContent=moved.length?'Sẽ chuyển sang nhóm này từ chuyến mới gồm '+moved.map(d=>d.name).join(', ')+'.':!r.all&&!r.members.length?'Chưa chọn shipper. Bạn có thể phân công từng chuyến theo ca sau khi lưu.':''
   const preview=$('#cm-preview')
   if(!valid(r)){preview.textContent='Nhập mức chia để xem phần quản lý và phần Ryo trên một đơn.';return}
   const examples=r.mode==='flat'&&r.other==null?[bands.low,bands.high]:[bands.low,bands.high,Math.max(bands.high+500,2500)]
   preview.innerHTML=examples.map(fee=>{
     const share=r.mode==='flat'?(fee===bands.low?r.low:fee===bands.high?r.high:Math.min(r.other,fee)):Math.round(fee*r.bps/10000)
     return `<div><b>Phí ${money(fee)}</b><span>Quản lý ${money(share)}</span><span>Ryo ${money(fee-share)}</span></div>`
   }).join('')
 }
 editor.oninput=display
 editor.onchange=display
 $('#cm-save').onclick=async()=>{
   const manager=read()
   if(!manager.name)return notify('Hãy nhập tên quản lý.')
   if(manager.other!=null&&(!Number.isInteger(manager.other)||manager.other>100000000))return notify('Hoa hồng cho phí khác phải là số nguyên từ 0 đến 100.000.000 đồng.')
   if(!valid(manager))return notify('Nhập đủ hai mức chia hợp lệ hoặc tỷ lệ từ 0% đến 100%.')
   if(managers.some(a=>a.id!==manager.id&&a.name.toLowerCase()===manager.name.toLowerCase()))return notify('Tên quản lý đã có trong danh sách.')
   await send({action:'managerSave',manager},'Đã lưu quản lý và mức hoa hồng.')
 }
 display()
}
let filter={},today=''
function render(drivers,now,data){
 bands=window.ryoPricing?.rates(data)||{low:1000,high:2000}
 const managers=data.managers||[]
 if(today!==date(now)){today=date(now);filter={from:today,to:today,manager:'',driver:''}}
 if(filter.manager&&!managers.some(m=>m.id===filter.manager))filter.manager=''
 if(filter.driver&&!drivers.some(d=>d.id===filter.driver))filter.driver=''
 return `<div class="stack" id="cm">
  <section class="card pad stack">
  <div class="between wrap"><div><h2>Hoa hồng đơn ngoài</h2><p class="small">Theo ngày kết thúc chuyến · Giờ Việt Nam · Cập nhật ${local(now).slice(11)}</p></div>
  <div class="wrap"><button type="button" class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>
  ${managers.length?button('csv','Xuất CSV','','btn sm','download')+button('add','Thêm quản lý','','btn sm primary','plus'):''}</div></div>
  ${managers.length?`<div class="cm-filters">
   ${field('Từ ngày',`<input id="cm-from" type="date" value="${esc(filter.from)}">`)}
   ${field('Đến ngày',`<input id="cm-to" type="date" value="${esc(filter.to)}">`)}
   ${field('Quản lý',`<select id="cm-manager">${option('',filter.manager,'Tất cả quản lý')}${managers.map(m=>option(m.id,filter.manager,m.name)).join('')}</select>`)}
   ${field('Shipper',`<select id="cm-driver">${option('',filter.driver,'Tất cả shipper')}${drivers.map(d=>option(d.id,filter.driver,d.name)).join('')}</select>`)}
  </div>
  <div class="wrap">${[['today','Hôm nay'],['week','7 ngày qua'],['month','Tháng này'],['all','Từ đầu']].map(([a,t])=>button(a,t,'','chip')).join('')}</div>`:
  `<div class="cm-start"><span class="badge-icon green">${icon('contact-round',26)}</span><div><h3>Thiết lập mức chia cho đội shipper</h3>
  <p>Chọn số tiền trên mỗi đơn hoặc phần trăm phí thu từ shipper. Bạn có thể áp dụng cho cả đội hoặc từng nhóm.</p></div>
  ${button('add','Thêm quản lý','','btn primary','plus')}</div>`}
  </section>
  <div class="stack" id="cm-result"></div>
 </div>`
}

function init(drivers,now,send,data){
 bands=window.ryoPricing?.rates(data)||{low:1000,high:2000}
 const root=$('#cm'), managers=data.managers||[]
 if(!Array.isArray(data.managers)){
  $('#cm-result').innerHTML=line('Cần cập nhật máy chủ điều phối để sử dụng hoa hồng.');return
 }
 const rows=drivers.flatMap(d=>(d.outside||[]).filter(t=>t.count>0).map(t=>({d,t}))).sort((a,b)=>b.t.end-a.t.end)
 let shown=[]
 function summary(list){
   const assigned=list.filter(priced), earned=assigned.filter(eligible)
   const totals=[['Phí đã xác nhận',add(list,gross)],['Shipper còn nộp',add(list.filter(r=>!r.t.collected),gross)],['Hoa hồng đủ điều kiện',add(earned,part)],['Phần Ryo sau chia',add(earned,gross)-add(earned,part)]]
   return `<div class="cm-totals">${totals.map(([k,n])=>`<div class="card"><span>${k}</span><b>${money(n)}</b></div>`).join('')}</div>`
 }
 function detail(list){
   return `<details class="cm-table"><summary>Chi tiết ${list.length} chuyến · ${count(list)} đơn</summary>${list.map(({d,t})=>{
     const s=t.share
     const status=t.rate==null?'Chờ nhập phí':t.rate===0?'Không cần chốt':!s?'Chưa phân công':s.settled?'Đã chốt '+stamp(s.settled):missingSplit({t})?'Chờ đặt mức chia':!eligible({t})?'Chờ thu phí':'Chưa chốt'
     const fee=t.rate==null?'Chưa tính phí':t.rate===0?'Miễn phí':money(gross({t}))
     const hint=[feePolicy(t),t.rate>0?(t.collected?'Đã thu từ shipper':'Chưa thu từ shipper'):''].filter(Boolean).join(' · ')
     return `<div class="cm-row">
       <div><b>${esc(d.name)}</b><small>${stamp(t.end)} · ${t.count} đơn${t.offerRef?' · '+esc(t.offerRef):''}</small></div>
       <div>${fee}<small>${esc(hint)}</small></div>
       <div>${t.rate===0?'Không phát sinh':s?.amount!=null?'Hoa hồng '+money(s.amount):'Chưa chia'}<small>${s&&t.rate!==0?esc(rule(s)):''}</small></div>
       <div>${status}${!s?.settled&&t.rate!==0?button('move','Đổi phân công',t.id,'link'):''}</div></div>`
    }).join('')}</details>`
 }
 function card(m){
  const list=shown.filter(r=>r.t.share?.managerId===m.id)
  const members=drivers.filter(d=>rosterManager(d,managers)?.id===m.id)
  const earned=list.filter(eligible),waiting=list.filter(r=>priced(r)&&!eligible(r))
  const missing=list.filter(missingSplit)
  const configured=m.mode==='percent'||m.other!=null
  return `<section class="card pad stack cm-group">
   <div class="between wrap"><div><h3>${esc(m.name)}</h3><p class="small">${m.all?'Nhóm mặc định · ':''}${members.length} shipper · ${esc(rule(m))}</p><p class="small">${flowLabel[m.flow]}</p></div>
   <div class="wrap">${button('edit','Sửa thiết lập',m.id,'btn sm','pen-line')}${list.length?button('note','Bảng kê Zalo',m.id,'btn sm','message-circle'):''}</div></div>
   ${missing.length?line(count(missing)+' đơn có phí '+money(add(missing,gross))+' đang chờ đặt mức chia, chưa tính vào phần hưởng của hai bên. '+(configured?'Chọn lại quản lý để áp dụng thiết lập hiện tại.':'Chọn Sửa thiết lập, nhập hoa hồng cho phí khác hoặc chọn cách tính theo phần trăm rồi gán lại.')):''}
   ${missing.length&&configured?'<div>'+button('reassign','Gán lại các chuyến chờ mức chia',m.id,'btn sm soft')+'</div>':''}
   ${list.length?`<div class="cm-split"><div>Phí của ${count(list)} đơn<b>${money(add(list,gross))}</b></div>
   <div>Hoa hồng chờ thu phí<b>${money(add(waiting,part))}</b></div>
   <div>Quản lý được hưởng<b>${money(add(earned,part))}</b></div>
   <div>Ryo được hưởng<b>${money(add(earned,gross)-add(earned,part))}</b></div></div>
   ${Object.keys(flowLabel).map(flow=>{
     const due=list.filter(r=>pending(r)&&r.t.share.flow===flow)
     if(!due.length)return ''
     const payout=flow==='manager'?add(due,gross)-add(due,part):add(due,part)
     const instruction=flow==='manager'?'Quản lý còn nộp Ryo':'Ryo còn trả quản lý'
     return `<div class="cm-pay between wrap"><div><b>${instruction} · ${money(payout)}</b><small>${count(due)} đơn · ${esc(flowLabel[flow])}</small></div>${button('settle',payout?(flow==='manager'?'Ghi nhận đã nhận':'Ghi nhận đã trả'):'Chốt 0 đồng',m.id,'btn primary sm','check','data-flow="'+flow+'"')}</div>`
   }).join('')}
   ${list.some(paid)?`<p class="small">Đã chốt ${count(list.filter(paid))} đơn · Hoa hồng ${money(add(list.filter(paid),part))}</p>`:''}
   ${detail(list)}`:'<p class="small">Chưa có chuyến trong khoảng ngày đã chọn.</p>'}</section>`
 }
 function update(){
  const box=$('#cm-result')
  if(!managers.length){box.innerHTML=line('Bạn chưa thiết lập mức chia. Phí ngoài của shipper vẫn được theo dõi riêng. '+openOutside);return}
  if(!filter.from||!filter.to||filter.from>filter.to){shown=[];box.innerHTML=line('Vui lòng chọn lại khoảng ngày.');return}
  shown=rows.filter(({d,t})=>date(t.end)>=filter.from&&date(t.end)<=filter.to&&(!filter.driver||filter.driver===d.id)&&(!filter.manager||filter.manager===t.share?.managerId))
  const unassigned=shown.filter(unassignedTrip),unpriced=shown.filter(r=>r.t.rate==null)
  const free=shown.filter(r=>!r.t.share&&r.t.rate===0)
  box.innerHTML=summary(shown)+
    (unpriced.length?line(count(unpriced)+' đơn chưa chốt mức phí. '+openOutside):'')+
    (unassigned.length?`<section class="card pad stack"><div class="between wrap"><h3>${count(unassigned)} đơn chưa phân quản lý</h3>${button('assign','Gán quản lý','','btn sm soft')}</div>${detail(unassigned)}</section>`:'')+
    (free.length?`<section class="card pad stack"><h3>${count(free)} đơn miễn phí</h3>${detail(free)}</section>`:'')+
    managers.filter(m=>!filter.manager||filter.manager===m.id).map(card).join('')+
    '<p class="small">Chỉ chia phí cho chuyến có quản lý và đủ điều kiện. Các chuyến đã chốt giữ nguyên mức chia cũ. Thao tác xác nhận chỉ ghi sổ, không chuyển tiền.</p>'
 }
 function assign(list){
   if(!list.length)return
   const batch=list.slice(0,400)
   modal('Phân công chuyến đã ghi nhận',`<p>${batch.length} chuyến · ${count(batch)} đơn · ${money(add(batch,gross))} phí đã xác nhận</p>
    ${field('Áp dụng thiết lập hiện tại của',`<select id="cm-target"><option value="">Chọn quản lý</option>${managers.map(m=>option(m.id,'',m.name+' · '+rule(m))).join('')}${list.some(r=>r.t.share)?option('none','','Bỏ phân công'):''}</select>`)}
    ${line('Đối chiếu người đã thu phí trước khi đổi. Gán lại sẽ dùng mức chia và cách thu hiện tại cho các chuyến đã chọn.'+(list.length>400?' Mỗi lần áp dụng tối đa 400 chuyến mới nhất.':''))}
    ${actions('cm-confirm','Áp dụng')}`)
   $('#cm-confirm').onclick=async()=>{
    const target=$('#cm-target').value
    if(!target)return notify('Chọn quản lý trước khi lưu.')
    await send({action:'shareAssign',trips:batch.map(r=>r.t.id),managerId:target==='none'?null:target},'Đã cập nhật phân công.')
   }
 }
 function settle(m,flow,list){
   const due=list.filter(r=>pending(r)&&r.t.share.flow===flow)
   if(!due.length)return
   if(due.length>400)return notify('Chọn khoảng ngày ngắn hơn hoặc lọc theo shipper để chốt tối đa 400 chuyến mỗi lần.')
   const manager=flow==='manager',expectedGross=add(due,gross),expectedShare=add(due,part)
   const payout=manager?expectedGross-expectedShare:expectedShare
   const note=manager?'Quản lý đã giữ phần hoa hồng và nộp lại cho Ryo':'Ryo đã trả hoa hồng cho quản lý'
   modal('Xác nhận đối soát',`<h3>${esc(m.name)}</h3><p>${label(filter.from)} – ${label(filter.to)} · ${count(due)} đơn</p>
    <div class="cm-ledger"><div>Phí đơn ngoài <b>${money(expectedGross)}</b></div><div>Hoa hồng <b>${money(expectedShare)}</b></div><div>Phần Ryo <b>${money(expectedGross-expectedShare)}</b></div></div>
    ${flow==='confirmed'&&due.some(r=>!r.t.collected)?line('Bao gồm '+count(due.filter(r=>!r.t.collected))+' đơn chưa thu phí shipper theo thiết lập trả khi xác nhận.'):''}
    <b>${payout?note+' '+money(payout)+'?':'Chốt các chuyến không phát sinh tiền phải giao?'}</b>
    ${line('Chỉ xác nhận khi đã đối chiếu thực tế. Các chuyến này sẽ khóa mức chia và tránh chốt trùng. Không có giao dịch chuyển tiền.')}
    ${actions('cm-confirm','Xác nhận chốt')}`)
   $('#cm-confirm').onclick=()=>send({action:'shareSettle',managerId:m.id,flow,trips:due.map(r=>r.t.id),expectedGross,expectedShare},'Đã ghi nhận đối soát với '+m.name+'.')
 }
 root.onchange=e=>{
    const k=e.target.id.slice(3)
    if(Object.hasOwn(filter,k)){filter[k]=e.target.value;update()}
 }
 root.onclick=async e=>{
   const el=e.target.closest('[data-cm]')
   if(!el)return
   const {cm:act,cmid:id,flow}=el.dataset
   const m=managers.find(a=>a.id===id)
   const list=shown.filter(r=>r.t.share?.managerId===id)
   if(['today','week','month','all'].includes(act)){
    filter.from=$('#cm-from').value=act==='all'?date(rows.at(-1)?.t.end||now):act==='week'?date(now-6*864e5):act==='month'?today.slice(0,8)+'01':today
    filter.to=$('#cm-to').value=today
    update();return
   }
   if(act==='add'||act==='edit')return editor(drivers,managers,m,send)
   if(act==='assign')return assign(shown.filter(unassignedTrip))
   if(act==='reassign')return assign(list.filter(missingSplit))
   if(act==='move')return assign(shown.filter(r=>r.t.id===id&&!paid(r)))
   if(act==='settle')return settle(m,flow,list)
   if(act==='csv'){
     if(!shown.length)return notify('Không có dữ liệu trong bộ lọc.')
     return giveBlob(new Blob([ryoShareExport.csv(shown)],{type:'text/csv;charset=utf-8'}),'Ryo-hoa-hong-'+filter.from+'_'+filter.to+'.csv')
   }
   if(act==='note'){
     const note=ryoShareExport.note(list,{...filter,name:m.name})
     modal('Bảng kê riêng cho '+m.name,`<textarea aria-label="Nội dung gửi quản lý" id="cm-message" rows="12">${esc(note)}</textarea><div class="wrap end">${op('close','Đóng')}<button class="btn primary" id="cm-copy">Sao chép bảng kê</button></div>`)
     $('#cm-copy').onclick=()=>clipboard($('#cm-message').value)
   }
 }
 update()
}
globalThis.ryoCommission={render,init,roster}
})()
