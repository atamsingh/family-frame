import type { Bar, Density, FrameState, InstalledModule, Layout, LinkedPhone, PhoneLayout, SettingValues, Size, Tile, ViewDef } from "./contract.ts";

export interface Grid {
  cols: number;
  rows: number;
  /** How many cells deep the icon bar is, along whichever side it's on. */
  bar: number;
  cell: number;
}

/** Square cells, with `density` of them along the screen's short side. */
export function gridFor(width: number, height: number, density: Density): Grid {
  const short = Math.min(width, height);
  const cell = Math.max(1, Math.floor(short / density));
  const long = Math.max(density, Math.floor(Math.max(width, height) / cell));
  const portrait = height >= width;
  return { cols: portrait ? density : long, rows: portrait ? long : density, bar: density === 24 ? 2 : 1, cell };
}

/** How much longer than wide a cell may get, or the other way round, to fill a screen evenly. */
const STRETCH = 1.1;

/**
 * The grid on a real screen, as big as fits. `edge` is the space around it in percent of the short side, `gap` the space
 * between two tiles in percent of a cell. Neither changes how many cells there are, so nothing on the wall moves.
 * The pixels that are left over make cells a little longer, so there's as much space above the wall as next to it.
 */
export function fitGrid(screen: { w: number; h: number }, { cols, rows }: Pick<Grid, "cols" | "rows">, { edge, gap }: { edge: number; gap: number }) {
  const out = (Math.min(screen.w, screen.h) * edge) / 100;
  // The outermost tiles have half a gap on the outside, which counts as part of the edge.
  const across = (length: number, n: number) => (length - 2 * out) / (n - gap / 100);
  const cell = Math.max(1, Math.floor(Math.min(across(screen.w, cols), across(screen.h, rows))));
  /** Where each cell ends, in whole pixels, as lengths. */
  const lengths = (length: number, n: number) => {
    const each = Math.min((length - 2 * out + (cell * gap) / 100) / n, cell * STRETCH);
    return Array.from({ length: n }, (_, i) => Math.round((i + 1) * each) - Math.round(i * each));
  };
  return { cell, cols: lengths(screen.w, cols), rows: lengths(screen.h, rows) };
}

/** What's left of the grid for tiles, next to the icon bar. */
export function wallFor({ grid, screen, bar }: Pick<Layout, "grid" | "screen" | "bar">) {
  const g = gridFor(screen.w, screen.h, grid);
  const upright = bar.side === "left" || bar.side === "right";
  return { cols: g.cols - (upright ? g.bar : 0), rows: g.rows - (upright ? 0 : g.bar), bar: g.bar, grid: g };
}

export const fullView = (m: Pick<InstalledModule, "views">) => m.views.find((v) => v.sizes.includes("full"));

/** The full page on a phone: one made for it, or else the wall's. */
export const phoneView = (m: Pick<InstalledModule, "views">) => m.views.find((v) => v.sizes.includes("away")) ?? fullView(m);

/** Where people set up the whole module, for all of its tiles. */
export const setupView = (m: Pick<InstalledModule, "views">) => m.views.find((v) => v.sizes.includes("setup"));

export const screensaverView = (m: Pick<InstalledModule, "views">) => m.views.find((v) => v.sizes.includes("screensaver"));

export interface Saver {
  /** What the frame remembers it by. */
  id: string;
  name: string;
  view: string;
  /** What draws it. A theme's has no settings and no server, only a script. */
  source: Source;
}
export type Source = Pick<InstalledModule, "id" | "name" | "hash" | "error" | "settings"> & { script?: string; /** Its settings, when people don't choose them. */ given?: SettingValues };

/** The screensaver that goes with the day. No module or theme can have this id. */
export const SEASONS = ":seasons";
/** The theme of a day in the collection. */
export const seasonTheme = (day: string) => `season:${day}`;
type HasSavers = Pick<FrameState, "modules" | "themes" | "seasons">;
/** Every screensaver there is to choose from: modules', themes', and the seasons'. */
export const screensavers = ({ modules, themes, seasons }: HasSavers): Saver[] => [
  ...modules.flatMap((m) => { const view = screensaverView(m); return view ? [{ id: m.id, name: m.name, view: view.id, source: m }] : []; }),
  ...themes.flatMap((t) => (t.screensaver ? [{ id: `theme:${t.id}`, name: t.name, view: "screensaver", source: { id: `theme:${t.id}`, name: t.name, hash: t.hash, error: null, settings: [], script: t.screensaver } }] : [])),
  ...(seasons?.screensaver ? [{ id: SEASONS, name: seasons.name, view: "screensaver", source: { id: SEASONS, name: seasons.name, hash: seasons.hash, error: null, settings: [], script: seasons.screensaver, given: { day: seasons.saver } as never } }] : []),
];
/** The chosen one, while it's there. */
export const screensaverOf = (frame: HasSavers & Pick<FrameState, "screensaver">) => screensavers(frame).find((s) => s.id === frame.screensaver.chosen) ?? null;
/** How many whole cells the full screen has, without the bar. */
export const screenGrid = (screen: Layout["screen"], cell: number) => ({ cols: Math.max(1, Math.floor(screen.w / cell)), rows: Math.max(1, Math.floor(screen.h / cell)) });

/** The modules with an icon on the bar, in order. `page` finds what an icon opens. */
export function onBar(modules: InstalledModule[], { order, hidden }: Bar, page = fullView): InstalledModule[] {
  const place = (m: InstalledModule) => { const i = order.indexOf(m.id); return i < 0 ? order.length : i; };
  return modules.filter((m) => page(m) && !hidden.includes(m.id)).sort((a, b) => place(a) - place(b));
}

export function parseSize(size: Size): { w: number; h: number } | null {
  const m = /^([1-9]\d?)x([1-9]\d?)$/.exec(size);
  return m ? { w: Number(m[1]), h: Number(m[2]) } : null;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** A tile that's on the wall, not in the tray. */
export type Placed = Tile & { x: number; y: number };
interface Shape {
  cols: number;
  rows: number;
}

export const isPlaced = (t: Tile): t is Placed => t.x !== null && t.y !== null;
export const boxOf = (t: Placed): Box => ({ x: t.x, y: t.y, ...parseSize(t.size)! });
const overlap = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
const inside = (b: Box, { cols, rows }: Shape) => b.x >= 0 && b.y >= 0 && b.x + b.w <= cols && b.y + b.h <= rows;
const free = (b: Box, others: Box[], shape: Shape) => inside(b, shape) && !others.some((o) => overlap(b, o));

/** The free spot nearest to `near`; the first one from the top left without it. */
function spotFor(size: Size, others: Box[], shape: Shape, near: { x: number; y: number } = { x: 0, y: -1000 }): { x: number; y: number } | null {
  const { w, h } = parseSize(size)!;
  let best: { x: number; y: number; far: number } | null = null;
  for (let y = 0; y + h <= shape.rows; y++)
    for (let x = 0; x + w <= shape.cols; x++) {
      const far = (x - near.x) ** 2 + (y - near.y) ** 2;
      if ((!best || far < best.far) && free({ x, y, w, h }, others, shape)) best = { x, y, far };
    }
  return best && { x: best.x, y: best.y };
}

/**
 * Makes a set of tiles right for a shape, after the grid or screen changed: tiles stay where they are if they can, move
 * if they must, and go to the tray if there's no room. Sizes never change and nothing is dropped.
 */
export function settle(tiles: Tile[], shape: Shape): Tile[] {
  const done = new Map<Tile, Tile>();
  const boxes: Box[] = [];
  const keep = (t: Tile, at: { x: number; y: number }) => {
    const placed = { ...t, ...at };
    done.set(t, placed);
    boxes.push(boxOf(placed));
  };
  for (const t of tiles) if (isPlaced(t) && free(boxOf(t), boxes, shape)) keep(t, t);
  for (const t of tiles) {
    if (done.has(t)) continue;
    const at = spotFor(t.size, boxes, shape, isPlaced(t) ? t : undefined);
    if (at) keep(t, at);
    else done.set(t, { ...t, x: null, y: null });
  }
  return tiles.map((t) => done.get(t)!);
}

/**
 * Puts one tile where it's wanted, which can also mean at another size. Tiles in the way make room: into the space it
 * left if they fit there, otherwise to the nearest free spot. Returns null if that can't be done.
 */
export function arrange(tiles: Tile[], want: Placed, shape: Shape): Tile[] | null {
  const { w, h } = parseSize(want.size)!;
  if (w > shape.cols || h > shape.rows) return null;
  const moved: Placed = { ...want, x: Math.min(Math.max(0, want.x), shape.cols - w), y: Math.min(Math.max(0, want.y), shape.rows - h) };
  const before = tiles.find((t) => t.id === want.id);
  const target = boxOf(moved);
  const others = tiles.filter((t): t is Placed => t.id !== want.id && isPlaced(t));
  const inWay = others.filter((t) => overlap(boxOf(t), target));
  const boxes = [target, ...others.filter((t) => !inWay.includes(t)).map(boxOf)];
  const made = new Map<string, Tile>([[moved.id, moved]]);
  // Biggest first, while there's the most room.
  for (const t of inWay.sort((a, b) => boxOf(b).w * boxOf(b).h - boxOf(a).w * boxOf(a).h)) {
    const swap = before && isPlaced(before) ? { ...boxOf(t), x: before.x, y: before.y } : null;
    const at = swap && free(swap, boxes, shape) ? { x: swap.x, y: swap.y } : spotFor(t.size, boxes, shape, t);
    if (!at) return null;
    made.set(t.id, { ...t, ...at });
    boxes.push(boxOf({ ...t, ...at }));
  }
  return before ? tiles.map((t) => made.get(t.id) ?? t) : [...tiles.map((t) => made.get(t.id) ?? t), moved];
}

export const tileSizes = (view: ViewDef) => view.sizes.filter((s) => parseSize(s));

/** Between which sizes a view can be anything, if it can. */
export const rangeOf = ({ min, max }: ViewDef) => (min && max ? { min: parseSize(min)!, max: parseSize(max)! } : null);

/** Whether a tile with this view can have that size. */
export function hasSize(view: ViewDef, size: Size) {
  const s = parseSize(size), range = rangeOf(view);
  return !!s && (view.sizes.includes(size) || (!!range && s.w >= range.min.w && s.h >= range.min.h && s.w <= range.max.w && s.h <= range.max.h));
}

/** The view's size that's closest to what's wanted, on a wall with that much room. Null if it has none that small. */
export function nearestSize(view: ViewDef, want: { w: number; h: number }, { cols, rows }: Shape = { cols: 99, rows: 99 }): Size | null {
  const range = rangeOf(view);
  if (range && range.min.w <= cols && range.min.h <= rows) {
    const within = (n: number, least: number, most: number) => Math.min(Math.max(Math.round(n), least), most);
    return `${within(want.w, range.min.w, Math.min(range.max.w, cols))}x${within(want.h, range.min.h, Math.min(range.max.h, rows))}`;
  }
  const off = (s: Size) => Math.abs(parseSize(s)!.w - want.w) + Math.abs(parseSize(s)!.h - want.h);
  return tileSizes(view).filter((s) => parseSize(s)!.w <= cols && parseSize(s)!.h <= rows).sort((a, b) => off(a) - off(b))[0] ?? null;
}

/** Adds a view in the first free spot, at the first of its sizes that has one, or else as small as it goes. Returns null if none does. */
export function addView(tiles: Tile[], module: string, view: ViewDef, id: string, shape: Shape, settings: SettingValues = {}): Tile[] | null {
  const boxes = tiles.filter(isPlaced).map(boxOf);
  for (const size of [...tileSizes(view), ...(view.min ? [view.min] : [])]) {
    const at = spotFor(size, boxes, shape);
    if (at) return [...tiles, { id, module, view: view.id, size, ...at, settings }];
  }
  return null;
}

/** A phone's home page. It scrolls, so it's only as long as its lowest tile; the rows are the most there can be. */
export const PHONE = { cols: 6, rows: 100 };

const inOrder = (a: Placed, b: Placed) => a.y - b.y || a.x - b.x;

/** A phone's tiles, each as high up as it goes, in this order. On a page that scrolls, a hole is only something to scroll past. */
export function closeUp(tiles: Tile[], order = tiles.filter(isPlaced).sort(inOrder)): Tile[] {
  /** How far down each column is taken. */
  const down = Array<number>(PHONE.cols).fill(0);
  const at = new Map<string, number>();
  for (const t of order) {
    const { x, w, h } = boxOf(t);
    const y = Math.max(...down.slice(x, x + w));
    at.set(t.id, y);
    down.fill(y + h, x, x + w);
  }
  return tiles.map((t) => (at.has(t.id) ? { ...t, x: order.find((o) => o.id === t.id)!.x, y: at.get(t.id)! } : t));
}

/**
 * Like `arrange`, on a phone's home page. There's always room below, so tiles don't look for a free spot: the ones it's moved past
 * go up, and the ones after it go down.
 */
export function arrangePhone(tiles: Tile[], want: Placed): Tile[] | null {
  const { w, h } = parseSize(want.size)!;
  if (w > PHONE.cols) return null;
  const moved: Placed = { ...want, x: Math.min(Math.max(0, want.x), PHONE.cols - w), y: Math.max(0, want.y) };
  const before = tiles.find((t): t is Placed => t.id === want.id && isPlaced(t));
  // To the side, it swaps with what's next to it.
  if (before && before.y === moved.y && before.x !== moved.x && before.size === moved.size) {
    const swapped = arrange(tiles, moved, PHONE);
    return swapped && closeUp(swapped);
  }
  const others = tiles.filter((t): t is Placed => t.id !== want.id && isPlaced(t)).sort(inOrder);
  const middle = (t: Placed) => t.y + boxOf(t).h / 2;
  const comesFirst = (t: Placed) =>
    before && before.y === moved.y ? inOrder(t, before) < 0 : before && moved.y > before.y ? middle(t) <= moved.y + h : middle(t) < moved.y;
  const next = tiles.map((t) => (t.id === want.id ? moved : t));
  const made = closeUp(next, [...others.filter(comesFirst), moved, ...others.filter((t) => !comesFirst(t))]);
  return made.some((t) => isPlaced(t) && t.y + boxOf(t).h > PHONE.rows) ? null : made;
}

/** The home page of a phone with a link: its own, or else the owner's, with only the modules it can open. All of those are on its bar. */
export function homeFor({ home, pages }: Pick<LinkedPhone, "home" | "pages">, frame: Pick<FrameState, "phone" | "tiles" | "bar" | "modules">): PhoneLayout {
  const { tiles, bar } = home ?? phoneOf(frame), mine = (id: string) => pages.includes(id);
  return { tiles: closeUp(tiles.filter((t) => mine(t.module))), bar: { ...bar, order: bar.order.filter(mine), hidden: home ? bar.hidden.filter(mine) : [] } };
}

/** What's on a phone's home page: what someone arranged, or until then one tile of each module on the wall, in the same order. */
export function phoneOf({ phone, tiles, bar, modules }: Pick<FrameState, "phone" | "tiles" | "bar" | "modules">): PhoneLayout {
  if (phone) return phone;
  let made: Tile[] = [];
  for (const t of tiles.filter(isPlaced).sort((a, b) => a.y - b.y || a.x - b.x)) {
    const view = modules.find((m) => m.id === t.module)?.views.find((v) => v.id === t.view);
    if (!view || made.some((x) => x.module === t.module)) continue;
    const { w, h } = parseSize(t.size)!;
    // A wide one becomes as wide as the phone, in the same shape.
    const size = nearestSize(view, { w, h: h * Math.min(1, PHONE.cols / w) }, PHONE);
    made = (size && addView(made, t.module, { id: view.id, sizes: [size] }, t.id, PHONE, t.settings)) || made;
  }
  return { tiles: made, bar: { ...bar, side: "bottom" } };
}
