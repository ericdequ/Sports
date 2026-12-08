import { useEffect, useMemo, useRef, useState } from 'react'
import { useTheme } from 'next-themes'
import { loadMapLibre, watchMap } from '@/lib/map/runtime'
import {
  createViewportLoader,
  normalizeMapData,
  pointCategoryIds,
  safePointUrl,
  syncLineOverlays,
  validCoordinates,
  viewportUrl,
} from '@/lib/map/data'

const STYLE_LIGHT =
  process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_URL || 'https://tiles.openfreemap.org/styles/positron'
const STYLE_DARK =
  process.env.NEXT_PUBLIC_MAPLIBRE_STYLE_DARK_URL || 'https://tiles.openfreemap.org/styles/dark'

function popupContent(point, category) {
  const root = document.createElement('div')
  root.style.cssText = 'max-width:250px;font-family:inherit;color:#111827'
  const append = (tag, text, css) => {
    const element = document.createElement(tag)
    element.textContent = String(text || '')
    element.style.cssText = css
    root.appendChild(element)
    return element
  }
  const label = append(
    'div',
    `${category.glyph || ''} ${category.label || point.category}`,
    'font-size:11px;font-weight:700'
  )
  label.style.color = category.color || '#3b82f6'
  append('div', point.title, 'font-size:15px;font-weight:700;margin:4px 0')
  append('p', point.blurb, 'font-size:12px;line-height:1.4;color:#4b5563')
  for (const [name, value] of Object.entries(point.facts || {})) {
    if (value != null && value !== '')
      append('div', `${name}: ${value}`, 'font-size:12px;margin-top:2px')
  }
  const href = safePointUrl(point.url, window.location.origin)
  if (href) {
    const link = append(
      'a',
      'Open source ↗',
      'display:inline-block;margin-top:8px;font-size:12px;font-weight:600;color:#2563eb'
    )
    link.href = href
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
  }
  return root
}

// The key gives a different endpoint its own request/map lifetime. Within a
// dataset, refreshes preserve disabled categories, including temporarily absent IDs.
export default function MapExplorer({ data }) {
  const identity = JSON.stringify([
    data.meta?.endpoint,
    data.meta?.title,
    data.meta?.center,
    data.meta?.zoom,
  ])
  return <MapExplorerView key={identity} data={data} />
}

function MapExplorerView({ data }) {
  const meta = data.meta || {}
  const endpoint = meta.endpoint || null
  const { resolvedTheme } = useTheme()
  const styleUrl = resolvedTheme === 'dark' ? STYLE_DARK : STYLE_LIGHT
  const center = meta.center || [0, 20]
  const latitude = validCoordinates(center[1], center[0]) ? center[1] : 20
  const longitude = validCoordinates(center[1], center[0]) ? center[0] : 0
  const zoom = Number.isFinite(meta.zoom) ? Math.max(0, Math.min(22, meta.zoom)) : 2
  const containerRef = useRef(null)
  const mapRef = useRef(null)
  const sdkRef = useRef(null)
  const lifecycleRef = useRef(null)
  const styleRef = useRef(styleUrl)
  const appliedStyleRef = useRef(null)
  const searchRef = useRef(null)
  const markersRef = useRef(new Map())
  const popupKeyRef = useRef(null)
  const lineIdsRef = useRef(new Set())
  const [ready, setReady] = useState(false)
  const [error, setError] = useState(null)
  const [attempt, setAttempt] = useState(0)
  const [live, setLive] = useState(null)
  const [source, setSource] = useState(endpoint ? 'sample' : 'fixture')
  const [dataError, setDataError] = useState(false)
  const [disabled, setDisabled] = useState(() => new Set())
  const { categories, points, lines } = useMemo(
    () => normalizeMapData(live === null ? data : live, data.categories || [], data.lines || []),
    [live, data]
  )
  const categoryMap = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories]
  )
  const visiblePoints = useMemo(
    () => points.filter((point) => pointCategoryIds(point).some((id) => !disabled.has(id))),
    [points, disabled]
  )

  useEffect(() => {
    styleRef.current = styleUrl
    const map = mapRef.current
    if (!map || appliedStyleRef.current === styleUrl) return
    appliedStyleRef.current = styleUrl
    lifecycleRef.current?.beginStyleLoad()
    try {
      map.setStyle(styleUrl, { diff: false })
    } catch {
      lifecycleRef.current?.fail('The map background could not load. Try loading it again.')
    }
  }, [styleUrl])

  useEffect(() => {
    let disposed = false
    let map
    let lifecycle
    let debounce
    let requestedInitialData = false
    const loader = createViewportLoader({
      onStart: () => {
        setSource('loading')
        setDataError(false)
      },
      onSuccess: (json) => {
        setLive(json)
        setSource('live')
        setDataError(false)
      },
      onError: () => {
        setLive(null)
        setSource('sample')
        setDataError(true)
      },
    })
    const search = (reload = false) => {
      clearTimeout(debounce)
      if (disposed || !endpoint || !map) return
      try {
        void loader.load(viewportUrl(endpoint, map.getBounds(), window.location.origin), { reload })
      } catch {
        loader.cancel()
        setLive(null)
        setSource('sample')
        setDataError(true)
      }
    }
    const moved = () => {
      if (!requestedInitialData) return
      clearTimeout(debounce)
      debounce = setTimeout(search, 350)
    }
    const resumed = () => {
      if (document.visibilityState === 'visible' && requestedInitialData) search()
    }
    document.addEventListener('visibilitychange', resumed)
    window.addEventListener('pageshow', resumed)
    loadMapLibre()
      .then((sdk) => {
        if (disposed || !containerRef.current) return
        sdkRef.current = sdk
        appliedStyleRef.current = styleRef.current
        map = new sdk.Map({
          container: containerRef.current,
          style: styleRef.current,
          center: [longitude, latitude],
          zoom,
          // Use MapLibre's built-in world bounds. In v4, explicit -180/+180
          // bounds wrap to the same meridian and force the camera to max zoom.
          renderWorldCopies: false,
          trackResize: false,
        })
        mapRef.current = map
        searchRef.current = search
        map.addControl(new sdk.NavigationControl({ showCompass: false }), 'top-right')
        lifecycle = watchMap(map, {
          onReady: () => {
            if (disposed) return
            setReady(true)
            setError(null)
            if (!requestedInitialData) {
              requestedInitialData = true
              search()
            }
          },
          onError: (message) => {
            if (!disposed) setError(message)
          },
        })
        lifecycleRef.current = lifecycle
        map.on('moveend', moved)
      })
      .catch(() => {
        if (!disposed)
          setError(
            'The map could not load. Check your connection and try again, or browse the locations below.'
          )
      })
    return () => {
      disposed = true
      clearTimeout(debounce)
      document.removeEventListener('visibilitychange', resumed)
      window.removeEventListener('pageshow', resumed)
      loader.destroy()
      lifecycle?.destroy()
      for (const marker of markersRef.current.values()) marker.remove()
      markersRef.current.clear()
      lineIdsRef.current.clear()
      if (map) {
        map.off('moveend', moved)
        map.remove()
      }
      if (mapRef.current === map) {
        mapRef.current = null
        lifecycleRef.current = null
        searchRef.current = null
      }
    }
  }, [attempt, endpoint, longitude, latitude, zoom])

  useEffect(() => {
    const map = mapRef.current
    if (!map || !ready) return
    const sync = () => {
      // getStyle() becomes available after style.load, before all tiles and
      // sprites finish. isStyleLoaded() would incorrectly skip this window.
      if (!map.getStyle()) return
      lineIdsRef.current = syncLineOverlays(map, lines, lineIdsRef.current)
    }
    map.on('style.load', sync)
    map.on('load', sync)
    sync()
    return () => {
      map.off('style.load', sync)
      map.off('load', sync)
    }
  }, [lines, ready, attempt])

  useEffect(() => {
    const map = mapRef.current
    const sdk = sdkRef.current
    if (!map || !sdk || !ready) return
    const markers = new Map()
    for (const point of visiblePoints) {
      const category =
        categoryMap.get(pointCategoryIds(point).find((id) => !disabled.has(id))) || {}
      const button = document.createElement('button')
      button.type = 'button'
      button.setAttribute('aria-label', point.title || 'Open location')
      button.style.cssText =
        'width:32px;height:38px;padding:0;border:0;background:none;cursor:pointer'
      const pin = document.createElement('span')
      pin.style.cssText =
        'width:30px;height:30px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);display:flex;align-items:center;justify-content:center;border:2px solid white;box-shadow:0 2px 6px #0005'
      pin.style.backgroundColor = category.color || '#3b82f6'
      const glyph = document.createElement('span')
      glyph.textContent = category.glyph || '📍'
      glyph.style.cssText = 'transform:rotate(45deg);font-size:14px;line-height:1'
      pin.appendChild(glyph)
      button.appendChild(pin)
      const popup = new sdk.Popup({ offset: 26, closeButton: true }).setDOMContent(
        popupContent(point, category)
      )
      const marker = new sdk.Marker({ element: button, anchor: 'bottom' })
        .setLngLat([point.lng, point.lat])
        .setPopup(popup)
        .addTo(map)
      markers.set(point.__key, marker)
    }
    markersRef.current = markers
    const reopened = markers.get(popupKeyRef.current)
    if (reopened) reopened.togglePopup()
    popupKeyRef.current = null
    return () => {
      // A viewport refresh replaces markers. Carry only a currently open
      // popup across that replacement; user-closed or missing points stay closed.
      popupKeyRef.current =
        [...markers.entries()].find(([, marker]) => marker.getPopup()?.isOpen())?.[0] || null
      for (const marker of markers.values()) marker.remove()
      if (markersRef.current === markers) markersRef.current = new Map()
    }
  }, [ready, attempt, visiblePoints, categoryMap, disabled])

  const retryMap = () => {
    setError(null)
    setReady(false)
    setAttempt((value) => value + 1)
  }
  const toggleCategory = (id) =>
    setDisabled((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const focusPoint = (point) => {
    const map = mapRef.current
    if (!map || !ready || error) return
    map.flyTo({ center: [point.lng, point.lat], zoom: Math.max(map.getZoom(), 11), speed: 0.8 })
    const marker = markersRef.current.get(point.__key)
    if (marker && !marker.getPopup().isOpen()) marker.togglePopup()
  }

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2" aria-label="Map categories">
        {categories.map((category) => {
          const on = !disabled.has(category.id)
          return (
            <button
              key={category.id}
              type="button"
              aria-pressed={on}
              onClick={() => toggleCategory(category.id)}
              className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition ${
                on
                  ? 'border-transparent text-white'
                  : 'border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400'
              }`}
              style={on ? { backgroundColor: category.color || '#3b82f6' } : undefined}
            >
              <span aria-hidden="true">{category.glyph}</span>
              <span>{category.label}</span>
            </button>
          )
        })}
      </div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm">
        <p
          role="status"
          aria-live="polite"
          className={
            source === 'sample'
              ? 'text-amber-800 dark:text-amber-200'
              : 'text-gray-600 dark:text-gray-300'
          }
        >
          {source === 'live' && 'Live data for this area'}
          {source === 'loading' &&
            (live ? 'Updating live data…' : 'Loading live data… Sample locations are shown below.')}
          {source === 'sample' &&
            (dataError
              ? 'Live data is unavailable. Showing bundled sample locations, which may be outside this area.'
              : 'Sample locations are shown until live data loads.')}
          {source === 'fixture' && 'Curated locations'}
        </p>
        {endpoint && (
          <button
            type="button"
            disabled={!ready || !!error || source === 'loading'}
            onClick={() => searchRef.current?.(true)}
            className="rounded-lg border border-gray-300 px-3 py-2 font-medium disabled:opacity-50 dark:border-gray-600"
          >
            {source === 'loading'
              ? 'Searching…'
              : dataError
              ? 'Retry search in this area'
              : 'Search this area'}
          </button>
        )}
      </div>
      <div
        className="relative w-full overflow-hidden rounded-xl border border-gray-200 dark:border-gray-700"
        style={{ height: '65vh', minHeight: 380 }}
      >
        {/* MapLibre owns this empty host. Inline sizing beats the late SDK
            .maplibregl-map position:relative rule that overrides Tailwind. */}
        <div
          ref={containerRef}
          role="region"
          aria-label={meta.title || 'Interactive map'}
          style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }}
        />
        {(!ready || error) && (
          <div className="absolute inset-0 flex items-center justify-center bg-gray-100/95 p-6 text-center dark:bg-gray-900/95">
            <div
              role={error ? 'alert' : 'status'}
              className="max-w-sm text-sm text-gray-700 dark:text-gray-200"
            >
              <p>{error || 'Loading map…'}</p>
              {error && (
                <button
                  type="button"
                  onClick={retryMap}
                  className="mt-4 rounded-lg bg-blue-600 px-4 py-2 font-semibold text-white"
                >
                  Try loading map again
                </button>
              )}
            </div>
          </div>
        )}
      </div>
      {visiblePoints.length === 0 && (
        <p role="status" className="mt-5 text-gray-600 dark:text-gray-300">
          {source === 'loading'
            ? 'Searching this area…'
            : points.length
            ? 'No locations match the selected categories.'
            : source === 'live'
            ? 'No results in this area. Move the map or search again.'
            : 'No locations are available yet.'}
        </p>
      )}
      <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {visiblePoints.map((point) => {
          const category =
            categoryMap.get(pointCategoryIds(point).find((id) => !disabled.has(id))) || {}
          const href = safePointUrl(point.url)
          return (
            <article
              key={point.__key}
              className="rounded-lg border border-gray-200 bg-white p-3 dark:border-gray-700 dark:bg-gray-900"
            >
              <div
                className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide"
                style={{ color: category.color }}
              >
                <span aria-hidden="true">{category.glyph}</span>
                <span>{category.label}</span>
              </div>
              <button
                type="button"
                onClick={() => focusPoint(point)}
                disabled={!ready || !!error}
                className="mt-1 text-left font-bold text-gray-900 disabled:cursor-default dark:text-gray-100"
                aria-label={`Show ${point.title} on map`}
              >
                {point.title}
              </button>
              <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">{point.blurb}</p>
              {href && (
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-2 inline-block text-sm font-medium text-blue-600 dark:text-blue-300"
                >
                  Open source ↗
                </a>
              )}
            </article>
          )
        })}
      </div>
    </div>
  )
}
