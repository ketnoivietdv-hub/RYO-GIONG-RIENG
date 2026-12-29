// The enclosing Worker verifies the site administrator and request origin.
// All drivers and operations share one atomic R2 snapshot. Never expose it
// directly, because the driver access digests are only for authentication.
const LEDGER_KEY = 'ryo/dispatch/v1/ledger.json'
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const CODE_LENGTH = 26

function fail(status, message) {
  throw Object.assign(new Error(message), { status })
}

function conflict() {
  fail(409, 'Dữ liệu đã thay đổi. Hãy tải lại trước khi thao tác.')
}

function denyDriver() {
  fail(401, 'Mật khẩu hoặc tên đăng nhập chưa đúng, hoặc tài khoản đã bị khóa.')
}

// The alphabet has exactly 32 symbols. Each character contains 5 random bits.
function freshCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH))
  return Array.from(bytes, b => ALPHABET[b & 31]).join('')
}

function legacyCode(value) {
  if (typeof value !== 'string') return ''
  const code = value.toUpperCase().replace(/[\s-]/g, '')
  return code.length === CODE_LENGTH && /^[A-HJ-NP-Z2-9]+$/.test(code) ? code : ''
}

function passwordSecret(value) {
  if (typeof value !== 'string') return ''
  const secret = value.trim()
  return /^[\x21-\x7e]{8,80}$/.test(secret) && !legacyCode(secret) ? secret : ''
}

function readSecret(value, deny = denyDriver) {
  const code = legacyCode(value)
  if (code) return code
  const password = passwordSecret(value)
  if (password) return password
  deny()
}

async function sha256hex(text) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('')
}

async function codeDigest(value) {
  const secret = readSecret(value)
  if (legacyCode(value)) return sha256hex(secret)
  return sha256hex('ryo/pass/v1\n' + secret)
}

function normName(value) {
  return String(value || '').normalize('NFC').replace(/ +/g, ' ').trim()
    .toLowerCase().normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd')
}

function readUsername(value, required = false) {
  if (value == null || String(value).trim() === '') {
    if (required) fail(400, 'Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, bắt đầu bằng chữ. Ví dụ shipper1.')
    return ''
  }
  const username = String(value).trim().toLowerCase()
  if (!/^[a-z][a-z0-9]{1,23}$/.test(username))
    fail(400, 'Tên đăng nhập 2–24 ký tự: chữ thường không dấu và số, bắt đầu bằng chữ. Ví dụ shipper1.')
  return username
}

function usernameTaken(username, drivers, teams, exceptId) {
  if (!username) return false
  return drivers.some(d => d.username === username && d.id !== exceptId) ||
    (teams || []).some(t => t.username === username && t.id !== exceptId)
}

function applyUsername(row, body, drivers, teams) {
  if (body.username == null || String(body.username).trim() === '') return
  const username = readUsername(body.username, true)
  if (usernameTaken(username, drivers, teams, row.id))
    fail(409, 'Tên đăng nhập đã có người dùng.')
  row.username = username
}

function pickBySecret(rows, digest, login, deny) {
  const hits = rows.filter(row => row.enabled && matches(row.digest, digest))
  if (login != null && String(login).trim()) {
    const raw = String(login).trim()
    const user = raw.toLowerCase()
    const folded = normName(raw)
    const hit = hits.find(row => row.username ? row.username === user : normName(row.name) === folded)
    if (!hit) deny()
    return hit
  }
  if (hits.length === 1) return hits[0]
  if (hits.length > 1) fail(400, 'Hãy nhập tên đăng nhập.')
  deny()
}

function matches(stored, attempted) {
  if (!stored || !attempted || stored.length !== attempted.length) return false
  let difference = 0
  for (let i = 0; i < stored.length; i++) difference |= stored.charCodeAt(i) ^ attempted.charCodeAt(i)
  return difference === 0
}

function requiredText(value, max, name, optional = false) {
  if (optional && value == null) return ''
  if (typeof value !== 'string' || (!optional && !value.trim()) ||
      value.trim().length > max || /[\u0000-\u001f\u007f]/.test(value)) {
    fail(400, name + ' không hợp lệ. Độ dài tối đa là ' + max + ' ký tự.')
  }
  return value.trim()
}

function money(value) {
  if (!Number.isSafeInteger(value) || value < 0)
    fail(400, 'Số tiền phải là số nguyên không âm, tính theo đồng.')
  return value
}

const STATES = new Set(['off', 'free', 'ryo', 'outside', 'break'])
const ADMIN_ACTIONS = new Set(['list', 'add', 'disable', 'enable', 'purge', 'rotate', 'assign', 'cancel', 'edit', 'erase', 'settle', 'collectDue', 'status', 'done', 'outsideRate', 'outsideAll', 'outsideCollect', 'outsideDrop'])
const COMMISSION_ACTIONS = new Set(['managerSave', 'pricingSave', 'shareAssign', 'shareSettle'])
const PRICE_ACTIONS = new Set(['outsideRate', 'outsideAll', 'outsideCollect'])
const DRIVER_ACTIONS = new Set(['me', 'status', 'done'])
const OFFICE_OPERATIONS = new Set(['shiftOpen','shiftAssign','shiftCreate','shiftApprove','shiftReject','shiftCancel','rejectPayment'])
const COURIER_OPERATIONS = new Set(['myBook','shiftRequest','shiftCancel','reportPaid'])

function parseRef(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,39}$/.test(value))
    fail(400, 'Mã đơn gồm 1–40 chữ cái không dấu, số, gạch ngang hoặc gạch dưới. Ký tự đầu phải là chữ hoặc số.')
  return value
}

function amounts(body) {
  return { fee: money(body.fee), cod: money(body.cod), pay: body.pay == null ? null : money(body.pay) }
}

function sameRef(order, ref) {
  return order.ref.toUpperCase() === ref.toUpperCase()
}

function active(driver) {
  return driver.orders.find(order => order.state === 'active')
}

function vnDay(at) {
  return Math.floor((at + 7 * 3_600_000) / 86_400_000)
}

// Both response shapes explicitly list their fields. An internal digest,
// previously issued code or another driver's data must never be returned.
function publicDriver(driver) {
  const { id, name, enabled, version, status, since, events, orders, outside } = driver
  return { id, name, enabled, version, status, since, events, orders, outside,
    ...(driver.username ? {username: driver.username} : {}),
    ...(driver.offerRef?{offerRef:driver.offerRef}:{}),
    ...(driver.devices?.length?{pushOn:true}:{}) }
}

function completedToday(driver, now) {
  const day = vnDay(now)
  const today = driver.orders.reduce((n, o) => n + (o.state === 'done' && vnDay(o.closed) === day ? 1 : 0), 0)
  const outsideToday = driver.outside.reduce((n, trip) => n + (vnDay(trip.end) === day ? trip.count : 0), 0)
  return {today,outsideToday}
}

function ownView(driver, now) {
  const { id, name, status, since, version } = driver
  const current = active(driver)
  const {today,outsideToday} = completedToday(driver, now)
  return { now, driver: { id, name, status, since, version, active: current ? { ref: current.ref } : null, today, outsideToday } }
}

function secretOrFresh(value) {
  if (value == null || String(value).trim() === '') return freshCode()
  return readSecret(value, () => fail(400, 'Mật khẩu 8–80 ký tự (chữ, số, @ # …).'))
}

async function issue(driver, secret) {
  const code = secretOrFresh(secret)
  delete driver.devices
  driver.digest = await codeDigest(code)
  return { id: driver.id, code }
}

function mark(driver, status, at, by) {
  if (driver.status === status) return
  driver.status = status
  driver.since = at
  driver.events.push({ at, status, by })
}

function startOrder(drivers, driver, ref, values, now) {
  if (drivers.some(d => d.orders.some(o => sameRef(o, ref))))
    fail(409, 'Mã đơn đã được sử dụng. Vui lòng kiểm tra lại.')
  driver.orders.push({ ref, ...values, created: now, state: 'active', closed: null, settled: null })
}

function tripCount(value) {
  if (!Number.isInteger(value) || value < 0 || value > 30)
    fail(400, 'Vui lòng nhập số đơn ngoài từ 0 đến 30. Nhập 0 nếu chuyến bị hủy.')
  return value
}

// The settings describe future trips. Existing trips hold their own copy
// of the rate, flow, and manager identity as at the time of assignment.
const FLOWS = new Set(['ryo', 'manager', 'confirmed'])

function validateIds(ids, allowEmpty = false) {
  if (!Array.isArray(ids) || (!allowEmpty && !ids.length) ||
      ids.some(id => typeof id !== 'string' || !id) || new Set(ids).size !== ids.length)
    fail(400, 'Danh sách mã không hợp lệ hoặc có mã trùng lặp.')
}

function rateNumber(value, max) {
  if (!Number.isInteger(value) || value < 0 || value > max)
    fail(400, 'Mức chia không hợp lệ. Kiểm tra lại số tiền hoặc tỷ lệ phần trăm.')
  return value
}

// Both values are integers: đồng and hundredths of a percent. Never infer
// the percentage from a rounded fee. Historical records keep their amounts.
const MAX_FEE = 100000000
const DEFAULT_OUTSIDE_RATES = Object.freeze({ low: 1000, high: 2000 })
const MAX_KM_TENTHS = 2000
const MAX_TIERS = 20
function dong(n) {
  return n.toLocaleString('vi-VN')
}
function emptyPricing() {
  return { mode: 'tiers', base: 0, perKm: 0, tiers: [] }
}
function officeRates(ledger) {
  const r = ledger?.outsideRates
  if (r && Number.isInteger(r.low) && Number.isInteger(r.high) && r.low >= 0 && r.high >= 0 &&
      r.low <= MAX_FEE && r.high <= MAX_FEE && r.low !== r.high)
    return { low: r.low, high: r.high }
  return { low: DEFAULT_OUTSIDE_RATES.low, high: DEFAULT_OUTSIDE_RATES.high }
}
function parseKmTenths(value) {
  if (value == null || value === '') return null
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value < 0 || value > MAX_KM_TENTHS / 10) return NaN
    return Math.round(value * 10)
  }
  const text = String(value).trim().replace(',', '.')
  if (!/^\d{1,3}(?:\.\d)?$/.test(text)) return NaN
  const n = Number(text)
  if (!Number.isFinite(n) || n < 0 || n > MAX_KM_TENTHS / 10) return NaN
  return Math.round(n * 10)
}
function validTier(row) {
  return row && Number.isInteger(row.from) && Number.isInteger(row.to) && Number.isInteger(row.price) &&
    row.from >= 0 && row.to <= MAX_KM_TENTHS && row.to > row.from && row.price >= 0 && row.price <= MAX_FEE
}
function parsePricing(input, strict) {
  const bad = msg => { if (strict) fail(400, msg); return emptyPricing() }
  if (input == null) return emptyPricing()
  if (typeof input !== 'object' || Array.isArray(input)) return bad('Bảng giá không hợp lệ.')
  if (input.mode === 'perKm') {
    if (!Number.isInteger(input.base) || input.base < 0 || input.base > MAX_FEE)
      return bad('Giá gốc phải là số nguyên từ 0 đến 100.000.000 đồng.')
    if (!Number.isInteger(input.perKm) || input.perKm < 0 || input.perKm > MAX_FEE)
      return bad('Giá mỗi km phải là số nguyên từ 0 đến 100.000.000 đồng.')
    return { mode: 'perKm', base: input.base, perKm: input.perKm, tiers: [] }
  }
  if (input.mode !== 'tiers' && input.mode !== undefined) return bad('Chọn khoảng km hoặc giá gốc cộng mỗi km.')
  if (!Array.isArray(input.tiers)) return bad('Danh sách khoảng km không hợp lệ.')
  if (input.tiers.length > MAX_TIERS) return bad('Bảng giá tối đa 20 khoảng km.')
  const tiers = []
  for (const row of input.tiers) {
    if (!validTier(row)) return bad('Mỗi khoảng cần từ km, đến km và giá hợp lệ. Tối đa 200 km.')
    tiers.push({ from: row.from, to: row.to, price: row.price })
  }
  const ordered = [...tiers].sort((a, b) => a.from - b.from || a.to - b.to)
  for (let i = 1; i < ordered.length; i++) {
    if (ordered[i].from <= ordered[i - 1].to)
      return bad('Các khoảng km không được chồng lên nhau. Ví dụ 0–3 và 3,1–5.')
  }
  return { mode: 'tiers', base: 0, perKm: 0, tiers: ordered }
}
function officePricing(ledger) {
  return parsePricing(ledger?.pricing, false)
}
function quoteFare(pricing, kmText) {
  const tenths = parseKmTenths(kmText)
  if (tenths == null) return { fare: null }
  if (Number.isNaN(tenths)) return { error: 'Nhập số km từ 0 đến 200, tối đa một chữ thập phân.' }
  const table = parsePricing(pricing, false)
  if (table.mode === 'perKm') {
    const kmCeil = Math.max(0, Math.ceil(tenths / 10))
    const amount = table.base + kmCeil * table.perKm
    if (!Number.isSafeInteger(amount) || amount > MAX_FEE) return { error: 'Giá vượt 100.000.000 ₫.' }
    return { fare: amount }
  }
  if (!table.tiers.length) return { error: 'Chưa có bảng giá km.' }
  const row = table.tiers.find(t => tenths >= t.from && tenths <= t.to)
  if (!row) return { error: 'Không có mức giá cho số km này.' }
  return { fare: row.price }
}
function savePricing(ledger, body) {
  const rates = body.outsideRates
  if (!rates || !Number.isInteger(rates.low) || !Number.isInteger(rates.high) ||
      rates.low < 0 || rates.high < 0 || rates.low > MAX_FEE || rates.high > MAX_FEE || rates.low === rates.high)
    fail(400, 'Nhập hai mức phí tự nhận khác nhau, từ 0 đến 100.000.000 đồng.')
  ledger.outsideRates = { low: rates.low, high: rates.high }
  ledger.pricing = parsePricing(body.pricing, true)
}
function twoRateChoice(rates) {
  return dong(rates.low) + ' hoặc ' + dong(rates.high) + ' đồng'
}
function feeFields(record) {
  const {rate}=record
  const rateMode=record.rateMode??(rate==null?'later':'flat')
  return {rate,rateMode,rateBps:rateMode==='percent'?record.rateBps:null}
}
function computeFee(body,fare,rates=DEFAULT_OUTSIDE_RATES) {
  const {rate,rateMode,rateBps=null}=body
  if(rateMode===undefined){
    // Clients that still use the original two-price selector.
    if(rateBps!==null||![null,rates.low,rates.high].includes(rate))fail(400,'Hãy chọn cách tính phí.')
    return feeFields({rate})
  }
  if(rateMode==='later'&&rate===null&&rateBps===null)return feeFields({rate})
  if(rateMode==='flat'&&rateBps===null&&Number.isSafeInteger(rate)&&rate>=0&&rate<=MAX_FEE)
    return feeFields({rate})
  if(rateMode==='percent'){
    if(!Number.isSafeInteger(fare)||fare<=0||fare>MAX_FEE)
      fail(400,'Hãy nhập cước khách trả lớn hơn 0 để tính phần trăm.')
    if(!Number.isInteger(rateBps)||rateBps<0||rateBps>10000)
      fail(400,'Tỷ lệ phí phải từ 0% đến 100%, tối đa hai chữ số thập phân.')
    const amount=Math.floor((fare*rateBps+5000)/10000)
    if(rate!==amount)fail(400,'Số tiền không khớp tỷ lệ. Vui lòng kiểm tra lại cước và phí.')
    return {rate:amount,rateMode,rateBps}
  }
  fail(400,'Chọn cách tính phí và nhập số tiền hợp lệ.')
}

function saveManager(ledger, input) {
  if (!input || !['flat', 'percent'].includes(input.mode) || !FLOWS.has(input.flow) ||
      typeof input.all !== 'boolean') fail(400, 'Thông tin quản lý hoặc cách chia phí không hợp lệ.')
  const { managers, drivers } = ledger
  const name = requiredText(input.name, 48, 'Tên quản lý').normalize('NFC').replace(/ +/g, ' ')
  const current = managers.find(m => m.id === input.id)
  if (input.id !== undefined && !current) fail(404, 'Không tìm thấy quản lý cần sửa.')
  if (managers.some(m => m !== current && m.name.toLowerCase() === name.toLowerCase()))
    fail(409, 'Tên quản lý đã tồn tại. Hãy chọn tên khác để phân biệt.')
  if (input.all && managers.some(m => m !== current && m.all))
    fail(409, 'Đã có quản lý phụ trách các tài xế chưa được phân công.')
  validateIds(input.members, true)
  const known = new Set(drivers.map(d => d.id))
  if (input.members.some(id => !known.has(id))) fail(404, 'Có tài xế không tồn tại trong danh sách.')
  const bands = officeRates(ledger)
  const flat = input.mode === 'flat'
  const manager = {
    id: current?.id ?? crypto.randomUUID(), name, mode: input.mode,
    low: flat ? rateNumber(input.low, bands.low) : 0,
    high: flat ? rateNumber(input.high, bands.high) : 0,
    other: flat && input.other!=null ? rateNumber(input.other, MAX_FEE) : null,
    bps: flat ? 0 : rateNumber(input.bps, 10000), flow: input.flow,
    members: input.all ? [] : [...input.members], all: input.all
  }
  const assigned = new Set(manager.members)
  for (const other of managers) {
    if (other !== current) other.members = other.members.filter(id => !assigned.has(id))
  }
  if (current) Object.assign(current, manager)
  else managers.push(manager)
}

function assignedManager(managers, driverId) {
  return managers.find(m => !m.all && m.members.includes(driverId)) || managers.find(m => m.all)
}

function shareAmount(trip, share) {
  if (trip.count <= 0 || !Number.isSafeInteger(trip.rate) || trip.rate<0 || trip.rate>MAX_FEE) return null
  if (trip.rate === 0) return 0
  if (share.mode === 'flat') {
    const lowBand=Number.isInteger(share.rateLow)?share.rateLow:DEFAULT_OUTSIDE_RATES.low
    const highBand=Number.isInteger(share.rateHigh)?share.rateHigh:DEFAULT_OUTSIDE_RATES.high
    const amount=trip.rate===lowBand ? share.low : trip.rate===highBand ? share.high : share.other
    return amount==null ? null : trip.count*Math.min(amount,trip.rate)
  }
  // Round once per trip. Even 30 * MAX_FEE * 10000 is a safe integer.
  return Math.floor((trip.count * trip.rate * share.bps + 5000) / 10000)
}

function snapshot(trip, manager, rates=DEFAULT_OUTSIDE_RATES) {
  if (!manager) return null
  const { id, name, mode, low, high, bps, flow } = manager
  const share={ managerId: id, name, mode, low, high, bps, flow, other:manager.other??null,
    rateLow:rates.low, rateHigh:rates.high }
  return { ...share, amount: shareAmount(trip, share), settled: null, batch: null }
}

function changeCommission(ledger, body, now) {
  if (body.action === 'managerSave') return saveManager(ledger, body.manager)
  if (body.action === 'pricingSave') return savePricing(ledger, body)
  validateIds(body.trips)
  const requested = new Set(body.trips)
  const selected = new Map()
  for (const driver of ledger.drivers) for (const trip of driver.outside) {
    if (!requested.has(trip.id)) continue
    if (selected.has(trip.id)) fail(409, 'Mã chuyến trùng nhau, không thể xác định chuyến cần đối soát.')
    if (trip.share?.settled != null) fail(409, 'Chuyến đã chốt phần chia, không thể thay đổi.')
    selected.set(trip.id, trip)
  }
  if (selected.size !== requested.size) fail(404, 'Không tìm thấy đầy đủ các chuyến ngoài đã chọn.')
  if (body.action === 'shareAssign') {
    if ([...selected.values()].some(t => t.paidAt != null && t.collected == null))
      fail(409, 'Shipper đã báo nộp phí. Hãy đối chiếu trước khi đổi người phụ trách.')
    const manager = ledger.managers.find(m => m.id === body.managerId)
    if (body.managerId !== null && !manager) fail(404, 'Không tìm thấy quản lý cần phân công.')
    for (const trip of selected.values()) trip.share = snapshot(trip, manager, officeRates(ledger))
    return
  }
  if (!FLOWS.has(body.flow) || typeof body.managerId !== 'string' || !body.managerId)
    fail(400, 'Cần chọn đúng quản lý và hình thức đối soát.')
  let gross = 0
  let total = 0
  for (const trip of selected.values()) {
    const share = trip.share
    if (!share || share.managerId !== body.managerId || share.flow !== body.flow)
      fail(409, 'Các chuyến phải cùng quản lý và cùng hình thức đối soát.')
    if (trip.rate===0)fail(409,'Đơn miễn phí không cần chốt hoa hồng.')
    if (share.flow !== 'confirmed' && trip.collected == null)
      fail(409, 'Có chuyến chưa thu phí từ tài xế.')
    if (share.amount == null || share.amount !== shareAmount(trip, share))
      fail(409, 'Có chuyến chưa xác định được phí hoặc phần chia.')
    gross += trip.count * trip.rate
    total += share.amount
  }
  if (gross !== money(body.expectedGross) || total !== money(body.expectedShare))
    fail(409, 'Tổng phí hoặc phần chia đã thay đổi. Hãy kiểm tra lại trước khi chốt.')
  const batch = crypto.randomUUID()
  for (const trip of selected.values()) Object.assign(trip.share, { settled: now, batch })
}

function changeOutside(driver, body, now, rates=DEFAULT_OUTSIDE_RATES) {
  const allowed=rate=>rate===rates.low||rate===rates.high
  if (body.action==='outsideAll' && (!allowed(body.rate)||body.rateMode!==undefined||body.rateBps!=null))
    fail(400,'Chọn phí chung '+twoRateChoice(rates)+'.')
  const ids = body.action === 'outsideAll' || (body.action === 'outsideCollect' && body.trips) ? body.trips : [body.trip]
  if (!Array.isArray(ids) || !ids.length || ids.some(id => typeof id !== 'string' || !id) ||
      new Set(ids).size !== ids.length) fail(400, 'Hãy chọn các chuyến ngoài hợp lệ, không trùng lặp.')
  const byId = new Map(driver.outside.map(trip => [trip.id, trip]))
  const trips = ids.map(id => byId.get(id))
  if (trips.some(t => !t)) fail(404, 'Không tìm thấy chuyến ngoài của tài xế này.')
  if (trips.some(t => t.collected !== null)) fail(409, 'Chuyến ngoài đã thu phí, không thể thay đổi.')
  if (body.action !== 'outsideCollect' && trips.some(t => t.paidAt != null))
    fail(409, 'Shipper đã báo nộp phí. Nếu báo nhầm, hãy từ chối khoản báo nộp trước khi sửa.')
  if (body.action !== 'outsideCollect' && trips.some(t => t.share?.settled != null))
    fail(409, 'Đã chốt phần chia của chuyến, không thể đổi phí hoặc số đơn.')
  const first = trips[0]
  if (body.action === 'outsideRate') {
    if(first.offerRef && body.count!==1)fail(409,'Mỗi đơn phát đã giao được tính đúng một đơn ngoài.')
    if(first.count!==body.count && first.reported==null)first.reported=first.count
    first.count = tripCount(body.count)
    if(first.offerRef){
      Object.assign(first,computeFee(body,first.offerFare,rates))
    }else{
      if(!allowed(body.rate)||body.rateMode!==undefined||body.rateBps!=null)
        fail(400,'Chọn phí '+twoRateChoice(rates)+' cho đơn tự nhận.')
      first.rate=body.rate
    }
  } else if (body.action === 'outsideAll') {
    if (trips.some(t => t.count <= 0 || t.rate !== null))
      fail(409, 'Chỉ áp dụng chung cho chuyến có đơn ngoài và chưa được đặt mức phí.')
    for (const trip of trips) {
      if(trip.offerRef) Object.assign(trip,feeFields({rate:body.rate}))
      else trip.rate=body.rate
    }
  } else {
    if (trips.some(t=>t.count<=0 || !Number.isSafeInteger(t.rate) || t.rate<=0 || t.rate>MAX_FEE))
      fail(409, 'Cần có đơn ngoài và xác nhận mức phí trước khi ghi nhận đã thu.')
    for (const trip of trips) trip.collected = now
  }
  if (body.action !== 'outsideCollect') {
    for (const trip of trips) if (trip.share) trip.share.amount = shareAmount(trip, trip.share)
  }
}

function collectDue(driver, body, now) {
  const orders = driver.orders.filter(o => o.state === 'done' && o.settled == null && o.cod > 0 && o.fee != null)
  const trips = driver.outside.filter(t => t.collected == null && t.count > 0 && Number.isSafeInteger(t.rate) && t.rate > 0)
  const cod = orders.reduce((n, o) => n + o.cod, 0)
  const fees = trips.reduce((n, t) => n + t.rate * t.count, 0)
  if (!orders.length && !trips.length) fail(409, 'Không còn khoản có số để chốt với shipper này.')
  if (cod !== money(body.expectedCod) || fees !== money(body.expectedFee))
    fail(409, 'Số tiền đã thay đổi. Hãy tải lại rồi chốt lại.')
  for (const o of orders) o.settled = now
  for (const t of trips) t.collected = now
  return {cod, fees, count: orders.length + trips.length}
}

function changeStatus(drivers, driver, body, now, by, managers, rates=DEFAULT_OUTSIDE_RATES) {
  if(driver.offerRef)fail(409,'Hãy hoàn tất hoặc hủy đơn đang giao ở mục Tạo đơn.')
  const next = body.action === 'assign' ? 'ryo' : body.status
  if (!STATES.has(next)) fail(400, 'Trạng thái không hợp lệ.')
  if (active(driver)) fail(409, 'Hãy hoàn thành đơn Ryo hoặc nhờ điều phối viên hủy đơn trước khi đổi trạng thái.')
  if (next === driver.status) fail(409, 'Tài xế đang ở trạng thái này.')
  if (driver.status === 'off' && next !== 'free') fail(409, 'Tài xế cần vào ca trước.')
  if (next === 'ryo' && driver.status !== 'free') fail(409, 'Chỉ tài xế đang rảnh mới có thể nhận đơn Ryo.')
  if (driver.status === 'outside') {
    const trip = {
      id: crypto.randomUUID(), start: driver.since, end: now, count: tripCount(body.count),
      rate: null, collected: null, by
    }
    trip.share = snapshot(trip, assignedManager(managers, driver.id), rates)
    driver.outside.push(trip)
  }
  if (body.action === 'assign') {
    startOrder(drivers, driver, parseRef(body.ref), amounts(body), now)
  } else if (body.ref != null && body.ref !== '') {
    if (next !== 'ryo') fail(400, 'Chỉ nhập mã đơn khi nhận đơn Ryo.')
    startOrder(drivers, driver, parseRef(body.ref), { fee: null, cod: null, pay: null }, now)
  }
  mark(driver, next, now, by)
}

function updateOrder(driver, body, now, by) {
  const ref = parseRef(body.ref)
  const order = driver.orders.find(o => sameRef(o, ref))
  if (!order) fail(404, 'Không tìm thấy mã đơn của tài xế này.')
  if (body.action === 'erase') {
    if (order.settled !== null)
      fail(409, 'Đơn đã đối soát, không thể xóa.')
    if (order.state === 'active') {
      if (driver.status !== 'ryo') fail(409, 'Đơn này không còn trong quá trình giao.')
      mark(driver, 'free', now, by)
    }
    driver.orders.splice(driver.orders.indexOf(order), 1)
    return
  }
  if (order.state === 'cancelled' || order.settled !== null)
    fail(409, 'Đơn đã hủy hoặc đã đối soát, không thể thay đổi.')
  if (body.action === 'edit') {
    if (order.paidAt != null)
      fail(409, 'Shipper đã báo nộp COD. Nếu báo nhầm, hãy từ chối khoản báo nộp trước khi sửa.')
    Object.assign(order, amounts(body))
    return
  }
  if (body.action === 'settle') {
    if (order.state !== 'done') fail(409, 'Đơn chưa hoàn thành, chưa thể ghi nhận bàn giao COD.')
    if (order.cod == null || order.fee == null) fail(409, 'Hãy bổ sung phí và tiền thu hộ trước khi đối soát.')
    order.settled = now
    return
  }
  if (order.state !== 'active' || driver.status !== 'ryo')
    fail(409, 'Đơn này không còn trong quá trình giao.')
  order.state = body.action === 'done' ? 'done' : 'cancelled'
  order.closed = now
  mark(driver, 'free', now, by)
}

async function mutate(drivers, driver, body, now, by, managers, rates=DEFAULT_OUTSIDE_RATES, teams=[]) {
  if (body.action === 'add') {
    const name = requiredText(body.name, 48, 'Tên tài xế').normalize('NFC').replace(/ +/g, ' ')
    if (drivers.some(d => d.name.toLowerCase() === name.toLowerCase()))
      fail(409, 'Tên tài xế đã tồn tại. Hãy thêm ký hiệu để phân biệt.')
    const added = {
      id: crypto.randomUUID(), name, enabled: true, version: 1, status: 'off', since: now,
      events: [{ at: now, status: 'off', by }], orders: [], outside: []
    }
    applyUsername(added, body, drivers, teams)
    drivers.push(added)
    return issue(added, body.password)
  }
  if (!driver) fail(404, 'Không tìm thấy tài xế.')
  if (body.version !== driver.version) conflict()
  if (!driver.enabled && !['enable', 'edit', 'erase', 'settle', 'collectDue', 'outsideRate', 'outsideAll', 'outsideCollect', 'outsideDrop'].includes(body.action))
    fail(409, 'Tài xế đã bị tạm khóa. Hãy mở lại tài khoản trước.')
  driver.version++
  switch (body.action) {
    case 'rotate':
      applyUsername(driver, body, drivers, teams)
      return issue(driver, body.password)
    case 'disable':
      if (active(driver)) fail(409, 'Hãy hoàn thành hoặc hủy đơn đang giao trước khi khóa tài xế.')
      if (driver.status === 'outside') fail(409, 'Hãy kết thúc chuyến ngoài và ghi số đơn trước khi khóa tài xế.')
      driver.enabled = false
      delete driver.devices
      driver.digest = null
      mark(driver, 'off', now, by)
      break
    case 'enable':
      if (driver.enabled) fail(409, 'Tài khoản tài xế đang hoạt động.')
      driver.enabled = true
      applyUsername(driver, body, drivers, teams)
      return issue(driver, body.password)
    case 'status':
    case 'assign':
      changeStatus(drivers, driver, body, now, by, managers, rates)
      break
    case 'outsideRate':
    case 'outsideAll':
    case 'outsideCollect':
      changeOutside(driver, body, now, rates)
      break
    case 'collectDue':
      collectDue(driver, body, now)
      break
    case 'done':
    case 'cancel':
    case 'settle':
    case 'edit':
    case 'erase':
      updateOrder(driver, body, now, by)
      break
  }
}

// An open offer and the resulting trip are in the same conditional write as
// the driver status. Server time and permissions are authoritative on retries.
const OWNER_OFFER = new Set(['offerPost','offerWithdraw','offerCancel','offerFinish','offerEdit','offerDelete'])
const COURIER_OFFER = new Set(['offerTake','offerFinish','offerCancel'])
function inOfferScope(o,driver,ledger) {
  if(!driver.enabled || driver.status!=='free' || driver.offerRef || active(driver))return false
  if(o.teamId===null)return true
  const t=ledger.teams.find(team=>team.id===o.teamId)
  return !!(t?.enabled && t.members.includes(driver.id) && (!o.authorTeam || effectiveRights(t).includes('broadcast')))
}
// Freeze the minimum-count cohort on publication. A later fee adjustment,
// a new driver entering the shift, or midnight must not reshuffle this offer.
function reservePriority(o,eligible,now) {
  if(!o.prioritySeconds || eligible.length===1)return
  let min=Infinity, ids=[]
  for(const driver of eligible){
    const {today,outsideToday}=completedToday(driver,now)
    const total=today+outsideToday
    if(total<min){min=total;ids=[]}
    if(total===min)ids.push(driver.id)
  }
  if(ids.length<eligible.length){
    o.priorityIds=ids
    o.priorityUntil=now+o.prioritySeconds*1000
  }
}
function priorityDeadline(o,now) {
  return o.state==='open' && now<o.priorityUntil ? o.priorityUntil : null
}
// Drop an empty reservation in the same write as the status or membership
// change. Returning to the shift must not hide a previously released offer.
function releaseVacantPriorities(ledger,now) {
  for(const o of ledger.offers){
    if(!priorityDeadline(o,now))continue
    const ids=new Set(o.priorityIds)
    if(!ledger.drivers.some(d=>ids.has(d.id)&&inOfferScope(o,d,ledger))){
      o.priorityUntil=null
      o.priorityIds=[]
    }
  }
}
function availableFor(o,driver,ledger,now) {
  return o.state==='open' && now<o.expires && inOfferScope(o,driver,ledger) &&
    (!priorityDeadline(o,now) || o.priorityIds.includes(driver.id))
}
function offerCard(o,now) {
  const {id,ref,from,to,contents='',fare,created,expires,state}=o
  return {id,ref,from,to,contents,fare,...feeFields(o),created,expires,state,priorityUntil:priorityDeadline(o,now)}
}
function offerRecord(o,now) {
  const {teamId,teamName,createdBy,details,senderPhone='',receiverPhone='',driverId,driverName,taken,closed,closedBy}=o
  return {...offerCard(o,now),teamId,teamName,createdBy,authorTeam:o.authorTeam||null,details,senderPhone,receiverPhone,driverId,driverName,taken,closed,closedBy,
    prioritySeconds:o.prioritySeconds??0,priorityCount:o.priorityIds?.length??0}
}
function offerContacts(o) {
  return {details:o.details,senderPhone:o.senderPhone||'',receiverPhone:o.receiverPhone||''}
}
function clearPrivate(o, extra={}) {
  Object.assign(o,{details:'',senderPhone:'',receiverPhone:'',...extra})
}
// Symbol metadata is private to the enclosing Worker and never serialized.
const pendingAlertIds=Symbol('pending-alerts')
function attachAlerts(view,offers,now) {
  const ids=[]
  for(const o of offers){
    if(!o.alertQueue || o.state!=='open'|| now>=o.expires||now-o.created>90000)continue
    if(!o.alertQueue.sent || !priorityDeadline(o,now))ids.push(o.id)
    if(ids.length===4)break
  }
  if(ids.length)Object.defineProperty(view,pendingAlertIds,{value:ids})
  return view
}
function courierView(ledger,driver,now) {
  const view=ownView(driver,now)
  const current=driver.offerRef&&ledger.offers.find(o=>o.driverId===driver.id&&o.state==='taken')
  view.currentOffer=current?{...offerCard(current,now),...offerContacts(current),taken:current.taken}:null
  view.offers=ledger.offers.filter(o=>availableFor(o,driver,ledger,now)).map(o=>offerCard(o,now))
  return attachAlerts(view,ledger.offers,now)
}
function expireOffers(ledger,now){
  for(const o of ledger.offers){
    if(o.state==='open' && now>=o.expires){
      clearPrivate(o,{state:'expired',closed:o.expires})
    }
  }
}
function routeArea(raw,label){
  const area=requiredText(raw,70,label).normalize('NFKC')
  if(area.length>70 || area.replace(/[^0-9]/g,'').length>=8 || /https?:|www\.|@/i.test(area))
    fail(400,'Chỉ ghi khu vực lấy và giao. Hãy nhập SĐT người gửi và SĐT người nhận vào ô riêng.')
  return area
}
function contactPhone(raw,label){
  const value=requiredText(raw,24,label)
  if(/[^\d .()+-]/.test(value))fail(400,'Nhập '+label+' gồm 8 đến 15 chữ số.')
  const digits=value.replace(/[ .()-]/g,'').replace(/^\+84/,'0').replace(/^84(?=\d{8,})/,'0')
  if(!/^\d{8,15}$/.test(digits))fail(400,'Nhập '+label+' gồm 8 đến 15 chữ số.')
  return digits
}
function goodsText(raw){
  const text=requiredText(raw,200,'Nội dung cần mua',true).normalize('NFC')
  if(text && (text.replace(/[^0-9]/g,'').length>=8 || /https?:|www\.|@/i.test(text)))
    fail(400,'Không ghi số điện thoại, email hoặc đường dẫn vào nội dung cần mua.')
  return text
}
function chosenCourier(body){
  const id=body.driverId
  if(id==null||id==='')return null
  if(typeof id!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(id))
    fail(400,'Chọn lại shipper sẽ chạy đơn.')
  return id
}
function takeOffer(o,courier,now,by){
  Object.assign(o,{state:'taken',driverId:courier.id,driverName:courier.name,taken:now})
  courier.offerRef=o.ref
  mark(courier,'outside',now,by)
  courier.version++
}
function offerContent(body,ledger){
  const fare=body.fare??null
  if(fare!==null && money(fare)>100000000)fail(400,'Cước giao không được vượt quá 100.000.000 đồng.')
  return {
    from:routeArea(body.from,'Khu vực lấy hàng'),
    to:routeArea(body.to,'Khu vực giao hàng'),
    senderPhone:contactPhone(body.senderPhone,'SĐT người gửi'),
    receiverPhone:contactPhone(body.receiverPhone,'SĐT người nhận'),
    contents:goodsText(body.contents),
    details:requiredText(body.details,300,'Ghi chú riêng',true),
    fare,
    ...computeFee(body,fare,officeRates(ledger))
  }
}
function dropLinkedTrip(ledger,o){
  if(!o.driverId)return
  const d=ledger.drivers.find(x=>x.id===o.driverId)
  if(!d)return
  const i=d.outside.findIndex(t=>t.offerRef===o.ref)
  if(i<0)return
  const t=d.outside[i]
  if(t.collected||t.share?.settled)
    fail(409,'Đơn đã thu phí hoặc đã chốt hoa hồng, không thể xóa.')
  d.outside.splice(i,1)
  ledger.commissionVersion++
}
function dropOutsideTrip(ledger,driver,body){
  if(!driver)fail(404,'Không tìm thấy tài xế.')
  if(body.version!==driver.version)conflict()
  const i=driver.outside.findIndex(t=>t.id===body.trip)
  if(i<0)fail(404,'Không tìm thấy chuyến ngoài của tài xế này.')
  const t=driver.outside[i]
  if(t.collected||t.share?.settled)
    fail(409,'Chuyến đã thu hoặc đã chốt hoa hồng, không thể xóa.')
  if(t.offerRef){
    const oi=ledger.offers.findIndex(o=>o.ref===t.offerRef&&o.driverId===driver.id)
    if(oi>=0)ledger.offers.splice(oi,1)
  }
  driver.outside.splice(i,1)
  driver.version++
  ledger.commissionVersion++
  return {ref:t.offerRef||undefined,trip:t.id,count:t.count}
}
function postOffer(ledger,body,now,manager){
  const {minutes,prioritySeconds=20}=body
  if(prioritySeconds!==0&&prioritySeconds!==20)
    fail(400,'Chọn ưu tiên 20 giây hoặc phát ngay cho tất cả shipper rảnh.')
  const teamId=manager?manager.id:body.teamId
  const team=teamId===null?null:ledger.teams.find(t=>t.id===teamId&&t.enabled)
  if(teamId!==null&&!team)fail(409,'Nhóm đã thay đổi. Hãy chọn lại nhóm được nhận đơn.')
  if(![5,10,15,30].includes(minutes))fail(400,'Chọn thời gian chờ nhận đơn hợp lệ.')
  if(typeof body.requestId!=='string'||!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(body.requestId))
    fail(400,'Thiếu mã yêu cầu. Hãy tải lại trang rồi thử lại.')
  const chosenId=chosenCourier(body)
  const authorTeam=manager?.id||null
  if(ledger.offers.some(o=>o.requestId===body.requestId&&o.authorTeam===authorTeam))
    fail(409,'Yêu cầu này đã được ghi nhận. Hãy kiểm tra danh sách đơn.')
  const fields=offerContent(body,ledger)
  const id=crypto.randomUUID()
  let ref
  do{ref='NG-'+freshCode().slice(0,8)}while(ledger.offers.some(o=>o.ref===ref))
  const o={id,ref,requestId:body.requestId,authorTeam,teamId,teamName:team?.name||null,
    createdBy:manager?.name||'Văn phòng',...fields,created:now,expires:now+minutes*60000,
    prioritySeconds:chosenId?0:prioritySeconds,priorityUntil:null,priorityIds:[],
    state:'open',driverId:null,driverName:null,taken:null,closed:null,closedBy:null}
  const eligible=ledger.drivers.filter(d=>inOfferScope(o,d,ledger))
  if(!eligible.length)
    fail(409,'Chưa có shipper rảnh trong phạm vi đã chọn. Hãy kiểm tra ca trực trước khi phát đơn.')
  if(chosenId){
    const courier=eligible.find(d=>d.id===chosenId)
    if(!courier)fail(409,'Shipper đã chọn không còn rảnh hoặc không thuộc phạm vi phát đơn.')
    takeOffer(o,courier,now,manager?'team':'admin')
    Object.assign(courier.events.at(-1),{offerRef:o.ref,...(manager?{teamId:manager.id,teamName:manager.name}:{})})
  }else{
    reservePriority(o,eligible,now)
    if(eligible.some(d=>d.devices?.length))o.alertQueue={}
  }
  ledger.offers.unshift(o)
  if(manager)teamLog(ledger,manager,now,'offerPost',o.driverId?{ref,driverId:o.driverId,driverName:o.driverName}:{ref})
}
function updateOffer(ledger,body,now,manager=null,courier=null){
  const action=body.action
  if(manager){
    const granted=effectiveRights(manager)
    if(!granted.includes('broadcast') ||
      (action==='offerFinish'&&!granted.includes('done')) ||
      (action==='offerCancel'&&!granted.includes('cancel')))
      fail(403,'Bạn chưa được cấp quyền này.')
    if(manager.version!==body.teamVersion)conflict()
  }
  if(manager||courier){
    const extra=action==='offerPost'?['requestId','from','to','contents','senderPhone','receiverPhone','details','fare','rate','rateMode','rateBps','minutes','prioritySeconds','driverId']:
      action==='offerEdit'?['offerId','from','to','contents','senderPhone','receiverPhone','details','fare','rate','rateMode','rateBps']:['offerId']
    const keys=new Set(['action','code','login',...(manager?['teamVersion']:['id','version']),...extra])
    if(Object.keys(body).some(k=>!keys.has(k)))fail(403,'Yêu cầu vượt quá phạm vi được cấp.')
  }
  if(courier&&courier.version!==body.version)conflict()
  if(action==='offerPost')return postOffer(ledger,body,now,manager)
  const o=ledger.offers.find(o=>o.id===body.offerId)
  if(manager&&(!o||o.authorTeam!==manager.id||(o.driverId&&!manager.members.includes(o.driverId))))
    fail(403,'Bạn chỉ được thao tác với đơn do nhóm mình phát.')
  if(!o)conflict()
  const meta={ref:o.ref,driverId:o.driverId,driverName:o.driverName}
  if(manager && action==='offerDelete' && ['taken','done'].includes(o.state) && !effectiveRights(manager).includes('cancel'))
    fail(403,'Bạn chưa được cấp quyền này.')
  if(action==='offerEdit'){
    if(courier || !['open','taken'].includes(o.state))conflict()
    Object.assign(o,offerContent(body,ledger))
    if(manager)teamLog(ledger,manager,now,action,meta)
    return meta
  }
  if(action==='offerDelete'){
    if(courier)fail(403,'Thao tác này chỉ dành cho điều phối viên.')
    if(o.state==='taken'){
      const d=ledger.drivers.find(x=>x.id===o.driverId)
      if(!d?.enabled||d.offerRef!==o.ref||d.status!=='outside')conflict()
      delete d.offerRef
      mark(d,'free',now,manager?'team':'admin')
      Object.assign(d.events.at(-1),manager?{teamId:manager.id,teamName:manager.name}:{},{offerRef:o.ref})
      d.version++
    }else if(o.state==='done'){
      dropLinkedTrip(ledger,o)
    }else if(!['open','expired','cancelled'].includes(o.state))conflict()
    const i=ledger.offers.indexOf(o)
    if(i>=0)ledger.offers.splice(i,1)
    if(manager)teamLog(ledger,manager,now,action,meta)
    return meta
  }
  if(action==='offerWithdraw'){
    if(o.state!=='open')conflict()
    clearPrivate(o,{state:'cancelled',closed:now,closedBy:manager?.name||'Văn phòng'})
    if(manager)teamLog(ledger,manager,now,action,{ref:o.ref})
    return meta
  }
  if(action==='offerTake'){
    if(!courier||!availableFor(o,courier,ledger,now))
      fail(409,'Đơn đã có người nhận, hết hạn hoặc không còn dành cho bạn. Hãy xem lại danh sách.')
    takeOffer(o,courier,now,'driver')
    return
  }
  const d=ledger.drivers.find(d=>d.id===o.driverId)
  if(o.state!=='taken'||!d?.enabled||d.offerRef!==o.ref||d.status!=='outside'||(courier&&d.id!==courier.id))conflict()
  const by=manager?'team':courier?'driver':'admin'
  const actor=manager?{teamId:manager.id,teamName:manager.name}:{}
  const done=action==='offerFinish'
  if(done){
    const trip={id:crypto.randomUUID(),start:o.taken,end:now,count:1,...feeFields(o),collected:null,by,
      offerRef:o.ref,offerFare:o.fare,offerIssuer:o.createdBy,...actor}
    trip.share=snapshot(trip,assignedManager(ledger.managers,d.id),officeRates(ledger))
    d.outside.push(trip)
    ledger.commissionVersion++
  }
  clearPrivate(o,{state:done?'done':'cancelled',closed:now,closedBy:manager?.name||courier?.name||'Văn phòng'})
  delete d.offerRef
  mark(d,'free',now,by)
  Object.assign(d.events.at(-1),actor,{offerRef:o.ref})
  d.version++
  if(manager)teamLog(ledger,manager,now,action,{ref:o.ref,driverId:d.id,driverName:d.name,before:'outside',after:'free',count:done?1:0})
}

// Dispatch access is explicit, independent of commission membership and
// checked again against the current roster on every read and conditional retry.
const TEAM_ADMIN = new Set(['teamSave','teamRotate','teamRevoke'])
const RIGHTS = new Set(['assign','status','done','cancel','broadcast','shift','crew'])
const TEAM_SHIFT = new Set(['shiftCreate','shiftApprove','shiftReject','shiftCancel'])
const TEAM_CREW = new Set(['add','disable','enable','remove'])
const TEAM_DISPATCH = new Set(['assign','status','done','cancel'])
const LEGACY_RIGHTS = new Set(['assign','status','done','cancel'])
const PHONE_POWERS = ['broadcast','shift','crew']
const TEAM_LIMIT = 240
// Bản cũ mặc định giao/đổi/hoàn tất — chưa có sắp ca, tạo đơn, quản shipper trên điện thoại.
function effectiveRights(team) {
  const rights = Array.isArray(team.rights) ? [...team.rights] : []
  const set = new Set(rights)
  if (set.has('assign') && set.has('status') && set.has('done') &&
      [...set].every(r => LEGACY_RIGHTS.has(r))) {
    for (const r of PHONE_POWERS) if (!set.has(r)) rights.push(r)
  }
  return rights
}
function teamDenied(){
  fail(401,'Mật khẩu hoặc tên đăng nhập chưa đúng, hoặc quyền đã bị thu hồi.')
}
async function teamDigest(raw) {
  try {
    const value = await codeDigest(raw)
    const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode('ryo/team/v1/'+value))
    return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,'0')).join('')
  } catch { teamDenied() }
}
function describeTeam(t){
  const {id,name,members,version,enabled,issuedAt,updatedAt}=t
  const rights=effectiveRights(t)
  return {id,name,members,rights,version,enabled,issuedAt,updatedAt,
    ...(t.username?{username:t.username}:{}),
    ...(t.commissionId?{commissionId:t.commissionId}:{})}
}
function teamMember(ledger,team,id,requireEnabled=true){
  const driver=ledger.drivers.find(d=>d.id===id&&team.members.includes(d.id))
  if(!driver||(requireEnabled&&!driver.enabled))fail(403,'Shipper không còn thuộc phạm vi điều phối của bạn.')
  return driver
}
function crewBusy(driver){
  if(active(driver))fail(409,'Hãy hoàn thành hoặc hủy đơn đang giao trước khi khóa hoặc xóa shipper.')
  if(driver.status==='outside'||driver.offerRef)fail(409,'Hãy kết thúc chuyến ngoài và ghi số đơn trước khi khóa hoặc xóa shipper.')
}
function dueMoney(driver){
  if(driver.orders.some(o=>o.state==='done'&&o.settled==null&&Number.isSafeInteger(o.cod)&&o.cod>0))
    fail(409,'Shipper còn COD chưa đối soát. Hãy xử lý ở văn phòng trước khi xóa.')
  if(driver.outside.some(t=>t.count>0&&t.rate>0&&t.collected==null))
    fail(409,'Shipper còn phí ngoài chưa thu. Hãy xử lý ở văn phòng trước khi xóa.')
}
function purgeDriver(ledger,driver,body,now){
  if(body.version!==driver.version)conflict()
  if(driver.enabled)fail(409,'Hãy khóa shipper trước khi xóa hẳn.')
  dueMoney(driver)
  if(driver.outside.some(t=>t.count>0&&t.rate==null))
    fail(409,'Shipper còn đơn ngoài chưa chốt phí. Hãy xử lý ở văn phòng trước khi xóa.')
  cancelUpcomingShifts(ledger,driver.id,now)
  for(const t of ledger.teams){
    if(t.members.includes(driver.id)){
      t.members=t.members.filter(id=>id!==driver.id)
      t.updatedAt=now
      t.version++
    }
  }
  for(const m of ledger.managers){
    if(m.members.includes(driver.id))m.members=m.members.filter(id=>id!==driver.id)
  }
  const i=ledger.drivers.findIndex(d=>d.id===driver.id)
  if(i!==-1)ledger.drivers.splice(i,1)
}
function cancelUpcomingShifts(ledger,driverId,now){
  for(const s of ledger.shifts){
    if(s.driverId===driverId&&s.start>now&&(s.state==='approved'||s.state==='pending')){
      s.state='cancelled'
      s.updated=now
    }
  }
}
// Same eligibility and settlement rules as the office. Use the historical
// split on each trip, intersected with the live, enabled dispatch roster.
function commissionSummary(ledger,commissionId,enabled,now) {
  const sums={today:0,month:0,ryoDue:0,confirmedDue:0,managerDue:0}
  const today=vnDay(now)
  const first=today-new Date(today*86400000).getUTCDate()+1
  for(const driver of ledger.drivers){
    if(!enabled.has(driver.id))continue
    for(const t of driver.outside){
      const s=t.share
      if(!s || s.managerId!==commissionId || !FLOWS.has(s.flow) || t.end>now ||
         !(t.count>0) || !(t.rate>0) || !Number.isSafeInteger(s.amount) ||
         (s.flow!=='confirmed' && t.collected==null))continue
      const day=vnDay(t.end)
      if(day===today)sums.today+=s.amount
      if(day>=first)sums.month+=s.amount
      if(s.settled!=null)continue
      if(s.flow==='manager')sums.managerDue+=t.count*t.rate-s.amount
      else if(s.flow==='confirmed')sums.confirmedDue+=s.amount
      else sums.ryoDue+=s.amount
    }
  }
  return sums
}
function teamRoster(ledger,team,now,issued) {
  const ids=new Set(team.members)
  const rights=effectiveRights(team)
  const showLocked=rights.includes('crew')
  const drivers=ledger.drivers.filter(d=>ids.has(d.id)&&(d.enabled||showLocked)).map(d=>({
    ...ownView(d,now).driver,enabled:d.enabled,...(d.offerRef?{offerRef:d.offerRef}:{})
  }))
  const view={now,team:{id:team.id,name:team.name,version:team.version,rights},drivers}
  if(issued){
    const person=ledger.drivers.find(d=>d.id===issued.id)
    view.issued={id:issued.id,code:issued.code,...(person?{name:person.name}:{})}
  }
  const live=new Set(ledger.drivers.filter(d=>d.enabled&&ids.has(d.id)).map(d=>d.id))
  const shiftStates=rights.includes('shift')?new Set(['pending','approved']):new Set(['approved'])
  const roster=ledger.shifts.filter(s=>live.has(s.driverId)&&shiftStates.has(s.state)&&s.end>now)
    .map(({id,driverId,start,end,state,by,name})=>({id,driverId,start,end,state,by,...(name?{name}:{})})).sort((a,b)=>a.start-b.start)
  if(roster.length)view.shifts=roster
  if(team.commissionId && ledger.managers.some(m=>m.id===team.commissionId))
    view.commission=commissionSummary(ledger,team.commissionId,live,now)
  if(rights.includes('broadcast')){
    view.offers=ledger.offers.filter(o=>o.authorTeam===team.id&&(!o.driverId||ids.has(o.driverId))).map(o=>offerRecord(o,now))
  }
  view.outsideRates=officeRates(ledger)
  view.pricing=officePricing(ledger)
  return attachAlerts(view,ledger.offers,now)
}
function teamLog(ledger,team,now,action,details){
  ledger.teamAudit.unshift({at:now,teamId:team.id,teamName:team.name,action,...details})
  if(ledger.teamAudit.length>TEAM_LIMIT)ledger.teamAudit.length=TEAM_LIMIT
}
async function updateTeam(ledger,body,now){
  const creating=body.action==='teamSave'&&body.id===undefined
  let team=creating?{id:crypto.randomUUID(),enabled:true,version:0}:ledger.teams.find(t=>t.id===body.id)
  if(!team)fail(404,'Không tìm thấy nhóm điều phối.')
  if(!creating&&team.version!==body.version)conflict()
  let issued
  if(body.action==='teamSave'){
    const name=requiredText(body.name,48,'Tên quản lý').normalize('NFC').replace(/ +/g,' ')
    if(ledger.teams.some(t=>t.id!==team.id&&t.name.toLowerCase()===name.toLowerCase()))
      fail(400,'Tên quản lý đã có. Thêm tên nhóm để phân biệt.')
    validateIds(body.members,true)
    validateIds(body.rights,true)
    if(body.rights.some(a=>!RIGHTS.has(a)))fail(400,'Có quyền không hợp lệ.')
    const members=new Set(body.members)
    const known=ledger.drivers.filter(d=>members.has(d.id))
    if(known.length!==members.size)fail(400,'Danh sách có shipper không tồn tại.')
    if(creating&&!known.some(d=>d.enabled))fail(400,'Hãy chọn ít nhất một shipper đang hoạt động.')
    if(ledger.teams.some(t=>t.id!==team.id&&t.members.some(id=>members.has(id))))
      fail(409,'Có shipper thuộc nhóm khác. Hãy bỏ phân công cũ trước khi chuyển nhóm.')
    if(body.commissionId!=null){
      if(!team.enabled || !ledger.managers.some(m=>m.id===body.commissionId))
        fail(400,'Hãy chọn quản lý hoa hồng hiện có cho nhóm đang mở.')
      if(body.commissionVersion!==ledger.commissionVersion)conflict()
      if(ledger.teams.some(t=>t.id!==team.id&&t.enabled&&t.commissionId===body.commissionId))
        fail(409,'Quản lý hoa hồng này đang liên kết với nhóm khác. Hãy ngừng chia sẻ ở nhóm cũ trước.')
      team.commissionId=body.commissionId
    }else delete team.commissionId
    Object.assign(team,{name,members:[...body.members],rights:[...body.rights]})
    applyUsername(team,body,ledger.drivers,ledger.teams)
    if(creating)ledger.teams.push(team)
  }
  if(body.action==='teamRevoke'){
    if(!team.enabled)fail(400,'Quyền của nhóm này đã bị thu hồi.')
    team.enabled=false
    delete team.commissionId
    team.digest=null
  }
  if(creating||body.action==='teamRotate'){
    applyUsername(team,body,ledger.drivers,ledger.teams)
    const code=secretOrFresh(body.password)
    team.digest=await teamDigest(code)
    team.enabled=true
    team.issuedAt=now
    issued={id:team.id,code,...(team.username?{username:team.username}:{})}
  }
  // A revoked grant must never revive an earlier open broadcast.
  for(const offer of ledger.offers){
    if(offer.state==='open' && offer.teamId===team.id &&
      (!team.enabled || (offer.authorTeam===team.id && !effectiveRights(team).includes('broadcast')))){
      clearPrivate(offer,{state:'cancelled',closed:now,closedBy:'Văn phòng'})
    }
  }
  team.updatedAt=now
  team.version++
  const linked=ledger.managers.find(m=>m.id===team.commissionId)
  teamLog(ledger,team,now,creating?'teamCreate':body.action,{memberCount:team.members.length,rights:[...team.rights],...(linked?{managerName:linked.name}:{})})
  return issued
}
function assertTeamFields(body,keys){
  const allowed=new Set(keys)
  allowed.add('login')
  if(Object.keys(body).some(k=>!allowed.has(k)))fail(403,'Yêu cầu chứa thông tin ngoài phạm vi được cấp.')
}
async function applyTeamCrew(ledger,team,body,now,rights){
  if(!rights.includes('crew'))fail(403,'Bạn chưa được cấp quyền thực hiện thao tác này.')
  if(team.version!==body.teamVersion)conflict()
  let issued,driver
  if(body.action==='add'){
    assertTeamFields(body,new Set(['action','code','teamVersion','name','password','username']))
    issued=await mutate(ledger.drivers,null,{action:'add',name:body.name,password:body.password,username:body.username},now,'team',ledger.managers,DEFAULT_OUTSIDE_RATES,ledger.teams)
    team.members.push(issued.id)
    team.updatedAt=now
    team.version++
    driver=ledger.drivers.find(d=>d.id===issued.id)
    teamLog(ledger,team,now,'add',{driverId:driver.id,driverName:driver.name})
    return {issued,driver}
  }
  assertTeamFields(body,new Set(['action','code','id','version','teamVersion','password','username']))
  driver=teamMember(ledger,team,body.id,body.action==='disable')
  if(driver.version!==body.version)conflict()
  if(body.action==='disable'){
    crewBusy(driver)
    await mutate(ledger.drivers,driver,{action:'disable',version:driver.version},now,'team',ledger.managers)
  }else if(body.action==='enable'){
    issued=await mutate(ledger.drivers,driver,{action:'enable',version:driver.version,password:body.password,username:body.username},now,'team',ledger.managers,DEFAULT_OUTSIDE_RATES,ledger.teams)
    driver=ledger.drivers.find(d=>d.id===issued.id)
  }else{
    crewBusy(driver)
    dueMoney(driver)
    if(driver.enabled){
      await mutate(ledger.drivers,driver,{action:'disable',version:driver.version},now,'team',ledger.managers)
    }
    cancelUpcomingShifts(ledger,driver.id,now)
    team.members=team.members.filter(id=>id!==driver.id)
    team.updatedAt=now
    team.version++
    teamLog(ledger,team,now,'remove',{driverId:driver.id,driverName:driver.name})
  }
  if(body.action!=='remove')teamLog(ledger,team,now,body.action,{driverId:driver.id,driverName:driver.name})
  return {issued,driver}
}
function applyTeamShift(ledger,team,body,now,rights){
  if(!rights.includes('shift'))fail(403,'Bạn chưa được cấp quyền thực hiện thao tác này.')
  const create=body.action==='shiftCreate'
  const fields=new Set(['action','code','id','version','teamVersion',...(create?['start','end','name']:['shift'])])
  assertTeamFields(body,fields)
  const driver=teamMember(ledger,team,body.id,!['shiftReject','shiftCancel'].includes(body.action))
  if(team.version!==body.teamVersion||driver.version!==body.version)conflict()
  const details=changeOperation(ledger,driver,{action:body.action,id:body.id,version:body.version,
    ...(create?{start:body.start,end:body.end,name:body.name}:{shift:body.shift})},now,'team')
  teamLog(ledger,team,now,body.action,{driverId:driver.id,driverName:driver.name,...details})
  return {driver,details}
}
async function dispatchTeam(body,bucket,now) {
  const digest=await teamDigest(body.code)
  for(let i=0;i<4;i++){
    const ledger=await readLedger(bucket)
    const team=pickBySecret(ledger.teams,digest,body.login,teamDenied)
    expireOffers(ledger,now)
    const rights=effectiveRights(team)
    if(body.action==='list')return teamRoster(ledger,team,now)
    if(OWNER_OFFER.has(body.action)){
      const offerDetails=updateOffer(ledger,body,now,team)
      auditOperation(ledger,body,now,'team',null,team,offerDetails)
      if(await saveLedger(bucket,ledger,now))return teamRoster(ledger,team,now)
      continue
    }
    let issued,driver,auditDetails
    if(TEAM_CREW.has(body.action)){
      ({issued,driver}=await applyTeamCrew(ledger,team,body,now,rights))
    }else if(TEAM_SHIFT.has(body.action)){
      ({driver,details:auditDetails}=applyTeamShift(ledger,team,body,now,rights))
    }else{
      if(body.action==='broadcast'||!TEAM_DISPATCH.has(body.action)||!rights.includes(body.action))
        fail(403,'Bạn chưa được cấp quyền thực hiện thao tác này.')
      driver=teamMember(ledger,team,body.id)
      if(team.version!==body.teamVersion||driver.version!==body.version)conflict()
      const allowed=new Set(['action','code','id','version','teamVersion',...(body.action==='status'?['status','count']:['ref'])])
      assertTeamFields(body,allowed)
      const before=driver.status
      const meta={driverId:driver.id,driverName:driver.name,before}
      const actor={teamId:team.id,teamName:team.name}
      const previousEvents=driver.events.length
      if(body.action==='status'){
        if(body.status==='ryo')fail(403,'Dùng Giao đơn và nhập mã đơn để giao đơn Ryo.')
        if(before!=='outside'&&body.count!==undefined)fail(400,'Chỉ ghi số đơn khi kết thúc chuyến ngoài.')
        changeStatus(ledger.drivers,driver,body,now,'team',ledger.managers,officeRates(ledger))
        if(before==='outside'){
          meta.count=body.count
          Object.assign(driver.outside.at(-1),actor)
        }
      }else{
        const ref=parseRef(body.ref)
        meta.ref=ref
        if(body.action==='assign'){
          // A dispatcher assigns the reference only. Financial details remain
          // unset until the owner fills them in, including for completed jobs.
          changeStatus(ledger.drivers,driver,{action:'status',status:'ryo',ref},now,'team',ledger.managers,officeRates(ledger))
          Object.assign(driver.orders.at(-1),{assignedByTeam:team.id,assignedByName:team.name})
        }else{
          const current=active(driver)
          if(!current||!sameRef(current,ref))conflict()
          updateOrder(driver,body,now,'team')
          Object.assign(current,{closedByTeam:team.id,closedByName:team.name})
        }
      }
      if(previousEvents<driver.events.length)Object.assign(driver.events.at(-1),actor)
      driver.version++
      teamLog(ledger,team,now,body.action,{...meta,after:driver.status})
    }
    auditOperation(ledger,body,now,'team',driver,team,auditDetails)
    if(await saveLedger(bucket,ledger,now))return teamRoster(ledger,team,now,issued)
  }
  conflict()
}

async function readLedger(bucket) {
  try {
    const stored = await bucket.get(LEDGER_KEY)
    if (!stored) return { drivers: [], managers: [], commissionVersion: 0, teams: [], teamAudit: [], offers: [], shifts: [], audit: [],
      outsideRates: { ...DEFAULT_OUTSIDE_RATES }, pricing: emptyPricing(), etag: null }
    const data = await stored.json()
    if (data?.schema === 1 && Array.isArray(data.drivers) && stored.etag) {
      const { managers = [], commissionVersion = 0, teams = [], teamAudit = [], offers = [], shifts = [], audit = [] } = data
      if(!Array.isArray(shifts)||!Array.isArray(audit))throw new Error()
      if(!Array.isArray(offers)||!Array.isArray(teams)||!Array.isArray(teamAudit))throw new Error()
      if (!Array.isArray(managers) || !Number.isSafeInteger(commissionVersion) || commissionVersion < 0)
        throw new Error()
      for (const driver of data.drivers) {
        if (!Object.hasOwn(driver, 'outside')) driver.outside = []
        if (!Array.isArray(driver.outside)) throw new Error()
        for (const trip of driver.outside) if (!Object.hasOwn(trip, 'share')) trip.share = null
      }
      const ledger = { drivers: data.drivers, managers, commissionVersion, teams, teamAudit, offers, shifts, audit, etag: stored.etag }
      ledger.outsideRates = officeRates(data)
      ledger.pricing = officePricing(data)
      return ledger
    }
  } catch { /* Do not return R2 errors or storage metadata. */ }
  fail(503, 'Chưa đọc được dữ liệu điều phối. Hãy kiểm tra lại sau.')
}

async function saveLedger(bucket, ledger, now=Date.now()) {
  releaseVacantPriorities(ledger,now)
  for(const o of ledger.offers)if(o.alertQueue&&(o.state!=='open'||now-o.created>90000))delete o.alertQueue
  const { drivers, managers, commissionVersion, teams, teamAudit, offers, shifts, audit, etag }=ledger
  const outsideRates=officeRates(ledger)
  const pricing=officePricing(ledger)
  const onlyIf = etag === null
    ? new Headers({ 'If-None-Match': '*' })
    : new Headers({ 'If-Match': '"' + etag + '"' })
  try {
    return await bucket.put(LEDGER_KEY, JSON.stringify({ schema: 1, drivers, managers, commissionVersion, teams, teamAudit, offers, shifts, audit, outsideRates, pricing }), {
      onlyIf, httpMetadata: { contentType: 'application/json', cacheControl: 'private, no-store' }
    })
  } catch {
    // If the network failed after a commit, never reissue this operation.
    fail(503, 'Chưa xác nhận được thay đổi. Hãy tải lại danh sách trước khi thử lại.')
  }
}

function adminView(ledger, now) {
  const {drivers, managers, commissionVersion, teams, teamAudit, offers, shifts, audit}=ledger
  return attachAlerts({ now, drivers: drivers.map(publicDriver), managers, commissionVersion, teams:teams.map(describeTeam), teamAudit, offers:offers.map(o=>offerRecord(o,now)), shifts, audit,
    outsideRates:officeRates(ledger), pricing:officePricing(ledger) },offers,now)
}

// Requests for the private statement are kept separate from live availability.
// Explicit projection excludes customers, managers, internal commissions and keys.
function bookView(ledger, driver, now) {
  const from = (vnDay(now) - 29) * 86400000 - 7 * 3600000
  const orders = driver.orders
    .filter(o => o.closed == null || o.closed >= from ||
      (o.state === 'done' && o.settled == null && (o.cod == null || o.cod > 0)))
    .map(({ref,created,closed,state,pay,cod,settled,paidAt=null,rejectedAt=null}) =>
      ({ref,created,closed,state,pay,cod,settled,paidAt,rejectedAt}))
  const outside = driver.outside
    .filter(t => t.end >= from || (t.count > 0 && t.collected == null && t.rate !== 0))
    .map(t => ({
      id:t.id, start:t.start, end:t.end, count:t.count, ...feeFields(t),
      offerFare:t.offerFare??null, offerRef:t.offerRef??null, collected:t.collected,
      paidAt:t.paidAt??null, rejectedAt:t.rejectedAt??null
    }))
  // Carry forward the last state, e.g. a shift that started before day one.
  const prior = driver.events.findLastIndex(e => e.at < from)
  const events = driver.events.filter((e,i) => e.at >= from || i === prior)
    .map(({at,status}) => ({at,status}))
  const shifts = ledger.shifts.filter(s => s.driverId === driver.id && s.end >= from)
    .map(({id,driverId,start,end,state,created,updated,by,name}) =>
      ({id,driverId,start,end,state,created,updated,by,...(name?{name}:{})})).sort((a,b) => a.start-b.start)
  return {...ownView(driver,now), book:{from,orders,outside,events,shifts}}
}

function paymentTarget(driver, body) {
  const hasOrder = Object.hasOwn(body,'ref')
  if (hasOrder === Object.hasOwn(body,'trip')) fail(400,'Hãy chọn đúng một đơn hoặc một chuyến ngoài.')
  if (hasOrder) {
    const ref = parseRef(body.ref)
    const row = driver.orders.find(o => sameRef(o,ref))
    if (!row || row.state !== 'done' || row.settled != null || !Number.isSafeInteger(row.cod) ||
        row.cod <= 0 || row.fee == null) fail(409, 'Đơn này không có COD đang chờ nộp.')
    return {row, amount:row.cod, paymentKind:'cod', ref:row.ref}
  }
  const row = driver.outside.find(t => t.id === body.trip)
  if (!row || row.collected != null || !Number.isSafeInteger(row.rate) || !(row.rate>0) ||
      !(row.count>0) || !Number.isSafeInteger(row.rate*row.count))
    fail(409,'Chuyến này không có phí đang chờ nộp.')
  return {row, amount:row.count*row.rate, paymentKind:'outside', ref:row.offerRef, trip:row.id}
}

// A courier declaration is not a receipt. Only settle/outsideCollect, which
// already require owner authority, clear the corresponding amount due.
function paymentOperation(driver, body, now) {
  const {row, ...payment} = paymentTarget(driver,body)
  if (body.action === 'reportPaid') {
    if (row.paidAt != null) fail(409,'Khoản này đang chờ văn phòng xác nhận.')
    if (money(body.amount) !== payment.amount) conflict()
    row.paidAt = now
    row.rejectedAt = null
  } else {
    if (row.paidAt == null) conflict()
    row.paidAt = null
    row.rejectedAt = now
  }
  return payment
}

function shiftWindow(body, now) {
  const {start,end} = body
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start <= now ||
      start > now + 90*86400000 || !Number.isFinite(new Date(end).getTime()))
    fail(400,'Chọn giờ bắt đầu trong tương lai, tối đa 90 ngày tới.')
  if (end-start < 30*60000 || end-start > 16*3600000)
    fail(400,'Thời lượng ca từ 30 phút đến 16 giờ.')
  return {start,end}
}

function shiftLabel(body) {
  return requiredText(body.name, 40, 'Tên ca').normalize('NFC').replace(/ +/g, ' ')
}

function vacantShiftOperation(ledger, body, now) {
  if (body.action === 'shiftOpen') {
    const {start,end} = shiftWindow(body, now)
    const name = shiftLabel(body)
    const shift = {id:crypto.randomUUID(),driverId:null,start,end,name,created:now,updated:now,by:'admin',state:'open'}
    ledger.shifts.push(shift)
    return {shift:shift.id,start,end,name}
  }
  const shift = ledger.shifts.find(s => s.id === body.shift && s.state === 'open' && !s.driverId)
  if (!shift || shift.start <= now) fail(409,'Ca không còn trống hoặc đã bắt đầu.')
  if (body.action !== 'shiftCancel') fail(400,'Thao tác không hợp lệ.')
  shift.state = 'cancelled'
  shift.updated = now
  return {shift:shift.id,start:shift.start,end:shift.end,...(shift.name?{name:shift.name}:{})}
}

// A scheduled shift is separate from attendance. It never changes the
// courier's availability or creates worked minutes in payroll.
function shiftOperation(ledger, driver, body, now, by) {
  const {action} = body
  const create = action === 'shiftCreate' || action === 'shiftRequest'
  const assign = action === 'shiftAssign'
  if (!driver.enabled && !['shiftReject','shiftCancel'].includes(action))
    fail(409,'Không thể xếp ca cho shipper đã khóa.')
  let shift
  if (create) {
    const {start,end} = shiftWindow(body, now)
    shift = {id:crypto.randomUUID(),driverId:driver.id,start,end,created:now,updated:now,by,
      state:action === 'shiftCreate' ? 'approved' : 'pending'}
    if (action === 'shiftCreate') shift.name = shiftLabel(body)
  } else if (assign) {
    shift = ledger.shifts.find(s => s.id === body.shift && s.state === 'open' && !s.driverId)
    if (!shift || shift.start <= now) fail(409,'Ca không còn trống hoặc đã bắt đầu.')
    Object.assign(shift,{driverId:driver.id,state:'approved',updated:now,by,name:shiftLabel(body)})
  } else {
    shift = ledger.shifts.find(s => s.id === body.shift && s.driverId === driver.id)
    if (!shift || shift.start <= now) fail(409,'Ca không còn hợp lệ hoặc đã bắt đầu.')
    const cancel = action === 'shiftCancel'
    if (shift.state !== 'pending' && !(cancel && (by === 'admin' || by === 'team') && shift.state === 'approved'))
      fail(409,'Ca đã được xử lý. Hãy tải lại lịch.')
    shift.state = cancel ? 'cancelled' : action === 'shiftApprove' ? 'approved' : 'rejected'
    shift.updated = now
  }
  if ((create || assign || action === 'shiftApprove') && ledger.shifts.some(s =>
      s.id !== shift.id && s.driverId === driver.id &&
      (s.state === 'approved' || (s.state === 'pending' && s.start > now)) &&
      s.start < shift.end && shift.start < s.end))
    fail(409,'Shipper đã có ca trùng giờ đang chờ duyệt hoặc đã duyệt.')
  if (create) ledger.shifts.push(shift)
  return {shift:shift.id,start:shift.start,end:shift.end,...(shift.name?{name:shift.name}:{})}
}

function operationFields(body, isAdmin) {
  if (isAdmin && body.action === 'shiftOpen') {
    if (Object.keys(body).some(k => !['action','start','end','name'].includes(k)))
      fail(403,'Yêu cầu chứa thông tin ngoài phạm vi được cấp.')
    return
  }
  if (isAdmin && body.action === 'shiftCancel' && (body.id == null || body.id === '')) {
    if (Object.keys(body).some(k => !['action','shift'].includes(k)))
      fail(403,'Yêu cầu chứa thông tin ngoài phạm vi được cấp.')
    return
  }
  const fields = ['id','version','action',...(isAdmin?['commissionVersion']:['code','login'])]
  switch(body.action) {
  case 'myBook': break
  case 'reportPaid': fields.push('amount','trip','ref'); break
  case 'rejectPayment': fields.push('trip','ref'); break
  case 'shiftCreate': fields.push('start','end','name'); break
  case 'shiftRequest': fields.push('start','end'); break
  default:
    fields.push('shift')
    if (body.action === 'shiftAssign') fields.push('name')
  }
  if (Object.keys(body).some(k => !fields.includes(k)))
    fail(403,'Yêu cầu chứa thông tin ngoài phạm vi được cấp.')
}

function changeOperation(ledger,driver,body,now,by) {
  if (!driver) fail(404,'Không tìm thấy shipper.')
  if (body.version !== driver.version) conflict()
  const details = body.action === 'reportPaid' || body.action === 'rejectPayment'
    ? paymentOperation(driver,body,now)
    : shiftOperation(ledger,driver,body,now,by)
  driver.version++
  return details
}

// Build this bounded log from validated records. Never persist request bodies,
// private delivery notes, device endpoints, credentials, or digests in history.
function auditOperation(ledger,body,now,by,driver,team,details={}) {
  const action=body.action
  const actor=by==='driver'?driver.name:by==='team'?team.name:'Văn phòng'
  const entry={at:now,by,actor,action,...details}
  if (OWNER_OFFER.has(action) || COURIER_OFFER.has(action)) {
    const o=action==='offerPost'?ledger.offers[0]:ledger.offers.find(o=>o.id===body.offerId)
    const ref=o?.ref||details.ref
    if(ref)entry.ref=ref
    if (o?.driverId) driver=ledger.drivers.find(d=>d.id===o.driverId)
    else if(details.driverId) driver=ledger.drivers.find(d=>d.id===details.driverId)||driver
    if (o?.rate!=null) entry.amount=o.rate
  } else if (TEAM_ADMIN.has(action)) {
    const first=ledger.teamAudit[0]
    entry.action=first.action
    entry.teamName=first.teamName
    if(first.managerName)entry.managerName=first.managerName
    entry.count=first.memberCount
  } else if (COMMISSION_ACTIONS.has(action)) {
    if (action==='managerSave') {
      const m=body.manager.id?ledger.managers.find(m=>m.id===body.manager.id):ledger.managers.at(-1)
      entry.managerName=m.name
      entry.count=m.members.length
    } else if (action==='pricingSave') {
      const rates=officeRates(ledger)
      entry.amount=rates.low
      entry.count=ledger.pricing?.tiers?.length||0
    } else {
      const manager=ledger.managers.find(m=>m.id===body.managerId)
      if(manager) entry.managerName=manager.name
      entry.count=body.trips.length
      if(action==='shareSettle') entry.amount=body.expectedShare
    }
  } else if (driver && PRICE_ACTIONS.has(action)) {
    const ids=new Set(body.action==='outsideRate'||(action==='outsideCollect'&&!body.trips)?[body.trip]:body.trips)
    const rows=driver.outside.filter(t=>ids.has(t.id))
    if(rows.length===1) {
      entry.trip=rows[0].id
      if(rows[0].offerRef) entry.ref=rows[0].offerRef
    }
    entry.count=rows.reduce((n,t)=>n+t.count,0)
    if (rows.every(t=>t.rate!=null)) entry.amount=rows.reduce((n,t)=>n+t.rate*t.count,0)
    if(action==='outsideCollect')entry.paymentKind='outside'
  } else if (driver && action==='collectDue') {
    const orders=driver.orders.filter(o=>o.settled===now)
    const trips=driver.outside.filter(t=>t.collected===now)
    entry.count=orders.length+trips.length
    entry.amount=orders.reduce((n,o)=>n+(o.cod||0),0)+trips.reduce((n,t)=>n+t.rate*t.count,0)
    if(orders.length&&!trips.length)entry.paymentKind='cod'
    else if(trips.length&&!orders.length)entry.paymentKind='outside'
  } else if (driver && action==='outsideDrop') {
    if(details.trip)entry.trip=details.trip
    if(details.ref)entry.ref=details.ref
    if(details.count!=null)entry.count=details.count
  } else if (driver && ['status','done','cancel','assign','edit','erase','settle'].includes(action)) {
    if(action==='status') {
      entry.status=driver.status
      if(driver.outside.at(-1)?.end===now && Number.isInteger(body.count))
        entry.count=driver.outside.at(-1).count
    }
    if(typeof body.ref==='string' && body.ref) {
      const row=driver.orders.find(o=>sameRef(o,body.ref))
      entry.ref=row?.ref||(action==='erase'?body.ref:undefined)
      if(row?.cod!=null && ['settle','edit','assign'].includes(action)) {
        entry.amount=row.cod
        entry.paymentKind='cod'
      }
    }
  }
  if(driver) Object.assign(entry,{driverId:driver.id,driverName:driver.name})
  ledger.audit.unshift(entry)
  if(ledger.audit.length>500)ledger.audit.length=500
}

export { quoteFare, parseKmTenths, officeRates, officePricing, DEFAULT_OUTSIDE_RATES }

export async function dispatch(body, admin, bucket, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.action !== 'string')
    fail(400, 'Thiếu thao tác điều phối.')
  if (admin==='team'){
    if (!Number.isSafeInteger(now) || now < 0) fail(500, 'Đồng hồ máy chủ không hợp lệ.')
    return dispatchTeam(body,bucket,now)
  }
  const isAdmin = admin === true
  const digest = isAdmin ? null : await codeDigest(body.code)
  const operation=(isAdmin?OFFICE_OPERATIONS:COURIER_OPERATIONS).has(body.action)
  if (isAdmin && !operation && !OWNER_OFFER.has(body.action) && !ADMIN_ACTIONS.has(body.action) && !COMMISSION_ACTIONS.has(body.action) && !TEAM_ADMIN.has(body.action))
    fail(400, 'Thao tác không hợp lệ.')
  if (!Number.isSafeInteger(now) || now < 0) fail(500, 'Đồng hồ máy chủ không hợp lệ.')

  // If two distinct drivers changed the same R2 object, retry with the new
  // snapshot. Authentication and the selected driver's version are checked
  // again each time, including after credential rotation or deactivation.
  for (let attempt = 0; attempt < 4; attempt++) {
    const ledger = await readLedger(bucket)
    expireOffers(ledger,now)
    const { drivers, managers, commissionVersion } = ledger
    let driver
    if (!isAdmin) {
      driver = pickBySecret(drivers, digest, body.login, denyDriver)
      if (!operation && !DRIVER_ACTIONS.has(body.action) && !COURIER_OFFER.has(body.action)) fail(403, 'Thao tác này chỉ dành cho điều phối viên.')
      if (body.action === 'me') return courierView(ledger,driver,now)
      if (body.action === 'myBook') {
        operationFields(body,false)
        if (body.id !== undefined && driver.id !== body.id) fail(403,'Bạn chỉ có thể xem sổ của mình.')
        return bookView(ledger,driver,now)
      }
      if (driver.id !== body.id) fail(403, 'Bạn chỉ có thể cập nhật trạng thái của mình.')
      if (!operation && ['fee', 'cod', 'pay', 'rate', 'rateBps', 'rateMode', 'collected', 'outside', 'trip', 'trips', 'share', 'manager', 'managerId',
           'managers', 'commissionVersion', 'flow', 'amount', 'settled', 'batch'].some(k => Object.hasOwn(body, k)))
        fail(403, 'Chỉ điều phối viên được nhập số tiền.')
    } else {
      if (body.action === 'list') return adminView(ledger, now)
      driver = drivers.find(d => d.id === body.id)
    }
    let issued, issuedTeam, auditDetails
    const by=isAdmin?'admin':'driver'
    if (operation) {
      operationFields(body,isAdmin)
      const vacant=isAdmin && (body.action==='shiftOpen' || (body.action==='shiftCancel' && (body.id==null || body.id==='')))
      auditDetails=vacant?vacantShiftOperation(ledger,body,now):changeOperation(ledger,driver,body,now,by)
    } else if ((isAdmin?OWNER_OFFER:COURIER_OFFER).has(body.action)) {
      auditDetails=updateOffer(ledger,body,now,null,isAdmin?null:driver)
    } else if (isAdmin && body.action === 'outsideDrop') {
      auditDetails=dropOutsideTrip(ledger,driver,body)
    } else if (isAdmin && TEAM_ADMIN.has(body.action)) {
      issuedTeam=await updateTeam(ledger,body,now)
    } else if (isAdmin && body.action === 'purge') {
      if (!driver) fail(404, 'Không tìm thấy tài xế.')
      purgeDriver(ledger, driver, body, now)
    } else if (isAdmin && COMMISSION_ACTIONS.has(body.action)) {
      if (body.commissionVersion !== commissionVersion) conflict()
      changeCommission(ledger, body, now)
      ledger.commissionVersion++
    } else {
      if ((PRICE_ACTIONS.has(body.action) || body.action==='collectDue') && body.commissionVersion !== undefined &&
          body.commissionVersion !== commissionVersion) conflict()
      issued = await mutate(drivers, driver, body, now, isAdmin ? 'admin' : 'driver', managers, officeRates(ledger), ledger.teams)
      if (PRICE_ACTIONS.has(body.action) || (body.action==='collectDue' && driver.outside.some(t=>t.collected===now))){
        ledger.commissionVersion++
        if(body.action!=='outsideCollect' && body.action!=='collectDue'){
          const ids=new Set(body.action==='outsideRate'?[body.trip]:body.trips)
          const refs=new Map(driver.outside.filter(t=>t.offerRef&&ids.has(t.id)).map(t=>[t.offerRef,t]))
          for(const o of ledger.offers)if(refs.has(o.ref)&&o.driverId===driver.id)
            Object.assign(o,feeFields(refs.get(o.ref)))
        }
      }
    }
    if (issued) driver=drivers.find(d=>d.id===issued.id)
    auditOperation(ledger,body,now,by,driver,null,auditDetails)
    const written = await saveLedger(bucket, ledger, now)
    if (!written) continue
    if (!isAdmin) return operation?bookView(ledger,driver,now):courierView(ledger,driver,now)
    const result = adminView(ledger, now)
    if (issued) result.issued = issued
    if (issuedTeam) result.issuedTeam = issuedTeam
    return result
  }
  conflict()
}
