import { EventEmitter } from "node:events";
import { Hono, type Context } from "hono";
import { bodyLimit } from "hono/body-limit";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { streamSSE } from "hono/streaming";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { FrameState } from "../contract.ts";
import { Access, readAllowed } from "./access.ts";
import { Accounts } from "./accounts.ts";
import { Connect, Refused, metadata, register } from "./connect.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";
import { answer } from "./mcp.ts";
import { Helpers } from "./helpers.ts";
import { Keys } from "./keys.ts";
import { Modules } from "./modules.ts";
import { readParcel } from "./parcel.ts";
import { Phones, forPhone } from "./phones.ts";
import { Screens } from "./screens.ts";
import { Senders } from "./senders.ts";
import { kindAt } from "./source.ts";
import { Stream } from "./stream.ts";
import { PLAIN } from "../themes.ts";
import { Themes } from "./themes.ts";
import { Secrets } from "./secrets.ts";
import { Vault } from "./vault.ts";
import { SEASONS, homeFor, screensaverOf, screensavers } from "../layout.ts";
import { frameOn } from "../screens.ts";
import { Seasons } from "./seasons.ts";
import { dateIn } from "../seasons.ts";
import { Wall, fitPhone } from "./wall.ts";

/** Browsers share cookies between ports, so a second frame on one computer needs a name of its own. */
const cookieFor = (c: Context) => {
  const port = /:(\d+)$/.exec(c.req.header("host") ?? "")?.[1];
  return port && port !== "4800" ? `family_frame_${port}` : "family_frame";
};
const YEAR = 365 * 24 * 3600;

/** What open screens are told: load the frame again, or redraw one module's views. */
type Notice = { what: "frame" } | { what: "refresh"; module: string };

export async function createApp(db: Db, { off, build = "dev", secret, times, patience = 50_000, clock = Date.now }: { off?: (module: string) => boolean; build?: string; secret?: string; times?: { wait: number; away: number }; patience?: number; clock?: () => number } = {}) {
  const screens = new EventEmitter().setMaxListeners(0);
  const tell = (n: Notice) => screens.emit("notice", n);
  const accounts = await Accounts.open(db);
  const stream = await Stream.open(db, (module, message) => console.error(`module ${module}:`, message));
  const vault = new Vault(secret);
  const [keys, secrets] = [await Keys.open(db, vault), await Secrets.open(db, vault)];
  // It shows on the module's page too, so screens load the frame again as well.
  const senders = await Senders.open(db);
  const helpers = await Helpers.open(db, (module) => (tell({ what: "frame" }), tell({ what: "refresh", module })), times);
  const modules = await Modules.open(db, stream, accounts, keys, secrets, helpers, senders, {
    changed: () => tell({ what: "frame" }),
    refresh: (module) => tell({ what: "refresh", module }),
  }, off);
  const themes = await Themes.open(db);
  const seasons = await Seasons.open(db);
  const wall = await Wall.open(db, modules.list());
  const dressed = () => {
    const [own, day] = [themes.list(), seasons.state(dateIn(accounts.timezone ?? "UTC", clock()), (id) => themes.has(id))];
    return { themes: [...own, ...seasons.themes()], seasons: day, ownTheme: wall.state.theme, theme: day?.look && day.today ? day.today.theme : wall.state.theme };
  };
  const savers = () => screensavers({ modules: modules.list(), ...dressed() });
  /** Once a minute: screens are told when another day begins, and what's new is looked for once a day. */
  let day = JSON.stringify(dressed().seasons?.today);
  const minute = async () => {
    const now = JSON.stringify(dressed().seasons?.today);
    if (now !== day) tell({ what: "frame" });
    day = now;
    if (await seasons.look(clock())) tell({ what: "frame" });
  };
  setInterval(() => void minute().catch((e) => console.error("seasons:", e)), 60_000).unref();
  const access = await Access.open(db);
  const phones = await Phones.open(db);
  const extra = await Screens.open(db);
  const connect = new Connect(access);
  const installed = (id: string) => modules.list().find((m) => m.id === id)!;

  const app = new Hono();
  app.onError((e, c) => {
    if (e instanceof Problem) return c.json({ error: e.message }, e.status);
    if (e instanceof Refused) return c.json({ error: e.code, error_description: e.message }, 400);
    console.error(e);
    return c.json({ error: "Something went wrong on the server." }, 500);
  });
  const line = (c: Context, text: string, status: ContentfulStatusCode = 200) => c.text(text, status, { "Cache-Control": "no-store" });
  app.use("*", bodyLimit({ maxSize: 10 * 1024 * 1024, onError: (c) => (modules.addressAt(c.req.path) ? line(c, "That's over 10 MB. Send less, or make the pictures smaller.", 413) : c.json({ error: "That's over 10 MB." }, 413)) }));

  const body = async (c: Context) => {
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b !== "object") throw new Problem("Expected JSON.");
    return b as Record<string, unknown>;
  };
  const linkIn = ({ link }: Record<string, unknown>, otherwise: string) => {
    if (typeof link !== "string" || !link.trim()) throw new Problem(otherwise);
    return link.trim();
  };
  const secure = (c: Context) => (c.req.header("x-forwarded-proto") ?? new URL(c.req.url).protocol).startsWith("https");
  const letIn = (c: Context, token: string) => {
    setCookie(c, cookieFor(c), token, { httpOnly: true, sameSite: "Lax", path: "/", maxAge: YEAR, secure: secure(c) });
    return c.json({ ok: true });
  };

  // Open to anyone
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.get("/api/me", (c) => c.json({ isNew: accounts.isNew, person: accounts.personFor(getCookie(c, cookieFor(c))) ?? null }));
  app.post("/api/sign-up", async (c) => {
    const want = await body(c);
    const token = await accounts.signUp(want);
    // The account exists now, whatever happens to the default modules.
    await wall.setScreen(want.screen);
    await accounts.setTimezone(want.timezone).catch(() => {}); // the first wall to open says it instead
    for (const id of await modules.installDefaults()) await wall.show(installed(id));
    return letIn(c, token);
  });
  app.post("/api/sign-in", async (c) => letIn(c, await accounts.signIn(await body(c))));
  // A phone or a screen with a link. Its key takes the place of a session in the same cookie, so a browser is only ever one of them.
  app.post("/api/join", async (c) => {
    c.header("Cache-Control", "no-store");
    const { key, instead } = await body(c);
    const phone = phones.enter(key), screen = extra.enter(key), token = getCookie(c, cookieFor(c)), here = accounts.personFor(token);
    if (!phone && !screen) throw new Problem("This link doesn't work any more. Ask for a new one.", 401);
    const guest = phone ? { person: accounts.list().find((p) => p.id === phone.person)! } : { screen: { id: screen!.id, name: screen!.name } };
    if (here && !instead) return c.json({ here, ...guest }, 409);
    if (here) await accounts.signOut(token!);
    letIn(c, key as string);
    return c.json(guest);
  });

  // Helpers aren't people: each has a secret that opens only its own line.
  app.get("/helpers/:module/:helper", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await helpers.next(c.req.param("module"), c.req.param("helper"), c.req.header("authorization"), c.req.raw.signal));
  });
  app.post("/helpers/:module/:helper", async (c) => c.json(await helpers.say(c.req.param("module"), c.req.param("helper"), c.req.header("authorization"), () => c.req.text())));

  // Assistants have a key of their own, which opens this one address. It's never asked for a cookie, so another site
  // that's open in someone's browser can't use it for them.
  const origin = (c: Context) => `${secure(c) ? "https" : "http"}://${c.req.header("host") ?? new URL(c.req.url).host}`;
  app.all("/mcp", async (c) => {
    c.header("Cache-Control", "no-store");
    const key = access.open(c.req.header("authorization"));
    if (!key) {
      const why = c.req.header("authorization") ? ', error="invalid_token"' : "";
      c.header("WWW-Authenticate", `Bearer resource_metadata="${origin(c)}/.well-known/oauth-protected-resource/mcp"${why}`);
      return c.json({ error: "This needs a key from the frame's Settings, under AI and keys." }, 401);
    }
    if (c.req.method !== "POST") return c.body(null, 405, { Allow: "POST" });
    const said = await answer(await c.req.json().catch(() => null), (name) => c.req.header(name), key, {
      people: () => accounts.list(), timezone: () => accounts.timezone ?? "UTC", actions: () => modules.actions(),
      act: (module, action, input, by) => modules.act(module, action, input, by), count: (id) => access.count(id),
    });
    return said.body === undefined ? c.body(null, said.status as 202) : c.json(said.body, said.status as 200);
  });
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"])
    app.get(path, (c) => c.json({ resource: `${origin(c)}/mcp`, authorization_servers: [origin(c)], bearer_methods_supported: ["header"], resource_name: "Family Frame" }));
  app.get("/.well-known/oauth-authorization-server", (c) => c.json(metadata(origin(c))));
  app.post("/connect/register", async (c) => c.json(register(await body(c)), 201));
  app.post("/connect/token", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await connect.trade(new URLSearchParams(await c.req.text())));
  });

  // Where things outside, like a phone, send something to a module. Each has a key for one address, which can only send.
  // The answer is always one line of text, which a phone can show as it is.
  const receive = async (c: Context) => {
    const at = modules.addressAt(c.req.path);
    const from = at && senders.open(c.req.header("authorization"), at.module, at.address.id);
    // The same for a wrong key as for a module that isn't there, so nobody can find out which there are.
    if (!from) return line(c, "This needs the key you got with the address. Send it as: Authorization: Bearer, and then the key.", 401);
    try {
      const pass = senders.enter(from.id, accounts.timezone ?? "UTC");
      if ("skip" in pass) return line(c, pass.skip);
      const { id, name, person, note } = from;
      const work = readParcel(c.req.raw, at.address.takes).then((got) => modules.receive(at.module, at.address.id, { ...got, from: { id, name, person, note } }));
      work.then(() => pass.done(true), () => pass.done(false));
      // A phone gives up after a minute, though the module may well finish.
      let timer: NodeJS.Timeout | undefined;
      const late = new Promise<null>((ok) => (timer = setTimeout(ok, patience, null)));
      const said = await Promise.race([work, late]).finally(() => clearTimeout(timer));
      return said === null ? line(c, "Got it. It's still working on it.", 202) : line(c, said);
    } catch (e) {
      if (e instanceof Problem) return line(c, e.message, e.status);
      console.error("receiving something:", e);
      return line(c, "Something went wrong on the frame.", 500);
    }
  };
  app.post("/in/*", receive);
  app.post("/:path", (c, next) => (modules.addressAt(c.req.path) ? receive(c) : next()));

  // Everything else needs a signed-in person, or a phone or screen with a link, which gets only what's named here for it.
  const guestBy = (key: unknown) => phones.enter(key) ?? extra.enter(key);
  const visitors = (allowed: (c: Context, pages: string[]) => boolean) => async (c: Context, next: () => Promise<void>) => {
    if (!accounts.personFor(getCookie(c, cookieFor(c)))) {
      const guest = guestBy(getCookie(c, cookieFor(c)));
      if (!guest) throw new Problem("Sign in first.", 401);
      if (!allowed(c, guest.pages)) throw new Problem("This screen can't open that.", 403);
    }
    await next();
  };
  app.use("/api/*", visitors((c) => c.req.method === "GET" && ["/api/frame", "/api/live"].includes(c.req.path)));
  for (const path of ["/modules/:id/*", "/module-files/:id/*"]) app.use(path, visitors((c, pages) => pages.includes(c.req.param("id") ?? "")));
  for (const path of ["/theme-files/*", "/season-files/*"]) app.use(path, visitors(() => true));

  app.post("/api/sign-out", async (c) => {
    await accounts.signOut(getCookie(c, cookieFor(c))!);
    deleteCookie(c, cookieFor(c), { path: "/" });
    return c.json({ ok: true });
  });
  app.get("/api/frame", (c) => {
    const all = { ...wall.state, people: accounts.members(), timezone: accounts.timezone, modules: modules.list(), available: modules.available(), ...dressed(), availableThemes: themes.available(), screens: extra.list(), maySetUp: true } satisfies FrameState;
    const key = getCookie(c, cookieFor(c));
    if (accounts.personFor(key)) return c.json(all);
    const screen = extra.enter(key);
    if (screen) {
      extra.seen(screen.id);
      const on = frameOn(all, screen), saver = screensaverOf(on);
      return c.json({
        ...on, phone: null, screens: [], maySetUp: screen.setup, modules: on.modules.map(forPhone), available: [], availableThemes: [],
        // Only the one that's on, and only if it's from something this screen can open.
        screensaver: { chosen: saver?.id ?? null, after: saver ? all.screensaver.after : 0, settings: saver && all.screensaver.settings[saver.id] ? { [saver.id]: all.screensaver.settings[saver.id] } : {} },
      } satisfies FrameState);
    }
    const phone = phones.enter(key)!, home = homeFor(phone, all);
    phones.seen(phone.id);
    return c.json({
      ...all, phone: home, tiles: all.tiles.filter((t) => phone.pages.includes(t.module)), bar: home.bar, modules: all.modules.filter((m) => phone.pages.includes(m.id)).map(forPhone), available: [], availableThemes: [],
      screensaver: { chosen: null, after: 0, settings: {} }, screens: [], maySetUp: phone.setup,
    } satisfies FrameState);
  });
  /** Any module may show people or go by the day: screens draw all their views again once they have the change. */
  const familyChanged = (c: Context) => {
    tell({ what: "frame" });
    return c.json({ ok: true });
  };
  app.post("/api/people", async (c) => (await accounts.add(await body(c)), familyChanged(c)));
  app.put("/api/people/:id", async (c) => (await accounts.change(c.req.param("id"), await body(c)), familyChanged(c)));
  app.delete("/api/people/:id", async (c) => (await accounts.remove(c.req.param("id")), phones.leave(c.req.param("id")), familyChanged(c)));
  app.put("/api/timezone", async (c) => {
    const { timezone, first } = await body(c);
    // A screen's guess, for a frame from before it had one. Never replaces what someone chose.
    if (first && accounts.timezone) return c.json({ ok: true });
    await accounts.setTimezone(timezone);
    return familyChanged(c);
  });
  app.put("/api/theme", async (c) => {
    const { theme } = await body(c);
    if (!themes.has(theme)) throw new Problem("There's no theme with that name.");
    await wall.setTheme(theme);
    // Whoever picks a theme expects to see it.
    if (dressed().seasons?.look) await seasons.choose({ look: false }, themes.has.bind(themes));
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.put("/api/style", async (c) => {
    await wall.setStyle(await body(c), (id) => id === PLAIN || themes.has(id));
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  const addTheme = async (link: string) => {
    const id = await themes.install(link);
    tell({ what: "frame" });
    return id;
  };
  const addSeasons = async (link: string) => {
    await seasons.install(link, clock());
    await wall.setStyle({ backdrop: null }, () => true);
    await wall.offer(SEASONS, savers());
    tell({ what: "frame" });
  };
  app.post("/api/themes", async (c) => c.json({ id: await addTheme(linkIn(await body(c), "Paste a theme's link.")) }));
  app.post("/api/seasons", async (c) => {
    await addSeasons(linkIn(await body(c), "Paste a link to seasons."));
    return c.json({ ok: true });
  });
  app.put("/api/seasons", async (c) => {
    const want = await body(c);
    await seasons.choose(want, themes.has.bind(themes));
    if (want.look === true) await wall.setStyle({ backdrop: null }, () => true);
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.post("/api/seasons/look", async (c) => {
    await seasons.look(clock(), true);
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.delete("/api/seasons", async (c) => {
    await seasons.remove();
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.delete("/api/themes/:id", async (c) => {
    const id = c.req.param("id");
    // So there's always one left, and the wall never changes by surprise.
    if (wall.state.theme === id) throw new Problem("Your wall is using that theme. Choose another one first.", 409);
    await themes.remove(id);
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.put("/api/layout", async (c) => {
    await wall.setLayout(await body(c), modules.list());
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.put("/api/phone", async (c) => {
    await wall.setPhone(await body(c), modules.list());
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.put("/api/screensaver", async (c) => {
    await wall.setScreensaver(await body(c), savers());
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  app.put("/api/home", async (c) => {
    await wall.setHome((await body(c)).after);
    tell({ what: "frame" });
    return c.json({ ok: true });
  });
  const addModule = async (link: string) => {
    const had = new Set(modules.list().map((m) => m.id));
    const id = await modules.install(link);
    const before = had.has(id);
    await (before ? wall.refit(installed(id)) : wall.show(installed(id)));
    await phones.refit((home) => fitPhone(installed(id), home));
    await extra.refit(installed(id));
    if (!before) await wall.offer(id, savers());
    tell({ what: "frame" });
    return id;
  };
  app.post("/api/modules", async (c) => c.json({ id: await addModule(linkIn(await body(c), "Paste a module's link.")) }));
  /** Adds whatever is at a link, and says what that was. */
  app.post("/api/add", async (c) => {
    const link = linkIn(await body(c), "Paste a link, or a GitHub repo like owner/repo.");
    const kind = !link.startsWith("builtin:") ? await kindAt(link) : themes.available().some((t) => t.link === link) ? "theme" : "module";
    if (kind === "seasons") {
      await addSeasons(link);
      return c.json({ kind, id: null });
    }
    return c.json({ kind, id: await (kind === "theme" ? addTheme : addModule)(link) });
  });
  /** What has something newer at its link: modules by their id, and themes by "theme:" and theirs. Seasons do it themselves. */
  app.get("/api/updates", async (c) => {
    const [mods, looks] = await Promise.all([modules.newer(), themes.newer()]);
    return c.json({ ...mods, ...Object.fromEntries(Object.entries(looks).map(([id, newer]) => [`theme:${id}`, newer])) });
  });
  const changed = async (c: Context, id: string) => {
    await wall.refit(installed(id));
    await phones.refit((home) => fitPhone(installed(id), home));
    await extra.refit(installed(id));
    tell({ what: "frame" });
    return c.json({ ok: true });
  };
  for (const how of ["update", "undo"] as const)
    app.post(`/api/modules/:id/${how}`, async (c) => {
      await modules[how](c.req.param("id"));
      return changed(c, c.req.param("id"));
    });
  app.put("/api/modules/:id/source", async (c) => {
    await modules.source(c.req.param("id"), linkIn(await body(c), "Paste the module's new link."));
    return changed(c, c.req.param("id"));
  });
  app.delete("/api/modules/:id", async (c) => {
    await modules.remove(c.req.param("id"));
    return c.json({ ok: true });
  });

  const me = (c: Context) => accounts.personFor(getCookie(c, cookieFor(c)))!.id;

  // Keys go in and never come out.
  const noticed = async (c: Context, ids: string[]) => {
    await modules.restart(ids);
    tell({ what: "frame" });
    return c.json({ ok: true });
  };
  app.get("/api/keys", (c) => c.json(keys.list()));
  app.post("/api/keys", async (c) => c.json({ id: await keys.add(await body(c)) }));
  app.put("/api/keys/:id", async (c) => noticed(c, await keys.change(c.req.param("id"), await body(c))));
  app.delete("/api/keys/:id", async (c) => noticed(c, await keys.remove(c.req.param("id"))));
  app.get("/api/keys/:id/models", async (c) => c.json(await keys.models(c.req.param("id"))));
  app.put("/api/modules/:id/needs/:need", async (c) => {
    await modules.pick(c.req.param("id"), c.req.param("need"), await body(c));
    tell({ what: "frame" });
    return c.json({ ok: true });
  });

  // What a module may do with the others, and who may send to it.
  const ok = (c: Context) => (tell({ what: "frame" }), c.json({ ok: true }));
  app.put("/api/modules/:id/may", async (c) => (await modules.allow(c.req.param("id"), await body(c)), ok(c)));
  app.post("/api/modules/:id/addresses/:address", async (c) => {
    c.header("Cache-Control", "no-store");
    const { at, ...made } = await modules.addSender(c.req.param("id"), c.req.param("address"), me(c), await body(c));
    tell({ what: "frame" });
    return c.json({ ...made, address: `${origin(c)}${at}` });
  });
  app.put("/api/modules/:id/senders/:sender", async (c) => (await senders.change(c.req.param("id"), c.req.param("sender"), await body(c)), ok(c)));
  app.delete("/api/modules/:id/senders/:sender", async (c) => (await senders.remove(c.req.param("id"), c.req.param("sender")), ok(c)));

  // Phones with a link. What's in one is only in the answer to making it.
  const linkTo = (c: Context, { id, key }: { id: string; key: string }, at = "p") => {
    tell({ what: "frame" });
    c.header("Cache-Control", "no-store");
    return c.json({ id, link: `${origin(c)}/${at}/${key}` });
  };
  app.get("/api/phones", (c) => c.json(phones.list()));
  app.post("/api/phones", async (c) => linkTo(c, await phones.make(await body(c), accounts.list())));
  app.post("/api/phones/:id/link", async (c) => linkTo(c, { id: c.req.param("id"), ...(await phones.renew(c.req.param("id"))) }));
  app.put("/api/phones/:id", async (c) => (await phones.change(c.req.param("id"), await body(c), accounts.list()), ok(c)));
  app.put("/api/phones/:id/home", async (c) => {
    const { pages } = phones.find(c.req.param("id"));
    await phones.arrange(c.req.param("id"), wall.readPhone(await body(c), modules.list().filter((m) => pages.includes(m.id))));
    return ok(c);
  });
  app.delete("/api/phones/:id", async (c) => (await phones.remove(c.req.param("id")), ok(c)));

  // Screens besides the wall.
  app.post("/api/screens", async (c) => {
    const id = await extra.add(await body(c), modules.list());
    tell({ what: "frame" });
    return c.json({ id });
  });
  app.put("/api/screens/:id", async (c) => (await extra.change(c.req.param("id"), await body(c)), ok(c)));
  app.put("/api/screens/:id/layout", async (c) => (await extra.arrange(c.req.param("id"), await body(c), modules.list()), ok(c)));
  app.delete("/api/screens/:id", async (c) => (await extra.remove(c.req.param("id")), ok(c)));
  app.post("/api/screens/:id/link", async (c) => linkTo(c, { id: c.req.param("id"), key: await extra.link(c.req.param("id")) }, "s"));
  app.delete("/api/screens/:id/link", async (c) => (await extra.unlink(c.req.param("id")), ok(c)));

  // Assistants: their keys, and the page where an app asks for one.
  app.get("/api/access", (c) => c.json(access.list()));
  app.post("/api/access", async (c) => {
    c.header("Cache-Control", "no-store");
    return c.json(await access.make(me(c), await body(c)));
  });
  app.put("/api/access/:id", async (c) => (await access.change(c.req.param("id"), await body(c)), c.json({ ok: true })));
  app.delete("/api/access/:id", async (c) => (await access.remove(c.req.param("id")), c.json({ ok: true })));
  app.get("/api/connect", (c) => c.json(connect.about(new URL(c.req.url).searchParams, origin(c))));
  app.post("/api/connect", async (c) => {
    const { query, allow, ...want } = await body(c);
    return c.json({ to: connect.decide(new URLSearchParams(String(query)), origin(c), me(c), allow === true ? readAllowed(want) : null) });
  });

  /** All a helper needs, in one thing to paste: where to call, and its secret. What's after the # never leaves the helper. */
  app.post("/api/modules/:id/helpers/:helper", async (c) => {
    const { id, helper } = c.req.param();
    const secret = await modules.invite(id, helper);
    c.header("Cache-Control", "no-store");
    return c.json({ code: `${origin(c)}/helpers/${id}/${helper}#${secret}` });
  });
  app.delete("/api/modules/:id/helpers/:helper", async (c) => {
    await modules.dismiss(c.req.param("id"), c.req.param("helper"));
    return c.json({ ok: true });
  });

  app.get("/api/live", (c) =>
    streamSSE(c, async (s) => {
      const [person, token] = [accounts.personFor(getCookie(c, cookieFor(c))), getCookie(c, cookieFor(c))];
      const send = (n: Notice) => {
        // A phone or screen with a link hears about its own modules only. One whose link stopped working loads the frame, and is told so there.
        if (!person && n.what === "refresh" && !guestBy(token)?.pages.includes(n.module)) return;
        void s.writeSSE({ data: JSON.stringify(n) });
      };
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

  const themeFile = (c: Context, name: string, file: Buffer | undefined) => {
    if (!file) throw new Problem("No such file.", 404);
    const kind = name.split(".").at(-1)!.toLowerCase();
    const type = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", woff2: "font/woff2", js: "text/javascript; charset=utf-8" }[kind]!;
    return c.body(new Uint8Array(file), 200, {
      "Content-Type": type, "Cache-Control": "private, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'",
    });
  };
  app.get("/theme-files/:id/:hash/*", (c) => {
    const name = c.req.path.split("/").slice(4).join("/");
    return themeFile(c, name, themes.file(c.req.param("id"), c.req.param("hash"), name));
  });
  app.get("/season-files/:hash/*", (c) => {
    const name = c.req.path.split("/").slice(3).join("/");
    return themeFile(c, name, seasons.file(c.req.param("hash"), name));
  });

  app.all("/modules/:id/*", async (c) => {
    const id = c.req.param("id");
    const from = new URL(c.req.url);
    const to = new URL(from.pathname.slice(`/modules/${id}`.length) + from.search, "http://module");
    const headers = new Headers(c.req.raw.headers);
    headers.delete("cookie"); // the person's session is not the module's business
    headers.delete("x-frame-link");
    // So a module can keep its setup to people who sign in, and links that may do it too. Nothing outside the rails can set it or take it off.
    const key = getCookie(c, cookieFor(c));
    if (!accounts.personFor(key) && !guestBy(key)?.setup) headers.set("x-frame-link", extra.enter(key) ? "screen" : "phone");
    const hasBody = c.req.method !== "GET" && c.req.method !== "HEAD";
    const answer = await modules.fetch(id, new Request(to, { method: c.req.method, headers, body: hasBody ? await c.req.arrayBuffer() : undefined }));
    const out = new Response(answer.body, answer);
    out.headers.delete("set-cookie");
    return out;
  });

  return { app, stream, modules, accounts, helpers, access, minute };
}
