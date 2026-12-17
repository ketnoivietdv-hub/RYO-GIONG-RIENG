/* Ryo Giồng Riềng · Nhật ký kinh doanh. Classic script, local data only. */
;(() => {
  'use strict'
  const pageSize = 7
  const labels = ['Ngày', 'Tổng đơn', 'Giao thành công', 'Doanh thu (VNĐ)', 'Chi phí vận hành (VNĐ)', 'Ghi chú']
  const keys = ['date','orders','delivered','revenue','costs','notes']
  const periods = {today:'Hôm nay', week:'7 ngày qua', month:'Tháng này', all:'Tất cả'}
  const vn = new Intl.NumberFormat('vi-VN')
  const money = n => vn.format(n) + ' ₫'
  const viDate = s => s.split('-').reverse().join('/')
  const byDate = (a,b) => b.date.localeCompare(a.date)
  const entries = () => state.reports || []
  const lookup = date => entries().find(row => row.date === date)
  const fail = message => { throw new Error(message) }
  let filter = 'all', from = '', to = '', page = 0, pending = null

  function readDate(value) {
    const raw = String(value ?? '').trim()
    const dmy = raw.match(/^(\d{1,2})([/.-])(\d{1,2})\2(\d{4})$/)
    const date = dmy ? dmy[4]+'-'+dmy[3].padStart(2,'0')+'-'+dmy[1].padStart(2,'0') : raw
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || date.startsWith('0000') ||
        !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0,10) !== date)
      fail('Ngày không hợp lệ. Hãy dùng ngày/tháng/năm hoặc năm-tháng-ngày.')
    if (date > day()) fail('Chỉ nhập số liệu từ hôm nay trở về trước.')
    return date
  }

  function quantity(value, label, cash = false) {
    if (typeof value !== 'number' && typeof value !== 'string') fail('Hãy nhập '+label+'.')
    let s = String(value).trim()
    if (cash) s = s.replace(/\s*(?:vn[đd]|[đ₫])$/iu,'').trim()
    if (/^\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(s)) s = s.replace(/\D/g,'')
    if (!/^\d+$/.test(s) || !Number.isSafeInteger(Number(s)))
      fail('Hãy nhập '+label+' bằng số nguyên từ 0, không dùng số lẻ.')
    return Number(s)
  }

  function cleanRow(row) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) fail('Dòng số liệu không hợp lệ.')
    const date = readDate(row.date)
    const orders = quantity(row.orders,'tổng đơn')
    const delivered = quantity(row.delivered,'số đơn giao thành công')
    if (delivered > orders) fail('Số đơn giao thành công không thể lớn hơn tổng đơn.')
    const revenue = quantity(row.revenue,'doanh thu',true)
    const costs = quantity(row.costs,'chi phí vận hành',true)
    if (row.notes != null && typeof row.notes !== 'string') fail('Ghi chú không hợp lệ.')
    const notes = (row.notes || '').trim().replace(/\r\n?/g,'\n')
    if (notes.length > 500 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(notes))
      fail('Ghi chú chỉ nhận văn bản, tối đa 500 ký tự.')
    return {date,orders,delivered,revenue,costs,notes}
  }

  function totals(rows) {
    const sum = {orders:0,delivered:0,revenue:0,costs:0}
    for (const row of rows) {
      for (const key of Object.keys(sum)) {
        sum[key] += row[key]
        if (!Number.isSafeInteger(sum[key])) fail('Tổng quá lớn. Hãy kiểm tra lại các số đã nhập.')
      }
    }
    return {...sum,net:sum.revenue-sum.costs}
  }

  function parseReports(records = []) {
    if (!Array.isArray(records) || records.length > 20000) fail('Dữ liệu báo cáo không hợp lệ hoặc vượt 20.000 ngày.')
    const dates = new Set(), rows = []
    for (const item of records) {
      const row = cleanRow(item)
      if (dates.has(row.date)) fail('Ngày '+viDate(row.date)+' xuất hiện nhiều lần. Hãy gộp thành một dòng.')
      dates.add(row.date)
      rows.push(row)
    }
    totals(rows)
    return rows.sort(byDate)
  }

  // Protect spreadsheet cells even if whitespace or a full-width operator precedes a formula.
  const risky = /^[\s\u200b-\u200f\ufeff]*[=+@\-＝＋＠－]/u
  function csvCell(value) {
    const s = String(value)
    const safe = risky.test(s) || s.startsWith("'") ? "'" + s : s
    return /[\t\r\n,;"]/.test(safe) ? '"'+safe.replace(/"/g,'""')+'"' : safe
  }
  function csvText(rows) {
    const data = [labels,...rows.map(r => [viDate(r.date),r.orders,r.delivered,r.revenue,r.costs,r.notes])]
    return '\ufeff'+data.map(row => row.map(csvCell).join(';')).join('\r\n')+'\r\n'
  }
  function saveCSV(sample) {
    const rows = sample ? [{date:day(),orders:20,delivered:19,revenue:460000,costs:280000,notes:'Ví dụ, hãy thay bằng số liệu thực tế'}] : visible()
    if (!rows.length) fail('Khoảng ngày này chưa có số liệu để xuất.')
    const url = URL.createObjectURL(new Blob([csvText(rows)],{type:'text/csv;charset=utf-8'}))
    download(url,sample?'ryo-mau-bao-cao.csv':'ryo-bao-cao-'+rows.at(-1).date+'_'+rows[0].date+'.csv')
    setTimeout(()=>URL.revokeObjectURL(url),10000)
  }

  // Strict quoting, escaped double quotes and newlines within quoted notes.
  function splitCSV(text, separator) {
    const rows = []
    let line = 1, start = 1, quoted = false, ended = false, cell = '', fields = []
    function finishCell() {
      if (fields.length >= 6) fail('Dòng '+start+' có quá nhiều cột. Kiểm tra dấu phân cách hoặc tải tệp mẫu.')
      fields.push(cell.trim())
      cell = ''
      ended = false
    }
    function finishRow() {
      finishCell()
      if (fields.some(Boolean)) rows.push({fields,line:start})
      if (rows.length > 20001) fail('Tệp vượt 20.000 ngày.')
      fields = []
      start = ++line
    }
    for (let i=0;i<text.length;i++) {
      const ch = text[i]
      if (quoted) {
        if (ch === '"') {
          if (text[i+1] === '"') { cell+='"'; i++ }
          else { quoted=false; ended=true }
        } else { if (ch === '\n') line++; cell += ch }
      } else if (ch === separator) finishCell()
      else if (ch === '\n') finishRow()
      else if (ended) {
        if (!/\s/.test(ch)) fail('Dòng '+start+' có ký tự thừa sau dấu ngoặc kép.')
      } else if (ch === '"') {
        if (cell.trim()) fail('Dòng '+start+' có dấu ngoặc kép sai vị trí.')
        cell = ''
        quoted = true
      } else cell += ch
    }
    if (quoted) fail('Dòng '+start+' thiếu dấu ngoặc kép đóng.')
    if (cell || ended || fields.length) finishRow()
    return rows
  }
  const columns = [
    ['ngay','ngay bao cao','ngay thang','date'],
    ['tong don','tong so don','so don','don hang','tong don hang','orders'],
    ['giao thanh cong','da giao','don da giao','don giao thanh cong','so don giao thanh cong','don thanh cong','delivered'],
    ['doanh thu','tong doanh thu','revenue'],
    ['chi phi','tong chi phi','chi phi van hanh','tong chi phi van hanh','costs','cost'],
    ['ghi chu','notes','note']
  ]
  function columnIndex(raw) {
    const name = raw.normalize('NFD').toLowerCase().replace(/đ/g,'d').replace(/[\u0300-\u036f]/g,'')
      .replace(/[^a-z0-9]+/g,' ').trim().replace(/ (vnd|d)$/,'')
    return columns.findIndex(options => options.includes(name))
  }
  function parseCSV(input) {
    let text = input.replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/^([ \t]*\n)+/,'')
    const directive = text.match(/^sep=([;,\t])\n/i)
    if (directive) text = text.slice(directive[0].length)
    const header = text.split('\n',1)[0]
    const sep = directive?.[1] || [';',',','\t'].sort((a,b) => header.split(b).length-header.split(a).length)[0]
    const [first,...data] = splitCSV(text,sep)
    if (!first || !data.length) fail('Tệp cần một hàng tiêu đề và ít nhất một ngày có số liệu.')
    const order = first.fields.map(columnIndex)
    if (order.includes(-1) || new Set(order).size !== order.length || ![0,1,2,3,4].every(i=>order.includes(i)))
      fail('Tiêu đề cột không đúng mẫu. Hãy tải mẫu CSV rồi điền số liệu theo mẫu.')
    const rows = data.map(({fields,line}) => {
      if (fields.length !== order.length) fail('Dòng '+line+' không khớp số cột trong tiêu đề.')
      const row = Object.fromEntries(order.map((column,i)=>[keys[column],fields[i]]))
      if (row.notes?.startsWith("'") && (risky.test(row.notes.slice(1)) || row.notes.startsWith("''")))
        row.notes = row.notes.slice(1)
      try { return cleanRow(row) }
      catch (e) { fail('Dòng '+line+' · '+e.message) }
    })
    return parseReports(rows)
  }

  function visible() {
    let start = from, end = to
    if (filter !== 'custom') {
      end = day()
      start = {all:'',today:end,week:day(-6),month:end.slice(0,8)+'01'}[filter] || ''
    }
    return entries().filter(r=>r.date >= start && r.date <= end).sort(byDate)
  }

  function stat(label,value,style='',caption='') {
    const dense = value.length > 13 ? ' rp-dense' : ''
    return `<div class="card rp-stat ${style}"><span>${esc(label)}</span><strong class="${dense}">${esc(value)}</strong>${caption?'<small>'+esc(caption)+'</small>':''}</div>`
  }
  function summary(rows) {
    const t = totals(rows)
    const percent = t.orders ? (t.delivered/t.orders).toLocaleString('vi-VN',{style:'percent',maximumFractionDigits:1})+' thành công' : 'Chưa phát sinh đơn'
    return `<div class="rp-totals">
      ${stat('Đã giao / tổng đơn',vn.format(t.delivered)+' / '+vn.format(t.orders),'',percent)}
      ${stat('Doanh thu',money(t.revenue),'','Tổng thu đã nhập')}
      ${stat('Chi phí vận hành',money(t.costs),'','Tổng chi đã nhập')}
      ${stat('Thu trừ chi',money(t.net),t.net<0?'rp-loss':'rp-net',t.net<0?'Chi nhiều hơn thu':t.net===0?'Thu bằng chi':'Thu nhiều hơn chi')}
    </div>`
  }
  function chart(rows) {
    const max = Math.max(1,...rows.flatMap(r=>[r.revenue,r.costs]))
    const bar = (value,cls) => `<span class="rp-track"><i class="${cls}" style="width:${100*value/max}%"></i></span>`
    return `<section class="card pad rp-chart">
      <div class="between wrap"><h2>Doanh thu và chi phí</h2><div class="row small rp-legend"><span>Doanh thu</span><span>Chi phí</span></div></div>
      <p class="small">Tối đa 7 ngày gần nhất có số liệu trong khoảng đã chọn.</p>
      <div class="rp-plot">${rows.slice(0,7).reverse().map(r=>`<div class="rp-bars">
        <time datetime="${r.date}">${viDate(r.date)}</time>
        ${bar(r.revenue,'rp-income')}<b>${money(r.revenue)}</b>
        ${bar(r.costs,'rp-cost')}<b>${money(r.costs)}</b>
      </div>`).join('')}</div>
    </section>`
  }
  function ledger(rows) {
    const totalPages = Math.ceil(rows.length/pageSize)
    page = Math.max(0,Math.min(page,totalPages-1))
    const list = rows.slice(page*pageSize,(page+1)*pageSize)
    const nav = totalPages <= 1 ? '' : `<div class="row small">${op('rp:prev','Trước','chevron-left','btn sm',page===0?'disabled':'')}${page+1} / ${totalPages}${op('rp:next','Sau','chevron-right','btn sm',page+1>=totalPages?'disabled':'')}</div>`
    return `<section class="card pad rp-ledger">
      <div class="between wrap"><h2>Sổ theo ngày</h2>${nav}</div>
      <div class="rp-ledger-row rp-header" aria-hidden="true"><span>Ngày</span><span>Đã giao / tổng</span><span>Doanh thu</span><span>Chi phí</span><span>Thu trừ chi</span></div>
      ${list.map(r=>`<div class="rp-ledger-row">
        <strong>${viDate(r.date)}</strong>
        <span data-label="Đã giao / tổng">${vn.format(r.delivered)} / ${vn.format(r.orders)}</span>
        <span data-label="Doanh thu">${money(r.revenue)}</span>
        <span data-label="Chi phí">${money(r.costs)}</span>
        <strong data-label="Thu trừ chi" class="${r.revenue<r.costs?'red':'teal'}">${money(r.revenue-r.costs)}</strong>
        ${op('rp:edit:'+r.date,'Sửa','pen-line','link','aria-label="Sửa số liệu ngày '+viDate(r.date)+'"')}
        ${r.notes?'<small class="pre">'+esc(r.notes)+'</small>':''}
      </div>`).join('')}
    </section>`
  }

  function reportPage() {
    const rows = visible()
    const filters = Object.entries(periods).map(([id,name])=>
      op('rp:filter:'+id,name,'','chip'+(filter===id?' active':''),'aria-pressed="'+(filter===id)+'"')).join('')
    const custom = filter==='custom' ? viDate(from)+' – '+viDate(to) : 'Chọn khoảng ngày'
    const open = entries().length > 0
    const data = rows.length ? summary(rows)+chart(rows)+ledger(rows)
      : `<section class="card rp-empty stack">
        <span class="badge-icon green">${icon('notebook-pen',25)}</span>
        <h2>${open?'Khoảng này chưa có số liệu':'Chưa có báo cáo nào'}</h2>
        <p class="muted">${open?'Chọn khoảng ngày khác hoặc thêm số liệu cho ngày bạn muốn xem.':'Cuối ngày, hãy ghi tổng đơn, số đơn giao thành công, doanh thu và chi phí vận hành. Bạn cũng có thể nhập nhiều ngày từ tệp CSV.'}</p>
        <div class="wrap">${open?op('rp:filter:all','Xem tất cả','calendar-days','btn soft'):op('rp:new','Nhập ngày đầu tiên','plus','btn primary')}
        ${op('rp:sample','Tải mẫu CSV','download')}</div>
      </section>`
    return `<div class="stack rp-page">
      <div class="between wrap rp-tools">
        <div><h2>Kết quả kinh doanh</h2><p class="small">Tổng hợp từ số liệu bạn nhập cho chi nhánh.</p></div>
        <div class="wrap">
          ${op('rp:import','Nhập CSV','upload')}
          ${open?op('rp:export','Xuất CSV','download','btn',rows.length?'':'disabled'):''}
          ${open?op('rp:new','Nhập số liệu','plus','btn primary'):''}
        </div>
      </div>
      ${open?`<div class="between wrap"><div class="wrap gap6">${filters}${op('rp:custom',custom,'calendar-range','chip'+(filter==='custom'?' active':''))}</div><span class="small">${vn.format(rows.length)} ngày có số liệu</span></div>`:''}
      ${data}
      <div class="between wrap rp-hint"><p class="small">Số liệu lưu trên trình duyệt này. Hãy sao lưu định kỳ và tránh ghi thông tin riêng của khách.</p>${rows.length?op('rp:sample','Tải mẫu CSV','download','link'):''}</div>
    </div>`
  }

  const dateField = (label,id,value) => field(label,`<input type="date" id="${id}" value="${esc(value)}" max="${day()}" required>`)
  function editor(row) {
    pending = null
    const amount = (label,key) => field(label,`<input id="rp-${key}" type="text" inputmode="numeric" maxlength="25" required placeholder="0" value="${row?vn.format(row[key]):''}">`)
    const date = row?.date || day()
    modal(row?'Sửa số liệu ngày '+viDate(date):'Nhập số liệu theo ngày',`
      ${row?'':dateField('Ngày báo cáo','rp-date',date)+'<div id="rp-duplicate" class="small teal"></div>'}
      <div class="fields rp-fields">${amount('Tổng số đơn','orders')}${amount('Giao thành công','delivered')}
      ${amount('Doanh thu (đ)','revenue')}${amount('Chi phí vận hành (đ)','costs')}</div>
      ${field('Ghi chú (không bắt buộc)',ta('rp-notes',row?.notes||'','Ví dụ, mưa lớn vào cuối ngày',2,500))}
      <div id="rp-difference" class="notice" aria-live="polite">Nhập số tiền bằng đồng. Điền 0 nếu không phát sinh.</div>
      <div class="between wrap">${row?op('rp:delete:'+date,'Xóa ngày','trash','link red'):'<span></span>'}
        <div class="wrap">${op('close','Hủy')}${op('rp:save:'+(row?date:''),row?'Lưu thay đổi':'Lưu số liệu','save','btn primary')}</div>
      </div>`)
    dateWarning()
    difference()
  }

  function dateWarning() {
    const note = $('#rp-duplicate')
    if (!note) return
    const date = $('#rp-date').value
    note.hidden = !lookup(date)
    note.innerHTML = note.hidden ? '' : 'Ngày này đã có số liệu. '+op('rp:edit:'+date,'Mở để sửa','','link')
  }
  function difference() {
    const el = $('#rp-difference')
    if (!el) return
    try {
      const net = quantity($('#rp-revenue').value,'doanh thu',true) - quantity($('#rp-costs').value,'chi phí',true)
      el.textContent = 'Thu trừ chi · '+money(net)
    } catch { el.textContent = 'Nhập số tiền bằng đồng. Điền 0 nếu không phát sinh.' }
  }

  function prepare(rows) {
    const incoming = new Set(rows.map(r=>r.date))
    const overwritten = entries().filter(row=>incoming.has(row.date))
    const combined = parseReports([...entries().filter(row=>!incoming.has(row.date)),...rows])
    const count = rows.length-overwritten.length
    pending = {before:state.reports,combined,rows}
    const preview = rows.slice(0,5).map(r=>`<div class="rp-preview">
      <b>${viDate(r.date)}</b><span>Giao ${r.delivered}/${r.orders} đơn</span>
      <span>Thu ${money(r.revenue)}</span><span>Chi ${money(r.costs)}</span>
      ${r.notes?'<small class="pre">'+esc(r.notes)+'</small>':''}
    </div>`).join('')
    const warning = overwritten.length ? `<p class="rp-warning">Số liệu mới sẽ thay toàn bộ số liệu và ghi chú của ${overwritten.length} ngày đã có, gồm ${overwritten.slice(0,4).map(row=>viDate(row.date)).join(', ')}${overwritten.length>4?'…':''}.</p>` : ''
    const saveLabel = overwritten.length ? 'Xác nhận ghi đè' : 'Xác nhận nhập'
    modal('Kiểm tra số liệu',`<p>Thêm ${count} ngày mới, cập nhật ${overwritten.length} ngày đã có.</p>
      ${warning}<div>${preview}</div>
      ${rows.length>5?'<p class="small">Đang xem trước 5 trong '+rows.length+' dòng.</p>':''}
      <div class="wrap end">${op('close','Hủy')}${op('rp:commit',saveLabel,'check',overwritten.length?'btn danger':'btn primary')}</div>`)
  }
  async function commit(rows,message,showDates = []) {
    const next = parseReports(rows)
    state.reports = next
    pending = null
    const inRange = new Set(visible().map(row=>row.date))
    if (showDates.some(row=>!inRange.has(row.date))) filter='all'
    const focus = showDates[0]?.date
    page = focus ? Math.max(0,Math.floor(visible().findIndex(r=>r.date===focus)/pageSize)) : page
    const ok = await persist()
    render()
    notify(ok ? message : 'Số liệu chỉ được giữ tạm trong phiên này. Hãy xuất CSV trước khi đóng.')
  }
  async function readCSV(input) {
    const file = input.files?.[0]
    if (!file) return
    input.value = ''
    if (!/\.csv$/i.test(file.name)) fail('Hãy lưu bảng tính dưới dạng CSV UTF-8 rồi chọn lại.')
    if (file.size > 5*1024*1024) fail('Tệp lớn hơn 5 MB. Hãy chia nhỏ trước khi nhập.')
    let text
    try { text = new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()) }
    catch { fail('Không đọc được tệp. Hãy lưu dưới dạng CSV UTF-8 rồi thử lại.') }
    if (input.isConnected) prepare(parseCSV(text))
  }
  function reportInput(e) {
    const input = e.target
    if (input.id==='rp-file') return readCSV(input).catch(error=>notify(error.message))
    if (input.id==='rp-date') dateWarning()
    if (/^rp-(orders|delivered|revenue|costs)$/.test(input.id)) {
      try { input.value = vn.format(quantity(input.value,'giá trị',/^rp-(revenue|costs)$/.test(input.id))) }
      catch { /* Keep the original value so the owner can correct it. */ }
      difference()
    }
  }
  async function reportAction(action) {
    const [,kind,arg] = action.split(':')
    switch(kind) {
      case 'new': return editor()
      case 'edit': return editor(lookup(arg))
      case 'save': {
        const data = Object.fromEntries(keys.slice(1).map(k=>[k,$('#rp-'+k).value]))
        const row = cleanRow({...data,date:arg||$('#rp-date').value})
        if (!arg && lookup(row.date)) return prepare([row])
        return commit([...entries().filter(r=>r.date!==row.date),row],'Đã lưu ngày '+viDate(row.date)+'.',[row])
      }
      case 'delete': return confirmAction('Xóa số liệu ngày '+viDate(arg)+'?','Toàn bộ số liệu và ghi chú của ngày này sẽ bị xóa.','rp:remove:'+arg,'Xóa ngày',true)
      case 'remove': return commit(entries().filter(r=>r.date!==arg),'Đã xóa ngày '+viDate(arg)+'.')
      case 'custom': return modal('Chọn khoảng ngày',`
        <div class="fields">${dateField('Từ ngày','rp-from',from||day(-6))}${dateField('Đến ngày','rp-to',to||day())}</div>
        <div class="wrap end">${op('close','Hủy')}${op('rp:range','Xem báo cáo','calendar-days','btn primary')}</div>`)
      case 'range': {
        const start = readDate($('#rp-from').value), end = readDate($('#rp-to').value)
        if (start>end) fail('Ngày bắt đầu phải trước hoặc trùng ngày kết thúc.')
        from=start; to=end; filter='custom'; page=0
        return render()
      }
      case 'filter': filter=arg; page=0; return render()
      case 'prev': page--; return render()
      case 'next': page++; return render()
      case 'sample': return saveCSV(true)
      case 'export': return saveCSV(false)
      case 'import': {
        pending=null
        return modal('Nhập số liệu từ CSV',`<p>Tải mẫu, điền mỗi ngày một dòng và lưu dưới dạng CSV UTF-8. Chỉ nhập tổng đơn và số tiền của chi nhánh.</p>
          ${op('rp:sample','Tải mẫu CSV','download','btn soft')}
          <div class="small">Ngày theo dạng ngày/tháng/năm. Nhập tiền bằng đồng, ví dụ 250000. Ghi chú có thể để trống.</div>
          ${field('Chọn tệp CSV (tối đa 5 MB)','<input type="file" id="rp-file" accept=".csv,text/csv">')}
          ${line('Bạn được xem trước và xác nhận trước khi lưu. Không nhập thông tin cá nhân của khách.')}`)
      }
      case 'commit': {
        if (!pending || pending.before !== state.reports) fail('Dữ liệu đã thay đổi. Hãy chọn lại tệp.')
        return commit(pending.combined,'Đã lưu số liệu của '+pending.rows.length+' ngày.',pending.rows)
      }
    }
  }
  Object.assign(globalThis,{reportPage,reportAction,reportInput,parseReports})
})()
