# Blog map rendering and recovery

The blog map uses the existing MapLibre GL JS 4.7.1 renderer and each site's own
`data/mapData.js`. Its loading and recovery behavior follows the current BEV map
implementation, adapted to the blogs' existing MapLibre version and Next.js stack.

## Why the assets are local

The previous loader inserted JavaScript and CSS from unpkg.com, while the sites'
Content Security Policy allowed scripts and styles from their own origin. That
prevented the map from loading. The official CSP build, its matching worker, and
the stylesheet now live in `public/vendor/maplibre/4.7.1/`.

The loader waits for JavaScript and CSS, then calls `setWorkerUrl` before creating
a map. All three assets are served from the same origin. Existing Content Security
Policy and geolocation permissions can remain unchanged. Map tiles and live data
still depend on external providers; this is not an offline map.

The vendor directory contains the upstream license, original package integrity,
file checksums, and provenance notes. Keep the SDK, CSS, and worker on the same
version. An upgrade should update all assets, the runtime version, the manifest,
and the verification script together.

## Map and data behavior

- The map owns an empty DOM host. Loading and failure panels are React siblings.
- Layout and tab visibility changes resize the map without recreating it.
- Theme changes replace the style only when necessary. Line overlays return after
  the new style loads, and obsolete overlays are removed.
- Moving the map refreshes its same-origin live-data route after a short debounce.
  A manual search control can retry the current area.
- Superseded requests are cancelled, and late responses cannot replace newer data.
- Successful empty responses clear old locations. Upstream failures use explicitly
  labelled sample data, with a retry action.
- Category choices survive live-data refreshes. Valid zero coordinates are kept;
  nonfinite and out-of-range coordinates are rejected before marker construction.
- Popup text is inserted as text, and links accept only HTTP(S) destinations.
- Map rendering does not request location permission. Location cards remain
  available if the graphics renderer or map background fails.

Each site's categories, sources, seed locations, attribution, and initial camera
remain defined by its existing dataset. Interpretive routes and curated sample
maps retain their existing descriptions.

## Verification

Run the focused regression checks from the repository root:

```sh
node --test scripts/map-runtime.test.mjs
node scripts/verify-map-assets.cjs .
```

The asset verifier evaluates the actual `headers()` output from `next.config.js`,
checks the effective script/style/worker policies, verifies the pinned asset bytes,
and exercises the actual MapLibre worker setter. These checks do not substitute
for rendering the page in a browser.

Browser checks should cover initial rendering, pan/zoom, category filters, marker
popups and card focus, light/dark switching, responsive resizing, and a failed or
empty live-data response. Use each blog's `/map` page and verify its own dataset.

Reference implementation: `ericdequ/BEV` commit
`5a4081a7d7f5bd1da521a358dc29a3f7b5a66401`, particularly
`src/lib/maplibre/runtime.js`, `observeMapViewport.js`, and renderer health handling.
