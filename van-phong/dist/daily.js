
'use strict'
// Plans are generated on this device. Only selected drafts are committed to the calendar.
let planDate=day(1),planTheme='auto',planVariant=0,planTemp=null,planBusy=false
const planThemes={auto:'Gợi ý theo ngày',parcel:'Gửi hàng',shop:'Đơn của shop',food:'Đồ ăn, thức uống',hours:'Giờ giao hàng'}
const socialChannels=['Facebook','Zalo','Story','Ryo']
const planned=d=>state.posts.filter(p=>p.group===d&&!p.demo).sort((a,b)=>a.at.localeCompare(b.at))
const isPush=p=>p.channel==='Ryo'
const isEditable=p=>p&&!['scheduled','done'].includes(p.state)
const niceDay=d=>d.split('-').reverse().join('/')
const order=(a,b)=>a.at.localeCompare(b.at)
const validDay=d=>/^\d{4}-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d).toISOString().startsWith(d)
function buildPlan(rows){
 if(!Array.isArray(rows)||!rows.length||rows.length>16)throw Error('Hãy dán danh sách từ 1 đến 16 nội dung theo mẫu.')
 const occupied=new Set()
 return rows.map((r,index)=>{
  if(!r||!socialChannels.includes(r.channel)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)||!['title','text'].every(k=>typeof r[k]==='string'&&r[k].trim()))throw Error('Kiểm tra kênh, giờ, tiêu đề và nội dung ở mục '+(index+1)+'.')
  if(occupied.has(r.channel+r.time))throw Error('Hai mục cùng kênh đang trùng giờ. Hãy đổi giờ một mục.')
  occupied.add(r.channel+r.time)
  if(r.title.length>120||r.text.length>10000||r.channel==='Ryo'&&(r.title.length>85||r.text.length>250))throw Error('Hãy rút gọn nội dung mục '+(index+1)+'.')
  return {...emptyPost(),group:planDate,at:planDate+'T'+r.time,channel:r.channel,title:r.title.trim(),text:r.text.trim(),
   format:r.channel==='Story'?'story':'square',account:defaultChannel(r.channel),state:'review',
   photo:photos.includes(r.photo)?r.photo:'',theme:['mint','orange','night'][index%3],subtitle:typeof r.subtitle==='string'?r.subtitle.trim().slice(0,85):''}
 }).sort(order)
}
function getPlan(){
 const savedItems=planned(planDate)
 if(savedItems.length)return savedItems
 if(!planTemp||planTemp.date!==planDate){
  const rows=ryoPlan({date:planDate,profile:state.profile,theme:planTheme,variant:planVariant})
  planTemp={date:planDate,rows:buildPlan(rows),custom:false}
 }
 return planTemp.rows
}
const dailyRows=()=>getPlan().filter(p=>!p.skip)
const postOptions=p=>({title:p.title.slice(0,55),subtitle:p.subtitle||'',profile:state.profile,theme:p.theme||'mint',format:p.format||'square',photo:p.photo||''})
const dayLabel=p=>p.at.slice(11)
function planPage(){
 const plan=getPlan(),existing=planned(planDate).length>0
 const selected=plan.filter(p=>!p.skip),pending=plan.filter(p=>p.state==='review').length
 const available=plan.filter(p=>p.state==='draft').length
 const count=n=>selected.filter(p=>p.channel===n).length
 const summary=socialChannels.filter(c=>count(c)).map(c=>count(c)+' '+(c==='Ryo'?'thông báo Ryo':c)).join(' · ')
 const preview=planTemp?.custom?'Bản chỉnh sửa':'Mẫu có sẵn'
 return `<section class="stack dp">
  <section class="card pad stack dp-header">
  <div class="between"><div class="row"><span class="badge-icon green">${icon('calendar-check',23)}</span><div><h2>${dateLabel(planDate)}${planDate===day(1)||planDate===day()?' · '+niceDay(planDate):''}</h2><div id="dpSummary" class="small">${summary||'Chọn ít nhất một nội dung'}</div></div></div>
  ${existing?pill('Đã lưu vào lịch','green'):pill(preview,'purple')}</div>
  <div class="between dp-select"><div class="wrap gap6">${[0,1].map(n=>op('dp:day:'+n,dateLabel(day(n)),'','chip'+(planDate===day(n)?' active':''))).join('')}<input type="date" aria-label="Chọn ngày" value="${planDate}" id="planDate"></div>
  <div class="wrap gap6">${existing?'':`<select aria-label="Chủ đề" id="planTheme">${Object.entries(planThemes).map(([k,v])=>`<option value="${k}" ${planTheme===k?'selected':''}>${v}</option>`).join('')}</select>${ib('dp:rotate','refresh-cw','Đổi bộ gợi ý')}`}</div></div>
  <div class="dp-operations wrap">
   ${op('wk:open','Lập lịch 7 ngày','calendar-range','btn soft')}
   ${existing?(pending?op('dp:approve','Duyệt '+pending+' mục','check-check','btn primary'):pill(available?'Còn '+available+' bản nháp':'Đã duyệt hết','green')):op('dp:save','Lưu vào lịch ('+selected.length+')','calendar-plus','btn primary',!selected.length?'disabled':'')}
   ${op('dp:export','Tải bài và ảnh','download','btn',!selected.length?'disabled':'')}
   ${existing?op('dp:calendar','Xem lịch','calendar-days'):op('dp:plus','Dùng ChatGPT Plus','sparkles','btn soft')}
   ${!existing?op('dp:toggle',selected.length?'Bỏ chọn tất cả':'Chọn tất cả','','link'):''}
  </div>
  <p class="small">${existing?'Duyệt tạo lịch nhắc nội bộ. Sau khi tự đăng hoặc gửi, mở mục tương ứng để đánh dấu hoàn tất.':'Kiểm tra từng mục, bỏ những nội dung không cần rồi lưu. Chỉ các mục đã lưu mới được giữ khi tải lại trang.'} Chưa có nội dung nào được gửi tự động.</p>
  </section>
  <section class="card dp-list">${plan.map(p=>planRow(p,existing)).join('')}</section>
  </section>`
}
function planRow(p,existing){
 return `<article class="dp-row ${p.skip?'omit':''}">
 <div class="dp-time">${!existing?`<input aria-label="Chọn ${esc(p.title)}" type="checkbox" data-choose="${p.id}" ${!p.skip?'checked':''}>`:''}${dayLabel(p)||'—'}</div>
 <button class="dp-image ${p.format==='story'?'vertical':''}" data-act="dp:view:${p.id}" aria-label="Xem trước ${esc(p.title)}">${isPush(p)?icon('bell-ring',28):p.image?`<img src="${esc(asset(p.image))}" alt="">`:`<canvas data-poster="${p.id}"></canvas>`}</button>
 <div class="grow dp-copy"><div class="wrap gap6"><span class="row gap6 small">${net(p.channel)} ${esc(channelTitle(p))}</span>${existing?badge(p):''}</div>
 <button data-act="dp:view:${p.id}" class="dp-preview"><strong>${esc(p.title)}</strong><span>${esc(p.text)}</span></button>
 <div class="wrap gap6 dp-options">${op('dp:view:'+p.id,'Xem','eye','link')}${isEditable(p)?op('dp:edit:'+p.id,'Sửa','pen-line','link'):''}${op('dp:copy:'+p.id,'Chép','copy','link')}${isPush(p)?'':op('dp:picture:'+p.id,'Ảnh','download','link')}${existing&&isEditable(p)&&p.state!=='remind'?op('dp:review:'+p.id,'Duyệt','check','link'):''}</div></div>
 </article>`
}
async function paintDaily(){
 const holder=$('.dp-list')
 if(!holder)return
 for(const p of getPlan()){
  if(!holder.isConnected)return
  const el=holder.querySelector('[data-poster="'+p.id+'"]')
  if(!el)continue
  try{const hi=await renderPicture(p);if(!holder.isConnected)return
   el.width=225;el.height=225*hi.height/hi.width;el.getContext('2d').drawImage(hi,0,0,el.width,el.height);hi.width=0
  }catch{el.replaceWith(document.createTextNode('Ảnh'))}
 }
}
async function renderPicture(p){
 const c=document.createElement('canvas')
 if(p.image){const i=new Image();i.src=asset(p.image);await i.decode();c.width=i.naturalWidth;c.height=i.naturalHeight;c.getContext('2d').drawImage(i,0,0);return c}
 await drawRyoPoster(c,postOptions(p));return c
}
const plusLink=`<a class="btn" href="https://chatgpt.com/" target="_blank" rel="noopener noreferrer">${icon('external-link',16)}Mở ChatGPT</a>`
const channelLink=p=>{const urls={Ryo:['Mở quản trị Ryo','https://tenant.ryo.com.vn/home/dashboard'],Zalo:['Mở Zalo','https://chat.zalo.me/'],Facebook:['Mở Meta Business Suite','https://business.facebook.com/'],Story:['Mở Facebook','https://www.facebook.com/']}
 const [s,url]=urls[p.channel];return `<a class="btn sm" href="${url}" rel="noopener noreferrer" target="_blank">${icon('external-link',16)}${s}</a>`}
const isVisual=p=>!isPush(p)&&(p.image||p.group)
function viewStoredPost(p){
 const savedPost=!!findPost(p.id)
 const draftOnly=!savedPost,locked=!isEditable(p)
 const change=savedPost&&isPush(p)?'pu:edit:':p.group?'dp:edit:':'edit:'
 const picture=isVisual(p)?(p.image?`<img class="preview" src="${esc(asset(p.image))}" alt="">`:'<canvas class="preview" id="showArtwork"></canvas>'):''
 const manual=isPush(p)?'Đã tự gửi':'Đã tự đăng'
 modal(p.title,`<div class="wrap">${net(p.channel)}<b>${esc(channelTitle(p))}</b> ${savedPost?badge(p):pill('Xem trước')}${p.demo?pill('Mẫu'):''}${p.at?dateLabel(p.at)+' · '+dayLabel(p):''}</div>
 <p class="pre">${esc(p.text)}</p>${picture}
 <div class="wrap">${isPush(p)?op('dp:copyTitle:'+p.id,'Chép tiêu đề','copy','btn sm'):''}${op('dp:copy:'+p.id,'Chép nội dung','copy','btn sm')}${picture?op('dp:picture:'+p.id,'Tải ảnh','download','btn sm'):''}${!p.demo?channelLink(p):''}</div>
 ${p.state==='scheduled'?line('Kiểm tra lịch đã hẹn trên Meta Business Suite.'):p.demo?line('Đây là nội dung minh họa. Dùng lại để tạo một bản riêng.'):isPush(p)?line('Kiểm tra đối tượng và giờ gửi trên trang Ryo. Thao tác tại đây chỉ cập nhật lịch nội bộ.'):line('Sao chép nội dung và tải ảnh để tự đăng trên kênh đã chọn.')}
 <div class="wrap">${locked||p.demo?op((isPush(p)?'pu:copyFrom:':'edit:')+p.id,'Dùng lại','copy','btn'):op(change+p.id,'Chỉnh sửa','square-pen','btn')}
 ${!p.demo&&!draftOnly&&!locked?(p.state!=='remind'?op('dp:review:'+p.id,'Duyệt và nhắc', 'calendar-check','btn primary'):op('dp:done:'+p.id,manual,'check','btn primary')):''}
 ${savedPost?ib('deletePost:'+p.id,'trash','Xóa khỏi kho'):''}</div>`)
 const el=$('#showArtwork');if(el)drawRyoPoster(el,postOptions(p)).catch(err=>notify(err.message))
}
function editPlan(p){
 const n=isPush(p)
 modal('Chỉnh sửa · '+p.channel,`<div class="fields">${field('Giờ Việt Nam',`<input id="rowTime" type="time" value="${dayLabel(p)}">`)}${targetPicker('rowTarget',p.channel,p.account)}</div>
 ${field(n?'Tiêu đề thông báo':'Tiêu đề trên ảnh',textInput('rowTitle',p.title,'Tiêu đề',n?85:55))}
 ${field('Nội dung',ta('rowText',p.text,'',n?3:5,n?250:10000))}
 ${!n&&!p.image?field('Dòng mô tả trên ảnh',textInput('rowSub',p.subtitle,'',85))+`<div class="fields">${field('Màu',select('rowStyle',Object.values(themeNames),themeNames[p.theme]))}${field('Hình nền',select('rowPic',['Nhân viên Ryo','Cà phê','Đồ ăn','Kiện hàng'],['Nhân viên Ryo','Cà phê','Đồ ăn','Kiện hàng'][thumbPhotos.indexOf(p.photo)]))}</div>`:''}
 <div class="wrap end">${op('close','Hủy')}${op('dp:apply:'+p.id,'Lưu thay đổi','check','btn primary')}</div>`)
}
function showPlus(){
 modal('Dùng ChatGPT Plus',`<p>1. Sao chép yêu cầu đã có thông tin công khai của Ryo, mở ChatGPT rồi dán vào cuộc trò chuyện.</p>
 <div class="wrap">${op('dp:prompt','Chép yêu cầu','copy','btn primary')}${plusLink}</div>
 <details><summary>Xem yêu cầu trước khi chép</summary><p class="pre small spaced-sm">${esc(ryoPrompt({date:planDate,profile:state.profile,theme:planTheme}))}</p></details>
 <p>2. Sao chép toàn bộ kết quả ChatGPT trả về và dán bên dưới. Bạn có thể xem, sửa và chọn từng bài trước khi lưu.</p>
 ${ta('plusJson','','Dán nội dung ChatGPT trả về…',6,70000)}
 ${line('Chỉ thay gợi ý chưa lưu của ngày đang xem. Bài đã lưu không bị thay đổi.')}
 ${op('dp:import','Xem nội dung mới','file-check','btn primary')}`)
}
function parseAiList(s){
 const clean=s.trim().replace(/^\x60{3}(json)?/i,'').replace(/\x60{3}$/,'').trim()
 let v;try{v=JSON.parse(clean.slice(clean.indexOf('['),clean.lastIndexOf(']')+1))}catch{throw Error('Chưa đọc được kết quả. Hãy sao chép toàn bộ danh sách từ dấu [ tới dấu ].')}
 return buildPlan(v)
}
function csvCell(cell){let v=String(cell??'');if(/^[\s]*[=+\-@]/.test(v))v="'"+v;return '"'+v.replaceAll('"','""')+'"'}
function postCsv(rows){
 return '\ufeff'+[['Ngày','Giờ','Kênh','Tài khoản','Tiêu đề','Nội dung','Trạng thái'],...rows.map(p=>[p.at.slice(0,10),dayLabel(p),p.channel,p.account||'',p.title,p.text,({review:'Chờ duyệt',remind:'Nhắc',draft:'Nháp',done:'Hoàn tất',scheduled:'Đã hẹn'})[p.state]])].map(line=>line.map(csvCell).join(',')).join('\r\n')
}
function giveBlob(blob,name){const url=URL.createObjectURL(blob);download(url,name);setTimeout(()=>URL.revokeObjectURL(url),60000)}
async function exportDay(){
 const list=structuredClone(dailyRows())
 if(!list.length)throw Error('Bạn hãy chọn ít nhất một mục.')
 const listDate=planDate
 const files=[{name:'Lich-dang.csv',data:postCsv(list)},{name:'Noi-dung.txt',data:'\ufeff'+list.map(p=>`${dayLabel(p)} · ${channelTitle(p)}\n${p.title}\n${p.text}`).join('\r\n\r\n———————\r\n\r\n')}]
 for(const p of list){
  if(isPush(p))continue
  const c=await renderPicture(p)
  const img=await new Promise(resolve=>c.toBlob(resolve,'image/jpeg',.92));c.width=0
  if(!img)throw Error('Chưa thể xuất ảnh. Thử tải lại trang.')
  files.push({name:'Anh/'+String(files.length).padStart(2,'0')+'-'+dayLabel(p).replace(':','')+'-'+p.channel+'.jpg',data:new Uint8Array(await img.arrayBuffer())})
 }
 giveBlob(ryoZip(files),'Ryo-'+listDate+'.zip')
 notify('Đã chuẩn bị tệp ZIP với lịch, nội dung và '+(files.length-2)+' ảnh.')
}
function planChange(e){
 const el=e.target
 if(el.id==='planDate'){
  if(!validDay(el.value))return
  return switchDay(el.value)
 }
 if(el.id==='planTheme'){const theme=el.value;el.value=planTheme;return switchDay(planDate,theme,planVariant+1)}
 if(el.dataset.choose){
  const p=getPlan().find(x=>x.id===el.dataset.choose)
  if(!p||planned(planDate).length)return
  p.skip=!el.checked;planTemp.custom=true
  el.closest('article').classList.toggle('omit',p.skip)
  const list=dailyRows(),n=list.length
  $('#dpSummary').textContent=n+' mục đã chọn'
  const save=$('[data-act="dp:save"]')
  if(save){save.disabled=!n;save.innerHTML=icon('calendar-plus',17)+'Lưu vào lịch ('+n+')'}
  $('[data-act="dp:export"]').disabled=!n;$('[data-act="dp:toggle"]').textContent=n?'Bỏ chọn tất cả':'Chọn tất cả'
 }
}
let proposedDay
function switchDay(date,theme=planTheme,variant=0,force=false){
 if(planTemp?.custom&&!force){
  proposedDay=[date,theme,variant]
  if($('#planDate'))$('#planDate').value=planDate
  return confirmAction('Đổi bộ nội dung?','Những chỉnh sửa chưa lưu của bộ đang xem sẽ mất. Bạn có thể hủy và lưu vào lịch trước.','dp:discard','Đổi nội dung')
 }
 planDate=date;planTheme=theme;planVariant=variant;planTemp=null;go('daily')
}


function quickAnswer(i){
 const question=sampleQuestions[i],text=ryoCopy.reply({profile:state.profile,prompt:question,channel:'Zalo'})
 modal('Trả lời nhanh',`<div class="bubble">${esc(question)}</div>${ta('quickText',text,'',5,2000)}<div class="wrap">${op('dp:quickCopy','Sao chép câu trả lời','copy','btn primary')}${op('manualQ','Nhập câu hỏi khác','plus')}</div>`)
}
function dpFind(id){
 return findPost(id)||planTemp?.rows.find(p=>p.id===id)
}
async function planAction(action){
 const [,cmd,id]=action.split(':'),p=dpFind(id)
 switch(cmd){
 case 'answer':return quickAnswer(Number(id))
 case 'quickCopy':return clipboard($('#quickText').value)
 case 'day':return switchDay(day(Number(id)))
 case 'tomorrow':if(planDate===day(1))return go('daily');return switchDay(day(1))
 case 'discard':return switchDay(...proposedDay,true)
 case 'rotate':return switchDay(planDate,planTheme,planVariant+1)
 case 'view':return viewStoredPost(p)
 case 'picture':{
  const c=await renderPicture(p);const img=await new Promise(resolve=>c.toBlob(resolve,'image/png'));c.width=0
  if(!img)throw Error('Không tạo được tệp ảnh.')
  giveBlob(img,'Ryo-'+p.channel+'-'+(p.at||local()).replace(':','')+'.png');return
 }
 case 'edit':return editPlan(p)
 case 'apply':{
  const title=$('#rowTitle').value.trim(),text=$('#rowText').value.trim(),time=$('#rowTime').value
  if(!title||!text||!time)throw Error('Vui lòng nhập giờ, tiêu đề và nội dung.')
  const at=(p.group||p.at.slice(0,10))+'T'+time
  checkSlot({...p,at,account:$('#rowTarget')?.value||''},findPost(p.id)?[]:planTemp?.rows.filter(row=>!row.skip)||[])
  Object.assign(p,{title,text,at,account:$('#rowTarget')?.value||'',updated:Date.now(),state:'review'})
  if($('#rowSub')){p.subtitle=$('#rowSub').value.trim();p.theme=Object.keys(themeNames)[$('#rowStyle').selectedIndex];p.photo=thumbPhotos[$('#rowPic').selectedIndex]}
  if(findPost(p.id))await persist()
  else{planTemp.custom=true;planTemp.rows.sort(order)}
  render();notify(findPost(p.id)?'Đã lưu nội dung và chuyển lại sang chờ duyệt.':'Đã sửa bản xem trước. Nhấn Lưu vào lịch để giữ lại.');return
 }
 case 'toggle':{const setSkip=dailyRows().length>0;getPlan().forEach(p=>p.skip=setSkip);planTemp.custom=true;render();return}
 case 'save':{
  if(planned(planDate).length)return
  const list=dailyRows()
  if(!list.length)throw Error('Chọn ít nhất một nội dung.')
  if(!validDay(planDate)||planDate<day())throw Error('Hãy chọn hôm nay hoặc một ngày trong tương lai.')
  if(!id&&list.some(x=>x.at<=local()))return confirmAction('Có giờ đã qua','Các mục đã quá giờ sẽ được giữ trong lịch để bạn sửa hoặc dùng lại. Ứng dụng không gửi tự động.','dp:save:keep','Vẫn lưu')
  for(const row of list)checkSlot(row,list)
  const savedAt=Date.now()
  state.posts.unshift(...list.map(p=>{const {skip,...item}=p;return {...item,updated:savedAt}}))
  planTemp=null;await persist();render();savedToast('Đã lưu '+list.length+' mục chờ duyệt.');return
 }
 case 'approve':{
  const choices=planned(planDate).filter(x=>x.state==='review')
  if(!choices.length)return
  return modal('Duyệt lịch ngày '+niceDay(planDate),`<p>Kiểm tra ${choices.length} mục dưới đây. Sau khi duyệt, bạn vẫn cần đăng hoặc gửi trên từng kênh.</p>${choices.map(x=>`<div class="dp-check"><small>${dayLabel(x)} · ${esc(channelTitle(x))}</small><h3>${esc(x.title)}</h3><p class="pre">${esc(x.text)}</p></div>`).join('')}<div class="wrap end">${op('close','Quay lại')}${op('dp:allok','Duyệt và tạo lịch nhắc','check-check','btn primary')}</div>`)
 }
 case 'allok':
  for(const x of planned(planDate))if(x.state==='review')checkSlot(x)
  for(const x of planned(planDate))if(x.state==='review')Object.assign(x,{state:'remind',updated:Date.now()})
  await persist();render();savedToast('Đã duyệt. Mở Lịch đăng bài để theo dõi.');return
 case 'review':
  if(!p.at){if(isPush(p))return pushAction('pu:edit:'+id);pickPost(p);go('compose');return schedule()}
  if(!p.text.trim())throw Error('Vui lòng bổ sung nội dung trước khi duyệt.')
  checkSlot(p)
  p.state='remind';p.updated=Date.now();await persist();render();savedToast('Đã duyệt và tạo lịch nhắc nội bộ.');return
 case 'done':return confirmAction(isPush(p)?'Đã gửi trên Ryo?':'Đã đăng trên '+p.channel+'?','Chỉ xác nhận khi bạn đã tự thực hiện trên kênh tương ứng.','dp:doneOk:'+p.id,'Xác nhận hoàn tất')
 case 'doneOk':if(!p||p.state!=='remind')throw Error('Lịch này đã thay đổi. Vui lòng kiểm tra lại.');p.state='done';p.updated=Date.now();await persist();render();savedToast('Đã đánh dấu hoàn tất.');return
 case 'calendar':calDay=planDate;calChannel='';go('calendar');return
 case 'plus':return showPlus()
 case 'prompt':return clipboard(ryoPrompt({date:planDate,profile:state.profile,theme:planTheme}))
 case 'imagePrompt':{
  const text=`Tạo hình nền quảng cáo cho ${fullName()} để chèn chữ “${design.title}” bằng trình thiết kế sau. Ảnh ${{square:'vuông 1:1',story:'dọc 9:16',wide:'ngang 1,91:1'}[design.format]}, phong cách ảnh đời thường ở miền Tây Việt Nam, ánh sáng tự nhiên, màu xanh ngọc. Nhân viên giao hàng cầm một kiện đồ, chừa khoảng trống phía trên và chân ảnh. Không chèn chữ, không logo, không số điện thoại hay ưu đãi.`
  return modal('Tạo hình nền trong ChatGPT',`<p>Chép yêu cầu và dán vào ChatGPT. Khi đã có ảnh, tải về rồi bấm Dùng ảnh riêng để đưa vào thiết kế.</p>${ta('imPrompt',text,'',6)}<div class="wrap">${op('dp:imCopy','Chép yêu cầu','copy','btn primary')}${plusLink}</div>`)
 }
 case 'imCopy':return clipboard($('#imPrompt').value)
 case 'import':{
  const rows=parseAiList($('#plusJson').value)
  planTemp={date:planDate,custom:true,rows}
  render();notify('Đã nhận '+rows.length+' bản nháp. Hãy kiểm tra trước khi lưu.');return
 }
 case 'copy':return clipboard(p.text)
 case 'copyTitle':return clipboard(p.title)
 case 'export':if(planBusy)return;planBusy=true;try{await exportDay()}finally{planBusy=false}return
 case 'exportCal':{
  const rows=items().filter(p=>matchCalendar(p)&&p.at&&(!calDay||p.at.startsWith(calDay))).sort(order)
  if(!rows.length)throw Error('Không có lịch để xuất.')
  return giveBlob(new Blob([postCsv(rows)],{type:'text/csv;charset=utf-8'}),'lich-ryo-'+(calDay||'tat-ca')+'.csv')
 }
 case 'html':case 'zip':return ryoDownload(cmd)
 }
}

