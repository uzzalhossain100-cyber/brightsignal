/**
 * BrightSignal local dev server — zero dependencies.
 *   node devserver.js          -> http://localhost:3000
 * Serves index.html at /, static assets from the repo root, and /api/live-market.
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const live = require("./api/live-market.js");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8", ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml", ".png": "image/png", ".txt": "text/plain; charset=utf-8",
  ".ico": "image/x-icon", ".apk": "application/vnd.android.package-archive", ".webp": "image/webp",
};

http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = decodeURIComponent(url.pathname);

  if (p === "/api/live-market" || p === "/api/live-market/") return live(req, res);
  if (p === "/health") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    return res.end(JSON.stringify({ status: "ok", uptime: process.uptime() }));
  }

  const rel = p === "/" || p === "/app" ? "index.html" : p.replace(/^\/+/, "");
  const file = path.join(ROOT, rel);

  if (!file.startsWith(ROOT) || rel.startsWith("api/")) { res.statusCode = 403; return res.end("forbidden"); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.statusCode = 404; return res.end("not found"); }
    res.statusCode = 200;
    res.setHeader("Content-Type", TYPES[path.extname(file).toLowerCase()] || "application/octet-stream");
    res.setHeader("Cache-Control", p === "/" ? "no-cache" : "public, max-age=300");
    res.end(buf);
  });
}).listen(PORT, "0.0.0.0", () => console.log("BrightSignal dev server -> http://localhost:" + PORT));
