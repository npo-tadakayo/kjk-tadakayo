// admin/ をそのまま配る小さな静的サーバ（画面テスト用・外部の部品なし）
// admin の中のパスは /js/... の絶対パスなので、admin/ をルートにする。
// 127.0.0.1 だけで待ち受ける（同じネットワークの他の機械からは見えない）。
import http from "node:http";
import fs from "node:fs";
import path from "node:path";

const TYPES = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".webp": "image/webp",
  ".woff": "font/woff", ".woff2": "font/woff2", ".mp4": "video/mp4", ".pdf": "application/pdf",
};

export function startServer(root, port) {
  const rootAbs = path.resolve(root);
  const server = http.createServer((req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, "http://x").pathname); } catch (_) { res.writeHead(400); res.end(); return; }
    if (p.includes("\0")) { res.writeHead(400); res.end(); return; }
    if (p.endsWith("/")) p += "index.html";
    let file = path.join(rootAbs, p);
    if (!file.startsWith(rootAbs + path.sep)) { res.writeHead(403); res.end(); return; }
    // cleanUrls（/cases → /cases.html）も本番と同じく受ける
    if (!fs.existsSync(file) && fs.existsSync(file + ".html")) file += ".html";
    fs.readFile(file, (err, buf) => {
      if (err) { res.writeHead(404, { "Content-Type": "text/plain" }); res.end("not found"); return; }
      res.writeHead(200, { "Content-Type": TYPES[path.extname(file).toLowerCase()] || "application/octet-stream",
        "Cache-Control": "no-store" });
      res.end(buf);
    });
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.UI_PORT || 5055);
  startServer(process.argv[2] || "admin", port).then(() => console.log(`serve: http://localhost:${port}/`));
}
