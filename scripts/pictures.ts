/**
 * Makes the pictures for a module's README: every view at every size, one tile of each view in every theme,
 * and the full page if it has one.
 *
 *   npm run pictures -- ../family-frame-clock      (writes views.png, themes.png and, with a full page, page.png in docs)
 *
 * Draws the module by itself, with no server behind it, so views that need theirs will show an error. Uses the Chrome
 * on this computer; set CHROME to use another.
 */
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { parseSize } from "../src/layout.ts";
import { parseManifest } from "../src/server/modules.ts";
import { fillSettings, settingsOf } from "../src/settings.ts";
import { type Look, THEMES } from "../src/themes.ts";

const CHROME = process.env.CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const WIDTH = 1200;
const folder = resolve(process.argv[2] ?? ".");
const manifest = parseManifest(await readFile(join(folder, "module.json"), "utf8"));
const code = await readFile(join(folder, "views.js"), "utf8");
const fonts = ["@fontsource-variable/atkinson-hyperlegible-next/index.css", "@fontsource-variable/bricolage-grotesque/index.css", "@fontsource-variable/fredoka/index.css", "@fontsource/patrick-hand/latin-400.css", "@fontsource/cabin-sketch/latin-700.css"]
  .map((f) => `@import url("${new URL(`../node_modules/${f}`, import.meta.url)}");`).join("\n");

interface Shot { view: string; size: string; w: number; h: number }
const views = manifest.views.map((v) => ({ id: v.id, shots: v.sizes.flatMap((size): Shot[] => (parseSize(size) ? [{ view: v.id, size, ...parseSize(size)! }] : [])) })).filter((v) => v.shots.length);

const attr = (s: string) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
const wear = (look: Look, cell: number) => attr(Object.entries({ ...look.vars, "--cell": `${cell}px`, "color-scheme": look.dark ? "dark" : "light" }).map(([k, v]) => `${k}:${v}`).join(";"));
const tile = (s: Shot, cell: number, look: Look, i: number, caption = "") => `<figure><div class="tile" data-shot="${attr(JSON.stringify({ ...s, cell, dark: look.dark, settings: fillSettings(settingsOf(manifest, s.view), {}) }))}"
  style="width:${s.w * cell}px;height:${s.h * cell}px;${look.cards ? `--card:${look.cards[i % look.cards.length]}` : ""}"></div>${caption && `<figcaption>${caption}</figcaption>`}</figure>`;

const page = (body: string) => `<!doctype html><meta charset="utf-8"><style>${fonts}
  * { box-sizing: border-box; } body { margin: 0; width: ${WIDTH}px; } figure { margin: 0; }
  .band { padding: 28px; background: var(--backdrop); color: var(--ink); font-family: var(--font); }
  .band h2 { display: inline-block; margin: 0 0 16px; padding: 4px 14px; border-radius: 8px; background: var(--card); font: 700 24px/1.3 var(--font-display); }
  .row { display: flex; flex-wrap: wrap; gap: 16px; align-items: end; } .row + .row { margin-top: 28px; }
  .tile { background: var(--card); border: var(--card-border); box-shadow: var(--card-shadow); border-radius: var(--radius); overflow: hidden; font-size: calc(var(--cell) * .3); }
  figcaption { display: inline-block; margin-top: 6px; padding: 1px 9px; border-radius: 6px; background: var(--card); font-size: 16px; }
</style>${body}<script type="module">
  // Always the same moment, so the pictures only change when the module does.
  const moment = new Date(2027, 4, 14, 10, 8, 24).getTime(), Real = Date;
  globalThis.Date = class extends Real { constructor(...a) { a.length ? super(...a) : super(moment); } static now() { return moment; } };
  const { mount } = await import("data:text/javascript;base64,${Buffer.from(code).toString("base64")}");
  await Promise.all([...document.querySelectorAll("[data-shot]")].map((e) => getComputedStyle(e).getPropertyValue("--font-display")).map((f) => document.fonts.load("700 40px " + f)));
  for (const host of document.querySelectorAll("[data-shot]")) {
    const { view, size, w, h, cell, dark, settings } = JSON.parse(host.dataset.shot);
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = "<style>:host{display:block}*{box-sizing:border-box}.module{height:100%}</style><div class=module></div>";
    const nothing = () => {};
    try {
      await mount(root.lastChild, { view, size, cols: w, rows: h, cell, settings, example: true, call: async () => { throw new Error("no server in a picture"); }, openFull: nothing, close: nothing, onRefresh: nothing, isDark: () => dark, onTheme: nothing });
    } catch (e) { root.lastChild.textContent = e.message; }
  }
  document.title = String(Math.ceil(document.body.getBoundingClientRect().height));
</script>`;

const day = THEMES[0].look(12);
const widest = Math.max(...views.flatMap((v) => v.shots.map((s) => s.w)));
const big = Math.floor((WIDTH - 72) / Math.max(widest, 12) / 1.55);
const all = `<div class="band" style="${wear(day, big)}">${views.map((v, i) => `<div class="row">${v.shots.map((s) => tile(s, big, day, i, `${s.w} × ${s.h}`)).join("")}</div>`).join("")}</div>`;

// One middling size of each view, in every theme; Sky twice, since it changes with the hour.
const picks = views.map((v) => v.shots.find((s) => s.w <= 6) ?? v.shots[0]);
const across = picks.reduce((n, s) => n + s.w, 0);
const small = Math.floor((WIDTH - 56 - 16 * (picks.length - 1)) / across);
const looks = THEMES.flatMap((t) => (t.look(12) === t.look(23) ? [{ name: t.name, look: t.look(12) }] : [{ name: `${t.name}, by day`, look: t.look(12) }, { name: `${t.name}, at night`, look: t.look(23) }]));
const themes = looks.map(({ name, look }) => `<div class="band" style="${wear(look, small)}"><h2>${name}</h2><div class="row">${picks.map((s, i) => tile(s, small, look, i)).join("")}</div></div>`).join("");

// The full page, by day and at night. It sits on the page colour, not on a card.
const pageView = manifest.views.find((v) => v.sizes.includes("full"));
const pages = pageView && `<div style="display:grid;grid-template-columns:1fr 1fr">${[12, 23].map((hour) => {
  const { dark, vars } = THEMES[0].look(hour);
  const look: Look = { dark, vars: { ...vars, "--card": vars["--bg"] } };
  return `<div class="band" style="${wear(look, 45)}">${tile({ view: pageView.id, size: "full", w: 12, h: 20 }, 45, look, 0)}</div>`;
}).join("")}</div>`;

const run = promisify(execFile);
const work = await mkdtemp(join(tmpdir(), "family-frame-pictures-"));
try {
  await mkdir(join(folder, "docs"), { recursive: true });
  await Promise.all([["views", all], ["themes", themes], ...(pages ? [["page", pages]] : [])].map(async ([name, body]) => {
    const file = join(work, `${name}.html`);
    await writeFile(file, page(body));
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
