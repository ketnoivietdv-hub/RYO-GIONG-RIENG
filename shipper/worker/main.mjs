const cors={'Access-Control-Allow-Origin':office,'Access-Control-Allow-Headers':'content-type, x-ryo-signature','Access-Control-Allow-Methods':'POST, OPTIONS','Access-Control-Max-Age':'600','Vary':'Origin'}
async function endpoint(req, env, role, ctx) {
  const admin=role===true
  if(admin&&req.method==='OPTIONS')return new Response(null,{headers:cors,status:204})
  if(req.method!=='POST' || (!admin&&!sameSite(req)))return error(403,'Chỉ thao tác trong trang shipper.')
  const raw=await readBody(req)
  if(!raw)return error(400,'Vui lòng kiểm tra dữ liệu vừa nhập.')
  if(admin && !(await verifyRequest(env,raw,req.headers.get('x-ryo-signature'))))return error(403,'Yêu cầu quản lý không hợp lệ.')
  const response=(value,status)=>send(value,status,admin?cors:{})
  let body
  try{body=JSON.parse(raw)}catch{return response({error:'Dữ liệu không hợp lệ.'},400)}
  try {
    if(role==='alerts'){
      if(new URL(req.url).protocol!=='https:')return error(403,'Báo nền cần kết nối HTTPS.')
      return response(await handleAlertAction(body,env.BUCKET),200)
    }
    if(admin && ['archiveList','archiveSave','archiveDownload'].includes(body?.action)){
      const result=await archiveRequest(body,env.BUCKET,Date.now())
      result.groupUrl=portal+'/'
      return response(result,200)
    }
    const data=await dispatch(body,role,env.BUCKET)
    if(!['list','me','myBook'].includes(body.action)){
      const save=storeArchive(env.BUCKET,Date.now()).catch(()=>{})
      if(typeof ctx?.waitUntil==='function')ctx.waitUntil(save)
      else await save
    }
    try{await scheduleAlerts(data,env.BUCKET,ctx)}catch{/* an alert must not invalidate a committed dispatch */}
    if(admin)data.groupUrl=portal+'/'
    return response(data,200)
  }catch(e){
    if(Number.isInteger(e.status)&&e.status>=400&&e.status<=503)return response({error:e.message},e.status)
    return response({error:'Chưa xác nhận được thao tác. Hãy tải lại trước khi thử lại.'},503)
  }
}
export default {async fetch(request,env,ctx) {
  const path=new URL(request.url).pathname
  if(path==='/quan-ly'||path==='/quan-ly/')return assetResponse(request,files,'manager.html',true)
  if(path==='/api/alerts')return endpoint(request,env,'alerts',ctx)
  if(path==='/api/team')return endpoint(request,env,'team',ctx)
  if(path==='/api/shipper')return endpoint(request,env,false,ctx)
  if(path==='/api/manage')return endpoint(request,env,true,ctx)
  if(path==='/robots.txt')return new Response('User-agent: *\nDisallow: /\n', {headers:{'Content-Type':'text/plain'}})
  return assetResponse(request,files,path.slice(1)||'index.html',true)
}}
