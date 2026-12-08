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

## Serving cost and freshness

The three pinned SDK assets (renderer, worker, and stylesheet) have exact-path
`Cache-Control: public, max-age=31536000, immutable` rules. Their original upstream
bytes and checksums must remain unchanged; upgrade the versioned path to ship a
new SDK. This avoids repeat browser downloads and validation requests. The rules
do not apply to map data, HTML, the manifest, or documentation.

Map responses retain each route's existing CDN freshness and stale-revalidation
windows, with a separate 60-second browser lifetime. Valid responses, including
empty results, also enter a 16-area, 60-second in-memory LRU cache. Failures are
never cached. Identical pending requests are shared, superseded requests are
aborted, and late responses cannot replace the current view.

Viewport boundaries snap outwards onto a small adaptive grid. Nearby views can
reuse the same cache key, while the entire visible area stays inside the query.
The grid gets finer at street zoom and is capped at 0.01 degrees. It does not
combine multiple tiles into additional provider requests.

Moving to a new area still searches after a 350-millisecond debounce. Returning
to a visible tab refreshes expired data. There is no background polling. The
manual search control bypasses the in-memory cache and asks the browser to
revalidate its response without appending a cache-busting query parameter;
normal CDN/provider freshness windows still apply.

The iNaturalist and Census routes share a 10-second deadline across fetch and
response parsing. Overpass routes retain their 12-second deadline. Census state
and required county requests run concurrently; a failed county query is not
cached as a complete successful local result.

Keep the loader in this site's build. Importing BEV's live app bundle is not a
stable SDK contract: its current renderer version and worker paths differ.
Browser cache partitioning also prevents a visit to a different blog domain
from automatically reusing a download made under bev.cool. Shared, pinned
source code is the useful reuse boundary across these separate sites.

## Verification

Run the focused regression checks from the repository root:

```sh
node --test scripts/map-runtime.test.mjs
node scripts/verify-map-assets.cjs .
```

Where present, also run `node scripts/map-live-api.test.cjs`,
`node scripts/map-overpass.test.cjs`, and `node --test scripts/map-sports.test.cjs`.
The map workflow filters changed paths, runs pushes only on main/master in
addition to pull requests, and cancels superseded runs. It does not install
dependencies or build the site. General build and Lean proof workflows remain
independent and unchanged.

The asset verifier evaluates the actual `headers()` output from `next.config.js`,
checks the effective script/style/worker policies and immutable caching rules,
verifies the pinned asset bytes,
and exercises the actual MapLibre worker setter. These checks do not substitute
for rendering the page in a browser.

Browser checks should cover initial rendering, pan/zoom, category filters, marker
popups and card focus, light/dark switching, responsive resizing, and a failed or
empty live-data response. Use each blog's `/map` page and verify its own dataset.

Reference implementation: `ericdequ/BEV` commit
`5a4081a7d7f5bd1da521a358dc29a3f7b5a66401`, particularly
`src/lib/maplibre/runtime.js`, `observeMapViewport.js`, and renderer health handling.

## Sports branch reuse

Venue normalization adapts pure taxonomy/labeling patterns from BEV's
`feat/bev-sports-pickup` branch at commit
`e8d02345dc3f019aa98913beee1aedf708227586`, specifically
`src/lib/sports/sportsCatalog.mjs` and `src/lib/sports/osmSportsPlaces.mjs`.
Unnamed courts receive descriptive labels that identify them as unnamed in
OpenStreetMap. Multi-sport places retain one marker with all applicable category
IDs; any enabled sport can show the venue. The upstream query still makes one
provider request, with no R2 storage, photo enrichment, or new background jobs.
