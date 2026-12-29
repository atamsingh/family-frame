import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { AS_IT_IS, CLEAREST, PLAIN, type Theme, dress, lookAt, pageVars, parseTheme, tileVars } from "../src/themes.ts";
import { files, link, open, testDb } from "./helper.ts";

const ids: string[] = JSON.parse(readFileSync(new URL("../themes/defaults.json", import.meta.url), "utf8"));
const read = (id: string) => readFileSync(new URL(`../themes/${id}/theme.json`, import.meta.url), "utf8");
const base = JSON.parse(read("midnight"));
/** A theme.json: Midnight with these changes. */
const make = (changes: object = {}, vars: object = {}) => JSON.stringify({ ...base, id: "mine", name: "Mine", ...changes, vars: { ...base.vars, ...vars } });

test("the themes that come with the frame are good ones, and Sky follows the hour", () => {
  for (const id of ids) assert.equal(parseTheme(read(id)).id, id);
  const sky = parseTheme(read("sky"));
  assert.deepEqual([0, 4, 5, 8, 16, 17, 20, 23].map((h) => lookAt(sky, h).from), [20, 20, 5, 8, 8, 17, 20, 20]);
});

test("what a theme leaves out is filled in, and a look only needs what's different", () => {
  const t = parseTheme(make({ looks: [{ from: 19, vars: { "--accent": "#ffffff" } }, { from: 7 }] }, { "--font-display": "Fredoka Variable" }));
  assert.deepEqual(t.looks.map((l) => [l.from, l.dark, l.vars["--accent"]]), [[7, true, "#f0a834"], [19, true, "#ffffff"]]);
  assert.equal(t.looks[0].vars["--card-shadow"], "none");
  assert.match(t.looks[0].vars["--font-display"], /^Fredoka Variable, .*sans-serif$/);
});

test("a theme that's hard to read is refused, with the colours to fix", () => {
  assert.throws(() => parseTheme(make({}, { "--dim": "#555555" })), /too hard to read: --dim on --bg is 2\.\d and needs 4\.5/);
  assert.throws(() => parseTheme(make({}, { "--on-accent": "#ffffff" })), /--on-accent on --accent/);
  assert.throws(() => parseTheme(make({ cards: ["#161618", "#eeeeee"] })), /--ink on the card #eeeeee/);
  // Light text on glass is fine on this backdrop, but not on a white one.
  assert.throws(() => parseTheme(make({}, { "--card": "#16161880" })), /--ink on --card/);
  assert.throws(() => parseTheme(make({ looks: [{ from: 6 }, { from: 18, vars: { "--ink": "#777777" } }] })), /from 18:00/);
});

test("a theme can't reach out, or hold anything but what it should", () => {
  const no = (vars: object, why: RegExp, changes = {}) => assert.throws(() => parseTheme(make(changes, vars)), why);
  for (const url of ["https://example.com/a.png", "//example.com/a.png", "../secret.svg", "/api/frame", "a.html", "a.woff2"]) no({ "--backdrop": `url(${url})` }, /isn't a picture next to theme.json/);
  for (const value of ['image-set("https://example.com/a.png" 1x)', "red; color: blue", "#000 } body {", "url(a.svg", "\\75rl(//x)"]) no({ "--backdrop": value }, /can't use/);
  no({ "--ink": "white" }, /--ink must be a colour/);
  no({ "--shiny": "1" }, /no variable called --shiny/);
  no({}, /--bg is required|--bg must be/, { looks: [{ vars: { "--bg": "" } }] });
  no({}, /ends in \.woff2/, { fonts: [{ family: "X", file: "https://example.com/x.woff2" }] });
  no({}, /needs a family/, { fonts: [{ family: 'X"; src: url(//y)', file: "x.woff2" }] });
  assert.ok(parseTheme(make({}, { "--backdrop": "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E\"), url(art/sky.svg), #000" })));
});

test("themes are added, pinned, replaced and removed, and the one on the wall can't be", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const names = async () => (await f.call("GET", "/api/frame")).body.themes.map((t: any) => t.id);
  const mine = async () => (await f.call("GET", "/api/frame")).body.themes.find((t: any) => t.id === "mine");
  const put = (version: string) => files.set("/mine/theme.json", make({ version, fonts: [{ family: "Mine", file: "f.woff2" }] }, { "--backdrop": "url(art/sky.svg) bottom, #000" }));
  put("1.0.0");
  files.set("/mine/f.woff2", "font");
  assert.match((await f.call("POST", "/api/themes", { link: link("mine") })).body.error, /uses art\/sky\.svg, which isn't there/);
  files.set("/mine/art/sky.svg", "<svg>one</svg>");
  assert.deepEqual((await f.call("POST", "/api/themes", { link: link("mine") })).body, { id: "mine" });
  assert.deepEqual(await names(), [...ids, "mine"]);

  // Pinned, also after a restart with the link gone.
  files.set("/mine/art/sky.svg", "<svg>two</svg>");
  put("2.0.0");
  f = await open(db);
  await f.enter("/api/sign-in");
  const one = await mine();
  const picture = /url\("([^"]+)"\)/.exec(one.looks[0].vars["--backdrop"])![1];
  assert.deepEqual([one.version, (await f.call("GET", picture)).body, (await f.call("GET", one.fonts[0].url)).body], ["1.0.0", "<svg>one</svg>", "font"]);
  assert.equal((await f.call("GET", picture, undefined, "")).status, 401);

  // Adding it again gets what's there now.
  await f.call("POST", "/api/themes", { link: link("mine") });
  const two = await mine();
  assert.deepEqual([two.version, (await f.call("GET", /url\("([^"]+)"\)/.exec(two.looks[0].vars["--backdrop"])![1])).body], ["2.0.0", "<svg>two</svg>"]);
  assert.equal((await f.call("GET", picture)).status, 404);
  files.set("/other/theme.json", make());
  assert.match((await f.call("POST", "/api/themes", { link: link("other") })).body.error, /already a theme with the id "mine"/);

  await f.call("PUT", "/api/theme", { theme: "mine" });
  assert.equal((await f.call("DELETE", "/api/themes/mine")).status, 409);
  await f.call("PUT", "/api/theme", { theme: "blocks" });
  assert.equal((await f.call("DELETE", "/api/themes/mine")).status, 200);
  assert.equal((await f.call("DELETE", "/api/themes/sky")).status, 200);
  assert.equal((await f.call("PUT", "/api/theme", { theme: "sky" })).status, 400);

  // One that came with the frame stays away after a restart, and can be put back.
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual(await names(), ids.filter((id) => id !== "sky"));
  assert.deepEqual((await f.call("GET", "/api/frame")).body.availableThemes, [{ name: "Sky", link: "builtin:sky" }]);
  await f.call("POST", "/api/themes", { link: "builtin:sky" });
  assert.deepEqual(await names(), ids);

  // Told apart from modules.
  assert.match((await f.call("POST", "/api/themes", { link: link("next-up") })).body.error, /That's a module/);
  assert.match((await f.call("POST", "/api/modules", { link: link("mine") })).body.error, /That's a theme/);
});

/** Colours as a browser works them out: what's behind goes through the glass, then the tile lies on top. */
const rgba = (c: string): number[] => {
  const hex = /^#(..)(..)(..)(..)?$/.exec(c);
  if (hex) return [1, 2, 3].map((i) => parseInt(hex[i], 16)).concat(hex[4] ? parseInt(hex[4], 16) / 255 : 1);
  const n = c.match(/[\d.]+/g)!.map(Number);
  return [...n.slice(0, 3), n[3] ?? 1];
};
const lay = (c: string, under: number[]) => { const [r, g, b, a] = rgba(c); return [r, g, b].map((v, i) => Math.round(v * a + under[i] * (1 - a))); };
const through = (glass: string, c: number[]) =>
  [...glass.matchAll(/(brightness|invert|saturate)\(([\d.]+)\)/g)].reduce((now, [, what, by]) => {
    const grey = 0.213 * now[0] + 0.715 * now[1] + 0.072 * now[2];
    return now.map((v) => Math.round(Math.min(255, Math.max(0, what === "invert" ? 255 - v : what === "saturate" ? grey + (v - grey) * Number(by) : v * Number(by)))));
  }, c);
const bright = (c: number[]) => { const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a: number[], b: number[]) => (Math.max(bright(a), bright(b)) + 0.05) / (Math.min(bright(a), bright(b)) + 0.05);

test("text stays readable on see-through tiles, whatever is behind them", () => {
  const behind = [[0, 0, 0], [255, 255, 255], [128, 128, 128], [255, 0, 0], [0, 255, 0], [0, 0, 255], [255, 255, 0], [90, 170, 230], [240, 145, 90]];
  const own = [make(), make({ id: "glassy", looks: [{ from: 0, vars: { "--card": "rgb(10 10 12 / 0.95)" } }] }), ...ids.map(read)].map(parseTheme);
  for (const theme of own) for (const look of theme.looks) for (let clear = 10; clear <= CLEAREST; clear += 10) for (const at of (look.cards ?? [""]).keys()) {
    const vars = { ...look.vars, ...tileVars({ ...look, clear }, at) } as Record<string, string>;
    for (const b of behind) {
      const tile = lay(vars["--card"], through(vars["--glass"], b));
      const field = lay(vars["--field"], tile);
      const where = `${theme.id} from ${look.from}, ${clear}% clear, over ${b}`;
      for (const [name, on, least] of [["--ink", tile, 7], ["--ink", field, 7], ["--dim", tile, 4.5], ["--dim", field, 4.5], ["--accent", tile, 4.5], ["--danger", tile, 4.5]] as const)
        assert.ok(contrast(lay(vars[name], on), on) >= least, `${name} on ${where} is ${contrast(lay(vars[name], on), on).toFixed(2)}`);
      const accent = lay(vars["--accent"], tile);
      assert.ok(contrast(lay(vars["--on-accent"], accent), accent) >= 4.5, `--on-accent on ${where}`);
    }
  }
});

test("text stays readable on see-through pages, and on what's solid in them", () => {
  for (const theme of ids.map((id) => parseTheme(read(id)))) for (const look of theme.looks) for (let clear = 10; clear <= CLEAREST; clear += 10) {
    const vars = { ...look.vars, ...pageVars({ ...look, clear }) } as Record<string, string>;
    assert.equal(vars["--bg"], look.vars["--bg"]);
    const surfaces = [[0, 0, 0], [255, 255, 255], [255, 0, 0], [0, 0, 255], [90, 170, 230], [240, 145, 90]].map((b) => lay(vars["--page"], through(vars["--glass"], b)));
    for (const on of [...surfaces, lay(vars["--bg"], [0, 0, 0]), lay(vars["--card"], [0, 0, 0])])
      for (const [name, least] of [["--ink", 7], ["--dim", 4.5], ["--accent", 4.5], ["--danger", 4.5]] as const)
        assert.ok(contrast(lay(vars[name], on), on) >= least, `${name} on ${on}, ${theme.id} from ${look.from}, ${clear}% clear: ${contrast(lay(vars[name], on), on).toFixed(2)}`);
  }
  assert.deepEqual(pageVars(parseTheme(read("sky")).looks[0]), {});
});

test("solid tiles are exactly what the theme says", () => {
  const [sky, blocks] = ["sky", "blocks"].map((id) => parseTheme(read(id)));
  assert.deepEqual(tileVars(sky.looks[0]), {});
  assert.deepEqual([0, 5].map((i) => tileVars(blocks.looks[0], i)), [{ "--card": "#ffd449" }, { "--card": "#ffd449" }]);
});

test("a wall can be always light or dark, and wear another theme's backdrop", () => {
  const themes: Theme[] = ids.map((id) => parseTheme(read(id)));
  const from = (hour: number, mode: "auto" | "light" | "dark") => (dress(themes, "sky", { ...AS_IT_IS, mode }, hour) as any).from;
  assert.deepEqual([from(22, "auto"), from(22, "light"), from(3, "light"), from(6, "light"), from(10, "dark"), from(18, "dark")], [20, 8, 8, 5, 20, 17]);
  // One that has no light look shows what it has.
  assert.equal(dress(themes, "midnight", { ...AS_IT_IS, mode: "light" }, 12).dark, true);
  const wear = (backdrop: string | null, id = "midnight") => dress(themes, id, { ...AS_IT_IS, backdrop }, 12).vars;
  assert.equal(wear("blocks")["--backdrop"], "#2a56c6");
  assert.equal(wear("blocks")["--card"], "#161618");
  assert.equal(wear(PLAIN)["--backdrop"], "var(--bg)");
  assert.equal(wear("gone")["--backdrop"], "#000000");
  // A backdrop made of its own theme's colours keeps those.
  const lender = parseTheme(make({ id: "lender" }, { "--backdrop": "linear-gradient(var(--accent), var(--bg)), calc(var(--cell, 60px) * 2)" }));
  assert.match(dress([...themes, lender], "blocks", { ...AS_IT_IS, backdrop: "lender" }, 12).vars["--backdrop"], /^linear-gradient\(#f0a834, #0b0b0c\), calc\(var\(--cell, 60px\)/);
});

test("people's changes are kept, checked, and only the backdrop goes when they pick another theme", async () => {
  const db = await testDb();
  let f = await open(db);
  await f.enter();
  const style = async () => (await f.call("GET", "/api/frame")).body.style;
  assert.deepEqual(await style(), AS_IT_IS);
  const want = { clear: 40, backdrop: "blocks", mode: "light", edge: 2.5, gap: 20 };
  assert.equal((await f.call("PUT", "/api/style", want)).status, 200);
  for (const bad of [{ clear: 95 }, { clear: "40" }, { backdrop: "gone" }, { backdrop: 5 }, { mode: "dim" }, { edge: 6.5 }, { edge: -1 }, { edge: 0.3 }, { edge: "2" }, { gap: 31 }, { gap: 1.5 }, { gap: null }]) assert.equal((await f.call("PUT", "/api/style", { ...want, ...bad })).status, 400);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual(await style(), want);
  await f.call("PUT", "/api/theme", { theme: "notebook" });
  assert.deepEqual(await style(), { ...want, backdrop: null });
  // One change by itself leaves the rest.
  await f.call("PUT", "/api/style", { gap: 0 });
  assert.deepEqual(await style(), { ...want, backdrop: null, gap: 0 });
  // Saved before there was a choice of spacing.
  await db.query(`UPDATE settings SET value = '{"clear":30,"backdrop":null,"mode":"dark"}' WHERE key = 'style'`);
  f = await open(db);
  await f.enter("/api/sign-in");
  assert.deepEqual(await style(), { ...AS_IT_IS, clear: 30, mode: "dark" });
});
