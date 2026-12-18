import {
  HttpError,
  buildQr,
  getStore,
  handleError,
  normalizeCode,
  resolveBaseUrl,
  sendJson,
  tokensEqual
} from '../_lib/store.js'

export function createDeckByIdHandler(storeFactory = getStore) {
  return async function handler(req, res) {
    try {
      const rawId = req.query?.id ?? new URL(req.url || '/', 'http://localhost').pathname.split('/').pop()
      const code = normalizeCode(rawId)
      if (!code) {
        throw new HttpError(400, 'Mã ID không hợp lệ. Mã gồm 6 ký tự chữ và số.')
      }

      if (req.method === 'GET') {
        const store = storeFactory()
        const found = await store.get(code)
        if (!found) {
          throw new HttpError(404, 'Mã không tồn tại hoặc đã hết hạn.')
        }
        let parsed
        try {
          parsed = JSON.parse(found.value)
        } catch {
          throw new HttpError(500, 'Dữ liệu bộ đề bị lỗi.')
        }
        const url = `${resolveBaseUrl(req)}/?id=${code}`
        return sendJson(res, 200, {
          code,
          url,
          qr: buildQr(url),
          name: parsed.name,
          questions: parsed.questions,
          images: parsed.images || {},
          createdAt: parsed.createdAt,
          expiresAt: parsed.expiresAt,
          ttlSeconds: found.ttlSeconds
        })
      }

      if (req.method === 'DELETE') {
        const token = String(req.headers?.['x-manage-token'] || '').trim()
        if (!token) {
          throw new HttpError(403, 'Thiếu khóa xác thực để hủy mã chia sẻ.')
        }
        const store = storeFactory()
        const found = await store.get(code)
        if (!found) {
          return sendJson(res, 200, { deleted: true })
        }
        let parsed
        try {
          parsed = JSON.parse(found.value)
        } catch {
          parsed = {}
        }
        if (!tokensEqual(token, parsed.manageToken)) {
          throw new HttpError(403, 'Không có quyền hủy mã chia sẻ này.')
        }
        await store.del(code)
        return sendJson(res, 200, { deleted: true })
      }

      res.setHeader('Allow', 'GET, DELETE')
      return sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' })
    } catch (err) {
      return handleError(res, err)
    }
  }
}

export default createDeckByIdHandler()
