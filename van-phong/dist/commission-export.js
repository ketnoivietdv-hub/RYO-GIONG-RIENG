// Owner-side exports only. The server supplies commission amounts for entire trips.
;(() => {
  'use strict';
  const valid = n => Number.isSafeInteger(n) && n >= 0;
  const stamp = n => valid(n) && n < 8640000000000000 - 25200000;
  const text = value => String(value ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\s]+/gu,' ').trim();
  const cash = n => n.toLocaleString('vi-VN') + ' đ';
  const day = s => /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : '';
  function time(n) {
    if (!stamp(n)) return '';
    const s = new Date(n + 25200000).toISOString();
    return day(s.slice(0,10)) + ' ' + s.slice(11,19);
  }
  const names = {ryo:'Ryo trả sau thu',manager:'Quản lý thu và giữ hoa hồng',confirmed:'Ryo trả khi chốt phí'};
  function trip({d,t}) {
    const s=t.share, flow=s?.flow;
    const count=valid(t.count)?t.count:0;
    const priced=count>0 && valid(t.rate) && t.rate<=100000000;
    const fee=priced?count*t.rate:null;
    const free=fee===0;
    const amount=free?0:priced && valid(s?.amount)?s.amount:null;
    const manager=flow==='manager';
    const collected=fee>0 && stamp(t.collected);
    const settled=stamp(s?.settled);
    const earned=fee>0 && amount!=null && (collected || flow==='confirmed');
    const due=earned && !manager && !settled;
    const remainder=amount!=null ? fee-amount : s?null:fee;
    // A manager keeps the commission at collection. Settlement then concerns
    // only the remainder handed back to Ryo, never another commission payment.
    return {
      d,t,s,flow,count,fee,amount,remainder,manager,collected,settled,
      collector:free?'':manager?'Quản lý':'Ryo',
      owed:fee>0 && !collected?fee:null,
      earned:earned?amount:null,
      held:earned && manager && amount>0?amount:null,
      paid:earned && !manager && settled && amount>0?amount:null,
      due:due && amount>0?amount:null,
      waiting:!earned && !free?amount:null,
      returned:manager && collected && settled && remainder>0?remainder:null,
      returnDue:manager && collected && !settled && remainder>0?remainder:null,
      state:!count?'Đã hủy':!priced?'Chưa có mức phí':free?'Miễn phí':!s?'Chưa phân quản lý':amount==null?'Thiếu số hoa hồng':
        !earned?'Chờ shipper nộp phí':manager?settled?'Đã chuyển phần Ryo':remainder?'Chờ chuyển phần Ryo':'Không còn phần phải chuyển':
        !amount?'Không phát sinh hoa hồng':due?'Ryo còn trả hoa hồng':'Ryo đã trả hoa hồng'
    };
  }
  function cell(value) {
    let str=String(value??'');
    if(/^[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－]/u.test(str)||/^[\t\n\r]/.test(str))str="'"+str;
    return '"'+str.replace(/"/g,'""')+'"';
  }
  function csv(rows) {
    const lines=[['Mã chuyến','Shipper','Bắt đầu (GMT+7)','Kết thúc (GMT+7)','Người ghi nhận','Số đơn ngoài',
      'Phí mỗi đơn (đ)','Tổng phí gốc (đ)','Bên thu phí','Shipper nộp lúc (GMT+7)','Đã thu từ shipper (đ)','Shipper còn nộp (đ)',
      'Quản lý','Cách đối soát','Cách tính','Công mỗi đơn 1.000đ (đ)','Công mỗi đơn 2.000đ (đ)','Tỷ lệ hoa hồng (%)',
      'Hoa hồng cả chuyến (đ)','Hoa hồng chờ thu phí (đ)','Hoa hồng đủ điều kiện (đ)','Ryo đã trả quản lý (đ)',
      'Quản lý đã giữ (đ)','Ryo còn trả quản lý (đ)','Phần Ryo theo phí gốc (đ)','Quản lý đã chuyển Ryo (đ)',
      'Quản lý còn chuyển Ryo (đ)','Trạng thái','Đối soát lúc (GMT+7)','Đợt đối soát',
      'Mã đơn','Cước khách trả shipper (đ)','Cách tính phí nộp Ryo','Tỷ lệ phí trên cước (%)','Hoa hồng cài đặt cho mức phí khác (đ)']];
    for(const row of rows) {
      const x=trip(row), {d,t,s}=x;
      const flat=s?.mode==='flat', percent=s?.mode==='percent';
      const feePercent=t.rateMode==='percent'&&valid(t.rateBps);
      const method=!x.count?'':x.fee==null?'Chốt sau':feePercent?'Phần trăm cước':'Số tiền';
      lines.push([t.id,d.name,time(t.start),time(t.end),t.by==='admin'?'Điều phối':t.by==='driver'?'Shipper':t.by==='team'?'Quản lý nhóm · '+(t.teamName||''):'',x.count,
        x.fee==null?null:t.rate,x.fee,x.count?x.collector:'',x.collected?time(t.collected):'',x.collected?x.fee:null,x.owed,
        s?.name,names[x.flow]||'',flat?'Theo đơn':percent?'Theo tỷ lệ':'',flat?s.low:null,flat?s.high:null,
        percent && valid(s.bps)?s.bps/100:null,x.amount,x.waiting,x.earned,x.paid,x.held,x.due,x.remainder,x.returned,x.returnDue,
        x.state,time(s?.settled),s?.batch,t.offerRef,t.offerFare,method,feePercent?t.rateBps/100:null,flat?s.other:null]);
    }
    return '\uFEFF'+lines.map(line=>line.map(cell).join(',')).join('\r\n')+'\r\n';
  }

  function totals(list) {
    const sum=(key,test=()=>true)=>list.reduce((total,x)=>total+(test(x)?x[key]??0:0),0);
    return {
      count:sum('count'),fee:sum('fee'),unpriced:sum('count',x=>x.fee==null),
      free:sum('count',x=>x.fee===0),unknown:sum('count',x=>x.fee>0 && x.amount==null),
      received:sum('fee',x=>x.collected),owedRyo:sum('owed',x=>!x.manager),owedManager:sum('owed',x=>x.manager),
      earned:sum('earned'),paid:sum('paid'),held:sum('held'),due:sum('due'),waiting:sum('waiting'),
      remainder:sum('remainder'),returned:sum('returned'),returnDue:sum('returnDue')
    };
  }
  function note(rows,{from,to,name}={}) {
    const list=rows.map(trip).filter(x=>x.s && x.count>0);
    if(new Set(list.map(x=>x.s.managerId??x.s.name)).size>1)throw Error('Vui lòng chọn một quản lý để soạn tin đối soát.');
    const who=text(name)||text(list[0]?.s.name);
    const range=[...new Set([day(from),day(to)].filter(Boolean))].join(' – ');
    const msg=[['Đối soát đơn ngoài',who,range].filter(Boolean).join(' · ')];
    if(!list.length)return msg[0]+'\nChưa có đơn ngoài cần đối soát trong kỳ.';
    const x=totals(list);
    const item=(label,value)=>value?label+' '+cash(value):'';
    const parts=(...entries)=>entries.filter(Boolean).join(' · ');
    msg.push(parts(x.count+' đơn',item('Phí đã chốt',x.fee),item('Đã thu từ shipper',x.received)));
    if(x.free)msg.push(x.free+' đơn miễn phí, không tính hoa hồng.');
    if(x.unpriced)msg.push(x.unpriced+' đơn chưa chốt phí, chưa cộng vào số tiền.');
    if(x.unknown)msg.push(x.unknown+' đơn chưa có số hoa hồng, chưa chia phần cho hai bên.');
    if(x.owedRyo||x.owedManager)msg.push('Shipper còn nộp '+parts(item('cho Ryo',x.owedRyo),item('cho quản lý',x.owedManager))+'.');
    if(x.earned)msg.push('Hoa hồng đủ điều kiện '+cash(x.earned)+'.',
      parts(item('Ryo đã trả',x.paid),item('Quản lý đã giữ',x.held),item('Ryo còn trả',x.due)));
    if(x.waiting)msg.push('Hoa hồng chờ shipper nộp phí '+cash(x.waiting)+'.');
    if(x.fee&&!x.earned&&!x.waiting&&!x.unknown)msg.push('Các chuyến đã chốt phí không phát sinh hoa hồng.');
    if(x.remainder)msg.push('Phần Ryo theo phí đã chia '+cash(x.remainder)+'.');
    if(x.returned||x.returnDue)msg.push(parts(item('Quản lý đã chuyển Ryo',x.returned),item('Quản lý còn chuyển Ryo',x.returnDue)));
    const drivers=new Map();
    for(const entry of list) {
      const key=entry.d.id??entry.d.name;
      if(!drivers.has(key))drivers.set(key,[]);
      drivers.get(key).push(entry);
    }
    msg.push('','Theo shipper');
    for(const group of drivers.values()) {
      const a=totals(group);
      msg.push('• '+parts(text(group[0].d.name)||'Shipper',a.count+' đơn',item('phí',a.fee),item('hoa hồng đủ điều kiện',a.earned),
        item('hoa hồng chờ thu',a.waiting),item('còn nộp Ryo',a.owedRyo),item('còn nộp quản lý',a.owedManager),
        a.free && a.free+' đơn miễn phí',a.unpriced && a.unpriced+' đơn chưa chốt phí',a.unknown && a.unknown+' đơn chờ chia'));
    }
    msg.push('Nhờ bạn kiểm tra và phản hồi nếu có chênh lệch nhé.');
    return msg.join('\n');
  }
  globalThis.ryoShareExport={csv,note};

  // Run with Node locally. Never executes in the office.
  if(typeof module==='object' && typeof require==='function' && require.main===module) {
    const assert=require('node:assert/strict');
    const t=Date.parse('2026-12-15T17:30:00Z');
    const make=(flow,collect,settle)=>({
      d:{name:'An',id:'private-driver',code:'PRIVATE'},
      t:{id:'trip',start:t-600000,end:t,count:3,rate:2000,collected:collect?t:null,by:'driver',
         share:{managerId:'PRIVATE',name:'Bình',mode:'percent',bps:2500,flow,amount:1500,settled:settle?t:null,batch:settle?'BATCH-1':null}}
    });
    const rows=['ryo','manager','confirmed'].flatMap(flow=>[make(flow,false,false),make(flow,true,false),make(flow,true,true)]);
    const x=totals(rows.map(trip));
    assert.deepEqual([x.count,x.fee,x.received,x.owedRyo,x.owedManager],[27,54000,36000,12000,6000]);
    assert.deepEqual([x.earned,x.due,x.held,x.paid,x.waiting],[10500,4500,3000,3000,3000]);
    assert.deepEqual([x.remainder,x.returnDue,x.returned],[40500,4500,4500]);
    const confirmed=make('confirmed',false,true);
    assert.equal(trip(confirmed).paid,1500);assert.equal(trip(confirmed).owed,6000);
    const noPrice=make('manager',false,false);
    noPrice.t.rate=null;noPrice.t.share.amount=null;noPrice.d={id:'test',name:'  =COUNT(1,2)'};
    const data=csv([...rows,noPrice]);assert.ok(data.startsWith('\uFEFF'));assert(data.includes("'  =COUNT(1,2)"));
    assert(data.includes('BATCH-1'));assert(data.includes('16/12/2026 00:30:00'));
    const message=note([...rows,noPrice],{from:'2026-12-16',to:'2026-12-17',name:'Bình'});
    assert.match(message,/16\/12\/2026 – 17\/12\/2026/);assert(!/PRIVATE|BATCH|private-driver/.test(message));
    assert(!note([noPrice],{}).includes('0 đ'));assert.equal(trip(noPrice).paid,null);
    const extra=make('manager',false,false);extra.t.share.managerId='second';
    assert.throws(()=>note([...rows,extra],{}));
    const other=make('ryo',true,false);other.t.share=null;
    assert.equal(trip(other).remainder,6000);assert(!note([other],{}).includes('6.000'));
    const free=make('confirmed',true,true);free.t.share.amount=0;
    assert.equal(trip(free).paid,null);assert(note([free],{}).includes('không phát sinh hoa hồng'));
    const flexible=make('manager',true,false);
    Object.assign(flexible.t,{offerRef:'NG-42',offerFare:20000,count:1,rate:2500,rateMode:'percent',rateBps:1250});
    flexible.t.share.amount=625;
    assert.equal(trip(flexible).returnDue,1875);
    assert.equal(trip(flexible).earned,625);
    assert.match(csv([flexible]),/"NG-42","20000","Phần trăm cước","12.5"/);
    const unconfigured=make('ryo',true,false);
    Object.assign(unconfigured.t,{count:1,rate:700});
    Object.assign(unconfigured.t.share,{mode:'flat',amount:null,other:null});
    assert.equal(trip(unconfigured).remainder,null);
    assert.equal(trip(unconfigured).due,null);
    assert.equal(totals([trip(unconfigured)]).unknown,1);
    assert(note([unconfigured]).includes('chưa có số hoa hồng'));
    const waived=make('confirmed',false,false);
    Object.assign(waived.t,{count:1,rate:0,offerFare:15000,rateMode:'percent',rateBps:0});
    waived.t.share.amount=0;
    const exempt=trip(waived);
    assert.deepEqual([exempt.fee,exempt.amount,exempt.owed,exempt.earned,exempt.due,exempt.state],[0,0,null,null,null,'Miễn phí']);
    assert.equal(totals([exempt]).unpriced,0);
    assert.match(note([waived]),/miễn phí/);
    assert(!/chưa chốt|chưa có số hoa hồng|còn nộp/.test(note([waived])));
    console.log('Commission export tests passed');
  }
})();
