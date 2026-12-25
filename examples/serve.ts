/**
 * Stands in for wherever modules really live: hands them out over HTTP, so installing goes through a link.
 *
 *   npm run examples -- ../family-frame-weather      (also serves that folder, at /weather, the id in its module.json)
 */
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT ?? 4801);
const folders = new Map(["quick-entry", "next-up"].map((id) => [id, fileURLToPath(new URL(`./${id}`, import.meta.url))]));
folders.set("tally", fileURLToPath(new URL("../contributions/starter", import.meta.url)));
for (const path of process.argv.slice(2)) folders.set(JSON.parse(readFileSync(join(path, "module.json"), "utf8")).id, resolve(path));

createServer(async (req, res) => {
  const [, id, name] = /^\/([a-z0-9-]+)\/(module\.json|icon\.svg|views\.js|server\.js)$/.exec(req.url ?? "") ?? [];
  const folder = folders.get(id);
  const body = folder && (await readFile(join(folder, name)).catch(() => null));
  res.writeHead(body ? 200 : 404).end(body || "Not found");
}).listen(port, "127.0.0.1", () => console.log(["Modules:", ...[...folders.keys()].map((id) => `http://localhost:${port}/${id}`)].join("\n  ")));
