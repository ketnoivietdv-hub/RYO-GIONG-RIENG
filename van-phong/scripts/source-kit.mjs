// Generate one fixed, source-only ZIP. The body of each asset is stored once
// in the Worker and reused for both static requests and the owner's download.
import {readFileSync as read,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import '../dist/export.js'
export async function makeKit(files){
  const root=existsSync('release/shipper/worker/engine.mjs')?'release':'..'
  const entries=[],sourcePrefix='Ryo-Giong-Rieng/'
  const include=(name,data,ref)=>entries.push({name:sourcePrefix+name,data,ref})
  // Explicit allowlists protect local .env, .ryo-demo, .git, caches and server data.
  const shipped=[
   '.gitignore','DOC-TRUOC.txt','HUONG-DAN.md','MO-THU.cmd','build.mjs','check.mjs','local.mjs','local.test.mjs',
   'ryo-origins.mjs','host.mjs','host.test.mjs','.env.host.example','README.md',
   'ui-tests/package.json','ui-tests/operations.mjs','ui-tests/cashbook.mjs','ui-tests/commission.mjs','ui-tests/dispatch.mjs','ui-tests/team.mjs','ui-tests/offers.mjs','ui-tests/verify.cjs','ui-tests/alerts.mjs','ui-tests/release-race.mjs',
   ...['.openai/hosting.json','driver/index.html','driver/driver.js','driver/driver.css','driver/manager.html','driver/manager.js','driver/manager.css',
     'driver/alerts.js','driver/sw.js','driver/manifest.webmanifest','driver/driver-icon.svg','driver/icon-192.png','driver/icon-512.png',
     'worker/priority.test.mjs','worker/alerts.mjs','worker/webpush.mjs','worker/webpush.test.mjs','tests/alerts.test.mjs',
     'worker/bridge.mjs','worker/engine.mjs','worker/engine.test.mjs','worker/archive.mjs','worker/operations.test.mjs','worker/offers.test.mjs','worker/fees.test.mjs','worker/pricing.test.mjs','worker/main.mjs',
     'scripts/build.mjs','tests/access.test.mjs'].map(s=>'shipper/'+s)
  ]
  for(const name of shipped)include(name,read(root+'/'+name))
  for(const name of ['.openai/hosting.json','scripts/build.mjs','scripts/source-kit.mjs','tests/sync.test.mjs','tests/worker.test.mjs','worker/bridge.mjs','worker/sync.mjs','worker/main.mjs']){
    include('van-phong/'+name,read(name))
  }
  for(const [name,data] of Object.entries(files)){
    const binary=/\.(?:png|jpg|woff2)$/.test(name)
    include('van-phong/'+(name.startsWith('source/')?name:'dist/'+name),Buffer.from(data,binary?'base64':'utf8'),binary?name:null)
  }
  const manifest=entries.map(f=>createHash('sha256').update(f.data).digest('hex')+'  '+f.name.slice(sourcePrefix.length)).join('\n')+'\n'
  include('SHA256SUMS.txt',Buffer.from(manifest))
  const buf=Buffer.from(await globalThis.ryoZip(entries,new Date(2026,0,1,12,0,0)).arrayBuffer())
  const pieces=[]
  let offset=0,cut=0
  for(const e of entries){
    offset+=30+Buffer.byteLength(e.name)
    if(e.ref){
      if(!buf.subarray(offset,offset+e.data.length).equals(e.data))throw Error('Invalid binary part '+e.name)
      pieces.push(buf.subarray(cut,offset).toString('base64'),{ref:e.ref})
      cut=offset+e.data.length
    }
    offset+=e.data.length
  }
  pieces.push(buf.subarray(cut).toString('base64'))
  return 'const sourcePackage='+JSON.stringify({pieces,bytes:buf.length})+'\n'
}
