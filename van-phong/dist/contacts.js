'use strict'
// CRM entries are local. Only the explicit full file export contains contact data.
const ryoContacts=(()=>{
 const kinds=['Mới','Đang tư vấn','Khách quen','Đã xong']
 let query='',filter='all',size=40
 const records=()=>state.customers||[]
 const due=(r,now=local())=>r.kind!=='Đã xong'&&r.next&&r.next<=now
 const nextLabel=r=>r.next?dateLabel(r.next)+' · '+r.next.slice(11):'Chưa hẹn'
 const phoneKey=p=>p.replace(/[ .()-]/g,'').replace(/^\+84/,'0')
 function parse(raw){
  if(raw===undefined)return []
  if(!Array.isArray(raw)||raw.length>10000)throw Error('Danh bạ không hợp lệ.')
  return raw.map(r=>{
   if(!r||!kinds.includes(r.kind)||!['Facebook','Zalo','Điện thoại','Khác'].includes(r.channel)||
    !r.name||!['name','phone','note','next'].every(k=>typeof r[k]==='string')||
    r.name.length>60||r.phone.length>24||r.note.length>500||r.next&&(!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(r.next)||!validDay(r.next.slice(0,10)))||
    r.phone&&!/^\d{8,15}$/.test(phoneKey(r.phone)))throw Error('Kiểm tra tên, số liên hệ và lịch hẹn.')
   return {id:uid(),name:r.name,channel:r.channel,kind:r.kind,phone:r.phone,note:r.note,next:r.next,updated:Number.isSafeInteger(r.updated)?r.updated:0}
  })
 }
 function editor(r,thread){
  const item=r||{name:thread&&!thread.demo?thread.name:'',phone:'',kind:'Mới',channel:thread&&!thread.demo?thread.channel:'Điện thoại',note:'',next:''}
  modal(r?'Chỉnh sửa khách hàng':'Thêm khách hàng',`<div class="fields">
   ${field('Tên gợi nhớ',textInput('ct-name',item.name,'Tên hoặc tên cửa hàng',60))}
   ${field('Điện thoại nếu cần',`<input type="tel" maxlength="24" id="ct-phone" value="${esc(item.phone)}" autocomplete="off">`)}
   ${field('Kênh liên hệ',select('ct-channel',['Facebook','Zalo','Điện thoại','Khác'],item.channel))}
   ${field('Trạng thái',select('ct-kind',kinds,item.kind))}
   </div>
   ${field('Hẹn chăm sóc · giờ Việt Nam',`<input id="ct-next" type="datetime-local" value="${esc(item.next)}">`)}
   ${field('Ghi chú nội bộ',ta('ct-note',item.note,'Nhu cầu của khách hoặc việc cần kiểm tra',3,500))}
   ${line('Chỉ lưu thông tin cần thiết đã được khách đồng ý. Không nhập địa chỉ nhà, mật khẩu hay mã xác minh. Đã xong sẽ xóa lịch hẹn.')}
   <div class="wrap end">${r?op('ct:delete:'+r.id,'Xóa','trash','link red'):''}${op('close','Hủy')}${op('ct:save:'+(r?.id||''),'Lưu khách hàng','check','btn primary')}</div>`)
 }
 function pending(){return records().filter(r=>due(r)).sort((a,b)=>a.next.localeCompare(b.next))}
 function list(){
  const hits=records().filter(r=>(filter==='all'||(filter==='due'?due(r):r.kind===filter))&&cleanSearch([r.name,r.phone,phoneKey(r.phone),r.note,r.channel].join(' ')).includes(cleanSearch(query.trim())))
  .sort((a,b)=>(a.next||'z').localeCompare(b.next||'z')||b.updated-a.updated)
  return hits.slice(0,size).map(r=>`<article class="ct-card card pad stack">
   <div class="between"><div class="grow"><h3>${esc(r.name)}</h3><small>${esc(r.channel)}${r.phone?' · '+esc(r.phone):''}</small></div>${ib('ct:edit:'+r.id,'pen-line','Sửa khách hàng')}</div>
   <div class="wrap">${pill(r.kind,r.kind==='Đã xong'?'green':'blue')}${r.next?pill((due(r)?'Đến hạn · ':'')+nextLabel(r),due(r)?'orange':''):''}</div>
   ${r.note?`<p class="pre">${esc(r.note)}</p>`:''}
   <div class="wrap">${op('ct:edit:'+r.id,'Cập nhật','calendar-clock','btn sm soft')}${r.phone?ib('ct:copy:'+r.id,'copy','Chép số điện thoại'):''}${r.kind==='Đã xong'?'':op('ct:done:'+r.id,'Đã xong','check','btn sm')}</div>
  </article>`).join('')+(hits.length>size?op('ct:more','Xem thêm','chevron-down'):hits.length?'':empty(records().length?'Không có khách phù hợp.':'Lưu khách quen và đặt lịch nhắc chăm sóc tại đây.','ct:new','Thêm khách hàng','contact-round'))
 }
 function draw(){
  const el=$('#ct-list')
  if(el)el.innerHTML=list()
 }
 function page(){
  const count=pending().length
  return `<section class="stack">
   <div class="card pad stack">
    <div class="between wrap"><h2>Danh bạ · ${records().length} khách</h2>${op('ct:new','Thêm khách','plus','btn primary')}</div>
    <div class="wrap ct-search"><input type="search" id="ct-search" aria-label="Tìm khách" value="${esc(query)}" placeholder="Tìm tên, số liên hệ hoặc ghi chú">${op('qr:open','Mẫu trả lời','message-circle-more','btn')}</div>
    <div class="wrap gap6">${['all','due',...kinds].map((k,i)=>op('ct:tab:'+i,i===0?'Tất cả':i===1?'Đến hạn ('+count+')':k,'',filter===k?'chip active':'chip')).join('')}</div>
    <p class="small">Danh bạ chỉ lưu trong trình duyệt này và tệp sao lưu đầy đủ bạn chủ động tải. Lịch chỉ nhắc trong văn phòng, không tự nhắn khách.</p>
   </div><div id="ct-list">${list()}</div></section>`
 }
 async function action(s){
  const [,cmd,id]=s.split(':'),r=records().find(r=>r.id===id)
  if(cmd==='tab'){filter=['all','due',...kinds][Number(id)]||'all';size=40;return render()}
  if(cmd==='more'){size+=40;return draw()}
  if(cmd==='due'){query='';filter='due';return go('customers')}
  if(cmd==='new')return editor()
  if(cmd==='thread')return editor(null,currentThread())
  if(id&&!r)throw Error('Hãy mở lại danh bạ.')
  if(cmd==='edit')return editor(r)
  if(cmd==='copy')return clipboard(r.phone)
  if(cmd==='delete')return confirmAction('Xóa khách hàng?',r.name+' sẽ bị xóa khỏi danh bạ trên máy.','ct:remove:'+id,'Xóa',true)
  if(cmd==='done')return confirmAction('Đã chăm sóc khách?',r.name+' sẽ chuyển sang Đã xong và xóa lịch hẹn.','ct:finish:'+id,'Đã xong')
  const old=records()
  let next=old.filter(x=>x.id!==id)
  if(cmd==='save'){
    const value=k=>$('#ct-'+k).value.trim()
    const [v]=parse([{name:value('name'),phone:value('phone'),channel:value('channel'),kind:value('kind'),note:value('note'),next:value('kind')==='Đã xong'?'':value('next'),updated:Date.now()}])
    if(next.length>=10000)throw Error('Danh bạ đã đầy.')
    if(v.phone&&next.some(x=>phoneKey(x.phone)===phoneKey(v.phone)))throw Error('Số liên hệ này đã có trong danh bạ.')
    if(r)v.id=r.id
    next.unshift(v)
  }else if(cmd==='finish')next.unshift({...r,kind:'Đã xong',next:'',updated:Date.now()})
  else if(cmd!=='remove')return
  state.customers=next
  if(!await persist()){state.customers=old;throw Error('Không lưu được danh bạ. Dữ liệu cũ vẫn được giữ.')}
  if(cmd==='save'){filter='all';query=''}
  render();notify('Đã cập nhật danh bạ trên máy.')
 }
 return {page,action,parse,pending,search(s){query=s;size=40;draw()},reset(){query='';filter='all';size=40}}
})()
