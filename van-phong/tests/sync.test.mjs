import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { handleSync } from '../worker/sync.mjs'

const root = 'https://ryo.example'
const url = root + '/api/office'
const uid = 'oai-authenticated-user-id'
const header = { [uid]: 'example-user-A' }
const write = { ...header, Origin: root, 'Content-Type': 'application/json', 'X-Ryo-Sync': '1' }
const snapshot = () => ({
  format: 'ryo-1', demo: false, profile: { name: 'Ryo', area: 'Giồng Riềng', notes: 'Giờ giao hàng' },
  posts: [{ state: 'draft', title: 'Giờ nhận đơn', account: 'ryo', channel: 'Story' }],
  threads: [{ name: 'Khách', question: 'Có giao hôm nay không?' }],
  images: [{ src: 'data:image/jpeg;base64,/9j/AA==' }],
  accounts: [{ id: 'ryo', channel: 'Facebook', default: true, name: 'Ryo' }],
  reports: [{ notes: 'Đã kiểm tra', count: 2 }]
})

// Implements the R2 conditional write contract including a missing object and
// stale ETags. No network, real accounts or persistence are used by this suite.
function bucket() {
  const files = new Map()
  return {
    files,
    async get(key) {
      const obj = files.get(key)
      return !obj ? null : { etag: obj.etag, json: async () => JSON.parse(obj.body) }
    },
    async put(key, body, { onlyIf, httpMetadata }) {
      assert.equal(httpMetadata.cacheControl, 'private, no-store')
      assert.ok(onlyIf instanceof Headers)
      const prev = files.get(key)
      if (onlyIf.get('If-None-Match') === '*') {
        if (prev) return null
      } else {
        if (!prev || onlyIf.get('If-Match') !== '"' + prev.etag + '"') return null
      }
      const etag = createHash('md5').update(body).digest('hex')
      files.set(key, { etag, body })
      return { etag }
    }
  }
}

function suite(BUCKET = bucket()) {
  const call = (init, address = url) => handleSync(new Request(address, init), { BUCKET })
  const get = (headers = header, address) => call({ headers }, address)
  const putRaw = (body, headers = write) => call({ method: 'PUT', headers, body, duplex: 'half' })
  const put = (data, revision = null, headers) => putRaw(JSON.stringify({ data, revision }), headers)
  return { BUCKET, call, get, putRaw, put }
}

test('no user identity, no access or write even with query parameters', async () => {
  const { call, get, put, BUCKET } = suite()
  const none = await get({}, url + '?userId=example-user-A')
  assert.equal(none.status, 401)
  assert.equal(none.headers.get('cache-control'), 'private, no-store')
  assert.equal((await get({ [uid]: 'a, b' })).status, 401)
  assert.equal((await put(snapshot(), null, { ...write, [uid]: '' })).status, 401)
  assert.equal((await call({ method: 'DELETE', headers: header })).status, 405)
  assert.equal((await get(header, root + '/api/another')).status, 404)
  assert.equal(BUCKET.files.size, 0)
})

test('writing requires exact origin, same-origin context, CSRF header and JSON', async () => {
  const { put, BUCKET } = suite()
  for (const custom of [
    { Origin: 'https://ryo.example.evil.tld' }, { Origin: '' },
    { 'Sec-Fetch-Site': 'cross-site' }, { 'X-Ryo-Sync': '' }
  ]) assert.equal((await put(snapshot(), null, { ...write, ...custom })).status, 403)
  assert.equal((await put(snapshot(), null, { ...write, 'Content-Type': 'text/plain' })).status, 415)
  assert.equal(BUCKET.files.size, 0)
})

test('a user gets their own latest snapshot across devices with no public cache', async () => {
  const { get, put, BUCKET } = suite()
  const empty = { revision: null, updatedAt: null, data: null }
  assert.deepEqual(await (await get()).json(), empty)
  const data = snapshot()
  const first = await put(data)
  assert.equal(first.status, 200)
  const ack = await first.json()
  assert.ok(ack.revision)
  assert.equal(new Date(ack.updatedAt).toISOString(), ack.updatedAt)
  const found = await get()
  assert.equal(found.headers.get('Cache-Control'), 'private, no-store')
  assert.deepEqual(await found.json(), { ...ack, data })
  const other = { [uid]: 'example-user-B' }
  assert.deepEqual(await (await get(other, url + '?userId=example-user-A')).json(), empty)
  assert.equal((await put(data, ack.revision, { ...write, ...other })).status, 409)
  assert.equal((await put({ ...data, demo: true }, null, { ...write, ...other })).status, 200)
  assert.equal(BUCKET.files.size, 2)
  for (const [name, file] of BUCKET.files) {
    assert.match(name, /^ryo\/office\/v1\/[a-f\d]{64}\.json$/)
    assert.doesNotMatch(name + file.body, /example-user-/)
  }
})

test('simultaneous create and update have exactly one winner, old revisions are rejected', async () => {
  const { get, put } = suite()
  const data = snapshot()
  const race = async revision => {
    const candidates = [false, true].map(demo => ({ ...data, demo }))
    const attempts = await Promise.all(candidates.map(value => put(value, revision)))
    assert.deepEqual(attempts.map(r => r.status).sort(), [200, 409])
    const winner = attempts.findIndex(r => r.ok)
    const ack = await attempts[winner].json()
    assert.deepEqual(await (await get()).json(), { ...ack, data: candidates[winner] })
    return ack.revision
  }
  const old = await race(null)
  const current = await race(old)
  assert.notEqual(old, current)
  assert.equal((await put(data, old)).status, 409)
  assert.equal((await put(data, null)).status, 409)
  const repeated = await (await put(data, current)).json()
  assert.ok(repeated.revision)
  assert.notEqual(repeated.revision, current)
})

test('invalid JSON, schema, secret fields, wildcard tags and oversized input are refused', async () => {
  const { put, putRaw, BUCKET } = suite()
  const data = snapshot()
  for (const bad of [null, {}, { ...data, profile: [] }, { ...data, format: 'bad' },
    { ...data, accounts: {} }, { ...data, demo: 'false' }, { ...data, posts: [null] },
    { ...data, reports: [{ password: 'example' }] }, { ...data, profile: { openai_api_key: 'example' } },
    { ...data, threads: [{ nested: { accessToken: 'example' } }] },
    { ...data, profile: { notes: 'sk-proj-' + 'a'.repeat(40) } }, { ...data, admin: true }
  ]) assert.equal((await put(bad)).status, 400)
  for (const revision of ['*', 'x", "y', '', true]) assert.equal((await put(data, revision)).status, 400)
  assert.equal((await putRaw('{')).status, 400)
  assert.equal((await putRaw(JSON.stringify({ data }))).status, 400)
  assert.equal((await putRaw('{}', { ...write, 'Content-Length': String(18 * 1024 * 1024 + 1) })).status, 413)
  const big = new ReadableStream({
    start(controller) {
      const block = new Uint8Array(1024 * 1024)
      for (let i = 0; i < 18; i++) controller.enqueue(block)
      controller.enqueue(new Uint8Array(1))
      controller.close()
    }
  })
  assert.equal((await putRaw(big)).status, 413)
  assert.equal(BUCKET.files.size, 0)
})

test('older backups without account and report arrays remain valid, including split UTF-8 characters', async () => {
  const { putRaw, get } = suite()
  const { accounts, reports, ...data } = snapshot()
  const bytes = new TextEncoder().encode(JSON.stringify({ data, revision: null }))
  const stream = new ReadableStream({
    start(controller) {
      for (const byte of bytes) controller.enqueue(Uint8Array.of(byte))
      controller.close()
    }
  })
  assert.equal((await putRaw(stream)).status, 200)
  assert.deepEqual((await (await get()).json()).data, data)
})

test('storage failures are reported without leaking provider errors or writing as a fallback', async () => {
  const broken = () => { throw Error('mock sensitive details') }
  for (const storage of [null, { get: broken, put: broken }]) {
    const { get, put } = suite(storage)
    for (const response of [await get(), await put(snapshot())]) {
      assert.equal(response.status, 503)
      assert.doesNotMatch(await response.text(), /mock sensitive/)
    }
  }
})

test('optional reply library round trips without accepting unbounded or unrelated private fields', async () => {
  const { get, put } = suite()
  const reply = {id:'reply1', title:'Giờ nhận đơn', text:'Từ 6h đến 22h.'}
  for (const replies of ['abc', [null], [{...reply, sender:'name'}], [{...reply,text:' '.repeat(2)}],
    [{...reply,title:'a'.repeat(81)}],[{...reply,text:'a'.repeat(1501)}],Array(41).fill(reply)]) {
    assert.equal((await put({...snapshot(), threads:[], replies})).status,400)
  }
  const body = {...snapshot(), threads:[], replies:[reply]}
  assert.equal((await put(body)).status,200)
  assert.deepEqual((await (await get()).json()).data,body)
})

test('opt-in private sync supports cash receipts and excludes the customer directory',async()=>{
 const {put,get}=suite()
 const entry={id:'a1',date:'2026-01-01',amount:12000,kind:'in',category:'Thu',note:'',updated:1}
 const data={...snapshot(),threads:[],cashbook:[entry]}
 for(const invalid of [{...data,customers:[]},{...data,cashbook:[{...entry,amount:-1}]},{...data,cashbook:[{...entry,date:'2026-02-30'}]}])
   assert.equal((await put(invalid)).status,400)
 assert.equal((await put(data)).status,200)
 assert.deepEqual((await (await get()).json()).data.cashbook,[entry])
})
