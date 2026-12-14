// FurzonaWeb build
// ---------------------------------------------------------------------------
// Writes the generated `dist/` submodule that the browser can cache
// aggressively. Initialize it first with `git submodule update --init dist`.
//
//   dist/scripts/furzona-core.js   Furzona API + Furzona UI (shared by every page)
//   dist/scripts/preload.js        minified helper shared by multiple pages
//
// The core is identical on every page, so navigating between pages reuses the
// cached file instead of downloading the API/UI again. Scripts used by one
// page are inlined into that page's HTML; scripts shared by pages stay external.
// The build creates Brotli and gzip sidecars for text assets.
//
// Run with: npm run build

import { build } from "rolldown";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
import { JSDOM } from 'jsdom';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const DIST = path.join(ROOT, "dist");
const TMP = path.join(ROOT, ".build");
const SCRIPTS_OUT = path.join(DIST, "scripts");

/** Shared library chunks, concatenated in this exact order. */
const CORE_SOURCES = [
	"scripts/api/Furzona.js",
	"scripts/ui/FurzonaUI.js",
	"vt-types.js"
];

/** Page scripts; scripts referenced by multiple HTML files stay external. */
const PAGE_SCRIPTS = [
	"index.js",
	"posts.js",
	"post.js",
	"profile.js",
	"search.js",
	"login.js",
	"create-post.js",
	"settings.js",
	"preload.js"
];

const HTML_FILES = [
	"index.html",
	"posts.html",
	"post.html",
	"profile.html",
	"search.html",
	"login.html",
	"create-post.html",
	"settings.html"
];

/** Source code for the nav bar, evaluated during build to bake UI into HTML. */
const NAV_SOURCE = fs.readFileSync(path.join(ROOT, "src", "nav.js"), "utf8");

const SPECULATIVE_PREFETCH_PATHS = [
	"./",
	"./posts.html",
	"./search.html",
	"./login.html",
	"./create-post.html",
	"./settings.html"
];

const COMPRESSIBLE_EXTENSIONS = new Set([".html", ".js", ".css", ".json", ".svg"]);

const STATIC_FILES = [
	"style.css",
	"manifest.json",
	"hta-localstorage.js",
	"favicon.ico"
];

const POLYFILLS = [
	["node_modules/core-js-bundle/minified.js", "polyfill.js"],
	["node_modules/whatwg-fetch/dist/fetch.umd.js", "fetch-polyfill.js"],
	["node_modules/url-polyfill/url-polyfill.min.js", "url-polyfill.js"]
];

const removeDir = (dir) => fs.rmSync(dir, { recursive: true, force: true });
const ensureDir = (dir) => fs.mkdirSync(dir, { recursive: true });

/**
 * Clear generated output while preserving submodule metadata and debug.log.
 * `dist/` is its own repository, so removing the directory wholesale would
 * break the parent repo's submodule link.
 */
function cleanDist(dir) {
	if (!fs.existsSync(dir)) return;
	for (const entry of fs.readdirSync(dir)) {
		if (entry === ".git" || entry === "debug.log") continue;
		fs.rmSync(path.join(dir, entry), { recursive: true, force: true });
	}
}

function requireDistSubmodule() {
	if (!fs.existsSync(path.join(DIST, ".git"))) {
		throw new Error("dist/ is not initialized. Run `git submodule update --init dist` first.");
	}
}

const hashText = (text) => createHash("sha256").update(text).digest("hex").slice(0, 10);

function copyFile(from, to) {
	ensureDir(path.dirname(to));
	fs.copyFileSync(from, to);
}

function copyDir(from, to) {
	ensureDir(to);
	for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
		if (entry.name === ".git" || entry.name === ".vscode") continue;
		const source = path.join(from, entry.name);
		const target = path.join(to, entry.name);
		if (entry.isDirectory()) copyDir(source, target);
		else copyFile(source, target);
	}
}

function listFiles(dir, prefix = "") {
	const files = [];
	if (!fs.existsSync(dir)) return files;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		if (entry.name === ".git" || entry.name === ".vscode") continue;
		const relative = path.posix.join(prefix, entry.name);
		if (entry.isDirectory()) files.push(...listFiles(path.join(dir, entry.name), relative));
		else files.push("./" + relative);
	}
	return files;
}

function precompressAssets(dir) {
	let count = 0;
	for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
		const file = path.join(dir, entry.name);
		if (entry.isDirectory()) {
			count += precompressAssets(file);
			continue;
		}
		if (!COMPRESSIBLE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) continue;

		const content = fs.readFileSync(file);
		fs.writeFileSync(`${file}.br`, brotliCompressSync(content, {
			params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 9 }
		}));
		fs.writeFileSync(`${file}.gz`, gzipSync(content, { level: 9 }));
		count++;
	}
	return count;
}

/** Minify a classic script to an output file. */
async function minifyScript(sourceFile, outFile) {
	ensureDir(path.dirname(outFile));
	await build({
		input: path.join(ROOT, sourceFile),
		output: {
			file: outFile,
			// Every output must be wrapped in its own IIFE. Classic scripts share
			// one global scope, so minified top-level names like `e` would
			// otherwise collide with the core bundle or another page script.
			format: "iife",
			minify: true
		}
	});
	if (!fs.existsSync(outFile)) throw new Error(`rolldown did not write ${outFile}`);
	return fs.readFileSync(outFile, "utf8");
}

function countPageScriptReferences() {
	const references = new Map(PAGE_SCRIPTS.map(file => [file, 0]));

	for (const file of HTML_FILES) {
		const html = fs.readFileSync(path.join(ROOT, file), "utf8");
		for (const [, attrs] of html.matchAll(/<script\b([^>]*)>/g)) {
			const source = attrs.match(/\bsrc="([^"]+)"/);
			if (!source) continue;

			const src = source[1].replace(/^\.\//, "").split("?")[0];
			if (references.has(src)) references.set(src, references.get(src) + 1);
		}
	}

	return references;
}

/**
 * Replace the shared + page script tags with the built files.
 * @param {string} html
 * @param {{ core: string, pages: Record<string, { hash: string, code: string, inline: boolean, references: number }> }} hashes
 * @param {string} file
 */
function rewriteHtml(html, hashes, file) {
	const rewritten = html.replace(/^([ \t]*)<script\b([^>]*)><\/script>[ \t]*$/gm, (line, indent, attrs) => {
		const source = attrs.match(/\bsrc="([^"]+)"/);
		if (!source) return line;

		const src = source[1].replace(/^\.\//, "").split("?")[0];

		if (src === "scripts/api/Furzona.js") {
			return `${indent}<script src="scripts/furzona-core.js?v=${hashes.core}" defer></script>`;
		}

		// Folded into the core bundle.
		if (src === "scripts/ui/FurzonaUI.js" || src === "vt-types.js") return "";

		const page = hashes.pages[src];
		if (page?.inline) {
			const code = page.code.replace(/<\/script/gi, "<\\/script");
			return `${indent}<script>document.addEventListener("DOMContentLoaded",function(){${code}});</script>`;
		}

		if (page) {
			const nextAttrs = attrs.replace(/\bsrc="[^"]+"/, `src="scripts/${src}?v=${page.hash}"`);
			return `${indent}<script${nextAttrs}></script>`;
		}

		return line;
	});

	const currentPath = file === "index.html" ? "./" : `./${file}`;
	const prefetchLinks = SPECULATIVE_PREFETCH_PATHS
		.filter(path => path !== currentPath)
		.map(path => `\t<link rel="prefetch" href="${path}">`)
		.join("\n");
	const withPrefetches = rewritten.replace("</head>", `${prefetchLinks}\n</head>`);

	return withPrefetches.replace(/\n{3,}/g, "\n\n");
}

/**
 * Rewrite the service worker's precache list for the built paths and give the
 * cache a build-specific name so stale bundles are dropped automatically.
 */
function buildServiceWorker(hashes, assetFiles) {
	let sw = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");

	const assets = [
		"./",
		...HTML_FILES.map(file => `./${file}`),
		"./style.css",
		"./manifest.json",
		"./hta-localstorage.js",
		`./scripts/furzona-core.js?v=${hashes.core}`,
		...PAGE_SCRIPTS
			.filter(file => hashes.pages[file].references > 1)
			.map(file => `./scripts/${file}?v=${hashes.pages[file].hash}`),
		"./ScrollTabs/ScrollTabs.js",
		"./ScrollTabs/scroll-tabs.css",
		...assetFiles
	];

	sw = sw.replace(
		/const ASSETS = \[[\s\S]*?\];/,
		`const ASSETS = [\n${assets.map(asset => `\t'${asset}'`).join(",\n")}\n];`
	);
	sw = sw.replace(/const CACHE_NAME = '[^']*';/, `const CACHE_NAME = 'app-cache-${hashes.build}';`);

	return sw;
}

async function main() {
	requireDistSubmodule();
	cleanDist(DIST);
	removeDir(TMP);
	ensureDir(TMP);
	ensureDir(SCRIPTS_OUT);

	// 1. Build the shared core exactly once.
	const coreSource = CORE_SOURCES
		.map(file => `\n/* ---- ${file} ---- */\n` + fs.readFileSync(path.join(ROOT, file), "utf8"))
		.join("\n");
	const coreTemp = path.join(TMP, "furzona-core.js");
	fs.writeFileSync(coreTemp, coreSource);
	const coreCode = await minifyScript(path.relative(ROOT, coreTemp), path.join(SCRIPTS_OUT, "furzona-core.js"));

	// 2. Minify page scripts and inline those used by exactly one HTML file.
	const pageScriptReferences = countPageScriptReferences();
	const pageScripts = {};
	/** @type {Record<string, string>} */
	const pageHashes = {};
	for (const file of PAGE_SCRIPTS) {
		const code = await minifyScript(file, path.join(TMP, "page-scripts", file));
		const hash = hashText(code);
		const references = pageScriptReferences.get(file) || 0;
		pageHashes[file] = hash;
		pageScripts[file] = { code, hash, inline: references === 1, references };
		if (references > 1) fs.writeFileSync(path.join(SCRIPTS_OUT, file), code);
	}

	const hashes = {
		core: hashText(coreCode),
		pages: pageScripts,
		build: hashText(coreCode + PAGE_SCRIPTS.map(file => pageHashes[file]).join(""))
	};

	// 3. HTML with rewritten script tags.
	for (const file of HTML_FILES) {
		let html = fs.readFileSync(path.join(ROOT, file), "utf8");
		fs.writeFileSync(path.join(DIST, file), rewriteHtml(html, hashes, file));
	}

	// 3b. Bake the nav bar into each HTML file using JSDOM.
	const uiSource = fs.readFileSync(path.join(ROOT, "scripts/ui/FurzonaUI.js"), "utf8");
	const iconConstMatch = uiSource.match(/\/\*\* @type \{Record<FurzonaIconName, string>\} \*\/\s*const FURZONA_ICONS[\s\S]*?\n\}\);/);
	if (!iconConstMatch) throw new Error("Could not find FURZONA_ICONS in scripts/ui/FurzonaUI.js");
	const iconSource = `${iconConstMatch[0]}\n;globalThis.FURZONA_ICONS = FURZONA_ICONS;`;

	for (const file of HTML_FILES) {
		const html = fs.readFileSync(path.join(DIST, file), "utf8");
		const urlPath = file === "index.html" ? "/" : `/${file}`;
		const dom = new JSDOM(html, {
			url: `http://localhost${urlPath}`,
			runScripts: "outside-only",
		});

		// Provide icon data + builder so nav rendering uses the same icon source.
		dom.window.eval(iconSource);
		dom.window.eval(`window.FurzonaUIBuilder = class FurzonaUIBuilder {
	static icon(name, options = {}) {
		const svgSource = globalThis.FURZONA_ICONS?.[name];
		if (!svgSource) throw new Error("Unknown icon: " + name);
		const template = document.createElement("template");
		template.innerHTML = String(svgSource).trim();
		const node = template.content.firstElementChild;
		if (!(node instanceof window.SVGElement)) throw new Error("Invalid SVG icon: " + name);
		const svg = node.cloneNode(true);
		svg.classList.add("ui-icon");
		svg.dataset.icon = String(name);
		svg.setAttribute("aria-hidden", options.label ? "false" : "true");
		svg.setAttribute("focusable", "false");
		if (options.label) {
			svg.setAttribute("role", "img");
			svg.setAttribute("aria-label", options.label);
		}
		if (options.className) svg.classList.add(...String(options.className).split(/\\s+/).filter(Boolean));
		return svg;
	}
};`);
		dom.window.eval(NAV_SOURCE);            // defines nav globals and mounts the UI
		dom.window.eval("mount();");            // call the entry point

		fs.writeFileSync(path.join(DIST, file), dom.serialize());
	}

	// 4. Static files and assets.
	for (const file of STATIC_FILES) copyFile(path.join(ROOT, file), path.join(DIST, file));
	copyDir(path.join(ROOT, "assets"), path.join(DIST, "assets"));
	copyDir(path.join(ROOT, "ScrollTabs"), path.join(DIST, "ScrollTabs"));

	// 5. Legacy-browser polyfills (only used by <script nomodule> tags).
	for (const [from, to] of POLYFILLS) copyFile(path.join(ROOT, from), path.join(DIST, to));

	// 6. Generated service worker with the real built URLs.
	const assetFiles = listFiles(path.join(DIST, "assets"), "assets");
	fs.writeFileSync(path.join(DIST, "sw.js"), buildServiceWorker(hashes, assetFiles));

	const compressedAssetCount = precompressAssets(DIST);
	removeDir(TMP);

	const size = (file) => (fs.statSync(file).size / 1024).toFixed(1) + " kB";
	const coreSize = size(path.join(SCRIPTS_OUT, "furzona-core.js"));
	const sharedPageScripts = PAGE_SCRIPTS.filter(file => pageScriptReferences.get(file) > 1);
	const pageSize = sharedPageScripts.reduce(
		(total, file) => total + fs.statSync(path.join(SCRIPTS_OUT, file)).size,
		0
	);
	const inlinedPageScripts = PAGE_SCRIPTS.filter(file => pageScriptReferences.get(file) === 1).length;

	console.log(`Built dist/`);
	console.log(`  scripts/furzona-core.js  ${coreSize} (shared, cache-friendly)`);
	console.log(`  ${inlinedPageScripts} page scripts         inlined into HTML`);
	console.log(`  ${sharedPageScripts.length} shared scripts       ${(pageSize / 1024).toFixed(1)} kB total`);
	console.log(`  ${compressedAssetCount} text assets            precompressed as .br and .gz`);
	console.log(`  core hash                ${hashes.core}`);
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
