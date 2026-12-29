/**
 * Themes. A theme is only data: a theme.json with values for the variables below, and any pictures and fonts it names.
 * This checks one and works out how it looks at an hour. contributions/themes.md explains them to the people who make them.
 */

/** Always needed, as #rrggbb, #rrggbbaa or rgb(r g b / a), so the rails can check that text is readable. */
export const COLORS = ["--bg", "--card", "--field", "--ink", "--dim", "--line", "--accent", "--on-accent", "--danger"] as const;

const READABLE = '"Atkinson Hyperlegible Next Variable", system-ui, sans-serif';
/** Any CSS that fits, with what a theme gets when it leaves one out. */
export const STYLES = {
  "--backdrop": "var(--bg)",
  "--card-border": "0 solid transparent",
  "--card-shadow": "none",
  "--radius": "calc(var(--cell, 60px) * 0.15)",
  "--font": READABLE,
  "--font-display": READABLE,
};

export type Vars = Record<(typeof COLORS)[number] | keyof typeof STYLES, string>;

export interface Look {
  dark: boolean;
  vars: Vars;
  /** Tiles take these in turn, in place of --card. */
  cards?: string[];
}

export interface ThemeFont {
  family: string;
  /** A woff2 file next to theme.json. */
  file: string;
  /** Like "700", or "400 700" for a variable font. */
  weight: string;
  style: "normal" | "italic";
}

export interface Theme {
  id: string;
  name: string;
  description: string;
  version: string;
  /** In order. Each starts at its hour and lasts until the next one. */
  looks: (Look & { from: number })[];
  fonts: ThemeFont[];
  /** A script next to theme.json that draws a screensaver. */
  screensaver?: string;
}

export const lookAt = <T extends { from: number }>(theme: { looks: T[] }, hour: number): T => theme.looks.findLast((l) => l.from <= hour) ?? theme.looks.at(-1)!;

const FILE = /^(?:[\w-]+\/)*[\w-]+\.(svg|png|jpe?g|webp|woff2)$/i;
const SCRIPT = /^[\w-]+\.js$/;
const URLS = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)"']*))\s*\)/gi;

/** Changes the address of every file a value names; data: addresses stay as they are. */
export const mapFiles = (value: string, to: (file: string) => string) =>
  value.replace(URLS, (all, a, b, c) => {
    const at = (a ?? b ?? c).trim();
    return at.startsWith("data:") ? all : `url("${to(at)}")`;
  });

/** Every file the theme needs besides theme.json. */
export function filesOf(theme: Theme): string[] {
  const files = new Set(theme.fonts.map((f) => f.file));
  for (const look of theme.looks) for (const value of Object.values(look.vars)) mapFiles(value, (f) => (files.add(f), f));
  if (theme.screensaver) files.add(theme.screensaver);
  return [...files];
}

/** Reads and checks a theme.json. Throws an Error that says what to fix. */
export function parseTheme(text: string): Theme {
  const bad = (what: string) => new Error(`theme.json: ${what}`);
  let t: any;
  try {
    t = JSON.parse(text);
  } catch {
    throw new Error("That link's theme.json isn't valid JSON.");
  }
  if (!t || typeof t !== "object") throw bad("must be an object");
  if (typeof t.id !== "string" || !/^[a-z][a-z0-9-]{0,40}$/.test(t.id)) throw bad('"id" must be lowercase letters, numbers and dashes');
  if (typeof t.name !== "string" || !t.name.trim() || t.name.length > 40) throw bad('"name" is required, at most 40 characters');
  if (typeof t.version !== "string" || !t.version) throw bad('"version" is required');
  if (t.contract !== 1) throw bad('"contract" must be 1, the version these rails support');
  if (t.description !== undefined && (typeof t.description !== "string" || t.description.length > 100)) throw bad('"description" must be text of at most 100 characters');

  if (t.screensaver !== undefined && (typeof t.screensaver !== "string" || !SCRIPT.test(t.screensaver))) throw bad('"screensaver" must be a .js file next to theme.json');

  const fonts = (t.fonts ?? []) as any[];
  if (!Array.isArray(fonts) || fonts.length > 8) throw bad('"fonts" must be a list of at most 8');
  for (const f of fonts) {
    if (typeof f?.family !== "string" || !/^[\w][\w -]{0,60}$/.test(f.family)) throw bad("every font needs a family: letters, numbers, spaces and dashes");
    if (typeof f.file !== "string" || !FILE.test(f.file) || !/\.woff2$/i.test(f.file)) throw bad(`the font "${f.family}" needs a "file" that ends in .woff2`);
    if (f.weight !== undefined && !/^[1-9]\d{0,2}( [1-9]\d{0,2})?$/.test(f.weight)) throw bad(`the font "${f.family}" has a weight that isn't like "700" or "400 700"`);
    if (f.style !== undefined && f.style !== "normal" && f.style !== "italic") throw bad(`the font "${f.family}" has a style that isn't "normal" or "italic"`);
  }

  if (t.looks !== undefined && (!Array.isArray(t.looks) || !t.looks.length || t.looks.length > 24)) throw bad('"looks" must be a list of 1 to 24');
  const looks = ((t.looks ?? [{}]) as any[]).map((l) => {
    const from = l?.from ?? 0;
    if (!Number.isInteger(from) || from < 0 || from > 23) throw bad('"from" must be an hour, 0 to 23');
    const dark = l.dark ?? t.dark ?? false;
    if (typeof dark !== "boolean") throw bad('"dark" must be true or false');
    const cards = l.cards ?? t.cards;
    if (cards !== undefined && !(Array.isArray(cards) && cards.length && cards.length <= 12 && cards.every(isColor))) throw bad('"cards" must be a list of 1 to 12 colours');
    return { from, dark, vars: readVars({ ...t.vars, ...l.vars }, bad), ...(cards && { cards: [...cards] }) };
  }).sort((a, b) => a.from - b.from);
  if (new Set(looks.map((l) => l.from)).size < looks.length) throw bad('every look needs its own "from" hour');

  const faint = looks.flatMap((l) => tooFaint(l).map((p) => (looks.length > 1 ? `${p} from ${l.from}:00` : p)));
  if (faint.length) throw bad(`some text is too hard to read: ${faint.slice(0, 8).join("; ")}`);

  return {
    id: t.id, name: t.name.trim(), description: t.description?.trim() ?? "", version: t.version, looks,
    fonts: fonts.map((f) => ({ family: f.family, file: f.file, weight: f.weight ?? "400", style: f.style ?? "normal" })),
    ...(t.screensaver && { screensaver: t.screensaver }),
  };
}

function readVars(given: Record<string, unknown>, bad: (what: string) => Error): Vars {
  const vars: Record<string, string> = { ...STYLES };
  for (const [name, value] of Object.entries(given)) {
    if (!(COLORS as readonly string[]).includes(name) && !Object.hasOwn(STYLES, name)) throw bad(`there's no variable called ${name}`);
    if (typeof value !== "string" || !value.trim() || value.length > 20_000) throw bad(`${name} must be text`);
    // Everything a theme uses comes with it, so a wall never asks another site for anything.
    mapFiles(value, (file) => {
      if (!FILE.test(file) || /\.woff2$/i.test(file)) throw bad(`${name} uses "${file.slice(0, 80)}", which isn't a picture next to theme.json`);
      return file;
    });
    if (/[;{}@\\]|\/\/|image-set|src\(|url\(/i.test(value.replace(URLS, ""))) throw bad(`${name} has something in it that themes can't use`);
    vars[name] = name.startsWith("--font") ? `${value}, ${READABLE}` : value;
  }
  for (const name of COLORS) {
    if (!vars[name]) throw bad(`${name} is required`);
    if (!isColor(vars[name])) throw bad(`${name} must be a colour like #1b4f9c or rgb(27 79 156 / 0.5)`);
  }
  return vars as Vars;
}

// Readable text

type Rgb = [number, number, number];
const HEX = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i;
const RGB = /^rgb\((\d{1,3}) (\d{1,3}) (\d{1,3})(?: \/ (0|1|0?\.\d+))?\)$/;
const isColor = (c: unknown): c is string => typeof c === "string" && (HEX.test(c) || RGB.test(c));

/** A colour, laid over what's behind it. */
function over(color: string, under: Rgb): Rgb {
  const hex = HEX.exec(color);
  const fn = RGB.exec(color);
  const rgb = hex ? [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16)) : [1, 2, 3].map((i) => Number(fn![i]));
  const alpha = hex ? (hex[2] ? parseInt(hex[2], 16) / 255 : 1) : Number(fn![4] ?? 1);
  return rgb.map((c, i) => c * alpha + under[i] * (1 - alpha)) as Rgb;
}
const light = (c: Rgb) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: Rgb, b: Rgb) => (Math.max(light(a), light(b)) + 0.05) / (Math.min(light(a), light(b)) + 0.05);

/** What each kind of text needs, to be read from across a room. */
export const CONTRAST = { "--ink": 7, "--dim": 4.5, "--accent": 4.5, "--danger": 4.5 } as const;

/** Text that's too close to the colour behind it, on pages, on every card, and in inputs on them. */
function tooFaint({ vars, cards = [] }: Look): string[] {
  const [black, white]: Rgb[] = [[0, 0, 0], [255, 255, 255]];
  const page = over(vars["--bg"], black);
  const wrong = new Map<string, number>();
  const check = (text: string, on: string, front: Rgb, back: Rgb, least: number) => {
    const c = contrast(front, back);
    const key = `${text} on ${on}`;
    if (c < least) wrong.set(key, Math.min(c, wrong.get(key) ?? Infinity));
  };
  // A see-through card can have any part of the backdrop behind it, so it has to work on black and on white.
  const surfaces: [string, Rgb][] = [["--bg", page], ...[["--card", vars["--card"]], ...cards.map((c) => [`the card ${c}`, c])].flatMap(([name, c]) => [page, black, white].map((u): [string, Rgb] => [name, over(c, u)]))];
  for (const [name, surface] of surfaces) {
    for (const [text, least] of Object.entries(CONTRAST)) check(text, name, over(vars[text as keyof Vars], surface), surface, least);
    const field = over(vars["--field"], surface);
    check("--ink", `--field on ${name}`, over(vars["--ink"], field), field, 7);
    check("--dim", `--field on ${name}`, over(vars["--dim"], field), field, 4.5);
    const accent = over(vars["--accent"], surface);
    check("--on-accent", "--accent", over(vars["--on-accent"], accent), accent, 4.5);
  }
  const least = (key: string) => (key.startsWith("--ink") ? 7 : 4.5);
  return [...wrong].map(([key, c]) => `${key} is ${(Math.floor(c * 10) / 10).toFixed(1)} and needs ${least(key)}`);
}

// People's own changes, on top of any theme

/** A backdrop of just the page's colour. No theme can have this id. */
export const PLAIN = ":plain";
export const CLEAREST = 90;
export const MODES = ["auto", "light", "dark"] as const;
export interface Style {
  /** How see-through tiles are, from 0 (as the theme has them) to 90. */
  clear: number;
  /** Whose backdrop: another theme's id, PLAIN, or null for the theme's own. */
  backdrop: string | null;
  /** Which of a theme's looks to use: by the hour, or only its light or dark ones. */
  mode: (typeof MODES)[number];
  /** The space between the wall and the edge of the screen, in percent of its short side, from 0 to 6 in halves. */
  edge: number;
  /** The space between two tiles, in percent of a cell, from 0 to 30. */
  gap: number;
}
export const AS_IT_IS: Style = { clear: 0, backdrop: null, mode: "auto", edge: 0.5, gap: 14 };
export const WIDEST = { edge: 6, gap: 30 };
/** A look with those changes. */
export type Worn = Look & { clear?: number; gap?: number };

type HasLooks = { id: string; looks: (Look & { from: number })[] };

/** The look at an hour. A theme with no light or dark one shows what it has. */
export function lookFor<T extends HasLooks>(theme: T, hour: number, mode: Style["mode"]): T["looks"][number] {
  const fit = mode === "auto" ? [] : theme.looks.filter((l) => l.dark === (mode === "dark"));
  return lookAt({ looks: fit.length ? fit : theme.looks }, hour);
}

/** What the wall wears: a theme, with people's changes. */
export function dress(themes: HasLooks[], id: string, style: Style, hour: number): Worn {
  const theme = themes.find((t) => t.id === id) ?? themes[0];
  const look = lookFor(theme, hour, style.mode);
  const lender = style.backdrop && style.backdrop !== theme.id ? themes.find((t) => t.id === style.backdrop) : undefined;
  const borrowed = lender && lookFor(lender, hour, style.mode).vars;
  // Any of its own colours the backdrop is made of come along.
  const backdrop = style.backdrop === PLAIN ? "var(--bg)" : borrowed?.["--backdrop"].replace(/var\((--[a-z-]+)\)/g, (all, name) => ((COLORS as readonly string[]).includes(name) ? borrowed[name as keyof Vars] : all));
  const vars = { ...look.vars, ...(backdrop && { "--backdrop": backdrop }), "--gap": String(style.gap / 100) };
  return { ...look, vars, gap: style.gap, ...(style.clear > 0 && { clear: style.clear }) };
}

const alphaOf = (color: string) => { const hex = HEX.exec(color); return hex ? (hex[2] ? parseInt(hex[2], 16) / 255 : 1) : Number(RGB.exec(color)![4] ?? 1); };
const grey = (v: number): Rgb => [v * 255, v * 255, v * 255];
const css = (c: Rgb, alpha?: number) => `rgb(${c.map((v) => Math.round(v)).join(" ")}${alpha === undefined ? "" : ` / ${Number(alpha.toFixed(3))}`})`;

/**
 * What one tile wears that the rest of the wall doesn't: its own card colour, and glass if tiles are see-through.
 *
 * Anything can be behind glass, also something as bright as the text. So the glass holds back what's behind it: on a dark
 * look nothing gets brighter than a limit, on a light one nothing gets darker. The limit is as wide as text allows. Colours
 * are first brought part of the way there and made a little stronger, because the limit alone would turn them grey.
 */
export function tileVars({ vars, cards, clear = 0 }: Worn, index = 0): Record<string, string> {
  const card = cards ? cards[index % cards.length] : vars["--card"];
  if (!clear) return cards ? { "--card": card } : {};
  const alpha = alphaOf(card) * (1 - clear / 100);
  const solid = over(card.length === 9 && card[0] === "#" ? card.slice(0, 7) : card.replace(/ \/ .*\)/, ")"), [0, 0, 0]);
  const glass = css(solid, alpha);
  const lightText = light(over(vars["--ink"], solid)) > light(solid);
  /** The colours text can be on, with the worst thing behind the glass. */
  const worst = (limit: number) => { const tile = over(glass, grey(limit)); return [tile, over(vars["--field"], tile)]; };
  const readable = (color: string, limit: number, least: number, on = worst(limit)) => on.every((back) => contrast(over(color, back), back) >= least);

  let [near, far] = lightText ? [0, 1] : [1, 0];
  // A hair more than needed, for what's lost when the browser rounds colours.
  if (readable(vars["--ink"], far, CONTRAST["--ink"] + 0.15)) near = far;
  else for (let i = 0; i < 12; i++) {
    const mid = (near + far) / 2;
    if (readable(vars["--ink"], mid, CONTRAST["--ink"] + 0.15)) near = mid;
    else far = mid;
  }
  const n = (v: number) => Number(v.toFixed(4));
  /** How much room there is: 1 is all of it. A light look is a dark one, inverted. */
  const room = lightText ? near : 1 - near;
  const limit = room >= 1 ? "" : room <= 0.004 ? " brightness(0)" : ` brightness(${n((1 + room) / 2)}) saturate(1.5) brightness(${n(1 / room)}) brightness(${n(room)})`;
  const hold = limit && !lightText ? ` invert(1)${limit} invert(1)` : limit;
  const out: Record<string, string> = { "--card": glass, "--glass": `blur(calc(var(--cell, 60px) * 0.1))${hold}` };

  // The other colours of text move towards --ink, only as far as they have to.
  const [tile, field] = worst(near);
  const ink = over(vars["--ink"], tile);
  for (const name of ["--dim", "--accent", "--danger"] as const) {
    const on = name === "--dim" ? [tile, field] : [tile];
    if (readable(vars[name], near, 4.65, on)) continue;
    const own = over(vars[name], tile);
    for (let part = 0.05; part <= 1.001; part += 0.05) {
      const mixed = css(own.map((c, i) => c + (ink[i] - c) * part) as Rgb);
      out[name] = mixed;
      if (readable(mixed, near, 4.65, on)) break;
    }
  }
  if (out["--accent"]) {
    const accent = over(out["--accent"], tile);
    if (contrast(over(vars["--on-accent"], accent), accent) < 4.5) out["--on-accent"] = light(accent) > 0.18 ? "#000000" : "#ffffff";
  }
  return out;
}

/** What a full page wears: the same glass, in the colour of pages. `--bg` itself stays solid, for a module that has to cover something. */
export function pageVars(look: Worn): Record<string, string> {
  if (!look.clear) return {};
  const { "--card": page, ...others } = tileVars({ ...look, cards: undefined, vars: { ...look.vars, "--card": look.vars["--bg"] } });
  // A theme's own lines are picked for its page, and vanish on glass.
  return { "--page": page, "--line": "color-mix(in srgb, var(--ink) 24%, transparent)", ...others };
}
