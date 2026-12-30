/**
 * Stands in for wherever modules really live: hands them out over HTTP, so installing goes through a link.
 *
 *   npm run examples -- ../family-frame-module-weather      (also serves that folder, at /weather, the id in its module.json)
 *   npm run examples -- ../my-theme                  (a theme works the same way, and so do seasons, at /seasons)
 */
import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT ?? 4801);
const folders = new Map(["quick-entry", "next-up"].map((id) => [id, fileURLToPath(new URL(`./${id}`, import.meta.url))]));
folders.set("tally", fileURLToPath(new URL("../contributions/starter", import.meta.url)));
for (const path of process.argv.slice(2)) {
  const about = ["module.json", "theme.json", "seasons.json"].map((f) => join(path, f)).find(existsSync);
  if (!about) throw new Error(`${resolve(path)} has no module.json, theme.json or seasons.json`);
  folders.set(JSON.parse(readFileSync(about, "utf8")).id ?? "seasons", resolve(path));
}

createServer(async (req, res) => {
  const [, id, name] = /^\/([a-z0-9-]+)\/((?:[\w-]+\/)*[\w-]+\.(?:json|js|svg|png|jpe?g|webp|woff2))$/.exec(req.url ?? "") ?? [];
  const folder = folders.get(id);
  const body = folder && (await readFile(join(folder, name)).catch(() => null));
  res.writeHead(body ? 200 : 404).end(body || "Not found");
}).listen(port, "127.0.0.1", () => console.log(["Serving:", ...[...folders.keys()].map((id) => `http://localhost:${port}/${id}`)].join("\n  ")));
