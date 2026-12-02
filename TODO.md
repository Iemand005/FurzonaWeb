# Build / caching

Done: `npm run build` concatenates `scripts/api/Furzona.js` + `scripts/ui/FurzonaUI.js` (+ `vt-types.js`) into one minified shared `dist/scripts/furzona-core.js`. Scripts referenced by only one HTML page are inlined into that page's built HTML; scripts shared across pages remain in `dist/scripts/`. The service worker precaches the shared bundles and uses a build-specific cache name.

`npm run dev` serves the source files directly (no build) through Vite.

Possible next step: iframe embedding to share the API/UI instances across pages. Worth checking keyboard navigation/accessibility first — same-origin iframe content access works, but focus handling and browser history get messier than the cached-core approach.
