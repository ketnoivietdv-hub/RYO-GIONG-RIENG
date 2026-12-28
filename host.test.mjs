/**
 * node --test host.test.mjs
 * Không mở cổng, không gọi dịch vụ thật.
 */
import assert from 'node:assert/strict'
import { test, before, after } from 'node:test'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdirSync, mkdtempSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { createHost, signSession, readSession, loginPage } from './host.mjs'
import { PLACEHOLDER_OFFICE, PLACEHOLDER_SHIPPER, hostOrigins, requireBridge, requireLoginKey } from './ryo-origins.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const demoDir = join(root, '.ryo-demo')
mkdirSync(demoDir, {recursive:true, mode:0o700})
const dataDir = mkdtempSync(join(demoDir, 'host-'))
const sites = Object.freeze({
  office: 'https://van-phong.example',
  driver: 'https://shipper.example'
})
const bridge = randomBytes(32).toString('hex')
const loginKey = 'khoa-chu-van-phong'
const net = globalThis.fetch
let calls = 0
let host

before(async () => {
  globalThis.fetch = async () => { calls++; throw Error('Không gọi mạng trong khi kiểm thử.') }
  host = await createHost({
    sites, bridge, loginKey, dataDirectory: dataDir,
    officeDir: join(root, 'van-phong'), driverDir: join(root, 'shipper')
  })
})
after(() => {
  globalThis.fetch = net
  rmSync(dataDir, {recursive:true, force:true})
  assert.equal(calls, 0)
})

function walk(dir, out=[]) {
  for (const name of readdirSync(dir)) {
    if (name === '.git' || name === 'node_modules' || name === '.ryo-demo' || name === '.ryo-data') continue
    const path = join(dir, name)
    const st = statSync(path)
    if (st.isDirectory()) {
      if (name === 'server' && dir.endsWith('dist')) continue
      walk(path, out)
    } else if (/\.(mjs|js|md|txt|json|html|cmd|example|css)$/.test(name) || name === '.env.host.example') {
      out.push(path)
    }
  }
  return out
}

function request(which, path, {method, headers={}, body, remoteAddress='127.0.0.1'}={}) {
  const origin = sites[which]
  const h = new Headers({Host: new URL(origin).host})
  for (const [k,v] of Object.entries(headers)) {
    if (v === null) h.delete(k)
    else h.set(k, v)
  }
  return host.handle(which, {headers: h, remoteAddress, method: method || (body ? 'POST' : 'GET'), path, body})
}

function cookieOf(response) {
  const raw = response.headers.get('set-cookie') || ''
  const m = /ryo_vp=([^;]+)/.exec(raw)
  return m ? 'ryo_vp='+m[1] : ''
}

async function login() {
  const response = await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {
      origin: sites.office,
      'content-type': 'application/x-www-form-urlencoded',
      'sec-fetch-site': 'same-origin'
    },
    body: Buffer.from('mat_khau='+encodeURIComponent(loginKey))
  })
  assert.equal(response.status, 302)
  const cookie = cookieOf(response)
  assert.ok(cookie)
  return cookie
}

test('Không còn hostname ChatGPT Sites trong mã nguồn', () => {
  const hits = []
  for (const file of walk(root)) {
    const text = readFileSync(file, 'utf8')
    const sitesHost = 'chat'+'gpt.site'
    const sitesUser = 'airy'+'sandpiper64'
    if (text.includes(sitesHost) || text.includes(sitesUser)) hits.push(file.slice(root.length+1))
  }
  assert.deepEqual(hits, [])
  for (const [file, needle] of [
    ['van-phong/worker/bridge.mjs', PLACEHOLDER_OFFICE],
    ['van-phong/worker/bridge.mjs', PLACEHOLDER_SHIPPER],
    ['shipper/worker/bridge.mjs', PLACEHOLDER_OFFICE],
    ['shipper/worker/webpush.mjs', PLACEHOLDER_SHIPPER+'/'],
    ['van-phong/dist/dispatch.js', PLACEHOLDER_SHIPPER+'/api/manage'],
    ['van-phong/dist/app.js', PLACEHOLDER_OFFICE+'/#fleet']
  ]) assert.ok(readFileSync(join(root, file), 'utf8').includes(needle), file)
})

test('Biến môi trường host từ chối HTTP trừ khi chủ cho phép LAN', () => {
  assert.equal(requireBridge(bridge), bridge)
  assert.equal(requireLoginKey(loginKey, bridge), loginKey)
  assert.equal(requireLoginKey('admin123', bridge), 'admin123')
  assert.throws(() => requireBridge('short'), /32/)
  assert.throws(() => requireLoginKey('admin12', bridge), /8/)
  assert.throws(() => requireLoginKey(bridge, bridge), /khác FLEET_BRIDGE/)
  assert.throws(() => hostOrigins({
    RYO_OFFICE_ORIGIN: 'https://van-phong.example',
    RYO_SHIPPER_ORIGIN: 'http://shipper.example'
  }), /HTTPS/)
  const lan = hostOrigins({
    RYO_OFFICE_ORIGIN: 'http://192.168.1.102:4310',
    RYO_SHIPPER_ORIGIN: 'http://192.168.1.102:4311',
    RYO_ALLOW_HTTP: '1'
  })
  assert.equal(lan.office, 'http://192.168.1.102:4310')
})

test('Phiên văn phòng ký HMAC, không tin header giả', () => {
  const token = signSession(bridge)
  assert.equal(readSession(bridge, 'ryo_vp='+token), 'office-owner')
  assert.equal(readSession(bridge+'x', 'ryo_vp='+token), null)
  assert.equal(readSession(bridge, 'ryo_vp='+token, Date.now()+ 13*60*60*1000), 'office-owner')
  assert.equal(readSession(bridge, 'ryo_vp='+token, Date.now()+ 31*24*60*60*1000), null)
  assert.match(loginPage('Sai'), /Tên đăng nhập/)
  assert.match(loginPage(), /autocomplete="on"/)
  assert.match(loginPage(), /minlength="8"/)
  assert.match(loginPage(), /name="password"/)
  assert.match(loginPage(), /value="admin"/)
})

test('Văn phòng bắt đăng nhập; shipper vẫn mở bằng mã', async () => {
  const gate = await request('office', '/')
  assert.equal(gate.status, 302)
  assert.equal(new URL(gate.headers.get('location')).pathname, '/dang-nhap')
  assert.equal((await request('office', '/api/dispatch', {
    method: 'POST',
    headers: {origin: sites.office, 'content-type': 'application/json', 'x-ryo-dispatch': '1', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from('{"action":"list"}')
  })).status, 401)
  const form = await request('office', '/dang-nhap')
  assert.equal(form.status, 200)
  assert.match(await form.text(), /Tên đăng nhập/)
  for (const headers of [
    {'sec-fetch-site':'cross-site','sec-fetch-mode':'navigate','accept':'text/html'},
    {origin:'null','sec-fetch-site':'cross-site','accept':'text/html'},
    {origin:'https://chat.zalo.me','sec-fetch-site':'cross-site','accept':'text/html'}
  ]) {
    const opened = await request('office', '/dang-nhap', {headers})
    assert.equal(opened.status, 200)
    assert.match(await opened.text(), /Tên đăng nhập/)
    assert.equal(opened.headers.get('content-type'), 'text/html; charset=utf-8')
  }
  const formBody = Buffer.from('mat_khau='+encodeURIComponent(loginKey))
  const formType = {'content-type': 'application/x-www-form-urlencoded'}
  for (const headers of [
    formType,
    {...formType, origin: sites.office+'/'},
    {...formType, origin: sites.office, 'sec-fetch-site': 'none'},
    {...formType, origin: sites.office, 'sec-fetch-site': 'cross-site'},
    {...formType, origin: 'null', 'sec-fetch-site': 'cross-site'}
  ]) {
    const posted = await request('office', '/dang-nhap', {method: 'POST', headers, body: formBody})
    assert.equal(posted.status, 302, JSON.stringify(headers))
    assert.equal(new URL(posted.headers.get('location')).hash, '#fleet')
    assert.match(posted.headers.get('set-cookie') || '', /SameSite=Lax/)
    assert.match(posted.headers.get('set-cookie') || '', /Max-Age=2592000/)
  }
  assert.equal((await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {origin: 'https://chat.zalo.me', 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'cross-site'},
    body: formBody
  })).status, 403)
  const wrong = await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {origin: sites.office, 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from('mat_khau=sai-mat-khau-123')
  })
  assert.equal(wrong.status, 401)
  assert.match(await wrong.text(), /Mật khẩu chưa đúng/)
  const blank = await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {origin: sites.office, 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from('ten_dang_nhap=admin')
  })
  assert.equal(blank.status, 401)
  assert.match(await blank.text(), /Nhập mật khẩu văn phòng/)
  const alias = await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {origin: sites.office, 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from('ten_dang_nhap=admin&password='+encodeURIComponent(loginKey))
  })
  assert.equal(alias.status, 302)
  const named = await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {origin: sites.office, 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from('ten_dang_nhap=admin&mat_khau='+encodeURIComponent(loginKey))
  })
  assert.equal(named.status, 302)
  assert.equal((await request('office', '/dang-nhap', {
    method: 'POST',
    headers: {origin: sites.office, 'content-type': 'application/x-www-form-urlencoded', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from('ten_dang_nhap=shipper1&mat_khau='+encodeURIComponent(loginKey))
  })).status, 302)
  const cookie = await login()
  const reopen = await request('office', '/dang-nhap', {
    headers: {cookie, accept: 'text/html', origin: 'null', 'sec-fetch-site': 'cross-site'}
  })
  assert.equal(reopen.status, 302)
  assert.equal(new URL(reopen.headers.get('location')).hash, '#fleet')
  assert.match(reopen.headers.get('set-cookie') || '', /ryo_vp=/)
  assert.match(reopen.headers.get('set-cookie') || '', /SameSite=Lax/)
  const home = await request('office', '/', {headers: {cookie, accept: 'text/html'}})
  assert.equal(home.status, 200)
  const html = await home.text()
  assert.doesNotMatch(html, /chatgpt\.site|Bản thử trên máy này/)
  assert.ok(!html.includes('airy'+'sandpiper64'))
  const fleet = await request('office', '/api/dispatch', {
    method: 'POST',
    headers: {
      cookie, origin: sites.office, 'content-type': 'application/json',
      'x-ryo-dispatch': '1', 'sec-fetch-site': 'same-origin',
      'oai-authenticated-user-id': 'spoof'
    },
    body: Buffer.from('{"action":"list"}')
  })
  assert.equal(fleet.status, 200)
  const data = await fleet.json()
  assert.equal(data.groupUrl, sites.driver+'/')
  assert.deepEqual(data.drivers, [])
  const shipper = await request('driver', '/')
  assert.equal(shipper.status, 200)
  assert.match(await shipper.text(), /Ryo|shipper|Giồng/i)
  assert.equal((await request('driver', '/quan-ly')).status, 200)
  assert.equal((await request('office', '/', {headers: {host: 'evil.example'}})).status, 403)
})

test('Cùng FLEET_BRIDGE và kho tệp sau lần nạp lại, không dùng R2 Sites', async () => {
  const cookie = await login()
  const send = body => request('office', '/api/dispatch', {
    method: 'POST',
    headers: {
      cookie, origin: sites.office, 'content-type': 'application/json',
      'x-ryo-dispatch': '1', 'sec-fetch-site': 'same-origin'
    },
    body: Buffer.from(JSON.stringify(body))
  })
  const created = await send({action:'add', name:'Shipper host'})
  assert.equal(created.status, 200)
  const {issued:{id, code}} = await created.json()
  host = await createHost({
    sites, bridge, loginKey, dataDirectory: dataDir,
    officeDir: join(root, 'van-phong'), driverDir: join(root, 'shipper')
  })
  const again = await send({action:'list'})
  assert.equal(again.status, 200)
  const listed = await again.json()
  assert.equal(listed.drivers[0].id, id)
  const me = await request('driver', '/api/shipper', {
    method: 'POST',
    headers: {origin: sites.driver, 'content-type': 'application/json', 'x-ryo-dispatch': '1', 'sec-fetch-site': 'same-origin'},
    body: Buffer.from(JSON.stringify({action:'me', code}))
  })
  assert.equal(me.status, 200)
  assert.ok(readdirSync(join(dataDir, 'shipper')).length > 0)
  assert.ok(readdirSync(join(dataDir, 'van-phong')).length >= 0)
})
