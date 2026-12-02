// FurzonaWeb build
// ---------------------------------------------------------------------------
// Writes the generated `dist/` submodule that the browser can cache
// aggressively. Initialize it first with `git submodule update --init dist`.
//
//   dist/scripts/furzona-core.js   Furzona API + Furzona UI (shared by every page)
//   dist/scripts/<page>.js         one minified script per page
//
// The core is identical on every page, so navigating between pages reuses the
// cached file instead of downloading the API/UI again. Page scripts are kept
// separate on purpose: editing `index.js` doesn't invalidate the core cache.
//
// Run with: npm run build

import { build } from "rolldown";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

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

/** Page scripts that become their own tiny minified files. */
const PAGE_SCRIPTS = [
	"index.js",
	"posts.js",
	"post.js",
	"profile.js",
	"search.js",
	"login.js",
	"create-post.js",
	"preload.js"
];

const HTML_FILES = [
	"index.html",
	"posts.html",
	"post.html",
	"profile.html",
	"search.html",
	"login.html",
	"create-post.html"
];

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
 * Clear the generated output without touching the submodule's `.git` entry.
 * `dist/` is its own repository, so removing the directory wholesale would
 * break the parent repo's submodule link.
 */
function cleanDist(dir) {
	if (!fs.existsSync(dir)) return;
	for (const entry of fs.readdirSync(dir)) {
		if (entry === ".git") continue;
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

/** Minify a classic script into `dist/scripts`. */
async function minifyScript(sourceFile, outFile) {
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

/**
 * Replace the shared + page script tags with the built files.
 * @param {string} html
 * @param {{ core: string, pages: Record<string, string> }} hashes
 */
function rewriteHtml(html, hashes) {
	const rewritten = html.replace(/^([ \t]*)<script\b([^>]*)><\/script>[ \t]*$/gm, (line, indent, attrs) => {
		const source = attrs.match(/\bsrc="([^"]+)"/);
		if (!source) return line;

		const src = source[1].replace(/^\.\//, "").split("?")[0];

		if (src === "scripts/api/Furzona.js") {
			return `${indent}<script src="scripts/furzona-core.js?v=${hashes.core}" defer></script>`;
		}

		// Folded into the core bundle.
		if (src === "scripts/ui/FurzonaUI.js" || src === "vt-types.js") return "";

		if (hashes.pages[src]) {
			const nextAttrs = attrs.replace(/\bsrc="[^"]+"/, `src="scripts/${src}?v=${hashes.pages[src]}"`);
			return `${indent}<script${nextAttrs}></script>`;
		}

		return line;
	});

	return rewritten.replace(/\n{3,}/g, "\n\n");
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
		...PAGE_SCRIPTS.map(file => `./scripts/${file}?v=${hashes.pages[file]}`),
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

	// 2. Build one small script per page.
	/** @type {Record<string, string>} */
	const pageHashes = {};
	for (const file of PAGE_SCRIPTS) {
		const code = await minifyScript(file, path.join(SCRIPTS_OUT, file));
		pageHashes[file] = hashText(code);
	}

	const hashes = {
		core: hashText(coreCode),
		pages: pageHashes,
		build: hashText(coreCode + PAGE_SCRIPTS.map(file => pageHashes[file]).join(""))
	};

	// 3. HTML with rewritten script tags.
	for (const file of HTML_FILES) {
		const html = fs.readFileSync(path.join(ROOT, file), "utf8");
		fs.writeFileSync(path.join(DIST, file), rewriteHtml(html, hashes));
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

	removeDir(TMP);

	const size = (file) => (fs.statSync(file).size / 1024).toFixed(1) + " kB";
	const coreSize = size(path.join(SCRIPTS_OUT, "furzona-core.js"));
	const pageSize = PAGE_SCRIPTS.reduce(
		(total, file) => total + fs.statSync(path.join(SCRIPTS_OUT, file)).size,
		0
	);

	console.log(`Built dist/`);
	console.log(`  scripts/furzona-core.js  ${coreSize} (shared, cache-friendly)`);
	console.log(`  ${PAGE_SCRIPTS.length} page scripts         ${(pageSize / 1024).toFixed(1)} kB total`);
	console.log(`  core hash                ${hashes.core}`);
}

main().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
