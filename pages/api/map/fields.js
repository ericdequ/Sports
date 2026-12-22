// Live sports field/court data for the Sports map.
// Proxies OpenStreetMap Overpass (free, libre, ODbL) server-side and returns the
// MapExplorer contract: { meta, categories, points }. Edge-cached so we respect
// Overpass rate limits. The client falls back to the bundled fixture on failure.
import { OVERPASS_ENDPOINT, buildSportsQuery, normalizeSportsFields } from '@/lib/map/overpass'

export default async function handler(req, res) {
  const bbox = req.query.bbox // "south,west,north,east"
  // Four numbers and nothing else. Text from the address bar must never become part of the
  // request this route sends on.
  if (bbox !== undefined && !/^-?\d{1,3}(\.\d{1,8})?(,-?\d{1,3}(\.\d{1,8})?){3}$/.test(String(bbox))) {
    res.setHeader('Cache-Control', 'no-store')
    return res.status(400).json({ error: 'bbox must be four numbers', points: [] })
  }
  // Bound queueing, network transfer, and JSON parsing to one request budget.
  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), 12000)
  try {
    const upstream = await fetch(OVERPASS_ENDPOINT, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        // Overpass requires a descriptive User-Agent or returns 406.
        'User-Agent': 'sportstips-map/1.0 (https://www.sportstips.org)',
        Accept: 'application/json',
      },
      body: 'data=' + encodeURIComponent(buildSportsQuery(bbox)),
    })
    if (!upstream.ok) throw new Error('overpass ' + upstream.status)
    const json = await upstream.json()
    // Overpass can return HTTP 200 with a runtime error or partial results.
    if (json && json.remark) throw new Error('overpass: ' + json.remark)
    if (!json || !Array.isArray(json.elements)) throw new Error('overpass invalid response')
    const normalized = normalizeSportsFields(json)
    res.setHeader(
      'Cache-Control',
      'public, max-age=60, s-maxage=86400, stale-while-revalidate=604800'
    )
    res.status(200).json(normalized)
  } catch (e) {
    // Signal failure with empty points so the client keeps the fixture.
    res.setHeader('Cache-Control', 'no-store')
    res.status(200).json({
      error: controller.signal.aborted ? 'overpass request timed out' : String(e.message || e),
      points: [],
    })
  } finally {
    clearTimeout(timeoutId)
  }
}
