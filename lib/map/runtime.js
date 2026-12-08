// Keep the SDK, stylesheet and CSP worker on the same pinned version. Loading
// both assets before constructing a map also prevents unstyled controls/popups.
export const MAPLIBRE_VERSION = '4.7.1'
const ASSET_ROOT = `/vendor/maplibre/${MAPLIBRE_VERSION}`

export function createMapLibreLoader(environment, timeoutMs = 15000) {
  let pending
  return function load() {
    if (pending) return pending
    const env = environment ? environment() : { window, document }
    const { window: win, document: doc } = env
    const created = []
    const cleanups = []

    function asset(kind) {
      const selector = `[data-blog-maplibre="${kind}-${MAPLIBRE_VERSION}"]`
      let element = doc.querySelector(selector)
      if (kind === 'css' && element?.getAttribute('data-loaded') === 'true')
        return Promise.resolve()
      if (element) element.remove()
      element = doc.createElement(kind === 'css' ? 'link' : 'script')
      element.setAttribute('data-blog-maplibre', `${kind}-${MAPLIBRE_VERSION}`)
      if (kind === 'css') {
        element.rel = 'stylesheet'
        element.href = `${ASSET_ROOT}/maplibre-gl.css`
      } else {
        element.src = `${ASSET_ROOT}/maplibre-gl-csp.js`
        element.async = true
      }
      created.push(element)
      return new Promise((resolve, reject) => {
        const timer = setTimeout(
          () => reject(new Error('The map library took too long to load.')),
          timeoutMs
        )
        cleanups.push(() => {
          clearTimeout(timer)
          element.onload = null
          element.onerror = null
        })
        element.onload = () => {
          element.setAttribute('data-loaded', 'true')
          resolve()
        }
        element.onerror = () => reject(new Error('The map library could not load.'))
        doc.head.appendChild(element)
      })
    }

    const hasSdk = () =>
      win.maplibregl?.getVersion?.() === MAPLIBRE_VERSION &&
      typeof win.maplibregl?.Map === 'function' &&
      typeof win.maplibregl?.setWorkerUrl === 'function'

    pending = Promise.all([asset('css'), hasSdk() ? Promise.resolve() : asset('js')])
      .then(() => {
        if (!hasSdk()) throw new Error('The map library did not initialize correctly.')
        // MapLibre 4.7.1 exposes a setter, not a writable workerUrl property.
        win.maplibregl.setWorkerUrl(`${ASSET_ROOT}/maplibre-gl-csp-worker.js`)
        return win.maplibregl
      })
      .catch((error) => {
        created.forEach((element) => element.remove())
        pending = undefined
        throw error
      })
      .finally(() => cleanups.forEach((cleanup) => cleanup()))
    return pending
  }
}

const loadInBrowser = createMapLibreLoader()
export function loadMapLibre() {
  if (typeof window === 'undefined') return Promise.reject(new Error('The map needs a browser.'))
  return loadInBrowser()
}

// Resizing a hidden map to zero can leave a blank canvas when it becomes
// visible again. Observe the actual host and resume on tab/page restoration.
export function watchMap(map, { onReady, onError, timeoutMs = 20000 }) {
  const container = map.getContainer()
  const doc = container.ownerDocument
  const win = doc.defaultView
  let disposed = false
  let width = 0
  let height = 0
  let frame = null
  let loadTimer = null
  let contextTimer = null
  let contextFailed = false
  let contextUnavailable = false

  const fail = (message) => {
    if (!disposed) onError(message)
  }
  const beginStyleLoad = () => {
    clearTimeout(loadTimer)
    loadTimer = setTimeout(
      () => fail('The map background could not load. Check your connection and try again.'),
      timeoutMs
    )
  }
  const resize = () => {
    if (disposed || contextUnavailable || doc.visibilityState === 'hidden') return
    const nextWidth = container.clientWidth
    const nextHeight = container.clientHeight
    if (!nextWidth || !nextHeight) return
    if (width !== nextWidth || height !== nextHeight) {
      width = nextWidth
      height = nextHeight
      map.resize()
    }
    map.triggerRepaint()
  }
  const scheduleResize = () => {
    if (frame != null || disposed) return
    frame = win.requestAnimationFrame(() => {
      frame = null
      resize()
    })
  }
  const styleLoaded = () => {
    if (disposed) return
    clearTimeout(loadTimer)
    scheduleResize()
    onReady()
  }
  const mapError = (event) => {
    // A missing tile or sprite does not mean the entire map has failed.
    if (/webgl|gpu|context creation/i.test(String(event?.error?.message || ''))) {
      fail('This browser could not draw the map. You can still browse the locations below.')
    }
  }
  const contextLost = () => {
    contextUnavailable = true
    clearTimeout(contextTimer)
    contextTimer = setTimeout(() => {
      contextFailed = true
      fail('The map stopped drawing. Try loading it again.')
    }, 4000)
  }
  const contextRestored = () => {
    contextUnavailable = false
    clearTimeout(contextTimer)
    width = 0
    height = 0
    scheduleResize()
    if (contextFailed) {
      contextFailed = false
      onReady()
    }
  }
  const observer = win.ResizeObserver ? new win.ResizeObserver(scheduleResize) : null
  observer?.observe(container)
  win.addEventListener('resize', scheduleResize)
  win.addEventListener('pageshow', scheduleResize)
  doc.addEventListener('visibilitychange', scheduleResize)
  map.on('style.load', styleLoaded)
  map.on('error', mapError)
  map.on('webglcontextlost', contextLost)
  map.on('webglcontextrestored', contextRestored)
  beginStyleLoad()
  scheduleResize()

  return {
    beginStyleLoad,
    fail,
    destroy() {
      disposed = true
      clearTimeout(loadTimer)
      clearTimeout(contextTimer)
      if (frame != null) win.cancelAnimationFrame(frame)
      observer?.disconnect()
      win.removeEventListener('resize', scheduleResize)
      win.removeEventListener('pageshow', scheduleResize)
      doc.removeEventListener('visibilitychange', scheduleResize)
      map.off('style.load', styleLoaded)
      map.off('error', mapError)
      map.off('webglcontextlost', contextLost)
      map.off('webglcontextrestored', contextRestored)
    },
  }
}
