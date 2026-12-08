const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const test = require('node:test')
const vm = require('node:vm')

const filename = path.join(__dirname, '../lib/map/overpass.js')
const source = readFileSync(filename, 'utf8').replace(/^export /gm, '')
const adapterModule = { exports: {} }
let networkCalls = 0
vm.runInNewContext(
  `${source}\nmodule.exports = { normalizeSportsFields, buildSportsQuery };`,
  {
    module: adapterModule,
    process: { env: {} },
    fetch() {
      networkCalls += 1
      throw new Error('The normalizer must remain pure')
    },
  },
  { filename }
)
const { normalizeSportsFields, buildSportsQuery } = adapterModule.exports
const normalize = (elements) => JSON.parse(JSON.stringify(normalizeSportsFields({ elements })))
const element = (tags = {}, overrides = {}) => ({
  type: 'way',
  id: 42,
  center: { lat: 29.65, lon: -82.34 },
  tags: { leisure: 'pitch', ...tags },
  ...overrides,
})

test('named venues retain their names, OSM IDs and primary categories', () => {
  const result = normalize([element({ name: 'Central Park Courts', sport: 'tennis' })])
  assert.equal(result.points.length, 1)
  const point = result.points[0]
  assert.equal(point.title, 'Central Park Courts')
  assert.equal(point.id, 'way/42')
  assert.equal(point.category, 'tennis')
  assert.deepEqual(point.categoryIds, ['tennis'])
  assert.equal(point.named, true)
  assert.equal(point.url, 'https://www.openstreetmap.org/way/42')
  assert.equal(point.tstKey, undefined, 'the existing shared TST helper continues to own the key')
})

test('unnamed courts receive an explicit descriptive label instead of being dropped', () => {
  const result = normalize([element({ sport: 'basketball', access: 'private', lit: 'no' })])
  assert.equal(result.points.length, 1)
  const point = result.points[0]
  assert.equal(point.title, 'Basketball court')
  assert.equal(point.named, false)
  assert.equal(point.facts.Name, 'Descriptive label; unnamed in OpenStreetMap')
  assert.equal(point.facts.Access, 'private')
  assert.equal(point.facts.Lit, 'no')
  assert.doesNotMatch(point.blurb, /public|free|available|open now/i)
})

test('semicolon and comma sports yield one venue with all unique filter categories', () => {
  const result = normalize([element({ sport: 'Basketball; tennis, Basketball ; pickleball' })])
  assert.equal(result.points.length, 1)
  assert.deepEqual(result.points[0].categoryIds, ['basketball', 'tennis', 'pickleball'])
  assert.equal(result.points[0].category, 'basketball')
  assert.deepEqual(
    result.categories.map((category) => category.id),
    ['basketball', 'tennis', 'pickleball']
  )
  assert.equal(result.points[0].facts.Sport, 'basketball, tennis, pickleball')
  assert.equal(result.points[0].title, 'Basketball / Tennis / Pickleball court')
})

test('sport aliases deduplicate categories without duplicating physical venues', () => {
  const venue = element({ sport: 'baseball;softball;BASEBALL' })
  const result = normalize([venue, venue])
  assert.equal(result.points.length, 1)
  assert.deepEqual(result.points[0].categoryIds, ['baseball-softball'])
  assert.equal(result.points[0].title, 'Baseball / Softball field')
})

test('zero coordinates take precedence over the element center', () => {
  const direct = normalize([element({ sport: 'soccer' }, { type: 'node', lat: 0, lon: 0 })])
  assert.equal(direct.points[0].lat, 0)
  assert.equal(direct.points[0].lng, 0)
  const center = normalize([element({ sport: 'tennis' }, { center: { lat: '0', lon: '0' } })])
  assert.equal(center.points[0].lat, 0)
  assert.equal(center.points[0].lng, 0)
})

test('missing, non-finite and out-of-range coordinates do not manufacture an origin point', () => {
  const invalid = [
    [null, null],
    ['', ''],
    [91, 0],
    [0, 181],
    [Infinity, 0],
    [0, NaN],
    [undefined, undefined],
  ]
  const result = normalize(
    invalid.map(([lat, lon], index) =>
      element({ sport: 'tennis' }, { id: index + 1, center: { lat, lon } })
    )
  )
  assert.deepEqual(result.points, [])
})

test('unknown or missing sports use honest facility labels and remain mappable', () => {
  const result = normalize([
    element({ sport: 'unrecognised_sport' }, { id: 1 }),
    element({ leisure: 'sports_centre', name: '   ' }, { id: 2 }),
    element({ leisure: 'stadium', sport: 'soccer' }, { id: 3 }),
  ])
  assert.deepEqual(
    result.points.map((point) => point.title),
    ['Sports facility', 'Sports center', 'Soccer stadium']
  )
  assert.equal(result.points[0].facts.Sport, 'unrecognised sport')
  assert.equal(result.points[1].facts.Sport, 'unspecified')
})

test('malformed element identities and payloads cannot become OSM source links', () => {
  assert.deepEqual(normalize('invalid').points, [])
  assert.deepEqual(
    normalize([null, element({}, { type: 'unknown' }), element({}, { id: '../bad' })]).points,
    []
  )
})

test('normalizing leaves input untouched and makes no extra provider requests', () => {
  const original = [element({ sport: 'table_tennis;badminton', name: 'Community Hall' })]
  const before = JSON.stringify(original)
  normalize(original)
  assert.equal(JSON.stringify(original), before)
  assert.equal(networkCalls, 0)
  assert.equal(
    buildSportsQuery('1,2,3,4'),
    '[out:json][timeout:25];nwr["leisure"~"pitch|sports_centre|stadium"](1,2,3,4);out center tags;'
  )
})
