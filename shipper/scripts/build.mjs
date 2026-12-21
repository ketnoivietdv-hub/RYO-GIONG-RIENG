import {readFileSync as read,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
const files=['index.html','driver.css','driver.js','manager.html','manager.css','manager.js',
  'alerts.js','sw.js','manifest.webmanifest','icon-192.png','icon-512.png']
const assets=Object.fromEntries(files.map(name=>[name,read('driver/'+name,name.endsWith('.png')?'base64':'utf8')]))
const local=name=>read('worker/'+name+'.mjs','utf8')
  .replace(/^export async function /gm,'async function ')
  .replace(/^export \{[^}]+\}\s*$/gm,'')
const bundle=['const files='+JSON.stringify(assets),local('bridge'),local('engine'),local('archive'),
  'const pushCrypto=(()=>{',local('webpush'),'return {createVapid,validateSubscription,sendWebPush}})()',
  local('alerts'),read('worker/main.mjs','utf8')].join('\n')
for(const dir of ['dist/server','dist/.openai'])mkdirSync(dir,{recursive:true})
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
writeFileSync('dist/server/index.js',bundle)
