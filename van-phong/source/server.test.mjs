// Offline integration checks. Remote calls are intercepted before leaving Node.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHmac } from 'node:crypto'
import { createRyoServer } from './server.mjs'

const settings = {
  ADMIN_KEY: 'test-admin-example-only-1234567890',
  OPENAI_API_KEY: 'fake-openai', FB_PAGE_ID: '123', FB_PAGE_TOKEN: 'fake-facebook',
  FB_APP_SECRET: 'example-app-secret', FB_VERIFY_TOKEN: 'verify-123'
}
const auth = { 'X-Admin-Key': settings.ADMIN_KEY }
const answer = { status: 'completed', output: [{ content: [{ type: 'output_text', text: 'Xin chào bạn!' }] }] }
const publish = { text: 'Ryo Giồng Riềng', confirmed: true, channel: 'facebook' }
const event = () => ({
  object: 'page', entry: [{ id: '123', messaging: [{
    sender: { id: '98765' }, recipient: { id: '123' }, timestamp: Date.now(),
    message: { mid: 'mid.12345', text: 'Bên mình có nhận giao hàng không?' }
  }] }]
})
const hook = '/api/webhook/facebook'
const signature = obj => ({
  'X-Hub-Signature-256': 'sha256=' + createHmac('sha256', settings.FB_APP_SECRET)
    .update(JSON.stringify(obj)).digest('hex')
})

async function setup(t, env = settings, provider = () => Response.json(answer)) {
  const calls = []
  const server = createRyoServer({
    env,
    fetchApi: async (url, init) => {
      const payload = init.body instanceof FormData ? init.body : JSON.parse(init.body)
      calls.push({ url, init, payload })
      return provider(calls.length)
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const base = 'http://127.0.0.1:' + server.address().port
  const get = async (path, headers = {}) => fetch(base + path, { headers })
  const post = async (path, body, headers = auth) => fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body)
  })
  return { get, post, calls }
}

test('demo has no outgoing calls, static server excludes configuration and source', async t => {
  const { get, post, calls } = await setup(t, {})
  const info = await (await get('/api/status')).json()
  assert.equal(info.requiresAdmin, false)
  assert.equal(info.facebook, false)
  assert.equal(info.openai, false)
  assert.equal((await post('/api/ai', {})).status, 503)
  assert.equal((await post('/api/publish', publish)).status, 503)
  assert.equal((await post('/api/reply', {})).status, 503)
  assert.equal((await get('/.env.example')).status, 404)
  assert.equal((await get('/server.mjs')).status, 404)
  assert.equal((await get('/..%2fKET-NOI.md')).status, 404)
  assert.equal(calls.length, 0)
})

test('invalid admin setup disables paid actions and webhooks', async t => {
  const { get, post, calls } = await setup(t, { ...settings, ADMIN_KEY: 'short' })
  const info = await (await get('/api/status', { 'X-Admin-Key': 'short' })).json()
  assert.equal(info.authenticated, false)
  assert.equal(info.openai, false)
  assert.equal((await post('/api/ai', { task: 'post', prompt: 'foo' })).status, 401)
  assert.equal((await post(hook, event(), {})).ok, false)
  assert.equal(calls.length, 0)
})

test('live controls require a matching admin key and explicit review', async t => {
  const { get, post, calls } = await setup(t)
  const info = await (await get('/api/status')).json()
  assert.equal(info.requiresAdmin, true)
  assert.equal(info.authenticated, false)
  assert.equal(info.facebookPageId, undefined)
  assert.equal(info.zalo, false)
  assert.equal(JSON.stringify(info).includes(settings.FB_PAGE_TOKEN), false)
  assert.equal((await (await get('/api/status', auth)).json()).facebookPageId, '123')
  assert.equal((await get('/api/messages')).status, 401)
  assert.equal((await post('/api/publish', publish, {})).status, 401)
  assert.equal((await post('/api/publish', { ...publish, confirmed: 'true' })).status, 400)
  assert.equal((await post('/api/publish', { ...publish, channel: 'zalo' })).status, 400)
  assert.equal((await post('/api/publish', { ...publish, scheduledAt: new Date().toISOString() })).status, 400)
  assert.equal((await post('/api/publish', { ...publish, image: 'https://example.com/invalid' })).status, 400)
  assert.equal((await post('/api/publish', { ...publish, image: 'data:image/png;base64,AAAA' })).status, 400)
  assert.equal((await post('/api/reply', { ...publish, messageId: 'unknown' })).status, 409)
  assert.equal(calls.length, 0)
})

test('text and images use official OpenAI contracts and send only selected fields', async t => {
  const { post, calls } = await setup(t, settings, n => Response.json(
    n === 4 ? { data: [{ b64_json: '/9j/AA==' }] } : answer
  ))
  for (const task of ['assistant', 'post', 'reply', 'image']) {
    const r = await post('/api/ai', {
      task, prompt: 'Phí là bao nhiêu? 0912 345 678 loan@example.com https://example.com',
      profile: { name: 'Ryo', adminKey: 'server-only', phone: '1900' }, senderId: 'secret-user-id'
    })
    assert.equal(r.status, 200)
    const data = await r.json()
    if (task === 'image') assert.equal(data.image, 'data:image/jpeg;base64,/9j/AA==')
    else assert.equal(data.text, 'Xin chào bạn!')
    const { url, payload } = calls.at(-1)
    const raw = JSON.stringify(payload)
    assert.doesNotMatch(raw, /0912|loan@|example\.com|server-only|secret-user-id/)
    assert.ok(raw.includes('Ryo'))
    if (task === 'image') assert.equal(url, 'https://api.openai.com/v1/images/generations')
    else {
      assert.equal(url, 'https://api.openai.com/v1/responses')
      assert.equal(payload.store, false)
    }
  }
  assert.equal((await post('/api/ai', { task: 'other', prompt: 'abc' })).status, 400)
})

test('Facebook sends the approved post exactly once, supports photos and schedule', async t => {
  const { post, calls } = await setup(t, settings, () => Response.json({ id: 'photo', post_id: 'post' }))
  const result = await post('/api/publish', publish)
  assert.equal(result.status, 200)
  assert.equal((await result.json()).id, 'post')
  assert.equal(calls[0].url, 'https://graph.facebook.com/v26.0/123/feed')
  assert.equal(calls[0].payload.message, 'Ryo Giồng Riềng')
  assert.equal((await post('/api/publish', publish)).status, 409)
  const time = new Date(Date.now() + 3600000).toISOString()
  const photo = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+sL44AAAAASUVORK5CYII='
  const future = await post('/api/publish', { ...publish, image: photo, scheduledAt: time })
  assert.equal(future.status, 200)
  assert.equal((await future.json()).scheduledAt, time)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].url, 'https://graph.facebook.com/v26.0/123/photos')
  assert.equal(calls[1].payload.get('source').type, 'image/png')
  assert.equal(calls[1].payload.get('caption'), publish.text)
  assert.equal(calls[1].payload.get('published'), 'false')
  assert.equal(calls[1].payload.get('scheduled_publish_time'), String(Math.floor(Date.parse(time) / 1000)))
})

test('Messenger verifies challenge, HMAC and page, skips echoes & old records, replies only to the original sender', async t => {
  const { get, post, calls } = await setup(t, settings, () => Response.json({ message_id: 'out.mid' }))
  const query = hook + '?hub.mode=subscribe&hub.challenge=111&hub.verify_token='
  assert.equal((await get(query + 'wrong')).status, 403)
  assert.equal(await (await get(query + settings.FB_VERIFY_TOKEN)).text(), '111')
  const data = event()
  assert.equal((await post(hook, data, {})).status, 403)
  assert.equal((await post(hook, { ...data, extra: true }, signature(data))).status, 403)
  const entry = data.entry[0]
  const first = entry.messaging[0]
  entry.messaging.push({ ...first, timestamp: Date.now() - 86401000, message: { ...first.message, mid: 'stale' } })
  entry.messaging.push({ ...first, message: { ...first.message, is_echo: true, mid: 'echo' } })
  entry.messaging.push({ ...first, recipient: { id: '888' }, message: { ...first.message, mid: 'other-page' } })
  for (let i = 0; i < 2; i++) assert.equal((await post(hook, data, signature(data))).status, 200)
  const list = async () => (await (await get('/api/messages', auth)).json()).messages
  let messages = await list()
  assert.equal(messages.length, 1)
  assert.equal(messages[0].direction, 'in')
  assert.equal(calls.length, 0)
  const reply = { messageId: first.message.mid, senderId: '12345', text: 'Chào bạn!' }
  assert.equal((await post('/api/reply', reply)).status, 400)
  assert.equal((await post('/api/reply', { ...reply, confirmed: true })).status, 200)
  assert.equal(calls[0].url, 'https://graph.facebook.com/v26.0/123/messages')
  assert.equal(calls[0].payload.recipient.id, first.sender.id)
  assert.equal(calls[0].payload.messaging_type, 'RESPONSE')
  messages = await list()
  assert.equal(messages.length, 2)
  assert.equal(messages[1].direction, 'out')
  assert.equal((await post('/api/reply', { ...reply, messageId: 'out.mid', confirmed: true })).status, 409)
})

test('provider errors do not leak secrets or trigger automatic retries', async t => {
  const { post, calls } = await setup(t, settings, () =>
    Response.json({ error: { message: settings.FB_PAGE_TOKEN, code: 190 } }, { status: 400 }))
  const response = await post('/api/publish', publish)
  assert.equal(response.status, 502)
  const data = await response.json()
  assert.ok(data.error.includes('190'))
  assert.equal(data.error.includes(settings.FB_PAGE_TOKEN), false)
  assert.equal(calls.length, 1)
})
