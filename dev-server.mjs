import { createServer } from 'node:http'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import decksHandler from './api/decks/index.js'
import deckByIdHandler from './api/decks/[id].js'
import { getStore } from './api/_lib/store.js'

const root = fileURLToPath(new URL('.', import.meta.url))
const distDir = resolve(root, 'dist')
const port = Number(process.env.PORT || 8000)
const host = process.env.HOST || '127.0.0.1'

const envFile = join(root, '.env.local')
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)
    if (!match || process.env[match[1]]) continue
    process.env[match[1]] = match[2].replace(/^['"]|['"]$/g, '')
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ttf': 'font/ttf',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8'
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`)
  const pathname = url.pathname

  if (pathname === '/api/decks' || pathname === '/api/decks/') {
    return decksHandler(req, res)
  }
  const deckMatch = pathname.match(/^\/api\/decks\/([^/]+)$/)
  if (deckMatch) {
    let rawId
    try {
      rawId = decodeURIComponent(deckMatch[1])
    } catch {
      res.statusCode = 400
      res.setHeader('Content-Type', 'application/json; charset=utf-8')
      res.end(JSON.stringify({ error: 'Mã ID không hợp lệ.' }))
      return
    }
    req.query = { id: rawId }
    return deckByIdHandler(req, res)
  }

  let rel
  try {
    rel = pathname === '/' ? '/index.html' : decodeURIComponent(pathname)
  } catch {
    res.statusCode = 400
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('Bad request')
    return
  }
  const filePath = resolve(distDir, '.' + rel)
  const insideDist = filePath === distDir || filePath.startsWith(distDir + sep)
  if (!insideDist || !existsSync(filePath) || statSync(filePath).isDirectory()) {
    res.statusCode = 404
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.end('Not found')
    return
  }
  const ext = extname(filePath).toLowerCase()
  res.statusCode = 200
  res.setHeader('Content-Type', MIME[ext] || 'application/octet-stream')
  if (pathname === '/sw.js') res.setHeader('Cache-Control', 'no-cache')
  res.end(readFileSync(filePath))
})

server.listen(port, host, () => {
  const storeKind = getStore().kind
  console.log(`Trắc nghiệm dev server: http://${host}:${port} (storage: ${storeKind})`)
})
