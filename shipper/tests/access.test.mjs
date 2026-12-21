import {test} from 'node:test'
import assert from 'node:assert/strict'
import worker from '../dist/server/index.js'
const host='https://example.org', env={FLEET_BRIDGE:crypto.randomUUID(),BUCKET:{get:async()=>null}}
const req=(path,data,origin=host,extra={})=>worker.fetch(new Request(host+path,{method:'POST',headers:{'Content-Type':'application/json','X-Ryo-Dispatch':'1',Origin:origin,...extra},body:JSON.stringify(data)}),env)
test('a group visitor cannot list the roster or bypass the origin check', async()=>{
  assert.equal((await req('/api/shipper',{action:'list'})).status,401)
  assert.equal((await req('/api/shipper',{action:'me'},'https://other.org')).status,403)
  assert.equal((await req('/api/manage',{action:'list'})).status,403)
  assert.equal((await req('/api/manage',{action:'add',name:'A'},host,{'x-ryo-signature':Date.now()+'.'+'A'.repeat(43)+'='})).status,403)
  for(const path of ['/files.json','/api/dispatch','/worker/main.mjs','/.env','/server/index.js'])assert.equal((await worker.fetch(new Request(host+path),env)).status,404)
  for(const path of ['/','/driver.js','/driver.css'])assert.equal((await worker.fetch(new Request(host+path),env)).status,200)
})

test('the group manager page requires its own code and only accepts same-site requests',async()=>{
  for(const path of ['/quan-ly','/quan-ly/','/manager.js','/manager.css']){
    const res=await worker.fetch(new Request(host+path),env)
    assert.equal(res.status,200)
    if(path.startsWith('/quan-ly'))assert.match(await res.text(),/Quản lý nhóm Ryo/)
  }
  const invalid=await req('/api/team',{action:'list'})
  assert.equal(invalid.status,401)
  assert.deepEqual(Object.keys(await invalid.json()),['error'])
  assert.equal((await req('/api/team',{action:'list'},'https://other.org')).status,403)
  assert.equal((await req('/api/manage',{action:'teamSave'})).status,403)
  assert.equal((await worker.fetch(new Request(host+'/ma-nguon.zip'),env)).status,404)
})

