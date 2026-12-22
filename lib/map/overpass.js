// OSM Overpass helpers for the Sports field/court finder.
// Free + libre data (OpenStreetMap, ODbL — attribution required). All requests
// run server-side from the /api/map/* route, never the client.
// Tag parsing, descriptive unnamed-place labels and coordinate checks adapt
// BEV's pure sportsCatalog.mjs / osmSportsPlaces.mjs helpers at
// e8d02345dc3f019aa98913beee1aedf708227586 (feat/bev-sports-pickup).
// Keep this blog's point IDs and MapExplorer contract; no extra network calls.

export const OVERPASS_ENDPOINT =
  process.env.OSM_OVERPASS_ENDPOINT || 'https://overpass-api.de/api/interpreter'

// Map raw OSM `sport=*` values onto our display categories (id, label, color, glyph).
const SPORT_STYLE = {
  soccer: { id: 'soccer', label: 'Soccer', color: '#10b981', glyph: '⚽' },
  basketball: { id: 'basketball', label: 'Basketball', color: '#f97316', glyph: '🏀' },
  baseball: {
    id: 'baseball-softball',
    label: 'Baseball / Softball',
    color: '#f59e0b',
    glyph: '⚾',
  },
  softball: {
    id: 'baseball-softball',
    label: 'Baseball / Softball',
    color: '#f59e0b',
    glyph: '⚾',
  },
  tennis: { id: 'tennis', label: 'Tennis', color: '#84cc16', glyph: '🎾' },
  volleyball: { id: 'volleyball', label: 'Volleyball', color: '#06b6d4', glyph: '🏐' },
  american_football: { id: 'football', label: 'Football', color: '#8b5cf6', glyph: '🏈' },
  pickleball: { id: 'pickleball', label: 'Pickleball', color: '#14b8a6', glyph: '🏓' },
  badminton: { id: 'badminton', label: 'Badminton', color: '#06b6d4', glyph: '🏸' },
  table_tennis: { id: 'table-tennis', label: 'Table tennis', color: '#f97316', glyph: '🏓' },
  handball: { id: 'handball', label: 'Handball', color: '#8b5cf6', glyph: '🤾' },
  futsal: { id: 'soccer', label: 'Soccer', color: '#10b981', glyph: '⚽' },
  beachvolleyball: { id: 'volleyball', label: 'Volleyball', color: '#06b6d4', glyph: '🏐' },
  cricket: { id: 'cricket', label: 'Cricket', color: '#65a30d', glyph: '🏏' },
  rugby: { id: 'rugby', label: 'Rugby', color: '#b45309', glyph: '🏉' },
  rugby_union: { id: 'rugby', label: 'Rugby', color: '#b45309', glyph: '🏉' },
  rugby_league: { id: 'rugby', label: 'Rugby', color: '#b45309', glyph: '🏉' },
}
const OTHER_STYLE = { id: 'other', label: 'Other', color: '#64748b', glyph: '📍' }
const COURT_SPORTS = new Set([
  'basketball',
  'tennis',
  'volleyball',
  'pickleball',
  'badminton',
  'handball',
])
const FIELD_SPORTS = new Set(['soccer', 'football', 'baseball-softball', 'cricket', 'rugby'])
const OSM_TYPES = new Set(['node', 'way', 'relation'])

// A bounding box is south,west,north,east: four numbers and nothing else. The value arrives from the
// address bar, so anything that is not four numbers is replaced by the default box. Without this
// check a visitor could write their own Overpass query into ours.
const BBOX = /^-?\d{1,3}(\.\d{1,8})?(,-?\d{1,3}(\.\d{1,8})?){3}$/
export function boundingBox(value, fallback) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!BBOX.test(text)) return fallback
  const [south, west, north, east] = text.split(',').map(Number)
  if (south < -90 || north > 90 || west < -180 || east > 180 || south > north) return fallback
  return text
}

export function buildSportsQuery(bbox) {
  // bbox = "south,west,north,east"
  const safe = boundingBox(bbox, '29.58,-82.45,29.72,-82.28')
  return `[out:json][timeout:25];nwr["leisure"~"pitch|sports_centre|stadium"](${safe});out center tags;`
}

function sportsFromTag(value) {
  if (typeof value !== 'string') return []
  // OSM multi-sport venues stay one point, with all distinct sport categories.
  return [
    ...new Set(
      value
        .toLowerCase()
        .split(/[;,]/)
        .map((part) => part.trim().replace(/\s+/g, '_'))
    ),
  ].filter((part) => /^[a-z0-9_]{2,40}$/.test(part))
}

function stylesForSports(sports) {
  const styles = new Map()
  for (const sport of sports) {
    const style = SPORT_STYLE[sport] || OTHER_STYLE
    styles.set(style.id, style)
  }
  return styles.size ? [...styles.values()] : [OTHER_STYLE]
}

function descriptiveName(styles, leisure) {
  const known = styles.filter((style) => style.id !== 'other')
  const labels = known.map((style) => style.label).join(' / ')
  if (leisure === 'stadium') return labels ? `${labels} stadium` : 'Sports stadium'
  if (leisure === 'sports_centre') return labels ? `${labels} sports center` : 'Sports center'
  if (!labels) return 'Sports facility'
  const noun = known.every((style) => COURT_SPORTS.has(style.id))
    ? 'court'
    : known.every((style) => FIELD_SPORTS.has(style.id))
    ? 'field'
    : known.every((style) => style.id === 'table-tennis')
    ? 'table'
    : 'facility'
  return `${labels} ${noun}`
}

function coordinate(value, limit) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const number = Number(value)
  return Number.isFinite(number) && Math.abs(number) <= limit ? number : null
}

// Normalize an Overpass JSON response into the MapExplorer contract.
export function normalizeSportsFields(json) {
  const elements = Array.isArray(json && json.elements) ? json.elements : []
  const usedCategories = {}
  const points = []
  const seen = new Set()
  for (const el of elements) {
    if (!el || !OSM_TYPES.has(el.type) || !/^[1-9]\d*$/.test(String(el.id || ''))) continue
    const id = `${el.type}/${el.id}`
    if (seen.has(id)) continue
    const tags = el.tags || {}
    const lat = coordinate(el.lat ?? el.center?.lat, 90)
    const lng = coordinate(el.lon ?? el.center?.lon, 180)
    if (lat == null || lng == null) continue
    seen.add(id)
    const sports = sportsFromTag(tags.sport)
    const styles = stylesForSports(sports)
    const style = styles[0]
    const named = typeof tags.name === 'string' && tags.name.trim().length > 0
    const title = named ? tags.name.trim() : descriptiveName(styles, tags.leisure)
    for (const category of styles) usedCategories[category.id] = category
    const sportNames = sports.map((sport) => sport.replace(/_/g, ' ')).join(', ')
    points.push({
      id,
      title,
      lat,
      lng,
      category: style.id,
      categoryIds: styles.map((category) => category.id),
      named,
      blurb: named ? `${sportNames || 'Sports'} at ${title}.` : `${title} mapped in OpenStreetMap.`,
      facts: {
        Sport: sportNames || 'unspecified',
        Name: named ? '' : 'Descriptive label; unnamed in OpenStreetMap',
        Surface: tags.surface || '',
        Access: tags.access || '',
        Lit: tags.lit === 'yes' || tags.lit === 'no' ? tags.lit : '',
      },
      url: `https://www.openstreetmap.org/${el.type}/${el.id}`,
    })
  }
  return {
    categories: Object.values(usedCategories),
    points,
    meta: {
      attribution: 'Live data © OpenStreetMap contributors (ODbL) via Overpass.',
    },
  }
}
