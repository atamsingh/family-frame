/** Stands in for wherever modules really live: hands out this folder over HTTP, so installing goes through a link. */
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";

const port = Number(process.env.PORT ?? 4801);
createServer(async (req, res) => {
  const path = /^\/([a-z-]+)\/(module\.json|icon\.svg|views\.js|server\.js)$/.exec(req.url ?? "");
  const body = path && (await readFile(fileURLToPath(new URL(`./${path[1]}/${path[2]}`, import.meta.url))).catch(() => null));
  res.writeHead(body ? 200 : 404).end(body ?? "Not found");
}).listen(port, "127.0.0.1", () => console.log(`example modules: http://localhost:${port}/quick-entry and http://localhost:${port}/next-up`));
