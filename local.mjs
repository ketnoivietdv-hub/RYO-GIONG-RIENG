/**
 * Chạy thử Ryo trên đúng một máy, không cần gói bổ sung.
 * Không dùng chế độ này để phục vụ qua mạng hay lưu dữ liệu thật.
 */
import { createServer } from 'node:http'
import { randomBytes, createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs'
import { dirname, resolve, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ip = '127.0.0.1'
const ports = { office:4310, driver:4311 }
export const origins = Object.freeze({office:'http://127.0.0.1:4310', driver:'http://127.0.0.1:4311'})
const maxBody = 18 * 1024 * 1024
const reject = (status,message) => Response.json({error:message},{status,headers:{'Cache-Control':'no-store'}})
const deny = () => reject(403,'Chỉ dùng bản thử trên máy này.')

// Chỉ mô phỏng các thao tác lưu trữ cần thiết cho hai Worker. Mỗi khóa có
// một tệp riêng. Từ lúc kiểm tra ETag đến khi đổi tên không có điểm await,
// nên hai yêu cầu trong cùng tiến trình không thể cùng ghi một phiên bản.
export function localBucket(directory) {
  mkdirSync(directory,{recursive:true,mode:0o700})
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

function banner(which) {
  const driver = which==='driver'
  const target = driver ? origins.office+'/#fleet' : origins.driver+'/'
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
async function localModule(filename,which,forward) {
  let code = readFileSync(filename,'utf8')
  for (const [label,replacement] of [['office',origins.office],['portal',origins.driver]]) {
    const declaration=code.match(new RegExp('^const '+label+'\\s*=\\s*["\\x27](https://[^"\\x27]+)["\\x27]','m'))
    if (!declaration) throw Error('Không nhận ra cấu hình địa chỉ của '+which+'. Hãy kiểm tra bản dựng.')
    code=code.replaceAll(declaration[1],replacement)
  }
  const intro = `
    let ryoLocalForward
    const fetch = (...args)=>ryoLocalForward(...args)
    const globalThis=Object.freeze({fetch}), self=globalThis
    export function setupDemo(forward,notice) {
      ryoLocalForward=forward
      files['index.html']=files['index.html'].replace('<body>','<body>'+notice)
        .replace(/href="tel:[^"]+"/g,'href="/local-only"')
      if(files['manager.html'])files['manager.html']=files['manager.html'].replace('<body>','<body>'+notice)
      if(files['teams.js'])files['teams.js']=files['teams.js'].replace("root.protocol!=='https:'","root.origin!=='${origins.driver}'")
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
          .replace("url.protocol==='https:'","url.origin==='${origins.driver}'")
          .replaceAll('Sao chép link nhóm','Sao chép link thử')
          .replaceAll('Lời nhắn Zalo','Xem lời mời mẫu')
      }
    }
  `
  const uri='data:text/javascript;base64,'+Buffer.from(intro+'\n'+code).toString('base64')+'#'+randomUUID()
  let mod
  try { mod=await import(uri) }
  catch { throw Error('Không đọc được mô-đun '+which+'. Hãy dùng Node.js 22 trở lên và kiểm tra bản dựng.') }
  mod.setupDemo(forward,banner(which))
  return mod.default
}

export async function createDemo({
  officeDir=join(here,'van-phong'), driverDir=join(here,'shipper'), dataDir=join(here,'.ryo-demo')
}={}) {
  const bridge=randomBytes(32).toString('hex')
  const driverEnv={BUCKET:localBucket(join(dataDir,'shipper')),FLEET_BRIDGE:bridge}
  const officeEnv={BUCKET:localBucket(join(dataDir,'van-phong')),FLEET_BRIDGE:bridge}
  const bundle=folder=>join(folder,'dist','server','index.js')
  const blocked=async()=>{throw Error('Bản thử không gửi yêu cầu ra mạng.')}
  const driver=await localModule(bundle(driverDir),'driver',blocked)
  const office=await localModule(bundle(officeDir),'office',async (url,init)=>{
    if (url!==origins.driver+'/api/manage' || init?.method!=='POST') return blocked()
    return driver.fetch(new Request(url,init),driverEnv)
  })

  // Các cổng có danh tính tách biệt. Chỉ thêm danh tính thử sau khi kiểm tra
  // địa chỉ máy gửi, Host, Origin và cách gọi API. Bỏ qua mọi tiêu đề định danh.
  return async function handle(which,{remoteAddress,method='GET',path='/',headers,body}) {
    const origin=origins[which]
    if (!Object.hasOwn(origins,which) || remoteAddress!==ip) return deny()
    const incoming=new Headers(headers)
    if (incoming.get('host')!==new URL(origin).host || !/^\/(?![\/\\])/.test(path) || /[\x00-\x20\\#]/.test(path)) return deny()
    let url
    try { url=new URL(path,origin) } catch { return deny() }
    if (url.origin!==origin || !['GET','HEAD','POST','PUT'].includes(method)) return deny()
    const site=incoming.get('sec-fetch-site')
    const from=incoming.get('origin')
    const api=url.pathname.startsWith('/api/') || url.pathname==='/files.json'
    const write=method==='POST'||method==='PUT'
    if ((from!==null && from!==origin) || (write && from!==origin) ||
        site==='cross-site' || (api && site!==null && site!=='same-origin')) return deny()
    if (url.pathname==='/api/manage' || (write && !api)) return deny()
    if (url.pathname==='/api/office' && incoming.get('x-ryo-sync')!=='1') return deny()
    if (url.pathname==='/local-only') return new Response('Liên kết ngoài đã tắt trong bản chạy thử. Hãy quay lại trang trước.',{headers:{'Content-Type':'text/plain; charset=utf-8'}})
    if (body?.length>maxBody) return reject(413,'Dữ liệu quá lớn.')
    const clean=new Headers()
    for (const key of ['content-type','x-ryo-dispatch','x-ryo-sync','x-ryo-share','origin','sec-fetch-site']) {
      if (incoming.has(key)) clean.set(key,incoming.get(key))
    }
    if (which==='office') clean.set('oai-authenticated-user-id','demo-on-this-machine')
    const request=new Request(url,{method,headers:clean,body:write?body:undefined})
    const result=which==='office'?await office.fetch(request,officeEnv):await driver.fetch(request,driverEnv)
    const out=new Headers(result.headers)
    out.set('X-Frame-Options','DENY')
    out.set('Cross-Origin-Resource-Policy','same-origin')
    out.set('Referrer-Policy','no-referrer')
    out.set('X-Content-Type-Options','nosniff')
    if (out.has('location')) {
      const redirect=new URL(out.get('location'),url)
      if (!Object.values(origins).includes(redirect.origin)) return deny()
    }
    if (out.get('content-type')?.startsWith('text/html')) {
      out.set('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self' "+origins.driver+"; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'")
    }
    return new Response(result.body,{headers:out,status:result.status})
  }
}

function httpHandler(which,handle) {
  return async (req,res)=>{
    try {
      const h=req.headersDistinct
      if (h.host?.length!==1 || h.origin?.length>1 || h['sec-fetch-site']?.length>1) {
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
      const result=await handle(which,{remoteAddress:req.socket.remoteAddress,path:req.url,method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined})
      const bytes=Buffer.from(await result.arrayBuffer())
      res.writeHead(result.status,Object.fromEntries(result.headers.entries()))
      res.end(req.method==='HEAD'?undefined:bytes)
    } catch {
      res.writeHead(500,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
      res.end(JSON.stringify({error:'Lỗi bản thử. Kiểm tra quyền ghi thư mục .ryo-demo.'}))
    }
  }
}

async function start() {
  if (Number(process.versions.node.split('.')[0])<22) throw Error('Cần Node.js 22 trở lên.')
  const handle=await createDemo()
  const servers=[]
  try {
    for (const [which,port] of Object.entries(ports)) {
      const server=createServer({requestTimeout:30000,headersTimeout:10000},httpHandler(which,handle))
      await new Promise((ok,fail)=>{server.once('error',fail);server.listen(port,ip,ok)})
      servers.push(server)
    }
  } catch (e) {
    for (const server of servers) server.close()
    throw Error(e.code==='EADDRINUSE'?'Cổng 4310 hoặc 4311 đang bận. Hãy đóng phiên chạy thử cũ và thử lại.':'Không thể mở hai cổng thử trên máy.')
  }
  console.log('\nRYO GIỒNG RIỀNG · BẢN THỬ TRÊN MÁY')
  console.log('Mở văn phòng tại '+origins.office+'/')
  console.log('Mở trang shipper tại '+origins.driver+'/')
  console.log('Mở trang quản lý nhóm tại '+origins.driver+'/quan-ly')
  console.log('Chỉ nhập thông tin mẫu. Dữ liệu nằm trên trình duyệt và trong .ryo-demo.')
  console.log('Không đồng bộ với hệ thống thật. Nhấn Ctrl+C để dừng.\n')
}

if (process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  start().catch(e=>{
    console.error(e.code==='ENOENT'?'Thiếu bản dựng. Kiểm tra van-phong/dist/server/index.js và shipper/dist/server/index.js.':e.message)
    process.exitCode=1
  })
}
