import { keyForPoint } from './tst'

export function validCoordinates(lat, lng) {
  return Number.isFinite(lat) && Math.abs(lat) <= 90 && Number.isFinite(lng) && Math.abs(lng) <= 180
}

export function safePointUrl(value, origin) {
  if (typeof value !== 'string' || !value.trim()) return null
  try {
    const url = origin ? new URL(value, origin) : new URL(value)
    return ['https:', 'http:'].includes(url.protocol) ? url.href : null
  } catch {
    return null
  }
}

export function pointCategoryIds(point) {
  const primary = String(point.category || 'other')
  const others = Array.isArray(point.categoryIds)
    ? point.categoryIds.filter((id) => typeof id === 'string' && id)
    : []
  return [...new Set([primary, ...others])]
}

export function normalizeMapData(data = {}, fallbackCategories = [], fallbackLines = []) {
  const seen = new Set()
  const points = []
  for (const point of Array.isArray(data.points) ? data.points : []) {
    if (!point || !validCoordinates(point.lat, point.lng)) continue
    const key = String(keyForPoint(point))
    if (seen.has(key)) continue
    seen.add(key)
    points.push({
      ...point,
      category: String(point.category || 'other'),
      categoryIds: pointCategoryIds(point),
      __key: key,
    })
  }
  const categories = new Map()
  const supplied =
    Array.isArray(data.categories) && data.categories.length ? data.categories : fallbackCategories
  for (const category of supplied) {
    if (category && typeof category.id === 'string' && category.id)
      categories.set(category.id, category)
  }
  for (const point of points) {
    for (const id of point.categoryIds) {
      if (!categories.has(id)) {
        categories.set(id, {
          id,
          label: id === 'other' ? 'Other locations' : id,
          color: '#3b82f6',
          glyph: '📍',
        })
      }
    }
  }
  const lines = (Array.isArray(data.lines) ? data.lines : fallbackLines).filter(
    (line) =>
      line &&
      Array.isArray(line.coordinates) &&
      line.coordinates.length >= 2 &&
      line.coordinates.every(
        (coordinate) => Array.isArray(coordinate) && validCoordinates(coordinate[1], coordinate[0])
      )
  )
  return { categories: [...categories.values()], points, lines }
}

export function viewportUrl(endpoint, bounds, origin) {
  const url = new URL(endpoint, origin)
  if (url.origin !== origin) throw new Error('Map data must use a same-origin endpoint.')
  let coordinates = [bounds.getSouth(), bounds.getWest(), bounds.getNorth(), bounds.getEast()]
  if (!coordinates.every(Number.isFinite)) throw new Error('The map viewport is invalid.')
  // A low-zoom viewport may extend beyond the world's legal coordinate range.
  const clamp = (value, limit) => Math.max(-limit, Math.min(limit, value))
  coordinates = coordinates.map((value, index) => clamp(value, index % 2 ? 180 : 90))
  const [south, west, north, east] = coordinates
  if (south > north || west > east) throw new Error('The map viewport is invalid.')
  // Nearby views share a URL/cache entry. Expand outwards so no visible area is
  // lost, using a finer grid at street zoom instead of a fixed large cell.
  const maximumStep = Math.min(0.01, Math.max(0.000001, Math.min(north - south, east - west) / 8))
  const magnitude = 10 ** Math.floor(Math.log10(maximumStep))
  const step = magnitude * (maximumStep / magnitude >= 5 ? 5 : maximumStep / magnitude >= 2 ? 2 : 1)
  url.searchParams.set(
    'bbox',
    coordinates
      .map((value, index) => {
        const snapped = (index < 2 ? Math.floor(value / step) : Math.ceil(value / step)) * step
        return clamp(snapped, index % 2 ? 180 : 90).toFixed(6)
      })
      .join(',')
  )
  return url.pathname + url.search
}

// Aborting helps the network; checking request identity also protects against
// providers that finish an older response after the browser has cancelled it.
export function createViewportLoader({
  onStart,
  onSuccess,
  onError,
  fetcher = fetch,
  timeoutMs = 15000,
  cacheTtlMs = 60000,
  maxEntries = 16,
  now = Date.now,
}) {
  const cache = new Map()
  let current = null
  let disposed = false
  const cancel = () => {
    if (!current) return
    clearTimeout(current.timer)
    current.controller.abort()
    current = null
  }
  return {
    load(url, { reload = false } = {}) {
      if (disposed) return Promise.resolve()
      // A click or repeated move event must not restart the same pending query.
      if (current?.url === url) return current.promise
      cancel()
      const cached = cache.get(url)
      if (!reload && cached && now() - cached.savedAt < cacheTtlMs) {
        cache.delete(url)
        cache.set(url, cached)
        onSuccess(cached.json)
        return Promise.resolve()
      }
      cache.delete(url)
      const request = { url, controller: new AbortController(), timer: null, promise: null }
      current = request
      onStart()
      request.timer = setTimeout(() => {
        request.controller.abort()
        if (!disposed && current === request) {
          current = null
          onError()
        }
      }, timeoutMs)
      request.promise = (async () => {
        try {
          const response = await fetcher(url, {
            signal: request.controller.signal,
            headers: { Accept: 'application/json' },
            cache: reload ? 'no-cache' : 'default',
          })
          if (!response.ok) throw new Error('The map data request failed.')
          const json = await response.json()
          if (!json || json.error || !Array.isArray(json.points))
            throw new Error('The map data response is unavailable.')
          if (!disposed && current === request && !request.controller.signal.aborted) {
            cache.set(url, { json, savedAt: now() })
            while (cache.size > maxEntries) cache.delete(cache.keys().next().value)
            onSuccess(json)
          }
        } catch {
          if (!disposed && current === request) onError()
        } finally {
          clearTimeout(request.timer)
          if (current === request) current = null
        }
      })()
      return request.promise
    },
    cancel,
    destroy() {
      disposed = true
      cancel()
      cache.clear()
    },
  }
}

// Remove obsolete overlays as well as adding them. Re-run after style.load:
// setStyle removes application sources and layers along with the old basemap.
export function syncLineOverlays(map, lines, previous = new Set()) {
  const next = new Set()
  for (const [index, line] of lines.entries()) {
    const id = `blog-map-line-${line.id || index}`
    if (next.has(id)) continue
    next.add(id)
    const feature = {
      type: 'Feature',
      properties: {},
      geometry: { type: 'LineString', coordinates: line.coordinates },
    }
    const source = map.getSource(id)
    if (source) source.setData(feature)
    else map.addSource(id, { type: 'geojson', data: feature })
    const paint = {
      'line-color': line.color || '#9ca3af',
      'line-width': Number.isFinite(line.width) && line.width > 0 ? line.width : 3,
      'line-opacity': 0.75,
      'line-dasharray': line.dashed === false ? [1] : [2, 1.5],
    }
    if (!map.getLayer(id))
      map.addLayer({
        id,
        type: 'line',
        source: id,
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint,
      })
    else
      Object.entries(paint).forEach(([property, value]) =>
        map.setPaintProperty(id, property, value)
      )
  }
  for (const id of previous) {
    if (next.has(id)) continue
    if (map.getLayer(id)) map.removeLayer(id)
    if (map.getSource(id)) map.removeSource(id)
  }
  return next
}
