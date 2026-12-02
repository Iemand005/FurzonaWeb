# Build / caching

Done: `npm run build` now concatenates `scripts/api/Furzona.js` + `scripts/ui/FurzonaUI.js` (+ `vt-types.js`) into one minified shared `dist/scripts/furzona-core.js`, and minifies each page script into its own `dist/scripts/<page>.js`. HTML is rewritten to load the core once with a content hash (`?v=`), so navigating between pages hits the shared core from cache instead of downloading it again. The service worker precaches the built core + page scripts, and gets a build-specific cache name so old bundles are dropped.

`npm run dev` serves the source files directly (no build) through Vite.

Possible next step: iframe embedding to share the API/UI instances across pages. Worth checking keyboard navigation/accessibility first — same-origin iframe content access works, but focus handling and browser history get messier than the cached-core approach.
