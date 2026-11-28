# Changelog

## 0.3.1

- Reflections no longer mirror the label/gull overlay layer (layer 1 excluded
  from the Reflector's cloned camera).
- Dusk lights only a share of windows (per-window hash + per-building seed,
  ~42% lit with varied colour temperature; shopfronts separate) instead of all.
- ROADMAP v2: rendered-detail gap analysis and P4–P7 plan: facade/roof vocabulary, street life & shadows,
  seasons/weather/water/cameras/legend, per-place landmark craft.

## 0.3.0

- **P3 engineering**: geometry extracted to `scripts/geo.mjs` with unit tests
  (`npm test`, 9 cases incl. an end-to-end prep regression on a synthetic
  fixture); GitHub Actions CI (test + offline pipeline + screenshot artifact);
  page chrome i18n (`?lang=zh`).
- **Performance**: all walls merge into one geometry with per-vertex colour
  attributes (one facade draw call + one ink shell); roofs/caps merged by
  colour; roads/ink edges/treads/ripples merged; boats instanced.
  Portofino demo: 2008 → 127 draw calls (incl. the reflection pass).
- **P2 fidelity**: terrain from AWS elevation tiles (draped ground, building
  bases, roads, trees; flat fallback); landmark massing (campanile,
  battlements, lighthouse); stylised planar water reflection; dusk mode
  (`?dusk=1`); micro-motion (boat bob, ripple drift, gulls) with `?still=1`
  for deterministic exports.
- **P1 workflow**: `inkcity.mjs` one command + `npm run demo`; `check.mjs`
  headless screenshot; toolbar (PNG export, spin, labels, dusk); URL-hash
  camera; street-name + landmark label sprites; five researched style presets
  (kyoto, paris, amsterdam, santorini, nyc) with sources; wood-floor palette
  and seasonal tree colour.
- **P0 correctness**: streets rendered (pedestrian/footway/steps); roofs follow
  footprints (true hipped, hip fan on irregular rings); plot clipping;
  per-face aligned facade windows; boats moored on the water side after sea
  derivation; ripples stay in water; inline JSON escaped.

## 0.0.1

- Initial engine + pipeline: OSM fetch, prep, style-driven build, self-contained
  publish; toon + ink + procedural facade renderer; Portofino demo.
