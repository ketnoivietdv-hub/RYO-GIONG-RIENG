// Attendance and pay estimates. No writes to drivers, orders or shared settings.
;(() => {
  'use strict';
  const HOUR = 3600000, DAY = 24 * HOUR, OFFSET = 7 * HOUR;
  const date = ms => new Date(ms + OFFSET).toISOString().slice(0, 10);
  const local = ms => new Date(ms + OFFSET).toISOString().slice(0, 19).replace('T', ' ');
  const parseDay = day => {
    const ms = Date.parse(day + 'T00:00:00+07:00');
    if (!Number.isFinite(ms) || date(ms) !== day) throw Error('Chọn ngày hợp lệ.');
    return ms;
  };
  const statusNames = {free: 'Sẵn sàng', ryo: 'Giao đơn Ryo', outside: 'Chạy ngoài', break: 'Nghỉ giữa ca', off: 'Ngoài ca'};
  const source = by => by === 'driver' ? 'Tài xế' : by === 'admin' ? 'Điều phối' : by === 'team' ? 'Quản lý nhóm' : 'Chưa rõ';
  const money = n => n == null ? '—' : n.toLocaleString('vi-VN') + ' ₫';
  const duration = ms => {
    const min = Math.floor(ms / 60000);
    return min === 0 && ms > 0 ? '< 1 phút' : Math.floor(min / 60) + ' giờ ' + String(min % 60).padStart(2, '0') + ' phút';
  };
  const seconds = ms => Math.round(ms / 1000);
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const stamp = n => valid(n) && n < 8640000000000000 - OFFSET;
  const raw = value => value == null ? '' : String(value);
  const escape = value => raw(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function rate(value, percent = false) {
    let text = raw(value).trim();
    if (!text) return null;
    if (percent) text=text.replace(',', '.');
    else if (/^\d{1,3}([., \u00a0\u202f])\d{3}(?:\1\d{3})*$/.test(text)) text=text.replace(/\D/g,'');
    if (!(percent ? /^\d+(\.\d{1,2})?$/ : /^\d+$/).test(text) || Number(text) > (percent ? 100 : Number.MAX_SAFE_INTEGER)) {
      throw Error(percent ? 'Nhập tỷ lệ từ 0 đến 100%, tối đa hai chữ số thập phân.' : 'Nhập số tiền nguyên không âm bằng đồng.');
    }
    return Number(text);
  }
  function rates(input) {
    return {perOrder:rate(input.perOrder), percent:rate(input.percent,true), hourly:rate(input.hourly)};
  }
  // Work in milliseconds. A range [start, end) also includes events and receipts
  // stamped at the snapshot time, but nothing later than that time.
  function attendance(driver, start, end, now) {
    const events = (driver.events || []).filter(e => stamp(e?.at) && Object.hasOwn(statusNames, e.status)).sort((a,b) => a.at-b.at);
    if (stamp(driver.since) && Object.hasOwn(statusNames, driver.status) &&
        (!events.length || driver.since > events.at(-1).at || (driver.since === events.at(-1).at && driver.status !== events.at(-1).status))) {
      events.push({at:driver.since,status:driver.status});
    }
    const totals = {free:0,ryo:0,outside:0,break:0,off:0};
    const segments = [];
    const until = Math.min(end, now);
    let open = false;
    for (let i=0; i<events.length; i++) {
      const e=events[i], next=events[i+1]?.at ?? Infinity;
      if (e.at >= end || e.at > now) break;
      if (next <= start && e.at < start) continue;
      const from = Math.max(e.at,start), to = Math.min(next,until);
      if (to < from) continue;
      const ms = to-from;
      totals[e.status] += ms;
      open = e.status !== 'off' && next > until;
      segments.push({from, to, ms, status:e.status, by:e.by, since:e.at, carried:e.at<start});
    }
    const paidMs = totals.free + totals.ryo;
    return {...totals, segments, paidMs, clockMs:paidMs+totals.outside+totals.break, open};
  }
  function bill(order, r, now) {
    const fee = valid(order.fee) ? order.fee : null;
    const cod = valid(order.cod) ? order.cod : null;
    const override = valid(order.pay);
    const noRule = !override && [r.percent,r.perOrder,r.hourly].every(x=>x===null);
    const needsFee = !override && r.percent > 0 && fee == null;
    const flat = override ? 0 : (r.perOrder ?? 0);
    const share = override || needsFee ? 0 : Math.round((fee ?? 0)*Math.round((r.percent ?? 0)*100)/10000);
    const amount = override ? order.pay : flat + share;
    const reason = override ? 'Công riêng' : noRule ? 'Chưa có mức công' : needsFee ? 'Thiếu phí để tính %' :
      r.perOrder == null && r.percent == null ? 'Chỉ tính theo giờ' : 'Theo mức cài đặt';
    const settled = stamp(order.settled) && order.settled <= now ? order.settled : null;
    return {ref:raw(order.ref), closed:order.closed, fee,cod,settled,override,amount,flat,share,reason,unknown:noRule || needsFee};
  }
  // Outside fees are collected from drivers. They never enter wage or COD totals.
  function outsideJobs(driver,start,end,now) {
    const summary={jobs:0,unrated:0,due:0,collected:0};
    for(const job of driver.outside||[]) {
      if(!stamp(job?.end)||job.end<start||job.end>=end||job.end>now||!valid(job.count)||!job.count||job.count>30)continue;
      summary.jobs+=job.count;
      if(!valid(job.rate)||job.rate>100000000){summary.unrated+=job.count;continue;}
      const field=stamp(job.collected)&&job.collected<=now?'collected':'due';
      summary[field]+=job.count*job.rate;
    }
    return summary;
  }
  function calculate(drivers, config = {}) {
    const now = stamp(config.now) ? config.now : Date.now();
    const from = config.from ?? date(now), to = config.to ?? date(now);
    const start = parseDay(from), end = parseDay(to) + DAY;
    if (end <= start) throw Error('Ngày kết thúc phải bằng hoặc sau ngày bắt đầu.');
    if (start > now || to > date(now)) throw Error('Chọn ngày đến hết hôm nay theo giờ Việt Nam.');
    const r = rates(config);
    const rows = drivers.map(driver => {
      const shift = attendance(driver,start,end,now);
      const orders = (driver.orders || []).filter(o => o?.state === 'done' && stamp(o.closed) &&
        o.closed >= start && o.closed < end && o.closed <= now)
        .sort((a,b)=>b.closed-a.closed).map(o => bill(o,r,now));
      const sum = k => orders.reduce((a,o) => a+(o[k] ?? 0),0);
      const feeMissing = orders.filter(o=>o.fee==null).length;
      const codMissing = orders.filter(o=>o.cod==null).length;
      const pending = orders.filter(o=>o.cod>0 && o.settled==null).reduce((a,o)=>a+o.cod,0);
      const hourlyAmount = Math.round(shift.paidMs * (r.hourly ?? 0) / HOUR);
      const partial = orders.filter(o=>o.unknown).length;
      const noRate = r.hourly==null && r.perOrder==null && r.percent==null;
      const calculated = !!orders.length || (shift.paidMs>0 && !noRate);
      const orderAmount = sum('amount'), total = hourlyAmount+orderAmount;
      const missingDate = (driver.orders||[]).filter(o=>o?.state==='done' && !stamp(o.closed)).length;
      return {id:raw(driver.id), name:raw(driver.name)||'Tài xế', ...shift, ...outsideJobs(driver,start,end,now), orders, fee:sum('fee'), cod:sum('cod'),
        pending,feeMissing,codMissing,hourlyAmount,orderAmount,partial,total,calculated,missingDate};
    });
    const sum = k => rows.reduce((a,x)=>a+x[k],0);
    return {from,to,now,rates:r,rows,orderCount:rows.reduce((a,x)=>a+x.orders.length,0),
      jobs:sum('jobs'),unrated:sum('unrated'),due:sum('due'),collected:sum('collected'),
      partial:sum('partial'), total:sum('total'), cod:sum('cod'), pending:sum('pending'),codMissing:sum('codMissing'),
      paidMs:sum('paidMs'),clockMs:sum('clockMs'),missingDate:sum('missingDate'),calculated:rows.some(x=>x.calculated)};
  }

  // Quote every cell, reject spreadsheet formula prefixes even after spaces and
  // Unicode formatting controls, and keep monetary values as integer VND.
  function cell(value) {
    let text = raw(value);
    if (/^[\s\p{Cf}\p{Cc}]*[=+@\-＝＋＠－]/u.test(text) || /^[\t\n\r]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g,'""') + '"';
  }
  function csv(report, kind='summary') {
    const {rows,rates:r,from,to,now} = report;
    const head = ['Từ ngày','Đến ngày','Thời điểm báo cáo GMT+7','Mã tài xế','Tài xế'];
    const common = x => [from,to,local(now),x.id,x.name];
    const out = [];
    if (kind === 'attendance') {
      out.push([...head,'Trạng thái','Người ghi nhận','Ghi nhận lúc','Từ lúc trong kỳ','Đến lúc trong kỳ','Số giây','Tính giờ công','Ca mở cuối kỳ']);
      for (const x of rows) for(const s of x.segments) {
        out.push([...common(x),statusNames[s.status],source(s.by),local(s.since),local(s.from),local(s.to),seconds(s.ms),
          ['ryo','free'].includes(s.status)?'Có':'Không',x.open?'Có':'Không']);
      }
    } else if (kind === 'orders') {
      out.push([...head,'Mã đơn','Hoàn tất GMT+7','Phí giao (đ)','COD (đ)','Đối soát lúc','Mức theo đơn (đ)','Tỷ lệ (%)','Phần theo phí (đ)','Công riêng (đ)','Công đơn đã tính (đ)','Căn cứ']);
      for (const x of rows) for(const o of x.orders) {
        out.push([...common(x),o.ref,local(o.closed),o.fee,o.cod,o.settled==null?'':local(o.settled),o.override?'':r.perOrder,
          o.override?'':r.percent,o.override||o.unknown||r.percent==null?'':o.share,o.override?o.amount:'',
          o.unknown && !o.amount?'':o.amount,o.reason]);
      }
    } else {
      out.push([...head,'Trong ca (giây)','Sẵn sàng (giây)','Đơn Ryo (giây)','Chạy ngoài (giây)','Nghỉ (giây)','Tính công (giây)','Ca mở cuối kỳ','Đơn hoàn tất',
        'Phí đã biết (đ)','Đơn thiếu phí','COD đã biết (đ)','Đơn thiếu COD','COD chưa đối soát (đ)','Mức mỗi đơn (đ)','Tỷ lệ (%)','Mức mỗi giờ (đ)','Công đơn đã tính (đ)','Công giờ (đ)','Đơn chưa đủ dữ liệu','Tạm tính đã biết (đ)',
        'Số đơn ngoài','Đơn ngoài chưa có mức phí','Phí ngoài đã thu (đ)','Phí ngoài còn thu đã biết (đ)']);
      for(const x of rows) out.push([...common(x),...[x.clockMs,x.free,x.ryo,x.outside,x.break,x.paidMs].map(seconds),x.open?'Có':'Không',x.orders.length,
        x.fee,x.feeMissing,x.cod,x.codMissing,x.pending,r.perOrder,r.percent,r.hourly,x.partial&&!x.orderAmount?'':x.orderAmount,r.hourly==null?'':x.hourlyAmount,x.partial,
        !x.calculated || x.partial&&!x.total?'':x.total,x.jobs,x.unrated,x.collected,x.due]);
    }
    return '\uFEFF' + out.map(row=>row.map(cell).join(',')).join('\r\n') + '\r\n';
  }

  const storageKey='ryo-payroll-preferences-v1';
  let session;
  function filters(now) {
    if(!session) {
      let prefs;
      try { prefs = rates(JSON.parse(localStorage.getItem(storageKey)) || {}); } catch { prefs = rates({}); }
      session = {prefs, values:{...prefs}, range:'today', driver:'', expanded:new Set()};
    }
    const today=date(now);
    if(session.range !== 'custom'){
      session.to=today;
      session.from=session.range==='month'? today.slice(0,7)+'-01' : session.range==='week'? date(now-6*DAY) : today;
    }
    return session;
  }
  const shortDate=ms=>local(ms).slice(5,10).split('-').reverse().join('/')+' '+local(ms).slice(11);
  const keyValue=(label,value,accent='')=>`<div class="pw-kv ${accent}"><span>${escape(label)}</span><strong>${escape(value)}</strong></div>`;
  const warning = text => `<span class="pw-warn">${escape(text)}</span>`;
  function estimate(x) {
    return !x.calculated || (x.partial && !x.total) ? 'Chưa đủ dữ liệu' : money(x.total)+(x.partial?' + ?':'');
  }
  function partial(value,missing) {return missing ? value?money(value)+' + ?':'Chưa rõ' :money(value)}
  function listTable(columns, body) {
    return `<div class="pw-table" tabindex="0"><table><thead><tr>${columns.map(c=>`<th scope="col">${c}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
  }
  function outsideTotals(x) {
    return `<div class="pw-grid pw-external">${keyValue('Đơn ngoài',x.jobs)}
      ${keyValue('Đơn chưa có mức phí',x.unrated)}${keyValue('Phí ngoài đã thu',money(x.collected))}
      ${keyValue('Phí ngoài còn thu',partial(x.due,x.unrated))}</div>`;
  }
  function driverPanel(x,r) {
    const open = x.open ? warning(r.to===date(r.now)?'Ca chưa kết thúc':'Ca mở cuối kỳ') : '';
    const badge = x.partial ? warning(x.partial+' đơn chưa tính đủ công') : '';
    const missing = [x.feeMissing && x.feeMissing+' đơn thiếu phí', x.codMissing && x.codMissing+' đơn thiếu COD'].filter(Boolean);
    const history = x.segments.slice().reverse().map(s=>`<tr><td>${statusNames[s.status]}</td><td>${shortDate(s.from)}${s.carried?'<small>Tiếp từ trước kỳ</small>':''}</td><td>${shortDate(s.to)}</td><td>${escape(duration(s.ms))}</td><td>${source(s.by)}</td></tr>`).join('');
    const orders = x.orders.map(o=>`<tr><td><b>${escape(o.ref)}</b><small>${shortDate(o.closed)}</small></td><td>${o.fee==null?warning('Thiếu phí'):money(o.fee)}</td><td>${o.cod==null?warning('Thiếu COD'):money(o.cod)}</td><td>${partial(o.amount,o.unknown)}<small>${o.reason}</small></td><td>${o.settled!=null?shortDate(o.settled):o.cod>0?'Chưa đối soát':'—'}</td></tr>`).join('');
    return `<details class="pw-person" data-pw-id="${escape(x.id)}" ${session.expanded.has(x.id)?'open':''}>
      <summary><div class="pw-name"><h3>${escape(x.name)}</h3>${open}${badge}</div>
        ${keyValue('Giờ tính công',duration(x.paidMs))}
        ${keyValue('Hoàn tất',x.orders.length+' đơn')}
        ${keyValue('Công tạm tính',estimate(x),'pw-value')}<i aria-hidden="true"></i>
      </summary>
      <div class="pw-breakdown">
        <div class="pw-grid pw-shift">
          ${keyValue('Tổng trong ca',duration(x.clockMs))}${keyValue('Sẵn sàng',duration(x.free))}
          ${keyValue('Giao đơn Ryo',duration(x.ryo))}${keyValue('Chạy ngoài',duration(x.outside))}${keyValue('Nghỉ giữa ca',duration(x.break))}
        </div>
        <div class="pw-grid">
          ${keyValue('Công theo đơn',x.orders.length?partial(x.orderAmount,x.partial):'—')}
          ${keyValue('Công theo giờ',r.rates.hourly==null?'Chưa áp dụng':money(x.hourlyAmount))}
          ${keyValue('Phí giao',partial(x.fee,x.feeMissing))}
          ${keyValue('Thu hộ (COD)',partial(x.cod,x.codMissing))}
          ${keyValue('COD chưa đối soát',partial(x.pending,x.codMissing))}
        </div>
        ${missing.length?warning(missing.join(' · ')):''}
        ${x.jobs?outsideTotals(x):''}
        <h4>Đơn hoàn tất</h4>
        ${orders?listTable(['Mã đơn · Hoàn tất','Phí giao','Thu hộ','Công đơn','Đối soát COD'],orders):'<p>Chưa có đơn hoàn tất trong kỳ.</p>'}
        <h4>Lịch sử trạng thái</h4>
        ${history?listTable(['Trạng thái','Từ','Đến','Thời lượng','Người ghi nhận'],history):'<p>Chưa có dữ liệu chấm công trong kỳ.</p>'}
      </div></details>`;
  }
  function reportFor(drivers,now) {
    const s=filters(now);
    return calculate(s.driver?drivers.filter(x=>raw(x.id)===s.driver):drivers,{...s.values,from:s.from,to:s.to,now});
  }
  function results(drivers,now){
    let r;
    try {r=reportFor(drivers,now)} catch(err) { return `<p class="pw-error" role="alert">${escape(err.message)}</p>`; }
    const blank=Object.values(r.rates).every(n=>n==null);
    const warnings=[];
    if(blank) warnings.push('Chưa đặt mức công. Chỉ cộng các đơn đã ghi công riêng.');
    if(r.partial) warnings.push(r.partial+' đơn chưa tính đủ công. Dấu + ? nghĩa là mới cộng phần đã biết.');
    if(r.missingDate) warnings.push('Có '+r.missingDate+' đơn trong lịch sử thiếu thời điểm hoàn tất, chưa đưa vào kỳ nào.');
    return `<div class="pw-totals">
      ${keyValue('Giờ tính công',duration(r.paidMs))}${keyValue('Đơn hoàn tất',r.orderCount)}
      ${keyValue('COD chưa đối soát',partial(r.pending,r.codMissing))}${keyValue('Công tạm tính',estimate(r),'pw-value')}
      </div>
      ${warnings.length?`<div class="pw-note">${warnings.map(escape).join(' ')}</div>`:''}
      ${outsideTotals(r)}
      <p>Phí đơn ngoài tính theo ngày kết thúc chuyến, không trừ vào công hoặc COD. Đơn chưa có mức phí chưa được cộng vào số tiền còn thu.</p>
      <div class="pw-people">${r.rows.map(x=>driverPanel(x,r)).join('')||'<p>Chưa có tài xế để tổng hợp. Thêm tài xế và ghi nhận ca để xem báo cáo.</p>'}</div>
      ${r.rows.length?`<div class="pw-actions"><strong>Tải báo cáo CSV</strong>${button('summary','Bảng công')}${button('attendance','Chấm công')}${button('orders','Đơn hoàn tất')}</div>`:''}
      <p>Chỉ cộng đơn đã hoàn tất trong kỳ theo giờ Việt Nam. Tiền thu hộ được theo dõi riêng, không trừ vào tiền công. Trạng thái đối soát tính đến ${shortDate(now)}.</p>`;
  }
  function button(cmd,label,main=false) {
    return `<button type="button" data-pw="${cmd}" class="btn sm${main?' primary':''}">${label}</button>`;
  }
  function render(drivers=[],now=Date.now()) {
    const s=filters(now);
    if(s.driver && !drivers.some(x=>raw(x.id)===s.driver))s.driver='';
    const field=(name,label,mode='numeric')=>`<label>${label}<input data-pw-rate="${name}" inputmode="${mode}" value="${escape(s.values[name])}" placeholder="Chưa áp dụng" autocomplete="off"></label>`;
    const calendar=(key,label)=>`<label>${label}<input type="date" max="${date(now)}" data-pw-date="${key}" value="${escape(s[key])}"></label>`;
    return `<section id="ryo-payroll" class="pw-shell" aria-labelledby="pw-heading">
      <div class="pw-actions"><h2 id="pw-heading">Chấm công &amp; tiền công</h2><span class="pw-zone">Giờ Việt Nam · GMT+7</span></div>
      <div class="pw-controls">${calendar('from','Từ ngày')}${calendar('to','Đến hết ngày')}
      <label>Tài xế<select data-pw-driver><option value="">Tất cả tài xế</option>${drivers.map(d=>`<option value="${escape(d.id)}"${s.driver===raw(d.id)?' selected':''}>${escape(d.name)}</option>`).join('')}</select></label></div>
      <div class="pw-actions">${button('today','Hôm nay')}${button('week','7 ngày qua')}${button('month','Tháng này')}</div>
      <details class="pw-rates" ${s.editing?'open':''}><summary>Mức công tạm tính <span>Áp dụng cho tất cả tài xế trên máy này</span></summary>
        <div class="pw-controls">${field('perOrder','Công mỗi đơn (đ)')}${field('percent','Tỷ lệ phí giao (%)','decimal')}${field('hourly','Công mỗi giờ (đ)')}</div>
        <p>Để trống khoản không dùng. Công đơn bằng mức cố định cộng tỷ lệ phí giao, làm tròn đến đồng cho từng đơn. Công riêng trên đơn thay cả hai khoản này, kể cả khi bằng 0.</p>
        <p>Công giờ được cộng riêng, dựa trên thời gian sẵn sàng và giao đơn Ryo. Tổng trong ca gồm cả giờ nghỉ và chạy ngoài. Tiền tính theo thời gian thực đến lúc xem báo cáo và làm tròn theo từng tài xế.</p>
        <div class="pw-actions">${button('save','Lưu mức công',true)}${button('clear','Xóa mức công')}<span id="pw-msg" role="status"></span></div>
      </details>
      <div class="pw-results">${results(drivers,now)}</div></section>`;
  }
  function download(report,kind) {
    const href=URL.createObjectURL(new Blob([csv(report,kind)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');
    a.href=href;
    a.download='Ryo-'+({summary:'bang-cong',attendance:'cham-cong',orders:'don-hang'})[kind]+'-'+report.from+'-'+report.to+'.csv';
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);
  }
  function init(drivers=[],now=Date.now()) {
    const root=document.querySelector('#ryo-payroll');
    if(!root)return;
    const s=filters(now), msg=root.querySelector('#pw-msg');
    function update(){
      root.querySelector('.pw-results').innerHTML=results(drivers,now);
    }
    function save(clear){
      try {
        const clean=clear?rates({}):rates(s.values);
        s.prefs=clean;s.values={...clean};
        root.querySelectorAll('[data-pw-rate]').forEach(input=>input.value=raw(clean[input.dataset.pwRate]));
        update();
        try {
          if(clear)localStorage.removeItem(storageKey);else localStorage.setItem(storageKey,JSON.stringify(clean));
          msg.textContent=clear?'Đã xóa mức công trên máy này.':'Đã lưu mức công trên máy này.';
        } catch {msg.textContent='Trình duyệt không cho phép lưu. Thay đổi chỉ có hiệu lực trong phiên này.';}
      } catch(err){msg.textContent=err.message;}
    }
    root.oninput=e=>{
      const key=e.target.dataset.pwRate;
      if(!key)return;
      s.values[key]=e.target.value;
      msg.textContent='Đang xem thử mức công chưa lưu.';
      update();
    };
    root.onchange=e=>{
      const input=e.target;
      if(input.matches('[data-pw-driver]'))s.driver=input.value;
      else if(input.dataset.pwDate){s.range='custom';s[input.dataset.pwDate]=input.value;}
      else return;
      update();
    };
    root.onclick=e=>{
      const cmd=e.target.closest('[data-pw]')?.dataset.pw;
      if(!cmd)return;
      if(['today','week','month'].includes(cmd)){
        s.range=cmd;filters(now);
        root.querySelectorAll('[data-pw-date]').forEach(input=>input.value=s[input.dataset.pwDate]);
        update();
      } else if(cmd==='save'||cmd==='clear')save(cmd==='clear');
      else if(['summary','attendance','orders'].includes(cmd))download(reportFor(drivers,now),cmd);
    };
    root.addEventListener('toggle',e=>{
      if(e.target.matches('.pw-rates'))s.editing=e.target.open;
      const id=e.target.dataset.pwId;
      if(id){if(e.target.open)s.expanded.add(id);else s.expanded.delete(id);}
    },true);
  }
  globalThis.ryoPayroll={render,init,calculate,csv};

  // Optional checks for maintainers. No Node imports or tests run in the app.
  if(typeof module==='object' && typeof require==='function' && require.main===module) {
    const assert=require('node:assert/strict');
    const t=parseDay('2026-12-15');
    const day='2026-12-15', now=t+6*HOUR;
    const d={id:'+x',name:' =SUM(2,3)<img>',since:t+5*HOUR,status:'free',
      events:[[-2,'free'],[1,'ryo'],[2,'outside'],[3,'break'],[4,'off'],[5,'free']].map(([h,status])=>({at:t+h*HOUR,status,by:h>2?'driver':'admin'})).reverse(),
      orders:[{ref:'@x',state:'done',closed:t,fee:10000,cod:30000,pay:null},
        {ref:'b',state:'done',closed:now,fee:null,cod:12000,pay:0,settled:now},
        {ref:'c',state:'done',closed:t+1,fee:null,cod:null,pay:null},
        ...['active','cancelled'].map(state=>({ref:state,state,closed:t+1,fee:90000})),
        {ref:'late',state:'done',closed:now+1},{ref:'early',state:'done',closed:t-1}]};
    const snap=JSON.stringify(d);
    const rpt=calculate([d],{from:day,to:day,now,perOrder:2000,percent:'12,50',hourly:20000});
    const x=rpt.rows[0];
    assert.equal(x.clockMs,5*HOUR);assert.equal(x.paidMs,3*HOUR);assert.equal(x.free,2*HOUR);
    assert.equal(x.break,HOUR);assert.equal(x.outside,HOUR);assert.equal(x.segments[0].carried,true);
    assert.equal(x.open,true);assert.equal(x.orders.length,3);assert.equal(x.partial,1);
    assert.equal(x.total,65250);assert.equal(x.cod,42000);assert.equal(x.pending,30000);
    assert.equal(x.feeMissing,2);assert.equal(x.codMissing,1);
    const outside=[{end:t,count:2,rate:2000,collected:null},{end:t+1,count:3,rate:1000,collected:now},{end:now,count:4,rate:null},
      {end:null,count:3,rate:1000},{end:t-1,count:3,rate:1000},{end:t,count:0,rate:2000},{end:now+1,count:3,rate:2000}];
    const extra=calculate([{...d,outside}],{now,hourly:20000});
    assert.equal(extra.jobs,9);assert.equal(extra.unrated,4);assert.equal(extra.collected,3000);assert.equal(extra.due,4000);
    assert.equal(extra.total,60000);assert.equal(extra.cod,42000);assert(csv(extra).includes('"9","4","3000","4000"'));
    const flex=calculate([{...d,outside:[
      {end:t,count:1,rate:2500,rateMode:'percent',rateBps:1250,offerFare:20000},
      {end:t,count:1,rate:3891,rateMode:'flat',collected:now},
      {end:t,count:1,rate:0,rateMode:'flat'},
      {end:t,count:1,rate:null,rateMode:'later'}
    ]}],{now,hourly:20000});
    assert.deepEqual([flex.jobs,flex.unrated,flex.collected,flex.due],[4,1,3891,2500]);
    assert.equal(flex.total,60000);assert.equal(flex.cod,42000);
    assert(csv(flex).includes('"4","1","3891","2500"'));
    const blank=calculate([d],{now});
    assert.equal(blank.partial,2);assert.equal(blank.total,0);
    assert.equal(calculate([d],{now,hourly:20000}).total,60000);
    assert.equal(calculate([d],{now,hourly:'20.000'}).total,60000);
    assert.equal(calculate([d],{now,percent:0}).partial,0);
    assert.equal(calculate([{events:[{at:t,status:'free'},{at:t+DAY,status:'off'}]}],{now:t+2*DAY,from:day,to:day}).paidMs,DAY);
    assert.throws(()=>calculate([d],{now,from:'2026-02-31'}));assert.throws(()=>calculate([d],{now,percent:101}));
    assert.throws(()=>calculate([d],{now,to:'2026-12-14'}));assert.throws(()=>calculate([d],{now,hourly:-1}));
    assert.equal(csv(rpt).includes("' =SUM"),true);assert.equal(csv(rpt,'orders').includes("'@x"),true);
    assert(csv(rpt,'attendance').includes('Điều phối'));assert(csv(rpt,'attendance').includes('Tài xế'));
    assert(!render([d],now).includes('<img>'));assert.equal(JSON.stringify(d),snap);
    console.log('Payroll tests passed');
  }
})();
