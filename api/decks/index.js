import { randomBytes } from 'node:crypto'
import {
  DEFAULT_TTL_DAYS,
  MAX_PAYLOAD_BYTES,
  MAX_TTL_DAYS,
  MIN_TTL_DAYS,
  HttpError,
  buildQr,
  generateCode,
  getStore,
  handleError,
  readJsonBody,
  resolveBaseUrl,
  sendJson,
  validateDeckPayload
} from '../_lib/store.js'

export function createDecksHandler(storeFactory = getStore) {
  return async function handler(req, res) {
    try {
      if (req.method === 'GET') {
        const hasRedis = Boolean(
          (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) ||
          (process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN)
        )
        return sendJson(res, 200, {
          ok: true,
          storage: hasRedis ? 'upstash' : process.env.VERCEL ? 'unconfigured' : 'memory',
          defaultTtlDays: DEFAULT_TTL_DAYS,
          minTtlDays: MIN_TTL_DAYS,
          maxTtlDays: MAX_TTL_DAYS,
          maxPayloadBytes: MAX_PAYLOAD_BYTES
        })
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'GET, POST')
        return sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' })
      }
      const body = await readJsonBody(req)
      const { payload, ttlDays, ttlSeconds, sizeBytes } = validateDeckPayload(body)
      const store = storeFactory()
      const createdAt = Date.now()
      const expiresAt = createdAt + ttlSeconds * 1000
      const manageToken = randomBytes(16).toString('hex')
      const record = JSON.stringify({
        ...payload,
        createdAt,
        expiresAt,
        manageToken
      })

      let code = ''
      for (let attempt = 0; attempt < 6; attempt++) {
        const candidate = generateCode()
        if (await store.setIfAbsent(candidate, record, ttlSeconds)) {
          code = candidate
          break
        }
      }
      if (!code) {
        throw new HttpError(500, 'Không tạo được mã chia sẻ duy nhất. Hãy thử lại.')
      }

      const url = `${resolveBaseUrl(req)}/?id=${code}`
      const qr = buildQr(url)
      return sendJson(res, 201, {
        code,
        url,
        createdAt,
        expiresAt,
        ttlDays,
        sizeBytes,
        manageToken,
        storage: store.kind,
        qr
      })
    } catch (err) {
      return handleError(res, err)
    }
  }
}

export default createDecksHandler()
