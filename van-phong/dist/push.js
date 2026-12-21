/* Ryo branch notification editor. There is deliberately no send operation here. */
(() => {
  'use strict'
  const routeName = 'push'
  const target = 'https://tenant.ryo.com.vn/home/dashboard'
  const get = id => document.getElementById('pu-' + id)
  let draft, owner, dirty = false, pendingAction = '', filter = 'all', limit = 5
  const charCount = value => Array.from(value.normalize('NFC')).length
  const advisory = {title:40, text:110}
  const statusText = {done:'Đã gửi',remind:'Nhắc gửi',review:'Chờ duyệt',draft:'Bản nháp'}
  const statusClass = {done:'green',remind:'blue',review:'orange',draft:''}
  const savedPushes = () => state.posts.filter(p => p.channel === 'Ryo' && !p.demo)
  const lookup = id => savedPushes().find(p => p.id === id)
  const shortDate = s => s.slice(0,10).split('-').reverse().join('/')
  const pad = x => String(x).padStart(2,'0')

  function hours(){
    const text = String(state.profile.hours || '').trim()
    const m = text.match(/^(\d{1,2})(?:[:h](\d{2})?)?\s*(?:-|–|—|đến)\s*(\d{1,2})(?:[:h](\d{2})?)?$/i)
    if(!m || +m[1]>23 || +m[3]>24 || +(m[2]||0)>59 || +(m[4]||0)>59)return null
    const start = Number(m[1])*60+Number(m[2]||0), end=Number(m[3])*60+Number(m[4]||0)
    return start < end && end <= 1440 ? [start,end] : null
  }
  function nextSlot(){
    const [open,close] = hours() || [360,1320]
    const now = local().slice(11).split(':').map(Number)
    const soon = Math.max(open,Math.ceil((now[0]*60+now[1]+15)/15)*15)
    const mins = soon < close ? soon : open
    return day(soon<close?0:1)+'T'+pad(Math.floor(mins/60))+':'+pad(mins%60)
  }
  function templates(){
    const {name,area,hours:shift,phone} = state.profile
    const brand=name||'Ryo', place=area?' tại '+area:''
    return [
      ['Gửi hàng','Cần gửi đồ hôm nay?', 'Mở '+brand+' để đặt giao hàng'+place+'. Nhớ kiểm tra điểm lấy và điểm giao trước khi xác nhận nhé!'],
      ['Chủ shop','Shop vừa chốt đơn?', 'Gói hàng xong, mở '+brand+' để đặt giao cho khách. Đừng quên ghi chú nếu hàng cần giữ thẳng nhé.'],
      ['Giờ phục vụ','Khung giờ giao hàng của '+brand, brand+place+' hoạt động'+(shift?' trong khung giờ '+String(shift).replace(/^(từ\s+)/i,''):' theo giờ của chi nhánh')+'. Chọn giờ gửi hàng thuận tiện cho bạn nhé!'],
      ['Gửi quà','Có món quà muốn gửi?', 'Gói quà cẩn thận, thêm lời nhắn cho người nhận rồi mở '+brand+' để đặt giao'+place+' nhé.'],
      ['Phí giao','Cần kiểm tra phí giao hàng?', 'Chuẩn bị điểm lấy, điểm giao và loại hàng.'+(phone?' Gọi '+prettyPhone(phone)+' để '+brand+' hỗ trợ nhé!':' Liên hệ '+brand+' để được hỗ trợ nhé!')],
      ['Đặt đơn','Gửi đúng nơi, nhận đúng hàng','Trước khi đặt giao trên '+brand+', kiểm tra lại địa chỉ, số liên hệ và ghi chú cho người giao nhé.']
    ]
  }
  const version = p => p ? JSON.stringify([p.title,p.text,p.at,p.state,p.updated]) : ''
  function reset(source,copy=false){
    owner=state
    let [ ,title,text ]=templates()[0]
    const clone=copy || !!source && ['done','scheduled'].includes(source.state)
    draft={
      id:source&&!clone?source.id:'',
      title:source?.title ?? title,
      text:source?.text ?? text,
      at:source&&!clone&&source.at?source.at:nextSlot(),
      basedOn:source&&!clone?version(source):'',
      template:source?-1:0
    }
    dirty=false
  }
  function ensureDraft(){
    if(!draft || owner!==state) reset()
    if(!dirty&&!draft.id&&draft.template>=0){
      const [,title,text]=templates()[draft.template]
      draft.title=title;draft.text=text
      if(!draft.at||draft.at<=local())draft.at=nextSlot()
    }
    if(draft.id && !dirty){
      const old=lookup(draft.id)
      if(!old || ['done','scheduled'].includes(old.state))reset()
      else if(version(old)!==draft.basedOn)reset(old)
    }
  }
  function labelForTime(){
    if(!draft.at)return 'Chưa chọn giờ nhắc'
    const [h,m]=draft.at.slice(11).split(':').map(Number)
    const shift=hours()
    if(draft.at<=local())return 'Giờ đã qua. Chọn giờ khác nếu cần nhắc gửi.'
    if(shift && (h*60+m<shift[0] || h*60+m>=shift[1]))return 'Ngoài giờ phục vụ của chi nhánh. Hãy kiểm tra lại.'
    return 'Giờ Việt Nam · '+dateLabel(draft.at)+', '+draft.at.slice(11)
  }
  function countHint(){
    if(!draft.at)return ''
    const same=savedPushes().filter(p=>p.id!==draft.id&&p.at&&p.at.slice(0,10)===draft.at.slice(0,10))
    if(!same.length)return ''
    if(same.some(p=>p.at===draft.at))return 'Đã có thông báo khác trùng thời điểm này.'
    return 'Đã có '+same.length+' thông báo khác trong ngày. Hãy kiểm tra trước khi gửi thêm.'
  }
  function lengthInfo(key){
    const count = charCount(draft[key])
    return count+' ký tự · gợi ý ≤ '+advisory[key]
  }
  function device(){
    const {name,area}=state.profile
    const when=draft.at || local()
    return `<div class="pu-screen">
      <div class="pu-phone">
        <div class="pu-top" aria-hidden="true"><span>4G</span><i></i><svg width="24" height="12" viewBox="0 0 24 12" fill="none"><rect x="1" y="1" width="19" height="10" rx="2.6" stroke="currentColor"/><path stroke="currentColor" stroke-width="1.6" d="M22 4v4"/><rect x="3" y="3" width="14" height="6" rx="1" fill="currentColor"/></svg></div>
        <div class="pu-day" id="pu-date">${shortDate(when)}</div>
        <div class="pu-clock" id="pu-clock">${when.slice(11)}</div>
        <div class="pu-notif">
          <div class="pu-app">
            <span class="pu-logo"><img src="${esc(asset('./mark.svg'))}" alt=""></span>
            <b class="truncate">${esc([name,area].filter(Boolean).join(' '))}</b>
            <small>vừa xong</small>
          </div>
          <strong id="pu-heading">${esc(draft.title.trim()||'Tiêu đề thông báo')}</strong>
          <div id="pu-detail">${esc(draft.text.trim()||'Nội dung thông báo sẽ hiển thị tại đây.')}</div>
        </div>
        <div aria-hidden="true" class="pu-line"></div>
      </div>
    </div>`
  }
  function editor(key,label){
    let cls=charCount(draft[key])>advisory[key]?'pu-warn':''
    return `<div class="pu-field">
      <div class="between"><label for="pu-${key}">${label}</label><small class="${cls}" id="pu-${key}Count">${lengthInfo(key)}</small></div>
      ${key==='text'?
        `<textarea rows="4" id="pu-text" aria-describedby="pu-textCount" maxlength="1500" placeholder="Gợi ý một việc khách có thể làm ngay…">${esc(draft.text)}</textarea>`:
        `<input id="pu-title" aria-describedby="pu-titleCount" value="${esc(draft.title)}" maxlength="200" placeholder="Tiêu đề ngắn, dễ đọc">`}
    </div>`
  }
  function savedRows(){
    const all=savedPushes().sort((a,b)=>(b.updated||0)-(a.updated||0)||String(b.at).localeCompare(String(a.at)))
    if(!all.length)return ''
    const subset=all.filter(p=> filter==='all' || p.state===filter)
    return `<section class="card pad stack pu-rows">
      <div class="between"><h2>Thông báo đã lưu · ${all.length}</h2>
       <select id="pu-filter" aria-label="Lọc trạng thái">
         ${Object.entries({all:'Tất cả',...statusText}).map(([k,label])=>`<option value="${k}"${filter===k?' selected':''}>${label}</option>`).join('')}
       </select>
      </div>
      <div>${subset.slice(0,limit).map(p=>`<div class="pu-row">
        <button class="pu-saved" data-act="pu:open:${esc(p.id)}">
         <span class="grow"><strong class="truncate">${esc(p.title)}</strong><small class="truncate">${p.at?esc(shortDate(p.at)+' · '+p.at.slice(11)):'Chưa chọn giờ'} · ${esc(p.text)}</small></span>
         <span class="pill ${statusClass[p.state]||''}">${statusText[p.state]||'Đã lưu'}</span>
        </button>
        ${op('pu:copyFrom:'+p.id,'Dùng lại','copy','btn sm')}
       </div>`).join('')||'<p class="muted">Chưa có thông báo ở trạng thái này.</p>'}</div>
      ${subset.length>limit?op('pu:more','Xem thêm','','link'):''}
    </section>`
  }
  function pushPage(){
    ensureDraft()
    return `<div class="pu-page stack">
    <div class="cols pu-grid">
      <section class="card pad stack pu-edit">
        <div class="between"><h2>${draft.id?'Sửa thông báo':'Soạn thông báo'}</h2>${op('pu:new','Tạo mới','plus','link')}</div>
        <div>
          <div class="pu-label">Chọn mẫu để bắt đầu</div>
          <div class="wrap gap6 spaced-sm pu-templates">${templates().map(([label],i)=>
            op('pu:template:'+i,label,'',draft.template===i?'chip active':'chip',`aria-pressed="${draft.template===i}"`)).join('')}</div>
        </div>
        ${editor('title','Tiêu đề')}
        ${editor('text','Nội dung')}
        <div class="pu-field">
          <label for="pu-at">Thời điểm nhắc gửi</label>
          <input type="datetime-local" id="pu-at" value="${esc(draft.at)}" aria-describedby="pu-when pu-warn">
          <small id="pu-when">${esc(labelForTime())}</small>
          <small class="pu-warn" id="pu-warn" role="status"${countHint()?'':' hidden'}>${esc(countHint())}</small>
        </div>
        <div class="wrap divider pu-actions">
          ${op('pu:save','Lưu nháp','save')}
          ${op('pu:review','Lưu chờ duyệt','file-check')}
          ${op('pu:remind','Lưu lịch nhắc','calendar-clock','btn primary grow')}
        </div>
        <p class="small">Lịch nhắc hiển thị trong Văn phòng Ryo khi bạn mở ứng dụng. Để gửi thật, hãy sao chép nội dung sang trang quản trị Ryo.</p>
      </section>
      <section class="card pad stack pu-view">
        <div class="between"><h2>Xem trước trên điện thoại</h2></div>
        ${device()}
        <div class="wrap gap6 pu-copy">
          ${op('pu:copyTitle','Chép tiêu đề','copy','btn soft')}
          ${op('pu:copyText','Chép nội dung','copy','btn soft')}
        </div>
        <a class="btn w100 pu-admin" href="${target}" target="_blank" rel="noopener noreferrer">${icon('external-link',17)}Mở trang quản trị Ryo</a>
        <p class="small">Kiểm tra nhóm khách và thời gian trước khi gửi trong Ryo. Độ dài hiển thị thực tế có thể thay đổi theo thiết bị.</p>
      </section>
    </div>
    ${savedRows()}
    </div>`
  }
  function updateFields(key){
    if(!get('heading'))return
    const v=draft[key]
    if(key==='at'){
      const when=v||local()
      get('date').textContent=shortDate(when)
      get('clock').textContent=when.slice(11)
      get('when').textContent=labelForTime()
      const hint=countHint()
      get('warn').hidden=!hint
      get('warn').textContent=hint
      get('when').classList.toggle('pu-warn',Boolean(v)&&!labelForTime().startsWith('Giờ Việt Nam'))
    }else{
      const title=key==='title'
      get(title?'heading':'detail').textContent=v.trim()||(title?'Tiêu đề thông báo':'Nội dung thông báo sẽ hiển thị tại đây.')
      get(key+'Count').textContent=lengthInfo(key)
      get(key+'Count').classList.toggle('pu-warn',charCount(v)>advisory[key])
    }
  }
  function pushInput(event){
    const key=event.target.id?.replace(/^pu-/,'')
    if(!event.target.id?.startsWith('pu-')||!['title','text','at'].includes(key)||!draft)return
    if(draft[key]!==event.target.value){
      dirty=true
      draft[key]=event.target.value
      if(key!=='at'){
        draft.template=-1
        document.querySelectorAll('.pu-templates .chip').forEach(btn=>{
          btn.classList.remove('active')
          btn.setAttribute('aria-pressed','false')
        })
      }
    }
    updateFields(key)
  }
  function refreshList(){
    const section=document.querySelector('.pu-rows')
    if(section)section.outerHTML=savedRows()
  }
  function pushChange(event){
    if(event.target.id==='pu-filter'){filter=event.target.value;limit=5;refreshList();return}
    pushInput(event)
  }
  async function save(kind){
    for(const key of ['title','text','at'])if(get(key))pushInput({target:get(key)})
    const title=draft.title.trim(),text=draft.text.trim(),at=draft.at
    if(!title || !text){
      get(!title?'title':'text')?.focus()
      throw Error('Hãy nhập cả tiêu đề và nội dung thông báo.')
    }
    if(at && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(at)||!Number.isFinite(Date.parse(at+':00+07:00'))))throw Error('Hãy kiểm tra lại ngày và giờ nhắc.')
    if(['review','remind'].includes(kind)&&(!at||at<=local())){
      get('at')?.focus()
      throw Error('Chọn thời điểm trong tương lai để đưa vào lịch.')
    }
    const existing=lookup(draft.id)
    if(draft.id && (!existing || ['done','scheduled'].includes(existing.state)))throw Error('Thông báo đã thay đổi. Hãy dùng lại nội dung để tạo bản mới.')
    if(existing && version(existing)!==draft.basedOn)throw Error('Thông báo gốc đã được cập nhật. Hãy sao chép phần chỉnh sửa trước khi tạo mới.')
    const entry={...(existing||emptyPost()),title,text,channel:'Ryo',at:kind==='draft'?'':at,state:kind,updated:Date.now(),demo:false}
    if(entry.at)checkSlot(entry)
    if(existing?.group!==entry.at.slice(0,10))entry.group=''
    if(existing)Object.assign(existing,entry)
    else state.posts.unshift(entry)
    reset(entry)
    if(kind==='draft'&&at)draft.at=at
    const ok=await persist()
    filter='all';limit=5
    if(typeof route==='undefined'||route===routeName)render()
    if(!ok)notify('Chỉ giữ tạm trong phiên này. Hãy tải bản sao trước khi thoát.')
    else notify(kind==='draft'?'Đã lưu bản nháp, chưa đặt lịch.':kind==='review'?'Đã lưu vào danh sách chờ duyệt.':'Đã lưu lịch nhắc. Bạn cần gửi trên trang quản trị Ryo.')
  }
  async function pushAction(action,approved=false){
    ensureDraft()
    const [,cmd,id]=action.split(':')
    if(cmd==='replace'){
      const next=pendingAction;pendingAction=''
      closeModal()
      if(next)return pushAction(next,true)
      return
    }
    const changing = ['new','edit','copyFrom','template'].includes(cmd)
    if(changing && dirty && !approved){
      pendingAction=action
      confirmAction('Thay nội dung chưa lưu?','Bạn đang chỉnh sửa một thông báo. Nếu tiếp tục, phần chưa lưu sẽ được thay thế.','pu:replace','Thay nội dung',true)
      return
    }
    if(cmd==='edit'||cmd==='copyFrom'){
      const source=lookup(id)
      if(!source)throw Error('Không tìm thấy thông báo đã chọn.')
      reset(source,cmd==='copyFrom')
      go(routeName)
      return
    }
    switch(cmd){
      case 'new':reset();draft.title='';draft.text='';draft.template=-1;go(routeName);get('title')?.focus();break
      case 'open':return showPost(id)
      case 'copyTitle':return clipboard(draft.title.trim())
      case 'copyText':return clipboard(draft.text.trim())
      case 'save':return save('draft')
      case 'review':return save('review')
      case 'remind':return save('remind')
      case 'more':limit+=10;refreshList();break
      case 'template':{
        const t=templates()[Number(id)]
        if(!t)return
        draft.title=t[1];draft.text=t[2];draft.template=Number(id)
        dirty=!!draft.id
        render()
        break
      }
    }
  }
  Object.assign(globalThis,{pushPage,pushAction,pushInput,pushChange,resetPush:()=>{draft=null;dirty=false;filter='all'}})
})()
