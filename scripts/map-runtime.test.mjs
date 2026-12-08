import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

// Load the browser helpers as ESM without changing the blog's package type.
const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`
const root = new URL('../', import.meta.url)
const tst = await readFile(new URL('lib/map/tst.js', root), 'utf8')
const dataSource = await readFile(new URL('lib/map/data.js', root), 'utf8')
const data = await import(moduleUrl(dataSource.replace("'./tst'", JSON.stringify(moduleUrl(tst)))))
const runtime = await import(moduleUrl(await readFile(new URL('lib/map/runtime.js', root), 'utf8')))
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const response = (json, ok = true) => ({ ok, json: async () => json })

function fakeDom() {
  const elements = []
  const calls = []
  const win = {}
  const doc = {
    querySelector(selector) {
      const value = selector.match(/="([^"]+)"/)[1]
      return elements.find((element) => element.getAttribute('data-blog-maplibre') === value)
    },
    createElement(tag) {
      const attributes = new Map()
      return {
        tag,
        setAttribute(name, value) {
          attributes.set(name, value)
        },
        getAttribute(name) {
          return attributes.get(name)
        },
        remove() {
          const index = elements.indexOf(this)
          if (index >= 0) elements.splice(index, 1)
        },
      }
    },
    head: {
      appendChild(element) {
        elements.push(element)
      },
    },
  }
  const sdk = {
    getVersion: () => '4.7.1',
    Map: function Map() {},
    setWorkerUrl: (url) => calls.push(url),
  }
  const finish = () => {
    win.maplibregl = sdk
    elements.find((element) => element.tag === 'script')?.onload?.()
    elements.find((element) => element.tag === 'link')?.onload?.()
  }
  return {
    win,
    doc,
    sdk,
    elements,
    calls,
    finish,
    environment: () => ({ window: win, document: doc }),
  }
}

test('SDK callers share one load and await CSS before worker configuration', async () => {
  const dom = fakeDom()
  const load = runtime.createMapLibreLoader(dom.environment)
  const first = load()
  assert.equal(load(), first)
  assert.equal(dom.elements.length, 2)
  dom.win.maplibregl = dom.sdk
  dom.elements.find((element) => element.tag === 'script').onload()
  await Promise.resolve()
  assert.deepEqual(dom.calls, [], 'SDK alone must not start the map before CSS')
  dom.elements.find((element) => element.tag === 'link').onload()
  assert.equal(await first, dom.sdk)
  assert.deepEqual(dom.calls, ['/vendor/maplibre/4.7.1/maplibre-gl-csp-worker.js'])
  assert.equal(load(), first)
})

test('a failed stylesheet removes failed attempt assets and allows retry', async () => {
  const dom = fakeDom()
  const load = runtime.createMapLibreLoader(dom.environment)
  const first = load()
  dom.elements.find((element) => element.tag === 'link').onerror()
  await assert.rejects(first, /could not load/)
  assert.equal(dom.elements.length, 0)
  const retry = load()
  assert.notEqual(retry, first)
  dom.finish()
  assert.equal(await retry, dom.sdk)
})

test('a stalled SDK attempt times out and can be loaded later', async () => {
  const dom = fakeDom()
  const load = runtime.createMapLibreLoader(dom.environment, 5)
  await assert.rejects(load(), /too long/)
  assert.equal(dom.elements.length, 0)
  const retry = load()
  dom.finish()
  assert.equal(await retry, dom.sdk)
})

test('a loaded script tag with no valid SDK is replaced on retry', async () => {
  const dom = fakeDom()
  const stale = dom.doc.createElement('script')
  stale.setAttribute('data-blog-maplibre', 'js-4.7.1')
  stale.setAttribute('data-loaded', 'true')
  dom.doc.head.appendChild(stale)
  const promise = runtime.createMapLibreLoader(dom.environment)()
  assert.ok(!dom.elements.includes(stale))
  dom.finish()
  assert.equal(await promise, dom.sdk)
})

test('map lifecycle resizes visible hosts, recovers late styles and cleans up listeners', async () => {
  const eventTarget = () => {
    const listeners = new Map()
    return {
      listeners,
      addEventListener(name, handler) {
        listeners.set(name, handler)
      },
      removeEventListener(name) {
        listeners.delete(name)
      },
      emit(name, value) {
        listeners.get(name)?.(value)
      },
    }
  }
  const win = eventTarget()
  const doc = { ...eventTarget(), defaultView: win, visibilityState: 'visible' }
  const host = { ownerDocument: doc, clientWidth: 400, clientHeight: 300 }
  const frames = new Map()
  let frameId = 0
  let observerCallback
  let disconnected = false
  let resizes = 0
  const states = []
  win.requestAnimationFrame = (callback) => {
    frames.set(++frameId, callback)
    return frameId
  }
  win.cancelAnimationFrame = (id) => frames.delete(id)
  win.ResizeObserver = class {
    constructor(callback) {
      observerCallback = callback
    }
    observe() {}
    disconnect() {
      disconnected = true
    }
  }
  const map = {
    ...eventTarget(),
    getContainer: () => host,
    resize: () => resizes++,
    triggerRepaint() {},
  }
  map.on = map.addEventListener
  map.off = map.removeEventListener
  const flush = () => {
    const callbacks = [...frames.values()]
    frames.clear()
    callbacks.forEach((callback) => callback())
  }
  const watcher = runtime.watchMap(map, {
    timeoutMs: 5,
    onReady: () => states.push('ready'),
    onError: () => states.push('error'),
  })
  flush()
  assert.equal(resizes, 1)
  host.clientWidth = 0
  observerCallback()
  flush()
  assert.equal(resizes, 1)
  host.clientWidth = 700
  doc.emit('visibilitychange')
  flush()
  assert.equal(resizes, 2)
  await delay(15)
  assert.deepEqual(states, ['error'])
  map.emit('style.load')
  assert.deepEqual(states, ['error', 'ready'])
  watcher.destroy()
  assert.equal(disconnected, true)
  assert.equal(frames.size, 0)
  assert.equal(win.listeners.size + doc.listeners.size + map.listeners.size, 0)
})

test('zero coordinates and explicit TST identities survive; invalid points are discarded', () => {
  const result = data.normalizeMapData({
    points: [
      { title: 'Origin', lat: 0, lng: 0, tstKey: 'original@key', category: 'test' },
      { title: 'Duplicate', lat: 1, lng: 1, tstKey: 'original@key', category: 'test' },
      ...[
        [91, 0],
        [0, 181],
        [Infinity, 0],
        [0, NaN],
        [null, 0],
      ].map(([lat, lng]) => ({ title: 'Bad', lat, lng })),
    ],
  })
  assert.equal(result.points.length, 1)
  assert.equal(result.points[0].__key, 'original@key')
  assert.equal(result.points[0].lat, 0)
  assert.equal(result.categories[0].id, 'test')
})

test('empty live results stay empty and bundled lines remain unless explicitly cleared', () => {
  const line = {
    id: 'route',
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  }
  const result = data.normalizeMapData({ points: [] }, [{ id: 'places' }], [line])
  assert.deepEqual(result.points, [])
  assert.deepEqual(result.lines, [line])
  assert.deepEqual(data.normalizeMapData({ points: [], lines: [] }, [], [line]).lines, [])
})

test('only HTTP(S) source links can reach popup anchors', () => {
  for (const value of ['javascript:alert(1)', 'data:text/html,hello', 'file:///tmp/file', ''])
    assert.equal(data.safePointUrl(value), null)
  assert.equal(data.safePointUrl('https://example.com/source'), 'https://example.com/source')
  assert.equal(data.safePointUrl('/source', 'https://example.com'), 'https://example.com/source')
})

test('viewport queries are same-origin and bound legal coordinates without losing zero', () => {
  const bounds = { getSouth: () => -100, getWest: () => -200, getNorth: () => 0, getEast: () => 0 }
  const url = new URL(
    data.viewportUrl('/api/map?type=all', bounds, 'https://example.com'),
    'https://example.com'
  )
  assert.equal(url.searchParams.get('type'), 'all')
  assert.equal(url.searchParams.get('bbox'), '-90.000000,-180.000000,0.000000,0.000000')
  assert.throws(
    () => data.viewportUrl('https://other.example/api', bounds, 'https://example.com'),
    /same-origin/
  )
  assert.throws(
    () => data.viewportUrl('/api/map', { ...bounds, getEast: () => NaN }, 'https://example.com'),
    /invalid/
  )
})

test('nearby views share a cache key while outward bounds retain the entire viewport', () => {
  const makeBounds = ([south, west, north, east]) => ({
    getSouth: () => south,
    getWest: () => west,
    getNorth: () => north,
    getEast: () => east,
  })
  const area = [29.601231, -82.301231, 29.701231, -82.201231]
  const query = (coordinates) =>
    data.viewportUrl('/api/map', makeBounds(coordinates), 'https://example.com')
  assert.equal(query(area), query(area.map((value) => value + 0.00001)))
  for (const viewport of [area, [29.601231, -82.301231, 29.601631, -82.300831]]) {
    const box = new URL(query(viewport), 'https://example.com').searchParams
      .get('bbox')
      .split(',')
      .map(Number)
    const allowedExpansion = Math.min(0.01, (viewport[2] - viewport[0]) / 8) + 0.000001
    box.forEach((value, index) => {
      assert.ok(index < 2 ? value <= viewport[index] : value >= viewport[index])
      assert.ok(Math.abs(value - viewport[index]) <= allowedExpansion)
    })
  }
})

test('one multi-sport place belongs to either enabled category without duplicate points', () => {
  const { points, categories } = data.normalizeMapData({
    points: [
      {
        title: 'Shared court',
        lat: 0,
        lng: 0,
        category: 'basketball',
        categoryIds: ['basketball', 'tennis', 'tennis'],
      },
    ],
  })
  assert.equal(points.length, 1)
  assert.deepEqual(data.pointCategoryIds(points[0]), ['basketball', 'tennis'])
  assert.deepEqual(
    categories.map((category) => category.id),
    ['basketball', 'tennis']
  )
  const disabled = new Set(['basketball'])
  assert.ok(data.pointCategoryIds(points[0]).some((id) => !disabled.has(id)))
  disabled.add('tennis')
  assert.ok(!data.pointCategoryIds(points[0]).some((id) => !disabled.has(id)))
})

test('identical pending searches share one request without aborting each other', async () => {
  let finish
  let calls = 0
  let signal
  const loader = data.createViewportLoader({
    fetcher: (_url, options) => {
      calls++
      signal = options.signal
      return new Promise((resolve) => {
        finish = resolve
      })
    },
    onStart() {},
    onSuccess() {},
    onError() {
      assert.fail('Unexpected error')
    },
  })
  const first = loader.load('/same')
  assert.equal(loader.load('/same'), first)
  assert.equal(loader.load('/same', { reload: true }), first)
  assert.equal(calls, 1)
  assert.equal(signal.aborted, false)
  finish(response({ points: [] }))
  await first
  loader.destroy()
})

test('fresh viewport data is reused, expires, and can be manually revalidated', async () => {
  let clock = 0
  const requests = []
  const seen = []
  const loader = data.createViewportLoader({
    now: () => clock,
    fetcher: async (url, options) => {
      requests.push({ url, cache: options.cache })
      return response({ points: [], version: requests.length })
    },
    onStart() {},
    onSuccess: (json) => seen.push(json.version),
    onError() {
      assert.fail('Unexpected error')
    },
  })
  await loader.load('/area')
  clock = 59999
  await loader.load('/area')
  assert.equal(requests.length, 1)
  clock = 60000
  await loader.load('/area')
  await loader.load('/area', { reload: true })
  assert.deepEqual(seen, [1, 1, 2, 3])
  assert.deepEqual(
    requests.map((request) => request.cache),
    ['default', 'default', 'no-cache']
  )
  loader.destroy()
})

test('the viewport cache evicts least-recently-used areas and never retains failures', async () => {
  const requests = []
  let fail = false
  const loader = data.createViewportLoader({
    maxEntries: 2,
    fetcher: async (url) => {
      requests.push(url)
      return response(fail ? { error: 'unavailable', points: [] } : { points: [] })
    },
    onStart() {},
    onSuccess() {},
    onError() {},
  })
  for (const url of ['/a', '/b', '/a', '/c', '/a', '/b']) await loader.load(url)
  assert.deepEqual(requests, ['/a', '/b', '/c', '/b'])
  fail = true
  await loader.load('/b', { reload: true })
  await loader.load('/b')
  assert.equal(requests.length, 6)
  fail = false
  await loader.load('/b')
  await loader.load('/b')
  assert.equal(requests.length, 7, 'successful empty results are cached')
  loader.destroy()
})

test('HTTP and JSON errors use fallback, but a successful empty response is live data', async () => {
  for (const [reply, shouldSucceed] of [
    [response({ points: [] }), true],
    [response({ points: [] }, false), false],
    [response({ error: 'upstream failed', points: [] }), false],
    [response({}), false],
  ]) {
    const events = []
    const loader = data.createViewportLoader({
      fetcher: async () => reply,
      onStart() {},
      onSuccess: (json) => events.push(json),
      onError: () => events.push('error'),
    })
    await loader.load('/api/map')
    assert.deepEqual(events, shouldSucceed ? [{ points: [] }] : ['error'])
    loader.destroy()
  }
})

test('a superseded response cannot overwrite the latest viewport even if abort is ignored', async () => {
  const pending = []
  const results = []
  const loader = data.createViewportLoader({
    fetcher: (url, options) => new Promise((resolve) => pending.push({ url, options, resolve })),
    onStart() {},
    onSuccess: (json) => results.push(json),
    onError: () => results.push('error'),
  })
  const old = loader.load('/old')
  const current = loader.load('/current')
  assert.equal(pending[0].options.signal.aborted, true)
  pending[1].resolve(response({ points: [], version: 'current' }))
  await current
  pending[0].resolve(response({ points: [], version: 'old' }))
  await old
  assert.deepEqual(results, [{ points: [], version: 'current' }])
  loader.destroy()
})

test('timeout reports once and never accepts a late result from a fetch that ignores abort', async () => {
  let finish
  const results = []
  const loader = data.createViewportLoader({
    fetcher: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
    timeoutMs: 5,
    onStart() {},
    onSuccess: () => results.push('success'),
    onError: () => results.push('error'),
  })
  const request = loader.load('/slow')
  await delay(15)
  assert.deepEqual(results, ['error'])
  finish(response({ points: [] }))
  await request
  assert.deepEqual(results, ['error'])
  loader.destroy()
})

test('destroy aborts in-flight work and suppresses post-unmount updates', async () => {
  let finish
  let signal
  const results = []
  const loader = data.createViewportLoader({
    fetcher: (url, options) => {
      signal = options.signal
      return new Promise((resolve) => {
        finish = resolve
      })
    },
    onStart() {},
    onSuccess: () => results.push('success'),
    onError: () => results.push('error'),
  })
  const request = loader.load('/pending')
  loader.destroy()
  assert.equal(signal.aborted, true)
  finish(response({ points: [] }))
  await request
  assert.deepEqual(results, [])
})

test('line overlays update, remove stale sources, and reattach after a style reset', () => {
  const sources = new Map()
  const layers = new Map()
  const map = {
    getSource: (id) => sources.get(id),
    getLayer: (id) => layers.get(id),
    addSource(id, source) {
      sources.set(id, {
        ...source,
        setData(value) {
          this.data = value
        },
      })
    },
    addLayer(layer) {
      layers.set(layer.id, layer)
    },
    setPaintProperty(id, key, value) {
      layers.get(id).paint[key] = value
    },
    removeLayer(id) {
      layers.delete(id)
    },
    removeSource(id) {
      sources.delete(id)
    },
  }
  const line = {
    id: 'route',
    coordinates: [
      [0, 0],
      [1, 1],
    ],
  }
  let ids = data.syncLineOverlays(map, [line])
  assert.equal(sources.size, 1)
  ids = data.syncLineOverlays(map, [{ ...line, width: 5 }], ids)
  assert.equal(layers.get('blog-map-line-route').paint['line-width'], 5)
  sources.clear()
  layers.clear()
  ids = data.syncLineOverlays(map, [line], ids)
  assert.equal(layers.size, 1)
  data.syncLineOverlays(map, [], ids)
  assert.equal(layers.size, 0)
  assert.equal(sources.size, 0)
})
