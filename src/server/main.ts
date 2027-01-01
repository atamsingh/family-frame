/**
 * The family frame.
 *
 *   PORT          default 4800
 *   HOST          default 127.0.0.1, this computer only; 0.0.0.0 to be reachable from others
 *   DATABASE_URL  any Postgres; without it, an embedded one
 *   DATA_DIR      where the embedded one keeps its files; default .data/db. In production one of these two must be set
 *   KEYS_SECRET   random text that locks saved keys; without it, one is made in DATA_DIR. With DATABASE_URL, keys can only
 *                 be saved when it's set. If it changes, saved keys have to be pasted in again
 *   MODULES_OFF   "all", or module ids with commas: start with those switched off, to get past one that breaks the app
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { Vault } from "./vault.ts";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const port = Number(process.env.PORT ?? 4800);
const hostname = process.env.HOST ?? "127.0.0.1";
const offList = (process.env.MODULES_OFF ?? "").split(",").map((s) => s.trim()).filter(Boolean);

// A container's own disk is wiped on every restart, so don't quietly keep a family's data there.
if (process.env.NODE_ENV === "production" && !process.env.DATABASE_URL && !process.env.DATA_DIR) {
  console.error("Set DATABASE_URL to a Postgres connection string (or DATA_DIR to a folder that is kept).");
  process.exit(1);
}
const dir = process.env.DATA_DIR ?? here("../../.data/db");
const db = await openDb({ url: process.env.DATABASE_URL, dir });
const secret = process.env.KEYS_SECRET || (process.env.DATABASE_URL ? undefined : Vault.secretIn(`${dir.replace(/\/+$/, "")}-keys-secret`));
// Modules run in this process, so don't leave it lying around.
delete process.env.KEYS_SECRET;
// The page names its scripts by their contents, so this changes with every new build.
const build = createHash("sha256").update(readFileSync(here("../../dist/index.html"))).digest("hex").slice(0, 12);
const { app, modules } = await createApp(db, { build, secret, off: (id) => offList.includes("all") || offList.includes(id) });

app.use("*", async (c, next) => {
  await next();
  if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", c.req.path.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache");
});
// Where an app like Claude sends people to allow it. Never inside another site's page, where a press could be tricked out of them.
app.get("/connect", async (c, next) => {
  c.header("X-Frame-Options", "DENY");
  c.header("Content-Security-Policy", "frame-ancestors 'none'");
  c.header("Referrer-Policy", "no-referrer");
  await next();
}, serveStatic({ path: here("../../dist/index.html") }));
// The same app, drawn for a phone, with what a phone needs to keep it on its home screen.
for (const path of ["/m", "/pages/m"]) app.get(path, serveStatic({ path: here("../../dist/phone.html") }));
// Every other screen has its own address, and the list of them is at /pages.
for (const path of ["/pages", "/pages/:screen"]) app.get(path, serveStatic({ path: here("../../dist/index.html") }));
// Someone else's phone, with a link. What's in the address is a secret, so no other site gets to see it. An app kept on a home screen
// starts at the same address, because an iPhone doesn't give it the browser's cookies.
const built = (name: string) => readFile(here(`../../dist/${name}`), "utf8");
for (const path of ["/p/*", "/s/*"]) app.use(path, async (c, next) => {
  c.header("Cache-Control", "no-store");
  c.header("Referrer-Policy", "no-referrer");
  c.header("X-Robots-Tag", "noindex");
  c.header("X-Frame-Options", "DENY");
  await next();
});
app.get("/s/:key{\\w+}", serveStatic({ path: here("../../dist/index.html") }));
app.get("/p/:key{\\w+}", async (c) => c.html((await built("phone.html")).replace("/phone.webmanifest", `/p/${c.req.param("key")}/app.webmanifest`)));
app.get("/p/:key{\\w+}/app.webmanifest", async (c) => c.json({ ...JSON.parse(await built("phone.webmanifest")), start_url: `/p/${c.req.param("key")}` }, 200, { "Content-Type": "application/manifest+json" }));
app.use("*", serveStatic({ root: here("../../dist") }));

const server = serve({ fetch: app.fetch, port, hostname }, () => console.log(`family frame: http://localhost:${port}`));

let closing = false;
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, async () => {
    if (closing) return;
    closing = true;
    server.close();
    await modules.stopAll();
    await db.close();
    process.exit(0);
  });
}
