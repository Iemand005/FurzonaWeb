import { createReadStream, promises as fs } from "node:fs";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { defineConfig, type Plugin } from "vite";

type Encoding = "br" | "gzip";
type Next = (error?: Error) => void;

const COMPRESSIBLE_EXTENSIONS = new Set([".html", ".js", ".css", ".json", ".svg"]);
const CONTENT_TYPES: Record<string, string> = {
	".css": "text/css; charset=utf-8",
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml"
};

function preferredEncoding(header: string | string[] | undefined): Encoding | null {
	if (!header) return null;

	const qualities = new Map<string, number>();
	for (const item of (Array.isArray(header) ? header.join(",") : header).split(",")) {
		const [name, ...parameters] = item.trim().toLowerCase().split(";");
		if (!name) continue;

		const qualityParameter = parameters.find(parameter => parameter.trim().startsWith("q="));
		const quality = qualityParameter ? Number(qualityParameter.trim().slice(2)) : 1;
		qualities.set(name, Number.isFinite(quality) && quality >= 0 && quality <= 1 ? quality : 0);
	}

	const wildcardQuality = qualities.get("*") ?? 0;
	const brotliQuality = qualities.get("br") ?? wildcardQuality;
	const gzipQuality = qualities.get("gzip") ?? wildcardQuality;
	if (brotliQuality > 0 && brotliQuality >= gzipQuality) return "br";
	if (gzipQuality > 0) return "gzip";
	return null;
}

function precompressedMiddleware(root: string, base: string) {
	const rootPath = path.resolve(root);

	return (request: IncomingMessage, response: ServerResponse, next: Next) => {
		if (request.method !== "GET" && request.method !== "HEAD") {
			next();
			return;
		}

		const encoding = preferredEncoding(request.headers["accept-encoding"]);
		if (!encoding) {
			next();
			return;
		}

		let pathname: string;
		try {
			pathname = decodeURIComponent(new URL(request.url || "/", "http://vite.local").pathname);
		} catch {
			next();
			return;
		}

		const basePath = base.startsWith("/") ? base : "/";
		if (basePath !== "/" && pathname.startsWith(basePath)) {
			pathname = `/${pathname.slice(basePath.length)}`;
		}
		if (pathname === "/" || pathname.endsWith("/")) pathname += "index.html";

		const rawPath = path.resolve(rootPath, pathname.replace(/^[/\\]+/, ""));
		const relativePath = path.relative(rootPath, rawPath);
		if (
			relativePath === ".." ||
			relativePath.startsWith(`..${path.sep}`) ||
			path.isAbsolute(relativePath) ||
			!COMPRESSIBLE_EXTENSIONS.has(path.extname(rawPath).toLowerCase())
		) {
			next();
			return;
		}

		const compressedPath = `${rawPath}.${encoding === "br" ? "br" : "gz"}`;
		void fs.stat(compressedPath).then(fileStat => {
			if (!fileStat.isFile()) {
				next();
				return;
			}

			response.statusCode = 200;
			response.setHeader("Content-Type", CONTENT_TYPES[path.extname(rawPath).toLowerCase()]);
			response.setHeader("Content-Encoding", encoding);
			response.setHeader("Vary", "Accept-Encoding");
			response.setHeader("Cache-Control", "no-cache");
			response.setHeader("Content-Length", fileStat.size);
			if (request.method === "HEAD") {
				response.end();
				return;
			}

			const stream = createReadStream(compressedPath);
			stream.on("error", error => {
				if (response.headersSent) response.destroy(error);
				else next(error);
			});
			stream.pipe(response);
		}).catch(error => {
			if (error instanceof Error && "code" in error && error.code === "ENOENT") {
				next();
				return;
			}
			next(error instanceof Error ? error : new Error(String(error)));
		});
	};
}

const precompressedAssetsPlugin: Plugin = {
	name: "serve-precompressed-assets",
	configurePreviewServer(server) {
		const outDir = path.resolve(server.config.root, server.config.build.outDir);
		server.middlewares.use(precompressedMiddleware(outDir, server.config.base));
	}
};

export default defineConfig({
	plugins: [precompressedAssetsPlugin]
});