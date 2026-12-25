import { EventEmitter } from "node:events";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import { DENSITIES, type Density, type FrameState } from "../contract.ts";
import { DEFAULT_THEME, THEMES } from "../themes.ts";
import { Accounts } from "./accounts.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";
import { Modules } from "./modules.ts";
import { Stream } from "./stream.ts";

const COOKIE = "family_frame";
const YEAR = 365 * 24 * 3600;
/** On a new frame's wall from the start. Can be removed like any other module. */
const STARTER = "builtin:clock";

/** What open screens are told: load the frame again, or redraw one module's views. */
type Notice = { what: "frame" } | { what: "refresh"; module: string };

export async function createApp(db: Db, { off, build = "dev" }: { off?: (module: string) => boolean; build?: string } = {}) {
  const screens = new EventEmitter().setMaxListeners(0);
  const tell = (n: Notice) => screens.emit("notice", n);
  const accounts = await Accounts.open(db);
  const stream = await Stream.open(db, (module, message) => console.error(`module ${module}:`, message));
  const modules = await Modules.open(db, stream, accounts, {
    changed: () => tell({ what: "frame" }),
    refresh: (module) => tell({ what: "refresh", module }),
  }, off);
  const settings: { grid: Density; theme: string } = { grid: 12, theme: DEFAULT_THEME };
  for (const { key, value } of (await db.query<{ key: string; value: never }>("SELECT key, value FROM settings")).rows)
    if (key in settings) settings[key as keyof typeof settings] = value;

  const app = new Hono();
  app.onError((e, c) => {
    if (e instanceof Problem) return c.json({ error: e.message }, e.status);
    console.error(e);
    return c.json({ error: "Something went wrong on the server." }, 500);
  });
  app.use("*", bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => c.json({ error: "That's over 10 MB." }, 413) }));

  const body = async (c: Context) => {
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b !== "object") throw new Problem("Expected JSON.");
    return b as Record<string, unknown>;
  };
  const secure = (c: Context) => (c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol).startsWith("https");
  const letIn = (c: Context, token: string) => {
    setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Lax", path: "/", maxAge: YEAR, secure: secure(c) });
    return c.json({ ok: true });
  };

  // Open to anyone
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.get("/api/me", (c) => c.json({ isNew: accounts.isNew, person: accounts.personFor(getCookie(c, COOKIE)) ?? null }));
  app.post("/api/sign-up", async (c) => {
    const token = await accounts.signUp(await body(c));
    // The account exists now, whatever happens to the starter module.
    await modules.install(STARTER).catch((e) => console.error("starter module:", e));
    return letIn(c, token);
  });
  app.post("/api/sign-in", async (c) => letIn(c, await accounts.signIn(await body(c))));

  // Everything else needs a signed-in person.
  const signedIn = async (c: Context, next: () => Promise<void>) => {
    if (!accounts.personFor(getCookie(c, COOKIE))) throw new Problem("Sign in first.", 401);
    await next();
  };
  app.use("/api/*", signedIn);
  app.use("/modules/*", signedIn);
  app.use("/module-files/*", signedIn);

  app.post("/api/sign-out", async (c) => {
    await accounts.signOut(getCookie(c, COOKIE)!);
    deleteCookie(c, COOKIE, { path: "/" });
    return c.json({ ok: true });
  });
  app.get("/api/frame", (c) => c.json({ ...settings, modules: modules.list(), available: modules.available() } satisfies FrameState));
  app.put("/api/settings", async (c) => {
    const want = await body(c);
    if (want.grid !== undefined && !DENSITIES.includes(want.grid as Density)) throw new Problem("The grid can be 6, 12 or 24.");
    if (want.theme !== undefined && !THEMES.some((t) => t.id === want.theme)) throw new Problem("There's no theme with that name.");
    for (const key of ["grid", "theme"] as const) {
      if (want[key] === undefined) continue;
      await db.query("INSERT INTO settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [key, JSON.stringify(want[key])]);
      settings[key] = want[key] as never;
    }
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.post("/api/modules", async (c) => {
    const { link } = await body(c);
    if (typeof link !== "string" || !link.trim()) throw new Problem("Paste a module's link.");
    return c.json({ id: await modules.install(link) });
  });
  app.delete("/api/modules/:id", async (c) => {
    await modules.remove(c.req.param("id"));
    return c.json({ ok: true });
  });

  app.get("/api/live", (c) =>
    streamSSE(c, async (s) => {
      const send = (n: Notice) => void s.writeSSE({ data: JSON.stringify(n) });
      screens.on("notice", send);
      s.onAbort(() => void screens.off("notice", send));
      // Which build this server hands out: a screen left open on an older one reloads itself.
      await s.writeSSE({ event: "hello", data: build });
      // Proxies close a quiet connection.
      while (!s.aborted) {
        await s.sleep(25_000);
        await s.writeSSE({ event: "ping", data: "" });
      }
    }),
  );

  // Pinned files: the address holds the hash, so a browser can keep them for good.
  app.get("/module-files/:id/:hash/:name", (c) => {
    const { id, hash, name } = c.req.param();
    const file = modules.file(id, hash, name);
    if (file === undefined) throw new Problem("No such file.", 404);
    c.header("Cache-Control", "private, max-age=31536000, immutable");
    c.header("X-Content-Type-Options", "nosniff");
    if (name === "icon.svg") c.header("Content-Security-Policy", "default-src 'none'; style-src 'unsafe-inline'");
    return c.body(file, 200, { "Content-Type": name === "icon.svg" ? "image/svg+xml" : "text/javascript; charset=utf-8" });
  });

  app.all("/modules/:id/*", async (c) => {
    const id = c.req.param("id");
    const from = new URL(c.req.url);
    const to = new URL(from.pathname.slice(`/modules/${id}`.length) + from.search, "http://module");
    const headers = new Headers(c.req.raw.headers);
    headers.delete("cookie"); // the person's session is not the module's business
    const hasBody = c.req.method !== "GET" && c.req.method !== "HEAD";
    const answer = await modules.fetch(id, new Request(to, { method: c.req.method, headers, body: hasBody ? await c.req.arrayBuffer() : undefined }));
    const out = new Response(answer.body, answer);
    out.headers.delete("set-cookie");
    return out;
  });

  return { app, stream, modules, accounts };
}
