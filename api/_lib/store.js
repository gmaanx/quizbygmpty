import { randomBytes, timingSafeEqual } from 'node:crypto'
import QRCode from 'qrcode'

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const CODE_LENGTH = 6
export const DEFAULT_TTL_DAYS = 7
export const MIN_TTL_DAYS = 1
export const MAX_TTL_DAYS = 30
export const MAX_PAYLOAD_BYTES = 3_800_000
export const MAX_QUESTIONS = 1000
export const MAX_IMAGES = 60
export const MAX_NAME_LEN = 100

const CODE_RE = new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`)
const DATA_IMAGE_RE = /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml|bmp);base64,[A-Za-z0-9+/=\s]+$/i
const HTTP_URL_RE = /^https?:\/\/[^\s"'<>]+$/i
const KEY_PREFIX = 'deck:'

let defaultMemoryStore = null

export class HttpError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function generateCode() {
  const bytes = randomBytes(CODE_LENGTH)
  let out = ''
  for (let i = 0; i < CODE_LENGTH; i++) {
    out += CODE_ALPHABET[bytes[i] & 31]
  }
  return out
}

export function normalizeCode(raw) {
  let text = String(raw ?? '').trim()
  if (!text) return ''
  try {
    if (/^https?:\/\//i.test(text)) {
      const parsed = new URL(text)
      text = parsed.searchParams.get('id') || parsed.searchParams.get('code') || parsed.pathname.split('/').pop() || ''
    } else if (/[?&](id|code)=/i.test(text)) {
      const match = text.match(/[?&](?:id|code)=([^&#]+)/i)
      if (match) text = decodeURIComponent(match[1])
    }
  } catch {
    return ''
  }
  const cleaned = text.toUpperCase().replace(/[\s_-]+/g, '')
  return CODE_RE.test(cleaned) ? cleaned : ''
}

export function normalizeTtlDays(value) {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_TTL_DAYS
  return Math.max(MIN_TTL_DAYS, Math.min(MAX_TTL_DAYS, Math.round(num)))
}

function isSafeImageData(value) {
  if (typeof value !== 'string') return false
  const trimmed = value.trim()
  if (!trimmed || trimmed.length > MAX_PAYLOAD_BYTES) return false
  return DATA_IMAGE_RE.test(trimmed) || HTTP_URL_RE.test(trimmed)
}

export function validateDeckPayload(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'Dữ liệu bộ đề không hợp lệ.')
  }
  const name = String(body.name ?? '').trim().slice(0, MAX_NAME_LEN)
  if (!name) throw new HttpError(400, 'Thiếu tên bộ đề.')

  if (!Array.isArray(body.questions) || !body.questions.length) {
    throw new HttpError(400, 'Bộ đề cần có ít nhất 1 câu hỏi.')
  }
  if (body.questions.length > MAX_QUESTIONS) {
    throw new HttpError(400, `Bộ đề vượt quá giới hạn ${MAX_QUESTIONS} câu hỏi.`)
  }

  const rawImages = body.images && typeof body.images === 'object' && !Array.isArray(body.images) ? body.images : {}
  const imageEntries = Object.entries(rawImages)
  if (imageEntries.length > MAX_IMAGES) {
    throw new HttpError(400, `Mỗi mã chia sẻ chỉ hỗ trợ tối đa ${MAX_IMAGES} ảnh đính kèm.`)
  }
  const cleanImages = Object.create(null)
  for (const [k, v] of imageEntries) {
    if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue
    const key = String(k).trim()
    if (!key || key.length > 140) throw new HttpError(400, 'Tên khóa ảnh không hợp lệ.')
    if (typeof v === 'string' && v.trim().length > MAX_PAYLOAD_BYTES) {
      throw new HttpError(413, 'Dung lượng bộ đề (kèm ảnh) vượt quá 3,8 MB. Hãy giảm bớt ảnh hoặc tách đề nhỏ hơn.')
    }
    if (!isSafeImageData(v)) throw new HttpError(400, `Ảnh “${key}” có định dạng không được hỗ trợ.`)
    cleanImages[key] = v.trim()
  }

  const usedAssets = new Set()
  const questions = body.questions.map((q, idx) => {
    const label = `Câu ${idx + 1}`
    if (!q || typeof q !== 'object') throw new HttpError(400, `${label} không hợp lệ.`)
    const text = String(q.text ?? '').trim()
    if (!text || text.length > 6000) throw new HttpError(400, `${label} thiếu nội dung hoặc quá dài.`)
    if (!Array.isArray(q.choices) || q.choices.length !== 4) {
      throw new HttpError(400, `${label} cần đủ 4 phương án trả lời.`)
    }
    const choices = q.choices.map((c, ci) => {
      const val = String(c ?? '').trim()
      if (!val || val.length > 1500) throw new HttpError(400, `${label} thiếu phương án ${ci + 1} hoặc quá dài.`)
      return val
    })
    const key = Number(q.key)
    if (!Number.isInteger(key) || key < 0 || key > 3) {
      throw new HttpError(400, `${label} có đáp án đúng không hợp lệ.`)
    }
    const explain = String(q.explain ?? '').trim().slice(0, 6000)
    let image = ''
    const rawImg = String(q.image ?? '').trim()
    if (rawImg) {
      if (rawImg.startsWith('asset:')) {
        const assetKey = rawImg.slice(6)
        if (!Object.prototype.hasOwnProperty.call(cleanImages, assetKey)) {
          throw new HttpError(400, `${label} tham chiếu ảnh không tồn tại (${assetKey}).`)
        }
        usedAssets.add(assetKey)
        image = rawImg
      } else if (isSafeImageData(rawImg)) {
        image = rawImg
      } else if (/^file:/i.test(rawImg) || /^[a-z]:[\\/]/i.test(rawImg)) {
        throw new HttpError(400, `${label} vẫn đang dùng đường dẫn ảnh trên ổ đĩa máy tính. Hãy chọn kèm thư mục ảnh trước khi chia sẻ.`)
      } else {
        throw new HttpError(400, `${label} có đường dẫn ảnh không thể chia sẻ lên web.`)
      }
    }
    return { text, choices, key, explain, image }
  })

  const images = {}
  for (const key of usedAssets) images[key] = cleanImages[key]

  const ttlDays = normalizeTtlDays(body.ttlDays)
  const ttlSeconds = ttlDays * 86400
  const payload = { name, questions, images }
  const sizeBytes = Buffer.byteLength(JSON.stringify(payload), 'utf8')
  if (sizeBytes > MAX_PAYLOAD_BYTES) {
    throw new HttpError(413, 'Dung lượng bộ đề (kèm ảnh) vượt quá 3,8 MB. Hãy giảm bớt ảnh hoặc tách đề nhỏ hơn.')
  }
  return { payload, ttlDays, ttlSeconds, sizeBytes }
}

export function buildQr(text) {
  const qr = QRCode.create(String(text), { errorCorrectionLevel: 'M' })
  const size = qr.modules.size
  const data = qr.modules.data
  let bits = ''
  for (let i = 0; i < data.length; i++) bits += data[i] ? '1' : '0'
  return { size, bits }
}

export function createUpstashStore(url, token) {
  const endpoint = url.replace(/\/+$/, '')
  async function exec(command) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(command)
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.error) {
      throw new HttpError(502, `Lỗi lưu trữ Redis: ${data.error || res.status}`)
    }
    return data.result
  }
  return {
    kind: 'upstash',
    async setIfAbsent(code, value, ttlSeconds) {
      const result = await exec(['SET', KEY_PREFIX + code, value, 'EX', String(ttlSeconds), 'NX'])
      return result === 'OK'
    },
    async get(code) {
      const value = await exec(['GET', KEY_PREFIX + code])
      if (typeof value !== 'string') return null
      const ttl = await exec(['TTL', KEY_PREFIX + code])
      return { value, ttlSeconds: Number.isFinite(Number(ttl)) ? Math.max(0, Number(ttl)) : 0 }
    },
    async del(code) {
      const n = await exec(['DEL', KEY_PREFIX + code])
      return Number(n) > 0
    }
  }
}

export function createMemoryStore(nowFn = () => Date.now()) {
  const map = new Map()
  function prune(key) {
    const entry = map.get(key)
    if (entry && entry.expiresAt <= nowFn()) {
      map.delete(key)
      return null
    }
    return entry || null
  }
  return {
    kind: 'memory',
    async setIfAbsent(code, value, ttlSeconds) {
      const key = KEY_PREFIX + code
      if (prune(key)) return false
      map.set(key, { value, expiresAt: nowFn() + ttlSeconds * 1000 })
      return true
    },
    async get(code) {
      const entry = prune(KEY_PREFIX + code)
      if (!entry) return null
      const ttlSeconds = Math.max(0, Math.ceil((entry.expiresAt - nowFn()) / 1000))
      return { value: entry.value, ttlSeconds }
    },
    async del(code) {
      return map.delete(KEY_PREFIX + code)
    }
  }
}

export function findRedisEnv(env = process.env) {
  let url = env.UPSTASH_REDIS_REST_URL || env.KV_REST_API_URL || ''
  let token = env.UPSTASH_REDIS_REST_TOKEN || env.KV_REST_API_TOKEN || ''
  if (!url || !token) {
    for (const key of Object.keys(env)) {
      const value = env[key]
      if (!value) continue
      if (!url && /(KV_REST_API_URL|REDIS_REST_URL)$/.test(key)) url = value
      if (!token && /(KV_REST_API_TOKEN|REDIS_REST_TOKEN)$/.test(key) && !/READ_ONLY/.test(key)) token = value
    }
  }
  return url && token ? { url, token } : null
}

export function getStore(env = process.env) {
  const found = findRedisEnv(env)
  const url = found?.url
  const token = found?.token
  if (url && token) return createUpstashStore(url, token)
  if (env.VERCEL || env.NODE_ENV === 'production') {
    throw new HttpError(
      503,
      'Chưa cấu hình Upstash Redis trên Vercel. Hãy gắn Upstash Redis (UPSTASH_REDIS_REST_URL và UPSTASH_REDIS_REST_TOKEN) rồi deploy lại.'
    )
  }
  defaultMemoryStore ??= createMemoryStore()
  return defaultMemoryStore
}

export async function readJsonBody(req, maxBytes = MAX_PAYLOAD_BYTES + 200_000) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') {
      if (Buffer.byteLength(req.body, 'utf8') > maxBytes) {
        throw new HttpError(413, 'Dữ liệu gửi lên vượt quá giới hạn cho phép (3,8 MB).')
      }
      try { return JSON.parse(req.body) } catch { throw new HttpError(400, 'JSON không hợp lệ.') }
    }
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        throw new HttpError(413, 'Dữ liệu gửi lên vượt quá giới hạn cho phép (3,8 MB).')
      }
      try { return JSON.parse(req.body.toString('utf8')) } catch { throw new HttpError(400, 'JSON không hợp lệ.') }
    }
    if (typeof req.body === 'object') {
      const size = Buffer.byteLength(JSON.stringify(req.body), 'utf8')
      if (size > maxBytes) {
        throw new HttpError(413, 'Dữ liệu gửi lên vượt quá giới hạn cho phép (3,8 MB).')
      }
      return req.body
    }
  }
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buf.length
    if (total > maxBytes) {
      throw new HttpError(413, 'Dữ liệu gửi lên vượt quá giới hạn cho phép (3,8 MB).')
    }
    chunks.push(buf)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (!raw.trim()) throw new HttpError(400, 'Thiếu dữ liệu gửi lên.')
  try {
    return JSON.parse(raw)
  } catch {
    throw new HttpError(400, 'JSON không hợp lệ.')
  }
}

export function resolveBaseUrl(req) {
  const host = String(req.headers?.['x-forwarded-host'] || req.headers?.host || '').split(',')[0].trim()
  if (!host) return 'http://127.0.0.1:8000'
  const isLocal = /^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(host)
  const proto = String(req.headers?.['x-forwarded-proto'] || (isLocal ? 'http' : 'https')).split(',')[0].trim()
  return `${proto}://${host}`
}

export function tokensEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false
  const ba = Buffer.from(a, 'utf8')
  const bb = Buffer.from(b, 'utf8')
  if (ba.length !== bb.length) return false
  return timingSafeEqual(ba, bb)
}

export function sendJson(res, status, data) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(data))
}

export function handleError(res, err) {
  if (err instanceof HttpError) {
    return sendJson(res, err.status, { error: err.message })
  }
  return sendJson(res, 500, { error: 'Đã xảy ra lỗi máy chủ.' })
}
