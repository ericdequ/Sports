# MapLibre GL JS 4.7.1 — same-origin CSP build

These files are **unmodified** copies of the official `maplibre-gl@4.7.1` npm
package. They keep the blogs on their existing renderer version while removing
the runtime dependency on an external script/style CDN.

## Provenance

- Package metadata: <https://registry.npmjs.org/maplibre-gl/4.7.1>
- Package archive: <https://registry.npmjs.org/maplibre-gl/-/maplibre-gl-4.7.1.tgz>
- Upstream source: <https://github.com/maplibre/maplibre-gl-js/tree/v4.7.1>
- Upstream license: BSD-3-Clause; the complete bundled notices are in
  `LICENSE.txt` and must remain with these files.
- Archive SHA-512 integrity was verified against the official registry metadata
  before extraction. `manifest.json` records the archive integrity and individual
  SHA-256 / SHA-512 checksums.

Only the CSP main bundle, CSP worker bundle, stylesheet, and upstream license
were extracted. The upstream JavaScript source-map comments are retained to keep
the files byte-identical. Source maps are not shipped; they are optional
developer tooling, and their absence does not affect runtime behavior.

## Loading

Load the same-origin stylesheet and CSP main bundle, then configure the worker
**before constructing any map**:

```js
// Stylesheet: /vendor/maplibre/4.7.1/maplibre-gl.css
// Script: /vendor/maplibre/4.7.1/maplibre-gl-csp.js
window.maplibregl.setWorkerUrl(
  '/vendor/maplibre/4.7.1/maplibre-gl-csp-worker.js'
)
const map = new window.maplibregl.Map(options)
```

`setWorkerUrl()` and `getWorkerUrl()` were verified against the actual 4.7.1
bundle. Assigning a `workerUrl` property is not this version's API.

The main script, stylesheet, and worker are all same-origin. Existing CSP
`script-src 'self'` and `style-src 'self'` allow these assets. A policy can declare
`worker-src 'self'` explicitly; without `worker-src` or `child-src`, the worker
directive falls back to `script-src`. No `unpkg.com`, wildcard script host, or
`blob:` worker permission is required. The existing basemap and data providers
still need their network/image permissions; self-hosting the renderer does not
self-host the map tiles.

## Updating

When intentionally changing MapLibre versions, obtain all assets from the same
official package, verify registry archive integrity, retain its full license,
update the versioned path and manifest together, and recheck browser rendering,
worker loading, styles, and overlays. Do not replace a single bundle in place.
