// Storage: Netlify Blobs in production; a local folder when LOCAL_STORE_DIR is set (for testing).
import fs from "node:fs/promises";
import path from "node:path";

const LOCAL = process.env.LOCAL_STORE_DIR;
let blobs = null;

async function netlifyStore(name) {
  if (!blobs) blobs = await import("@netlify/blobs");
  return blobs.getStore({ name, consistency: "strong" });
}

function localPath(name, key) {
  return path.join(LOCAL, name, ...key.split("/").map(encodeURIComponent));
}

export function store(name) {
  if (LOCAL) {
    return {
      async getJSON(key) {
        try { return JSON.parse(await fs.readFile(localPath(name, key), "utf8")); } catch { return null; }
      },
      async setJSON(key, val) {
        const p = localPath(name, key);
        await fs.mkdir(path.dirname(p), { recursive: true });
        await fs.writeFile(p, JSON.stringify(val));
      },
      async getBytes(key) {
        try {
          const buf = await fs.readFile(localPath(name, key));
          const meta = JSON.parse(await fs.readFile(localPath(name, key) + ".__meta", "utf8").catch(() => "{}"));
          return { data: buf, metadata: meta };
        } catch { return null; }
      },
      async setBytes(key, data, metadata = {}) {
        const p = localPath(name, key);
        await fs.mkdir(path.dirname(p), { recursive: true });
        await fs.writeFile(p, Buffer.from(data));
        await fs.writeFile(p + ".__meta", JSON.stringify(metadata));
      },
      async del(key) {
        await fs.rm(localPath(name, key), { force: true });
        await fs.rm(localPath(name, key) + ".__meta", { force: true });
      },
      async list(prefix) {
        const parts = prefix.split("/").filter(Boolean);
        const dir = path.join(LOCAL, name, ...parts.map(encodeURIComponent));
        try {
          const files = await fs.readdir(dir);
          return files.filter(f => !f.endsWith(".__meta")).map(f => prefix.replace(/\/?$/, "/") + decodeURIComponent(f));
        } catch { return []; }
      },
    };
  }
  return {
    async getJSON(key) { const s = await netlifyStore(name); return (await s.get(key, { type: "json" })) ?? null; },
    async setJSON(key, val) { const s = await netlifyStore(name); await s.setJSON(key, val); },
    async getBytes(key) {
      const s = await netlifyStore(name);
      const r = await s.getWithMetadata(key, { type: "arrayBuffer" });
      return r ? { data: Buffer.from(r.data), metadata: r.metadata || {} } : null;
    },
    async setBytes(key, data, metadata = {}) { const s = await netlifyStore(name); await s.set(key, data, { metadata }); },
    async del(key) { const s = await netlifyStore(name); await s.delete(key); },
    async list(prefix) {
      const s = await netlifyStore(name);
      const p = prefix.replace(/\/?$/, "/");
      const { blobs: items } = await s.list({ prefix: p });
      return items.map(b => b.key).filter(k => !k.slice(p.length).includes("/"));
    },
  };
}

export const db = store("hub-data");
export const files = store("hub-files");

export async function listJSON(prefix) {
  const keys = await db.list(prefix);
  const out = await Promise.all(keys.map(k => db.getJSON(k)));
  return out.filter(Boolean);
}
