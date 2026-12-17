// Local test server: node dev-server.mjs  (stores data in ./.localdata, prints sign-in links)
process.env.LOCAL_STORE_DIR ||= new URL("./.localdata", import.meta.url).pathname;
process.env.DEV_SHOW_LINKS ||= "true";
process.env.HUB_API_KEY ||= "local-test-key";
process.env.HUB_MCP_KEY ||= "local-mcp-key-0123456789abcdef";
const { handle } = await import("./lib/app.mjs");
const { handleMcp } = await import("./lib/mcp.mjs");
import http from "node:http";
import fs from "node:fs/promises";
const PORT = process.env.PORT || 8888;
http.createServer(async (req, res) => {
  const url = `http://localhost:${PORT}${req.url}`;
  if (req.url.startsWith("/api/") || req.url.startsWith("/mcp")) {
    const chunks = []; for await (const c of req) chunks.push(c);
    const r = await (req.url.startsWith("/mcp") ? handleMcp : handle)(new Request(url, { method: req.method, headers: req.headers, body: ["GET","HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks) }));
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer())); return;
  }
  const file = req.url.split("?")[0].match(/\.\w+$/) ? req.url.split("?")[0] : "/index.html";
  try { const b = await fs.readFile("public" + file); const types = { html: "text/html", svg: "image/svg+xml", css: "text/css", js: "application/javascript" }; res.writeHead(200, { "content-type": types[file.split(".").pop()] || "application/octet-stream" }); res.end(b); }
  catch { res.writeHead(404); res.end(); }
}).listen(PORT, () => console.log("Hub on http://localhost:" + PORT));
