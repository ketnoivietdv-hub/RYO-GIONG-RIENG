'use strict'
// The owner sees only the current view, never a stored copy of login codes.
;(()=>{
 const amount=n=>n.toLocaleString('vi-VN')+' ₫'
 const date=n=>local(n).slice(0,10)
 const clock=n=>local(n).slice(11)
 const stamp=n=>niceDay(date(n))+' · '+clock(n)
 const role={admin:'Văn phòng',driver:'Shipper',team:'Quản lý'}
 const status={off:'Kết ca',free:'Rảnh',break:'Tạm nghỉ',outside:'Đi đơn ngoài',ryo:'Đi đơn Ryo'}
 const titles={add:'Thêm shipper',disable:'Khóa shipper',enable:'Mở lại tài khoản',purge:'Xóa hẳn shipper',remove:'Xóa shipper khỏi nhóm',rotate:'Đổi mật khẩu shipper',assign:'Giao đơn Ryo',status:'Đổi trạng thái',done:'Hoàn tất đơn',cancel:'Hủy đơn',edit:'Sửa đơn Ryo',erase:'Xóa đơn Ryo',settle:'Nhận COD',outsideRate:'Sửa phí ngoài',outsideAll:'Áp phí ngoài',outsideCollect:'Thu phí ngoài',collectDue:'Chốt thu shipper',outsideDrop:'Xóa chuyến ngoài',offerPost:'Tạo đơn',offerEdit:'Sửa đơn',offerDelete:'Xóa đơn',offerTake:'Nhận đơn',offerWithdraw:'Thu hồi đơn',offerFinish:'Giao xong',offerCancel:'Hủy giao',teamCreate:'Cấp quyền nhóm',teamSave:'Sửa quyền nhóm',teamRevoke:'Thu hồi quyền',teamRotate:'Đổi mật khẩu nhóm',managerSave:'Cài hoa hồng',pricingSave:'Cài bảng giá',shareAssign:'Phân bổ hoa hồng',shareSettle:'Chốt hoa hồng',shiftRequest:'Đăng ký ca',shiftOpen:'Tạo ca trống',shiftAssign:'Gắn shipper vào ca',shiftCreate:'Xếp ca',shiftApprove:'Duyệt ca',shiftReject:'Từ chối ca',shiftCancel:'Hủy ca',reportPaid:'Báo đã nộp',rejectPayment:'Trả về kiểm tra'}
 const link=(key,label,glyph='chevron-right',css='link')=>`<button type="button" class="${css}" data-fleet="tab" data-id="${key}">${esc(label)} ${icon(glyph,16)}</button>`
 let snapshot=null
 function summarize(data){
  const {now,drivers,offers=[],shifts=[]}=data
  const liveOffers=offers.filter(o=>o.state==='taken'||(o.state==='open'&&o.expires>now))
  const liveTeam=liveOffers.filter(o=>o.authorTeam)
  const liveWho=liveTeam.map(o=>o.createdBy+(o.driverName?' · '+o.driverName:'')).filter((n,i,a)=>a.indexOf(n)===i).join(' · ')
  const roster=drivers.filter(d=>d.enabled&&d.status!=='off')
  const open=offers.filter(o=>o.state==='open'&&o.expires>now)
  const freeList=roster.filter(d=>d.status==='free')
  const busyList=roster.filter(d=>d.status==='ryo')
  const outList=roster.filter(d=>d.status==='outside')
  const restList=roster.filter(d=>d.status==='break')
  const free=freeList.length
  const outside=outList
  const late=outside.filter(d=>now-d.since>=2700000).sort((a,b)=>a.since-b.since)
  const pending=shifts.filter(s=>s.state==='pending'&&s.start>now).length
  const orders=drivers.flatMap(d=>d.orders)
  const trips=drivers.flatMap(d=>d.outside)
  const cod=orders.filter(o=>o.state==='done'&&o.cod>0&&!o.settled)
  const due=trips.filter(t=>t.rate>0&&t.count>0&&!t.collected)
  const claims=[...cod,...due].filter(x=>x.paidAt).length
  const unpriced=trips.filter(t=>t.count>0&&t.rate==null).length
  const missing=orders.filter(o=>o.state==='done'&&(o.cod==null||o.fee==null)).length
  const issues=[]
  if(claims)issues.push(['receipts','file-check',claims+' khoản đã báo nộp','Đối chiếu số tiền thực nhận trước khi xác nhận.'])
  if(pending)issues.push(['shifts','clock',pending+' ca chờ duyệt','Xem người đăng ký và khung giờ làm việc.'])
  if(open.length)issues.push(['offers','package',open.length+' đơn đang chờ nhận',free?'Theo dõi shipper nhận đơn hoặc thu hồi khi cần.':'Chưa có shipper rảnh.'])
  if(unpriced)issues.push(['outside','tags',unpriced+' chuyến chưa chốt phí','Bổ sung phí trước khi thu và chia hoa hồng.'])
  if(missing)issues.push(['orders','file-pen-line',missing+' đơn thiếu số tiền','Nhập đủ cước và COD còn thiếu.'])
  for(const d of late)issues.unshift(['focus','timer',d.name+' · '+Math.floor((now-d.since)/60000)+' phút','Đang đi đơn ngoài từ '+clock(d.since)+'. Kiểm tra khi shipper đã dừng xe.',d.id])
  const today=date(now)
  let ryoDone=0,ryoFee=0,dispatched=0,walked=0,gotCod=0,gotFee=0,walkedGot=0,dispatchedGot=0,walkedDue=0,dispatchedDue=0,walkedMiss=0,walkedMissToday=0,earnOffice=0,earnWalked=0
  const walkedBy=new Map()
  for(const d of drivers){
    for(const o of d.orders||[]){
      if(o.state==='done'&&date(o.closed)===today){
        ryoDone++
        if(o.fee>0)ryoFee+=o.fee
      }
      if(o.settled!=null&&date(o.settled)===today)gotCod+=o.cod||0
    }
    for(const t of d.outside||[]){
      const n=t.count>0?t.count:0
      const fee=t.rate>0&&n?t.rate*n:0
      const self=!t.offerRef
      if(n&&date(t.end)===today){
        if(self){
          walked+=n
          walkedBy.set(d.name,(walkedBy.get(d.name)||0)+n)
          if(fee)earnWalked+=fee
        }
        else {
          dispatched+=n
          if(fee)earnOffice+=fee
        }
      }
      if(t.collected!=null&&date(t.collected)===today&&fee){
        gotFee+=fee
        if(self)walkedGot+=fee
        else dispatchedGot+=fee
      }
      if(!t.collected&&fee){
        if(self)walkedDue+=fee
        else dispatchedDue+=fee
      }
      if(!t.collected&&n&&t.rate==null&&self){
        walkedMiss+=n
        if(date(t.end)===today)walkedMissToday+=n
      }
    }
  }
  const walkedWho=[...walkedBy].map(([name,n])=>name+' '+n).join(' · ')
  const earn=ryoFee+earnOffice+earnWalked
  return {issues,roster,free,freeList,busyList,outList,restList,outside,late,ryoDone,ryoFee,dispatched,walked,walkedWho,gotCod,gotFee,got:gotCod+gotFee,walkedGot,dispatchedGot,walkedDue,dispatchedDue,walkedMiss,walkedMissToday,earn,earnOffice,earnWalked,liveDispatch:liveOffers.length,liveDispatchTeam:liveTeam.length,liveWho,claims,pending,cod:cod.reduce((a,x)=>a+x.cod,0),fees:due.reduce((a,x)=>a+x.count*x.rate,0)}
 }
 function watch(data){
  snapshot={data,stats:summarize(data)}
  if(snapshot.stats.issues.length)document.querySelector('#bar [data-act="bell"]')?.classList.add('bell')
 }
 function forget(data){if(snapshot?.data===data)snapshot=null}
 function cards(data){
  const s=snapshot?.data===data?snapshot.stats:summarize(data)
  const block=(title,value,sub,action,id,glyph,color)=>`<button type="button" data-fleet="${action}" data-id="${id}" class="ops-stat card">
    <span class="badge-icon ${color}">${icon(glyph,20)}</span><span><small>${title}</small><strong>${value}</strong><small>${sub}</small></span>
  </button>`
  return `<div class="ops-stats">
    ${block('Trong ca',String(s.roster.length),'Rảnh '+s.free+' · Bận '+s.busyList.length+' · Ngoài '+s.outside.length+(s.restList.length?' · Nghỉ '+s.restList.length:''),'tab','glance','user-round','green')}
    ${block('Đang đi ngoài',String(s.outside.length),s.outside.length?(s.late.length?s.late.length+' chuyến từ 45 phút':'Đang đi'):'Không ai đang đi','filter','outside','route','orange')}
    ${block('Đơn hôm nay',String(s.ryoDone+s.dispatched+s.walked),'Ryo '+s.ryoDone+' · Ngoài '+(s.dispatched+s.walked)+' · Doanh thu '+amount(s.earn),'tab','glance','package-check','blue')}
    ${block('Còn thu',amount(s.cod+s.fees),'COD '+amount(s.cod)+' · Phí '+amount(s.fees),'tab','receipts','file-check','purple')}
   </div>${s.issues.length?`<button class="ops-focus" data-fleet="attention" type="button">${icon('bell-ring',19)}<span class="grow"><b>${esc(s.issues[0][2])}</b>${s.issues.length>1?' · Còn '+(s.issues.length-1)+' mục cần xem':''}</span> Xem ${icon('arrow-right',16)}</button>`:''}`
 }
 function pills(list){
  if(!list.length)return '<span class="op-none">Không ai</span>'
  return list.map(d=>`<button type="button" class="op-pill" data-fleet="focus" data-id="${esc(d.id)}">${esc(d.name)}</button>`).join('')
 }
 function statusCol(title,count,list,tone,scope){
  return `<div class="op-status-col ${tone}">
    <button type="button" class="op-status-head" data-fleet="live" data-id="${scope}">
      <span>${esc(title)}</span><b>${count}</b>
    </button>
    <div class="op-pills">${pills(list)}</div>
  </div>`
 }
 function dayBoard(data){
  const s=snapshot?.data===data?snapshot.stats:summarize(data)
  const tile=(title,value,note,action,id,glyph)=>`<button type="button" class="card op-day-tile" data-fleet="${action}" data-id="${id}">
    <span class="badge-icon blue">${icon(glyph,20)}</span><small>${esc(title)}</small><strong>${esc(String(value))}</strong>${note?`<small>${esc(note)}</small>`:''}
  </button>`
  const ngoai=s.dispatched+s.walked
  return `<div id="op-day-board" class="stack op-day">
    <section class="card pad stack">
      <div class="between wrap">
        <div><h2>Tổng quan hôm nay</h2><p class="small">${niceDay(date(data.now))} · Giờ Việt Nam</p></div>
        <div class="wrap">${link('receipts','Đối soát','file-check','btn sm')}${link('report','Bảng kê','calendar-range','btn sm')}</div>
      </div>
    </section>
    <div class="op-day-people">
      ${tile('Trong ca',s.roster.length,'','live','all','user-round')}
      ${tile('Rảnh',s.free,'','live','free','user-round')}
      ${tile('Bận',s.busyList.length,'Đơn Ryo','live','ryo','package')}
      ${tile('Đi ngoài',s.outside.length,'','live','outside','route')}
    </div>
    <div class="op-day-counts">
      ${tile('Đơn app Ryo',s.ryoDone,'Giao xong trên app Ryo','tab','orders','package')}
      ${tile('Đơn ngoài hôm nay',ngoai,'VP giao '+s.dispatched+' · Tự đi '+s.walked+(s.liveDispatch?' · '+s.liveDispatch+' đang giao':''),'tab','outside','route')}
      ${tile('Doanh thu hôm nay',amount(s.earn),'Cước Ryo '+amount(s.ryoFee)+' · Phí VP '+amount(s.earnOffice)+' · Phí tự đi '+amount(s.earnWalked)+' · Không gồm COD','tab','report','badge-check')}
    </div>
    <section id="op-status" class="card pad stack">
      <div><h3>Trạng thái shipper</h3><p class="small">Tên người đang rảnh, bận đơn Ryo, đi ngoài hoặc nghỉ. Bấm tên để mở Điều phối.</p></div>
      <div class="op-live">
        ${statusCol('Rảnh',s.free,s.freeList,'green','free')}
        ${statusCol('Bận · đơn Ryo',s.busyList.length,s.busyList,'blue','ryo')}
        ${statusCol('Đi đơn ngoài',s.outside.length,s.outList,'orange','outside')}
        ${statusCol('Nghỉ',s.restList.length,s.restList,'','break')}
      </div>
    </section>
    <div class="op-day-money">
      <section class="card pad stack">
        <h3>Đơn văn phòng giao ngoài</h3>
        <p class="op-day-total">${s.dispatched+s.liveDispatch}</p>
        <div class="op-day-split"><span>${s.liveDispatch?s.liveDispatch+' đang giao'+(s.liveDispatchTeam?' · Quản lý '+(s.liveWho||''):''):'Không đơn đang giao'}</span><span>Đã giao hôm nay ${s.dispatched}</span><span>Phí VP còn thu ${amount(s.dispatchedDue)}</span></div>
        <div class="wrap">${link('offers','Tạo đơn','plus','btn sm')}</div>
      </section>
      <section class="card pad stack">
        <h3>Đơn shipper tự đi</h3>
        <p class="op-day-total">${s.walked}</p>
        <div class="op-day-split"><span>${s.walked||s.walkedDue||s.walkedMissToday?(s.walkedWho?s.walkedWho+' · ':'')+'Phí còn thu '+amount(s.walkedDue)+(s.walkedMissToday?' · '+s.walkedMissToday+' đơn hôm nay chưa chốt phí':''):'Bấm Đi đơn ngoài, về Rảnh ghi số đơn'}</span></div>
        <div class="wrap">${link('outside','Đơn ngoài','route','btn sm')}</div>
      </section>
    </div>
    <div class="op-day-money">
      <section class="card pad stack">
        <h3>Đã thu từ shipper hôm nay</h3>
        <p class="op-day-total">${amount(s.got)}</p>
        <div class="op-day-split"><span>COD ${amount(s.gotCod)}</span><span>Phí tự đi ${amount(s.walkedGot)}</span><span>Phí VP giao ${amount(s.dispatchedGot)}</span></div>
      </section>
      <section class="card pad stack">
        <h3>Còn phải thu</h3>
        <p class="op-day-total">${amount(s.cod+s.fees)}</p>
        <div class="op-day-split"><span>COD ${amount(s.cod)}</span><span>Phí tự đi ${amount(s.walkedDue)}</span><span>Phí VP giao ${amount(s.dispatchedDue)}</span></div>
        <div class="wrap gap6">${link('receipts','Mở Đối soát','file-check','btn sm primary')}${link('report','Bảng kê','calendar-range','btn sm')}${link('outside','Đơn ngoài','route','btn sm')}</div>
      </section>
    </div>
  </div>`
 }
 function dayInit(){}
 function tasks(data){
  const list=summarize(data).issues
  return list.map(([key,glyph,text,note,id])=>`<button type="button" class="ops-task" data-fleet="${id?'focus':'tab'}" data-id="${esc(id||key)}">
    <span class="badge-icon orange">${icon(glyph,19)}</span><span class="grow"><b>${esc(text)}</b><small>${esc(note)}</small></span>${icon('chevron-right',16)}</button>`).join('')
 }
 function show(data){modal('Việc cần kiểm tra',tasks(data)+line('Mốc 45 phút chỉ để nhắc kiểm tra. Không tự đổi trạng thái hoặc tính thêm phí.'))}
 const bell=()=>snapshot&&route==='fleet'?tasks(snapshot.data):op('go:fleet','Xem cảnh báo điều phối','bell-ring','btn soft')
 const note=e=>[e.name||'',e.driverName&&e.driverName!==e.actor?e.driverName:'',e.ref,e.managerName,e.teamName,status[e.status],
  e.start&&e.end?stamp(e.start)+' – '+(date(e.start)===date(e.end)?clock(e.end):stamp(e.end)):'',
  e.amount!=null?(e.paymentKind==='cod'?'COD · ':e.paymentKind==='outside'?'Phí ngoài · ':'')+amount(e.amount):'',
  e.count!=null?'Số lượng '+e.count:''].filter(Boolean).join(' · ')
 function render(drivers,now,data){
  return `<section class="card pad stack" id="op-log">
   <div class="between wrap"><div><h2>Nhật ký điều phối</h2><p class="small">500 thay đổi gần nhất từ phiên bản 9 · Giờ Việt Nam</p></div><div class="wrap">
    <button class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>
    <button class="btn sm" id="op-export">${icon('download',16)} Xuất CSV</button>
    <button class="btn sm soft" id="op-archives">${icon('archive',16)} Bản đối chiếu</button></div>
   </div>
   <div class="op-fields">
    ${field('Ngày',`<input type="date" id="op-day" max="${date(now)}">`)}
    ${field('Người thực hiện',`<select id="op-role"><option value="">Tất cả</option>${Object.entries(role).map(([id,name])=>`<option value="${id}">${name}</option>`).join('')}</select>`)}
    ${field('Tìm theo tên, mã đơn hoặc thao tác',`<input type="search" id="op-query" placeholder="Nhập từ khóa…">`)}
   </div>
   <div class="between"><b id="op-count"></b><button id="op-reset" class="link">Xóa bộ lọc</button></div>
   <div id="op-rows"></div>
   <button class="btn" id="op-more" hidden>Xem thêm</button>
  </section>`
 }
 function init(drivers,now,write,data,request){
  const root=$('#op-log')
  if(!root)return
  let list=[],limit=40
  const el=id=>root.querySelector('#op-'+id)
  const cells=e=>[stamp(e.at),role[e.by]||'Văn phòng',e.actor,titles[e.action]||'Cập nhật',note(e)]
  function draw(){
   const q=cleanSearch(el('query').value.trim())
   list=(data.audit||[]).filter(e=>(!el('day').value||date(e.at)===el('day').value)&&(!el('role').value||e.by===el('role').value)&&cleanSearch(cells(e).join(' ')).includes(q))
   el('count').textContent=list.length+' thao tác'
   el('rows').innerHTML=list.slice(0,limit).map(e=>{
    const [at,who,name,title,detail]=cells(e)
    return `<div class="ops-row"><span>${esc(at)}</span><span><strong>${esc(name)}</strong><small>${esc(who)}</small></span><span><b>${esc(title)}</b><small>${esc(detail)}</small></span></div>`
   }).join('')||empty('Chưa có thay đổi phù hợp.','','','notebook-tabs')
   el('more').hidden=list.length<=limit
   el('export').disabled=!list.length
  }
  el('more').onclick=()=>{limit+=40;draw()}
  for(const key of ['day','role','query'])el(key).oninput=()=>{limit=40;draw()}
  el('reset').onclick=()=>{for(const k of ['day','role','query'])el(k).value='';limit=40;draw()}
  el('export').onclick=()=>{
   const rows=[['Thời gian','Vai trò','Người thực hiện','Thao tác','Chi tiết'],...list.map(cells)]
   giveBlob(new Blob(['\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}),'Ryo-nhat-ky-'+date(now)+'.csv')
  }
  async function archives(body,button){
   if(button.disabled)return
   button.disabled=true
   try{
    const info=await request(body)
    if(!root.isConnected||!button.isConnected||button.closest('dialog')&&!$('#modal').open)return
    if(body.action==='archiveDownload'){
      if(info.archiveCopy?.format!=='ryo-ledger-report-1')throw Error('Không tải được bản đối chiếu.')
      giveBlob(new Blob([JSON.stringify(info.archiveCopy,null,2)],{type:'application/json'}),'Ryo-doi-chieu-'+local(info.archiveCopy.at).replace(':','')+'.json')
      return
    }
    const items=info.archives||[]
    modal('Bản đối chiếu điều phối',`<p>Mỗi ngày có thay đổi, máy chủ lưu bản đối chiếu và cập nhật khi phát sinh thao tác mới cách lần lưu trước ít nhất 15 phút. Giữ tối đa 7 bản theo ngày, luân phiên mỗi tuần, và một bản lưu tay.</p>
     ${line('Bản JSON có tên nhân sự và số tiền, không có mã đăng nhập hay ghi chú giao hàng. Giữ tệp riêng để kiểm tra sổ. Tệp không ghi đè giao dịch trên máy chủ.')}
     <div>${items.map((s,i)=>`<div class="between ops-saved"><div><strong>${stamp(s.at)}${s.slot==='manual'?' · Lưu tay':''}</strong><small>${s.drivers} shipper · ${s.orders} đơn Ryo · ${s.trips} chuyến ngoài</small></div>
       <button class="btn sm" data-archive="${i}">${icon('download',16)} JSON</button></div>`).join('')||'<p class="small">Chưa có bản đối chiếu.</p>'}</div>
      <div class="wrap end">${op('close','Đóng')}<button id="op-save" class="btn primary" ${drivers.length?'':'disabled'}>${items.some(s=>s.slot==='manual')?'Cập nhật bản lưu tay':'Lưu bản đối chiếu'}</button></div>`)
    $('#op-save').onclick=e=>archives({action:'archiveSave'},e.currentTarget)
    for(const b of document.querySelectorAll('[data-archive]')){
     const {slot,at}=items[Number(b.dataset.archive)]
     b.onclick=()=>archives({action:'archiveDownload',slot,at},b)
    }
   }catch(e){if(root.isConnected)notify(e.message)}
   finally{button.disabled=false}
  }
  el('archives').onclick=()=>archives({action:'archiveList'},el('archives'))
  draw()
 }
 globalThis.ryoOps={watch,forget,bell,show,overview:cards,day:{render:(_,__,data)=>dayBoard(data),init:dayInit},history:{render,init}}
})()
