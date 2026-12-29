// src/supabaseClient.js
//
// Korpnex Työturvallisuus -- Supabase-projekti (eu-west-1, Ireland).
// Publishable key on turvallinen selaimessa (RLS + policyt hoitavat rajaukset,
// ks. supabase/schema.sql) -- jos joskus perustat kokonaan uuden projektin
// tälle sovellukselle, päivitä molemmat rivit Project Settings -> API:sta.
//
// Offline-tuki:
// - Kirjautumisen tunniste (access token) vanhenee tunnissa. Ilman verkkoa sitä ei
//   saa uusittua, jolloin Supabase yrittäisi uusia ~25 s ennen kuin luovuttaa.
//   Kun puhelin on offline, uusintaa ei yritetä lainkaan (vastaus heti), ja kun
//   verkko palaa, uusinta tehdään saman tien.
// - Jos käyttäjä on kirjautunut mutta tunnistetta ei saatu uusittua, kyselyitä ei
//   lähetetä ilman tunnistetta (ne palauttaisivat tyhjää / hylättäisiin).
// - Ilman verkkoa lukukysely saa heti viimeksi haetun vastauksen puhelimen
//   välimuistista, muut saavat heti verkkovirheen, jolloin muutokset jäävät
//   jonoon odottamaan yhteyttä.
import { createClient, AuthRetryableFetchError } from '@supabase/supabase-js'

const SUPABASE_URL = 'https://cehvvgwnfdvxocsqohux.supabase.co'
const SUPABASE_KEY = 'sb_publishable_hYQ8YBZSd37LPVSSbhL9tg_iBDqOD3_'
const AUTH_STORAGE_KEY = 'sb-cehvvgwnfdvxocsqohux-auth-token'

const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

// Puhelimeen tallennettu istunto (myös vanhentunut). Supabase poistaa sen itse,
// jos istunto on oikeasti päättynyt (uloskirjautuminen, mitätöity tunnus).
export function storedSession() {
  try {
    const s = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) || 'null')
    return s && s.access_token && s.refresh_token && s.user ? s : null
  } catch { return null }
}

// Vastaus, kun verkkoa ei ole: viimeksi haettu (lukukyselyt) tai heti virhe.
// Virhe annetaan valmiina vastauksena eikä heitettynä, koska Supabase yrittäisi
// heitettyä verkkovirhettä uudelleen useita sekunteja. Viestissä on "Failed to
// fetch", joten sovellus tunnistaa sen verkkovirheeksi (muutokset jonoon).
async function cachedOrOffline(url, method) {
  if (method === 'GET' && typeof caches !== 'undefined') {
    const hit = await caches.match(url, { ignoreVary: true }).catch(() => null)
    if (hit) return hit
  }
  return new Response(JSON.stringify({ message: 'TypeError: Failed to fetch (ei verkkoyhteyttä)', code: '', details: '', hint: '' }), {
    status: 599, statusText: 'Offline', headers: { 'Content-Type': 'application/json' },
  })
}

async function offlineAwareFetch(input, init) {
  const url = typeof input === 'string' ? input : input?.url || String(input)
  if (url.includes('/auth/v1/')) return fetch(input, init)
  const method = String(init?.method || (typeof input === 'object' && input?.method) || 'GET').toUpperCase()
  if (isOffline()) return cachedOrOffline(url, method)
  if (storedSession()) {
    const headers = new Headers(init?.headers || (typeof input === 'object' && input?.headers) || undefined)
    const auth = headers.get('Authorization') || ''
    if (!/^Bearer eyJ/.test(auth)) return cachedOrOffline(url, method)
  }
  return fetch(input, init)
}

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, { global: { fetch: offlineAwareFetch } })

// Tunnisteen uusinta: offline → vastaus heti (istunto säilyy puhelimessa)
const auth = sb.auth
if (typeof auth._refreshAccessToken === 'function') {
  const original = auth._refreshAccessToken.bind(auth)
  auth._refreshAccessToken = async refreshToken => {
    if (isOffline()) return { data: { session: null, user: null }, error: new AuthRetryableFetchError('Ei verkkoyhteyttä', 0) }
    return original(refreshToken)
  }
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    auth.lastRefreshFailure = null // offline-aikainen epäonnistuminen ei estä uusintaa
    auth.getSession().catch(() => {})
  })
}
