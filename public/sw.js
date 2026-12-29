// public/sw.js — offline-tuki, jotta sovellus aukeaa ja toimii huonolla tai
// olemattomalla kuuluvuudella työmaalla, kunhan se on avattu kerran netissä.
//
// - Asennuksessa ladataan heti koko sovellus puhelimeen (sivu + kaikki paketit
//   precache.json-listasta, myös PDF- ja Excel-kirjastot ja UKKO-pohja).
// - Sivun avaus: verkko ensin, mutta enintään NAV_TIMEOUT ms. Jos verkkoa ei ole
//   tai se on niin heikko, ettei vastausta tule, avataan puhelimeen tallennettu
//   versio. Kaikki osoitteet (/?tyoajat, /?valvomo …) käyttävät samaa sivua.
// - Supabase-data (vain lukukyselyt): verkko ensin aikarajalla, varalla
//   viimeksi haettu vastaus. Kirjautumista (/auth/) ja funktioita ei välimuistiteta.

const CACHE_VERSION = 'v20'
const CACHE_NAME = `korpnex-tyoturvallisuus-${CACHE_VERSION}`
const SHELL = '/'
const NAV_TIMEOUT = 3500
const DATA_TIMEOUT = 8000

async function precache() {
  const cache = await caches.open(CACHE_NAME)
  // Sivu itse
  try {
    const res = await fetch(SHELL, { cache: 'no-store' })
    if (res.ok) await cache.put(SHELL, res)
  } catch { /* ei verkkoa asennuksessa → tallennetaan myöhemmin */ }
  // Kaikki paketit ja tiedostot (yksi kerrallaan, ettei yksi virhe kaada kaikkea)
  try {
    const res = await fetch('/precache.json', { cache: 'no-store' })
    if (!res.ok) return
    const { files = [] } = await res.json()
    await Promise.all(files.map(async f => {
      if (await cache.match(f)) return
      try {
        const r = await fetch(f, { cache: 'no-store' })
        if (r.ok) await cache.put(f, r)
      } catch { /* jää myöhemmälle */ }
    }))
  } catch { /* ei listaa (esim. kehitystila) */ }
}

self.addEventListener('install', event => {
  event.waitUntil(precache().finally(() => self.skipWaiting()))
})

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('korpnex-tyoturvallisuus-') && k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

// Sovelluksen omat tiedostot (JS/CSS/kuvat/fontit): Vite-buildissa nimet ovat
// sisältöhajautettuja, joten välimuistista lukeminen on turvallista.
async function cacheFirst(req) {
  const cached = await caches.match(req, { ignoreVary: true })
  if (cached) return cached
  try {
    const res = await fetch(req)
    if (res.ok) { const cache = await caches.open(CACHE_NAME); cache.put(req, res.clone()) }
    return res
  } catch (e) {
    return Response.error()
  }
}

// Verkko ensin aikarajalla; jos aikaraja täyttyy, käytetään tallennettua ja
// verkkopyyntö päivittää tallennetun taustalla, kun se joskus valmistuu.
function networkFirst(req, timeout, fallback, alsoStoreAs) {
  return new Promise(resolve => {
    let done = false
    const finish = r => { if (!done && r) { done = true; resolve(r) } }
    const fromCache = async () => (await caches.match(req, { ignoreVary: true })) || (fallback ? await caches.match(fallback) : null)

    const net = fetch(req).then(async res => {
      if (res.ok) {
        const cache = await caches.open(CACHE_NAME)
        await cache.put(req, res.clone())
        if (alsoStoreAs) await cache.put(alsoStoreAs, res.clone())
      }
      return res
    })

    const timer = setTimeout(async () => { finish(await fromCache()) }, timeout)
    net.then(res => { clearTimeout(timer); finish(res) })
      .catch(async () => {
        clearTimeout(timer)
        const c = await fromCache()
        if (c) finish(c)
        else if (!done) { done = true; resolve(Response.error()) }
      })
  })
}

self.addEventListener('fetch', event => {
  const req = event.request
  if (req.method !== 'GET') return // kirjoituksia ei välimuistiteta

  const url = new URL(req.url)

  if (req.mode === 'navigate' && url.origin === self.location.origin) {
    // Sama sivu kaikille osoitteille → tallennetaan myös perusosoitteeseen
    event.respondWith(networkFirst(req, NAV_TIMEOUT, SHELL, SHELL))
    return
  }
  if (url.origin === self.location.origin) {
    if (url.pathname === '/precache.json') return
    event.respondWith(cacheFirst(req))
    return
  }
  if (url.hostname.endsWith('.supabase.co') && !url.pathname.startsWith('/auth/') && !url.pathname.startsWith('/functions/')) {
    event.respondWith(networkFirst(req, DATA_TIMEOUT))
    return
  }
})
