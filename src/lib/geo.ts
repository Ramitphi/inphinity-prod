/**
 * Where Inphinity does not allow buying or creating. Shared by the Vercel middleware (`middleware.ts`), which tags each
 * visitor's country from Vercel's IP geolocation, and by the app, which turns buying and creating off for those
 * visitors (selling and redeeming stay open everywhere; see `gates`).
 *
 * Why: Coinbase tokenized stocks are "only available to persons in eligible jurisdictions outside of the U.S."
 * (docs.base.org), and the Stocks Maxxing FAQ says "projects that enable trading for US users are not eligible".
 * The sanctions list is conservative (comprehensively sanctioned countries and regions); review it with counsel.
 */

/** ISO 3166-1 alpha-2 codes. */
export const RESTRICTED_COUNTRIES: Record<string, string> = {
  // The United States and its territories
  US: 'the US', PR: 'the US', GU: 'the US', VI: 'the US', AS: 'the US', MP: 'the US', UM: 'the US',
  // The UK (Coinbase tokenized stocks are not offered there)
  GB: 'the UK',
  // Comprehensively sanctioned (OFAC). Syria is kept although most US sanctions on it were lifted in 2025.
  CU: 'a sanctioned country', IR: 'a sanctioned country', KP: 'a sanctioned country', SY: 'a sanctioned country',
}

/** Sanctioned regions inside otherwise allowed countries: ISO 3166-2 subdivision codes, without the country prefix. */
export const RESTRICTED_REGIONS: Record<string, string[]> = {
  // Crimea, Sevastopol, and the Donetsk and Luhansk oblasts (a superset of the so-called DNR and LNR)
  UA: ['43', '40', '14', '09'],
}

/** The cookie the middleware sets: `CC` or `CC-REGION`, e.g. `US-CA`, `UA-43`, `IN-MH`. */
export const GEO_COOKIE = 'inphinity_geo'

/** Why buying and creating are off for this location, or null when it is allowed (or the location is unknown). */
export function restriction(country?: string | null, region?: string | null): string | null {
  const cc = country?.trim().toUpperCase()
  if (!cc) return null
  if (RESTRICTED_COUNTRIES[cc]) return RESTRICTED_COUNTRIES[cc]
  const rg = region?.trim().toUpperCase()
  if (rg && RESTRICTED_REGIONS[cc]?.includes(rg)) return 'a sanctioned region'
  return null
}

/** Parses the cookie value `CC` or `CC-REGION`. */
export function parseGeo(value?: string | null): { country?: string, region?: string } {
  if (!value) return {}
  const [country, ...rest] = decodeURIComponent(value).split('-')
  return { country: country || undefined, region: rest.join('-') || undefined }
}

/**
 * The visitor's country as PostHog's own location properties (DECISIONS §35 update, 7 Dec 2026). PostHog's cookieless
 * mode removes the IP before its GeoIP lookup runs, so it never sets a country itself; we pass the one Vercel already
 * gave us for the eligibility gate. Country only: never the IP, and not the region.
 */
export function geoAnalyticsProps(geo: { country?: string }): Record<string, string> {
  const cc = geo.country?.trim().toUpperCase()
  if (!cc || !/^[A-Z]{2}$/.test(cc)) return {}
  let name: string | undefined
  try { name = new Intl.DisplayNames(['en'], { type: 'region' }).of(cc) } catch { /* no Intl.DisplayNames: code only */ }
  return name && name !== cc ? { $geoip_country_code: cc, $geoip_country_name: name } : { $geoip_country_code: cc }
}

/** The visitor's location from the middleware's cookie, in the browser. Empty in local dev (no middleware). */
export function browserGeo(): { country?: string, region?: string } {
  try {
    const hit = document.cookie.split('; ').find((c) => c.startsWith(`${GEO_COOKIE}=`))
    return parseGeo(hit?.slice(GEO_COOKIE.length + 1))
  } catch { return {} }
}

/**
 * What a visitor may do, per kind of action (review finding M-5, DECISIONS §20):
 * - `entry` (Buy and Create): not in a restricted place, and the self-attestation confirmed. When the location is
 *   unknown (no cookie: local dev, or Vercel had no country) the attestation is still required.
 * - `exit` (Sell and Redeem): always allowed, from every location and without the attestation, so nobody is ever
 *   locked into a position. Exits create no new exposure to the stocks.
 */
export type Gate = {
  ok: boolean
  /** Why the location is restricted ("the US"), or null. */
  blocked: string | null
  /** The country couldn't be detected. */
  unknown: boolean
  /** The attestation must be confirmed first (entry only). */
  needsAttestation: boolean
}

export function gates(geo: { country?: string, region?: string }, attested: boolean): { entry: Gate; exit: Gate } {
  const blocked = restriction(geo.country, geo.region)
  const unknown = !geo.country?.trim()
  return {
    entry: { ok: !blocked && attested, blocked, unknown, needsAttestation: !blocked && !attested },
    exit: { ok: true, blocked, unknown, needsAttestation: false },
  }
}

/**
 * The answer of `GET /api/geo` (api/geo.ts) for the iOS app, which has no middleware cookie: the restriction derived
 * from Vercel's geolocation request headers, and whether there was a country at all. The country itself is not sent.
 */
export type GeoAnswer = { blocked: string | null; unknown: boolean }

export function geoAnswer(headers: Headers): GeoAnswer {
  const country = headers.get('x-vercel-ip-country')?.trim()
  const region = headers.get('x-vercel-ip-country-region')?.trim()
  return { blocked: restriction(country, region), unknown: !country }
}
