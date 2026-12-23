/**
 * Bản thử Ryo: số liệu mẫu, không đồng bộ hệ thống thật.
 * Gắn HOST (mặc định 0.0.0.0) để máy chủ lưu trữ mở được; RYO_HOST là địa chỉ ghi trên banner.
 */
import { createServer } from 'node:http'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync, cpSync, chmodSync, readdirSync, lstatSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { dirname, resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { getIdentity, requireIdentity } from './cursor/identity.js'

const here = dirname(fileURLToPath(import.meta.url))
const ports = { office:4310, driver:4311 }
function bracketHost(host) {
  return host.includes(':') && !host.startsWith('[') ? `[${host}]` : host
}
function advertisedHost() {
  return bracketHost(process.env.RYO_HOST || '127.0.0.1')
}
export const origins = Object.freeze({
  office:`http://${advertisedHost()}:${ports.office}`,
  driver:`http://${advertisedHost()}:${ports.driver}`
})
const maxBody = 18 * 1024 * 1024
const reject = (status,message) => Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}})
const deny = () => reject(403,'Chỉ dùng bản thử trên máy này.')

function mappedAddress(addr) {
  if (!addr) return ''
  if (addr.startsWith('::ffff:')) return addr.slice(7)
  if (addr==='::1') return '127.0.0.1'
  return addr
}
function loopback(addr) {
  const ip = mappedAddress(addr)
  return ip==='127.0.0.1' || ip.startsWith('127.')
}
function privateLan(addr) {
  const ip = mappedAddress(addr)
  if (loopback(ip)) return true
  const m = ip.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/)
  if (m) {
    const a=+m[1], b=+m[2]
    return a===10 || (a===172 && b>=16 && b<=31) || (a===192 && b===168)
  }
  const v6 = ip.toLowerCase()
  return v6.startsWith('fc') || v6.startsWith('fd') || v6.startsWith('fe80:')
}
function allowedRemote(addr, hosted=false) {
  if (loopback(addr) || privateLan(addr)) return true
  return hosted
}
function hostAllowed(host, which, remoteAddress, sites) {
  if (!host) return false
  const originHost = new URL(sites[which]).host
  if (host===originHost) return true
  if (!privateLan(remoteAddress) && !loopback(remoteAddress)) return false
  let hostname=host
  const colon = host.lastIndexOf(':')
  if (colon!==-1 && !host.endsWith(']')) hostname=host.slice(0,colon)
  return privateLan(hostname) || loopback(hostname)
}
function acceptedOrigins(which, host, sites) {
  const allowed = new Set([sites[which]])
  if (host) {
    try { allowed.add(new URL('http://'+host).origin) } catch {}
    try { allowed.add(new URL('https://'+host).origin) } catch {}
  }
  return allowed
}
function headerOrigin(value) {
  if (typeof value!=='string' || !value || value==='null') return null
  try { return new URL(value).origin } catch { return null }
}
function requestOrigin(incoming, which, sites, hosted) {
  const from = incoming.get('origin')
  if (from && from!=='null') {
    try {
      const origin = new URL(from).origin
      const other = sites[which==='office'?'driver':'office']
      if (acceptedOrigins(which, incoming.get('host'), sites).has(origin)) return origin
      if (hosted && origin===other) return origin
    } catch {}
    if (!hosted) return null
  }
  const host = incoming.get('host')
  if (hosted && host) {
    const proto = (incoming.get('x-forwarded-proto')||'http').split(',')[0].trim() || 'http'
    try { return new URL(proto+'://'+host).origin } catch {}
  }
  return sites[which]
}
function stripShipperPath(path) {
  const url = new URL(path, 'http://127.0.0.1')
  if (url.pathname==='/shipper' || url.pathname==='/shipper/') return '/'+url.search+url.hash
  if (url.pathname.startsWith('/shipper/')) return url.pathname.slice('/shipper'.length)+url.search+url.hash
  return path
}
function pickApp(path) {
  const pathname = new URL(path, 'http://127.0.0.1').pathname
  if (pathname==='/shipper' || pathname.startsWith('/shipper/')) return 'driver'
  if (pathname==='/quan-ly' || pathname.startsWith('/quan-ly/')) return 'driver'
  if (pathname==='/api/shipper' || pathname==='/api/team' || pathname==='/api/alerts' || pathname==='/api/manage') return 'driver'
  if (pathname==='/robots.txt') return 'driver'
  if (/^\/(driver|manager|alerts|sw)\.(js|css|html)$/.test(pathname)) return 'driver'
  if (pathname==='/manifest.webmanifest' || pathname==='/driver-icon.svg' || /^\/icon-\d+\.png$/.test(pathname)) return 'driver'
  return 'office'
}
function isHosted() {
  return Boolean(process.env.VERCEL) || (process.env.PORT!==undefined && process.env.PORT!=='')
}
function canMkdir(dir) {
  try {
    mkdirSync(dir,{recursive:true,mode:0o700})
    return true
  } catch {
    return false
  }
}
function makeWritable(dir) {
  const st = lstatSync(dir)
  if (st.isSymbolicLink()) return
  chmodSync(dir, st.isDirectory() ? 0o700 : 0o600)
  if (st.isDirectory()) for (const name of readdirSync(dir)) makeWritable(join(dir, name))
}
function demoDataDir() {
  const local = join(here,'.ryo-demo')
  if (canMkdir(local)) return local
  const tmp = join(tmpdir(),'ryo-giong-rieng-demo')
  mkdirSync(tmp,{recursive:true,mode:0o700})
  return tmp
}
function ensureBuilt() {
  const inTree = {officeDir:join(here,'van-phong'), driverDir:join(here,'shipper')}
  const bundles = dirs => [join(dirs.officeDir,'dist/server/index.js'), join(dirs.driverDir,'dist/server/index.js')]
  if (bundles(inTree).every(existsSync)) return inTree
  const canBuildHere = canMkdir(join(inTree.officeDir,'dist/server')) && canMkdir(join(inTree.driverDir,'dist/server'))
  if (canBuildHere) {
    const localBuild = spawnSync(process.execPath, [join(here,'build.mjs')], {cwd:here, stdio:'inherit'})
    if (localBuild.status===0 && bundles(inTree).every(existsSync)) return inTree
  }
  const work = join(tmpdir(),'ryo-giong-rieng-src')
  mkdirSync(work,{recursive:true,mode:0o700})
  cpSync(here, work, {recursive:true, force:true, filter(src) {
    const rel = src.slice(here.length).replaceAll('\\','/')
    return rel!=='/.git' && !rel.startsWith('/.git/')
      && rel!=='/node_modules' && !rel.startsWith('/node_modules/')
      && rel!=='/.ryo-demo' && !rel.startsWith('/.ryo-demo/')
  }})
  makeWritable(work)
  const rebuilt = spawnSync(process.execPath, [join(work,'build.mjs')], {cwd:work, stdio:'inherit'})
  const dirs = {officeDir:join(work,'van-phong'), driverDir:join(work,'shipper')}
  if (rebuilt.status || !bundles(dirs).every(existsSync)) throw Error('Thiếu bản dựng. Chạy node build.mjs trước.')
  return dirs
}

// Chỉ mô phỏng các thao tác lưu trữ cần thiết cho hai Worker. Mỗi khóa có
// một tệp riêng. Từ lúc kiểm tra ETag đến khi đổi tên không có điểm await,
// nên hai yêu cầu trong cùng tiến trình không thể cùng ghi một phiên bản.
export function localBucket(directory) {
  try {
    mkdirSync(directory,{recursive:true,mode:0o700})
  } catch (e) {
    if (!['EACCES','EROFS','EPERM'].includes(e.code)) throw e
    directory = join(tmpdir(),'ryo-giong-rieng-demo',createHash('sha256').update(String(directory)).digest('hex').slice(0,12))
    mkdirSync(directory,{recursive:true,mode:0o700})
  }
  function filename(key) {
    return join(directory,createHash('sha256').update(key).digest('hex')+'.json')
  }
  function read(key) {
    try {
      const record=JSON.parse(readFileSync(filename(key),'utf8'))
      if (!record.etag || typeof record.value !== 'string') throw Error('Bản lưu bị lỗi.')
      return record
    } catch (e) {
      if (e.code==='ENOENT') return null
      throw e
    }
  }
  return {
    async get(key) {
      const file = read(key)
      if (!file) return null
      const bytes = Buffer.from(file.value,'base64')
      return {
        etag:file.etag, httpEtag:'"'+file.etag+'"', size:bytes.length,
        body:new Blob([bytes]).stream(),
        text:async()=>bytes.toString('utf8'),
        json:async()=>JSON.parse(bytes.toString('utf8')),
        arrayBuffer:async()=>Uint8Array.from(bytes).buffer
      }
    },
    async put(key,value,{onlyIf}={}) {
      const bytes=typeof value==='string'?Buffer.from(value):Buffer.from(await new Response(value).arrayBuffer())
      const previous=read(key)
      const condition=onlyIf instanceof Headers ? onlyIf : new Headers()
      const match = condition.get('if-match') ?? onlyIf?.etagMatches
      const none = condition.get('if-none-match') ?? onlyIf?.etagDoesNotMatch
      const matches = target=>previous && (target==='*' || target===previous.etag || target==='"'+previous.etag+'"')
      if ((match && !matches(match)) || (none && matches(none))) return null
      const etag=randomUUID()
      const dest=filename(key), temp=dest+'.'+etag+'.tmp'
      try {
        writeFileSync(temp,JSON.stringify({etag,value:bytes.toString('base64')}),{mode:0o600,flag:'wx',flush:true})
        renameSync(temp,dest)
      } catch(e) {
        try { unlinkSync(temp) } catch {}
        throw e
      }
      return {etag,httpEtag:'"'+etag+'"'}
    },
    async delete(key) {
      try { unlinkSync(filename(key)) } catch (e) { if (e.code!=='ENOENT') throw e }
    }
  }
}

function banner(which, sites, singlePort=false) {
  const driver = which==='driver'
  const target = driver
    ? (singlePort ? '/#fleet' : sites.office+'/#fleet')
    : (singlePort ? '/shipper/' : sites.driver+'/')
  return `<style>
    #ryo-local-demo{display:flex;align-items:center;gap:4px 18px;flex-wrap:wrap;justify-content:center;
      color:#573b09;background:#fff1c6;padding:9px 14px;font:500 14px/1.6 system-ui,sans-serif;text-align:center}
    #ryo-local-demo a{font-weight:650;text-decoration:underline;color:#075c51;min-height:0}
    ${driver?'':'@media(min-width:991px){#ryo-local-demo{margin-left:var(--nav)}}'}
  </style><div id="ryo-local-demo" role="note">
    <span><strong>Bản thử trên máy này</strong> · Chỉ dùng số liệu mẫu. Không đồng bộ với hệ thống thật.</span>
    <a href="${target}" target="_blank" rel="noopener noreferrer">${driver?'Mở văn phòng thử':'Mở trang shipper thử'} ↗</a>
  </div>`
}

// Phạm vi riêng cho fetch của từng Worker. Không thay đổi fetch của Node.
// Không dùng địa chỉ thật làm đích dự phòng khi có lỗi.
async function localModule(filename,which,forward,sites,{singlePort=false,demo=true}={}) {
  let code = readFileSync(filename,'utf8')
  const portal = singlePort ? sites.office : sites.driver
  for (const [label,replacement] of [['office',sites.office],['portal',portal]]) {
    const declaration=code.match(new RegExp('^const '+label+'\\s*=\\s*["\\x27](https://[^"\\x27]+)["\\x27]','m'))
    if (!declaration) throw Error('Không nhận ra cấu hình địa chỉ của '+which+'. Hãy kiểm tra bản dựng.')
    code=code.replaceAll(declaration[1],replacement)
  }
  const intro = `
    let ryoLocalForward
    const fetch = (...args)=>ryoLocalForward(...args)
    const globalThis=Object.freeze({fetch}), self=globalThis
    export function setupRuntime(forward) {
      ryoLocalForward=forward
    }
    export function setupDemo(forward,notice) {
      setupRuntime(forward)
      files['index.html']=files['index.html'].replace('<body>','<body>'+notice)
        .replace(/href="tel:[^"]+"/g,'href="/local-only"')
      if(files['manager.html'])files['manager.html']=files['manager.html'].replace('<body>','<body>'+notice)
      if(files['teams.js'])files['teams.js']=files['teams.js'].replace("root.protocol!=='https:'","root.origin!=='${portal}'")
      for (const name of ['daily.js','push.js']) {
        if (!files[name]) continue
        for (const destination of ['https://tenant.ryo.com.vn/home/dashboard','https://chatgpt.com/','https://chat.zalo.me/','https://business.facebook.com/','https://www.facebook.com/']) {
          files[name]=files[name].replaceAll(destination,'/local-only')
        }
      }
      if (files['workspace.js']) {
        files['workspace.js']=files['workspace.js']
          .replaceAll('Đồng bộ hai máy','Bản lưu thử trên máy')
          .replaceAll('Đồng bộ theo tài khoản','Thử lưu và phục hồi')
          .replaceAll('Chuyển bài viết, lịch, ảnh, hồ sơ, danh sách kênh và báo cáo giữa các thiết bị dùng cùng tài khoản ChatGPT.','Bản thử lưu trong thư mục .ryo-demo trên máy này. Không cần đăng nhập ChatGPT.')
          .replaceAll('Lưu lên tài khoản','Lưu bản thử')
          .replaceAll('lên tài khoản','trên máy này')
          .replaceAll('trên tài khoản','trong thư mục thử')
          .replaceAll('trên máy còn lại','trên cùng máy')
          .replaceAll('Trên máy còn lại','Trên cùng máy')
      }
      if (files['dispatch.js']) {
        files['dispatch.js']=files['dispatch.js']
          .replace("url.protocol==='https:'","url.origin==='${portal}'")
          .replaceAll('Sao chép link nhóm','Sao chép link thử')
          .replaceAll('Lời nhắn Zalo','Xem lời mời mẫu')
      }
    }
  `
  const uri='data:text/javascript;base64,'+Buffer.from(intro+'\n'+code).toString('base64')+'#'+randomUUID()
  let mod
  try { mod=await import(uri) }
  catch { throw Error('Không đọc được mô-đun '+which+'. Hãy dùng Node.js 22 trở lên và kiểm tra bản dựng.') }
  if (demo) mod.setupDemo(forward,banner(which,sites,singlePort))
  else mod.setupRuntime(forward)
  return mod.default
}

export async function createDemo({
  officeDir=join(here,'van-phong'), driverDir=join(here,'shipper'), dataDir=demoDataDir(),
  sites=origins, hosted=false, singlePort=false, demo=true, strictHost=false,
  bridge=randomBytes(32).toString('hex'), apps=['office','driver'],
  identifyOffice, beforeOffice, denyMessage='Chỉ dùng bản thử trên máy này.'
}={}) {
  if (typeof bridge!=='string' || bridge.length<32) throw Error('FLEET_BRIDGE cần ít nhất 32 ký tự.')
  const loadOffice=apps.includes('office')
  const loadDriver=apps.includes('driver')
  const driverEnv={BUCKET:localBucket(join(dataDir,'shipper')),FLEET_BRIDGE:bridge}
  const officeEnv={BUCKET:localBucket(join(dataDir,'van-phong')),FLEET_BRIDGE:bridge}
  const bundle=folder=>join(folder,'dist','server','index.js')
  const blocked=async()=>{throw Error('Bản thử không gửi yêu cầu ra mạng.')}
  const realFetch=(...args)=>globalThis.fetch(...args)
  const driverHref = singlePort ? sites.office : sites.driver
  const moduleOpts={singlePort,demo}
  const driver=loadDriver?await localModule(bundle(driverDir),'driver',demo?blocked:realFetch,sites,moduleOpts):null
  const officeForward=async (url,init)=>{
    const target = typeof url==='string' ? url : url?.url
    let path=''
    try { path=new URL(target, sites.office).pathname } catch {}
    const toManage=init?.method==='POST' && (target===driverHref+'/api/manage' || path==='/api/manage' || path==='/shipper/api/manage')
    if (toManage && driver) return driver.fetch(new Request(url,init),driverEnv)
    if (demo) return blocked()
    return realFetch(url,init)
  }
  const office=loadOffice?await localModule(bundle(officeDir),'office',officeForward,sites,moduleOpts):null
  const forbid=()=>reject(403,denyMessage)

  // Chỉ thêm danh tính sau khi kiểm tra địa chỉ máy gửi, Host, Origin và cách gọi API.
  return async function handle(which,{remoteAddress,method='GET',path='/',headers,body}) {
    if (!Object.hasOwn(sites,which) || (which==='office'&&!office) || (which==='driver'&&!driver) || !allowedRemote(remoteAddress, hosted)) return forbid()
    const incoming=new Headers(headers)
    const host=incoming.get('host')
    const checkHost=strictHost || !hosted
    if (!host || (checkHost && !hostAllowed(host,which,remoteAddress,sites)) || !/^\/(?![\/\\])/.test(path) || /[\x00-\x20\\#]/.test(path)) return forbid()
    const origin=requestOrigin(incoming,which,sites,hosted)
    if (!origin) return forbid()
    let url
    try { url=new URL(path,origin) } catch { return forbid() }
    if (url.origin!==origin || !['GET','HEAD','POST','PUT'].includes(method)) return forbid()
    const site=incoming.get('sec-fetch-site')
    const from=headerOrigin(incoming.get('origin'))
    const api=url.pathname.startsWith('/api/') || url.pathname==='/files.json'
    const write=method==='POST'||method==='PUT'
    const loginForm=write && (url.pathname==='/dang-nhap' || url.pathname==='/dang-xuat')
    // GET/HEAD document (Cốc Cốc mở từ Zalo/chat: sec-fetch-site=cross-site) được xem trang.
    // Form POST /dang-nhap: Cốc Cốc có thể thiếu Origin hoặc Sec-Fetch-Site; Host đã khớp.
    // CSRF Origin + Fetch Site vẫn chặn API và POST khác.
    if (write || api) {
      if (loginForm) {
        if (from && from!==origin) return forbid()
      } else if ((from!==null && from!==origin) || (write && from!==origin) ||
          site==='cross-site' || (api && site!==null && site!=='same-origin') ||
          (hosted && write && site!=='same-origin')) return forbid()
    }
    if (url.pathname==='/api/manage' || (write && !api && url.pathname!=='/dang-nhap' && url.pathname!=='/dang-xuat')) return forbid()
    if (url.pathname==='/api/office' && incoming.get('x-ryo-sync')!=='1') return forbid()
    if (url.pathname==='/local-only') return new Response('Liên kết ngoài đã tắt trong bản chạy thử. Hãy quay lại trang trước.',{headers:{'Content-Type':'text/plain; charset=utf-8'}})
    if (body?.length>maxBody) return reject(413,'Dữ liệu quá lớn.')
    if (which==='office' && beforeOffice) {
      const early=await beforeOffice({path:url.pathname,method,incoming,url,origin,body})
      if (early instanceof Response) return early
    }
    const clean=new Headers()
    for (const key of ['content-type','x-ryo-dispatch','x-ryo-sync','x-ryo-share','origin','sec-fetch-site']) {
      if (incoming.has(key)) clean.set(key,incoming.get(key))
    }
    if (which==='office') {
      if (identifyOffice) {
        const id=await identifyOffice(incoming,{url,method,api})
        if (id instanceof Response) return id
        if (id) clean.set('oai-authenticated-user-id', id)
      } else if (hosted) {
        const identity = await getIdentity(incoming)
        if (identity.verified) clean.set('oai-authenticated-user-id', identity.sub)
        else if (api) {
          const required = await requireIdentity(incoming)
          if (required instanceof Response) {
            const headers=new Headers(required.headers)
            headers.set('Cache-Control','private, no-store')
            return new Response(required.body,{status:required.status,headers})
          }
          clean.set('oai-authenticated-user-id', required.sub)
        }
      } else {
        clean.set('oai-authenticated-user-id','demo-on-this-machine')
      }
    }
    const request=new Request(url,{method,headers:clean,body:write?body:undefined})
    const result=which==='office'?await office.fetch(request,officeEnv):await driver.fetch(request,driverEnv)
    const out=new Headers(result.headers)
    out.set('X-Frame-Options','DENY')
    out.set('Cross-Origin-Resource-Policy','same-origin')
    out.set('Referrer-Policy','no-referrer')
    out.set('X-Content-Type-Options','nosniff')
    if (out.has('location')) {
      const redirect=new URL(out.get('location'),url)
      const allowed=new Set([...Object.values(sites).map(s=>new URL(s).origin), origin])
      if (!allowed.has(redirect.origin)) return forbid()
    }
    if (out.get('content-type')?.startsWith('text/html')) {
      const connect = singlePort ? "'self'" : "'self' "+driverHref
      out.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src "+connect+"; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    }
    return new Response(result.body,{headers:out,status:result.status})
  }
}

export function httpHandler(which,handle,{hosted=false,singlePort=false}={}) {
  return async (req,res)=>{
    try {
      const h=req.headersDistinct || {
        host:req.headers?.host ? [req.headers.host] : [],
        origin:req.headers?.origin ? [req.headers.origin] : [],
        'sec-fetch-site':req.headers?.['sec-fetch-site'] ? [req.headers['sec-fetch-site']] : []
      }
      const same=(list)=>!list || list.length<=1 || list.every(v=>v===list[0])
      if (h.host?.length!==1 || !same(h.origin) || !same(h['sec-fetch-site'])) {
        res.writeHead(403).end()
        return
      }
      let size=0
      const chunks=[]
      for await (const chunk of req) {
        size+=chunk.length
        if (size>maxBody) { res.writeHead(413,{Connection:'close'}).end(); return }
        chunks.push(chunk)
      }
      let path=req.url
      let app=which
      if (singlePort) {
        app=pickApp(path)
        if (app==='driver') path=stripShipperPath(path)
      }
      const result=await handle(app,{remoteAddress:req.socket.remoteAddress,path,method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined})
      const bytes=Buffer.from(await result.arrayBuffer())
      res.writeHead(result.status,Object.fromEntries(result.headers.entries()))
      res.end(req.method==='HEAD'?undefined:bytes)
    } catch {
      res.writeHead(500,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
      res.end(JSON.stringify({error:'Lỗi bản thử. Kiểm tra quyền ghi thư mục .ryo-demo.'}))
    }
  }
}

let runtime
async function getRuntime() {
  if (runtime) return runtime
  if (Number(process.versions.node.split('.')[0])<22) throw Error('Cần Node.js 22 trở lên.')
  const hosted = isHosted()
  const {officeDir, driverDir} = ensureBuilt()
  const officePort = hosted ? Number(process.env.PORT || 3000) : ports.office
  if (!Number.isInteger(officePort) || officePort<=0 || officePort>65535) throw Error('Cổng PORT không hợp lệ.')
  const host = advertisedHost()
  const sites = hosted
    ? Object.freeze({office:`http://${host}:${officePort}`, driver:`http://${host}:${officePort}`})
    : origins
  const handle = await createDemo({
    sites, hosted, singlePort:hosted, officeDir, driverDir, dataDir:demoDataDir()
  })
  runtime = {handle, hosted, sites, officePort, bindHost:process.env.HOST || '0.0.0.0'}
  return runtime
}

export default async function handler(req, res) {
  const {handle, hosted} = await getRuntime()
  return httpHandler('office', handle, {hosted, singlePort:true})(req, res)
}

export async function start() {
  const {handle, hosted, sites, officePort, bindHost} = await getRuntime()
  const servers=[]
  try {
    if (hosted) {
      const server=createServer({requestTimeout:30000,headersTimeout:10000},httpHandler('office',handle,{hosted,singlePort:true}))
      await new Promise((ok,fail)=>{server.once('error',fail);server.listen(officePort,bindHost,ok)})
      servers.push(server)
    } else {
      for (const [which,port] of Object.entries(ports)) {
        const server=createServer({requestTimeout:30000,headersTimeout:10000},httpHandler(which,handle,{hosted}))
        await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,bindHost,ok)})
        servers.push(server)
      }
    }
  } catch (e) {
    for (const server of servers) server.close()
    if (process.env.VERCEL) return
    throw Error(e.code==='EADDRINUSE'?'Cổng đang bận. Hãy đóng phiên chạy thử cũ và thử lại.':'Không thể mở cổng thử.')
  }
  console.log('\nRYO GIỒNG RIỀNG · BẢN THỬ')
  if (hosted) {
    console.log('Mở văn phòng tại '+sites.office+'/')
    console.log('Mở trang shipper tại '+sites.office+'/shipper/')
    console.log('Mở trang quản lý nhóm tại '+sites.office+'/quan-ly')
  } else {
    console.log('Mở văn phòng tại '+sites.office+'/')
    console.log('Mở trang shipper tại '+sites.driver+'/')
    console.log('Mở trang quản lý nhóm tại '+sites.driver+'/quan-ly')
  }
  console.log('Gắn '+bindHost+'. Chỉ nhập thông tin mẫu. Dữ liệu nằm trên trình duyệt và trong .ryo-demo.')
  console.log('Không đồng bộ với hệ thống thật. Nhấn Ctrl+C để dừng.\n')
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  start().catch(e=>{
    console.error(e.code==='ENOENT'?'Thiếu bản dựng. Kiểm tra van-phong/dist/server/index.js và shipper/dist/server/index.js.':e.message)
    process.exitCode=1
  })
}
