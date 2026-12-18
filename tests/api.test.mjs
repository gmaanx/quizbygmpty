import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CODE_ALPHABET,
  CODE_LENGTH,
  DEFAULT_TTL_DAYS,
  MAX_PAYLOAD_BYTES,
  MAX_TTL_DAYS,
  MIN_TTL_DAYS,
  buildQr,
  createMemoryStore,
  generateCode,
  normalizeCode,
  normalizeTtlDays,
  validateDeckPayload
} from '../api/_lib/store.js'
import { createDecksHandler } from '../api/decks/index.js'
import { createDeckByIdHandler } from '../api/decks/[id].js'

const sampleQuestion = (overrides = {}) => ({
  text: '2 + 2 bằng mấy?',
  choices: ['3', '4', '5', '6'],
  key: 1,
  explain: 'Hai cộng hai bằng bốn.',
  image: '',
  ...overrides
})

function mockReq({ method = 'GET', url = '/api/decks', headers = {}, body = undefined, query = undefined } = {}) {
  return { method, url, headers: { host: 'quiz.example.com', ...headers }, body, query }
}

function mockRes() {
  const headers = new Map()
  return {
    statusCode: 200,
    body: '',
    setHeader(k, v) { headers.set(k.toLowerCase(), v) },
    getHeader(k) { return headers.get(k.toLowerCase()) },
    end(chunk = '') { this.body += chunk },
    json() { return JSON.parse(this.body) }
  }
}

test('generateCode produces 6 chars strictly inside alphabet', () => {
  for (let i = 0; i < 40; i++) {
    const code = generateCode()
    assert.equal(code.length, CODE_LENGTH)
    for (const ch of code) {
      assert.ok(CODE_ALPHABET.includes(ch), `Unexpected char ${ch}`)
    }
  }
})

test('normalizeCode handles spacing, dashes, lowercase, URLs, and rejects ambiguous chars', () => {
  assert.equal(normalizeCode('  7k4-p9m '), '7K4P9M')
  assert.equal(normalizeCode('7k4 p9m'), '7K4P9M')
  assert.equal(normalizeCode('https://quiz.vercel.app/?id=ab23cd'), 'AB23CD')
  assert.equal(normalizeCode('https://quiz.vercel.app/?code=xy_89_zw&foo=1'), 'XY89ZW')
  assert.equal(normalizeCode('?id=7K4P9M'), '7K4P9M')
  assert.equal(normalizeCode('0O1I23'), '')
  assert.equal(normalizeCode('ABC23'), '')
  assert.equal(normalizeCode('ABC2345'), '')
  assert.equal(normalizeCode(''), '')
})

test('normalizeTtlDays clamps cleanly to 1..30 with default 7', () => {
  assert.equal(normalizeTtlDays(undefined), DEFAULT_TTL_DAYS)
  assert.equal(normalizeTtlDays(0), DEFAULT_TTL_DAYS)
  assert.equal(normalizeTtlDays(-5), DEFAULT_TTL_DAYS)
  assert.equal(normalizeTtlDays('abc'), DEFAULT_TTL_DAYS)
  assert.equal(normalizeTtlDays(0.2), MIN_TTL_DAYS)
  assert.equal(normalizeTtlDays(14.4), 14)
  assert.equal(normalizeTtlDays(999), MAX_TTL_DAYS)
})

test('validateDeckPayload accepts valid deck and strips unused images', () => {
  const png = 'data:image/png;base64,iVBORw0KGgo='
  const res = validateDeckPayload({
    name: 'Kinh tế vĩ mô',
    ttlDays: 14,
    images: {
      'used.png': png,
      'unused.png': png
    },
    questions: [
      sampleQuestion({ image: 'asset:used.png' }),
      sampleQuestion({ image: 'asset:used.png' })
    ]
  })
  assert.equal(res.ttlDays, 14)
  assert.equal(res.ttlSeconds, 14 * 86400)
  assert.deepEqual(Object.keys(res.payload.images), ['used.png'])
  assert.equal(res.payload.questions.length, 2)
})

test('validateDeckPayload rejects missing fields, local disk paths, unsafe schemes, missing assets, and oversized payloads', () => {
  assert.throws(() => validateDeckPayload({}), { status: 400 })
  assert.throws(() => validateDeckPayload({ name: 'Test', questions: [] }), { status: 400 })
  assert.throws(() => validateDeckPayload({
    name: 'Test',
    questions: [sampleQuestion({ image: 'file:///D:/UEH/a.png' })]
  }), { status: 400 })
  assert.throws(() => validateDeckPayload({
    name: 'Test',
    questions: [sampleQuestion({ image: 'D:\\UEH\\a.png' })]
  }), { status: 400 })
  assert.throws(() => validateDeckPayload({
    name: 'Test',
    questions: [sampleQuestion({ image: 'javascript:alert(1)' })]
  }), { status: 400 })
  assert.throws(() => validateDeckPayload({
    name: 'Test',
    questions: [sampleQuestion({ image: 'data:text/html;base64,PGgxPg==' })]
  }), { status: 400 })
  assert.throws(() => validateDeckPayload({
    name: 'Test',
    questions: [sampleQuestion({ image: 'asset:missing.png' })]
  }), { status: 400 })
  assert.throws(() => validateDeckPayload({
    name: 'Too big',
    images: { 'big.png': 'data:image/png;base64,' + 'A'.repeat(MAX_PAYLOAD_BYTES + 10) },
    questions: [sampleQuestion({ image: 'asset:big.png' })]
  }), { status: 413 })
})

test('buildQr returns a valid square 0/1 matrix', () => {
  const qr = buildQr('https://quiz.vercel.app/?id=7K4P9M')
  assert.ok(Number.isInteger(qr.size) && qr.size >= 21)
  assert.equal(qr.bits.length, qr.size * qr.size)
  assert.match(qr.bits, /^[01]+$/)
  assert.ok(qr.bits.includes('1') && qr.bits.includes('0'))
})

test('createMemoryStore supports NX, TTL, expiration, and delete', async () => {
  let now = 1_700_000_000_000
  const store = createMemoryStore(() => now)
  assert.equal(await store.setIfAbsent('ABC234', '{"v":1}', 60), true)
  assert.equal(await store.setIfAbsent('ABC234', '{"v":2}', 60), false)

  const got = await store.get('ABC234')
  assert.equal(got.value, '{"v":1}')
  assert.equal(got.ttlSeconds, 60)

  now += 61_000
  assert.equal(await store.get('ABC234'), null)
  assert.equal(await store.setIfAbsent('ABC234', '{"v":3}', 30), true)
  assert.equal(await store.del('ABC234'), true)
  assert.equal(await store.get('ABC234'), null)
})

test('decks handlers create, fetch without manageToken, authorize delete, and return 404/400', async () => {
  const store = createMemoryStore()
  const decks = createDecksHandler(() => store)
  const deckById = createDeckByIdHandler(() => store)
  const png = 'data:image/png;base64,iVBORw0KGgo='

  const postRes = mockRes()
  await decks(mockReq({
    method: 'POST',
    headers: { 'x-forwarded-proto': 'https', 'x-forwarded-host': 'quiz.vercel.app' },
    body: {
      name: 'Chương 10 GDP',
      ttlDays: 7,
      images: { 'chart.png': png },
      questions: [sampleQuestion({ image: 'asset:chart.png' })]
    }
  }), postRes)
  assert.equal(postRes.statusCode, 201)
  const created = postRes.json()
  assert.equal(created.code.length, 6)
  assert.equal(created.url, `https://quiz.vercel.app/?id=${created.code}`)
  assert.ok(created.manageToken && created.manageToken.length >= 16)
  assert.ok(created.qr.size >= 21)

  const getRes = mockRes()
  await deckById(mockReq({
    method: 'GET',
    url: `/api/decks/${created.code.toLowerCase()}`,
    query: { id: created.code.toLowerCase() }
  }), getRes)
  assert.equal(getRes.statusCode, 200)
  const fetched = getRes.json()
  assert.equal(fetched.name, 'Chương 10 GDP')
  assert.equal(fetched.images['chart.png'], png)
  assert.equal(fetched.manageToken, undefined)
  assert.ok(fetched.qr.size >= 21)

  const badDel = mockRes()
  await deckById(mockReq({
    method: 'DELETE',
    url: `/api/decks/${created.code}`,
    query: { id: created.code },
    headers: { 'x-manage-token': 'wrong-token' }
  }), badDel)
  assert.equal(badDel.statusCode, 403)

  const noDel = mockRes()
  await deckById(mockReq({
    method: 'DELETE',
    url: `/api/decks/${created.code}`,
    query: { id: created.code }
  }), noDel)
  assert.equal(noDel.statusCode, 403)

  const okDel = mockRes()
  await deckById(mockReq({
    method: 'DELETE',
    url: `/api/decks/${created.code}`,
    query: { id: created.code },
    headers: { 'x-manage-token': created.manageToken }
  }), okDel)
  assert.equal(okDel.statusCode, 200)
  assert.equal(okDel.json().deleted, true)

  const missingRes = mockRes()
  await deckById(mockReq({
    method: 'GET',
    url: `/api/decks/${created.code}`,
    query: { id: created.code }
  }), missingRes)
  assert.equal(missingRes.statusCode, 404)

  const invalidRes = mockRes()
  await deckById(mockReq({
    method: 'GET',
    url: '/api/decks/0O1I23',
    query: { id: '0O1I23' }
  }), invalidRes)
  assert.equal(invalidRes.statusCode, 400)
})
