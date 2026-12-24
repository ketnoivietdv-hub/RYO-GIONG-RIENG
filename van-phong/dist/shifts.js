/* Owner-only shift planning and two-party payment reconciliation. */
;(() => {
  'use strict'
  const minute=60000,dayMs=1440*minute
  const views={sh:new WeakMap(),rc:new WeakMap()}
  const date=ms=>local(ms).slice(0,10)
  const time=ms=>local(ms).slice(11)
  const nice=s=>s.split('-').reverse().join('/')
  const stamp=ms=>ms==null?'':time(ms)+' · '+nice(date(ms))
  const period=(start,end)=>time(start)+' – '+time(end)+(date(start)===date(end)?'':' (+1 ngày)')
  const money=n=>n==null?'Chưa có số tiền':n.toLocaleString('vi-VN')+' ₫'
  const duration=ms=>{
    const m=Math.floor(ms/minute)
    return m>=60?Math.floor(m/60)+' giờ'+(m%60?' '+m%60+' phút':''):m===0&&ms>0?'Dưới 1 phút':m+' phút'
  }
  const refresh=`<button type="button" class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>`
  const tab=(name,label)=>`<button type="button" data-fleet="tab" data-id="${name}" class="link">${label} ${icon('arrow-right',15)}</button>`
  const actions=(namespace)=>(key,label,style='btn sm',glyph='',extra='')=>`<button type="button" data-${namespace}="${key}" class="${style}" ${extra}>${glyph?icon(glyph,16):''}${esc(label)}</button>`
  const sh=actions('shift'),rc=actions('receipt')
  const option=(v,t)=>`<option value="${esc(v)}">${esc(t)}</option>`
  const choices=(id,items)=>`<select id="${id}">${Object.entries(items).map(([v,t])=>option(v,t)).join('')}</select>`
  const driverSelect=(id,drivers,all=true)=>field('Shipper',`<select id="${id}">${all?option('','Tất cả shipper'):''}${[...drivers].sort((a,b)=>a.name.localeCompare(b.name,'vi')).map(d=>option(d.id,d.name+(d.enabled?'':' · Đã khóa'))).join('')}</select>`)
  const driverName=d=>esc(d.name)+(d.enabled?'':' <span class="small">· Đã khóa</span>')
  const metric=(label,value,glyph,tone)=>`<div class="sr-metric"><span class="badge-icon ${tone}">${icon(glyph,19)}</span><span><small>${label}</small><b>${esc(value)}</b></span></div>`
  function csv(prefix,rows){
    if(rows.length<2)return notify('Không có dòng phù hợp để xuất.')
    const cell=value=>{
      let text=String(value??'')
      if(/^\s*[=+@-]/.test(text))text="'"+text
      return '"'+text.replaceAll('"','""')+'"'
    }
    const text='\uFEFF'+rows.map(r=>r.map(cell).join(',')).join('\r\n')
    giveBlob(new Blob([text],{type:'text/csv;charset=utf-8'}),prefix+'.csv')
  }
  function viewOf(root,kind,initial){
    const key=root.closest('#fleet')||root
    const view=views[kind].get(key)||initial
    views[kind].set(key,view)
    return view
  }
  function bind(root,view,kind,keys,draw){
    for(const name of keys){
      const node=root.querySelector('#'+kind+'-'+name)
      node.value=view[name]
      if(node.selectedIndex===-1){node.selectedIndex=0;view[name]=node.value}
      node.onchange=()=>{view[name]=node.value;view.limit=30;draw()}
    }
  }
  // Prevent stale or repeated confirmations even after a failed network request.
  function commit(root,button,write,body,message,prepare){
    let busy=false
    button.onclick=async()=>{
      if(busy||button.disabled)return
      if(!root.isConnected)return notify('Dữ liệu đã thay đổi. Hãy mở lại thao tác này.')
      busy=true
      button.disabled=true
      let restore
      try{
        const request=typeof body==='function'?body():body
        restore=prepare?.(request)
        if(!await write(request,message))restore?.()
      }catch(e){
        restore?.()
        notify(e.message||'Hãy kiểm tra lại dữ liệu.')
      }finally{
        busy=false
        if(button.isConnected)button.disabled=false
      }
    }
  }
  function confirmation(root,id,write,title,detail,body,label,message,caution=false){
    modal(title,detail+`<div class="wrap end">${op('close','Quay lại')}<button type="button" id="${id}" class="btn ${caution?'danger':'primary'}">${esc(label)}</button></div>`)
    commit(root,$('#'+id),write,body,message)
  }
  function remember(view,patch){
    const prev={...view}
    Object.assign(view,patch)
    return ()=>Object.assign(view,prev)
  }

  // Presence uses the same status timeline as payroll. It is not a wage calculation.
  const stages={all:'Tất cả trạng thái',open:'Chưa gắn shipper',pending:'Chờ duyệt',approved:'Đã xếp ca',upcoming:'Sắp tới',on:'Đang trong ca',left:'Đã ra ca',late:'Vào trễ',missing:'Chưa vào ca',absent:'Vắng',finished:'Đã kết thúc',closed:'Đã hủy hoặc từ chối',expired:'Quá hạn duyệt'}
  const stateText={open:'Chưa gắn shipper',pending:'Chờ duyệt',approved:'Đã xếp ca',rejected:'Đã từ chối',cancelled:'Đã hủy'}
  function timeline(d){
    if(!d)return []
    const events=(d.events||[]).filter(e=>Number.isFinite(e.at)).sort((a,b)=>a.at-b.at)
    if(d.since!=null&&(!events.length||d.since>events.at(-1).at))events.push({at:d.since,status:d.status})
    const intervals=[]
    for(const e of events){
      const open=intervals.at(-1)?.to===Infinity
      if(e.status==='off'){
        if(open)intervals.at(-1).to=e.at
      }else if(!open&&['free','ryo','outside','break'].includes(e.status)){
        intervals.push({from:e.at,to:Infinity})
      }
    }
    return intervals
  }
  function attendance(s,now,intervals){
    const {start,end}=s,ended=now>=end
    if(s.state==='open')return {kind:'open',label:stages.open,tone:'blue'}
    if(s.state!=='approved'){
      const pending=s.state==='pending'
      const kind=pending?(start>now?'pending':'expired'):'closed'
      return {kind,label:kind==='expired'?stages.expired:stateText[s.state]||'Chưa rõ',tone:kind==='pending'?'orange':''}
    }
    if(start>now)return {kind:'upcoming',label:stages.upcoming,tone:'blue'}
    let first=null,last=null,total=0,present=false
    for(const row of intervals){
      if(row.to<=start||row.to<=row.from)continue
      if(row.from>=end||row.from>now)break
      if(first===null)first=row.from
      last=row.to
      total+=Math.max(0,Math.min(now,end,row.to)-Math.max(row.from,start))
      if(row.to>now&&!ended)present=true
    }
    if(first===null){
      const kind=ended?'absent':'missing'
      return {kind,label:stages[kind],tone:'orange',total:0,detail:ended?'Không có ghi nhận trong khung giờ này.':'Đã qua '+duration(now-start)+' từ đầu ca.'}
    }
    const kind=ended?'finished':present?'on':'left'
    const late=Math.floor(Math.max(0,first-start)/minute)
    const lastOut=last<end&&last<=now
    const label=stages[kind]
    const detail=['Vào '+time(first)+(date(first)!==date(start)?' ngày '+nice(date(first)):''),lastOut?'Ra '+time(last):'',duration(total)+' trong ca'].filter(Boolean).join(' · ')
    return {kind,label,tone:late||lastOut?'orange':'green',detail,total,first,last:lastOut?last:null,late}
  }
  function shiftRender(drivers,now,data={}){
    if(!Array.isArray(data.shifts))return `<div class="card pad stack">${line('Chưa tải được lịch ca.') }<div>${refresh}</div></div>`
    return `<div id="sh-board" class="stack sr-board">
      <section class="card pad stack">
        <div class="between wrap">
          <div><h2>Lịch làm việc</h2><p class="small">Theo ngày bắt đầu ca · Giờ Việt Nam · Cập nhật lúc ${time(now)}</p></div>
          <div class="wrap">${refresh}${sh('csv','Xuất CSV','btn sm','download')}${sh('add','Tạo ca','btn primary','calendar-plus')}</div>
        </div>
        <div class="sr-filters">
          ${driverSelect('sh-person',drivers)}
          ${field('Ngày bắt đầu','<input id="sh-from" type="date">')}
          ${field('Đến ngày','<input id="sh-to" type="date">')}
          ${field('Tình trạng',choices('sh-stage',stages))}
        </div>
        <div class="wrap gap6" id="sh-ranges">${sh('today','Hôm nay','chip')}${sh('next','7 ngày tới','chip')}${sh('past','7 ngày qua','chip')}${sh('all','Tất cả ngày','chip')}</div>
        <div id="sh-metrics" class="sr-metrics"></div>
        <div class="between wrap">
          <span class="small">Tạo ca trống theo khung giờ, rồi gắn shipper khi cần. Ca không tự chấm công. Giờ ghi nhận gồm cả tạm nghỉ và đi đơn ngoài.</span>
          ${tab('payroll','Xem chấm công')}
        </div>
      </section>
      <div id="sh-list" class="stack"></div>
    </div>`
  }
  function shiftRow(row){
    const {s,d,a}=row
    const vacant=a.kind==='open',pending=a.kind==='pending',upcoming=a.kind==='upcoming'
    const unassigned=!s.driverId
    const actions=(vacant||(d&&(pending||upcoming)))?`<div class="wrap gap6 sr-actions">
      ${vacant?sh('fill','Gắn shipper','btn sm primary','user-plus'):''}
      ${pending&&d?.enabled?sh('approve','Duyệt','btn sm primary','check'):''}
      ${pending?sh('reject','Từ chối','btn sm'):(upcoming||vacant)?sh('cancel','Hủy ca','btn sm danger'):''}
    </div>`:''
    const who=unassigned?'Chưa gắn shipper':d?driverName(d):'Shipper không còn trong danh sách'
    const source=unassigned?vacant?'Ca trống · gắn shipper khi cần':'Ca trống':s.by==='driver'?'Shipper đăng ký':s.by==='team'?'Quản lý xếp ca':'Văn phòng xếp ca'
    return `<article class="sr-row sh-row" data-shift-id="${esc(s.id)}">
      <div class="sr-grow"><strong>${s.name?esc(s.name):who}</strong>
        <small>${s.name?who+' · ':''}${source}</small></div>
      <div><strong>${period(s.start,s.end)}</strong><small>${duration(s.end-s.start)}</small></div>
      <div class="sr-grow"><div class="wrap gap6">${pill(a.label,a.tone)}${a.late?pill('Trễ '+a.late+' phút','orange'):''}</div>
        ${a.detail?`<small>${esc(a.detail)}</small>`:''}</div>
      ${actions}
    </article>`
  }
  function shiftEditor(root,drivers,now,write,view,shifts){
    const people=drivers.filter(d=>d.enabled)
    const tomorrow=date(now+dayMs),max=date(now+90*dayMs)
    const preset=view.from&&view.from>=tomorrow&&view.from<=max?view.from:tomorrow
    modal('Tạo ca làm việc',`<div class="stack" id="sh-editor">
      ${field('Tên ca',`<input type="text" id="sh-name" list="sh-names" maxlength="40" value="Ca sáng" placeholder="Ca sáng, Ca tối" autocomplete="off"><datalist id="sh-names">${option('Ca sáng','Ca sáng')}${option('Ca tối','Ca tối')}</datalist>`)}
      ${field('Shipper',`<select id="sh-driver">${option('','Chưa gắn · chọn sau')}${people.map(d=>option(d.id,d.name)).join('')}</select>`)}
      ${field('Ngày bắt đầu ca',`<input type="date" id="sh-date" min="${date(now)}" max="${max}" value="${preset}">`)}
      <div class="fields">${field('Giờ vào','<input type="time" id="sh-start" value="06:00">')}${field('Giờ ra','<input type="time" id="sh-end" value="14:00">')}</div>
      <div class="wrap gap6">
        <button type="button" class="chip" data-preset="06:00" data-name="Ca sáng">Sáng · 06:00 – 14:00</button>
        <button type="button" class="chip" data-preset="14:00" data-name="Ca tối">Chiều · 14:00 – 22:00</button>
      </div>
      <div id="sh-preview" role="status" aria-live="polite"></div>
      <p class="small">Đặt tên ca (Ca sáng, Ca tối). Có thể tạo ca trống rồi gắn shipper sau. Giờ Việt Nam. Nếu giờ ra sớm hơn giờ vào, ca kết thúc hôm sau. Ca gắn shipper ngay được duyệt luôn.</p>
      <div class="wrap end">${op('close','Hủy')}<button type="button" class="btn primary" id="sh-save">${icon('check',17)} Tạo ca trống</button></div>
    </div>`)
    const form=$('#sh-editor'),save=$('#sh-save'),preview=$('#sh-preview')
    if(people.some(d=>d.id===view.person))$('#sh-driver').value=view.person
    const openedAt=Date.now()
    function read(){
      const d=people.find(d=>d.id===$('#sh-driver').value)
      const name=$('#sh-name').value.trim().normalize('NFC').replace(/ +/g,' ')
      if(!name||name.length>40)throw Error('Nhập tên ca, tối đa 40 ký tự. Ví dụ Ca sáng, Ca tối.')
      const dt=$('#sh-date').value,from=$('#sh-start').value,to=$('#sh-end').value
      if(!dt||!from||!to||from===to)throw Error('Điền ngày, giờ vào và giờ ra khác nhau.')
      const start=Date.parse(dt+'T'+from+'+07:00')
      const end=Date.parse(dt+'T'+to+'+07:00')+(to<from?dayMs:0)
      const current=now+Math.max(0,Date.now()-openedAt)
      if(!Number.isFinite(start)||!Number.isFinite(end)||start<=current||start>current+90*dayMs)throw Error('Chọn giờ bắt đầu trong tương lai, tối đa 90 ngày tới.')
      if(end-start<30*minute||end-start>16*60*minute)throw Error('Một ca kéo dài từ 30 phút đến 16 giờ.')
      if(d){
        const clash=shifts.find(s=>s.driverId===d.id&&(s.state==='approved'||(s.state==='pending'&&s.start>current))&&s.start<end&&s.end>start)
        if(clash)throw Error('Trùng với ca '+period(clash.start,clash.end)+' ngày '+nice(date(clash.start))+'. Vui lòng chọn giờ khác.')
        return {action:'shiftCreate',id:d.id,version:d.version,name,start,end}
      }
      return {action:'shiftOpen',name,start,end}
    }
    function update(){
      try{
        const body=read()
        const {start,end,name}=body
        const vacant=body.action==='shiftOpen'
        preview.innerHTML=line(`<b>${esc(name)}</b> · ${duration(end-start)} · ${nice(date(start))} · ${period(start,end)}${date(start)!==date(end)?' · Ra ngày '+nice(date(end)):''}${vacant?' · Chưa gắn shipper':''}`,'calendar-check')
        save.disabled=false
        save.textContent=vacant?'Tạo ca trống':'Xác nhận xếp ca'
      }catch(e){
        preview.innerHTML=`<div class="fl-alert">${esc(e.message)}</div>`
        save.disabled=true
      }
    }
    form.oninput=form.onchange=update
    form.onclick=e=>{
      const chip=e.target.closest('[data-preset]')
      if(!chip)return
      const preset=chip.dataset.preset
      $('#sh-start').value=preset;$('#sh-end').value=preset==='06:00'?'14:00':'22:00'
      if(chip.dataset.name)$('#sh-name').value=chip.dataset.name
      update()
    }
    update()
    commit(root,save,write,read,'Đã lưu ca làm việc.',({start})=>remember(view,{stage:'all',from:date(start),to:date(start),person:'',limit:30}))
  }
  function shiftAssigner(root,drivers,now,write,s,shifts){
    const people=drivers.filter(d=>d.enabled)
    if(!people.length)return notify('Cần ít nhất một shipper đang hoạt động.')
    modal('Gắn shipper vào ca',`<div class="stack" id="sh-assign">
      ${field('Tên ca',`<input type="text" id="sh-fill-name" list="sh-fill-names" maxlength="40" value="${esc(s.name||'')}" placeholder="Ca sáng, Ca tối" autocomplete="off"><datalist id="sh-fill-names">${option('Ca sáng','Ca sáng')}${option('Ca tối','Ca tối')}</datalist>`)}
      ${field('Shipper',`<select id="sh-fill-driver">${option('','Hãy chọn shipper')}${people.map(d=>option(d.id,d.name)).join('')}</select>`)}
      <p class="small">${s.name?esc(s.name)+' · ':''}${nice(date(s.start))} · ${period(s.start,s.end)} · ${duration(s.end-s.start)}</p>
      <div id="sh-fill-preview" role="status" aria-live="polite"></div>
      <div class="wrap end">${op('close','Hủy')}<button type="button" class="btn primary" id="sh-fill">${icon('check',17)} Gắn shipper</button></div>
    </div>`)
    const form=$('#sh-assign'),save=$('#sh-fill'),preview=$('#sh-fill-preview')
    function read(){
      const d=people.find(d=>d.id===$('#sh-fill-driver').value)
      const name=$('#sh-fill-name').value.trim().normalize('NFC').replace(/ +/g,' ')
      if(!name||name.length>40)throw Error('Nhập tên ca, tối đa 40 ký tự. Ví dụ Ca sáng, Ca tối.')
      if(!d)throw Error('Hãy chọn shipper.')
      const clash=shifts.find(row=>row.driverId===d.id&&(row.state==='approved'||(row.state==='pending'&&row.start>now))&&row.start<s.end&&row.end>s.start)
      if(clash)throw Error('Shipper đã có ca trùng '+period(clash.start,clash.end)+'.')
      return {action:'shiftAssign',id:d.id,version:d.version,shift:s.id,name}
    }
    function update(){
      try{
        const {name}=read()
        preview.innerHTML=line(`<b>${esc(name)}</b> chuyển sang đã xếp cho shipper đã chọn. Shipper vẫn tự vào ca trên trang chấm công.`,'user-round')
        save.disabled=false
      }catch(e){
        preview.innerHTML=`<div class="fl-alert">${esc(e.message)}</div>`
        save.disabled=true
      }
    }
    form.oninput=form.onchange=update
    update()
    commit(root,save,write,read,'Đã gắn shipper vào ca.')
  }

  function shiftInit(drivers,now,write,data={}){
    const root=$('#sh-board')
    if(!root)return
    const shifts=data.shifts||[],view=viewOf(root,'sh',{person:'',from:'',to:'',stage:'all',limit:30})
    const people=new Map(drivers.map(d=>[d.id,d]))
    const timelineByDriver=new Map(drivers.map(d=>[d.id,timeline(d)]))
    const rows=shifts.map(s=>({s,d:people.get(s.driverId),date:date(s.start),a:attendance(s,now,timelineByDriver.get(s.driverId)||[])}))
    const byId=new Map(rows.map(row=>[row.s.id,row]))
    const today=date(now)
    const ranges={today:[today,today],next:[today,date(now+6*dayMs)],past:[date(now-6*dayMs),today],all:['','']}
    let selected=[]
    function draw(){
      for(const b of root.querySelectorAll('#sh-ranges button')){
        const [start,end]=ranges[b.dataset.shift]
        const live=view.from===start&&view.to===end
        b.classList.toggle('active',live);b.setAttribute('aria-pressed',String(live))
      }
      const list=$('#sh-list'),metrics=$('#sh-metrics')
      if(view.from&&view.to&&view.from>view.to){
        selected=[];metrics.innerHTML=''
        list.innerHTML='<div class="fl-alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</div>'
        return
      }
      const group=rows.filter(r=>(!view.person||r.s.driverId===view.person)&&(!view.from||r.date>=view.from)&&(!view.to||r.date<=view.to))
      const include=(r,key)=>key==='all'||(key==='late'?r.a.late>0:key==='approved'?r.s.state==='approved':r.a.kind===key)
      const count=key=>group.filter(r=>include(r,key)).length
      metrics.innerHTML=[['open','calendar-plus','blue'],['pending','calendar-clock','blue'],['approved','calendar-check','green'],['late','timer','orange'],['absent','user-round','purple']].map(([key,glyph,tone])=>
        `<button type="button" data-sh-count="${key}" aria-pressed="${view.stage===key}">${metric(stages[key],count(key),glyph,tone)}</button>`).join('')
      selected=group.filter(r=>include(r,view.stage))
      // Show today's and upcoming work first. Put the most recent past days next.
      selected.sort((a,b)=>a.date===b.date?a.s.start-b.s.start:
        a.date>=today&&b.date>=today?a.s.start-b.s.start:a.date<today&&b.date<today?b.s.start-a.s.start:a.date>=today?-1:1)
      if(!selected.length){
        list.innerHTML=`<div class="card empty">${icon('calendar-days',28)}<h3>${!shifts.length?'Chưa có ca làm việc':'Không có ca phù hợp'}</h3>
          ${!shifts.length?'<p>Tạo ca trống theo ngày và khung giờ, rồi gắn shipper khi cần. Shipper vẫn có thể tự đăng ký trên trang chấm công.</p>':sh('reset','Xóa bộ lọc','link')}</div>`
        return
      }
      const groups=new Map()
      for(const row of selected.slice(0,view.limit)){
        if(!groups.has(row.date))groups.set(row.date,[])
        groups.get(row.date).push(row)
      }
      list.innerHTML=Array.from(groups,([day,entries])=>`<section class="card sr-section">
        <header><h3>${day===today?'Hôm nay · ':day===date(now+dayMs)?'Ngày mai · ':''}${nice(day)}</h3></header>
        ${entries.map(shiftRow).join('')}</section>`).join('')+
        (selected.length>view.limit?`<div class="center">${sh('more','Xem thêm · Còn '+(selected.length-view.limit)+' ca','btn','chevron-down')}</div>`:'')
    }
    bind(root,view,'sh',['person','from','to','stage'],draw)
    function show(patch){
      Object.assign(view,{limit:30},patch)
      for(const key of ['person','from','to','stage'])$('#sh-'+key).value=view[key]
      draw()
    }
    root.onclick=e=>{
      const b=e.target.closest('[data-shift],[data-sh-count]')
      if(!b||b.disabled)return
      const cmd=b.dataset.shift,key=b.dataset.shCount
      if(key)return show({stage:view.stage===key?'all':key})
      if(Object.hasOwn(ranges,cmd))return show({from:ranges[cmd][0],to:ranges[cmd][1]})
      if(cmd==='reset')return show({person:'',from:'',to:'',stage:'all'})
      if(cmd==='more'){view.limit+=30;draw();return}
      if(cmd==='csv')return csv('Lich-ca-'+today,[['Tên ca','Shipper','Tài khoản','Ngày vào','Giờ vào','Ngày ra','Giờ ra','Nguồn','Duyệt ca','Ghi nhận','Vào thực tế','Ra trước khi hết ca','Phút có mặt trong ca','Phút vào trễ','Cập nhật lúc'],
        ...selected.map(({d,s,a})=>[s.name||'',d?.name||(!s.driverId?'Chưa gắn':''),d?d.enabled?'Hoạt động':'Đã khóa':!s.driverId?'Ca trống':'',nice(date(s.start)),time(s.start),nice(date(s.end)),time(s.end),!s.driverId?'Ca trống':s.by==='driver'?'Shipper':s.by==='team'?'Quản lý':'Văn phòng',stateText[s.state],a.label,stamp(a.first),stamp(a.last),a.total==null?'':Math.floor(a.total/minute),a.late,stamp(now)])])
      if(cmd==='add')return shiftEditor(root,drivers,now,write,view,shifts)
      const row=byId.get(b.closest('[data-shift-id]')?.dataset.shiftId)
      if(!row)return notify('Hãy tải lại danh sách ca.')
      const {s,d}=row
      if(cmd==='fill'){
        if(s.state!=='open'||s.driverId)return notify('Ca này đã gắn shipper. Hãy làm mới lịch.')
        return shiftAssigner(root,drivers,now,write,s,shifts)
      }
      if(!d && cmd!=='cancel')return notify('Hãy tải lại danh sách ca.')
      const vacant=s.state==='open'&&!s.driverId
      const [action,label,message,help]={
        approve:['shiftApprove','Duyệt ca','Đã duyệt ca đăng ký.','Shipper vẫn cần tự vào ca và kết ca trên trang chấm công.'],
        reject:['shiftReject','Từ chối đăng ký','Đã từ chối đăng ký ca.','Shipper có thể đăng ký một khung giờ khác.'],
        cancel:['shiftCancel','Hủy ca','Đã hủy ca làm việc.',vacant?'Ca trống sẽ không còn trên lịch.':'Shipper sẽ thấy ca đã hủy khi tải lại lịch.']
      }[cmd]
      confirmation(root,'sh-confirm',write,label+'?',`<div class="sr-check"><strong>${esc(s.name||(d?d.name:'Chưa gắn shipper'))}</strong><p>${s.name?(d?d.name+' · ':'Chưa gắn shipper · '):''}${nice(date(s.start))} · ${period(s.start,s.end)}</p></div><p class="muted">${help}</p>`,
        vacant?{action,shift:s.id}:{action,id:d.id,version:d.version,shift:s.id},label,message,cmd!=='approve')
    }
    draw()
  }

  const receiptStages={open:'Còn đối soát',pending:'Chờ xác nhận',due:'Chưa báo nộp',missing:'Thiếu dữ liệu',paid:'Đã nhận',all:'Tất cả'}
  const types={all:'Tất cả khoản',cod:'Thu hộ COD',outside:'Phí đơn ngoài'}
  function receiptRows(d){
    const result=[]
    for(const o of d.orders||[]){
      if(o.state!=='done'||o.cod===0)continue
      result.push({d,p:o,ref:o.ref,type:'cod',amount:o.cod,at:o.closed,paid:o.settled,missing:o.cod==null||o.fee==null})
    }
    for(const t of d.outside||[]){
      if(!(t.count>0)||t.rate===0)continue
      result.push({d,p:t,ref:t.offerRef||'',type:'outside',amount:t.rate==null?null:t.rate*t.count,at:t.end,paid:t.collected,missing:t.rate==null})
    }
    for(const row of result){
      row.state=row.paid!=null?'paid':row.p.paidAt!=null?'pending':row.missing?'missing':'due'
    }
    return result
  }
  const totalOf=(rows,type)=>rows.reduce((acc,row)=>acc+(row.type===type&&row.paid==null?(row.amount??0):0),0)
  const collecting=r=>r.type==='outside'&&r.p.share?.flow==='manager'?'Quản lý thu · '+r.p.share.name:'Văn phòng thu'
  const receiptLabel=r=>r.ref||r.p.count+' đơn tự nhận'
  function receiptRender(drivers,now){
    return `<div id="rc-board" class="stack sr-board">
      <section class="card pad stack">
        <div class="between wrap">
          <div><h2>Công nợ shipper</h2><p class="small">Theo ngày hoàn tất đơn, chuyến · Giờ Việt Nam · Cập nhật lúc ${time(now)}</p></div>
          <div class="wrap">${refresh}${rc('csv','Xuất CSV','btn sm primary','download')}</div>
        </div>
        <div class="sr-filters rc-filters">
          ${driverSelect('rc-driver',drivers)}
          ${field('Loại khoản',choices('rc-type',types))}
          ${field('Tình trạng',choices('rc-stage',receiptStages))}
          ${field('Từ ngày','<input type="date" id="rc-from">')}
          ${field('Đến ngày','<input type="date" id="rc-to">')}
        </div>
        <div class="between wrap"><div class="wrap gap6">${rc('pending','Chờ xác nhận','chip')}${rc('today','Hôm nay','chip')}${rc('clear','Xóa bộ lọc','link')}</div>
          <span class="small" id="rc-scope"></span>
        </div>
        <div id="rc-metrics" class="sr-metrics"></div>
        <p class="small">Số còn thu theo bộ lọc, chỉ cộng khoản đã biết số tiền. Shipper báo nộp vẫn còn nợ đến khi văn phòng xác nhận đã nhận đủ. Tách riêng tiền công và hoa hồng.</p>
      </section>
      <div id="rc-list" class="stack"></div>
    </div>`
  }
  function receiptItem(row){
    const {d,p,amount,at,paid,missing,state,type,index}=row
    const status=state==='paid'?'green':state==='pending'?'blue':'orange'
    const target=type==='cod'?'orders':'outside'
    const missingText=type==='cod'?'Bổ sung cước và COD':'Chốt mức phí'
    return `<article class="sr-row rc-row" data-receipt-id="${index}" data-driver="${esc(d.id)}" data-receipt-kind="${type}" data-receipt-state="${state}">
      <div class="sr-grow"><div class="row rc-entry">${icon(type==='cod'?'package':'route',16)}<strong>${esc(receiptLabel(row))}</strong></div>
        <small>${types[type]} · ${stamp(at)}</small>
        ${type==='outside'&&p.rate!=null?`<small>${p.count} đơn × ${money(p.rate)} · ${esc(collecting(row))}</small>`:''}
      </div>
      <div><strong>${money(amount)}</strong>
        ${paid!=null?`<small>Nhận lúc ${stamp(paid)}</small>`:p.paidAt!=null?`<small>Báo nộp ${stamp(p.paidAt)}</small>`:p.rejectedAt!=null?`<small>Đã trả lại yêu cầu ${stamp(p.rejectedAt)}</small>`:''}
      </div>
      <div>${pill(receiptStages[state],status)}</div>
      <div class="wrap gap6 sr-actions">
        ${state==='paid'?'':missing?tab(target,missingText):rc('settle','Xác nhận thu','btn sm soft','check')}
        ${state==='pending'?rc('reject','Chưa nhận','btn sm'):''}
      </div>
    </article>`
  }
  function receiptGroup(group,view){
    const d=group.d,rows=group.rows
    return `<section class="card sr-section">
      <header class="between wrap">
        <h3>${driverName(d)}</h3>
        <div class="wrap rc-subtotals">
         ${['cod','outside'].map(type=>{
           const filtered=rows.filter(r=>r.type===type)
           if(!filtered.length)return ''
           const paid=view.stage==='paid'
           const value=paid?filtered.reduce((n,r)=>n+(r.amount??0),0):totalOf(rows,type)
           return `<span>${paid?'Đã nhận':'Còn thu'} ${type==='cod'?'COD':'phí ngoài'} <b>${money(value)}</b></span>`
         }).join('')}
        </div>
      </header>
      ${rows.slice(0,view.perPerson).map(receiptItem).join('')}
      ${rows.length>view.perPerson?rc('expand','Xem thêm các khoản · Còn '+(rows.length-view.perPerson),'link sr-expand','chevron-down'):''}
    </section>`
  }

  function receiptConfirm(root,write,row,reject){
    const {d,p,type,at,amount}=row
    const action=reject?'rejectPayment':type==='cod'?'settle':'outsideCollect'
    const body={action,id:d.id,version:d.version,...(type==='cod'?{ref:p.ref}:{trip:p.id})}
    const title=reject?'Chưa nhận đủ tiền?':'Xác nhận đã thu đủ?'
    const help=reject?'Khoản này vẫn còn phải thu. Shipper có thể kiểm tra rồi báo nộp lại.':
      type==='cod'?'Chỉ xác nhận sau khi đã nhận đủ tiền thu hộ. Số tiền đơn sẽ được khóa.':
      p.share?.flow==='manager'?'Chỉ xác nhận khi quản lý đã thu đủ phí từ shipper. Ghi nhận tiền quản lý nộp lại ở mục Hoa hồng.':
      'Chỉ xác nhận khi đã nhận đủ phí từ shipper. Mức phí của chuyến sẽ được khóa.'
    confirmation(root,'rc-confirm',write,title,
      `<div class="sr-check"><div class="between wrap"><strong>${esc(d.name)}</strong><b>${money(amount)}</b></div>
      <p>${types[type]} · ${esc(receiptLabel(row))} · ${stamp(at)}</p>
      <p class="small">${esc(collecting(row))}${p.paidAt!=null?' · Báo nộp lúc '+stamp(p.paidAt):' · Chưa báo nộp'}</p></div>${line(esc(help)+' Thao tác này chỉ ghi sổ.','info')}`,
      body,reject?'Trả lại yêu cầu':'Đã nhận '+money(amount),reject?'Đã trả lại yêu cầu. Khoản phải thu vẫn được giữ nguyên.':'Đã ghi nhận '+money(amount)+' của '+d.name+'.',reject)
  }
  function receiptInit(drivers,now,write){
    const root=$('#rc-board')
    if(!root)return
    const initial={driver:'',stage:'open',type:'all',from:'',to:'',limit:30,perPerson:8}
    const view=viewOf(root,'rc',{...initial})
    const priority={pending:0,due:1,missing:2,paid:3}
    const today=date(now)
    const rows=drivers.flatMap(receiptRows).map((r,index)=>({...r,index,day:date(r.at)}))
    let selected=[]
    function draw(){
      for(const [cmd,on] of [['pending',view.stage==='pending'],['today',view.from===today&&view.to===today]]){
        const el=root.querySelector('[data-receipt="'+cmd+'"]')
        el.classList.toggle('active',on)
        el.setAttribute('aria-pressed',String(on))
      }
      const list=$('#rc-list'),metrics=$('#rc-metrics')
      if(view.from&&view.to&&view.from>view.to){
        selected=[];metrics.innerHTML='';$('#rc-scope').textContent=''
        list.innerHTML='<div class="fl-alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</div>'
        return
      }
      selected=rows.filter(r=>(!view.driver||view.driver===r.d.id)&&(view.type==='all'||view.type===r.type)&&
        (view.stage==='all'||view.stage===r.state||(view.stage==='open'&&r.state!=='paid'))&&
        (!view.from||r.day>=view.from)&&(!view.to||r.day<=view.to))
      selected.sort((a,b)=>priority[a.state]-priority[b.state]||(a.state==='paid'?b.paid-a.paid:a.state==='pending'?a.p.paidAt-b.p.paidAt:a.at-b.at))
      const groups=new Map()
      for(const r of selected){
        if(!groups.has(r.d.id))groups.set(r.d.id,{d:r.d,rows:[]})
        groups.get(r.d.id).rows.push(r)
      }
      $('#rc-scope').textContent=groups.size+' shipper · '+selected.length+' khoản'
      const paidOnly=view.stage==='paid'
      const sum=type=>paidOnly?selected.filter(r=>r.type===type).reduce((total,r)=>total+r.amount,0):totalOf(selected,type)
      metrics.innerHTML=
        metric(paidOnly?'COD đã nhận':'COD còn thu',money(sum('cod')),'package','blue')+
        metric(paidOnly?'Phí ngoài đã nhận':'Phí ngoài còn thu',money(sum('outside')),'route','green')+
        metric(paidOnly?'Shipper đã nộp':'Chờ xác nhận',paidOnly?groups.size:selected.filter(r=>r.state==='pending').length,'clock','orange')+
        metric(paidOnly?'Khoản đã nhận':'Thiếu dữ liệu',paidOnly?selected.length:selected.filter(r=>r.missing).length,'file-text','purple')
      if(!selected.length){
        list.innerHTML=`<div class="card empty">${icon('circle-check',28)}<h3>${!rows.length?'Chưa có khoản cần đối soát':'Không có khoản phù hợp'}</h3>
          <p>Chỉ gồm COD của đơn giao thành công và phí chuyến ngoài có đơn. Khoản bằng 0 không cần xác nhận.</p>
          <div class="wrap">${tab('orders','Đơn & COD')}${tab('outside','Đơn ngoài')}</div></div>`
        return
      }
      list.innerHTML=Array.from(groups.values()).slice(0,view.limit).map(g=>receiptGroup(g,view)).join('')+
        (groups.size>view.limit?`<div class="center">${rc('more','Xem thêm shipper','btn','chevron-down')}</div>`:'')
    }
    const keys=['driver','stage','type','from','to']
    bind(root,view,'rc',keys,draw)
    function show(patch){
      Object.assign(view,{limit:30,perPerson:8},patch)
      for(const key of keys)$('#rc-'+key).value=view[key]
      draw()
    }
    root.onclick=e=>{
      const b=e.target.closest('[data-receipt]')
      if(!b||b.disabled)return
      const cmd=b.dataset.receipt
      if(cmd==='clear')return show(initial)
      if(cmd==='more'){view.limit+=30;draw();return}
      if(cmd==='expand'){view.perPerson+=20;draw();return}
      if(cmd==='today'){
        const date=view.from===today&&view.to===today?'':today
        return show({from:date,to:date})
      }
      if(cmd==='pending')return show({stage:view.stage==='pending'?'open':'pending'})
      if(cmd==='csv')return csv('Cong-no-shipper-'+today,[['Shipper','Loại khoản','Mã đơn','Mã chuyến ngoài','Số đơn','Hoàn tất','Bên thu','COD','Phí ngoài','COD còn thu','Phí ngoài còn thu','Trạng thái','Báo nộp lúc','Trả lại yêu cầu lúc','Đã nhận lúc'],
        ...selected.map(r=>[r.d.name,types[r.type],r.ref,r.type==='outside'?r.p.id:'',r.type==='outside'?r.p.count:1,stamp(r.at),collecting(r),r.type==='cod'?r.amount:'',r.type==='outside'?r.amount:'',
          r.type==='cod'?(r.paid==null?r.amount:0):'',r.type==='outside'?(r.paid==null?r.amount:0):'',receiptStages[r.state],stamp(r.p.paidAt),stamp(r.p.rejectedAt),stamp(r.paid)])])
      if(cmd!=='settle'&&cmd!=='reject')return
      const row=rows[Number(b.closest('[data-receipt-id]')?.dataset.receiptId)]
      if(!row||row.paid!=null||row.missing||(cmd==='reject'&&row.state!=='pending'))return notify('Hãy làm mới công nợ và kiểm tra lại.')
      receiptConfirm(root,write,row,cmd==='reject')
    }
    draw()
  }

  globalThis.ryoShifts={render:shiftRender,init:shiftInit}
  globalThis.ryoReceipts={render:receiptRender,init:receiptInit}
})()
