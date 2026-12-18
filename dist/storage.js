const idbName = 'ontap.db.v1'
const idbStore = 'kv'
const idbKey = 'state'
const legacyStorageKey = 'ontap.quizzes.v1'
let idbPromise = null

function openQuizDb() {
  if (idbPromise) return idbPromise
  if (typeof indexedDB === 'undefined') return Promise.resolve(null)
  idbPromise = new Promise(resolve => {
    try {
      const req = indexedDB.open(idbName, 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains(idbStore)) db.createObjectStore(idbStore)
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => { idbPromise = null; resolve(null) }
    } catch {
      idbPromise = null
      resolve(null)
    }
  })
  return idbPromise
}

function idbGet(db) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(idbStore, 'readonly')
      const req = tx.objectStore(idbStore).get(idbKey)
      req.onsuccess = () => resolve(req.result ?? null)
      req.onerror = () => resolve(null)
    } catch {
      resolve(null)
    }
  })
}

function idbPut(db, data) {
  return new Promise(resolve => {
    try {
      const tx = db.transaction(idbStore, 'readwrite')
      tx.objectStore(idbStore).put(data, idbKey)
      tx.oncomplete = () => resolve(true)
      tx.onerror = () => resolve(false)
      tx.onabort = () => resolve(false)
    } catch {
      resolve(false)
    }
  })
}

export async function readStoredState() {
  const db = await openQuizDb()
  if (db) {
    const saved = await idbGet(db)
    if (Array.isArray(saved?.decks)) return saved
  }
  try {
    const raw = localStorage.getItem(legacyStorageKey)
    if (!raw) return null
    const saved = JSON.parse(raw)
    if (!Array.isArray(saved?.decks)) return null
    if (db) {
      idbPut(db, saved).then(ok => {
        if (ok) {
          try { localStorage.removeItem(legacyStorageKey) } catch {}
        }
      })
    }
    return saved
  } catch {
    return null
  }
}

export async function writeStoredState(data) {
  const db = await openQuizDb()
  if (db) {
    const ok = await idbPut(db, data)
    if (ok) {
      try { localStorage.removeItem(legacyStorageKey) } catch {}
      return true
    }
  }
  try {
    localStorage.setItem(legacyStorageKey, JSON.stringify(data))
    return true
  } catch {
    return false
  }
}
