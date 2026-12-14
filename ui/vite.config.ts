import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.dirname(fileURLToPath(import.meta.url));
const engineFile = path.resolve(root, "../engine/src/core/engine-api.ts");
// One shared copy of JSON data, icons and preview-catalog.json lives in ../data.
// It is served at the URLs the UI and engine already use: /data/*.json,
// /icons/*, /preview-catalog.json. The build copies the same files into dist.
const dataDir = path.resolve(root, "../data");
const dataFile = (url: string) => {
  const p = decodeURIComponent(url.split("?")[0]);
  const rel = p.startsWith("/data/")
    ? p.slice(6)
    : p.startsWith("/icons/") || p === "/preview-catalog.json"
      ? p.slice(1)
      : null;
  if (!rel) return null;
  const file = path.resolve(dataDir, rel);
  return file.startsWith(dataDir + path.sep) && fs.existsSync(file) && fs.statSync(file).isFile() ? file : null;
};
const types: Record<string, string> = { ".json": "application/json", ".webp": "image/webp" };
// `vite build --mode artifact`: static build for hosting at any sub-path
// (relative base, no /api sync, only the data the page loads, no account UID).
const ARTIFACT_DATA = [
  "equipment",
  "cards",
  "skills",
  "monsters",
  "enchants",
  "elements",
  "legacy-audit",
  "meta",
  "skill-mechanics",
  "boss-targets",
  "workbench-enchants",
  "divinity-ui",
];
export default defineConfig(({ mode }) => {
  const artifact = mode === "artifact";
  const outDir = path.resolve(root, artifact ? "dist-artifact" : "dist");
  return {
  publicDir: false,
  base: artifact ? "./" : "/",
  define: artifact ? { "import.meta.env.VITE_STATIC_ARTIFACT": JSON.stringify("1") } : {},
  plugins: [
    react(),
    {
      name: "engine-contract-bridge",
      resolveId(id) {
        if (id === "@engine-api")
          return fs.existsSync(engineFile)
            ? engineFile
            : "\0engine-api-pending";
      },
      load(id) {
        if (id === "\0engine-api-pending")
          return `export const engineReady=false; export async function loadCatalog(){const r=await fetch('/preview-catalog.json');if(!r.ok)throw Error('โหลดข้อมูลอุปกรณ์ไม่สำเร็จ');return r.json()}; const pending=()=>{throw Error('ENGINE_NOT_READY')};export const resolveStats=pending;export const simulate=pending;export const compare=pending;`;
      },
    },
    {
      name: "shared-data-folder",
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const file = req.url && dataFile(req.url);
          if (!file) return next();
          res.setHeader("Content-Type", types[path.extname(file)] ?? "application/octet-stream");
          fs.createReadStream(file).pipe(res);
        });
      },
      closeBundle() {
        const out = outDir;
        if (!fs.existsSync(out)) return;
        fs.mkdirSync(path.join(out, "data"), { recursive: true });
        if (artifact) {
          for (const n of ARTIFACT_DATA)
            fs.copyFileSync(path.join(dataDir, n + ".json"), path.join(out, "data", n + ".json"));
          // Privacy: divinity-ui.json is built without rune/character UIDs; refuse if one slipped in.
          if (/"uid"|characterUid/.test(fs.readFileSync(path.join(out, "data", "divinity-ui.json"), "utf8")))
            throw Error("divinity-ui.json contains a UID; rerun prepare-divinity.mjs");
          // Privacy: drop the account/character UID (gear rows carry no UIDs).
          const catalog = JSON.parse(fs.readFileSync(path.join(dataDir, "preview-catalog.json"), "utf8"));
          delete catalog.characterUid;
          fs.writeFileSync(path.join(out, "preview-catalog.json"), JSON.stringify(catalog));
          fs.mkdirSync(path.join(out, "icons"), { recursive: true });
          for (const f of fs.readdirSync(path.join(dataDir, "icons")))
            if (f.endsWith(".webp")) fs.copyFileSync(path.join(dataDir, "icons", f), path.join(out, "icons", f));
          return;
        }
        for (const f of fs.readdirSync(dataDir))
          if (f.endsWith(".json") && f !== "preview-catalog.json")
            fs.copyFileSync(path.join(dataDir, f), path.join(out, "data", f));
        fs.copyFileSync(path.join(dataDir, "preview-catalog.json"), path.join(out, "preview-catalog.json"));
        fs.cpSync(path.join(dataDir, "icons"), path.join(out, "icons"), { recursive: true });
      },
    },
  ],
  server: {
    host: "127.0.0.1",
    port: 5181,
    strictPort: true,
    proxy: { "/api": { target: "http://127.0.0.1:5175", changeOrigin: false } },
    watch: {
      usePolling: true,
      interval: 700,
      ignored: ["**/qa/**", "**/dist/**", "**/research/**", "**/node_modules/**"],
    },
    fs: {
      allow: [
        root,
        path.resolve(root, "../engine/src"),
        dataDir,
        path.resolve(root, "../../node_modules"),
      ],
    },
  },
  build: { outDir, emptyOutDir: true, sourcemap: false },
  };
});
