async function manage(req,env){
  if(!req.headers.get('oai-authenticated-user-id'))return error(401,'Hãy đăng nhập lại vào Văn phòng Ryo.')
  if(!sameSite(req))return error(403,'Hãy thao tác trong Văn phòng Ryo.')
  const raw=await readBody(req)
  if(!raw)return error(400,'Dữ liệu không hợp lệ hoặc quá dài. Hãy chia nhỏ khoảng ngày.')
  if(!env.FLEET_BRIDGE||env.FLEET_BRIDGE.length<32)return error(503,'Chưa kết nối được bảng điều phối.')
  try{
    const obj=JSON.parse(raw)
    if(!obj || typeof obj.action!=='string')throw Error()
  }catch{return error(400,'Vui lòng kiểm tra dữ liệu điều phối.')}
  const sig=await signRequest(env,raw)
  const target=portal+'/api/manage'
  // On networks blocking Worker subrequests, the office may deliver this
  // short-lived signature for the exact same body directly to the driver Site.
  // Never silently replay a request of unknown outcome.
  const handoff=()=>send({bridge:sig},202)
  if(req.headers.get('x-ryo-direct')==='1')return handoff()
  try{
    const r=await fetch(target,{method:'POST',body:raw,headers:{'Content-Type':'application/json','X-Ryo-Signature':sig},redirect:'manual'})
    if(r.headers.get('content-type')?.includes('application/json')&&r.headers.get('access-control-allow-origin')===office)
      return new Response(r.body,{status:r.status,headers:jsonHeaders})
  }catch{}
  if(JSON.parse(raw).action==='list')return handoff()
  return error(502,'Chưa xác nhận được thao tác. Tải lại để kiểm tra trước khi thử lại.')
}
function sourceDownload(req){
  if(!['GET','HEAD'].includes(req.method))return error(405,'Chỉ hỗ trợ tải xuống.')
  const headers={'Content-Disposition':'attachment; filename="Ryo-Giong-Rieng.zip"','Content-Type':'application/zip',
     'Content-Length':String(sourcePackage.bytes),'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}
  if(req.method==='HEAD')return new Response(null,{headers})
  const parts=sourcePackage.pieces.map(piece=>{
    const encoded=typeof piece==='string'?piece:files[piece.ref]
    if(typeof Uint8Array.fromBase64==='function')return Uint8Array.fromBase64(encoded)
    const s=atob(encoded), out=new Uint8Array(s.length)
    for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i)
    return out
  })
  return new Response(new Blob(parts,{type:'application/zip'}),{headers})
}
// The entire office, ZIP included, is behind the owner-only login gateway.
export default {async fetch(request,env) {
  const path=new URL(request.url).pathname
  if(path==='/ma-nguon.zip')return sourceDownload(request)
  if(path==='/api/dispatch')return manage(request,env)
  if(path==='/api/office')return handleSync(request,env)
  if(path==='/files.json' && request.method==='GET')return send(files)
  if(path==='/shipper/'||path==='/shipper')return Response.redirect(portal+'/',302)
  if(['/ryo-ngoai-tuyen.html','/van-phong-ryo.zip'].includes(path))return Response.redirect(new URL('/#help',request.url).href,302)
  return assetResponse(request,files,path.slice(1)||'index.html')
}}
