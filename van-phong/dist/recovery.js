'use strict'

// Independent, local IndexedDB store. Never read the message history or the CRM.
// Each update and its retention sweep share a transaction, including across tabs.
;(()=>{
  const dbName='ryo-office-recovery-v1',limit=120*1024*1024
  const slots={day:7,manual:2,safety:2}
  const label={day:'Theo ngày',manual:'Lưu tay',safety:'Trước khôi phục'}
  const unavailable='Không mở được kho dự phòng. Hãy kiểm tra dung lượng và quyền lưu dữ liệu của trình duyệt.'
  const invalid='Bản lưu không còn hoặc không hợp lệ. Hãy mở lại lịch sử và chọn bản khác.'
  const dateTime=at=>new Date(at).toLocaleString('vi-VN',{dateStyle:'short',timeStyle:'medium',timeZone:'Asia/Ho_Chi_Minh'})
  const size=bytes=>bytes<1048576?Math.ceil(bytes/1024)+' KB':(bytes/1048576).toLocaleString('vi-VN',{maximumFractionDigits:1})+' MB'
  let latest=null,issue='',serial=Promise.resolve(),dialogBusy=false

  function database(){
    return new Promise((resolve,reject)=>{
      const req=indexedDB.open(dbName,1)
      req.onupgradeneeded=()=>req.result.createObjectStore('snapshots')
      req.onsuccess=()=>resolve(req.result)
      req.onerror=req.onblocked=()=>reject(Error(unavailable))
    })
  }
  function queued(fn){
    const task=serial.then(fn)
    serial=task.catch(()=>{})
    return task
  }
  async function access(mode,update){
    let db
    try{db=await database()}catch{throw Error(unavailable)}
    try{
      return await new Promise((resolve,reject)=>{
        const tx=db.transaction('snapshots',mode),store=tx.objectStore('snapshots')
        const request=store.get('index')
        let index,body,error
        request.onsuccess=()=>{
          try{
            index=request.result||{enabled:true,records:[]}
            if(typeof index.enabled!=='boolean'||!Array.isArray(index.records))throw Error(unavailable)
            const changed=update?.(index,store,id=>{body=store.get(id)})
            if(changed)store.put(index,'index')
          }catch(e){error=e;tx.abort()}
        }
        tx.onabort=()=>reject(error||Error(unavailable))
        tx.oncomplete=()=>{latest=index;resolve(body?.result)}
      })
    }finally{db.close()}
  }
  const blockedKey=/(?:apikey|adminkey|privatekey|accesskey|password|passphrase|secret|token|authorization|credential|cookie|session|matkhau|^key$|^auth$|^proto$|^prototype$|^constructor$)/
  const blockedValue=/(?:\bsk-(?:proj-|svcacct-)?[\w-]{24,}|\bEAA[A-Za-z0-9]{60,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\bBearer\s+[\w.~-]{20,})/
  function guard(key,value){
    if(blockedKey.test(key.toLowerCase().replace(/[^a-z]/g,''))||
      (typeof value==='string'&&blockedValue.test(value)))throw Error('Có dấu hiệu chứa khóa riêng. Xóa thông tin đăng nhập khỏi nội dung trước khi sao lưu.')
    return value
  }
  function encode(s){
    const data={format:'ryo-1',localRecovery:1,demo:false,threads:[],profile:s.profile,
      posts:s.posts.filter(x=>!x.demo),images:s.images,accounts:s.accounts??[],
      replies:s.replies??[],reports:s.reports??[],cashbook:s.cashbook??[]}
    const json=JSON.stringify(data,guard)
    const bytes=new Blob([json]).size
    if(bytes>limit)throw Error('Bản lưu vượt 120 MB. Hãy giảm số ảnh trong kho rồi thử lại.')
    return {json,bytes}
  }
  function prune(records,add){
    const kept=[add],count={day:0,manual:0,safety:0}
    count[add.kind]++
    let total=add.bytes
    for(const entry of records){
      if(entry.kind==='day'&&entry.date===add.date&&add.kind==='day')continue
      if(count[entry.kind]>=slots[entry.kind])continue
      if(total+entry.bytes>limit){
        if(entry.kind==='safety'&&add.kind!=='safety')throw Error('Chưa đủ dung lượng để giữ bản trước khôi phục. Tải bản cần giữ rồi dọn lịch sử.')
        continue
      }
      count[entry.kind]++
      total+=entry.bytes
      kept.push(entry)
    }
    return kept
  }
  async function snapshot(s,kind,force=false){
    try{
      await access('readwrite',(index,store)=>{
        if(!index.enabled&&!force)return false
        const at=Date.now(),date=local(at).slice(0,10),id=uid()
        const {json,bytes}=encode(s)
        const kept=prune(index.records,{id,kind,at,date,bytes})
        for(const old of index.records)if(!kept.includes(old))store.delete(old.id)
        store.put(json,id)
        index.records=kept
        return true
      })
      issue=''
    }catch(error){
      issue=error.message||unavailable
      throw error
    }finally{refresh()}
  }

  function scheduleRecovery(s){
    return queued(()=>snapshot(s,'day')).catch(()=>false)
  }
  // Called from the common installation path. If the safeguard fails, the
  // current workspace is left intact and no write is made to its database.
  async function prepareRecovery(s){
    return queued(()=>snapshot(s,'safety'))
  }
  function recoveryPanel(){
    const enabled=latest?.enabled,top=latest?.records[0]
    const status=enabled===undefined?pill(issue?'Cần kiểm tra':'Đang kiểm tra'):enabled?pill('Tự động','green'):pill('Đã tắt')
    return `<section class="card pad stack bk-panel" id="bk-panel">
      <div class="between wrap"><h2 class="row">${icon('archive',21)}Dự phòng trên máy</h2>${status}</div>
      <p>Mỗi ngày có mở văn phòng, trình duyệt giữ bản đã lưu gần nhất của ngày đó. Tối đa 7 ngày có sử dụng, 2 bản lưu tay và 2 bản trước khôi phục.</p>
      <div class="bk-last">${icon('clock',18)}<div>
        <strong>${top?'Gần nhất · '+esc(dateTime(top.at)):'Chưa có bản dự phòng'}</strong>
        <small>${top?label[top.kind]+' · '+size(top.bytes)+' · '+latest.records.length+' bản trên máy':'Bản lưu chỉ nằm trong trình duyệt này.'}</small>
      </div></div>
      ${issue?`<p class="bk-error" role="alert">${esc(issue)}</p>`:''}
      <div class="wrap">${op('bk:list','Lịch sử & khôi phục','rotate-ccw','btn soft')}${op('bk:now','Lưu ngay','save','btn')}</div>
      <p class="small">Có sổ thu chi, hồ sơ, kênh, nội dung, ảnh, mẫu trả lời và báo cáo. Không lưu hội thoại, danh bạ khách hay dữ liệu điều phối shipper. Xóa dữ liệu trình duyệt có thể làm mất các bản này.</p>
      <div class="between wrap">${enabled===undefined?op('bk:check','Kiểm tra lại','refresh-cw','link'):op(enabled?'bk:off':'bk:on',enabled?'Tắt tự động':'Bật tự động','','link')}
        ${top?op('bk:clear','Xóa lịch sử','','link bk-danger'):''}</div>
    </section>`
  }
  function refresh(){
    const target=$('#bk-panel')
    if(target)target.outerHTML=recoveryPanel()
  }
  async function history(){
    await queued(()=>access('readonly'))
    refresh()
    const rows=latest.records
    const list=rows.map(r=>`<button type="button" class="bk-record" data-act="bk:view:${esc(r.id)}">
     <span class="bk-mark">${icon(r.kind==='safety'?'shield-check':r.kind==='manual'?'save':'calendar-check',19)}</span>
     <span class="grow"><strong>${esc(dateTime(r.at))}</strong><small>${label[r.kind]} · ${size(r.bytes)}</small></span>
     ${icon('chevron-right',17)}</button>`).join('')
    modal('Lịch sử dự phòng',`<div class="between"><b>${rows.length} bản trên máy</b><span class="small">${size(rows.reduce((n,r)=>n+r.bytes,0))} / 120 MB</span></div>
      <div class="bk-list">${list||empty('Chưa có bản lưu trên trình duyệt này.','bk:now','Lưu ngay','archive')}</div>
      <p class="small">Giờ Việt Nam. Chọn một bản để xem trước, tải xuống hoặc khôi phục. Khi đầy, lịch sử sẽ được rút ngắn. Hãy cất tệp tải về ở nơi riêng tư.</p>`)
  }

  async function readCopy(id){
    const json=await queued(()=>access('readonly',(index,store,read)=>{
      if(!index.records.some(r=>r.id===id))throw Error(invalid)
      read(id)
    }))
    try{
      const raw=JSON.parse(json,guard)
      if(raw.localRecovery!==1||raw.threads?.length||'customers' in raw)throw Error()
      const next=parseBackup(raw)
      const meta=latest.records.find(r=>r.id===id)
      if(!meta)throw Error()
      return {meta,next,json}
    }catch{throw Error(invalid)}
  }
  async function preview(id){
    const {meta,next}=await readCopy(id)
    const rows=[['Bài và thông báo','posts'],['Ảnh đã lưu','images'],['Kênh nội bộ','accounts'],
      ['Mẫu trả lời riêng','replies'],['Ngày có báo cáo','reports'],['Giao dịch thu chi','cashbook']]
    modal('Xem trước bản dự phòng',`<div><strong>${esc(next.profile.name)} · ${esc(next.profile.area)}</strong>
      <small>${label[meta.kind]} · ${esc(dateTime(meta.at))} · ${size(meta.bytes)}</small></div>
      <table class="bk-table"><thead><tr><th>Nội dung</th><th>Hiện tại</th><th>Bản lưu</th></tr></thead>
      <tbody>${rows.map(([name,k])=>`<tr><th>${name}</th><td>${k==='posts'?state.posts.filter(p=>!p.demo).length:state[k]?.length||0}</td><td>${next[k]?.length||0}</td></tr>`).join('')}</tbody></table>
      ${line('Khôi phục sẽ thay thế những mục này và hồ sơ chi nhánh. Danh bạ khách, tin nhắn đã lưu và dữ liệu điều phối shipper giữ nguyên.')}
      <div class="wrap bk-actions">${op('bk:list','Quay lại')+op('bk:file:'+id,'Tải JSON','download')+op('bk:ask:'+id,'Khôi phục','rotate-ccw','btn primary')}</div>`)
  }
  async function restore(id){
    const {next}=await readCopy(id)
    // An explicit restore still creates its disclosed undo copy when recurring
    // snapshots are off. Otherwise installOfficeCopy creates it centrally.
    if(!latest.enabled)await queued(()=>snapshot(state,'safety',true))
    next.threads=state.threads
    next.customers=state.customers??[]
    next.posts.push(...state.posts.filter(p=>p.demo))
    next.demo=state.demo
    await installOfficeCopy(next)
    clearCloudRevision()
    render()
    notify('Đã phục hồi. Bản trước khôi phục nằm trong Lịch sử dự phòng.')
  }
  async function preference(enabled,clear=false){
    await queued(()=>access('readwrite',(index,store)=>{
      if(clear){store.clear();index.records=[]}
      index.enabled=enabled
      return true
    }))
    issue=''
    refresh()
    if(enabled)await queued(()=>snapshot(state,'day'))
    closeModal()
    notify(clear?'Đã xóa lịch sử và tắt tự động. Dữ liệu làm việc vẫn giữ nguyên.':enabled?'Đã bật dự phòng trên máy.':'Đã tắt tự động. Các bản cũ vẫn được giữ.')
  }
  async function recoveryAction(action){
    const [,cmd,id]=action.split(':')
    if(dialogBusy)return
    dialogBusy=true
    try{
      switch(cmd){
        case 'check':await queued(()=>access('readonly'));issue='';refresh();break
        case 'list':return await history()
        case 'view':return await preview(id)
        case 'now':
          await queued(()=>snapshot(state,'manual',true))
          closeModal()
          notify('Đã lưu thêm một bản dự phòng trên máy.')
          break
        case 'file':{
          const {meta,json}=await readCopy(id)
          giveBlob(new Blob([json],{type:'application/json'}),'Ryo-du-phong-'+meta.date+'-'+local(meta.at).slice(11).replace(':','')+'.json')
          break
        }
        case 'ask':{
          const {meta}=await readCopy(id)
          confirmAction('Khôi phục bản '+dateTime(meta.at)+'?',
            'Các thay đổi chưa lưu sẽ mất. Trước khi thay dữ liệu, ứng dụng sẽ tạo một bản dự phòng trên máy, kể cả khi đã tắt tự động. Tin nhắn và danh bạ khách hiện có vẫn được giữ.',
            'bk:restore:'+id,'Xác nhận khôi phục',true)
          break
        }
        case 'restore':return await restore(id)
        case 'off':return await preference(false)
        case 'on':return await preference(true)
        case 'clear':
          confirmAction('Xóa lịch sử và tắt tự động?',
            'Xóa tất cả bản dự phòng trong trình duyệt này, kể cả bản lưu tay và bản trước khôi phục. Dữ liệu đang dùng và bản trên tài khoản vẫn giữ nguyên. Thao tác này không thể hoàn tác.',
            'bk:clearOk','Xóa và tắt',true)
          break
        case 'clearOk':return await preference(false,true)
      }
    }finally{dialogBusy=false}
  }
  Object.assign(globalThis,{scheduleRecovery,prepareRecovery,recoveryPanel,recoveryAction})
})()
