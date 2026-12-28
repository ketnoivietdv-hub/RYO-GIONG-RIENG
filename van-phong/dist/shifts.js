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
  const foldName=s=>String(s||'').trim().toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d')
  const vnMin=ms=>{
    const t=((ms+7*3600000)%86400000+86400000)%86400000
    return Math.floor(t/60000)
  }
  const overlapMin=(a0,a1,b0,b1)=>{
    const span=(from,to)=>to<=from?to+1440:to
    return Math.max(0,Math.min(span(a0,a1),span(b0,b1))-Math.max(a0,b0))
  }
  function suggestDrivers(people,shifts,start,end,name,now){
    const since=now-21*dayMs,scored=[]
    for(const d of people){
      if(shifts.some(row=>row.driverId===d.id&&(row.state==='approved'||(row.state==='pending'&&row.start>now))&&row.start<end&&row.end>start))continue
      let score=0,why=''
      for(const s of shifts){
        if(s.driverId!==d.id||(s.state!=='approved'&&s.state!=='pending')||s.end<since)continue
        if(name&&s.name&&foldName(s.name)===foldName(name)){score+=3;why=s.name}
        const ov=overlapMin(vnMin(s.start),vnMin(s.end),vnMin(start),vnMin(end))
        if(ov>=120)score+=2
        else if(ov>=30)score+=1
      }
      if(score>0)scored.push({d,score,why})
    }
    scored.sort((a,b)=>b.score-a.score||a.d.name.localeCompare(b.d.name,'vi'))
    return scored.slice(0,3)
  }
  function suggestBox(rows){
    if(!rows.length)return '<p class="small" id="sh-suggest">Chưa có gợi ý — chưa có ca tương tự.</p>'
    return `<div class="sh-suggest" id="sh-suggest"><small>Gợi ý theo ca đã xếp</small><div class="wrap gap6">${
      rows.map(r=>`<button type="button" class="chip" data-suggest="${esc(r.d.id)}">${esc(r.d.name)}${r.why?' · '+esc(r.why):''}</button>`).join('')
    }</div></div>`
  }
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
      if(!node)continue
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
  const stages={live:'Đang dùng',open:'Ca trống',pending:'Chờ duyệt',approved:'Đã xếp ca',upcoming:'Sắp tới',on:'Đang trong ca',left:'Đã ra ca',late:'Vào trễ',missing:'Chưa vào ca',absent:'Vắng',finished:'Đã kết thúc',closed:'Đã hủy',expired:'Quá hạn duyệt',all:'Tất cả'}
  const scanStages={live:'Đang dùng',open:'Ca trống',pending:'Chờ duyệt',late:'Vào trễ',all:'Tất cả'}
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
          <h2>Lịch làm việc</h2>
          <div class="wrap">${sh('add','Tạo ca','btn primary','calendar-plus')}${refresh}${sh('csv','CSV','btn sm','download')}</div>
        </div>
        <div class="wrap gap6" id="sh-ranges">${sh('today','Hôm nay','chip')}${sh('next','7 ngày tới','chip')}${sh('past','7 ngày qua','chip')}${sh('all','Tất cả ngày','chip')}</div>
        <div class="sr-filters sh-scan">
          ${driverSelect('sh-person',drivers)}
          ${field('Xem',choices('sh-stage',scanStages))}
        </div>
        <p class="small" id="sh-tally"></p>
      </section>
      <div id="sh-list" class="stack"></div>
    </div>`
  }
  function shiftRow(row){
    const {s,d,a}=row
    const vacant=a.kind==='open',pending=a.kind==='pending',upcoming=a.kind==='upcoming'
    const unassigned=!s.driverId
    const actions=(vacant||(d&&(pending||upcoming)))?`<div class="wrap gap6 sr-actions">
      ${vacant?sh('fill','Gắn','btn sm primary','user-plus'):''}
      ${pending&&d?.enabled?sh('approve','Duyệt','btn sm primary','check'):''}
      ${pending?sh('reject','Từ chối','btn sm'):(upcoming||vacant)?sh('cancel','Hủy','btn sm danger'):''}
    </div>`:''
    const who=unassigned?'Chưa gắn':d?driverName(d):'Không còn trong danh sách'
    const watch=a.kind==='late'||a.kind==='missing'||a.kind==='on'||a.late
    return `<article class="sr-row sh-row" data-shift-id="${esc(s.id)}">
      <time datetime="${esc(local(s.start))}">${period(s.start,s.end)}</time>
      <div class="sr-who"><strong>${who}</strong>${s.name?`<small>${esc(s.name)}</small>`:''}</div>
      <div class="sr-flag"><div class="wrap gap6">${pill(vacant?'Ca trống':a.label,vacant?'blue':a.tone)}${a.late?pill('Trễ '+a.late+' phút','orange'):''}</div>
        ${watch&&a.detail?`<small>${esc(a.detail)}</small>`:''}</div>
      ${actions}
    </article>`
  }
  function shiftEditor(root,drivers,now,write,view,shifts){
    const people=drivers.filter(d=>d.enabled)
    const tomorrow=date(now+dayMs),max=date(now+90*dayMs)
    const preset=view.from&&view.from>=tomorrow&&view.from<=max?view.from:tomorrow
    modal('Tạo ca làm việc',`<div class="stack" id="sh-editor">
      <div class="fields">${field('Tên ca',`<input type="text" id="sh-name" list="sh-names" maxlength="40" value="Ca sáng" placeholder="Ca sáng, Ca tối" autocomplete="off"><datalist id="sh-names">${option('Ca sáng','Ca sáng')}${option('Ca tối','Ca tối')}</datalist>`)}
      ${field('Shipper',`<select id="sh-driver">${option('','Chưa gắn · chọn sau')}${people.map(d=>option(d.id,d.name)).join('')}</select>`)}</div>
      ${field('Ngày bắt đầu ca',`<input type="date" id="sh-date" min="${date(now)}" max="${max}" value="${preset}">`)}
      <div class="fields">${field('Giờ vào','<input type="time" id="sh-start" value="06:00">')}${field('Giờ ra','<input type="time" id="sh-end" value="14:00">')}</div>
      <div class="wrap gap6">
        <button type="button" class="chip" data-preset="06:00" data-name="Ca sáng">Sáng · 06:00 – 14:00</button>
        <button type="button" class="chip" data-preset="14:00" data-name="Ca tối">Chiều · 14:00 – 22:00</button>
      </div>
      <div id="sh-preview" role="status" aria-live="polite"></div>
      <div id="sh-suggest-box"></div>
      <p class="small">Tên ca hiện trên lịch. Để trống shipper nếu gắn sau. Giờ ra sớm hơn giờ vào thì ca kết thúc hôm sau. Gợi ý theo ca đã xếp, không theo GPS.</p>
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
      const box=$('#sh-suggest-box')
      try{
        const body=read()
        const {start,end,name}=body
        const vacant=body.action==='shiftOpen'
        preview.innerHTML=line(`<b>${esc(name)}</b> · ${duration(end-start)} · ${nice(date(start))} · ${period(start,end)}${date(start)!==date(end)?' · Ra ngày '+nice(date(end)):''}${vacant?' · Chưa gắn shipper':''}`,'calendar-check')
        save.disabled=false
        save.textContent=vacant?'Tạo ca trống':'Xác nhận xếp ca'
        if(box)box.innerHTML=suggestBox(suggestDrivers(people,shifts,start,end,name,now))
      }catch(e){
        preview.innerHTML=`<div class="fl-alert">${esc(e.message)}</div>`
        save.disabled=true
        if(box)box.innerHTML=suggestBox([])
      }
    }
    form.oninput=form.onchange=update
    form.onclick=e=>{
      const pick=e.target.closest('[data-suggest]')
      if(pick){
        $('#sh-driver').value=pick.dataset.suggest
        update()
        return
      }
      const chip=e.target.closest('[data-preset]')
      if(!chip)return
      const preset=chip.dataset.preset
      $('#sh-start').value=preset;$('#sh-end').value=preset==='06:00'?'14:00':'22:00'
      if(chip.dataset.name)$('#sh-name').value=chip.dataset.name
      update()
    }
    update()
    commit(root,save,write,read,'Đã lưu ca làm việc.',({start})=>{
      const day=date(start)
      const from=!view.from||view.from>day?day:view.from
      const to=!view.to||view.to<day?day:view.to
      return remember(view,{stage:'live',from,to,person:'',limit:30})
    })
  }
  function shiftAssigner(root,drivers,now,write,s,shifts){
    const people=drivers.filter(d=>d.enabled)
    if(!people.length)return notify('Cần ít nhất một shipper đang hoạt động.')
    modal('Gắn shipper vào ca',`<div class="stack" id="sh-assign">
      <div class="fields">${field('Tên ca',`<input type="text" id="sh-fill-name" list="sh-fill-names" maxlength="40" value="${esc(s.name||'')}" placeholder="Ca sáng, Ca tối" autocomplete="off"><datalist id="sh-fill-names">${option('Ca sáng','Ca sáng')}${option('Ca tối','Ca tối')}</datalist>`)}
      ${field('Shipper',`<select id="sh-fill-driver">${option('','Hãy chọn shipper')}${people.map(d=>option(d.id,d.name)).join('')}</select>`)}</div>
      <p class="small">${s.name?esc(s.name)+' · ':''}${nice(date(s.start))} · ${period(s.start,s.end)} · ${duration(s.end-s.start)}</p>
      <div id="sh-suggest-box">${suggestBox(suggestDrivers(people,shifts,s.start,s.end,s.name,now))}</div>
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
    form.onclick=e=>{
      const pick=e.target.closest('[data-suggest]')
      if(!pick)return
      $('#sh-fill-driver').value=pick.dataset.suggest
      update()
    }
    update()
    commit(root,save,write,read,'Đã gắn shipper vào ca.')
  }

  function shiftInit(drivers,now,write,data={}){
    const root=$('#sh-board')
    if(!root)return
    const today=date(now)
    const shifts=data.shifts||[],view=viewOf(root,'sh',{person:'',from:today,to:date(now+6*dayMs),stage:'live',limit:30})
    const people=new Map(drivers.map(d=>[d.id,d]))
    const timelineByDriver=new Map(drivers.map(d=>[d.id,timeline(d)]))
    const rows=shifts.map(s=>({s,d:people.get(s.driverId),date:date(s.start),a:attendance(s,now,timelineByDriver.get(s.driverId)||[])}))
    const byId=new Map(rows.map(row=>[row.s.id,row]))
    const ranges={today:[today,today],next:[today,date(now+6*dayMs)],past:[date(now-6*dayMs),today],all:['','']}
    const weekday=day=>new Date(day+'T12:00:00+07:00').toLocaleDateString('vi-VN',{weekday:'short',timeZone:'Asia/Ho_Chi_Minh'})
    const include=(r,key)=>key==='all'||(key==='live'?!['closed','expired'].includes(r.a.kind):key==='late'?r.a.late>0:key==='approved'?r.s.state==='approved':r.a.kind===key)
    let selected=[]
    function draw(){
      for(const b of root.querySelectorAll('#sh-ranges button')){
        const [start,end]=ranges[b.dataset.shift]
        const live=view.from===start&&view.to===end
        b.classList.toggle('active',live);b.setAttribute('aria-pressed',String(live))
      }
      const list=$('#sh-list'),tally=$('#sh-tally')
      if(view.from&&view.to&&view.from>view.to){
        selected=[]
        if(tally)tally.textContent=''
        list.innerHTML='<div class="fl-alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</div>'
        return
      }
      const group=rows.filter(r=>(!view.person||r.s.driverId===view.person)&&(!view.from||r.date>=view.from)&&(!view.to||r.date<=view.to))
      selected=group.filter(r=>include(r,view.stage))
      // Show today's and upcoming work first. Put the most recent past days next.
      selected.sort((a,b)=>a.date===b.date?a.s.start-b.s.start:
        a.date>=today&&b.date>=today?a.s.start-b.s.start:a.date<today&&b.date<today?b.s.start-a.s.start:a.date>=today?-1:1)
      const vacant=selected.filter(r=>r.a.kind==='open').length
      if(tally)tally.textContent=selected.length?`${selected.length} ca${vacant?` · ${vacant} trống`:''}`:''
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
      list.innerHTML=Array.from(groups,([day,entries])=>{
        const label=day===today?'Hôm nay':day===date(now+dayMs)?'Ngày mai':weekday(day)
        return `<section class="card sr-section">
        <header class="between"><h3>${label} · ${nice(day)}</h3><small>${entries.length} ca</small></header>
        ${entries.map(shiftRow).join('')}</section>`
      }).join('')+
        (selected.length>view.limit?`<div class="center">${sh('more','Xem thêm · Còn '+(selected.length-view.limit)+' ca','btn','chevron-down')}</div>`:'')
    }
    bind(root,view,'sh',['person','stage'],draw)
    function show(patch){
      Object.assign(view,{limit:30},patch)
      for(const key of ['person','stage']){
        const node=$('#sh-'+key)
        if(node)node.value=view[key]
      }
      draw()
    }
    root.onclick=e=>{
      const b=e.target.closest('[data-shift],[data-sh-count]')
      if(!b||b.disabled)return
      const cmd=b.dataset.shift,key=b.dataset.shCount
      if(key)return show({stage:view.stage===key?'all':key})
      if(Object.hasOwn(ranges,cmd))return show({from:ranges[cmd][0],to:ranges[cmd][1]})
      if(cmd==='reset')return show({person:'',from:today,to:date(now+6*dayMs),stage:'live'})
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

  const receiptStages={open:'Cần thu',pending:'Chờ xác nhận',due:'Chưa nộp',missing:'Thiếu số liệu',paid:'Đã nhận',all:'Tất cả'}
  const types={all:'COD và phí',cod:'Thu hộ COD',outside:'Phí'}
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
  const receiptLabel=r=>r.ref||r.p.count+' đơn tự đi'
  const feeKind=r=>r.ref?'Phí VP giao':'Phí tự đi'
  function receiptRender(drivers,now){
    return `<div id="rc-board" class="stack sr-board">
      <section class="card pad stack">
        <div class="between wrap">
          <div><h2>Thu từ shipper</h2><p class="small">Chốt từng ngày. Cộng sổ theo ngày, tuần, tháng ở Bảng kê.</p></div>
          <div class="wrap">${refresh}${rc('csv','CSV','btn sm','download')}<button type="button" class="btn sm" data-fleet="tab" data-id="report">${icon('calendar-range',16)} Bảng kê</button></div>
        </div>
        <div class="wrap gap6" id="rc-ranges">${rc('open','Cần thu','chip')}${rc('pending','Chờ xác nhận','chip')}${rc('missing','Thiếu số liệu','chip')}${rc('paid','Đã nhận','chip')}${rc('today','Hôm nay','chip')}</div>
        <div class="sr-filters rc-scan">
          ${driverSelect('rc-driver',drivers)}
          ${field('Khoản',choices('rc-type',types))}
          ${field('Xem',choices('rc-stage',receiptStages))}
        </div>
        <div class="sr-metrics" id="rc-metrics"></div>
      </section>
      <div id="rc-list" class="stack"></div>
    </div>`
  }
  function receiptItem(row){
    const {p,amount,at,paid,missing,state,type,index}=row
    const status=state==='paid'?'green':state==='pending'?'blue':'orange'
    const target=type==='cod'?'orders':'outside'
    const missingText=type==='cod'?'Bổ sung COD':'Chốt phí'
    const hint=type==='outside'&&p.rate!=null?`${p.count} × ${money(p.rate)} · ${collecting(row)}`:type==='outside'?collecting(row):''
    return `<article class="sr-row rc-row" data-receipt-id="${index}" data-driver="${esc(row.d.id)}" data-receipt-kind="${type}" data-receipt-state="${state}">
      <span class="rc-kind">${type==='cod'?'COD':feeKind(row)}</span>
      <div class="sr-who"><strong>${esc(receiptLabel(row))}</strong><small>${stamp(at)}${hint?' · '+esc(hint):''}</small></div>
      <div class="rc-amt"><strong>${missing?'Chưa có số':money(amount)}</strong>
        ${paid!=null?`<small>Nhận ${stamp(paid)}</small>`:p.paidAt!=null?`<small>Báo nộp ${stamp(p.paidAt)}</small>`:p.rejectedAt!=null?`<small>Trả lại ${stamp(p.rejectedAt)}</small>`:''}</div>
      <div class="sr-flag">${pill(receiptStages[state],status)}</div>
      <div class="wrap gap6 sr-actions">
        ${state==='paid'?'':missing?tab(target,missingText):state==='pending'?rc('settle','Xác nhận thu','btn sm primary','check'):''}
        ${state==='pending'?rc('reject','Chưa nhận','btn sm'):''}
      </div>
    </article>`
  }
  const feeRows=(rows,self)=>rows.filter(r=>r.type==='outside'&&!r.ref===self)
  const sumAmt=(rows,unpaid)=>rows.reduce((n,r)=>n+(unpaid&&r.paid!=null?0:r.amount??0),0)
  function owedOf(d){
    const all=receiptRows(d)
    const numbered=all.filter(r=>r.state==='due'||r.state==='pending')
    const feeSelf=sumAmt(feeRows(numbered,true),true)
    const feeOffice=sumAmt(feeRows(numbered,false),true)
    return {cod:totalOf(numbered,'cod'),fee:feeSelf+feeOffice,feeSelf,feeOffice,miss:all.filter(r=>r.state==='missing').length}
  }
  function receiptGroup(group,view){
    const d=group.d,rows=group.rows,shown=rows.slice(0,view.perPerson)
    const owed=owedOf(d)
    const paid=view.stage==='paid'
    const canChot=view.stage==='open'&&owed.cod+owed.fee>0
    const due=paid
      ? {cod:sumAmt(rows.filter(r=>r.type==='cod')),feeSelf:sumAmt(feeRows(rows,true)),feeOffice:sumAmt(feeRows(rows,false))}
      : {cod:owed.cod,feeSelf:owed.feeSelf,feeOffice:owed.feeOffice}
    due.fee=due.feeSelf+due.feeOffice
    const blocks=[['COD',r=>r.type==='cod',due.cod],['Phí tự đi',r=>r.type==='outside'&&!r.ref,due.feeSelf],['Phí VP giao',r=>r.type==='outside'&&r.ref,due.feeOffice]].map(([label,pick,value])=>{
      const list=shown.filter(pick)
      if(!list.length)return ''
      const head=view.stage==='missing'?'Thiếu số':(paid?'Đã nhận ':'Phải nộp ')+money(value)
      return `<div class="rc-block"><header class="between"><strong>${label}</strong><b>${head}</b></header>${list.map(receiptItem).join('')}</div>`
    }).join('')
    return `<section class="card sr-section" data-driver="${esc(d.id)}">
      <header class="between wrap"><h3>${driverName(d)}</h3>
        ${canChot?rc('chot','Chốt '+money(owed.cod+owed.fee),'btn primary','check'):`<small>${rows.length} khoản</small>`}</header>
      ${view.stage==='missing'?'':`<div class="rc-due">
        <div><small>Phải nộp COD</small><b>${money(due.cod)}</b></div>
        <div><small>Phí tự đi</small><b>${money(due.feeSelf)}</b></div>
        <div><small>Phí VP giao</small><b>${money(due.feeOffice)}</b></div>
        <div class="rc-due-total"><small>${paid?'Đã nhận':'Tổng nộp'}</small><b>${money(due.cod+due.fee)}</b></div>
      </div>`}
      ${view.stage==='open'&&owed.miss?`<p class="small rc-miss">${owed.miss} khoản thiếu số liệu, không gộp vào số trên.</p>`:''}
      ${blocks}
      ${rows.length>view.perPerson?rc('expand','Xem thêm các khoản · Còn '+(rows.length-view.perPerson),'link sr-expand','chevron-down'):''}
    </section>`
  }

  function receiptChot(root,write,d,cod,fee){
    const total=cod+fee
    confirmation(root,'rc-confirm',write,'Chốt thu với '+d.name+'?',
      `<div class="sr-check"><div class="between"><span>COD phải nộp</span><b>${money(cod)}</b></div>
      <div class="between"><span>Phí phải nộp</span><b>${money(fee)}</b></div>
      <div class="between"><span>Tổng</span><b>${money(total)}</b></div>
      <p class="small">Khoản thiếu số liệu không chốt. Chỉ ghi sổ, không chuyển tiền.</p></div>`,
      {action:'collectDue',id:d.id,version:d.version,expectedCod:cod,expectedFee:fee},
      'Chốt '+money(total),'Đã chốt '+money(total)+' của '+d.name+'.')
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
    const include=(r,key)=>key==='all'||(key==='open'?r.state==='due'||r.state==='pending':key===r.state)
    const today=date(now)
    const rows=drivers.flatMap(receiptRows).map((r,index)=>({...r,index,day:date(r.at)}))
    let selected=[]
    function draw(){
      for(const b of root.querySelectorAll('#rc-ranges [data-receipt]')){
        const cmd=b.dataset.receipt
        const on=cmd==='today'?view.from===today&&view.to===today:view.stage===cmd
        b.classList.toggle('active',on)
        b.setAttribute('aria-pressed',String(on))
      }
      const list=$('#rc-list'),metrics=$('#rc-metrics')
      if(view.from&&view.to&&view.from>view.to){
        selected=[];if(metrics)metrics.innerHTML=''
        list.innerHTML='<div class="fl-alert">Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.</div>'
        return
      }
      const scoped=rows.filter(r=>(!view.driver||view.driver===r.d.id)&&(view.type==='all'||view.type===r.type)&&
        (!view.from||r.day>=view.from)&&(!view.to||r.day<=view.to))
      selected=scoped.filter(r=>include(r,view.stage))
      selected.sort((a,b)=>priority[a.state]-priority[b.state]||(a.state==='paid'?b.paid-a.paid:a.state==='pending'?a.p.paidAt-b.p.paidAt:a.at-b.at))
      const groups=new Map()
      for(const r of selected){
        if(!groups.has(r.d.id))groups.set(r.d.id,{d:r.d,rows:[]})
        groups.get(r.d.id).rows.push(r)
      }
      const paidOnly=view.stage==='paid'
      const sum=type=>paidOnly?selected.filter(r=>r.type===type).reduce((total,r)=>total+(r.amount??0),0):totalOf(selected,type)
      const nPend=selected.filter(r=>r.state==='pending').length
      const nMiss=scoped.filter(r=>r.state==='missing').length
      const dueLabel=paidOnly?'đã nhận':'cần thu'
      if(metrics)metrics.innerHTML=view.stage==='missing'
        ? `${groups.size?`<div class="sr-metric"><small>Shipper</small><b>${groups.size}</b></div>`:''}<div class="sr-metric"><small>Thiếu số liệu</small><b>${selected.length}</b></div>`
        : `<div class="sr-metric"><small>COD ${dueLabel}</small><b>${money(sum('cod'))}</b></div>
        <div class="sr-metric"><small>Phí tự đi ${dueLabel}</small><b>${money(sumAmt(feeRows(selected,true),!paidOnly))}</b></div>
        <div class="sr-metric"><small>Phí VP giao ${dueLabel}</small><b>${money(sumAmt(feeRows(selected,false),!paidOnly))}</b></div>
        ${groups.size?`<div class="sr-metric"><small>Shipper</small><b>${groups.size}</b></div>`:''}
        ${nPend?`<div class="sr-metric"><small>Chờ xác nhận</small><b>${nPend}</b></div>`:''}`
      if(!selected.length){
        const missHint=view.stage==='open'&&nMiss
        list.innerHTML=`<div class="card empty">${icon('circle-check',28)}<h3>${!rows.length?'Chưa có khoản cần đối soát':missHint?'Không có khoản cần thu':'Không có khoản phù hợp'}</h3>
          <p>${missHint?nMiss+' đơn hoặc chuyến thiếu số liệu. Chốt phí hoặc bổ sung COD trước khi thu.':'COD đơn giao xong và phí chuyến ngoài có đơn. Khoản 0₫ không hiện ở đây.'}</p>
          <div class="wrap">${missHint?rc('missing','Xem thiếu số liệu','btn primary'):tab('orders','Đơn & COD')}${tab('outside','Đơn ngoài')}</div></div>`
        return
      }
      list.innerHTML=Array.from(groups.values()).slice(0,view.limit).map(g=>receiptGroup(g,view)).join('')+
        (groups.size>view.limit?`<div class="center">${rc('more','Xem thêm shipper','btn','chevron-down')}</div>`:'')
    }
    const keys=['driver','stage','type']
    bind(root,view,'rc',keys,draw)
    function show(patch){
      Object.assign(view,{limit:30,perPerson:8},patch)
      for(const key of keys){
        const node=$('#rc-'+key)
        if(node)node.value=view[key]
      }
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
      if(cmd==='open'||cmd==='pending'||cmd==='missing'||cmd==='paid')return show({stage:view.stage===cmd&&cmd!=='open'?'open':cmd})
      if(cmd==='csv')return csv('Cong-no-shipper-'+today,[['Shipper','Loại khoản','Mã đơn','Mã chuyến ngoài','Số đơn','Hoàn tất','Bên thu','COD','Phí ngoài','COD còn thu','Phí ngoài còn thu','Trạng thái','Báo nộp lúc','Trả lại yêu cầu lúc','Đã nhận lúc'],
        ...selected.map(r=>[r.d.name,types[r.type],r.ref,r.type==='outside'?r.p.id:'',r.type==='outside'?r.p.count:1,stamp(r.at),collecting(r),r.type==='cod'?r.amount:'',r.type==='outside'?r.amount:'',
          r.type==='cod'?(r.paid==null?r.amount:0):'',r.type==='outside'?(r.paid==null?r.amount:0):'',receiptStages[r.state],stamp(r.p.paidAt),stamp(r.p.rejectedAt),stamp(r.paid)])])
      if(cmd==='chot'){
        const d=drivers.find(x=>x.id===b.closest('[data-driver]')?.dataset.driver)
        if(!d)return notify('Hãy làm mới công nợ và kiểm tra lại.')
        const owed=owedOf(d)
        if(!owed.cod&&!owed.fee)return notify('Không còn khoản có số để chốt.')
        return receiptChot(root,write,d,owed.cod,owed.fee)
      }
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
