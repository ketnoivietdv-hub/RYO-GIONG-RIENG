
'use strict'
const $=s=>document.querySelector(s)
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=(name,size=20)=>`<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${symbols[name]||symbols.sparkles}</svg>`
const op=(action,label,i='',cls='btn',attr='')=>`<button type="button" class="${cls}" data-act="${esc(action)}" ${attr}>${i?icon(i,17):''}${esc(label)}</button>`
const ib=(act,name,title)=>`<button type="button" class="ic" data-act="${esc(act)}" title="${title}" aria-label="${title}">${icon(name)}</button>`
const line=(txt,ico='info')=>`<div class="notice">${icon(ico,17)}<div>${txt}</div></div>`
const net=c=>c==='Ryo'?'<span class="network push-mark">'+icon('bell',13)+'</span>':c==='Story'?'<span class="network story-mark">'+icon('camera',12)+'</span>':c==='Zalo'?'<span class="network zalo" aria-label="Zalo">Zalo</span>':'<span class="network" aria-label="Facebook"><svg width="16" height="16" viewBox="0 0 24 24" fill="white"><path d="M14.7 24V14.3h3.4l.6-4h-4V7.7c0-1.2.5-2 2.1-2h2.1V2.2c-.5-.1-1.7-.2-3.2-.2-3.3 0-5.5 2-5.5 5.6v2.7H7v4h3.2V24z"/></svg></span>'
const uid=()=>crypto.randomUUID?.()||Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
const zone='Asia/Ho_Chi_Minh'
function local(ms=Date.now()){return new Date(+ms+25200000).toISOString().slice(0,16)}
const day=(add=0)=>local(Date.now()+add*864e5).slice(0,10)
const dateLabel=v=>{let d=v?.slice(0,10);return !d?'Chưa hẹn':d===day()?'Hôm nay':d===day(1)?'Ngày mai':d.split('-').reverse().join('/')}
const longdate=()=>new Date().toLocaleDateString('vi-VN',{timeZone:zone,weekday:'long',day:'numeric',month:'long',year:'numeric'})
const prettyPhone=v=>{
 const d=String(v||'').replace(/\D/g,'')
 return d==='0944896959'||d==='84944896959'?'0944.89.69.59':String(v||'').replace(/^(\d{4})(\d{3})(\d{3})$/,'$1 $2 $3')
}
const profileDefault={name:'Ryo',area:'Giồng Riềng',hours:'06:00 – 22:00',phone:'0944896959',services:'Giao hàng',pricing:'',notes:''}
const emptyPost=()=>({id:uid(),title:'',prompt:'',text:'',image:'',tone:'Thân thiện',channel:'Facebook',state:'draft',variant:0,at:''})
const tones=['Thân thiện','Chuyên nghiệp','Vui vẻ']
const photos=['coffee','food','parcel'].map(name=>'./assets/'+name+'.jpg')
const askSamples=['Viết bài về giao hàng tại Giồng Riềng','Tư vấn khách hỏi phí giao hàng','Thiết kế ảnh giao hàng tận nơi','Gợi ý lịch đăng bài trong ngày']
const samples=()=>{
 const initial=day()+'T'
 const times=['07:00','11:00','17:30'].map((h,i)=>({at:(h>local().slice(11)?initial:day(1)+'T')+h,i}))
 const names=['Cà phê sáng, để Ryo giao!','Bữa trưa ngon, giao tận nơi','Gửi hàng chiều nay cùng Ryo']
 const prompts=['Mời khách đặt cà phê sáng','Giao bữa trưa cho dân văn phòng','Giao hàng cho shop']
 return times.map(({i,at})=>({...emptyPost(),demo:true,title:names[i],prompt:prompts[i],at,channel:i===1?'Zalo':'Facebook',image:photos[i],state:i===1?'remind':'review',
 text:[`☕ Sáng nay bạn thích cà phê sữa hay cà phê đen?\n\nChọn món quen, rồi mở ứng dụng Ryo để đặt giao tại Giồng Riềng nhé!\n\nRyo Giồng Riềng • 06:00 – 22:00\nLiên hệ 0944.89.69.59`,`Cả nhóm hôm nay ăn trưa món gì? Chốt món rồi cùng mở Ryo để đặt giao đến văn phòng nhé!\n\n📍 Giồng Riềng\n☎ 0944.89.69.59`,`Có đơn cần gửi cho khách chiều nay? 📦\n\nBạn chuẩn bị gói hàng, mở ứng dụng Ryo và nhập điểm nhận, điểm giao. Cần hỗ trợ, hãy nhắn Ryo Giồng Riềng hoặc gọi 0944.89.69.59.\n\n🕕 Giờ hoạt động 06:00 – 22:00`][i]}))
}
const sampleQuestions=['Cho mình hỏi phí giao hàng ở Giồng Riềng là bao nhiêu ạ?','Bên mình mấy giờ đóng cửa vậy em?','Mình muốn gửi một đơn hàng, đặt bằng cách nào vậy?']
const sampleMessages=()=>sampleQuestions.map((q,i)=>({id:'demo'+i,channel:i===1?'Zalo':'Facebook',name:['Ngọc Anh','Minh Tuấn','Thảo Vy'][i],at:Date.now()-[2,8,15][i]*60000,question:q,demo:true,photo:'./assets/avatar'+(i+1)+'.jpg'}))
let db,state,route='home',status={},key='',realMessages=[],saved=true
let draft=emptyPost(),libraryFilter='all',calDay='',selected='',query='',answerVariant=0,lastPrompt='',lastOutput='',assistHistory=[]
let design={title:'Giao hàng tận nơi',subtitle:'Mở ứng dụng Ryo để đặt giao hàng',theme:'mint',format:'square',photo:''}
const can=feature=>status.authenticated&&status[feature]
const asset=s=>globalThis.ryoAssets?.[s]||s
const fullName=()=>[state.profile.name,state.profile.area].join(' ').trim()
const initialState=()=>({profile:{...profileDefault},demo:false,posts:[],threads:[],images:[],reports:[],accounts:[],replies:[],customers:[],cashbook:[]})
async function openDB(){
 try{
 db=await new Promise((ok,bad)=>{const req=indexedDB.open('ryo-office-v1',1);req.onupgradeneeded=()=>req.result.createObjectStore('app');req.onsuccess=()=>ok(req.result);req.onerror=()=>bad(req.error)})
 state=await new Promise((ok,bad)=>{const req=db.transaction('app').objectStore('app').get('office');req.onsuccess=()=>ok(req.result);req.onerror=()=>bad(req.error)})
 }catch{db=null}
 if(!state){state=initialState();state.posts=samples();state.threads=sampleMessages();await persist()}
 state.accounts??=[];state.reports??=[];state.replies??=[];state.customers??=[];state.cashbook??=[]
}
async function persist(){
 if(!db){saved=false;return false}
 try{await new Promise((ok,bad)=>{const tx=db.transaction('app','readwrite');tx.objectStore('app').put(state,'office');tx.oncomplete=ok;tx.onabort=bad;tx.onerror=bad});saved=true;scheduleRecovery(state);return true}
 catch{saved=false;notify('Chưa lưu được trên trình duyệt. Hãy tải bản sao và kiểm tra bộ nhớ.');return false}
}
async function api(path,body,token=key){
 if(!globalThis.ryoStandalone){if(path==='status')return {authenticated:true};throw Error('Đây là bản ngoại tuyến. Hãy chạy bản máy chủ để kết nối dịch vụ.')}
 let res
 try{res=await fetch('/api/'+path,{method:body?'POST':'GET',headers:{...(body?{'Content-Type':'application/json'}:{}),...(token?{'X-Admin-Key':token}:{})},...(body?{body:JSON.stringify(body)}:{})})}
 catch{throw Error('Mất kết nối máy chủ. Kiểm tra kết quả trước khi thử lại.')}
 const obj=await res.json().catch(()=>null)
 if(res.status===401&&key&&token===key){lockSession();go('settings')}
 if(!res.ok||!obj)throw Error(obj?.error||'Không nhận được phản hồi hợp lệ. Vui lòng kiểm tra kết nối.')
 return obj
}
const ai=async (task,prompt,params={})=>api('ai',{task,prompt,profile:state.profile,...params})
let timer
function notify(text){
 if($('#modal').open){
  $('.modal-error')?.remove()
  const message=document.createElement('div')
  message.textContent=text;message.className='modal-error';message.setAttribute('role','status')
  $('#modal').append(message)
  setTimeout(()=>message.remove(),5500)
  return
 }
 let toast=$('#toast');toast.textContent=text;toast.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>toast.classList.remove('show'),4200)}
function modal(title,html,wide=false){
 const el=$('#modal');el.className=wide?'wide':''
 el.innerHTML=`<div class="between modal-head"><h2 id="modalTitle">${esc(title)}</h2>${ib('close','x','Đóng')}</div><div class="modal-body stack">${html}</div>`
 if(!el.open)el.showModal();el.scrollTop=0
}
function closeModal(){$('#modal').close()}
function confirmAction(title,desc,action,label,danger=false){modal(title,`<p class="muted">${esc(desc)}</p><div class="wrap end">${op('close','Hủy')}${op(action,label,'',danger?'btn danger':'btn primary')}</div>`)}
function download(src,name){const a=document.createElement('a');a.download=name;a.href=asset(src);document.body.append(a);a.click();a.remove()}
async function clipboard(s){
 if(!s?.trim())throw Error('Chưa có nội dung để sao chép.')
 try{await navigator.clipboard.writeText(s);notify('Đã sao chép nội dung.')}
 catch{let el=document.createElement('textarea');el.value=s;($('#modal').open?$('#modal'):document.body).append(el);el.select();const ok=document.execCommand('copy');el.remove();if(ok)notify('Đã sao chép nội dung.');else modal('Sao chép thủ công',`<textarea rows="8" readonly>${esc(s)}</textarea>`)}
}
function select(name,items,value){return `<select id="${name}">${items.map(x=>`<option${x===value?' selected':''}>${esc(x)}</option>`).join('')}</select>`}
const field=(label,s)=>`<label class="field"><span>${label}</span>${s}</label>`
const textInput=(id,value,ph='',limit=120)=>`<input id="${id}" value="${esc(value)}" placeholder="${esc(ph)}" maxlength="${limit}">`
const ta=(id,text,ph,rows=4,len=6000)=>`<textarea id="${id}" placeholder="${esc(ph)}" rows="${rows}" maxlength="${len}">${esc(text)}</textarea>`
const empty=(text,action='',label='',ico='folder-open')=>`<div class="empty">${icon(ico,30)}<p>${esc(text)}</p>${action?op(action,label,'','link'):''}</div>`
const pages={customers:['Khách hàng','contact-round'],today:['Việc hôm nay','list-todo'],channels:['Chuẩn bị kênh','plug'],fleet:['Điều hành shipper','map-pin'],daily:['Nội dung mỗi ngày','calendar-check'],push:['Thông báo Ryo','bell-ring'],reports:['Báo cáo','panels-top-left'],home:['Tổng quan','layout-dashboard'],assistant:['Trợ lý AI','sparkles'],compose:['Soạn bài viết','square-pen'],design:['Thiết kế ảnh','image'],library:['Kho nội dung','folder-open'],calendar:['Lịch đăng bài','calendar-days'],inbox:['Hộp thư','messages-square'],settings:['Cài đặt','settings'],help:['Hướng dẫn','circle-question-mark']}
const items=()=>state.posts.filter(p=>!p.demo||state.demo)
const threads=()=>[...realMessages,...state.threads.filter(t=>!t.demo||state.demo)].sort((a,b)=>b.at-a.at)
const unread=()=>threads().filter(t=>!t.done)
const agenda=()=>items().filter(p=>p.at&&p.state!=='done'&&(p.state!=='scheduled'||p.at>=local())).sort((a,b)=>a.at.localeCompare(b.at))
const review=()=>items().filter(p=>p.state==='review')
const pill=(label,cls='')=>`<span class="pill ${cls}">${esc(label)}</span>`
const badge=p=>{const [label,cls]=({review:['Chờ duyệt','orange'],draft:['Bản nháp',''],remind:[p.channel==='Ryo'?'Nhắc gửi':'Nhắc đăng','blue'],scheduled:['Đã hẹn trên FB','green'],done:[p.channel==='Ryo'?'Đã gửi':'Đã đăng','green']})[p.state];return pill(label,cls)}
const avatar=t=>`<div class="ava">${t.photo?`<img alt="" src="${esc(asset(t.photo))}">`:`<span class="initials">${esc(t.name.slice(0,1).toUpperCase())}</span>`}${net(t.channel)}</div>`
function relative(ms){let m=Math.floor((Date.now()-ms)/6e4);return m<1?'Vừa xong':m<60?m+' phút':m<1440?Math.floor(m/60)+' giờ':dateLabel(local(ms))}
function postRow(p){return `<button type="button" data-act="post:${p.id}" class="item post">${p.image?`<img alt="" class="thumb" src="${esc(asset(p.image))}">`:`<div class="thumb center teal">${icon(p.channel==='Ryo'?'bell-ring':p.group?'image':'file-text',23)}</div>`}<span class="grow"><strong class="truncate">${esc(p.title)}</strong><small>${net(p.channel)}${esc(channelTitle(p))}<span class="sep"></span>${p.at?esc(p.at.slice(11))+' • '+dateLabel(p.at):'Chưa hẹn giờ'}</small></span>${badge(p)}</button>`}
function threadRow(t){return `<button type="button" data-act="thread:${esc(t.id)}" class="item message ${route==='inbox'&&t.id===selected?'active':''}">${avatar(t)}<span class="grow"><span class="between"><strong class="truncate">${esc(t.name)}</strong><span class="time">${relative(t.at)}</span></span><span class="row gap6"><small class="grow">${esc(t.done&&t.answer?'Bạn · '+t.answer:t.question)}</small>${t.done?'':'<i class="dot"></i>'}</span></span></button>`}
const more=(target,label)=>`<button class="link" data-act="go:${target}">${label}</button>`
function nav(){
 const a=k=>`<a href="#${k}" ${route===k?'aria-current="page"':''} class="nav-item${route===k?' active':''}">${icon(pages[k][1],20)}${pages[k][0]}${k==='inbox'&&unread().length?`<span class="nav-count">${unread().length}</span>`:''}</a>`
 $('#nav').innerHTML=`<a href="#home" aria-label="Trang chủ Ryo AI" class="brand"><img src="${asset('./mark.svg')}" alt="ryo"><span>AI</span></a>
 <div class="nav-label">Văn phòng</div>${a('home')}${a('today')}${a('fleet')}${a('daily')}${a('calendar')}${a('inbox')}${a('customers')}${a('reports')}
 <div class="nav-label">Nội dung</div>${a('compose')}${a('push')}${a('design')}${a('library')}${a('assistant')}
 <div class="nav-spacer"></div>
 <button class="branch" data-act="go:settings"><span class="row teal">${icon('store',17)}<strong class="truncate">${esc(fullName())}</strong></span><span class="row small">${icon('clock',14)}${esc(state.profile.hours||'Giờ hoạt động')}</span><span class="row small">${icon('phone',14)}${esc(prettyPhone(state.profile.phone)||'Thêm liên hệ')}</span></button>
 <div class="nav-tail">${a('channels')}${a('settings')}${a('help')}</div>`
 $('#bar').innerHTML=`<div class="row"><button class="ic mobile" data-act="menu" aria-label="Mở trình đơn">${icon('menu',23)}</button><h1>${pages[route][0]}</h1>${state.demo&&['home','inbox','library','calendar'].includes(route)?'<button class="pill demo-tag" data-act="demoInfo">Dữ liệu mẫu</button>':''}</div><div class="row top-right"><span class="date row">${icon('calendar-days',17)}${longdate()}</span>
 <button class="ic ${ryoContacts.pending().length+review().length+unread().length+agenda().filter(p=>p.at<=local()).length?'bell':''}" data-act="bell" aria-label="Thông báo">${icon('bell',21)}</button>
 <button class="profile row" data-act="account"><span class="initials">GR</span><span><strong>Quản trị viên</strong><small>${esc(fullName())}</small></span>${icon('chevron-down',16)}</button></div>`
 document.title=pages[route][0]+' · '+fullName()+' AI'
}

function dashboard(){
 const n=unread().length,pending=review().length
 const target=day(1),ready=planned(target).length,near=agenda().filter(p=>p.at.slice(0,10)>=day()).slice(0,3)
 const cards=[['compose','square-pen','Soạn bài viết','Facebook, Zalo','purple'],['design','image','Thiết kế ảnh','Bài đăng, Story','orange'],['push','bell-ring','Thông báo Ryo','Soạn và xem thử','blue'],['inbox','message-circle-more','Tư vấn khách','Gợi ý trả lời','green']]
 const overdue=agenda().filter(p=>p.at<local()&&p.state==='remind'&&!p.demo).length
 const counter=[n?`<b>${n} tin nhắn</b> cần trả lời`:'',pending?`<b>${pending} nội dung</b> chờ duyệt`:'',overdue?`<b>${overdue} lịch</b> đến hạn`:''].filter(Boolean)
 return `<section class="hero"><img class="art" src="${asset('./assets/courier.png')}" alt="Nhân viên Ryo giao hàng trên xe máy"><div class="hero-content">
 <h2>Xin chào, <span>${esc(fullName())}!</span></h2>
 <p>${counter.length?'Bạn có '+counter.join(', ')+'.':ready?'Nội dung ngày mai đã có trong lịch.':'Soạn sẵn bài Facebook, Zalo, Story và thông báo Ryo.'}</p>
 <div class="wrap dash-tools">${op('dp:tomorrow',ready?'Xem bài ngày mai':'Soạn bài ngày mai',ready?'calendar-check':'sparkles','btn primary')}${op('go:fleet','Điều hành shipper','map-pin','btn ghost')}</div>
 </div></section>
 ${workdayBanner()}
 <div class="between section-title"><h2>Thao tác nhanh</h2>${more('daily','Nội dung mỗi ngày')}</div>
 <div class="actions">${cards.map(([a,i,l,t,c])=>`<button class="action" data-act="quick:${a}"><span class="badge-icon ${c}">${icon(i,24)}</span><span><strong>${l}</strong><small>${t}</small></span></button>`).join('')}</div>
 <div class="split-dash">
 <section class="card"><div class="between box-head"><h2>${near.length?'Lịch sắp tới':'Gợi ý cho ngày mai'}</h2>${more('calendar','Xem lịch')}</div><div class="rows">${near.length?near.map(postRow).join(''):ryoPlan({profile:state.profile,date:target,theme:'auto'}).filter(p=>p.channel!=='Story').slice(0,3).map(p=>`<button class="item post" data-act="dp:tomorrow"><img class="thumb" src="${asset(p.photo||'./assets/courier.png')}" alt=""><span class="grow"><strong class="truncate">${esc(p.title)}</strong><small>${net(p.channel)}${p.channel} · ${p.time}</small></span>${pill('Gợi ý','green')}</button>`).join('')}</div></section>
 <section class="card"><div class="between box-head"><h2 class="row">${n?'Tin nhắn mới':'Trả lời nhanh'}${n?`<span class="count">${n}</span>`:''}</h2>${more('inbox','Hộp thư')}</div><div class="rows">${unread().slice(0,3).map(threadRow).join('')||[['package','Hỏi phí giao hàng',0],['clock','Giờ hoạt động',1],['file-check','Cách đặt đơn',2]].map(([i,t,k])=>`<button class="item message quick-reply" data-act="dp:answer:${k}"><span class="badge-icon green">${icon(i,21)}</span><span class="grow"><strong>${t}</strong><small>${esc(sampleQuestions[k])}</small></span>${icon('chevron-right',17)}</button>`).join('')}</div></section>
 </div>${state.demo?`<div class="demo-hint">${icon('info',15)}<span>Đang hiển thị dữ liệu mẫu. <button data-act="toggleDemo">Ẩn dữ liệu mẫu</button></span></div>`:''}`
}
const modePill=()=>can('openai')?pill('OpenAI','green'):`<button data-act="go:settings" class="pill">${icon('info',13)}Dùng mẫu có sẵn</button>`
const head=(title,extra='')=>`<div class="between"><h2>${title}</h2>${extra}</div>`
function composer(){
 const d=draft
 return `<div class="cols"><section class="card pad stack">
 ${head('Ý tưởng bài viết',modePill())}
 ${field('Chủ đề hoặc yêu cầu',ta('prompt',d.prompt,'Ví dụ, viết bài nhắc khách đặt cà phê sáng tại Giồng Riềng',4))}
 <div><div class="row small">${icon('lightbulb',16)}Gợi ý cho bạn</div><div class="wrap spaced-sm gap6">${[0,1,7,9].map(i=>op('idea:'+i,ryoCopy.ideas[i],'','chip')).join('')}</div></div>
 <div class="fields">${field('Kênh đăng',select('channel',['Facebook','Zalo','Story'],d.channel))}${field('Giọng văn',select('tone',tones,d.tone))}</div>
 <div id="targetBox">${targetPicker('postTarget',d.channel,d.account)}</div>
 ${op('generate',d.text?'Viết lại':'Soạn bài','sparkles','btn primary')}
 <div class="small">${can('openai')?'Yêu cầu và hồ sơ chi nhánh sẽ được gửi đến OpenAI. Phí theo mức sử dụng API.':'Đang soạn bằng mẫu tiếng Việt trên thiết bị. Bản máy chủ có thể kết nối OpenAI để viết theo yêu cầu tự do.'}</div>
 </section><section class="card pad stack">
 ${head('Nội dung bài viết',op('new','Bài mới','plus','link'))}
 ${field('Tên bài trong kho',textInput('title',d.title,'Tự lấy theo dòng đầu nếu bỏ trống'))}
 ${field('Nội dung đăng',ta('text',d.text,'Chỉnh sửa bản gợi ý hoặc viết nội dung tại đây…',9,10000))}
 <div class="between"><span id="length" class="small">${d.text.length} ký tự</span>${op('copy','Sao chép','copy','link')}</div>
 <div class="wrap">${d.image?`<img class="thumb" src="${esc(asset(d.image))}" alt="Ảnh đính kèm">${ib('unattach','x','Bỏ ảnh')}`:''}${op('go:design','Thiết kế ảnh','image','btn sm')}${op('uploadPost','Tải ảnh lên','upload','btn sm')}${state.images.length?op('pickImg','Chọn từ kho','','btn sm'):''}</div>
 <div class="wrap divider">${op('save',d.at?'Lưu thay đổi':'Lưu nháp','save')}${op('schedule','Lên lịch','calendar-days')}${op('preview','Xem trước','eye','btn primary grow')}</div>
 </section></div>`
}
function readDraft(){
 if(!$('#prompt'))return
 for(const k of ['prompt','tone','channel','text','title'])draft[k]=$('#'+k).value
 draft.account=$('#postTarget')?.value||''
}
function validatePost(){
 readDraft()
 if(!draft.text.trim())throw Error('Hãy soạn nội dung bài viết trước.')
 if(!draft.title.trim()){draft.title=draft.text.trim().split('\n')[0].slice(0,70);if($('#title'))$('#title').value=draft.title}
}
async function saveDraft(stateName,at,remoteId){
 validatePost()
 if(draft.demo){draft.id=uid();draft.demo=false}
 ensureCurrentPost(draft)
 if(at&&stateName!=='done')checkSlot({...draft,at})
 draft.state=stateName
 draft.at=at||''
 if(draft.group!==draft.at.slice(0,10))draft.group=''
 if(remoteId)draft.remoteId=remoteId
 draft.updated=Date.now()
 const index=state.posts.findIndex(p=>p.id===draft.id)
 if(index<0)state.posts.unshift({...draft});else state.posts[index]={...draft}
 if(!await persist())notify('Tạm giữ trong phiên này. Hãy tải nội dung trước khi thoát.')
}
const instructions=channel=>channel==='Story'?'Tải hình dọc và đăng trong mục Tin của Facebook.':channel==='Zalo'?'Zalo cá nhân cần đăng thủ công. Sao chép nội dung, tải ảnh rồi mở Nhật ký trên điện thoại để đăng.':can('facebook')?'Soát lại nội dung và quyền sử dụng ảnh trước khi duyệt đăng lên Fanpage.':'Fanpage chưa kết nối. Bạn có thể sao chép bài, tải ảnh và đăng thủ công trên Fanpage.'
function preview(){
 validatePost()
 const live=draft.channel==='Facebook'&&!draft.account&&can('facebook')
 modal('Xem trước bài viết',`<div class="row">${net(draft.channel)}<strong>${esc(fullName())}</strong>${pill(channelTitle(draft))}</div>
 <div class="pre">${esc(draft.text)}</div>${draft.image?`<img class="preview" src="${esc(asset(draft.image))}" alt="Ảnh bài viết">`:''}
 ${line(instructions(draft.channel))}
 <div class="wrap">${op('copy','Sao chép','copy')}${draft.image?op('downloadPost','Tải ảnh','download'):''}${op('schedule','Lên lịch','calendar-days')}${live?op('approve','Duyệt đăng','send','btn primary'):op('manual','Đã tự đăng','check','btn soft')}</div>`)
}
function schedule(){
 validatePost()
 const live=draft.channel==='Facebook'&&!draft.account&&can('facebook')
 const suggest=local(Date.now()+3600000)
 let value=draft.at>local()?draft.at:(calDay&&calDay>day()?calDay+'T08:00':suggest)
 modal('Lên lịch đăng bài',`<div class="row">${net(draft.channel)}<b class="truncate">${esc(draft.title)}</b></div>
 ${field('Ngày và giờ Việt Nam (GMT+7)',`<input type="datetime-local" id="when" min="${local()}" value="${esc(value)}">`)}
 ${line('Lịch nhắc chỉ hiển thị trong ứng dụng, không tự đăng hay gửi thông báo khi đã đóng.'+(live?' Để đăng tự động, chọn hẹn trên Facebook trước ít nhất 10 phút và tối đa 30 ngày.':''))}
 <div class="wrap end">${op('remind','Lưu lịch nhắc','calendar-check',live?'btn':'btn primary')}${live?op('approveAt','Hẹn trên Facebook','send','btn primary'):''}</div>`)
}
let reviewedPost=null
function timeValue(){
 const at=$('#when').value
 if(!at||at<=local()||!Number.isFinite(Date.parse(at+':00+07:00')))throw Error('Bạn cần chọn thời điểm trong tương lai.')
 return at
}
function approve(scheduled=false){
 validatePost()
 ensureCurrentPost(draft)
 const fbTime=scheduled?timeValue():''
 if(fbTime){checkSlot({...draft,at:fbTime});const diff=Date.parse(fbTime+':00+07:00')-Date.now();if(diff<600000||diff>30*864e5)throw Error('Chọn thời điểm cách hiện tại từ 10 phút đến 30 ngày.')}
 reviewedPost=Object.freeze({snapshot:Object.freeze({...draft}),when:fbTime,page:status.facebookPageId})
 modal('Xác nhận đăng lên Facebook',`<p>Fanpage ID <b>${esc(status.facebookPageId)}</b> · ${fbTime?dateLabel(fbTime)+' lúc '+fbTime.slice(11):'Đăng ngay'}</p><div class="pre">${esc(draft.text)}</div>${draft.image?`<img src="${esc(asset(draft.image))}" class="preview" alt="Ảnh đính kèm">`:''}<div class="wrap end">${op('close','Quay lại')}${op('publish',fbTime?'Duyệt và hẹn đăng':'Duyệt và đăng ngay','send','btn primary')}</div>`)
}
function showPost(id){const p=findPost(id);if(p)viewStoredPost(p)}
function library(){
 const filters={all:'Tất cả bài viết',draft:'Bản nháp',review:'Chờ duyệt',scheduled:'Lịch đăng',done:'Đã đăng hoặc gửi',images:'Hình ảnh'}
 const rows=items().filter(matchLibrary).filter(p=>libraryFilter==='all'||p.state===libraryFilter||(libraryFilter==='scheduled'&&p.state==='remind')).sort((a,b)=>(b.updated||0)-(a.updated||0))
 return `<div class="card pad stack">${head('Nội dung đã lưu',op('new','Tạo bài mới','plus','btn primary'))}
 <div class="tabs">${Object.entries(filters).map(([k,v])=>op('filter:'+k,v,'',libraryFilter===k?'chip active':'chip')).join('')}</div>
 ${libraryFilter==='images'?'':librarySearch()}
 ${libraryFilter==='images'?imageGrid():`<div id="libraryRows">${rows.map(postRow).join('')||empty('Chưa có bài viết trong mục này.','new','Soạn bài viết')}</div>`}</div>`
}
function imageGrid(pick=false){
 return !state.images.length?empty('Chưa có thiết kế nào trong kho.','go:design','Tạo ảnh mới','image'):`<div class="image-grid">${state.images.map(p=>`<div class="stored"><img src="${p.src}" alt=""><strong class="truncate">${esc(p.title)}</strong><div class="wrap gap6">${op('useImg:'+p.id,'Dùng cho bài','','btn sm soft')}${pick?'':ib('dlImg:'+p.id,'download','Tải ảnh')+ib('deleteImg:'+p.id,'trash','Xóa ảnh')}</div></div>`).join('')}</div>`
}
function calendar(){
 const list=items().filter(matchCalendar).filter(p=>p.at&&(!calDay||p.at.startsWith(calDay))).sort((a,b)=>a.at.localeCompare(b.at))
 const dates=[...new Set(list.map(p=>p.at.slice(0,10)))]
 return `<div class="card pad stack">${head('Kế hoạch đăng bài',op('wk:open','Lập lịch 7 ngày','calendar-range','btn primary'))}
 <div class="wrap">${op('addEvent','Thêm lịch','plus','btn sm')}${op('cal:','Tất cả','','chip'+(!calDay?' active':''))}${[0,1].map(i=>op('cal:'+day(i),dateLabel(day(i)),'','chip'+(calDay===day(i)?' active':''))).join('')}<input aria-label="Lọc theo ngày" type="date" id="calDay" value="${calDay}">${filterPicker("calChannel",calChannel)}${op("dp:exportCal","Xuất lịch","download","btn sm")}</div>
 ${line('Giờ Việt Nam (GMT+7). Mục “Nhắc đăng” cần bạn tự đăng. Lịch tự động chỉ có hiệu lực khi Facebook xác nhận.')}
 ${dates.map(d=>`<div><h3>${dateLabel(d)}${d===day()||d===day(1)?' · '+d.split('-').reverse().join('/'):''}</h3>${list.filter(p=>p.at.startsWith(d)).map(postRow).join('')}</div>`).join('')||empty('Chưa có lịch cho ngày đã chọn.','addEvent','Thêm lịch','calendar-days')}</div>`
}
function chooseEvent(){
 readDraft()
 const list=items().filter(p=>['draft','review'].includes(p.state))
 modal('Chọn bài để lên lịch',`<div class="wrap">${op('new','Soạn bài mới','plus','btn primary')}${draft.text?op('schedule','Bài đang soạn','square-pen'):''}</div><div>${list.map(p=>postRow(p).replace('data-act="post:', 'data-act="scheduleId:')).join('')||'<p class="muted">Bạn cần soạn nội dung trước khi lên lịch.</p>'}</div>`)
}
const thumbPhotos=['',...photos]
const themeNames={mint:'Xanh ngọc',orange:'Cam',night:'Đêm'}
function designer(){
 return `<div class="cols design"><section class="card pad stack">${head('Tùy chỉnh thiết kế',pill('Ryo','green'))}
 ${field('Tiêu đề trên ảnh',textInput('dtitle',design.title,'Giao hàng tận nơi',55))}
 ${field('Dòng mô tả',textInput('dsubtitle',design.subtitle,'Thông điệp cho khách hàng',85))}
 <div class="field"><span>Kích thước</span><div class="wrap gap6">${[['square','Vuông 1:1'],['story','Tin 9:16'],['wide','Ngang 1,91:1']].map(([k,v])=>op('size:'+k,v,'',design.format===k?'chip active':'chip')).join('')}</div></div>
 <div class="field"><span>Màu chủ đạo</span><div class="wrap gap6">${Object.entries(themeNames).map(([k,v])=>`<button class="chip ${design.theme===k?'active':''}" data-act="theme:${k}"><i class="swatch ${k}"></i>${v}</button>`).join('')}</div></div>
 <div class="field"><span>Hình minh họa</span><div class="wrap gap6">${thumbPhotos.map((src,i)=>`<button class="pic ${design.photo===src?'active':''}" data-act="photo:${i}" aria-label="${['Nhân viên giao hàng','Cà phê','Đồ ăn','Bưu kiện'][i]}"><img src="${asset(src||'./assets/courier.png')}" alt=""></button>`).join('')}${ib('uploadDesign','upload','Tải ảnh của bạn')}</div></div>
 <div class="wrap">${op('uploadDesign','Dùng ảnh riêng','image-plus','btn sm')}${can('openai')?op('imageAI','Tạo nền bằng AI','sparkles','btn sm soft'):op('dp:imagePrompt','Dùng ChatGPT Plus','sparkles','btn sm soft')}</div>
 <p class="small">Ảnh minh họa dùng thử. Hãy kiểm tra hình ảnh và nhận diện thương hiệu trước khi đăng.</p>
 </section><section class="card pad stack">${head('Xem trước',op('storeImg','Lưu vào kho','save','link'))}<div class="poster-box"><canvas id="poster" aria-label="Bản thiết kế cho Ryo"></canvas></div>
 <div class="wrap center">${op('download','Tải PNG','download')}${op('attach','Dùng cho bài viết','image-plus','btn primary')}</div></section></div>`
}
async function draw(){let el=$('#poster');if(!el)return;await drawRyoPoster(el,{...design,profile:state.profile});return el}
function uploadImage(fn){
 const f=document.createElement('input');f.type='file';f.accept='image/png,image/jpeg,image/webp'
 f.onchange=async()=>{const file=f.files[0];if(!file)return
 try{
 if(file.size>12*1024*1024)throw Error()
 const b=await createImageBitmap(file);const c=document.createElement('canvas'),s=Math.min(1,1800/Math.max(b.width,b.height));c.width=b.width*s;c.height=b.height*s;let ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(b,0,0,c.width,c.height);b.close()
 fn(c.toDataURL('image/jpeg',.9))
 }catch{notify('Hãy dùng ảnh JPEG, PNG hoặc WebP dưới 12 MB.')}
 };f.click()
}


const replies=new Map()
let nextReply=null,renderedThread=null,syncSerial=0
function lockSession(){
 key='';syncSerial++;realMessages=[];renderedThread=null;status={...status,authenticated:false}
 replies.clear();nextReply=null;reviewedPost=null
}
function reviewedThread(){
 const latest=currentThread()
 if(!renderedThread||!latest||renderedThread.id!==latest.id||latest.live!==renderedThread.live||latest.at!==renderedThread.at){
  throw Error('Hội thoại đã thay đổi. Hãy mở lại để xem tin mới nhất trước khi trả lời.')
 }
 return renderedThread
}
async function sync(){
 if(!can('facebookMessages')){realMessages=[];return}
 const sessionKey=key,seq=++syncSerial
 const {messages}=await api('messages'),groups={}
 if(sessionKey!==key||seq!==syncSerial||!can('facebookMessages'))return
 for(const msg of messages){const group=groups[msg.senderId]??=[];group.push(msg)}
 realMessages=Object.entries(groups).map(([sender,arr])=>{
 const msg=arr.filter(m=>m.direction==='in').at(-1),last=arr.at(-1)
 return msg&&{id:'fb'+sender,channel:'Facebook',at:Date.parse(last.at),name:msg.name,question:msg.text,live:msg.id,history:arr,done:last.direction==='out',answer:last.direction==='out'?last.text:''}
 }).filter(Boolean)
}
const currentThread=()=>threads().find(t=>t.id===selected)
function inbox(){
 const ts=threads(), active=currentThread()||ts[0]
 selected=active?.id||'';renderedThread=active
 return `<div class="inbox"><section class="card"><div class="between box-head"><h2>Hội thoại</h2><div class="row gap6">${can('facebookMessages')?ib('sync','refresh-cw','Làm mới'):''}${op('manualQ','Nhập tin','plus','btn primary sm')}</div></div><div class="rows chat-list">${ts.map(threadRow).join('')||empty('Nhập câu hỏi từ Facebook hoặc Zalo để soạn trả lời.','manualQ','Nhập câu hỏi')}</div></section>
 <section class="card pad stack chat-detail">${active?chat(active):empty('Chọn một hội thoại để bắt đầu tư vấn.','manualQ','Thêm câu hỏi','messages-square')+op('qr:open','Kho trả lời nhanh','message-square-text','btn soft')}</section></div>`
}
function chat(t){
 const id=t.live||t.id
 const history=t.history||[{text:t.question,direction:'in'},...(t.answer?[{text:t.answer,direction:'out'}]:[])]
 return `<div class="between"><div class="row">${avatar(t)}<div><h3>${esc(t.name)}</h3><small>${esc(channelTitle(t))} · ${dateLabel(local(t.at))} ${local(t.at).slice(11)}</small></div></div><div class="row gap6">${pill(t.demo?'Mẫu':t.live?'Messenger':'Nhập tay',t.live?'blue':'')}${!t.live?ib('deleteThread:'+t.id,'trash','Xóa hội thoại'):''}</div></div>
 <div class="conversation">${history.slice(-12).map(m=>`<div class="bubble ${m.direction==='out'?'mine':''}">${esc(m.text)}</div>`).join('')}</div>
 <div class="between"><h3>Soạn trả lời</h3>${modePill()}</div>
 <div class="wrap">${select('replyTone',tones,'Thân thiện')}${!t.demo?op('ct:thread','Lưu khách','contact-round','btn'):''}${op('qr:open','Trả lời nhanh','message-square-text')}${op('suggest','Gợi ý trả lời','sparkles','btn soft')}</div>
 ${ta('reply',replies.get(id)??(!t.done&&!t.live?ryoCopy.reply({prompt:t.question,profile:state.profile,channel:t.channel}):''),'Nhập câu trả lời hoặc chọn Gợi ý trả lời…',5,2000)}
 <div class="wrap">${op('copyReply','Sao chép','copy')}${t.live?op('reviewReply','Duyệt gửi','send','btn primary'):op('handled',t.done?'Mở lại':'Đã xử lý','check-check','btn primary')}</div>
 ${line(t.live?'Chỉ gửi khi bạn xác nhận. Đơn hàng, khiếu nại và hoàn tiền cần nhân viên kiểm tra.':t.demo?'Tin nhắn mẫu để luyện tư vấn. Đánh dấu đã xử lý sẽ lưu lời đáp tại đây.':'Sao chép rồi tự gửi qua '+t.channel+'. Nút “Đã xử lý” chỉ cập nhật trạng thái trên máy này.')}
 `
}
function manualQ(q=''){
 modal('Nhập câu hỏi của khách',`<p class="muted">Dán nội dung tin nhắn cần trả lời. Xóa tên thật, địa chỉ, số điện thoại, mã đơn và thông tin nhạy cảm trước khi lưu.</p>
 ${field('Kênh nhận tin',select('qchannel',['Zalo','Facebook'],'Zalo'))}<div id="qTargetBox">${targetPicker('qTarget','Zalo')}</div>${field('Tên gợi nhớ',textInput('qname','','Ví dụ, Khách hỏi phí',50))}${field('Nội dung tin nhắn',ta('question',q,'Khách cần hỗ trợ điều gì?',4))}
 <div class="wrap">${sampleQuestions.map((x,i)=>op('sampleQ:'+i,['Hỏi phí','Giờ hoạt động','Cách đặt đơn'][i],'','chip')).join('')}</div>
 ${op('addQ','Tạo hội thoại','message-circle','btn primary')}`)
}
function assistant(){
 return `<section class="card pad stack assistant">${head('<span class="row">'+icon('sparkles',22)+'Ryo AI</span>',modePill())}
 ${can('openai')?line('Yêu cầu và thông tin công khai của chi nhánh sẽ được gửi đến OpenAI. Xóa thông tin riêng trước khi hỏi.'):line('Chưa kết nối OpenAI. Trợ lý đang dùng mẫu soạn bài, thiết kế, lịch và câu trả lời có sẵn. '+op('go:settings','Xem kết nối','','link'))}
 <div class="conversation" id="history">${assistHistory.length?assistHistory.map(m=>`<div class="bubble ${m.me?'mine':''}">${esc(m.text)}</div>`).join(''):'<div class="bubble">Bạn muốn chuẩn bị nội dung gì cho '+esc(fullName())+' hôm nay?</div>'}</div>
 ${lastOutput?`<div class="wrap">${op('copyAnswer','Sao chép','copy','btn sm')}${op('useAnswer','Chuyển sang bài viết','square-pen','btn sm soft')}${op('clearChat','Xóa trao đổi','trash','btn sm')}</div>`:''}
 <div class="wrap gap6">${askSamples.map((v,i)=>op('tip:'+i,v,'','chip')).join('')}</div>
 <form id="ask" class="ask">${icon('sparkles',21)}<input maxlength="1600" aria-label="Yêu cầu" placeholder="Nhập yêu cầu của bạn…" value="${esc(query)}"><button class="ic send" aria-label="Gửi yêu cầu">${icon('send',18)}</button></form></section>`
}
let asking=false
async function ask(q){
 if(asking)return
 if(!q){go('assistant');$('#ask input').focus();return}
 let norm=q.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d')
 if(/tao don|phat don|moi nhan don/.test(norm)){go('offers');return}
 if(/phan quyen|quan ly nhom/.test(norm)){go('teams');return}
 if(/hoa hong|chia phi/.test(norm)){go('commission');return}
 if(/dieu phoi|shipper|cham cong|don ngoai|van don|tai xe/.test(norm)){go('fleet');return}
 if(/thong bao|notify/.test(norm)){go('push');return}
 if(/ca ngay|ngay mai|ke hoach|lich noi dung|goi y lich dang/.test(norm)){planDate=(norm.includes('hom nay')||norm.includes('trong ngay'))?day():day(1);go('daily');return}
 if(/(thiet ke|tao|ve|lam) (mot )?(hinh|anh|poster|banner)/.test(norm)){
 design.title=q.replace(/^.*?(hình ảnh|hình|ảnh|poster|banner)\s*/i,'').slice(0,55)||'Giao hàng tận nơi'
 go('design');notify('Đã đưa tiêu đề vào mẫu. Bạn có thể thay nền và màu.');return
 }
 if(/(tra loi|tu van|phan hoi) (cho )?(khach|tin nhan)/.test(norm)){manualQ(q.replace(/^(trả lời|tư vấn|phản hồi)\s+(cho\s+)?(khách|tin nhắn)\s*[:,-]?\s*/i,''));return}
 if(/^(len |tao |xem )?lich dang/.test(norm)){go('calendar');return}
 if(!can('openai')&&/(viet|soan|dang|tao) (mot |1 )?(bai|content|noi dung|quang cao|caption)/.test(norm)){
 keepUnfinished();draft={...emptyPost(),prompt:q,channel:norm.includes('zalo')?'Zalo':'Facebook'}
 draft.text=ryoCopy.post({...draft,profile:state.profile});draft.variant++;go('compose');return
 }
 lastPrompt=q;query='';asking=true
 assistHistory.push({text:q,me:true})
 go('assistant')
 $('#history')?.insertAdjacentHTML('beforeend','<div class="bubble">Đang chuẩn bị gợi ý…</div>')
 try{
 if(can('openai'))lastOutput=(await ai('assistant',q)).text
 else if(/lich|ke hoach|y tuong|lam gi/.test(norm))lastOutput=`Gợi ý cho ${fullName()}\n\n07:00 · Facebook — Gợi ý đặt cà phê buổi sáng.\n10:30 · Zalo — Rủ nhóm văn phòng chọn món trưa.\n17:00 · Facebook — Nhắc các shop chuẩn bị đơn giao chiều.\n\nĐây là kế hoạch tham khảo. Bạn hãy chọn bài phù hợp với dịch vụ thực tế rồi mở Lịch đăng bài để hẹn giờ.`
 else lastOutput=ryoCopy.reply({prompt:q,profile:state.profile,fallback:'Bản dùng mẫu hỗ trợ viết bài, thiết kế ảnh và tư vấn. Hãy thử một gợi ý bên dưới hoặc dùng bản máy chủ có kết nối OpenAI để hỏi tự do.'})
 assistHistory.push({text:lastOutput})
 }catch(e){lastOutput='';assistHistory.push({text:e.message})}
 finally{asking=false;if(route==='assistant')render()}
}
const connection=(name,active,desc,img)=>`<div class="connect"><div class="row">${img}<b>${name}</b></div>${pill(active==null?'Thủ công':active?'Đã cấu hình':'Chưa kết nối',active?'green':'')}<p>${desc}</p></div>`
function settings(){
 const p=state.profile
 return `<div class="cols"><div class="stack"><section class="card pad stack">${head('Hồ sơ chi nhánh')}
 <p class="muted">Dùng thông tin công khai để soạn bài, làm ảnh và tư vấn.</p>
 <div class="fields">${field('Tên thương hiệu',textInput('pname',p.name,'Ryo',30))}${field('Khu vực',textInput('parea',p.area,'Giồng Riềng',60))}</div>
 <div class="fields">${field('Giờ hoạt động',textInput('phours',p.hours,'06:00 – 22:00',32))}${field('Số liên hệ',textInput('pphone',p.phone,'Số điện thoại',20))}</div>
 ${field('Dịch vụ thực tế',textInput('pservices',p.services,'Giao hàng',350))}
 ${field('Bảng phí đã xác nhận',ta('ppricing',p.pricing,'Để trống nếu cần hỏi điểm nhận và giao trước khi báo phí',3,1500))}
 ${field('Thông tin công khai bổ sung cho AI',ta('pnotes',p.notes,'Ví dụ, điều kiện áp dụng ưu đãi đã được duyệt',3,1500))}
 ${op('saveSettings','Lưu hồ sơ','save','btn primary')}</section>${accountsPanel()}</div>
 <div class="stack">${op('go:channels','Kiểm tra trước khi kết nối','plug','btn soft')}${recoveryPanel()}${storagePanel()}<section class="card pad stack">${head('Kết nối dịch vụ',ib('status','refresh-cw','Kiểm tra cấu hình'))}
 ${status.requiresAdmin?status.authenticated?`<div class="between">${pill('Đã mở khóa','green')}${op('logout','Khóa phiên','lock-keyhole','link')}</div>`:`<div class="stack">${field('Khóa quản trị của máy chủ','<input type="password" id="admin" autocomplete="off">')}${op('login','Mở khóa phiên','lock-keyhole','btn primary')}</div>`:''}
 ${connection('OpenAI',status.openai,'Soạn nội dung và tạo ảnh qua API. Chi phí tính riêng với gói ChatGPT.',icon('sparkles',19))}
 ${connection('Fanpage Facebook',status.facebook,'Đăng bài nội dung nếu đã cấu hình. Đơn giao hàng: dán tin khách vào Tạo đơn. Tự nhận Messenger cần app Meta — hỏi trước khi mở.',net('Facebook'))}
 ${connection('Zalo cá nhân',null,'Sao chép bài, tải ảnh để đăng. Đơn giao hàng: dán tin khách vào Tạo đơn. Zalo OA tự kéo tin cần tài khoản Official — hỏi trước khi mở.',net('Zalo'))}
 ${line('Đây là bản dùng mẫu. Bạn có thể tải phần mềm trong Hướng dẫn để cài kết nối trên máy chủ riêng. Không nhập mật khẩu Facebook hay Zalo vào đây.')}
 ${op('go:help','Hướng dẫn cài đặt và tải phần mềm','book-open','link')}</section>
 <section class="card pad stack">${head('Dữ liệu trên máy này')}<p class="muted">Hãy tải tệp sao lưu trước khi đổi máy hoặc xóa dữ liệu trình duyệt. Bản đầy đủ chứa cả danh bạ, sổ thu chi và hội thoại nhập tay. Hãy giữ kín tệp này.</p>
 <div class="wrap">${op('toggleDemo',state.demo?'Ẩn dữ liệu mẫu':'Hiện dữ liệu mẫu','eye','btn sm')}${op('backup','Tải bản sao','download','btn sm')}${op('restore','Phục hồi','upload','btn sm')}</div></section></div></div>`
}
function help(){
 const sections=[
 ['Báo đơn mới','Shipper đăng nhập, mở Báo đơn mới, chọn Bật chuông để nghe khi trang mở. Để nhận thông báo khi khóa màn hình, chọn Bật báo nền, cho phép thông báo rồi bấm Gửi thử. Dùng Chrome trên Android hoặc thêm trang vào Màn hình chính từ Safari trên iPhone từ iOS 16.4. Thông báo có thể đến trễ, luôn mở trang để kiểm tra trước khi đi giao.'],
 ['Tổng quan điều hành','Trong Điều hành, mở Tổng quan để xem số: trong ca, rảnh, bận, đi ngoài, đơn Ryo, đơn ngoài, doanh thu hôm nay (cước Ryo + phí ngoài, không gồm COD). Tên shipper nằm riêng ở Trạng thái shipper — bấm tên để mở Điều phối. Chỉ hôm nay. Chốt tiền ở Đối soát, cộng sổ tuần tháng ở Bảng kê.','glance','Xem tổng quan hôm nay'],
 ['Đối soát hai bên','Mở Đối soát để thấy từng shipper phải nộp COD và phí. Chốt một lần khi đã nhận đủ. Thiếu số liệu tách riêng, không gộp vào số phải nộp. Hệ thống không chuyển tiền.','receipts','Xem đối soát'],
 ['Bảng kê tuần tháng','Thường cộng sổ với shipper theo ngày, tuần hoặc tháng. Mở Bảng kê, chọn Ngày, Tuần (7 ngày gần nhất), Tháng (từ mùng 1) hoặc Từ ngày đến ngày. Bảng tổng từng người: đơn app Ryo, đơn VP giao, đơn tự đi, COD, phí VP, phí tự đi, đã thu, còn phải thu. Bấm chi tiết để thấy từng đơn. In hoặc CSV tổng / CSV chi tiết. Thiếu số liệu tách riêng. Tổng quan vẫn chỉ hôm nay. Chốt tiền vẫn ở Đối soát.','report','Mở bảng kê'],
 ['Ca làm việc','Tạo ca trống theo khung giờ, đặt tên ca (Ca sáng, Ca tối), rồi gắn shipper khi cần, hoặc duyệt ca do shipper đăng ký. Lịch dự kiến tách riêng với giờ thực tế vào và kết thúc ca.','shifts','Xem ca'],
 ['Sổ thu chi','Nhập từng khoản thực thu, thực chi. COD là tiền thu hộ. Phần phân tích đơn và dự tính công được tính riêng để tránh cộng trùng.','cashbook','Thu chi và tổng kết'],
 ['Nhật ký điều phối','Tra lại 500 thao tác gần nhất theo người thực hiện và thời gian. Bản đối chiếu máy chủ không gồm mã đăng nhập hoặc ghi chú riêng của đơn.','history','Xem nhật ký'],
 ['Khách hàng','Chỉ lưu thông tin khách cho phép. Đặt lịch hẹn và kiểm tra trong Việc hôm nay. Danh bạ nằm trên trình duyệt và tệp sao lưu đầy đủ.','customers','Mở danh bạ'],
 ['Việc hôm nay','Xem lịch đến hạn, câu hỏi chưa xử lý và bài chờ duyệt trên thiết bị này. Chọn một kênh để lọc. Mở từng bài để chép nội dung, tải ảnh hoặc đổi giờ. Chỉ xác nhận hoàn tất sau khi bạn đã tự đăng hoặc gửi.','today','Xem việc hôm nay'],
 ['Lập lịch 7 ngày','Chọn ngày bắt đầu, số ngày, kênh và tài khoản. Xem trước rồi chọn các bài muốn lưu. Bài mới chờ bạn duyệt, chưa tự đăng. Mở Nội dung mỗi ngày để duyệt theo ngày.','daily','Chọn lịch'],
 ['Trả lời nhanh','Mở Hộp thư, chọn Trả lời nhanh để dùng câu có sẵn hoặc lưu mẫu của bạn. Mẫu trả lời dùng chung cho chi nhánh nên tránh ghi thông tin khách. Nội dung được chèn vào ô soạn để bạn kiểm tra.','inbox','Mở hộp thư'],
 ['Chuẩn bị kết nối','Đặt tên Fanpage và Zalo dùng trong nội bộ. Xem những gì đã sẵn sàng và việc còn cần làm cho từng kênh. Không cần nhập thông tin đăng nhập.','channels','Chuẩn bị kênh'],
 ['Ưu tiên shipper ít đơn','Mặc định trong 20 giây đầu, những shipper rảnh có ít đơn hoàn tất nhất trong đội được chọn sẽ được nhận trước. Tính cả đơn Ryo và đơn ngoài ghi nhận hôm nay theo giờ Việt Nam. Nếu tất cả bằng nhau hoặc không còn ai trong nhóm ưu tiên đang rảnh, đơn mở ngay cho cả đội được chọn. Bỏ chọn ưu tiên để phát đồng thời.'],
 ['Phí shipper nộp Ryo','Khi tạo đơn, chọn Tiền để nhập số đồng hoặc Phần trăm để tính trên cước khách trả shipper. Ví dụ với cước 25.000 ₫, phí 10% là 2.500 ₫ và shipper còn 22.500 ₫. Nhập 0 nếu miễn phí. Chọn Chốt sau để xác nhận ở Đơn ngoài khi đã giao xong. Hai mức phí tự nhận và bảng giá km cài ở Bảng giá. Hoa hồng quản lý tính riêng trên phí nộp Ryo.'],
 ['Tạo đơn','Trong Điều hành shipper, chọn Tạo đơn. Đơn quản lý tạo trên /quan-ly cũng hiện ở đây — lọc Quản lý tạo. Có thể dán tin Fanpage hoặc Zalo để điền SĐT và khu vực, rồi kiểm tra trước khi tạo. Chưa kết nối app Meta/Zalo tự nhận tin. Chọn cả đội hoặc một nhóm có shipper rảnh. Có thể chọn một người để giao thẳng, hoặc để ai nhận trước sẽ giữ đơn. Chỉ ghi khu vực ở hai ô lấy và giao. Bắt buộc nhập SĐT người gửi và SĐT người nhận. Nhập số km để hiện cước từ Bảng giá. Shipper rảnh chỉ thấy khu vực; số điện thoại hiện trên đơn sau khi nhận hoặc khi được giao thẳng. Thông tin khác để trong ghi chú riêng. Có thể Sửa đơn khi còn chờ nhận hoặc đang giao, hoặc Xóa đơn để gỡ hẳn khỏi danh sách. Trang shipper cần mở, có mạng và đang ở trạng thái Rảnh để thấy đơn. Có thể sao chép lời nhắn gửi qua Zalo. Khi giao xong, bấm Hoàn tất để ghi đúng một đơn và tính phí. Không cần tự báo thêm chuyến ngoài. Đơn hủy hoặc hết hạn không tính phí.'],
 ['Phân quyền điều phối','Trong Điều hành shipper, chọn Phân quyền. Thêm quản lý, đánh dấu shipper được phép xem và từng thao tác cho phép. Để trống các quyền nếu chỉ cho xem. Quyền xem tổng hoa hồng cá nhân mặc định tắt. Muốn chia sẻ, chọn đúng người trong mục Xem tổng hoa hồng cá nhân và kiểm tra lại trước khi lưu. Gửi riêng đường dẫn, tên nhóm và mật khẩu cho đúng quản lý. Dùng Thu hồi để ngừng truy cập hoặc đổi mật khẩu khi cần.','teams','Phân quyền cho quản lý'],
 ['Điều hành shipper','Thêm từng shipper bằng họ tên hiển thị, tên đăng nhập ngắn (ví dụ shipper1) và mật khẩu. Shipper gõ tên đăng nhập, không gõ họ tên. Có thể dùng chung mật khẩu văn phòng. Khi có đường dẫn cho nhóm, chia sẻ đường dẫn trang chấm công. Nếu lộ mật khẩu, hãy đổi ngay.','fleet','Quản lý shipper'],
 ['Đơn ngoài trong ca','Shipper bấm Đi đơn ngoài khi đi. Khi quay lại, chọn Rảnh và gõ số đơn của chuyến vừa xong (ô để trống, không mặc định 1; 0 nếu hủy). Số hiện trên Tổng quan theo từng người, Đơn ngoài (lọc Shipper tự đi) và Đối soát. Phí 0₫ đến khi văn phòng chốt Bảng giá. Tách COD và đơn văn phòng phát.','outside','Mở Đơn ngoài'],
 ['Vào ca và giao đơn','Shipper chọn Vào ca khi bắt đầu làm. Chọn người đang rảnh để giao đơn. Dùng mã vận đơn duy nhất, không nhập số điện thoại hoặc địa chỉ khách. Khi giao xong, kiểm tra phí và ghi nhận tiền thu hộ đã bàn giao. Chỉ thao tác khi đã dừng xe.','fleet','Mở điều phối'],
 ['Hoa hồng quản lý','Thêm người quản lý, chọn nhóm và mức chia. Kiểm tra phí theo từng chuyến ở Đơn ngoài. Mở Hoa hồng để xem shipper đã nộp bao nhiêu, số quản lý được hưởng và phần của Ryo. Chỉ xác nhận khi tiền đã giao nhận. Dùng báo cáo CSV hoặc sao chép bảng kê riêng cho từng người.','commission','Xem hoa hồng'],
 ['Chấm công và tính tiền','Xem lịch sử đổi trạng thái theo giờ Việt Nam và kiểm tra các ca chưa kết thúc. Tiền công là tạm tính theo đơn giá bạn nhập. Kiểm tra đơn thiếu phí và tiền thu hộ trước khi chốt. Dữ liệu shipper được lưu trực tuyến riêng, không nằm trong bản sao nội dung.','fleet','Xem bảng điều hành'],
 ['Chuẩn bị cả ngày trong một lần','Chọn ngày và chủ đề. Văn phòng soạn hai bài Facebook, hai bài Zalo, ba Story và một thông báo Ryo bằng mẫu trên máy. Bạn có thể sửa, bỏ mục không cần, tải ảnh, lưu và duyệt cả nhóm. Duyệt chỉ tạo lịch nhắc.','daily','Mở nội dung mỗi ngày'],
 ['Dùng ChatGPT Plus','Trong Nội dung mỗi ngày, nhấn Dùng ChatGPT Plus. Sao chép yêu cầu, dán vào ChatGPT, rồi đưa kết quả trở lại để xem, chỉnh sửa và lưu. Không cần nhập khóa API.','daily','Chuẩn bị yêu cầu'],
 ['Thông báo trên ứng dụng Ryo','Chọn mẫu, sửa tiêu đề và nội dung, xem thử trên màn hình điện thoại. Sao chép từng phần vào trang quản trị Ryo. Kiểm tra nhóm khách và giờ gửi trước khi thao tác trên Ryo.','push','Soạn thông báo'],
 ['Báo cáo kinh doanh','Nhập số liệu tổng theo ngày hoặc tải tệp CSV mẫu, điền số liệu và nhập lại. Xem đơn, doanh thu, chi phí theo khoảng ngày.','reports','Xem báo cáo'],
 ['Bắt đầu với hồ sơ chi nhánh','Kiểm tra giờ hoạt động, số liên hệ, loại hàng và bảng phí trong Cài đặt. Hãy để trống những thông tin chưa chắc chắn. Bài và hội thoại mẫu chỉ để thực hành.','settings','Mở cài đặt'],
 ['Soạn bài Facebook hoặc Zalo','Chọn chủ đề, kênh đăng và giọng văn. Bạn có thể sửa bản nháp, đính kèm ảnh, chọn Xem trước rồi sao chép hoặc lên lịch. Với Zalo cá nhân, tải ảnh và dán nội dung vào Nhật ký để tự đăng.','compose','Soạn bài viết'],
 ['Làm ảnh cho chi nhánh','Nhập tiêu đề ngắn, chọn khổ ảnh, màu và hình minh họa. Bấm Tải PNG để lưu về máy, hoặc Dùng cho bài viết để đính kèm. Mẫu logo, nhân vật và ảnh chỉ mang tính minh họa. Cần đối chiếu quy chuẩn nhượng quyền trước khi đăng.','design','Thử thiết kế'],
 ['Theo dõi lịch mỗi ngày','Lịch dùng giờ Việt Nam. Mở ứng dụng để xem các bài chờ duyệt hoặc cần tự đăng. Chỉ bài hẹn thành công trên Facebook mới được Meta lên lịch tự động.','calendar','Xem lịch'],
 ['Tư vấn khách hàng','Chọn Nhập tin để dán câu hỏi đã bỏ thông tin cá nhân. Nhấn Gợi ý trả lời, kiểm tra rồi sao chép và gửi qua kênh phù hợp. Ứng dụng chưa kết nối hệ thống đơn hàng Ryo. Với đơn trễ, thất lạc hoặc khiếu nại, hãy kiểm tra trong Ryo và giao nhân viên xử lý.','inbox','Mở hộp thư']]
 return `<div class="cols"><section class="card pad stack">${head('Một ngày làm việc cùng Ryo')}${sections.map(([t,d,a,l],i)=>`<div class="instruction"><h3>${i+1}. ${t}</h3><p>${d}</p>${more(a,l)}</div>`).join('')}</section>
 <div class="stack"><section class="card pad stack"><img src="${asset('./assets/courier.png')}" class="help-art" alt=""><h2>Cài phần mềm trên máy riêng</h2>
 <p>Gói đầy đủ có mã nguồn Văn phòng và trang shipper, công cụ chạy thử trên máy và hướng dẫn kết nối. Không kèm khóa bí mật hoặc dữ liệu vận hành. Đọc tệp DOC-TRUOC.txt sau khi giải nén.</p>
 ${downloadPanel()}
 <p class="muted">Khi dùng bản riêng, hãy để kỹ thuật viên cấu hình OpenAI API, Fanpage và máy chủ HTTPS cho Messenger. Chỉ bật khi có quyền của chi nhánh. Không cần cung cấp mật khẩu cho ứng dụng.</p>
 ${line('Chi phí API tách riêng với gói ChatGPT. Bản dùng thử có sẵn mẫu tiếng Việt và trình làm ảnh để bạn bắt đầu.')}</section></div></div>`
}


let pendingRestore
function parseBackup(raw){
 if(raw.format!=='ryo-1'||!raw.profile||![raw.posts,raw.images,raw.threads].every(Array.isArray))throw Error()
 const fields=(obj,defaults)=>Object.fromEntries(Object.entries(defaults).map(([k,v])=>[k,typeof obj[k]==='string'?obj[k]:v]))
 const img=s=>typeof s==='string'&&(photos.includes(s)||/^data:image\/(jpeg|png);base64,[a-zA-Z0-9+/]+=*$/.test(s))?s:''
 const validDate=s=>/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s)&&Number.isFinite(Date.parse(s))
 const profile=fields(raw.profile,profileDefault)
 if(!profile.name||!profile.area)throw Error()
 const posts=raw.posts.map(p=>({...emptyPost(),...fields(p,{title:'',text:'',prompt:''}),image:img(p.image),tone:tones.includes(p.tone)?p.tone:tones[0],...fields(p,{subtitle:'',account:''}),channel:['Facebook','Zalo','Story','Ryo'].includes(p.channel)?p.channel:'Facebook',group:/^\d{4}-\d\d-\d\d$/.test(p.group)?p.group:'',theme:['mint','orange','night'].includes(p.theme)?p.theme:'mint',format:['square','story','wide'].includes(p.format)?p.format:'square',photo:photos.includes(p.photo)?p.photo:'',at:validDate(p.at)?p.at:'',state:['done','review','remind','scheduled'].includes(p.state)?p.state:'draft',updated:Number.isSafeInteger(p.updated)&&p.updated>0?p.updated:0,...(typeof p.remoteId==='string'&&/^[0-9_]{1,100}$/.test(p.remoteId)?{remoteId:p.remoteId}:{}),demo:!!p.demo}))
 const images=raw.images.map(p=>({id:uid(),...fields(p,{title:'Ảnh'}),src:img(p.src)})).filter(p=>p.src)
 const threads=raw.threads.map(t=>({id:uid(),...fields(t,{name:'Khách',question:'',answer:'',account:''}),at:Number.isFinite(t.at)&&t.at>0&&t.at<=Date.now()?t.at:Date.now(),channel:t.channel==='Zalo'?'Zalo':'Facebook',demo:!!t.demo,done:!!t.done,photo:[1,2,3].map(i=>'./assets/avatar'+i+'.jpg').includes(t.photo)?t.photo:''}))
 const accounts=(Array.isArray(raw.accounts)?raw.accounts:[]).filter(a=>a&&['Facebook','Zalo'].includes(a.channel)&&typeof a.name==='string'&&a.name.trim()).map(a=>({id:uid(),channel:a.channel,name:a.name.trim().slice(0,60),default:!!a.default}))
 const snippets=raw.replies??[]
 if(!Array.isArray(snippets)||snippets.length>40||snippets.some(r=>!r||typeof r.title!=='string'||!r.title.trim()||r.title.length>80||typeof r.text!=='string'||!r.text.trim()||r.text.length>1500))throw Error('Mẫu trả lời không hợp lệ.')
 const savedReplies=snippets.map(r=>({id:uid(),title:r.title.trim(),text:r.text.trim()}))
 return {profile,images,posts,threads,demo:!!raw.demo,accounts,reports:parseReports(raw.reports),replies:savedReplies,customers:ryoContacts.parse(raw.customers),cashbook:parseCashbook(raw.cashbook)}
}
function restore(){
 const file=document.createElement('input');file.type='file';file.accept='.json'
 file.onchange=async()=>{
 try{
 if(!file.files.length)return
 if(file.files[0].size>120*1024*1024)throw Error()
 const fromFile=JSON.parse(await file.files[0].text())
 pendingRestore=parseBackup(fromFile)
 if(fromFile.localRecovery===1){
   pendingRestore.threads=state.threads;pendingRestore.customers=state.customers;pendingRestore.demo=state.demo
   pendingRestore.posts.push(...state.posts.filter(p=>p.demo))
   return confirmAction('Phục hồi bản sao nội bộ','Dữ liệu văn phòng và sổ thu chi sẽ được thay thế. Danh bạ, hội thoại và sổ điều phối giữ nguyên.','restoreConfirm','Thay dữ liệu',true)
 }
 confirmAction('Phục hồi bản sao','Hồ sơ, bài viết, mẫu trả lời, danh bạ, sổ thu chi, ảnh và câu hỏi trên thiết bị này sẽ được thay bằng dữ liệu trong tệp. Hãy lưu bản sao hiện tại trước khi tiếp tục.','restoreConfirm','Thay dữ liệu',true)
 }catch{notify('Tệp sao lưu không hợp lệ hoặc vượt quá 120 MB.')}}
 file.click()
}
function bell(){
 const due=agenda().filter(p=>p.at<=local()&&p.state==='remind')
 const n=ryoContacts.pending().length
 modal('Thông báo',`${globalThis.ryoOps?.bell()||''}${n?op('ct:due',n+' khách đến hẹn chăm sóc','contact-round','btn soft'):''}<div>${due.map(postRow).join('')}${review().map(postRow).join('')}${unread().map(threadRow).join('')||''}${!n&&!due.length&&!review().length&&!unread().length?empty('Không có bài hoặc tin nhắn đang chờ.','','','check-check'):''}</div>${state.demo?line('Có hiển thị dữ liệu mẫu. '+op('toggleDemo','Ẩn dữ liệu mẫu','','link')):''}`)
}
function needAI(){modal('Kết nối OpenAI',`<p>Máy chủ cần khóa API của OpenAI và khóa quản trị để tạo nền mới bằng AI. Bạn vẫn có thể dùng các mẫu ảnh, đổi màu hoặc tải ảnh riêng ngay bây giờ.</p><div class="wrap end">${op('close','Dùng mẫu')}${op('go:settings','Xem kết nối','plug','btn primary')}</div>`)}
const findPost=id=>items().find(x=>x.id===id)
const sameContent=(p,d)=>['text','image','prompt','channel','title','tone','account'].every(k=>(p[k]||'')===(d[k]||''))
function keepUnfinished(){
 const old=items().find(p=>p.id===draft.id)
 if(!draft.text.trim()&&!draft.image&&!draft.prompt.trim())return
 if(old&&sameContent(old,draft))return
 const title=draft.title.trim()||draft.text.trim().split('\n')[0].slice(0,70)||draft.prompt.trim().slice(0,70)||'Bản nháp có ảnh'
 state.posts.unshift({...draft,title,id:uid(),at:'',group:'',state:'draft',updated:Date.now(),demo:false})
 persist().then(ok=>notify(ok?'Bài đang soạn đã được giữ riêng trong Kho nội dung.':'Bản nháp chỉ được giữ tạm trên máy.'))
}
const pickPost=p=>{keepUnfinished();draft={...p};if(p.demo||p.remoteId||['scheduled','done'].includes(p.state)){draft={...draft,id:uid(),demo:false,state:'draft',at:'',group:'',remoteId:undefined}}}
const loadImage=id=>state.images.find(p=>p.id===id).src
const savedToast=s=>notify(saved?s:'Chỉ lưu tạm trong phiên này. Hãy tải bản sao trong Cài đặt.')
async function act(action){
 const [a,id]=action.split(':')
 readDraft()
 if(a==='ct')return ryoContacts.action(action)
 if(a==='bk')return recoveryAction(action)
 if(a==='wd')return workdayAction(action)
 if(a==='qr')return quickReplyAction(action)
 if(a==='wk')return weekAction(action)
 if(a==='dp')return planAction(action)
 if(a==='acc')return accountAction(action)
 if(a==='cl')return storageAction(action)
 if(a==='rp')return reportAction(action)
 if(a==='pu')return pushAction(action)
 switch(a){
 case 'guide':modal('Hướng dẫn kết nối','<div class="pre small">'+esc(globalThis.ryoGuide)+'</div>',true);break
 case 'go':return go(id)
 case 'close':return closeModal()
 case 'menu':document.body.classList.toggle('menu');break
 case 'account':modal('Quản trị chi nhánh',`<div class="row"><span class="initials">GR</span><div><h3>${esc(fullName())}</h3><p class="muted">${esc(prettyPhone(state.profile.phone))}</p></div></div>${op('go:settings','Hồ sơ và kết nối','settings')}${op('go:help','Hướng dẫn và tải phần mềm','book-open')}${key?op('logout','Khóa phiên','lock-keyhole'):''}`);break
 case 'bell':bell();break
 case 'demoInfo':modal('Dữ liệu dùng thử',line('Các ví dụ về bài đăng và khách hàng giúp bạn thử các chức năng. Đây là dữ liệu minh họa. Bạn có thể bật lại trong Cài đặt.')+op('toggleDemo','Ẩn dữ liệu mẫu','eye','btn primary'));break
 case 'toggleDemo':state.demo=!state.demo;selected='';await persist();render();notify(state.demo?'Đã hiện lại dữ liệu mẫu.':'Đã ẩn dữ liệu mẫu. Bạn có thể mở lại trong Cài đặt.');break
 case 'quick':
 if(id==='inbox'&&!threads().length){go(id);manualQ()}
 else if(id==='calendar'){go(id);chooseEvent()}
 else go(id)
 break
 case 'new':
 if((draft.image||draft.text||draft.prompt||draft.title)&&!items().some(p=>p.id===draft.id&&sameContent(p,draft)))return confirmAction('Tạo bài mới','Bản đang soạn có nội dung chưa lưu. Bạn có muốn bỏ nội dung này để tạo bài mới?','resetPost','Bỏ và tạo mới',true)
 case 'resetPost':draft=emptyPost();go('compose');break
 case 'idea':draft.prompt=ryoCopy.ideas[id];draft.variant=0;$('#prompt').value=draft.prompt;$('#prompt').focus();break
 case 'generate':{
 const ref=draft
 if(!ref.prompt.trim()){ $('#prompt').focus();throw Error('Bạn hãy nhập chủ đề hoặc chọn một gợi ý.') }
 const initialText=ref.text
 const result=can('openai')?(await ai('post',ref.prompt,{channel:ref.channel,tone:ref.tone})).text:ryoCopy.post({...ref,profile:state.profile})
 if(ref!==draft||ref.text!==initialText||$('#modal').open){
  state.posts.unshift({...ref,id:uid(),state:'draft',at:'',title:result.trim().split('\n')[0].slice(0,70),text:result,updated:Date.now()})
  await persist();savedToast('Bản gợi ý vừa tạo đã được lưu riêng vào Kho nội dung.');break
 }
 ref.text=result;ref.variant++
 if(route==='compose'&&draft===ref){$('#text').value=result;$('#length').textContent=result.length+' ký tự';$('#text').focus()}
 break}
 case 'save':await saveDraft(draft.at?(draft.state==='remind'?'remind':'review'):'draft',draft.at);if($('#title'))$('#title').value=draft.title;savedToast('Đã lưu bài trong Kho nội dung.');break
 case 'copy':await clipboard(draft.text);break
 case 'preview':preview();break
 case 'schedule':schedule();break
 case 'remind':await saveDraft('remind',timeValue());calDay=draft.at.slice(0,10);go('calendar');savedToast('Đã thêm lịch nhắc. Bạn cần tự đăng bài.');break
 case 'manual':confirmAction('Đã đăng thủ công?','Chỉ đánh dấu nếu bạn đã đăng bài này trên '+draft.channel+'. Thao tác này chỉ cập nhật kho nội dung.','done','Xác nhận đã đăng');break
 case 'done':await saveDraft('done',local());draft=emptyPost();libraryFilter='done';go('library');savedToast('Đã đánh dấu bài tự đăng.');break
 case 'approve':approve(false);break
 case 'approveAt':approve(true);break
 case 'publish':{
 if(!reviewedPost||reviewedPost.page!==status.facebookPageId)throw Error('Hãy duyệt lại bài trên đúng Trang.')
 const {snapshot,when}=reviewedPost
 let image=snapshot.image
 if(photos.includes(image))image=await new Promise(async(ok,bad)=>{try{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=bad;reader.readAsDataURL(await (await fetch(image)).blob())}catch(e){bad(e)}})
 const result=await api('publish',{confirmed:true,channel:'facebook',text:snapshot.text,image,...(when?{scheduledAt:when+':00+07:00'}:{})})
 const updated={...snapshot,remoteId:result.id,state:when?'scheduled':'done',at:when||local(),updated:Date.now(),demo:false}
 state.posts=[updated,...state.posts.filter(p=>p.id!==snapshot.id)];await persist()
 reviewedPost=null
 if(draft.id===snapshot.id)draft=draft.text===snapshot.text?emptyPost():{...draft,id:uid(),at:'',state:'draft'}
 libraryFilter=when?'scheduled':'done';go('library');notify(when?'Facebook đã xác nhận lịch đăng.':'Facebook đã nhận bài đăng.')
 break}
 case 'uploadPost':uploadImage(src=>{draft.image=src;render()});break
 case 'unattach':draft.image='';render();break
 case 'downloadPost':download(draft.image,'ryo.jpg');break
 case 'filter':libraryFilter=id;render();break
 case 'post':showPost(id);break
 case 'edit':if(findPost(id).channel==='Ryo')return pushAction('pu:edit:'+id);pickPost(findPost(id));go('compose');break
 case 'scheduleId':if(findPost(id).channel==='Ryo')return pushAction('pu:edit:'+id);pickPost(findPost(id));go('compose');if(draft.text.trim())schedule();else notify('Hãy soạn bài trước khi chọn thời gian.');break
 case 'copyId':await clipboard(findPost(id).text);break
 case 'downloadId':download(findPost(id).image,'ryo.jpg');break
 case 'deletePost':case 'deleteImg':case 'deleteThread':
 confirmAction('Xóa khỏi thiết bị?','Dữ liệu sẽ bị xóa khỏi trình duyệt này. Nội dung và lịch đã gửi đến Facebook, Zalo vẫn được giữ trên các kênh đó.','remove:'+a.slice(6)+'_'+id,'Xóa',true);break
 case 'remove':{const [type,target]=id.split('_'),group={Post:'posts',Img:'images',Thread:'threads'}[type];state[group]=state[group].filter(p=>p.id!==target);if(draft.id===target)draft=emptyPost();selected='';await persist();render();break}
 case 'cal':calDay=id;render();break
 case 'addEvent':chooseEvent();break
 case 'size':design.format=id;render();break
 case 'theme':design.theme=id;render();break
 case 'photo':design.photo=thumbPhotos[id];render();break
 case 'uploadDesign':uploadImage(src=>{design.photo=src;render()});break
 case 'imageAI':if(!can('openai'))return needAI();modal('Tạo ảnh nền bằng OpenAI',field('Mô tả ảnh nền',ta('imgPrompt','','Ví dụ, ly cà phê sữa đá trên bàn gỗ buổi sáng'))+line('Mỗi lần tạo ảnh có thể phát sinh chi phí API. Không nhập thông tin cá nhân.')+op('genImg','Tạo ảnh nền','sparkles','btn primary'));break
 case 'genImg':{const prompt=$('#imgPrompt').value.trim();if(!prompt)throw Error('Hãy mô tả hình ảnh bạn muốn.')
 design.photo=(await ai('image',prompt+'. Chỉ hình nền, không chữ.')).image;go('design');break}
 case 'download':download((await draw()).toDataURL('image/png'),'ryo-'+design.format+'.png');break
 case 'storeImg':state.images.unshift({id:uid(),title:design.title||'Ảnh Ryo',src:(await draw()).toDataURL('image/jpeg',.91)});await persist();savedToast('Đã lưu vào Kho nội dung → Hình ảnh.');break
 case 'attach':draft.image=(await draw()).toDataURL('image/jpeg',.91);go('compose');notify('Đã đính kèm ảnh vào bài viết.');break
 case 'pickImg':modal('Chọn ảnh trong kho',imageGrid(true),true);break
 case 'dlImg':download(loadImage(id),'ryo.jpg');break
 case 'useImg':draft.image=loadImage(id);go('compose');break
 case 'sync':await sync();render();notify('Đã làm mới hộp thư.');break
 case 'manualQ':manualQ();break
 case 'sampleQ':$('#question').value=sampleQuestions[id];break
 case 'addQ':{answerVariant=0;const question=$('#question').value.trim();if(!question)throw Error('Hãy nhập câu hỏi của khách.');selected=uid();state.threads.unshift({question,id:selected,at:Date.now(),name:$('#qname').value.trim()||'Khách mới',account:$('#qTarget')?.value||'',channel:$('#qchannel').value});await persist();go('inbox');if(innerWidth<850)$('.chat-detail').scrollIntoView({block:'start'});break}
 case 'thread':selected=id;answerVariant=0;go('inbox');if(innerWidth<850)$('.chat-detail').scrollIntoView({block:'start'});break
 case 'suggest':{
 const t=reviewedThread(),tone=$('#replyTone').value
 if(can('openai')){
 modal('Kiểm tra trước khi gửi đến AI',line('Hãy bỏ tên, địa chỉ, mã đơn, số điện thoại và các thông tin riêng khác. OpenAI sẽ nhận nội dung bên dưới cùng hồ sơ chi nhánh.')+field('Câu hỏi gửi đến OpenAI',ta('safeQ',t.question,'',5))+op('suggestAI','Soạn gợi ý','sparkles','btn primary'))
 }else{
 const text=ryoCopy.reply({prompt:t.question,profile:state.profile,tone,channel:t.channel,variant:answerVariant++})
 $('#reply').value=text;replies.set(t.live||t.id,text)
 }break}
 case 'suggestAI':{
 const t=reviewedThread(),text=(await ai('reply',$('#safeQ').value,{tone:$('#replyTone').value,channel:t.channel})).text
 replies.set(t.live||t.id,text);if(t===renderedThread&&$('#reply'))$('#reply').value=text;closeModal();break}
 case 'copyReply':await clipboard($('#reply').value);break
 case 'handled':{const t=currentThread();t.done=!t.done;if(!t.done&&t.answer)replies.set(t.id,t.answer);t.answer=t.done?$('#reply').value.trim():'';await persist();render();savedToast(t.done?'Đã đánh dấu xử lý. Chưa gửi ra ngoài.':'Đã mở lại hội thoại.');break}
 case 'reviewReply':{const t=reviewedThread(),text=$('#reply').value.trim();if(!text)throw Error('Chưa có câu trả lời.');nextReply={messageId:t.live,text,confirmed:true};modal('Gửi cho '+t.name+'?',`<div class="bubble">${esc(t.question)}</div><p class="pre">${esc(text)}</p>${op('sendReply','Duyệt và gửi Messenger','send','btn primary')}`);break}
 case 'sendReply':{
 const send=nextReply
 if(!send||send.messageId!==reviewedThread().live)throw Error('Vui lòng duyệt lại hội thoại.')
 await api('reply',send);replies.delete(send.messageId);nextReply=null;closeModal()
 try{await sync();render();notify('Messenger đã nhận tin nhắn.')}
 catch{notify('Messenger đã nhận tin nhắn. Chưa tải lại được hộp thư, vui lòng làm mới.')}
 break}
 case 'copyAnswer':await clipboard(lastOutput);break
 case 'useAnswer':keepUnfinished();draft={...emptyPost(),text:lastOutput,prompt:lastPrompt};go('compose');break
 case 'tip':return ask(askSamples[id])
 case 'clearChat':assistHistory=[];lastPrompt=lastOutput=query='';render();break
 case 'saveSettings':{const profile={...state.profile};for(const k in profile)profile[k]=$('#p'+k).value.trim()
 if(!profile.name||!profile.area||!profile.phone||!profile.hours)throw Error('Hãy nhập thương hiệu, khu vực, số liên hệ và giờ hoạt động.')
 if(!/^\+?[\d ()\-\.]{8,20}$/.test(profile.phone))throw Error('Hãy kiểm tra lại số điện thoại.')
 state.profile=profile;if(!planTemp?.custom)planTemp=null;await persist();render();savedToast('Đã lưu thông tin chi nhánh.');break}
 case 'login':{const token=$('#admin').value.trim(),res=await api('status',null,token);if(!res.authenticated)throw Error('Khóa quản trị chưa đúng hoặc máy chủ chưa sẵn sàng.');status=res;key=token;await sync();render();break}
 case 'logout':lockSession();go('settings');break
 case 'status':status=await api('status');await sync();render();notify('Đã kiểm tra cấu hình máy chủ.');break
 case 'backup':{const url=URL.createObjectURL(new Blob([JSON.stringify({format:'ryo-1',...state})],{type:'application/json'}));download(url,'ryo-'+day()+'.json');setTimeout(()=>URL.revokeObjectURL(url),5000);break}
 case 'restore':restore();break
 case 'restoreConfirm':if(pendingRestore){await installOfficeCopy(pendingRestore);pendingRestore=null;clearCloudRevision();render();savedToast('Đã khôi phục bản sao.')}break
 }
}
const onlineFleet='<section class="card pad stack"><h2>Điều hành shipper</h2><p>Chấm công và giao đơn cần kết nối với văn phòng trực tuyến. Dữ liệu về shipper và tiền công không được chép vào gói tải về.</p><div><a class="btn primary" href="https://van-phong.ryo.local/#fleet" target="_blank" rel="noopener noreferrer">Mở điều hành trực tuyến</a></div></section>'
function render(){
 closeModal();document.body.classList.remove('menu')
 nav()
 const view={customers:ryoContacts.page,today:workdayPage,channels:channelsPage,fleet:deviceEdition()?()=>onlineFleet:globalThis.fleetView,daily:planPage,push:pushPage,reports:reportPage,home:dashboard,assistant,compose:composer,design:designer,calendar,library,inbox,settings,help}[route]
 $('#content').innerHTML=(!saved?line('Trình duyệt chưa lưu được dữ liệu. Hãy tải bản sao trước khi đóng trang.'):'')+view()
 if(route==='fleet'&&!deviceEdition())globalThis.fleetInit()
 if(route==='daily')paintDaily()
 if(route==='design')draw().catch(e=>notify(e.message))
 const convo=$('.conversation');if(convo)convo.scrollTop=convo.scrollHeight
}
function go(k,update=true){
 const sub=['commission','outside','teams','offers','receipts','report','shifts','cashbook','history','orders','payroll','glance'].includes(k)
 if(!sub&&!Object.hasOwn(pages,k))k='home'
 if(update&&location.hash!=='#'+k)history.pushState(null,'','#'+k)
 if(sub)k='fleet'
 route=k;render();window.scrollTo(0,0)
}
function listen(){
 window.addEventListener('popstate',()=>{readDraft();go(location.hash.slice(1),false)})
 document.addEventListener('click',async e=>{
 const anchor=e.target.closest('a[href^="#"]')
 if(anchor){e.preventDefault();readDraft();go(anchor.hash.slice(1));return}
 const btn=e.target.closest('[data-act]')
 if(!btn||btn.disabled)return
 e.preventDefault()
 const action=btn.dataset.act,original=btn.innerHTML
 const busy=['cl:check','cl:write','cl:pull','dp:html','dp:zip','dp:export','suggestAI','generate','publish','sendReply','genImg','sync'].includes(action)
 if(busy){btn.innerHTML=icon('loader-circle',17)+'Đang xử lý…';btn.classList.add('loading')}
 btn.disabled=true
 try{await act(action)}catch(error){notify(error.message||'Vui lòng kiểm tra lại nội dung.')}
 finally{btn.disabled=false;if(busy){btn.innerHTML=action==='generate'&&draft.text?icon('sparkles',17)+'Viết lại':original;btn.classList.remove('loading')}}
 })
 document.addEventListener('input',e=>{
 const id=e.target.id
 if(route==='push')pushInput(e)
 if(id==='ct-search')ryoContacts.search(e.target.value)
 if(id==='libQuery'){libQuery=e.target.value;refreshLibrary()}
 if(['prompt','title','text','channel','tone'].includes(id)){readDraft();if(id==='prompt')draft.variant=0;if(id==='text')$('#length').textContent=draft.text.length+' ký tự'}
 if(['dtitle','dsubtitle'].includes(id)){design[id.slice(1)]=e.target.value;draw().catch(err=>notify(err.message))}
 if(id==='reply'&&renderedThread){const t=renderedThread;replies.set(t.live||t.id,e.target.value)}
 })
 document.addEventListener('change',e=>{try{
 const id=e.target.id
 if(route==='push')pushChange(e)
 if(route==='reports')Promise.resolve(reportInput(e)).catch(err=>notify(err.message))
 if(id==='wd-filter')filterWorkday(e.target.value)
 if(id==='calDay'){calDay=e.target.value;render()}
 if(id==='calChannel'){calChannel=e.target.value;render()}
 if(id==='libChannel'){libChannel=e.target.value;refreshLibrary()}
 if(id==='channel')$('#targetBox').innerHTML=targetPicker('postTarget',e.target.value)
 if(id==='qchannel')$('#qTargetBox').innerHTML=targetPicker('qTarget',e.target.value)
 if(route==='daily')planChange(e)
 }catch(err){notify(err.message)}})
 document.addEventListener('submit',e=>{e.preventDefault();if(e.target.id==='ask')ask(e.target.querySelector('input').value.trim()).catch(err=>notify(err.message))})
 document.addEventListener('keydown',e=>{if(e.key==='Escape')document.body.classList.remove('menu')})
}
async function start(){
 await openDB()
 if(db)scheduleRecovery(state)
 try{status=await api('status');await sync()}catch{status={}}
 listen();go(location.hash.slice(1),false)
 setInterval(async()=>{
 if(document.hidden||$('#modal').open)return
 if(can('facebookMessages')){
 try{await sync();nav();if(route==='inbox'){
 const live=currentThread()
 $('.chat-list').innerHTML=threads().map(threadRow).join('')||empty('Không có tin nhắn.','manualQ','Nhập tin')
 if(renderedThread?.live&&(live?.live!==renderedThread.live||live?.at!==renderedThread.at)&&!$('.newer')){
  $('.chat-detail').insertAdjacentHTML('afterbegin','<div class="newer">'+line('Hội thoại đã thay đổi. '+op('sync','Tải lại trước khi trả lời','refresh-cw','link'))+'</div>')
 }
}}catch{}
 }
 if(route==='today')refreshWorkday()
 if(route==='home'&&!$('#ask input')?.value&&document.activeElement!==$('#ask input'))render()
 },30000)
}
window.addEventListener('DOMContentLoaded',start,{once:true})

