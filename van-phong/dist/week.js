'use strict'

// Make only review drafts. No API calls or changes to existing calendar items.
;(() => {
 const channels={Facebook:'Facebook',Zalo:'Zalo',Story:'Story',Ryo:'Thông báo Ryo'}
 const networks=['Facebook','Zalo']
 const names=network=>[...new Set(state.accounts.filter(a=>a.channel===network).map(a=>a.name))]
 const dateAt=(start,i)=>new Date(Date.parse(start)+i*86400000).toISOString().slice(0,10)
 const dayName=d=>['Chủ nhật','Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy'][new Date(d).getUTCDay()]
 const checked=selector=>Array.from(document.querySelectorAll('#wkForm '+selector+':checked'),el=>el.value)
 const key=s=>String(s||'').normalize('NFC').trim().toLowerCase()
 let batch=null,saving=false

 function accountChoices(network,selected){
  const list=names(network)
  if(!list.length)return ''
  return `<fieldset class="wk-group" data-wk-group="${network}"><legend>${network==='Facebook'?'Fanpage cho bài viết và Story':'Tài khoản Zalo'}</legend>
  <div class="wrap gap6">${list.map(name=>`<label class="wk-choice"><input type="checkbox" data-wk-network="${network}" value="${esc(name)}" ${selected.includes(name)?'checked':''}><span>${esc(name)}</span></label>`).join('')}</div></fieldset>`
 }

 function configure(config){
  const accounts=networks.map(network=>accountChoices(network,config.accounts[network])).join('')
  modal('Lập lịch 7 ngày',`<div class="wk stack" id="wkForm">
   <div class="wk-settings">
    ${field('Bắt đầu từ',`<input id="wkStart" type="date" min="${day()}" max="9999-12-31" value="${config.start}">`)}
    ${field('Thời gian',`<select id="wkDays">${Array.from({length:7},(_,i)=>`<option value="${i+1}" ${i+1===config.days?'selected':''}>${i+1} ngày</option>`).join('')}</select>`)}
    ${field('Chủ đề',`<select id="wkTheme">${Object.entries(planThemes).map(([k,title])=>`<option value="${k}" ${k===config.theme?'selected':''}>${esc(title)}</option>`).join('')}</select>`)}
   </div>
   <fieldset class="wk-group"><legend>Kênh đăng</legend><div class="wk-channels">
    ${Object.entries(channels).map(([k,title])=>`<label class="wk-choice"><input type="checkbox" data-wk-channel="${k}" value="${k}" ${config.channels.includes(k)?'checked':''}>${net(k)}<span>${title}</span></label>`).join('')}
   </div></fieldset>
   ${accounts}
   <p class="small">${accounts?'Mỗi tài khoản được chọn có một bản nháp riêng. Bỏ chọn hết tài khoản của một kênh để tạo bản nháp chưa gán.':'Bạn có thể tạo bản nháp chưa gán tài khoản. Thêm tên Fanpage hoặc tài khoản Zalo trong Cài đặt để lập lịch riêng cho từng nơi.'}</p>
   ${line('Lập lịch bằng mẫu có sẵn theo giờ Việt Nam. Bạn sẽ xem và chọn từng mục trước khi lưu. Ứng dụng không tự đăng hoặc gửi tin.','calendar-days')}
   ${planTemp?.custom?`<p class="wk-warn">Ngày ${esc(niceDay(planTemp.date))} có chỉnh sửa chưa lưu nên sẽ được bỏ qua. Bạn có thể lưu riêng trong Nội dung mỗi ngày.</p>`:''}
   <div class="wrap end">${op('close','Hủy')}${op('wk:preview','Xem trước','arrow-right','btn primary')}</div>
  </div>`,true)
  const refresh=()=>{
   const active=checked('[data-wk-channel]').map(networkKind)
   for(const el of document.querySelectorAll('#wkForm [data-wk-group]'))el.hidden=!active.includes(el.dataset.wkGroup)
  }
  $('#wkForm').onchange=refresh
  refresh()
 }

 function openWeekPlan(){
  if(saving)return
  batch=null
  configure({start:route==='daily'&&validDay(planDate)&&planDate>=day()?planDate:day(1),days:7,theme:route==='daily'?planTheme:'auto',
   channels:Object.keys(channels),accounts:Object.fromEntries(networks.map(k=>[k,[defaultChannel(k)]]))})
 }

 function readConfig(){
  const start=$('#wkStart').value,days=Number($('#wkDays').value),theme=$('#wkTheme').value
  const selected=checked('[data-wk-channel]').filter(k=>Object.hasOwn(channels,k))
  if(!validDay(start)||start<day())throw Error('Chọn ngày bắt đầu từ hôm nay trở đi.')
  if(!Number.isInteger(days)||days<1||days>7||!validDay(dateAt(start,days-1)))throw Error('Chọn từ 1 đến 7 ngày trong khoảng ngày hợp lệ.')
  if(!Object.hasOwn(planThemes,theme)||!selected.length)throw Error('Chọn chủ đề và ít nhất một kênh.')
  const accounts=Object.fromEntries(networks.map(k=>[k,checked('[data-wk-network="'+k+'"]')]))
  return {start,days,theme,channels:selected,accounts}
 }

 // An unassigned draft may be intended for any account on that channel.
 function conflict(a,b){
  if(a.channel!==b.channel||(a.account&&b.account&&key(a.account)!==key(b.account)))return false
  return slotClash(a,b)||(key(a.title)===key(b.title)&&key(a.text)===key(b.text))
 }
 function existing(date){
  return state.posts.filter(p=>!p.demo&&p.at?.startsWith(date+'T'))
 }
 function prepare(config){
  const now=local(),rows=[],dates=[]
  for(let i=0;i<config.days;i++){
   const date=dateAt(config.start,i)
   const d={date,past:0,duplicates:0,custom:planTemp?.custom&&planTemp.date===date,rows:[]}
   dates.push(d)
   if(d.custom)continue
   const used=existing(date)
   const ideas=buildPlan(ryoPlan({date,profile:state.profile,theme:config.theme,variant:0}))
   for(const idea of ideas){
    if(!config.channels.includes(idea.channel))continue
    const targets=config.accounts[networkKind(idea.channel)]
    for(const account of targets?.length?targets:['']){
     const post={...idea,id:uid(),group:date,at:date+'T'+dayLabel(idea),account,state:'review'}
     if(post.at<=now){d.past++;continue}
     if(used.some(p=>conflict(p,post))){d.duplicates++;continue}
     used.push(post)
     d.rows.push(rows.length)
     rows.push(post)
    }
   }
  }
  return {config,rows,dates}
 }

 function skipLabel(d){
  if(d.custom)return 'Có chỉnh sửa chưa lưu, giữ nguyên ngày này.'
  return [d.duplicates?d.duplicates+' mục trùng':'',d.past?d.past+' giờ đã qua':''].filter(Boolean).join(' · ')
 }
 function rowHtml(i){
  const p=batch.rows[i]
  return `<div class="wk-row">
   <label class="wk-pick"><input type="checkbox" data-wk-row="${i}" checked aria-label="Chọn ${dayLabel(p)} · ${esc(channelTitle(p))} · ${esc(p.title)}"><b>${dayLabel(p)}</b></label>
   <details class="wk-copy"><summary><span class="row">${net(p.channel)}<span>${esc(channelTitle(p))}</span></span><strong>${esc(p.title)}</strong></summary><p class="pre">${esc(p.text)}</p></details>
  </div>`
 }
 function dateHtml(d,open){
  const skip=skipLabel(d)
  const heading=`<strong>${dayName(d.date)} · ${niceDay(d.date)}</strong>`
  if(!d.rows.length)return `<div class="wk-day wk-none">${heading}<small>${skip}</small></div>`
  return `<details class="wk-day" data-wk-date="${d.date}" ${open?'open':''}>
    <summary>${heading}<span class="wk-total"></span></summary>
    <div class="wk-actions wrap"><span class="small">${skip?'Đã bỏ qua '+skip:'Chọn tiêu đề để đọc nội dung.'}</span>
    ${op('wk:toggle:'+d.date,'Bỏ chọn ngày','','link')}</div>
    ${d.rows.map(rowHtml).join('')}
   </details>`
 }
 function selection(){
  return [...document.querySelectorAll('#wkPreview [data-wk-row]:checked')].map(el=>batch.rows[Number(el.dataset.wkRow)])
 }
 function updateCounts(){
  const chosen=selection(),days=new Set(chosen.map(p=>p.group))
  for(const d of batch.dates){
   if(!d.rows.length)continue
   const el=$('[data-wk-date="'+d.date+'"]')
   const count=chosen.filter(p=>p.group===d.date).length
   el.querySelector('.wk-total').textContent=count+' / '+d.rows.length+' mục'
   el.querySelector('button').textContent=count?'Bỏ chọn ngày':'Chọn cả ngày'
  }
  $('#wkCount').textContent=chosen.length+' mục · '+days.size+' ngày'
  $('[data-act="wk:save"]').disabled=!chosen.length
  return chosen.length>0
 }
 function preview(){
  batch=prepare(readConfig())
  const first=batch.dates.find(d=>d.rows.length)
  const omitted=batch.dates.reduce((n,d)=>n+d.past+d.duplicates,0)
  modal('Xem trước lịch nội dung',`<div class="wk stack" id="wkPreview">
   <div class="wk-overview"><div class="between wrap"><strong>${batch.rows.length} mục có thể thêm</strong>${pill('Chờ duyệt','orange')}</div>
   <p>${first?'Chọn từng ngày và bỏ dấu chọn ở những mục chưa cần.':'Hãy đổi ngày hoặc chọn thêm kênh.'}${omitted?' Đã bỏ qua '+omitted+' mục trùng hoặc quá giờ.':''} Lịch cũ được giữ nguyên.</p></div>
   <div class="wk-days">${batch.dates.map(d=>dateHtml(d,d===first)).join('')}</div>
   <div class="wk-footer">
    <div class="between wrap"><div aria-live="polite"><strong id="wkCount"></strong><small>Chỉ lưu nội bộ</small></div>
    <div class="wrap">${op('wk:back','Quay lại')}${op('wk:save','Lưu chờ duyệt','save','btn primary')}</div></div>
   </div>
  </div>`,true)
  $('#wkPreview').onchange=updateCounts
  updateCounts()
 }

 async function save(){
  if(saving||!batch||!$('#wkPreview')||!updateCounts())return
  const chosen=selection(),stamp=Date.now(),now=local(stamp)
  const dates=[...new Set(chosen.map(p=>p.group))]
  for(const d of dates){
   const used=existing(d),rows=chosen.filter(p=>p.group===d)
   if((planTemp?.custom&&planTemp.date===d)||rows.some(p=>p.at<=now||used.some(old=>conflict(old,p)))){
    throw Error('Lịch đã thay đổi hoặc có giờ vừa qua. Quay lại và xem trước lần nữa.')
   }
  }
  const additions=chosen.map(p=>({...p,updated:stamp}))
  const posts=[...additions,...state.posts]
  const bytes=data=>new Blob([JSON.stringify(data)]).size
  if(bytes({format:'ryo-1',...state,posts})>120*1024*1024)throw Error('Bản sao lưu sẽ vượt 120 MB. Hãy giảm số ảnh trong kho trước khi lập thêm lịch.')
  const cloud=backupOffice()
  const localOnly=bytes({data:{...cloud,posts:[...additions,...cloud.posts]},revision:getRev()})>18*1024*1024
  const prev=state.posts
  saving=true
  state.posts=posts
  try{
   if(!await persist())throw Error('Chưa thể lưu. Lịch cũ vẫn được giữ nguyên. Kiểm tra dung lượng của trình duyệt rồi thử lại.')
  }catch(error){
   state.posts=prev
   throw error
  }finally{saving=false}
  if(planTemp&&!planTemp.custom&&dates.includes(planTemp.date))planTemp=null
  batch=null
  render()
  modal('Đã lưu lịch nội bộ',`<div class="wk stack">
   <div class="wk-overview"><strong>${chosen.length} mục chờ duyệt · ${dates.length} ngày</strong>
   <p>${Object.keys(channels).map(c=>[c,chosen.filter(p=>p.channel===c).length]).filter(([,n])=>n).map(([c,n])=>channels[c]+' '+n).join(' · ')}</p></div>
   <p>Bạn có thể sửa và duyệt từng ngày trong Nội dung mỗi ngày. Chưa có bài nào được đăng hoặc thông báo nào được gửi.</p>
   ${localOnly?line('Dữ liệu vượt giới hạn đồng bộ 18 MB. Hãy tải bản sao về máy trong Cài đặt.'):''}
   <div class="wrap end">${op('close','Đóng')}${op('wk:calendar','Xem lịch','calendar-days','btn primary')}</div>
  </div>`)
 }

 async function weekAction(action){
  const [,cmd,date]=action.split(':')
  if(saving)return
  if(cmd==='open')return openWeekPlan()
  if(cmd==='preview'&&$('#wkForm'))return preview()
  if(cmd==='back'&&batch)return configure(batch.config)
  if(cmd==='save')return save()
  if(cmd==='toggle'&&batch&&validDay(date)){
   const group=$('[data-wk-date="'+date+'"]')
   if(!group)return
   const select=!group.querySelector('[data-wk-row]:checked')
   for(const el of group.querySelectorAll('[data-wk-row]'))el.checked=select
   return updateCounts()
  }
  if(cmd==='calendar'){calDay='';calChannel='';go('calendar')}
 }
 Object.assign(globalThis,{openWeekPlan,weekAction})
})()
