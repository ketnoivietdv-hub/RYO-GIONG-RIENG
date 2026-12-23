import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
if(Number(process.versions.node.split('.')[0])<22)throw Error('Cần Node.js 22 trở lên. Khuyến nghị Node.js 24 LTS.')
for (const folder of ['shipper','van-phong']) {
 const result=spawnSync(process.execPath,['scripts/build.mjs'],{cwd:fileURLToPath(new URL('./'+folder+'/',import.meta.url)),stdio:'inherit'})
 if(result.error)throw result.error
 if(result.status!==0)process.exit(1)
}
console.log('Đã chuẩn bị hai ứng dụng. Chạy node local.mjs để thử; node host.mjs để host độc lập.')
