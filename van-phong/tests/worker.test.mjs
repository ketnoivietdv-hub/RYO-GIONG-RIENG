import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
import {readFileSync as read} from 'node:fs'
import {createHmac} from 'node:crypto'
const host='https://van-phong-ryo-giong-rieng.airysandpiper64.chatgpt.site'
const env={FLEET_BRIDGE:crypto.randomUUID()}
const request=(path,options={})=>worker.fetch(new Request(host+path,options),env)
const body=JSON.stringify({action:'list'})
const headers={'Content-Type':'application/json','X-Ryo-Dispatch':'1',Origin:host}
const admin={'oai-authenticated-user-id':'office',...headers}
test('HTML and all assets and downloadable files match the checkout',async()=>{
  const r=await request('/files.json')
  const files=await r.json()
  assert.ok(files['source/.env.example'])
  assert.equal(files['source/.env'],undefined)
  for(const key of Object.keys(files)){
    const r=await request('/'+key)
    if(key.startsWith('source/')){assert.equal(r.status,404);continue}
    assert.equal(r.status,200,key)
    assert.deepEqual(Buffer.from(await r.arrayBuffer()),read('dist/'+key))
  }
  for(const path of ['/worker/main.mjs','/server/index.js','/.openai/hosting.json','/.env','/not-a-page','/api/manage'])assert.equal((await request(path)).status,404)
  assert.equal(await (await request('/')).text(),files['index.html'])
  assert.equal((await request('/api/office')).status,401)
})
test('only a signed-in same-origin admin can request a transfer signature, bound to exact payload',async()=>{
 const call=opts=>request('/api/dispatch',{headers:opts,method:'POST',body})
 assert.equal((await call(headers)).status,401)
 assert.equal((await call({...admin,Origin:'https://example.org'})).status,403)
 const response=await call({...admin,'X-Ryo-Direct':'1'})
 assert.equal(response.status,202)
 const {bridge}=await response.json(),[ts,mac]=bridge.split('.')
 assert.equal(mac,createHmac('sha256',env.FLEET_BRIDGE).update('ryo/fleet/1\n'+ts+'\n'+body).digest('base64'))
})
test('no automatic repetition of edits if the bridge is unavailable',async()=>{
 const original=globalThis.fetch
 let count=0
 try{
   globalThis.fetch=async()=>{count++;throw new Error('unavailable')}
   const call=action=>request('/api/dispatch',{headers:admin,method:'POST',body:JSON.stringify({action})})
   assert.equal((await call('list')).status,202)
   assert.equal((await call('outsideCollect')).status,502)
   assert.equal(count,2)
 }finally{globalThis.fetch=original}
})
