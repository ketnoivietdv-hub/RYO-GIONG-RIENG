;(()=>{
'use strict'
let lastKm=''
const vnd=n=>n.toLocaleString('vi-VN')+' ₫'
const money=s=>{
  const text=String(s||'').trim()
  if(!text)return null
  if(!/^(?:\d+|\d{1,3}(?:[. ,]\d{3})+)$/.test(text))return NaN
  const n=Number(text.replace(/[. ,]/g,''))
  return n<=100000000?n:NaN
}
const kmText=tenths=>{
  if(!Number.isInteger(tenths))return ''
  return (tenths/10).toLocaleString('vi-VN',{maximumFractionDigits:1})
}
function parseKm(value){
  if(value==null||value==='')return null
  const text=String(value).trim().replace(',','.')
  if(!/^\d{1,3}(?:\.\d)?$/.test(text))return NaN
  const n=Number(text)
  if(!Number.isFinite(n)||n<0||n>200)return NaN
  return Math.round(n*10)
}
function ratesOf(data){
  const r=data?.outsideRates
  if(r&&Number.isInteger(r.low)&&Number.isInteger(r.high)&&r.low!==r.high&&r.low>=0&&r.high>=0&&r.low<=100000000&&r.high<=100000000)
    return {low:r.low,high:r.high}
  return {low:1000,high:2000}
}
function tableOf(data){
  const p=data?.pricing
  if(!p||typeof p!=='object')return {mode:'tiers',base:0,perKm:0,tiers:[]}
  if(p.mode==='perKm')return {mode:'perKm',base:Number.isInteger(p.base)?p.base:0,perKm:Number.isInteger(p.perKm)?p.perKm:0,tiers:[]}
  const tiers=Array.isArray(p.tiers)?p.tiers.filter(t=>t&&Number.isInteger(t.from)&&Number.isInteger(t.to)&&Number.isInteger(t.price)):[]
  return {mode:'tiers',base:0,perKm:0,tiers}
}
function quote(data,km){
  const tenths=parseKm(km)
  if(tenths==null)return {fare:null}
  if(Number.isNaN(tenths))return {error:'Nhập số km từ 0 đến 200, tối đa một chữ thập phân.'}
  const table=tableOf(data)
  if(table.mode==='perKm'){
    const amount=table.base+Math.max(0,Math.ceil(tenths/10))*table.perKm
    if(!Number.isSafeInteger(amount)||amount>100000000)return {error:'Giá vượt 100.000.000 ₫.'}
    return {fare:amount}
  }
  if(!table.tiers.length)return {error:'Chưa có bảng giá km.'}
  const row=table.tiers.find(t=>tenths>=t.from&&tenths<=t.to)
  if(!row)return {error:'Không có mức giá cho số km này.'}
  return {fare:row.price}
}
function bindQuote(kmEl,fareEl,hintEl,data,format){
  if(!kmEl)return
  const apply=()=>{
    const result=quote(data,kmEl.value)
    if(hintEl){
      hintEl.classList.toggle('of-warn',!!result.error)
      hintEl.textContent=result.error||(result.fare==null?'Nhập km để lấy giá.':'Bảng giá · '+vnd(result.fare))
    }
    if(fareEl&&result.fare!=null)fareEl.value=format?format(result.fare):String(result.fare)
  }
  kmEl.addEventListener('input',apply)
  kmEl.addEventListener('change',apply)
  return apply
}
function render(){
  return `<div class="stack" id="px">
    <section class="card pad stack">
      <div class="between wrap"><div><h2>Bảng giá</h2><p class="small">Phí tự nhận và cước theo km · Chỉ chủ văn phòng được sửa</p></div>
      <div class="wrap"><button type="button" class="btn sm" data-fleet="refresh">${icon('refresh-cw',16)} Làm mới</button>
      <button type="button" class="btn sm primary" id="px-save">${icon('save',16)} Lưu</button></div></div>
    </section>
    <section class="card pad stack" id="px-rates">
      <h3>Phí tự nhận</h3>
      <p class="small">Hai mức khi áp phí đơn ngoài shipper tự nhận. Nút nhanh trên Đơn ngoài và Tạo đơn dùng đúng hai số này.</p>
      <div class="fields px-two">
        ${field('Mức thấp (₫)','<input id="px-low" inputmode="numeric" maxlength="15" autocomplete="off">')}
        ${field('Mức cao (₫)','<input id="px-high" inputmode="numeric" maxlength="15" autocomplete="off">')}
      </div>
    </section>
    <section class="card pad stack" id="px-table">
      <div class="between wrap">
        <h3>Cước theo km</h3>
        <div class="of-fee-modes" role="group" aria-label="Cách tính cước">
          <button type="button" data-px-mode="tiers">Khoảng km</button>
          <button type="button" data-px-mode="perKm">Gốc + mỗi km</button>
        </div>
      </div>
      <div id="px-tiers" class="stack">
        <div id="px-rows" class="stack"></div>
        <button type="button" class="btn sm" id="px-add">${icon('plus',16)} Thêm khoảng</button>
        <p class="small">Từ km đến km (gồm hai đầu), không chồng. Ví dụ 0–3 và 3,1–5.</p>
      </div>
      <div id="px-perkm" class="fields px-two" hidden>
        ${field('Giá gốc (₫)','<input id="px-base" inputmode="numeric" maxlength="15" autocomplete="off">')}
        ${field('Mỗi km (₫)','<input id="px-per" inputmode="numeric" maxlength="15" autocomplete="off">')}
        <p class="small">Giá = gốc + số km làm tròn lên × mỗi km.</p>
      </div>
    </section>
    <section class="card pad stack" id="px-quote">
      <h3>Tra cứu nhanh</h3>
      <div class="fields px-two">
        ${field('Số km','<input id="px-km" inputmode="decimal" maxlength="6" placeholder="Ví dụ, 4,5" autocomplete="off">')}
        <p id="px-quote-out" class="notice" role="status">Nhập km để lấy giá.</p>
      </div>
    </section>
  </div>`
}
function init(drivers,now,send,data={}){
  const root=$('#px')
  if(!root)return
  const format=n=>n==null||n===''?'':Number(n).toLocaleString('vi-VN')
  const rates=ratesOf(data)
  const table=tableOf(data)
  let mode=table.mode==='perKm'?'perKm':'tiers'
  let tiers=table.tiers.map(t=>({...t}))
  $('#px-low').value=format(rates.low)
  $('#px-high').value=format(rates.high)
  $('#px-base').value=format(table.base||'')
  $('#px-per').value=format(table.perKm||'')
  $('#px-km').value=lastKm
  function paintMode(){
    for(const b of root.querySelectorAll('[data-px-mode]'))b.setAttribute('aria-pressed',String(b.dataset.pxMode===mode))
    $('#px-tiers').hidden=mode!=='tiers'
    $('#px-perkm').hidden=mode!=='perKm'
  }
  function paintTiers(){
    $('#px-rows').innerHTML=tiers.map((t,i)=>`<div class="px-tier fields">
      ${field('Từ km',`<input data-px="from" data-i="${i}" inputmode="decimal" maxlength="6" value="${esc(kmText(t.from))}">`)}
      ${field('Đến km',`<input data-px="to" data-i="${i}" inputmode="decimal" maxlength="6" value="${esc(kmText(t.to))}">`)}
      ${field('Giá (₫)',`<input data-px="price" data-i="${i}" inputmode="numeric" maxlength="15" value="${esc(t.price===''?'':format(t.price))}">`)}
      <button type="button" class="btn sm" data-px-del="${i}" ${tiers.length<2?'disabled':''}>Xóa</button>
    </div>`).join('')
  }
  function live(){
    const payload=read()
    const result=quote({pricing:payload.pricing},$('#px-km').value)
    const box=$('#px-quote-out')
    box.classList.toggle('of-warn',!!result.error)
    box.textContent=result.error||(result.fare==null?'Nhập km để lấy giá.':'Bảng giá · '+vnd(result.fare))
  }
  function read(){
    const low=money($('#px-low').value),high=money($('#px-high').value)
    if(mode==='perKm'){
      const base=money($('#px-base').value),perKm=money($('#px-per').value)
      return {outsideRates:{low,high},pricing:{mode:'perKm',base:base??0,perKm:perKm??0,tiers:[]}}
    }
    const rows=[]
    for(const row of $('#px-rows').querySelectorAll('.px-tier')){
      const from=parseKm(row.querySelector('[data-px=from]').value)
      const to=parseKm(row.querySelector('[data-px=to]').value)
      const price=money(row.querySelector('[data-px=price]').value)
      rows.push({from,to,price})
    }
    return {outsideRates:{low,high},pricing:{mode:'tiers',base:0,perKm:0,tiers:rows}}
  }
  paintMode()
  paintTiers()
  live()
  root.onclick=e=>{
    const modeBtn=e.target.closest('[data-px-mode]')
    if(modeBtn){mode=modeBtn.dataset.pxMode;paintMode();live();return}
    if(e.target.id==='px-add'){
      if(tiers.length>=20)return notify('Tối đa 20 khoảng km.')
      const last=tiers.at(-1)
      const nextFrom=Number.isInteger(last?.to)?last.to+1:0
      tiers.push({from:nextFrom,to:Math.min(nextFrom+20,2000),price:''})
      paintTiers();return
    }
    const del=e.target.closest('[data-px-del]')
    if(del){
      const i=Number(del.dataset.pxDel)
      if(tiers.length<2)return
      tiers.splice(i,1)
      paintTiers();live()
    }
  }
  root.oninput=e=>{
    if(e.target.id==='px-km')lastKm=e.target.value
    const cell=e.target.closest('[data-px]')
    if(cell){
      const i=Number(cell.dataset.i),key=cell.dataset.px
      if(key==='price')tiers[i].price=money(cell.value)
      else{
        const tenths=parseKm(cell.value)
        if(Number.isInteger(tenths))tiers[i][key]=tenths
      }
    }
    live()
  }
  $('#px-save').onclick=async()=>{
    const payload=read()
    const {low,high}=payload.outsideRates
    if(!Number.isInteger(low)||!Number.isInteger(high)||low===high)
      return notify('Nhập hai mức phí tự nhận khác nhau, bằng đồng.')
    if(payload.pricing.mode==='perKm'){
      if(!Number.isInteger(payload.pricing.base)||!Number.isInteger(payload.pricing.perKm))
        return notify('Nhập giá gốc và giá mỗi km bằng đồng.')
    }else{
      const rows=payload.pricing.tiers
      for(const row of rows){
        if(!Number.isInteger(row.from)||!Number.isInteger(row.to)||row.to<=row.from||!Number.isInteger(row.price))
          return notify('Mỗi khoảng cần từ km, đến km và giá hợp lệ.')
      }
    }
    try{
      await send({action:'pricingSave',outsideRates:payload.outsideRates,pricing:payload.pricing},'Đã lưu bảng giá và phí tự nhận.')
    }catch(err){notify(err.message)}
  }
}
globalThis.ryoPricing={render,init,quote,parseKm,rates:ratesOf,table:tableOf,bindQuote}
})()
