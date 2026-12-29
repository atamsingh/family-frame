/**
 * Makes the pictures for a README, in the folder's own docs folder.
 *
 *   npm run pictures -- ../family-frame-module-clock   a module: views.png, themes.png and, with one, page.png and screensaver.png
 *   npm run pictures -- ../my-theme               a theme: theme.png, a tall wall, a wide one and a full page in each of its looks, and its screensaver.png
 *
 * Checks module.json or theme.json first, the same way a frame does. Draws modules by themselves, with no server behind
 * them, so views that need theirs show example data or an error. Uses the Chrome on this computer; set CHROME to use
 * another.
 */
import { execFile } from "node:child_process";
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { Manifest } from "../src/contract.ts";
import { gridFor, parseSize, screensaverView } from "../src/layout.ts";
import { FACE_CSS } from "../src/people.ts";
import { parseManifest } from "../src/server/modules.ts";
import { fillSettings, settingsOf } from "../src/settings.ts";
import { type Look, type Theme, lookAt, mapFiles, parseTheme } from "../src/themes.ts";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WIDTH = 1200;
const folder = resolve(process.argv[2] ?? ".");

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

interface Shot { module: string; view: string; size: string; w: number; h: number }

const attr = (s: string) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
const wear = (look: Look, cell: number) => attr(Object.entries({ ...look.vars, "--cell": `${cell}px`, "color-scheme": look.dark ? "dark" : "light" }).map(([k, v]) => `${k}:${v}`).join(";"));
/** As big as on a wall, where a tile leaves a little room around it. */
const tile = (s: Shot, cell: number, look: Look, i: number, caption = "") => `<figure><div class="tile" data-shot="${attr(JSON.stringify({ ...s, cell, dark: look.dark, settings: fillSettings(settingsOf(modules.get(s.module)!.manifest, s.view), {}) }))}"
  style="width:${(s.w - 0.14) * cell}px;height:${(s.h - 0.14) * cell}px;${look.cards ? `--card:${look.cards[i % look.cards.length]}` : ""}"></div>${caption && `<figcaption>${caption}</figcaption>`}</figure>`;

const page = (body: string, css = "") => `<!doctype html><meta charset="utf-8"><style>${fonts}
  ${css}
  * { box-sizing: border-box; } body { margin: 0; width: ${WIDTH}px; } figure { margin: 0; }
  .band { padding: 28px; background: var(--backdrop); color: var(--ink); font-family: var(--font); }
  .band h2 { display: inline-block; margin: 0 0 16px; padding: 4px 14px; border-radius: 8px; background: var(--card); font: 700 24px/1.3 var(--font-display); }
  .row { display: flex; flex-wrap: wrap; gap: 16px; align-items: end; } .row + .row { margin-top: 28px; }
  .tile { background: var(--card); border: var(--card-border); box-shadow: var(--card-shadow); border-radius: var(--radius); overflow: hidden; font-size: calc(var(--cell) * .3); margin: calc(var(--cell) * .07); }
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
  const mounts = Object.fromEntries(await Promise.all(Object.entries(code).map(async ([id, c]) => [id, (await import("data:text/javascript;base64," + c)).mount])));
  await Promise.all([...document.querySelectorAll("[data-shot]")].flatMap((e) => ["--font-display", "--font"].map((n) => getComputedStyle(e).getPropertyValue(n))).flatMap((f) => [document.fonts.load("700 40px " + f), document.fonts.load("400 40px " + f)]));
  for (const host of document.querySelectorAll("[data-shot]")) {
    const { module, view, size, w, h, cell, dark, settings } = JSON.parse(host.dataset.shot);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{display:block}*{box-sizing:border-box}.module{height:100%}" + FACE_CSS + "</style><div class=module></div>";
    const nothing = () => {};
    const face = (p) => { if (!p?.name) return null; const e = document.createElement("span"); e.className = "ff-face"; e.style.background = p.color; e.innerHTML = "<span></span>"; e.firstChild.textContent = p.name[0]; return e; };
    try {
      await mounts[module](root.lastChild, { view, size, cols: w, rows: h, cell, settings, example: true, call: async () => { throw new Error("no server in a picture"); }, openFull: nothing, openSetup: nothing, opened: null, stayOpen: nothing, close: nothing, onRefresh: nothing, who: async () => null, pick: async () => undefined, people: () => [], face, isDark: () => dark, onTheme: nothing });
    } catch (e) { root.lastChild.textContent = e.message; }
  }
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
  const saver = screensaverView(manifest);
  return [...(all.includes("data-shot") ? [["views", page(all)], ["themes", page(themes)]] as [string, string][] : []), ...(saver ? [drawSaver(manifest.id, saver.id, day)] : []), ...(pages ? [["page", page(pages)] as [string, string]] : [])];
}

/** On a tall screen and a wide one. */
function drawSaver(module: string, view: string, look: Look): [string, string] {
  const shot = (w: number, h: number, cell: number) => `<div style="${wear(look, cell)};width:${w * cell}px;height:${h * cell}px;background:#000;color:#fff;font-family:${attr(look.vars["--font"])}">${tile({ module, view, size: "screensaver", w, h }, cell, look, 0).replace(/width:[^;]+;height:[^;]+;/, `width:${w * cell}px;height:${h * cell}px;margin:0;border:0;border-radius:0;box-shadow:none;background:none;`)}</div>`;
  return ["screensaver", page(`<div style="display:flex;gap:24px;align-items:flex-start">${shot(12, 21, 28)}${shot(21, 12, 40)}</div>`)];
}

/** Every look on a tall wall and a wide one, with the frame's own margins, then a full page and the colours by themselves. */
async function drawTheme(): Promise<[string, string][]> {
  const theme = await readTheme(folder);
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
  modules.set("saver", { manifest: { id: "saver", settings: [] as Manifest["settings"] } as Manifest, code: await readFile(join(folder, theme.screensaver), "utf8") });
  return [["theme", page(body, theme.css)], drawSaver("saver", "screensaver", theme.looks[0])];
}

const isTheme = await access(join(folder, "theme.json")).then(() => true, () => false);
const drawings = await (isTheme ? drawTheme() : drawModule()).catch((e: Error) => {
  console.error(e.message);
  process.exit(1);
});

const run = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "family-frame-pictures-"));
try {
  await mkdir(join(folder, "docs"), { recursive: true });
  await Promise.all(drawings.map(async ([name, html]) => {
    const file = join(work, `${name}.html`);
    await writeFile(file, html);
    const chrome = (...args: string[]) =>
      run(CHROME, ["--headless=new", `--user-data-dir=${join(work, name)}`, "--no-first-run", "--hide-scrollbars", "--allow-file-access-from-files", "--lang=en-US", "--virtual-time-budget=8000", ...args, pathToFileURL(file).href], { timeout: 60_000, maxBuffer: 64 * 1024 * 1024 });
    // Once to learn how tall the page is, once to take the picture.
    const height = /<title>(\d+)<\/title>/.exec((await chrome(`--window-size=${WIDTH},1000`, "--dump-dom")).stdout)?.[1];
    if (!height) throw new Error(`${name}: the page didn't finish drawing`);
    const out = join(folder, "docs", `${name}.png`);
    await chrome(`--window-size=${WIDTH},${height}`, "--force-device-scale-factor=2", `--screenshot=${out}`);
    console.log(`${out} (${WIDTH}x${height})`);
  }));
} finally {
  await rm(work, { recursive: true, force: true });
}
