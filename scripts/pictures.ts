/**
 * Makes the pictures for a README, in the folder's own docs folder.
 *
 *   npm run pictures -- ../family-frame-module-clock   a module: views.png, themes.png and, with one, page.png, phone.png and screensaver.png
 *   npm run pictures -- ../my-theme               a theme: theme.png, a tall wall, a wide one and a full page in each of its looks, and its screensaver.png
 *   npm run pictures -- ../my-seasons             seasons: the same for every day, in docs/<its id>.png, and the screensaver on each in
 *                                                 docs/<its id>-screensaver.png. Name a few days after it to draw only those
 *   npm run sizes -- ../my-module [data.mjs] [folder]   every size a module's views can have, into that folder or a new one, and a
 *                                                 list of what's cut off, scrolls or leaves a tile empty
 *
 * Checks module.json, theme.json or seasons.json first, the same way a frame does. Draws modules by themselves, with no server behind
 * them, so views that need theirs show example data or an error. Uses the Chrome on this computer; set CHROME to use
 * another.
 */
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { Manifest } from "../src/contract.ts";
import { PHONE, gridFor, parseSize, phoneView, rangeOf, screensaverView } from "../src/layout.ts";
import { FACE_CSS } from "../src/people.ts";
import { parseManifest } from "../src/server/modules.ts";
import { fillSettings, settingsOf } from "../src/settings.ts";
import { type Collection, parseCollection } from "../src/seasons.ts";
import { type Look, type Theme, lookAt, mapFiles, parseTheme } from "../src/themes.ts";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WIDTH = 1200;
/** For every size: a cell on a 1080p wall, how wide a sheet of them is, and how much smaller its picture gets, which Chrome allows down to half. */
const CELL = 90, SHEET = 4800, SMALLER = 0.5;
const everySize = process.argv.includes("--every-size");
const [from = ".", ...rest] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const folder = resolve(from);

/** A theme from a folder, with its pictures and fonts where Chrome can find them. */
async function readTheme(from: string) {
  const theme: Theme = parseTheme(await readFile(join(from, "theme.json"), "utf8"));
  const at = (file: string) => pathToFileURL(join(from, file)).href;
  for (const look of theme.looks) for (const [k, v] of Object.entries(look.vars)) look.vars[k as keyof typeof look.vars] = mapFiles(v, at);
  return { ...theme, css: theme.fonts.map((f) => `@font-face{font-family:"${f.family}";font-weight:${f.weight};font-style:${f.style};src:url("${at(f.file)}")}`).join("\n") };
}
/** The modules in the pictures, by id. */
const modules = new Map<string, { manifest: Manifest; code: string }>();
async function addModule(from: string) {
  const manifest = parseManifest(await readFile(join(from, "module.json"), "utf8"));
  modules.set(manifest.id, { manifest, code: await readFile(join(from, "views.js"), "utf8") });
  return manifest;
}
const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

const fonts = ["@fontsource-variable/atkinson-hyperlegible-next/index.css", "@fontsource-variable/bricolage-grotesque/index.css", "@fontsource-variable/fredoka/index.css", "@fontsource/patrick-hand/latin-400.css", "@fontsource/cabin-sketch/latin-700.css"]
  .map((f) => `@import url("${new URL(`../node_modules/${f}`, import.meta.url)}");`).join("\n");

/** For `npm run sizes`: a file that stands in for the server half. */
const data = everySize && rest[0] ? Buffer.from(await readFile(resolve(rest[0]), "utf8")).toString("base64") : null;

interface Shot { module: string; view: string; size: string; w: number; h: number; /** Settings that nobody chose. */ given?: object }

const attr = (s: string) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
const wear = (look: Look, cell: number) => attr(Object.entries({ ...look.vars, "--cell": `${cell}px`, "color-scheme": look.dark ? "dark" : "light" }).map(([k, v]) => `${k}:${v}`).join(";"));
/** As big as on a wall, where a tile leaves a little room around it. */
const tile = (s: Shot, cell: number, look: Look, i: number, caption = "") => `<figure><div class="tile" data-shot="${attr(JSON.stringify({ ...s, cell, dark: look.dark, settings: s.given ?? fillSettings(settingsOf(modules.get(s.module)!.manifest, s.view), {}) }))}"
  style="width:${(s.w - 0.14) * cell}px;height:${(s.h - 0.14) * cell}px;${look.cards ? `--card:${look.cards[i % look.cards.length]}` : ""}"></div>${caption && `<figcaption>${caption}</figcaption>`}</figure>`;

const page = (body: string, css = "") => `<!doctype html><meta charset="utf-8"><style>${fonts}
  ${css}
  * { box-sizing: border-box; } body { margin: 0; width: ${WIDTH}px; } figure { margin: 0; }
  .band { padding: 28px; background: var(--backdrop); color: var(--ink); font-family: var(--font); }
  .band h2 { display: inline-block; margin: 0 0 16px; padding: 4px 14px; border-radius: 8px; background: var(--card); font: 700 24px/1.3 var(--font-display); }
  .row { display: flex; flex-wrap: wrap; gap: 16px; align-items: end; } .row + .row { margin-top: 28px; }
  .tile { background: var(--card); border: var(--card-border); box-shadow: var(--card-shadow); border-radius: var(--radius); overflow: hidden; font-size: calc(var(--cell) * .3 * var(--text-scale, 1)); margin: calc(var(--cell) * .07); }
  .two { display: grid; grid-template-columns: 1fr 1fr; } .looks { display: flex; justify-content: space-between; margin-bottom: 20px; } .looks > div:last-child { width: 640px; display: grid; gap: 20px; align-content: start; }
  .screen { background: var(--backdrop); color: var(--ink); font-family: var(--font); display: grid; place-content: center; overflow: hidden; } .wall { position: relative; } .wall > div { position: absolute; }
  .wall figure, .wall .tile { width: 100% !important; height: 100% !important; margin: 0; } .bar { height: 100%; background: var(--card); border: var(--card-border); border-radius: var(--radius); }
  .colours { margin-top: 20px; padding: 16px; display: flex; flex-wrap: wrap; gap: 10px 18px; align-items: center; background: var(--card); border-radius: 12px; font-size: 20px; }
  .colours span { padding: 6px 14px; border-radius: 8px; } .colours i { border-top: 3px solid var(--line); flex-basis: 100%; font-style: normal; }
  figcaption { display: inline-block; margin-top: 6px; padding: 1px 9px; border-radius: 6px; background: var(--card); font-size: 16px; }
</style>${body}<script type="module">
  // Always the same moment, so the pictures only change when the module does.
  const moment = new Date(2027, 4, 14, 10, 8, 24).getTime(), Real = Date;
  globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(moment); } static now() { return moment; } };
  const code = ${JSON.stringify(Object.fromEntries([...modules].map(([id, m]) => [id, Buffer.from(m.code).toString("base64")])))};
  const FACE_CSS = ${JSON.stringify(FACE_CSS)};
  const given = ${data ? `await import("data:text/javascript;base64,${data}")` : "{}"};
  const mounts = Object.fromEntries(await Promise.all(Object.entries(code).map(async ([id, c]) => [id, (await import("data:text/javascript;base64," + c)).mount])));
  await Promise.all([...document.querySelectorAll("[data-shot]")].flatMap((e) => ["--font-display", "--font"].map((n) => getComputedStyle(e).getPropertyValue(n))).flatMap((f) => [document.fonts.load("700 40px " + f), document.fonts.load("400 40px " + f)]));
  for (const host of document.querySelectorAll("[data-shot]")) {
    const { module, view, size, w, h, cell, dark, settings } = JSON.parse(host.dataset.shot);
    host.style.setProperty("--text-scale", given.text ?? 1);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{display:block}*{box-sizing:border-box}.module{height:100%}" + FACE_CSS + "</style><div class=module></div>";
    const nothing = () => {};
    const face = (p) => { if (!p?.name) return null; const e = document.createElement("span"); e.className = "ff-face"; e.style.background = p.color; e.innerHTML = "<span></span>"; e.firstChild.textContent = p.name[0]; return e; };
    try {
      await mounts[module](root.lastChild, { view, size, cols: w, rows: h, cell, text: given.text ?? 1, settings: { ...settings, ...given.settings }, example: !given.call, call: given.call ?? (async () => { throw new Error("no server in a picture"); }), openFull: nothing, openSetup: nothing, maySetUp: true, opened: null, stayOpen: nothing, fillScreen: nothing, close: nothing, onRefresh: nothing, who: async () => null, pick: async () => undefined, people: () => given.people ?? [], face: (p) => face(typeof p === "string" ? given.people?.find((x) => x.id === p) : p), isDark: () => dark, onTheme: nothing });
    } catch (e) { root.lastChild.textContent = e.message; }
  }
  ${everySize ? `await new Promise((r) => setTimeout(r, 1500)); // what comes after an answer
  const __name = (f) => f; // the compiler that runs this script adds calls to it
  const lookOver = ${lookOver};
  const found = document.createElement("pre"); found.id = "found"; found.hidden = true;
  found.textContent = btoa(encodeURIComponent(JSON.stringify([...document.querySelectorAll("[data-shot]")].map((e) => { const { w, h } = JSON.parse(e.dataset.shot); return lookOver(e, w, h); }))));
  document.body.append(found);` : ""}
  document.title = String(Math.ceil(document.body.getBoundingClientRect().height));
</script>`;

/** Something in a full page's place. It sits on the page colour, not on a card. */
const onPage = ({ dark, vars }: Look): Look => ({ dark, vars: { ...vars, "--card": vars["--bg"] } });

async function drawModule(): Promise<[string, string][]> {
  const manifest = await addModule(folder);
  const ids: string[] = JSON.parse(await readFile(here("../themes/defaults.json"), "utf8"));
  const shipped = await Promise.all(ids.map((id) => readTheme(here(`../themes/${id}`))));
  const views = manifest.views.map((v) => v.sizes.flatMap((size): Shot[] => (parseSize(size) ? [{ module: manifest.id, view: v.id, size, ...parseSize(size)! }] : []))).filter((v) => v.length);

  const day = lookAt(shipped[0], 12);
  const widest = Math.max(...views.flat().map((s) => s.w));
  const big = Math.floor((WIDTH - 72) / Math.max(widest, 12) / 1.55);
  const all = `<div class="band" style="${wear(day, big)}">${views.map((v, i) => `<div class="row">${v.map((s) => tile(s, big, day, i, `${s.w} × ${s.h}`)).join("")}</div>`).join("")}</div>`;

  // One middling size of each view, in every theme; twice for one that changes with the hour.
  const picks = views.map((v) => v.find((s) => s.w <= 6) ?? v[0]);
  const across = picks.reduce((n, s) => n + s.w, 0);
  const small = Math.floor((WIDTH - 56 - 16 * (picks.length - 1)) / across);
  const looks = shipped.flatMap((t) => (t.looks.length === 1 ? [{ name: t.name, look: t.looks[0] }] : [{ name: `${t.name}, by day`, look: lookAt(t, 12) }, { name: `${t.name}, at night`, look: lookAt(t, 23) }]));
  const themes = looks.map(({ name, look }) => `<div class="band" style="${wear(look, small)}"><h2>${name}</h2><div class="row">${picks.map((s, i) => tile(s, small, look, i)).join("")}</div></div>`).join("");

  // The full page, by day and at night.
  const pageView = manifest.views.find((v) => v.sizes.includes("full"));
  const pages = pageView && `<div class="two">${[12, 23].map((hour) => {
    const look = onPage(lookAt(shipped[0], hour));
    return `<div class="band" style="${wear(look, 45)}">${tile({ module: manifest.id, view: pageView.id, size: "full", w: 12, h: 20 }, 45, look, 0)}</div>`;
  }).join("")}</div>`;
  // The same on a phone.
  const onPhone = phoneView(manifest);
  const phones = onPhone && `<div class="two">${[12, 23].map((hour) => {
    const look = onPage(lookAt(shipped[0], hour));
    return `<div class="band" style="${wear(look, 62)};display:grid;justify-content:center">${tile({ module: manifest.id, view: onPhone.id, size: onPhone.sizes.includes("away") ? "away" : "full", w: PHONE.cols, h: 11 }, 62, look, 0)}</div>`;
  }).join("")}</div>`;
  const saver = screensaverView(manifest);
  return [...(all.includes("data-shot") ? [["views", page(all)], ["themes", page(themes)]] as [string, string][] : []), ...(saver ? [drawSaver(manifest.id, saver.id, day)] : []), ...(pages ? [["page", page(pages)] as [string, string]] : []), ...(phones ? [["phone", page(phones)] as [string, string]] : [])];
}

/** On a tall screen and a wide one. */
function drawSaver(module: string, view: string, look: Look, given?: object): [string, string] {
  const shot = (w: number, h: number, cell: number) => `<div style="${wear(look, cell)};width:${w * cell}px;height:${h * cell}px;background:#000;color:#fff;font-family:${attr(look.vars["--font"])}">${tile({ module, view, size: "screensaver", w, h, given }, cell, look, 0).replace(/width:[^;]+;height:[^;]+;/, `width:${w * cell}px;height:${h * cell}px;margin:0;border:0;border-radius:0;box-shadow:none;background:none;`)}</div>`;
  return ["screensaver", page(`<div style="display:flex;gap:24px;align-items:flex-start">${shot(12, 21, 28)}${shot(21, 12, 40)}</div>`)];
}

/** Every look on a tall wall and a wide one, with the frame's own margins, then a full page and the colours by themselves. */
async function drawTheme(from = folder): Promise<[string, string][]> {
  const theme = await readTheme(from);
  await Promise.all([addModule(here("../modules/clock")), addModule(here("../contributions/starter"))]);
  type Spot = readonly [module: string, view: string, size: string, x: number, y: number];
  const tall: Spot[] = [["clock", "digital", "12x5", 0, 0], ["clock", "date", "4x4", 0, 5], ["clock", "face", "4x4", 4, 5], ["tally", "count", "4x3", 8, 5], ["clock", "words", "6x4", 0, 9], ["tally", "count", "6x4", 6, 9], ["clock", "day", "12x2", 0, 14]];
  const wide: Spot[] = [["clock", "digital", "12x5", 0, 0], ["clock", "face", "6x6", 13, 0], ["clock", "words", "6x4", 0, 6], ["tally", "count", "6x4", 6, 6], ["clock", "date", "4x4", 13, 7]];
  /** A screen of w by h real pixels, drawn at `scale`. */
  const wall = (look: Look, w: number, h: number, scale: number, spots: Spot[]) => {
    const { cols, rows, bar } = gridFor(w, h, 12);
    const cell = Math.floor(Math.min(w / cols, h / rows)) * scale;
    const at = (x: number, y: number, tw: number, th: number, inside: string) => `<div style="left:${x * cell}px;top:${y * cell}px;width:${tw * cell}px;height:${th * cell}px;padding:${cell * 0.07}px">${inside}</div>`;
    const tiles = spots.map(([module, view, size, x, y], i) => at(x, y, parseSize(size)!.w, parseSize(size)!.h, tile({ module, view, size, ...parseSize(size)! }, cell, look, i))).join("");
    return `<div class="screen" style="${wear(look, cell)};width:${w * scale}px;height:${h * scale}px"><div class="wall" style="width:${cols * cell}px;height:${rows * cell}px">${tiles}${at(0, rows - bar, cols, bar, '<div class="bar"></div>')}</div></div>`;
  };
  const cell = 40;
  const body = theme.looks.map((look) => `<div class="looks">${wall(look, 1080, 1920, 0.5, tall)}<div>
    ${wall(look, 1920, 1080, 1 / 3, wide)}
    <div class="band" style="${wear(onPage(look), cell)}">${tile({ module: "tally", view: "page", size: "full", w: 14, h: 8 }, cell, onPage(look), 0)}
      <div class="colours">${["--ink", "--dim", "--accent", "--danger"].map((c) => `<b style="color:var(${c})">${c}</b>`).join("")}<span style="background:var(--field)">--field</span><span style="background:var(--accent);color:var(--on-accent)">--on-accent</span><i>--line</i></div></div>
  </div></div>`).join("");
  if (!theme.screensaver) return [["theme", page(body, theme.css)]];
  modules.set("saver", { manifest: { id: "saver", settings: [] as Manifest["settings"] } as Manifest, code: await readFile(join(from, theme.screensaver), "utf8") });
  return [["theme", page(body, theme.css)], drawSaver("saver", "screensaver", theme.looks[0])];
}

/** Every day of a collection, or only the ones that are named. */
async function drawSeasons(): Promise<[string, string][]> {
  const { days, screensaver }: Collection = parseCollection(await readFile(join(folder, "seasons.json"), "utf8"));
  const unknown = rest.filter((id) => !days.some((d) => d.id === id));
  if (unknown.length) throw new Error(`There's no day called ${unknown.join(" or ")} in seasons.json`);
  const all: [string, string][] = [];
  // One after the other: a day's screensaver is drawn with what was put in place for it.
  for (const d of days.filter((x) => !rest.length || rest.includes(x.id))) {
    const theme = await readTheme(join(folder, d.theme));
    all.push([d.id, (await drawTheme(join(folder, d.theme)))[0][1]]);
    if (!screensaver) continue;
    modules.set("saver", { manifest: { id: "saver", settings: [] as Manifest["settings"] } as Manifest, code: await readFile(join(folder, screensaver), "utf8") });
    all.push([`${d.id}-screensaver`, drawSaver("saver", "screensaver", theme.looks.at(-1)!, { day: { ...d.show, id: d.id, name: d.name } })[1]]);
  }
  return all;
}

/** What `npm run sizes` finds in a tile. Runs in the page, so it can't use anything from here. */
function lookOver(host: HTMLElement, w: number, h: number) {
  const box = host.getBoundingClientRect(), root = host.shadowRoot!.querySelector(".module")!;
  const said = new Set<string>(), short = (e: Element) => JSON.stringify((e.textContent ?? "").trim().replace(/\s+/g, " ").slice(0, 30));
  const seen = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  let least = Infinity;
  const walk = (e: Element, clip: { left: number; top: number; right: number; bottom: number }, dots: boolean) => {
    const s = getComputedStyle(e);
    if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) return;
    const r = e.getBoundingClientRect();
    if (/auto|scroll/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 1 || /auto|scroll/.test(s.overflowX) && e.scrollWidth > e.clientWidth + 1) said.add(`scrolls: ${short(e)}`);
    if (s.overflow !== "visible") clip = { left: Math.max(clip.left, r.left), top: Math.max(clip.top, r.top), right: Math.min(clip.right, r.right), bottom: Math.min(clip.bottom, r.bottom) };
    // Cutting text short with an ellipsis is a choice.
    dots ||= s.textOverflow === "ellipsis" || !["none", ""].includes(s.webkitLineClamp);
    const mark = (q: DOMRect, text: boolean) => {
      const inside = { left: Math.max(q.left, clip.left), top: Math.max(q.top, clip.top), right: Math.min(q.right, clip.right), bottom: Math.min(q.bottom, clip.bottom) };
      if (inside.right - inside.left < 1 || inside.bottom - inside.top < 1) return; // all of it is out of sight, like the rest of a list
      if (text) {
        const size = parseFloat(s.fontSize);
        least = Math.min(least, size);
        if (!dots && (q.left < clip.left - 2 || q.right > clip.right + 2)) said.add(`cut off at the side: ${short(e)}`);
        // A line is taller than its letters, so a little may be missing.
        if (q.top < clip.top - size * 0.3 || q.bottom > clip.bottom + size * 0.3) said.add(`cut off above or below: ${short(e)}`);
      }
      seen.left = Math.min(seen.left, inside.left); seen.top = Math.min(seen.top, inside.top); seen.right = Math.max(seen.right, inside.right); seen.bottom = Math.max(seen.bottom, inside.bottom);
    };
    // A coloured shape is something to see too, but not one that's behind everything.
    if ((!/, 0\)$|^transparent$/.test(s.backgroundColor) || s.backgroundImage !== "none" || parseFloat(s.borderTopWidth) > 0) && r.width * r.height < box.width * box.height * 0.8) mark(r, false);
    if (["svg", "img", "canvas", "video"].includes(e.localName)) return void (r.width && mark(r, false));
    for (const n of e.childNodes) {
      if (n.nodeType !== 3 || !n.nodeValue!.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      for (const q of range.getClientRects()) if (q.width > 0) mark(q, true);
    }
    for (const c of e.children) if (c.localName !== "style") walk(c, clip, dots);
  };
  walk(root, box, false);
  const wide = Math.max(0, seen.right - seen.left) / box.width, high = Math.max(0, seen.bottom - seen.top) / box.height;
  if (!(wide > 0)) said.add("nothing to see");
  else if (wide * high < 0.3) said.add(`mostly empty: what's in it takes ${Math.round(wide * 100)}% of the width and ${Math.round(high * 100)}% of the height`);
  if (least < 15) said.add(`small text: ${Math.round(least)}px`);
  return { size: `${w}x${h}`, said: [...said] };
}

/** Every size between a view's smallest and largest, or the ones it lists, as large as on a 1080p wall and then made smaller. */
async function drawSizes(): Promise<[string, string][]> {
  const manifest = await addModule(folder);
  const theme = lookAt(await readTheme(here("../themes/sky")), 12);
  return manifest.views.flatMap((v): [string, string][] => {
    const range = rangeOf(v);
    const sizes = range
      ? Array.from({ length: range.max.h - range.min.h + 1 }, (_, y) => Array.from({ length: range.max.w - range.min.w + 1 }, (_, x) => ({ w: range.min.w + x, h: range.min.h + y })))
      : [v.sizes.flatMap((s) => parseSize(s) ?? [])];
    if (!sizes.flat().length) return [];
    const rows = sizes.map((row) => `<div class="row">${row.map((s) => tile({ module: manifest.id, view: v.id, size: `${s.w}x${s.h}`, ...s }, CELL, theme, 0, `${s.w} × ${s.h}`)).join("")}</div>`).join("");
    return [[v.id, page(`<div class="band" style="${wear(theme, CELL)}">${rows}</div>`, `body { width: ${SHEET}px !important; } figcaption { font-size: 40px !important; }`)]];
  });
}

const has = (file: string) => access(join(folder, file)).then(() => true, () => false);
const [isTheme, isSeasons] = await Promise.all([has("theme.json"), has("seasons.json")]);
const drawings = await (everySize ? drawSizes() : isSeasons ? drawSeasons() : isTheme ? drawTheme() : drawModule()).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});

const run = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "family-frame-pictures-"));
try {
  const into = everySize ? resolve(rest[1] ?? (await mkdtemp(join(tmpdir(), "family-frame-sizes-")))) : join(folder, "docs");
  await mkdir(into, { recursive: true });
  const draw = async ([name, html]: [string, string]) => {
    const file = join(work, `${name}.html`);
    await writeFile(file, html);
    const chrome = (...args: string[]) =>
      run(CHROME, ["--headless=new", `--user-data-dir=${join(work, name)}`, "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files", "--lang=en-US", `--virtual-time-budget=${everySize ? 30_000 : 8000}`, ...args, pathToFileURL(file).href], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    // Once to learn how tall the page is, once to take the picture.
    const width = everySize ? SHEET : WIDTH;
    const { stdout } = await chrome(`--window-size=${width},1000`, "--dump-dom");
    const height = /<title>(\d+)<\/title>/.exec(stdout)?.[1];
    if (!height) throw new Error(`${name}: the page didn't finish drawing`);
    const out = join(into, `${name}.png`);
    await rm(out, { force: true });
    await chrome(`--window-size=${width},${height}`, `--force-device-scale-factor=${everySize ? SMALLER : 2}`, `--screenshot=${out}`);
    // Chrome says nothing when it gives up on a picture, like one that's very tall.
    if (!(await stat(out).catch(() => null))) throw new Error(`${name}: Chrome made no picture of ${width}x${height}. Try a smaller \`max\`, or fewer sizes at once.`);
    const found: { size: string; said: string[] }[] = everySize ? JSON.parse(decodeURIComponent(atob(/id="found"[^>]*>([^<]*)</.exec(stdout)![1]))) : [];
    const odd = found.filter((f) => f.said.length);
    console.log([`${out} (${width}x${height})${everySize ? `: ${found.length} sizes, ${odd.length} to look at` : ""}`, ...odd.map((f) => `  ${f.size}: ${f.said.join("; ")}`)].join("\n"));
  };
  // Each is a Chrome of its own, so only a few at once.
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let next = drawings.shift(); next; next = drawings.shift()) await draw(next);
  }));
} finally {
  await rm(work, { recursive: true, force: true });
}
