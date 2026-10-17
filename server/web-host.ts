import { createReadStream, existsSync, statSync } from "node:fs";
import type { Server as HttpServer, IncomingMessage, ServerResponse } from "node:http";
import path from "node:path";

const TYPES: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".map": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/** Serve the exported site from `dist`. Socket.IO keeps `/socket.io`. */
export function attachWeb(server: HttpServer, webRoot: string): void {
  const root = path.resolve(webRoot);
  server.on("request", (req, res) => {
    if (res.headersSent || res.writableEnded) return;
    const method = req.method ?? "GET";
    if (method !== "GET" && method !== "HEAD") return;
    const pathname = decodeURIComponent((req.url ?? "/").split("?")[0] ?? "/");
    if (pathname.startsWith("/socket.io")) return;
    const relative = pathname.replace(/^\/+/, "");
    const candidate = path.resolve(root, relative);
    if (candidate !== root && !candidate.startsWith(root + path.sep)) {
      res.writeHead(400);
      res.end();
      return;
    }
    sendFile(candidate, root, method, res);
  });
}

function sendFile(candidate: string, root: string, method: string, res: ServerResponse<IncomingMessage>): void {
  let target = candidate;
  const exists = existsSync(target) && statSync(target).isFile();
  if (!exists) target = path.join(root, "index.html");
  if (!existsSync(target)) {
    res.writeHead(404);
    res.end("Not found");
    return;
  }
  const type = TYPES[path.extname(target)] ?? "application/octet-stream";
  res.writeHead(200, {
    "Content-Type": type,
    "Cache-Control": target.endsWith(`${path.sep}index.html`) ? "no-cache" : "public, max-age=3600",
  });
  if (method === "HEAD") {
    res.end();
    return;
  }
  const stream = createReadStream(target);
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
  stream.pipe(res);
}
