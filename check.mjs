import './build.mjs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
function run(dir,...args){
 const options={cwd:fileURLToPath(new URL(dir+'/',import.meta.url)),stdio:'inherit'}
 const r=spawnSync(process.execPath,args,options)
 if(r.error)throw r.error
 if(r.status!==0)process.exit(1)
}
run('.','--test','local.test.mjs','host.test.mjs')
run('van-phong','--test','tests/sync.test.mjs','tests/worker.test.mjs','source/server.test.mjs')
run('shipper','--test','worker/engine.test.mjs','worker/operations.test.mjs','worker/offers.test.mjs','worker/fees.test.mjs','worker/pricing.test.mjs','worker/priority.test.mjs','worker/webpush.test.mjs','tests/alerts.test.mjs','tests/access.test.mjs')
run('van-phong','dist/commission-export.js')
run('van-phong','dist/payroll.js')
console.log('Đã kiểm tra xong bản thử, máy chủ và nghiệp vụ.')
