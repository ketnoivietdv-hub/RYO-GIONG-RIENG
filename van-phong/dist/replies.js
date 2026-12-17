'use strict'

// Reply templates stay separate from per-conversation drafts and message history.
const quickReplyAction=(()=>{
  let records=[], chosen, scope='all', query='', target, saving=false
  const custom=()=>state.replies??[]
  const fold=value=>value.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replaceAll('đ','d').replace(/\s+/g,' ').trim()
  function templates(){
    const {hours,phone,area,pricing}=state.profile
    const office=fullName(), contact=prettyPhone(phone)
    const details=pricing.trim()
    const builtins=[
      ['fee','Phí giao hàng','tags','phí ship giá cước bao nhiêu tiền',
        details?'Dạ, bên em có bảng phí như sau.\n\n'+details+'\n\nAnh/chị cho em xin khu vực lấy và giao để kiểm tra mức phí cho đơn này nhé.'
          :'Dạ, anh/chị cho em xin khu vực lấy hàng, khu vực giao và loại hàng cần gửi để em kiểm tra phí nhé. Mình chưa cần gửi địa chỉ nhà cụ thể ạ.'],
      ['hours','Giờ hoạt động','clock','giờ mở cửa đóng cửa sáng tối',
        'Dạ, '+office+' hoạt động từ '+hours+'. Anh/chị cần giao vào khoảng mấy giờ ạ?'],
      ['order','Cách đặt đơn','package','đặt đơn tạo đơn gửi đồ ứng dụng',
        'Dạ, anh/chị mở ứng dụng '+state.profile.name+', chọn dịch vụ giao hàng, nhập điểm lấy và điểm giao rồi kiểm tra thông tin và cước trước khi xác nhận nhé. Nếu cần hỗ trợ, anh/chị gọi '+contact+' ạ.'],
      ['area','Khu vực giao','map-pin','địa bàn phạm vi giao tới xã huyện',
        'Dạ, bên em phục vụ ở '+area+'. Anh/chị cho em xin tên khu vực lấy hàng và nơi giao để em kiểm tra tuyến này nhé.'],
      ['status','Tra cứu đơn','route','trạng thái chậm trễ bao lâu tới đâu mã vận đơn',
        'Dạ, anh/chị vui lòng gửi mã đơn qua tin nhắn riêng để bên em kiểm tra với điều phối nhé. Anh/chị không cần gửi số điện thoại hay địa chỉ nhà trong bình luận ạ.'],
      ['change','Đổi hoặc hủy đơn','pen-line','đổi hủy sửa thông tin địa chỉ',
        'Dạ, anh/chị nhắn riêng giúp em mã đơn và nội dung cần thay đổi nhé. Bên em cần kiểm tra tình trạng giao trước khi xác nhận có thể sửa hoặc hủy đơn ạ.'],
      ['issue','Khiếu nại và hoàn tiền','headset','mất hư hỏng bể thiếu sai hàng hoàn tiền',
        'Dạ, em xin lỗi vì sự bất tiện này. Anh/chị nhắn riêng giúp em mã đơn và mô tả vấn đề để bên em kiểm tra nhé. Nếu gửi ảnh, anh/chị vui lòng che thông tin cá nhân.'],
      ['phone','Số liên hệ','phone','liên hệ số điện thoại hotline tổng đài',
        'Dạ, anh/chị có thể gọi '+office+' qua số '+contact+' trong khung giờ '+hours+' để được hỗ trợ nhé.']
    ]
    return [...builtins.map(([id,title,glyph,keywords,text])=>({id,title,glyph,keywords,text})),
      ...custom().map(r=>({...r,own:true,glyph:'notebook-pen',keywords:''}))]
  }
  function suggest(question){
    const q=fold(question)
    const rules=[
      [/khieu nai|hoan tien|thieu hang|hu hong|mat hang|giao sai/,'issue'],
      [/huy don|doi dia chi|doi don|sua don/,'change'],
      [/bao lau|cham|tre qua|toi dau|den dau|tra cuu|trang thai|chua (giao|den|toi|nhan)/,'status'],
      [/\b(phi|gia|cuoc|bao nhieu tien)\b/,'fee'],
      [/dong cua|mo cua|hoat dong|may gio/,'hours'],
      [/dien thoai|lien he|hotline|tong dai/,'phone'],
      [/dat don|dat hang|gui do|gui hang|tao don/,'order'],
      [/khu vuc|giao (toi|den|o)|pham vi/,'area']
    ]
    return rules.find(([re])=>re.test(q))?.[1]
  }
  function show(){
    modal('Trả lời nhanh',`<section class="qr-main">
      <div class="qr-tools">
        <label class="qr-search">${icon('search',18)}<input id="qr-search" type="search" maxlength="120" autocomplete="off" aria-label="Tìm mẫu trả lời" placeholder="Tìm mẫu trả lời…" value="${esc(query)}"></label>
        ${op('qr:new','Thêm mẫu','plus','btn soft')}
      </div>
      <div class="wrap gap6" role="group" aria-label="Lọc mẫu trả lời">
        ${[['all','Tất cả'],['base','Có sẵn'],['own','Của tôi · '+custom().length]].map(([id,label])=>op('qr:scope:'+id,label,'','chip','aria-pressed="false"')).join('')}
      </div>
      <div class="qr-grid">
        <div id="qr-list" role="group" aria-label="Chọn mẫu trả lời"></div>
        <div id="qr-preview" aria-live="polite"></div>
      </div>
    </section>`,true)
    $('#qr-search').oninput=e=>{query=e.target.value;refresh()}
    refresh()
  }
  function refresh(){
    const terms=fold(query).split(' ')
    const rows=records.filter(r=>{
      if((scope==='own'&&!r.own)||(scope==='base'&&r.own))return false
      const index=fold(r.title+' '+r.text+' '+r.keywords)
      return terms.every(t=>index.includes(t))
    })
    if(!rows.includes(chosen))chosen=rows[0]
    document.querySelectorAll('.qr-main [data-act^="qr:scope:"]').forEach(b=>{
      const active=b.dataset.act==='qr:scope:'+scope
      b.classList.toggle('active',active)
      b.setAttribute('aria-pressed',String(active))
    })
    const list=$('#qr-list')
    list.hidden=!rows.length
    list.innerHTML=rows.map(r=>op('qr:pick:'+records.indexOf(r),r.title,r.glyph,'qr-choice','aria-pressed="'+(r===chosen)+'"')).join('')
    preview()
    list.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
  }
  function preview(){
    const r=chosen
    $('#qr-preview').innerHTML=r?`
      <div class="qr-caption">${pill(r.own?'Của tôi':'Có sẵn',r.own?'purple':'green')}
        <div class="wrap gap6">${r.own?op('qr:edit','Sửa','pen-line','link')+op('qr:delete','Xóa','trash','link'):op('qr:clone','Tạo bản riêng','pen-line','link')}</div>
      </div>
      <h3>${esc(r.title)}</h3>
      <p class="qr-body pre">${esc(r.text)}</p>
      <div class="wrap gap6">${op('qr:copy','Sao chép','copy',target?'btn':'btn primary')}
        ${target?op('qr:insert','Chèn vào trả lời','text-cursor-input','btn primary'):''}
      </div>
      <p class="small">${target?'Bạn có thể sửa trong ô trả lời. Chèn mẫu sẽ không gửi tin.':'Sao chép để dùng trong tin nhắn hoặc mở một hội thoại trong Hộp thư để chèn mẫu.'}</p>`
      :`<div class="qr-empty">${icon('notebook-tabs',28)}<p>${query.trim()?'Không tìm thấy mẫu phù hợp.':'Bạn chưa có mẫu riêng. Hãy thêm mẫu hoặc tạo bản riêng từ mẫu có sẵn.'}</p>${op('qr:reset','Xem tất cả','','link')}</div>`
  }
  function editor(kind){
    const edit=kind==='edit', source=kind==='new'?null:chosen
    if(edit&&!source?.own)return
    if(!edit&&custom().length>=40)throw Error('Đã có 40 mẫu riêng. Hãy sửa hoặc xóa bớt trước khi thêm.')
    modal(edit?'Sửa mẫu trả lời':'Thêm mẫu trả lời',`
      ${field('Tên mẫu',textInput('qr-title',source?.title||'','Ví dụ, Giao hàng cho cửa hàng',80))}
      ${field('Câu trả lời',ta('qr-text',source?.text||'','Nhập nội dung dùng chung cho nhiều khách…',7,1500))}
      <div class="qr-caption small"><span>Mẫu riêng · ${custom().length}/40</span><span id="qr-count"></span></div>
      ${line('Chỉ lưu nội dung dùng chung. Bỏ thông tin riêng của khách, mã đơn, mật khẩu và khóa truy cập. Mẫu riêng giữ nguyên nội dung khi đổi hồ sơ chi nhánh.')}
      <div class="wrap end">${op('qr:back','Quay lại')}${op('qr:save','Lưu mẫu','save','btn primary','data-edit="'+String(edit)+'"')}</div>`)
    const body=$('#qr-text')
    body.oninput=()=>{$('#qr-count').textContent=body.value.length+'/1.500 ký tự'}
    body.oninput()
    $('#qr-title').focus()
  }
  async function commit(next, message, id){
    const previous=state.replies, office=state
    const active=$('#modal .modal-body')
    saving=true
    let ok=false
    try{
      office.replies=next
      ok=await persist()
    }finally{
      saving=false
      if(!ok){
        if(previous===undefined)delete office.replies
        else office.replies=previous
      }
    }
    if(!ok)throw Error('Chưa lưu được thay đổi. Hãy kiểm tra bộ nhớ trình duyệt rồi thử lại.')
    if(office!==state||!$('#modal').open||active!==$('#modal .modal-body'))return
    scope=custom().length?'own':'all'
    query=''
    records=templates()
    chosen=records.find(r=>r.own&&r.id===id)
    show()
    notify(message)
  }
  function save(){
    const title=$('#qr-title').value.trim(), text=$('#qr-text').value.trim()
    const edit=$('[data-act="qr:save"]').dataset.edit==='true'
    if(!title||title.length>80)throw Error('Nhập tên mẫu từ 1 đến 80 ký tự.')
    if(!text||text.length>1500)throw Error('Nhập câu trả lời từ 1 đến 1.500 ký tự.')
    if(/\bsk-(?:proj-|svcacct-)?[a-zA-Z0-9_-]{24,}|\bEAA[A-Za-z0-9]{60,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[a-zA-Z0-9._~-]{20,}/.test(title+' '+text))
      throw Error('Vui lòng bỏ khóa truy cập trước khi lưu mẫu.')
    const rows=custom()
    if(edit&&(!chosen?.own||!rows.some(r=>r.id===chosen.id)))throw Error('Mẫu đã thay đổi. Hãy mở lại thư viện.')
    if(!edit&&rows.length>=40)throw Error('Bạn chỉ có thể lưu tối đa 40 mẫu riêng.')
    const record={id:edit?chosen.id:uid(),title,text}
    if(rows.some(r=>r.id!==record.id&&r.title.toLowerCase()===title.toLowerCase()))throw Error('Tên mẫu này đã có trong thư viện riêng. Hãy dùng tên khác.')
    return commit(edit?rows.map(r=>r.id===record.id?record:r):[record,...rows],edit?'Đã cập nhật mẫu.':'Đã lưu mẫu riêng.',record.id)
  }
  function insert(mode){
    const thread=reviewedThread(), box=$('#reply')
    if(!target||target!==thread||route!=='inbox'||!box)throw Error('Hội thoại đã thay đổi. Hãy mở lại thư viện từ tin nhắn cần trả lời.')
    const id=thread.live||thread.id, original=box.value
    if(mode==='insert'&&original.trim()&&replies.has(id)&&original!==chosen.text){
      modal('Bạn đang có bản nháp',`
        <p>Chọn cách chèn mẫu “${esc(chosen.title)}” vào câu trả lời đang soạn.</p>
        <p class="pre qr-body">${esc(original)}</p>
        <div class="wrap end">${op('qr:back','Quay lại')}${op('qr:replace','Thay bản nháp')}${op('qr:append','Thêm vào cuối','plus','btn primary')}</div>`)
      return
    }
    const value=mode==='append'?original.trimEnd()+'\n\n'+chosen.text:chosen.text
    if(value.length>2000)throw Error('Câu trả lời vượt quá 2.000 ký tự. Hãy rút gọn trước khi chèn.')
    box.value=value
    replies.set(id,value)
    closeModal()
    box.focus()
    box.setSelectionRange(value.length,value.length)
    notify('Đã chèn mẫu để bạn kiểm tra. Chưa gửi tin.')
  }
  return async function(action){
    if(saving)return
    const [,type,arg]=action.split(':')
    switch(type){
      case 'open':
        target=route==='inbox'&&$('#reply')?reviewedThread():null
        query='';scope='all';records=templates()
        chosen=records.find(r=>!r.own&&r.id===suggest(target?.question||''))
        return show()
      case 'back':return show()
      case 'scope':scope=arg;return refresh()
      case 'reset':query='';scope='all';$('#qr-search').value='';return refresh()
      case 'pick':
        chosen=records[Number(arg)]
        for(const b of document.querySelectorAll('.qr-choice'))b.setAttribute('aria-pressed',String(b.dataset.act===action))
        return preview()
      case 'new':case 'edit':case 'clone':return editor(type)
      case 'save':return save()
      case 'delete':
        if(chosen?.own)return confirmAction('Xóa mẫu trả lời?','Mẫu “'+chosen.title+'” sẽ được xóa khỏi thư viện riêng. Các câu trả lời đã soạn vẫn được giữ.','qr:confirmDelete','Xóa mẫu',true)
        return
      case 'confirmDelete':
        if(chosen?.own)return commit(custom().filter(r=>r.id!==chosen.id),'Đã xóa mẫu riêng.')
        return
      case 'copy':return clipboard(chosen.text)
      case 'insert':case 'replace':case 'append':return insert(type)
    }
  }
})()
