'use strict'
// All scheduling checks compare the stored Vietnamese wall-clock value.
function slotClash(p,other){
 if(!p.at||p.at!==other.at||p.demo||other.demo||p.channel!==other.channel||p.id&&p.id===other.id)return false
 const key=s=>String(s||'').trim().normalize('NFC').toLocaleLowerCase('vi-VN')
 const a=key(p.account),b=key(other.account)
 return !a||!b||a===b
}
function checkSlot(p,extra=[]){
 if(state.posts.some(x=>slotClash(p,x))||extra.some(x=>slotClash(p,x))){
  throw Error('Trùng lịch '+channelTitle(p)+' lúc '+p.at.slice(11)+' ngày '+niceDay(p.at.slice(0,10))+'. Hãy đổi giờ hoặc chọn tài khoản khác cho mỗi bài.')
 }
}
function ensureCurrentPost(d){
 const old=state.posts.find(p=>p.id===d.id)
 if(!old)return
 if(['done','scheduled'].includes(old.state)||old.state!==d.state||old.updated!==d.updated)
  throw Error('Bài đã thay đổi trong lịch. Hãy sao chép phần vừa sửa rồi mở lại bài từ Kho nội dung.')
}

let wdSection='all',wdFilter='',wdLimit=20
function resetWorkday(){wdSection='all';wdFilter='';wdLimit=20}
const workdayKinds={
 due:['Đến giờ','bell-ring','orange'],inbox:['Chờ trả lời','message-circle-more','purple'],
 review:['Chờ duyệt','file-check','blue'],later:['Sắp tới','calendar-clock','green']
}
function workdayData(now=local()){
 const date=now.slice(0,10),rows=[],done=[],scheduled=[]
 const posts=state.posts.filter(p=>!p.demo)
 for(const p of posts){
  const dt=p.at?.slice(0,10)
  if(p.state==='done'){if(dt===date)done.push(p);continue}
  if(p.state==='scheduled'){if(dt===date)scheduled.push(p);continue}
  if(p.state==='draft')continue
  const kind=p.state==='review'?'review':!p.at?'review':p.at<=now?'due':dt===date?'later':''
  if(kind)rows.push({kind,p})
 }
 for(const p of threads())if(!p.demo&&!p.done)rows.push({kind:'inbox',p})
 const keys=Object.keys(workdayKinds)
 rows.sort((a,b)=>keys.indexOf(a.kind)-keys.indexOf(b.kind)||(a.kind==='inbox'?a.p.at-b.p.at:(a.p.at||'9999').localeCompare(b.p.at||'9999')))
 const count=kind=>rows.filter(row=>row.kind===kind).length
 return {date,now,rows,done,scheduled,count}
}
function workdayBanner(){
 const w=workdayData()
 const items=Object.entries(workdayKinds).filter(([k])=>w.count(k)).map(([k,[name]])=>w.count(k)+' '+name.toLocaleLowerCase('vi-VN'))
 return '<div class="card wd-banner"><button class="row grow" data-act="go:today"><span class="badge-icon green">'+icon('list-todo')+'</span><span class="grow"><strong>Việc hôm nay</strong><small>'+esc(items.join(' · ')||'Mở danh sách việc và chuẩn bị lịch cho cả tuần')+'</small></span>'+icon('chevron-right',17)+'</button>'+op('wk:open','Lập lịch 7 ngày','calendar-range','btn soft')+'</div>'
}

function workdayRow(row,w){
 const {kind,p}=row, message=kind==='inbox'
 const date=message?local(p.at):p.at
 const label=kind==='due'&&date<w.now?'Quá giờ':workdayKinds[kind][0]
 const clock=date?(date.slice(0,10)===w.date?'Hôm nay':dateLabel(date))+' · '+date.slice(11):'Chưa hẹn'
 const action=message?'thread:'+p.id:'post:'+p.id
 const title=message?p.name:p.title
 const info=message?p.question:p.text
 return `<article class="wd-item">
  <button class="wd-detail" data-act="${esc(action)}">
   <span class="wd-byline">${net(p.channel)}<span class="truncate">${esc(channelTitle(p))}</span><time>${esc(clock)}</time></span>
   <strong>${esc(title)}</strong><span class="wd-snippet">${esc(info)}</span>
  </button>
  <div class="wd-rowend">${pill(label,workdayKinds[kind][2])}<div class="row gap6">
   ${message?'':ib('wd:time:'+p.id,'calendar-clock','Đổi giờ cho '+esc(title))}
   ${op(action,message?'Trả lời':kind==='review'?'Xem và duyệt':'Mở bài','arrow-right','btn sm soft')}
  </div></div>
 </article>`
}
function workdayList(w){
 const allowed=w.rows.filter(row=>(wdSection==='all'||row.kind===wdSection)&&matchChannel(row.p,wdFilter))
 const heading=wdSection==='all'?'Việc cần xử lý':workdayKinds[wdSection][0]
 const names=new Set(w.rows.map(row=>row.p).filter(p=>p.account).map(channelTitle))
 const choices=[...new Set([...socialChannels,...names,...(wdFilter?[wdFilter]:[])])]
 return `<section class="card wd-list">
  <div class="wd-listtop"><div class="row"><h2>${heading}</h2><span class="count">${allowed.length}</span></div>
   <select aria-label="Lọc việc theo kênh hoặc tài khoản" id="wd-filter"><option value="">Tất cả kênh</option>${choices.map(k=>`<option value="${esc(k)}" ${k===wdFilter?'selected':''}>${esc(k)}</option>`).join('')}</select>
  </div>
  <div class="wd-sub"><span>${wdSection==='review'?'Bao gồm cả bài đã lên kế hoạch cho các ngày tới.':'Ưu tiên lịch đến hạn và câu hỏi cũ nhất.'}</span>${wdSection!=='all'||wdFilter?op('wd:all','Xem tất cả','','link'):''}</div>
  ${allowed.slice(0,wdLimit).map(row=>workdayRow(row,w)).join('')||
    (wdFilter||wdSection!=='all'?empty('Không có việc nào trong mục này.','wd:all','Xem tất cả','circle-check'):empty('Bạn đã xử lý hết các việc đang chờ.','wk:open','Chuẩn bị lịch cho tuần tới','check-check'))}
  ${allowed.length>wdLimit?op('wd:more','Xem thêm '+Math.min(20,allowed.length-wdLimit)+' việc','chevron-down','btn wd-more'):''}
 </section>`
}
function workdayPage(){
 const w=workdayData()
 const groups=Object.entries(workdayKinds)
 const next=state.posts.filter(p=>!p.demo&&p.state==='remind'&&p.at>w.now).sort(order)[0]
 const handled=threads().filter(t=>!t.demo&&t.done&&local(t.at).startsWith(w.date)).length
 return `<div class="wd-wrap stack">
  <div class="wd-top">
   <div><h2>${niceDay(w.date)} <span class="muted">· ${w.now.slice(11)}</span></h2><p class="small">Giờ Việt Nam · ${esc(fullName())}</p></div>
   <div class="wrap">${op('manualQ','Nhập tin','message-circle-more')}${op('wk:open','Lập lịch 7 ngày','calendar-range','btn primary')}</div>
  </div>
  <div class="wd-metrics">${groups.map(([k,[title,glyph,tone]])=>`<button type="button" data-act="wd:pick:${k}" aria-pressed="${wdSection===k}" class="card wd-metric">
   <span class="badge-icon ${tone}">${icon(glyph,22)}</span><span><strong>${w.count(k)}</strong><small>${title}</small></span>
  </button>`).join('')}</div>
  <div class="wd-grid">${workdayList(w)}
   <aside class="stack">
    ${ryoContacts.pending().length?op('ct:due',ryoContacts.pending().length+' khách đến hẹn chăm sóc','contact-round','btn soft'):''}
    <section class="card pad stack wd-side">
     <h2>Lịch nhắc tiếp theo</h2>
     ${next?`<button class="wd-next" data-act="post:${next.id}"><span class="row">${icon('clock',16)}${dateLabel(next.at)} · ${dayLabel(next)}</span>
       <strong>${esc(next.title)}</strong><small>${esc(channelTitle(next))}</small></button>`:'<p class="muted">Chưa có lịch nhắc sắp tới. Hãy duyệt nội dung để tạo lịch.</p>'}
     ${op('wd:calendar','Xem lịch hôm nay','calendar-days','btn')}
     ${op('go:daily','Xem và duyệt theo ngày','calendar-check','link')}
    </section>
    <section class="card pad stack wd-side">
     <h2>Tiến độ hôm nay</h2>
     <div class="between"><span>Bài và thông báo đã làm</span><strong>${w.done.length}</strong></div>
     <div class="between"><span>Tin nhận hôm nay đã xử lý</span><strong>${handled}</strong></div>
     ${w.scheduled.length?`<div class="between"><span>Đã hẹn trên Facebook</span><strong>${w.scheduled.length}</strong></div>`:''}
     ${op('wd:summary','Xem tổng kết','file-text','btn soft')}
    </section>
    <section class="card pad stack wd-side">
     <h2>Công cụ</h2>
     ${op('qr:open','Kho trả lời nhanh','message-square-text','link')}
     ${op('go:push','Soạn thông báo Ryo','bell','link')}
     ${op('go:fleet','Điều hành shipper','map-pin','link')}
     ${op('go:shifts','Duyệt ca','calendar-clock','link')}
     ${op('go:receipts','Kiểm tra tiền đã nộp','file-check','link')}
     ${op('go:cashbook','Thu chi và tổng kết','panels-top-left','link')}
     ${op('go:channels','Chuẩn bị kênh','plug','link')}
    </section>
   </aside>
  </div>
  <p class="small">Chỉ tính nội dung đã lưu và hội thoại thật có trong văn phòng. Nhắc khi mở trang. Bạn tự đăng bài và gửi tin trên từng kênh.</p>
 </div>`
}
function refreshWorkday(){
 if(route!=='today'||$('#modal').open||document.hidden)return
 const active=document.activeElement
 if(active?.closest('#content')&&active.tagName!=='BUTTON')return
 const key=active?.dataset?.act
 $('#content .wd-wrap')?.replaceWith((()=>{const t=document.createElement('template');t.innerHTML=workdayPage();return t.content})())
 if(key)Array.from(document.querySelectorAll('#content button[data-act]')).find(b=>b.dataset.act===key)?.focus({preventScroll:true})
}
function filterWorkday(value){
 wdFilter=value;wdLimit=20
 const list=$('.wd-list')
 if(list)list.outerHTML=workdayList(workdayData())
 $('#wd-filter')?.focus({preventScroll:true})
}
function dailyBrief(){
 const w=workdayData(),msgs=threads().filter(t=>!t.demo&&local(t.at).startsWith(w.date))
 const calendar=state.posts.filter(p=>!p.demo&&p.at?.startsWith(w.date)&&p.state!=='draft')
 return [fullName()+' · '+niceDay(w.date)+' · '+w.now.slice(11),
  'Nội dung trong lịch hôm nay',
  ...socialChannels.map(c=>{
   const total=calendar.filter(p=>p.channel===c).length
   return total?c+' · Hoàn tất '+w.done.filter(p=>p.channel===c).length+'/'+total:''
  }).filter(Boolean),...(calendar.length?[]:['Chưa có nội dung trong lịch.']),
  'Tin nhận hôm nay · Đã xử lý '+msgs.filter(t=>t.done).length+'/'+msgs.length,
  'Việc đang chờ',
  'Lịch đến hạn chưa hoàn tất · '+w.count('due'),
  'Hội thoại cần trả lời · '+w.count('inbox'),
  'Bài chờ duyệt mọi ngày · '+w.count('review'),
  'Số liệu theo ghi nhận trong văn phòng.'].join('\n')
}
async function workdayAction(action){
 const [,cmd,id]=action.split(':')
 switch(cmd){
 case 'missing':{
  const rows=state.posts.filter(p=>!p.demo&&isEditable(p)&&needsChannel(p))
  return modal('Kiểm tra tên kênh','<div>'+rows.map(postRow).join('')+'</div>',true)
 }
 case 'pick':wdSection=wdSection===id?'all':id;wdLimit=20;render();break
 case 'all':resetWorkday();render();break
 case 'more':wdLimit+=20;render();break
 case 'calendar':calDay=day();calChannel='';return go('calendar')
 case 'summary':return modal('Tổng kết công việc',`<p class="pre wd-brief" id="wd-summary">${esc(dailyBrief())}</p><p class="small">Không kèm nội dung tin nhắn hay thông tin khách hàng.</p><div class="wrap end">${op('close','Đóng')}${op('wd:copy','Sao chép tổng kết','copy','btn primary')}</div>`)
 case 'copy':return clipboard($('#wd-summary').textContent)
 case 'time':
 case 'move':{
  const p=findPost(id)
  if(!p||p.demo||!['review','remind'].includes(p.state))throw Error('Lịch đã thay đổi. Vui lòng mở lại bài.')
  if(cmd==='time'){
   const at=p.at>local()?p.at:local(Date.now()+3600000)
   return modal('Đổi giờ nhắc',`<div><strong>${esc(p.title)}</strong><small>${esc(channelTitle(p))}</small></div>
    ${field('Ngày và giờ Việt Nam',`<input type="datetime-local" id="wd-at" min="${local()}" value="${at}">`)}
    ${line(p.state==='review'?'Bài vẫn chờ duyệt sau khi đổi giờ.':'Chỉ đổi lịch nhắc trong văn phòng. Bạn vẫn cần tự đăng hoặc gửi.')}
    <div class="wrap end">${op('close','Hủy')}${op('wd:move:'+p.id,'Lưu giờ mới','check','btn primary')}</div>`)
  }
  const at=$('#wd-at').value,date=at.slice(0,10)
  if(at<=local()||!validDay(date)||!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):[0-5]\d$/.test(at))throw Error('Chọn ngày và giờ trong tương lai.')
  if(planTemp?.custom&&planTemp.date===date&&p.group&&p.group!==date)throw Error('Hãy lưu bản đang chỉnh sửa của ngày này trước khi dời lịch.')
  checkSlot({...p,at})
  const old={...p}
  Object.assign(p,{at,group:p.group?date:'',updated:Date.now()})
  if(!await persist()){Object.assign(p,old);throw Error('Chưa thể lưu giờ mới. Lịch cũ được giữ nguyên.')}
  render();notify('Đã đổi giờ sang '+at.slice(11)+' ngày '+niceDay(date)+'.')
  break
 }
 }
}


function needsChannel(p){
 return p.channel!=='Ryo'&&(!p.account||!state.accounts.some(a=>a.channel===networkKind(p.channel)&&a.name===p.account))
}
function channelsPage(){
 const profile=state.profile
 const fb=state.accounts.filter(a=>a.channel==='Facebook'),zl=state.accounts.filter(a=>a.channel==='Zalo')
 const active=state.posts.filter(p=>!p.demo&&isEditable(p))
 const unassigned=active.filter(needsChannel)
 const data=[
  [!!(profile.name.trim()&&profile.area.trim()&&profile.hours.trim()&&profile.phone.trim()),'Thông tin chi nhánh',profile.hours+' · '+prettyPhone(profile.phone),'go:settings','Kiểm tra'],
  [!!(fb.length&&zl.length),'Tên kênh nội bộ',fb.length+' Fanpage · '+zl.length+' Zalo','acc:add','Thêm kênh'],
  [state.posts.some(p=>!p.demo&&p.at>=local()&&isEditable(p)),'Lịch nội dung',active.filter(p=>p.at>=local()).length+' mục từ bây giờ','wk:open','Lập lịch'],
  [!!state.replies.length,'Mẫu trả lời riêng',state.replies.length+' mẫu riêng và 8 mẫu có sẵn','qr:open','Xem mẫu']
 ]
 const providers=[
  ['Facebook','Fanpage Facebook',can('facebook')?'Đã cấu hình':'Đăng thủ công','Soạn bài và ảnh cho từng Fanpage. Chọn đúng Trang khi tự đăng.','Cần quyền của Meta cho từng Trang. Máy chủ nội dung hiện hỗ trợ một Fanpage kết nối trực tiếp.','go:compose','Soạn bài'],
  ['messages-square','Messenger',can('facebookMessages')?'Đã cấu hình':'Nhập tin thủ công','Nhập câu hỏi đã xóa thông tin riêng, chọn mẫu trả lời và kiểm tra trước khi gửi.','Cần quyền nhắn tin của Trang và máy chủ nhận tin từ Meta.','go:inbox','Hộp thư'],
  ['Zalo','Zalo cá nhân','Đăng thủ công','Chuẩn bị nội dung cho nhiều tên Zalo, tải ảnh rồi đăng hoặc gửi trên điện thoại.','Danh sách nội bộ không đọc được tin nhắn Zalo. Zalo Official Account cần tích hợp riêng.','go:daily','Chuẩn bị bài'],
  ['Ryo','Ứng dụng Ryo','Gửi thủ công','Soạn, xem trước và chép thông báo sang trang quản trị Ryo.','Cần phương thức tích hợp được bên nhượng quyền cho phép để tự gửi hoặc đồng bộ đơn.','go:push','Soạn thông báo'],
  ['sparkles','OpenAI',can('openai')?'Đã cấu hình':'Dùng mẫu có sẵn','Dùng mẫu tại chỗ hoặc chép yêu cầu sang ChatGPT Plus.','Muốn tự tạo qua API cần máy chủ riêng và ngân sách API. Phí này tính riêng với ChatGPT Plus.','go:assistant','Mở trợ lý']
 ]
 return `<div class="wd-wrap stack">
  <div class="wd-top"><div><h2>${esc(fullName())}</h2><p class="muted">Chuẩn bị nội dung trước khi cấp quyền cho từng nền tảng.</p></div>
   ${op('go:today','Việc hôm nay','list-todo','btn primary')}</div>
  <div class="wd-setup">
   <section class="card pad stack"><h2>Kiểm tra nội bộ</h2>
    ${data.map(([ok,name,hint,act,label])=>`<div class="wd-step">
      <span class="${ok?'wd-ok':'wd-neutral'}" role="img" aria-label="${ok?'Đã có dữ liệu':'Có thể bổ sung'}">${icon(ok?'circle-check':'circle-dot',19)}</span>
      <div><strong>${name}</strong><small>${esc(hint)}</small></div>${op(act,label,'','link')}
    </div>`).join('')}
    <p class="small">Các mục trên là gợi ý. Bạn có thể làm việc ngay cả khi chưa điền hết.</p>
   </section>
   <div class="stack">${accountsPanel()}
    ${unassigned.length?`<section class="card pad stack">
      ${head('Cần kiểm tra tên kênh',pill(unassigned.length+' mục','orange'))}
      <p class="small">Bài chưa có tên tài khoản hoặc tên đã bị gỡ. Mở bài và chọn Chỉnh sửa để gán lại.</p>
      <div>${unassigned.slice(0,3).map(postRow).join('')}</div>
      ${unassigned.length>3?op('wd:missing','Xem tất cả','list-todo','link'):''}
    </section>`:''}
   </div>
  </div>
  <div><h2>Cách làm việc theo kênh</h2><p class="small">Tên đã lưu chỉ dùng để sắp xếp công việc. Không nhập mật khẩu, mã OTP hoặc khóa API.</p></div>
  <section class="card wd-services">${providers.map(([glyph,name,statusText,now,next,act,label])=>`<article>
    <div class="wd-provider">
     <span class="wd-logo">${['Facebook','Zalo','Ryo'].includes(glyph)?net(glyph):icon(glyph,20)}</span>
     <div><strong>${name}</strong><small>${statusText}</small></div>
    </div>
    <div><p>${now}</p><details><summary>Khi cần kết nối</summary><p class="small">${next}</p></details></div>
    ${op(act,label,'arrow-right','btn sm')}
   </article>`).join('')}</section>
 </div>`
}
