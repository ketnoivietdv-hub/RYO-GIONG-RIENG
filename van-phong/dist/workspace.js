
'use strict'
let libQuery='',libChannel='',calChannel='',cloudCopy=null
const channelTitle=p=>[p.channel,p.account].filter(Boolean).join(' · ')
const networkKind=c=>c==='Story'?'Facebook':c
const defaultChannel=c=>state.accounts.find(a=>a.default&&a.channel===networkKind(c))?.name||''
const deviceEdition=()=>Boolean(globalThis.ryoAssets||globalThis.ryoStandalone)
function targetPicker(id,channel,account=undefined){
 const records=state.accounts.filter(a=>a.channel===networkKind(channel))
 if(!records.length&&!account)return ''
 const values=['',...new Set([...records.map(a=>a.name),...(account?[account]:[])])]
 return field('Tài khoản dự kiến',`<select id="${id}">${values.map(a=>`<option value="${esc(a)}" ${a===(account??defaultChannel(channel))?'selected':''}>${esc(a||'Chưa chọn')}</option>`).join('')}</select>`)
}
function accountsPanel(){
 return `<section class="card pad stack">${head('Trang và tài khoản',op('acc:add','Thêm','plus','btn sm primary'))}
 <p class="muted">Đặt tên cho từng Fanpage hoặc tài khoản Zalo để phân loại bài viết và câu hỏi. Đây là danh sách nội bộ, không đăng nhập tài khoản.</p>
 ${state.accounts.map(a=>`<div class="between account-row"><div class="row grow">${net(a.channel)}<div class="grow"><strong class="truncate">${esc(a.name)}</strong><small>${a.channel}${a.default?' · Mặc định':''}</small></div></div><div class="row gap6">${a.default?'':ib('acc:default:'+a.id,'check','Dùng mặc định')}${ib('acc:delete:'+a.id,'trash','Bỏ tài khoản')}</div></div>`).join('')}
 </section>`
}
async function accountAction(action){
 const [,type,id]=action.split(':'),accounts=state.accounts,a=accounts.find(x=>x.id===id)
 if(type==='add')return modal('Thêm kênh làm việc',field('Kênh',select('network',['Facebook','Zalo'],'Facebook'))+field('Tên hiển thị',textInput('accountName','','Ví dụ, Ryo Giồng Riềng',60))+line('Chỉ nhập tên gợi nhớ. Không nhập mật khẩu, mã xác minh hoặc khóa riêng.')+op('acc:save','Thêm tài khoản','plus','btn primary'))
 if(type==='save'){
  const channel=$('#network').value,name=$('#accountName').value.trim()
  if(!name||accounts.some(a=>a.channel===channel&&a.name.toLowerCase()===name.toLowerCase()))throw Error('Cần tên tài khoản mới, không trùng tên đã lưu.')
  accounts.push({id:uid(),name,channel,default:!accounts.some(a=>a.channel===channel)})
 }
 if(type==='default')for(const x of accounts)if(x.channel===a.channel)x.default=x.id===id
 if(type==='delete')return confirmAction('Bỏ kênh khỏi danh sách?',a.name+' sẽ không còn trong danh sách chọn. Tên kênh vẫn được giữ trên nội dung cũ.','acc:remove:'+id,'Bỏ kênh',true)
 if(type==='remove'){
  state.accounts=accounts.filter(x=>x!==a)
  if(a.default){const next=state.accounts.find(x=>x.channel===a.channel);if(next)next.default=true}
 }
 if(planTemp&&!planTemp.custom)planTemp=null
 await persist();render();savedToast('Đã cập nhật danh sách kênh.')
}
function filterPicker(id,current){
 let choices=socialChannels.map(c=>[c,c==='Ryo'?'Thông báo Ryo':c])
 const accounts=[...new Set(items().filter(p=>p.account).map(channelTitle))]
 choices.push(...accounts.map(n=>[n,n]))
 if(current&&!choices.some(([c])=>c===current))choices.push([current,current])
 return `<select id="${id}" aria-label="Lọc theo kênh"><option value="">Tất cả kênh</option>${choices.map(([c,label])=>`<option value="${esc(c)}" ${c===current?'selected':''}>${esc(label)}</option>`).join('')}</select>`
}
const cleanSearch=s=>s.toLowerCase().normalize('NFD').replace(/\p{M}/gu,'').replace(/đ/g,'d')
const matchChannel=(p,q)=>!q||p.channel===q||channelTitle(p)===q
const matchCalendar=p=>matchChannel(p,calChannel)
const matchLibrary=p=>matchChannel(p,libChannel)&&cleanSearch([p.title,p.text,channelTitle(p)].join(' ')).includes(cleanSearch(libQuery.trim()))
function librarySearch(){return `<div class="wrap library-search">${textInput('libQuery',libQuery,'Tìm bài theo tiêu đề, nội dung, tài khoản…')}${filterPicker('libChannel',libChannel)}</div>`}
function refreshLibrary(){
 if(!$('#libraryRows'))return
 const choices=items().filter(matchLibrary).filter(p=>libraryFilter==='all'||p.state===libraryFilter||libraryFilter==='scheduled'&&p.state==='remind').sort((a,b)=>(b.updated||0)-(a.updated||0))
 $('#libraryRows').innerHTML=choices.map(postRow).join('')||empty('Không tìm thấy bài phù hợp.')
}
function downloadPanel(){
 if(globalThis.ryoAssets)return line('Bạn đang dùng bản ngoại tuyến. '+op('guide','Cách cài máy chủ','','link'))
 return `<div class="wrap">${op('dp:html','Tải bản mở ngay (.html)','download','btn primary')}${globalThis.ryoStandalone?'':'<a class="btn primary" href="/ma-nguon.zip" download="Ryo-Giong-Rieng.zip">Tải toàn bộ mã nguồn</a>'+op('dp:zip','Gói nội dung và API','download')}<a href="./ket-noi.txt" class="btn" target="_blank" rel="noopener noreferrer">${icon('book-open',17)}Cách kết nối</a></div>`
}
// Cloud copies are opt-in. Manual conversations stay in the current browser.
function storagePanel(){
 if(deviceEdition()||location.protocol==='file:')return ''
 return `<section class="card pad stack">
 ${head('<span class="row">'+icon('cloud',21)+'Đồng bộ hai máy</span>')}
 <p>Chuyển bài viết, lịch, ảnh, hồ sơ, mẫu trả lời, danh sách kênh và báo cáo giữa các thiết bị dùng cùng tài khoản ChatGPT.</p>
 <p class="small">Chỉ đồng bộ khi bạn chọn lưu hoặc tải. Có cả sổ thu chi. Tin nhắn và danh bạ khách vẫn ở trên máy này. Tối đa 18 MB mỗi bản lưu.</p>
 <div>${op('cl:check','Kiểm tra bản lưu','cloud','btn soft')}</div>
 </section>`
}
const syncInfoKey='ryo-office-cloud-base'
let activeRevision=''
function getRev(){try{return activeRevision||localStorage.getItem(syncInfoKey)||''}catch{return activeRevision}}
function keepRev(rev){activeRevision=rev;try{localStorage.setItem(syncInfoKey,rev)}catch{}}
function clearCloudRevision(){keepRev('');cloudCopy=null}
async function installOfficeCopy(next){
 await prepareRecovery(state)
 const prev=state
 state=next
 if(!await persist()){state=prev;throw Error('Thiết bị không đủ chỗ để lưu. Dữ liệu cũ vẫn được giữ nguyên.')}
 planTemp=null;draft=emptyPost();resetWorkday();ryoContacts.reset();replies.clear();selected='';calDay=calChannel=libQuery=libChannel=''
 libraryFilter='all';assistHistory=[];lastPrompt=lastOutput=query=''
 globalThis.resetPush?.()
}
async function remoteSnapshot(payload){
 const opts={referrerPolicy:'same-origin',method:payload?'PUT':'GET',credentials:'same-origin',cache:'no-store',headers:{'X-Ryo-Sync':'1'}}
 if(payload){
  opts.headers['Content-Type']='application/json';opts.body=JSON.stringify(payload)
  if(new Blob([opts.body]).size>18*1024*1024)throw Error('Bản lưu vượt 18 MB. Hãy tải tệp sao lưu trong Cài đặt.')
 }
 let response,obj
 try{response=await fetch('/api/office',opts);obj=await response.json()}catch{throw Error('Không kết nối được kho riêng. Hãy kiểm tra đăng nhập hoặc dùng tệp sao lưu.') }
 if(!response.ok||typeof obj?.revision==='undefined')throw Error(obj?.error||'Không đọc được bản lưu riêng.')
 return obj
}
const backupOffice=()=>({format:'ryo-1',...state,customers:undefined,posts:state.posts.filter(p=>!p.demo),threads:[],demo:false})
function summaryCopy(data){return `${data.posts.filter(x=>!x.demo).length} nội dung · ${data.replies?.length||0} mẫu trả lời · ${data.images.length} ảnh · ${data.cashbook?.length||0} phiếu thu chi · ${data.reports?.length||0} ngày báo cáo`}
async function storageAction(action){
 const cmd=action.split(':')[1]
 if(cmd==='check'){
  const remote=await remoteSnapshot()
  cloudCopy=remote
  const has=!!remote.data,stale=has&&remote.revision!==getRev()
  const updated=has?new Date(remote.updatedAt).toLocaleString('vi-VN',{timeZone:zone}):''
  return modal('Đồng bộ theo tài khoản',`<div><b>Trên thiết bị này</b><p class="muted">${summaryCopy(state)}</p></div>
  <div><b>Bản lưu riêng</b><p class="muted">${has?summaryCopy(remote.data)+'<br>'+esc(updated):'Chưa có bản lưu. Bắt đầu từ máy có dữ liệu bạn muốn giữ.'}</p></div>
  ${line(stale?'Có bản lưu từ thiết bị khác. Bạn có thể tải bản đó về máy, hoặc kiểm tra kỹ trước khi thay bằng dữ liệu ở đây.':'Bước 1. Lưu từ máy đang làm việc. Bước 2. Trên máy còn lại, kiểm tra bản lưu rồi chọn Tải về máy này. Không tự gộp dữ liệu.')}
  <div class="wrap">${has?op('cl:askPull','Tải về máy này','download',stale?'btn primary':'btn'):''}${op('cl:askWrite',has?'Thay bản lưu riêng':'Lưu lên tài khoản','cloud-upload',stale?'btn':'btn primary')}</div>
  ${op('backup','Tải bản sao dự phòng của máy này','download','link')}`)
 }
 if(!cloudCopy)throw Error('Vui lòng kiểm tra bản lưu trước.')
 if(cmd==='askWrite')return confirmAction('Lưu dữ liệu lên tài khoản?',(cloudCopy.data?'Thao tác này thay bản trên tài khoản bằng dữ liệu máy này. ':'')+'Bản lưu gồm hồ sơ chi nhánh, kênh, nội dung, mẫu trả lời, sổ thu chi, ảnh và báo cáo. Hãy kiểm tra dữ liệu riêng trong bài và ghi chú trước khi tiếp tục.','cl:write','Xác nhận lưu')
 if(cmd==='askPull')return confirmAction('Dùng bản lưu trên tài khoản?','Bài, lịch, ảnh, hồ sơ, kênh, mẫu trả lời, sổ thu chi và báo cáo trên máy sẽ được thay thế. Hội thoại và danh bạ được giữ lại. Hãy lưu bản dự phòng trước khi tiếp tục.','cl:pull','Xác nhận tải')
 if(cmd==='write'){
  const result=await remoteSnapshot({data:backupOffice(),revision:cloudCopy.revision})
  keepRev(result.revision);cloudCopy=null;closeModal();notify('Đã lưu lên tài khoản. Bạn có thể tải trên máy còn lại.');return
 }
 if(cmd==='pull'){
  const live=await remoteSnapshot()
  if(!live.data||live.revision!==cloudCopy.revision)throw Error('Dữ liệu đã thay đổi. Hãy kiểm tra lại bản lưu mới nhất.')
  const next=parseBackup(live.data)
  next.threads=state.threads;next.customers=state.customers;next.posts.push(...state.posts.filter(p=>p.demo));next.demo=state.demo
  await installOfficeCopy(next);keepRev(live.revision);cloudCopy=null;render();notify('Đã tải bản lưu về máy này.')
 }
}

