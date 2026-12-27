/* Phân quyền điều phối. This owner-side panel only submits explicit team edits. */
;(() => {
  'use strict'
  const rights = [
    ['assign', 'Giao đơn Ryo', 'package'],
    ['status', 'Đổi trạng thái', 'refresh-cw'],
    ['done', 'Hoàn tất đơn', 'circle-check'],
    ['cancel', 'Hủy đơn', 'x'],
    ['broadcast', 'Tạo đơn ngoài', 'megaphone'],
    ['shift', 'Sắp ca', 'calendar-plus'],
    ['crew', 'Thêm / khóa / xóa shipper', 'user-round']
  ]
  const defaults = ['assign','status','done','broadcast','shift','crew']
  const fold = s => String(s).trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d')
  const clock = new Intl.DateTimeFormat('vi-VN',{hour:'2-digit',minute:'2-digit',hourCycle:'h23',timeZone:'Asia/Ho_Chi_Minh'})
  const date = new Intl.DateTimeFormat('vi-VN',{year:'numeric',day:'2-digit',month:'2-digit',timeZone:'Asia/Ho_Chi_Minh'})
  const stamp = ms => Number.isFinite(ms) ? clock.format(ms)+' · '+date.format(ms) : 'Chưa ghi nhận'
  const button = (action,title,id='',style='btn sm',glyph='') => `<button type="button" class="${style}" data-team="${action}" data-id="${esc(id)}">${glyph?icon(glyph,16):''}${esc(title)}</button>`
  const refresh = () => `<button type="button" class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>`
  const search = (id,label) => `<label class="fl-search tm-search">${icon('search',16)}<input id="${id}" type="search" maxlength="80" aria-label="${label}" placeholder="${label}" autocomplete="off"></label>`
  function managerLink(base) {
    try {
      const root = new URL(base)
      if(root.username || root.password || root.protocol!=='https:')return ''
      return new URL('/quan-ly',root).href
    } catch { return '' }
  }
  function rightsSummary(keys) {
    const parts = rights.filter(([key])=>keys.includes(key))
    return parts.length?parts.map(([,name,glyph])=>`<span class="tm-access">${icon(glyph,14)}${name}</span>`).join(''):`<span class="tm-access">${icon('eye',14)}Chỉ xem</span>`
  }
  function memberTags(ids, map) {
    return ids.map(id=>{
      const d=map.get(id)
      return `<span class="tm-tag${d?.enabled?'':' tm-muted'}">${esc(d?.name || 'Không còn trong danh sách')}${d && !d.enabled?' · Đã khóa':''}</span>`
    }).join('') || '<span class="small">Chưa có shipper trong nhóm.</span>'
  }
  function card(team,map,index,managers) {
    const {id,enabled,name,members}=team
    const initials=name.trim().split(/\s+/).slice(-2).map(x=>x.charAt(0)).join('').toUpperCase()
    return `<article class="card tm-card stack" data-team-index="${index}">
      <div class="between wrap">
        <div class="row grow"><span class="initials">${esc(initials)}</span>
          <div class="grow"><h3>${esc(name)}</h3><small>${members.length} shipper · Cập nhật ${stamp(team.updatedAt)}</small></div>
        </div>
        <span class="pill ${enabled?'green':''}"><i class="dot"></i>${enabled?'Đang mở':'Đã thu hồi'}</span>
      </div>
      <div class="tm-scope"><span class="small">${enabled?'Quyền điều phối':'Quyền khi mở lại'}</span>
        <div class="wrap gap6">${rightsSummary(team.rights)}</div>
      </div>
      <div class="tm-scope"><span class="small">${enabled?'Shipper trong nhóm':'Shipper vẫn thuộc nhóm'}</span>
        <div class="wrap gap6 tm-tags">${memberTags(members,map)}</div>
      </div>
      <div class="between wrap">
        <small>Hoa hồng · ${team.commissionId?'Chỉ xem tổng của '+esc(managers.find(m=>m.id===team.commissionId)?.name||'quản lý đã liên kết'):'Không chia sẻ'}</small>
        ${team.commissionId?button('unlink','Ngừng chia sẻ hoa hồng',id,'btn sm danger'):''}
      </div>
      <div class="tm-card-footer">
        <small>${enabled?'Cấp mật khẩu lúc '+stamp(team.issuedAt):'Mật khẩu cũ không còn hiệu lực.'}</small>
        <div class="wrap">${button('edit','Chỉnh sửa',id,'btn sm','pen-line')}
        ${button('rotate',enabled?'Đổi mật khẩu':'Mở lại và đặt mật khẩu',id,'btn sm soft','rotate-ccw')}
        ${enabled?button('revoke','Thu hồi',id,'btn sm danger','lock-keyhole'):''}</div>
      </div>
    </article>`
  }
  function render(drivers,now,data={}) {
    if(!Array.isArray(data.teams)) return `<section class="card pad stack"><div class="between wrap"><h2>Phân quyền điều phối</h2>${refresh()}</div>${line('Chưa có dữ liệu phân quyền. Hãy làm mới sau khi cập nhật máy chủ điều phối.')}</section>`
    const {teams}=data
    const map=new Map(drivers.map(d=>[d.id,d]))
    const taken=new Set(teams.flatMap(t=>t.members))
    const free=drivers.filter(d=>d.enabled && !taken.has(d.id)).length
    const link=managerLink(data.groupUrl)
    return `<div id="tm" class="stack">
      <section class="card pad stack">
        <div class="between wrap"><div><h2>Phân quyền điều phối</h2>
          <p class="small">${teams.filter(t=>t.enabled).length} quản lý đang mở quyền · ${free} shipper có thể chọn · Cập nhật ${clock.format(now)}</p>
        </div><div class="wrap">${refresh()}${button('add','Thêm quản lý','','btn primary sm','plus')}</div></div>
        <div class="tm-guide">${icon('shield-check',24)}
          <div class="grow"><b>Trang riêng cho quản lý</b>
            <p>Quản lý chỉ thấy shipper được chọn. Gửi mật khẩu riêng cho đúng người, không đăng mật khẩu vào nhóm hoặc chia sẻ tài khoản chủ.</p>
            ${!link?'<p>Chưa có đường dẫn trang quản lý. Kiểm tra lại sau khi mở trang shipper.</p>':''}
          </div>
          ${link?button('copy','Sao chép link quản lý','','btn sm','copy'):''}
        </div>
        <p class="small">Quyền điều phối tách riêng với hoa hồng. Thay đổi ở đây không sửa tiền công, COD hoặc cách chia phí đơn ngoài.</p>
        ${!drivers.length?'<div class="wrap"><span>Hãy thêm shipper đầu tiên trước khi tạo nhóm.</span><button type="button" class="link" data-fleet="tab" data-id="board">Mở Điều phối</button></div>':''}
        ${teams.length?`<div class="fl-filters">${search('team-search','Tìm quản lý, shipper')}
          <div class="wrap gap6">${[['all','Tất cả'],['active','Đang mở'],['revoked','Đã thu hồi']].map(([key,label])=>`<button type="button" class="chip${key==='all'?' active':''}" data-tm-filter="${key}" aria-pressed="${key==='all'}">${label}</button>`).join('')}</div>
        </div>`:''}
      </section>
      ${teams.length?`<div id="tm-list">${teams.map((t,i)=>card(t,map,i,data.managers||[])).join('')}</div><p id="tm-none" class="card empty" hidden>Không có nhóm phù hợp với bộ lọc.</p>`:
        `<section class="card empty tm-empty">${icon('contact-round',28)}<h3>Chưa có quản lý điều phối</h3><p>Chọn “Thêm quản lý”, đánh dấu từng shipper và chọn quyền. Bạn sẽ xem lại phạm vi trước khi hệ thống cấp mã.</p></section>`}
    </div>`
  }
  function init(drivers,now,send,data={}) {
    const root=$('#tm')
    if(!root)return
    const teams=data.teams||[], managers=data.managers||[]
    const map=new Map(drivers.map(d=>[d.id,d]))
    const owners=new Map()
    for(const team of teams)for(const id of team.members)owners.set(id,team)
    const names=teams.map(t=>fold([t.name,...t.members.map(id=>map.get(id)?.name)].join(' ')))
    let filter='all'
    function updateList() {
      const term=fold($('#team-search')?.value || '')
      let hits=0
      root.querySelectorAll('[data-team-index]').forEach(el=>{
        const index=Number(el.dataset.teamIndex), active=teams[index].enabled
        el.hidden=!(names[index].includes(term) && (filter==='all' || (filter==='active')===active))
        if(!el.hidden)hits++
      })
      $('#tm-none').hidden=hits>0
      root.querySelectorAll('[data-tm-filter]').forEach(b=>{
        const on=b.dataset.tmFilter===filter
        b.setAttribute('aria-pressed',String(on));b.classList.toggle('active',on)
      })
    }
    function confirmScope(body, info, back) {
      const {action}=body
      const saving=action==='teamSave', creating=saving && !body.id, revoke=action==='teamRevoke'
      const team=teams.find(t=>t.id===body.id)
      const next=saving?body:team
      const removed=saving && team?team.members.filter(id=>!next.members.includes(id)):[]
      const needsPassword=creating||action==='teamRotate'
      const title=creating?'Xác nhận cấp quyền':saving?'Xác nhận thay đổi':revoke?'Thu hồi quyền truy cập?':team.enabled?'Đổi mật khẩu quản lý?':'Mở lại quyền truy cập?'
      const submit=creating?'Tạo và đặt mật khẩu':saving?'Lưu thay đổi':revoke?'Thu hồi quyền':team.enabled?'Đổi mật khẩu':'Mở lại và đặt mật khẩu'
      const notice=creating?'Quản lý đăng nhập /quan-ly bằng tên đăng nhập ngắn và mật khẩu này.':
        revoke?'Mật khẩu hiện tại hết hiệu lực. Shipper vẫn thuộc nhóm đến khi bạn bỏ chọn họ trong phần Chỉnh sửa.':
        !saving?'Mật khẩu trước hết hiệu lực. Gửi mật khẩu mới cho đúng người quản lý.':
        !team.enabled?'Thay đổi sẽ được lưu. Nhóm vẫn bị thu hồi quyền đến khi bạn mở lại và đặt mật khẩu mới.':
        !next.members.length?'Quản lý sẽ không còn thấy shipper nào. Mật khẩu đang dùng vẫn có hiệu lực.':
        'Phạm vi mới có hiệu lực với mật khẩu đang dùng ngay sau khi lưu.'
      modal(title,`<div id="tm-confirm" class="stack">
        <h3>${esc(next.name)}</h3>
        <div class="tm-scope"><b>${revoke?'Quyền bị thu hồi':'Quyền đã chọn'}</b><div class="wrap gap6">${rightsSummary(next.rights)}</div></div>
        <div class="tm-scope"><b>${next.members.length} shipper ${revoke?'vẫn thuộc nhóm':'trong nhóm'}</b><div class="wrap gap6 tm-tags">${memberTags(next.members,map)}</div></div>
        ${removed.length?`<div class="tm-scope"><b>Gỡ khỏi nhóm</b><div class="wrap gap6 tm-tags">${memberTags(removed,map)}</div></div>`:''}
        ${!revoke && next.commissionId?line('<b>'+(team?.commissionId===next.commissionId?'Tiếp tục cho xem':'Cấp quyền xem')+' tổng hoa hồng của '+esc(managers.find(m=>m.id===next.commissionId)?.name||'')+'</b><br>Người giữ mã xem được hoa hồng hôm nay, tháng này và số chưa đối soát mọi kỳ. Chỉ tính chuyến của quản lý đã chọn từ shipper đang hoạt động trong nhóm trên, kể cả chuyến trước khi vào nhóm. Hãy kiểm tra đúng người trước khi lưu.','lock-keyhole'):team?.commissionId?line('Ngừng chia sẻ tổng hoa hồng. Số tiền và quy tắc chia phí giữ nguyên.','lock-keyhole'):''}
        ${line(notice,'lock-keyhole')}
        ${needsPassword?`<label class="field"><span>Tên đăng nhập</span><input id="tm-username" maxlength="24" value="${esc(next.username||'')}" placeholder="Ví dụ loc" spellcheck="false" autocapitalize="off" autocomplete="off"></label>
        <label class="field"><span>Mật khẩu đăng nhập</span><input id="tm-password" type="password" minlength="8" maxlength="80" autocomplete="new-password" placeholder="Ít nhất 8 ký tự"></label>`:''}
        <div class="wrap end"><button type="button" class="btn" id="team-back">Quay lại</button>
          <button type="button" class="btn ${revoke?'danger':'primary'}" id="team-confirm">${submit}</button>
        </div></div>`)
      $('#team-back').onclick=back||closeModal
      const button=$('#team-confirm')
      button.onclick=async()=>{
        if(button.disabled)return
        if(needsPassword){
          const username=$('#tm-username')?.value.trim().toLowerCase()
          if(username&&!/^[a-z][a-z0-9]{1,23}$/.test(username)){notify('Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, ví dụ loc.');return}
          const password=$('#tm-password').value.trim()
          if(password.length<8||password.length>80){notify('Mật khẩu 8–80 ký tự.');return}
          if(username)body.username=username
          body.password=password
        }
        button.disabled=true
        try { await send(body,info) }
        catch(e) { notify(e?.message || 'Chưa thể cập nhật. Hãy làm mới để kiểm tra.') }
        finally { if(button.isConnected)button.disabled=false }
      }
    }
    function editor(team,draft=team||{name:'',members:[],rights:defaults}) {
      const old=new Set(team?.members||[]), chosen=new Set(draft.members)
      const roster=[...drivers,...[...old].filter(id=>!map.has(id)).map(id=>({id,name:'Không còn trong danh sách',enabled:false}))]
        .map(d=>{
          const holder=owners.get(d.id), taken=holder && holder.id!==team?.id
          const blocked=!!taken || (!d.enabled&&!old.has(d.id))
          const reason=[taken && 'Đã thuộc '+holder.name+(holder.enabled?'':' (đã thu hồi)'), !d.enabled && 'Shipper đã khóa'].filter(Boolean).join(' · ')
          return {d,blocked,reason,term:fold(d.name+' '+reason)}
        }).sort((a,b)=>Number(a.blocked)-Number(b.blocked) || Number(chosen.has(b.d.id))-Number(chosen.has(a.d.id)))
      const copyOption=!team && managers.length
      modal(team?'Chỉnh sửa nhóm điều phối':'Thêm quản lý điều phối',`
      <div id="tm-editor" class="stack">
        <div class="${copyOption?'fields':''}">
          ${field('Tên quản lý',textInput('team-name',draft.name,'Tên hoặc biệt danh',48))}
          ${copyOption?field('Lấy danh sách từ Hoa hồng',`<select id="team-prefill"><option value="">Tự chọn shipper</option>${managers.map(m=>`<option value="${esc(m.id)}">${esc(m.name)}${m.all?' · Nhóm mặc định':''}</option>`).join('')}</select>`):''}
        </div>
        ${copyOption?`<p class="small">Chọn một quản lý để thay danh sách đang chọn bằng nhóm hoa hồng hiện tại. Chỉ sao chép một lần, giữ nguyên mức chia phí. Quản lý không tự được quyền điều phối shipper thêm sau này.</p><p id="team-import" class="small" role="status" hidden></p>`:''}
        <section class="tm-scope">
          <div class="between wrap"><h3>Shipper phụ trách</h3><span id="tm-count" class="pill green" aria-live="polite"></span></div>
          <div class="tm-find">${search('team-find','Tìm tên shipper, quản lý')}
            <select id="team-filter" aria-label="Lọc danh sách shipper">
              <option value="all">Tất cả</option><option value="available">Có thể chọn</option>
              <option value="selected">Đã chọn</option><option value="blocked">Không thể thêm</option>
            </select>
          </div>
          <div class="tm-members" id="team-members">
          ${roster.map(({d,blocked,reason},i)=>`<label class="tm-item${blocked?' tm-blocked':''}" data-tm-member="${i}">
              <input type="checkbox" name="team-member" value="${esc(d.id)}" ${chosen.has(d.id)&&!blocked?'checked':''} ${blocked?'disabled':''}>
              <span>${esc(d.name)}${reason?`<small>${esc(reason)}</small>`:''}</span>
            </label>`).join('')}
            <p class="small" id="team-empty" hidden>${roster.length?'Không có shipper phù hợp.':'Chưa có shipper. Mở Điều phối để thêm shipper trước.'}</p>
          </div>
          <p class="small">Mỗi shipper chỉ thuộc một nhóm điều phối. Để chuyển nhóm, bỏ chọn người đó ở nhóm cũ trước, kể cả khi nhóm đã bị thu hồi quyền.</p>
        </section>
        <section class="tm-scope">
          <div class="between wrap"><h3>Quyền của quản lý</h3><button type="button" class="link" id="team-view-only">Chỉ xem</button></div>
          <div class="tm-rights">${rights.map(([key,title])=>`<label class="tm-item"><input type="checkbox" name="team-right" value="${key}" ${draft.rights.includes(key)?'checked':''}><span>${title}</span></label>`).join('')}</div>
          <p class="small">Mặc định gồm Tạo đơn ngoài, Sắp ca và Thêm / khóa / xóa shipper trên điện thoại. Tắt Tạo đơn ngoài sẽ thu hồi các đơn quản lý đang chờ người nhận. Muốn chốt hoặc hủy đơn đã có người nhận, cần thêm quyền Hoàn tất hoặc Hủy.</p>
          <p class="small" id="team-mode" aria-live="polite"></p>
        </section>
        ${managers.length && team?.enabled!==false?`<section class="tm-scope">
          ${field('Xem tổng hoa hồng cá nhân (tùy chọn)',`<select id="team-commission" autocomplete="off"><option value="">Không chia sẻ</option>${managers.map(m=>{
            const used=teams.some(t=>t.enabled&&t.id!==team?.id&&t.commissionId===m.id)
            return `<option value="${esc(m.id)}" ${m.id===draft.commissionId?'selected':''} ${used?'disabled':''}>${esc(m.name)}${used?' · Đã liên kết':''}</option>`
          }).join('')}</select>`)}
          <p class="small">Chọn đúng người trong mục Hoa hồng. Quản lý chỉ xem tổng của mình trong nhóm, không xem chi tiết hoặc chốt tiền. Chọn Không chia sẻ để tắt.</p>
        </section>`:''}
        <div class="wrap end">${op('close','Hủy')}<button class="btn primary" type="button" id="team-save">Xem lại và lưu</button></div>
      </div>`,true)
      const box=$('#tm-editor'), name=$('#team-name'), query=$('#team-find'), scope=$('#team-filter')
      const members=[...box.querySelectorAll('[name=team-member]')]
      const rightInputs=[...box.querySelectorAll('[name=team-right]')]
      const selected=inputs=>inputs.filter(el=>el.checked&&!el.disabled).map(el=>el.value)
      function update(){
        let hits=0
        const term=fold(query.value), type=scope.value
        members.forEach((el,i)=>{
          const visible=roster[i].term.includes(term) && (type==='all'||type==='selected'&&el.checked||type==='available'&&!el.disabled||type==='blocked'&&el.disabled)
          el.closest('label').hidden=!visible
          if(visible)hits++
        })
        $('#team-empty').hidden=hits!==0
        $('#tm-count').textContent='Đã chọn '+selected(members).length
        const n=selected(rightInputs).length
        $('#team-mode').textContent=n?'Đã chọn '+n+' quyền thao tác. Bỏ chọn tất cả nếu chỉ cho phép xem.':'Quản lý chỉ có thể xem, không thể thay đổi đơn hoặc trạng thái.'
      }
      let previousName=''
      function prefill(managerId) {
        const manager=managers.find(m=>m.id===managerId)
        const commission=$('#team-commission')
        if(commission && commission.value!==managerId)commission.value=''
        const message=$('#team-import')
        if(!manager){message.hidden=true;return}
        const excluded=new Set(managers.filter(m=>m.id!==manager.id).flatMap(m=>m.members||[]))
        const wanted=manager.all?drivers.map(d=>d.id).filter(id=>!excluded.has(id)):manager.members||[]
        const requested=new Set(wanted)
        const skipped=[]
        members.forEach(input=>{
          const match=requested.has(input.value)
          input.checked=match&&!input.disabled
          if(match && input.disabled)skipped.push(map.get(input.value)?.name||'Shipper đã khóa')
        })
        if(!name.value.trim()||name.value===previousName)name.value=manager.name
        previousName=manager.name
        query.value='';scope.value='all'
        message.hidden=false
        message.textContent='Đã lấy '+selected(members).length+' shipper từ '+manager.name+'.'+(skipped.length?' Bỏ qua shipper đã khóa hoặc đã thuộc nhóm khác gồm '+skipped.join(', ')+'.':'')+' Bạn có thể sửa danh sách trước khi lưu.'
        update()
      }
      if(copyOption)$('#team-prefill').onchange=e=>prefill(e.target.value)
      $('#team-view-only').onclick=()=>{rightInputs.forEach(input=>input.checked=false);update()}
      box.oninput=update
      box.onchange=update
      $('#team-save').onclick=()=>{
        const title=name.value.trim().normalize('NFC').replace(/ +/g,' ')
        if(!title || title.length>48){
          name.focus();return notify('Nhập tên quản lý từ 1 đến 48 ký tự.')
        }
        if(teams.some(t=>t.id!==team?.id && t.name.toLowerCase()===title.toLowerCase())){
          name.focus();return notify('Tên quản lý này đã được dùng. Hãy thêm dấu hiệu phân biệt.')
        }
        const ids=selected(members)
        if(!team && !ids.some(id=>map.get(id)?.enabled)){
          scope.value='available';query.value='';update();query.focus()
          return notify('Chọn ít nhất một shipper đang hoạt động và chưa thuộc nhóm nào.')
        }
        const payload={action:'teamSave',...(team?{id:team.id,version:team.version}:{}),name:title,members:ids,rights:selected(rightInputs),commissionId:$('#team-commission')?.value||null,commissionVersion:data.commissionVersion}
        confirmScope(payload,team?'Đã lưu phạm vi điều phối.':'Đã tạo nhóm điều phối.',()=>editor(team,payload))
      }
      update()
    }
    root.oninput=e=>{if(e.target.id==='team-search')updateList()}
    root.onclick=async e=>{
      const control=e.target.closest('[data-team],[data-tm-filter]')
      if(!control)return
      const {team:action,id,tmFilter}=control.dataset
      if(tmFilter){filter=tmFilter;return updateList()}
      if(action==='add')return editor()
      if(action==='copy'){
        const href=managerLink(data.groupUrl)
        if(!href)return notify('Chưa có đường dẫn quản lý để sao chép.')
        try{await clipboard(href)}catch{notify('Không thể sao chép. Hãy thử lại.')}
        return
      }
      const team=teams.find(t=>t.id===id)
      if(!team)return notify('Nhóm này đã thay đổi. Hãy làm mới.')
      if(action==='edit')return editor(team)
      if(action==='unlink'&&team.commissionId)return confirmScope({action:'teamSave',id:team.id,version:team.version,name:team.name,rights:team.rights,members:team.members,commissionId:null},'Đã ngừng chia sẻ hoa hồng.')
      if(action==='rotate'||action==='revoke'){
        const revoke=action==='revoke'
        return confirmScope({action:revoke?'teamRevoke':'teamRotate',id:team.id,version:team.version},revoke?'Đã thu hồi quyền truy cập.':'Đã đặt mật khẩu mới cho quản lý.')
      }
    }
  }
  globalThis.ryoTeams={render,init}
})();
