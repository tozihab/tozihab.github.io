// TOZIHAB: кэш для повторных визитов (ускорение, 2026-12-14). Берёт из кэша без сети только то, что под тем же адресом
// не меняется: куски сборки /_astro/* (в имени хэш, шрифты там же), логотипы /logos/*?v= и фото игроков live/faces/…?v=,
// закрытые дни архива live/archive/<srv>/<ГГГГ-ММ-ДД>.json (свежесть — 3 дня: сборщик может переписать день).
// HTML, live-данные со свежестью и /data/ — мимо: их ведёт браузер как обычно. Пустой или не 200 ответ (Pages иногда
// отдаёт 0 байт) в кэш не кладём. Выключить у всех: заменить этот файл на версию, где install → self.registration.unregister().
const CACHE = 'tz-static-v1'
const MAX = 600
const DAY_TTL = 3 * 86_400_000
const ARCHIVE_DAY = /^\/live\/archive\/[a-z]{2}\d{1,2}\/\d{4}-\d{2}-\d{2}\.json$/

self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (e) => {
  e.waitUntil(
    (async () => {
      for (const k of await caches.keys()) if (k.startsWith('tz-') && k !== CACHE) await caches.delete(k)
      await self.clients.claim()
    })(),
  )
})

function kind(u) {
  if (u.origin !== self.location.origin) return null
  const p = u.pathname
  if (p.startsWith('/_astro/')) return 'hash'
  if ((p.startsWith('/logos/') || p.startsWith('/live/faces/')) && u.searchParams.has('v')) return 'hash'
  if (ARCHIVE_DAY.test(p) && u.search === '') return 'day'
  return null
}

const fresh = (res, k) => k === 'hash' || Date.now() - Number(res.headers.get('x-tz-at') || 0) < DAY_TTL

async function keep(cache, req, res) {
  const body = await res.arrayBuffer()
  if (!body.byteLength) return
  const h = new Headers(res.headers)
  h.set('x-tz-at', String(Date.now()))
  await cache.put(req, new Response(body, { status: 200, statusText: 'OK', headers: h }))
  const keys = await cache.keys()
  for (const old of keys.slice(0, Math.max(0, keys.length - MAX))) await cache.delete(old)
}

self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || req.headers.has('range')) return
  const u = new URL(req.url)
  const k = kind(u)
  if (!k) return
  e.respondWith(
    (async () => {
      const cache = await caches.open(CACHE)
      const hit = await cache.match(req, { ignoreVary: true })
      if (hit && fresh(hit, k)) return hit
      try {
        const res = await fetch(req)
        if (res.status === 200 && res.type === 'basic') e.waitUntil(keep(cache, req, res.clone()).catch(() => {}))
        return res
      } catch (err) {
        if (hit) return hit
        throw err
      }
    })(),
  )
})
