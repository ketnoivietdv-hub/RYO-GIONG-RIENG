const office='https://van-phong-ryo-giong-rieng.airysandpiper64.chatgpt.site'
const portal='https://shipper-ryo-giong-rieng.airysandpiper64.chatgpt.site'
const bytes = new TextEncoder()
const jsonHeaders={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'}
const send=(data,status=200,headers={})=>Response.json(data,{status,headers:{...jsonHeaders,...headers}})
const error=(status,message)=>send({error:message},status)
function sameSite(request){
  return request.method==='POST' && request.headers.get('origin')===new URL(request.url).origin && request.headers.get('x-ryo-dispatch')==='1'
}
async function readBody(req){
  const limit=24576
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers.get('content-type')||'') || Number(req.headers.get('content-length'))>limit || !req.body)return null
  const reader=req.body.getReader(), stream=new TextDecoder('utf-8',{fatal:true})
  let size=0,raw=''
  try {
    for(;;){
      const {value,done}=await reader.read()
      if(done)break
      if((size+=value.byteLength)>limit){await reader.cancel();return null}
      raw+=stream.decode(value,{stream:true})
    }
    return raw+stream.decode()
  }catch{return null}
}
async function macKey(env){
  return crypto.subtle.importKey('raw',bytes.encode(env.FLEET_BRIDGE),{name:'HMAC',hash:'SHA-256'},false,['sign','verify'])
}
const message=(ts,raw)=>bytes.encode('ryo/fleet/1\n'+ts+'\n'+raw)
async function signRequest(env,raw){
  const ts=String(Date.now())
  const sig=await crypto.subtle.sign('HMAC',await macKey(env),message(ts,raw))
  return ts+'.'+btoa(String.fromCharCode(...new Uint8Array(sig)))
}
async function verifyRequest(env,raw,header){
  if(!env.FLEET_BRIDGE || env.FLEET_BRIDGE.length<32 || !/^\d{13}\.[A-Za-z0-9+/]{43}=$/.test(header||''))return false
  const [ts,sig]=header.split('.')
  if(Math.abs(Date.now()-Number(ts))>60000)return false
  return crypto.subtle.verify('HMAC',await macKey(env),Uint8Array.from(atob(sig),x=>x.charCodeAt(0)),message(ts,raw))
}
function assetResponse(request,files,name,driver=false){
  if(!['HEAD','GET'].includes(request.method)||!Object.hasOwn(files,name)||name.startsWith('source/'))return new Response('Không tìm thấy trang.',{status:404})
  const ext=name.split('.').pop()
  const mime={webmanifest:'application/manifest+json; charset=utf-8',html:'text/html; charset=utf-8',txt:'text/plain; charset=utf-8',js:'text/javascript; charset=utf-8',css:'text/css; charset=utf-8',svg:'image/svg+xml',jpg:'image/jpeg',png:'image/png',woff2:'font/woff2'}[ext]
  if(!mime)return new Response(null,{status:404})
  let body=files[name]
  if(request.method==='HEAD')body=null
  else if(['woff2','jpg','png'].includes(ext)){
     const str=atob(body)
     body=new Uint8Array(str.length)
     for(let i=0;i<str.length;i++)body[i]=str.charCodeAt(i)
  }
  const headers={'Content-Type':mime,'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','Cache-Control':['woff2','jpg','png'].includes(ext)?'private, max-age=86400':'private, no-store'}
  if(ext==='html')headers['Content-Security-Policy']="default-src 'self'; worker-src 'self'; manifest-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'"+(driver?'':' '+portal)+"; object-src 'none'; base-uri 'none'; form-action 'self'"
  return new Response(body,{headers})
}
