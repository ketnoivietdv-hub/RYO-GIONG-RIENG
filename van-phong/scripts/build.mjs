import {makeKit} from './source-kit.mjs'
import {readFileSync as read, readdirSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
const files={}
for(const name of readdirSync('dist',{recursive:true}).map(n=>n.replaceAll('\\','/')).sort()){
  if(name==='index.html'||/^(?:assets\/)?[a-z0-9_-]+\.(?:css|js|woff2|png|jpg|svg|txt)$/i.test(name))
    files[name]=read('dist/'+name,/\.(?:png|jpg|woff2)$/i.test(name)?'base64':'utf8')
}
for(const name of ['BAT-DAU.txt','KET-NOI.md','server.mjs','providers.mjs','server.test.mjs','.env.example','.gitignore'])files['source/'+name]=read('source/'+name,'utf8')
if(/^[A-Z_]+(?:KEY|TOKEN|SECRET)[ \t]*=[ \t]*\S/m.test(files['source/.env.example']))throw Error('Cấu hình mẫu không an toàn.')
for(const m of files['index.html'].matchAll(/(?:src|href)="\.\/([^"]+)"/g))if(!files[m[1]])throw Error(m[1])
const bundle=[await makeKit(files),'const files='+JSON.stringify(files),read('worker/bridge.mjs','utf8'),'const handleSync=(()=>{',read('worker/sync.mjs','utf8').replace('export async function handleSync','async function handleSync'),'return handleSync})()',read('worker/main.mjs','utf8')].join('\n')
for(const dir of ['dist/server','dist/.openai'])mkdirSync(dir,{recursive:true})
copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
writeFileSync('dist/server/index.js',bundle)
