import { type Bar, DENSITIES, type Density, HOME_AFTER, type InstalledModule, type Layout, type PhoneLayout, SAVER_AFTER, type ScreensaverChoice, SIDES, TEXT, type Tile } from "../contract.ts";
import { PHONE, type Saver, addView, hasSize, isPlaced, nearestSize, parseSize, settle, wallFor } from "../layout.ts";
import { keepSettings, settingsOf } from "../settings.ts";
import { AS_IT_IS, CLEAREST, MODES, type Style, WIDEST } from "../themes.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";

const MAX_TILES = 200;
const DEFAULT_THEME = "sky";

export interface Settings extends Layout {
  theme: string;
  style: Style;
  screensaver: ScreensaverChoice;
  home: number;
  phone: PhoneLayout | null;
}

export const isScreen = (s: any): s is Layout["screen"] => [s?.w, s?.h].every((n) => Number.isInteger(n) && n >= 200 && n <= 20_000);

/** Ids of modules, also ones that aren't installed now, so an icon comes back where it was. */
const isIds = (v: unknown): v is string[] => Array.isArray(v) && v.length <= MAX_TILES && v.every((id) => typeof id === "string" && id.length <= 100);
const isBar = (b: any): b is Bar => SIDES.includes(b?.side) && isIds(b.order) && isIds(b.hidden);
const cleanBar = (b: Bar): Bar => ({ side: b.side, order: [...new Set(b.order)], hidden: [...new Set(b.hidden)] });

/** A module's tiles at sizes it has now. */
export const fit = (m: InstalledModule, tiles: Tile[], shape: { cols: number; rows: number }) => settle(tiles.map((t) => {
  const view = t.module === m.id && m.views.find((v) => v.id === t.view);
  return view && !hasSize(view, t.size) ? { ...t, size: nearestSize(view, parseSize(t.size)!) ?? t.size } : t;
}), shape);
export const fitPhone = (m: InstalledModule, phone: PhoneLayout): PhoneLayout => ({ ...phone, tiles: fit(m, phone.tiles, PHONE) });

/** From 0 to `most`, in whole steps. */
export const isStep = (v: unknown, most: number, step: number): v is number => typeof v === "number" && v >= 0 && v <= most && Number.isInteger(v / step);

/** What the builder sends for a screen, if it's all right. */
export function readLayout(want: Record<string, unknown>, now: Bar, modules: InstalledModule[]): Layout {
  const { grid, screen } = want;
  if (!DENSITIES.includes(grid as Density)) throw new Problem("The grid can be 6, 12 or 24.");
  if (!isScreen(screen)) throw new Problem("That's not a screen size.");
  // A page from before the bar could be changed doesn't send it.
  const { bar = now } = want;
  if (!isBar(bar)) throw new Problem("That icon bar doesn't add up. Reload and try again.");
  const next = { grid: grid as Density, screen: { w: screen.w, h: screen.h }, bar: cleanBar(bar) };
  return { ...next, tiles: readTiles(want.tiles, wallFor(next), modules) };
}

/** The tiles someone arranged, if they're all right for that much room. */
function readTiles(tiles: unknown, shape: { cols: number; rows: number }, modules: InstalledModule[]): Tile[] {
  if (!Array.isArray(tiles) || tiles.length > MAX_TILES) throw new Problem(`A wall holds up to ${MAX_TILES} tiles.`);
  const clean: Tile[] = [];
  for (const t of tiles) {
    const module = modules.find((m) => m.id === t?.module);
    const view = module?.views.find((v) => v.id === t.view);
    // Its module was removed while the wall was being arranged.
    if (!module || !view) continue;
    if (typeof t.id !== "string" || !t.id || clean.some((c) => c.id === t.id) || !hasSize(view, t.size)) throw new Problem("That wall doesn't add up. Reload and try again.");
    const placed = [t.x, t.y].every(Number.isInteger);
    if (!placed && (t.x !== null || t.y !== null)) throw new Problem("That wall doesn't add up. Reload and try again.");
    const { text = 100 } = t;
    if (typeof text !== "number" || !Number.isInteger(text / TEXT.step) || text < TEXT.least || text > TEXT.most) throw new Problem(`Letters can be ${TEXT.least} to ${TEXT.most} percent.`);
    clean.push({ id: t.id, module: t.module, view: t.view, size: t.size, x: t.x, y: t.y, settings: keepSettings(settingsOf(module, view.id), t.settings), ...(text !== 100 && { text }) });
  }
  const settled = settle(clean, shape);
  if (clean.some((t, i) => isPlaced(t) && (settled[i].x !== t.x || settled[i].y !== t.y)))
    throw new Problem("Some tiles overlap or are off the wall.");
  return clean;
}

/** Everything about how the wall looks: which tiles are where, on what grid, in which theme. */
export class Wall {
  private constructor(private db: Db, private now: Settings) {}

  static async open(db: Db, modules: InstalledModule[]) {
    const now: Settings = { grid: 12, theme: DEFAULT_THEME, style: AS_IT_IS, screen: { w: 1080, h: 1920 }, tiles: [], bar: { side: "bottom", order: [], hidden: [] }, screensaver: { chosen: null, after: 0, settings: {} }, home: 2, phone: null };
    const saved = await db.query<{ key: string; value: never }>("SELECT key, value FROM settings");
    for (const { key, value } of saved.rows) if (key in now) now[key as keyof Settings] = value;
    // Tiles from before they had settings.
    now.tiles = now.tiles.map((t) => ({ ...t, settings: t.settings ?? {} }));
    // Changes from before there was a choice of spacing.
    now.style = { ...AS_IT_IS, ...now.style };
    const wall = new Wall(db, now);
    // A frame from before there was a builder: put up what it would have shown.
    if (!saved.rows.some((r) => r.key === "tiles")) for (const m of modules) await wall.show(m);
    return wall;
  }

  get state(): Settings {
    return this.now;
  }

  private get shape() {
    return wallFor(this.now);
  }

  private async save(next: Partial<Settings>) {
    const keys = Object.keys(next) as (keyof Settings)[];
    await this.db.query(
      `INSERT INTO settings (key, value) SELECT * FROM unnest($1::text[], $2::jsonb[])
       ON CONFLICT (key) DO UPDATE SET value = excluded.value`,
      [keys, keys.map((k) => JSON.stringify(next[k]))],
    );
    this.now = { ...this.now, ...next };
  }

  /** The backdrop goes back to the theme's own: whoever picks a theme expects to see it. The other changes stay. */
  async setTheme(theme: string) {
    await this.save({ theme, style: { ...this.now.style, backdrop: null } });
  }

  /** What isn't given stays as it is. */
  async setStyle(change: Record<string, unknown>, isBackdrop: (id: string) => boolean) {
    const { clear, backdrop, mode, edge, gap }: Record<string, unknown> = { ...this.now.style, ...change };
    if (!Number.isInteger(clear) || (clear as number) < 0 || (clear as number) > CLEAREST) throw new Problem(`Tiles can be 0 to ${CLEAREST} percent see-through.`);
    if (backdrop !== null && (typeof backdrop !== "string" || !isBackdrop(backdrop))) throw new Problem("That background is gone.");
    if (!MODES.includes(mode as Style["mode"])) throw new Problem("Choose light, dark, or by the time.");
    if (!isStep(edge, WIDEST.edge, 0.5)) throw new Problem(`The space around the edge can be 0 to ${WIDEST.edge} percent, in halves.`);
    if (!isStep(gap, WIDEST.gap, 1)) throw new Problem(`The space between tiles can be 0 to ${WIDEST.gap} percent of a cell.`);
    await this.save({ style: { clear: clear as number, backdrop, mode: mode as Style["mode"], edge, gap } });
  }

  /** `settings` are those of the chosen one. */
  async setScreensaver({ chosen, after, settings }: Record<string, unknown>, all: Saver[]) {
    if (!SAVER_AFTER.includes(after as number)) throw new Problem("Choose when it starts from the list.");
    const next: ScreensaverChoice = { ...this.now.screensaver, chosen: null, after: after as number };
    if (chosen !== null) {
      const saver = all.find((s) => s.id === chosen);
      if (!saver) throw new Problem("That screensaver isn't on this frame.");
      next.chosen = saver.id;
      next.settings = { ...next.settings, [saver.id]: keepSettings(settingsOf(saver.source, saver.view), settings) };
    }
    await this.save({ screensaver: next });
  }

  async setHome(after: unknown) {
    if (!HOME_AFTER.includes(after as number)) throw new Problem("Choose when pages go back from the list.");
    await this.save({ home: after as number });
  }

  /** Someone who adds a module with a screensaver, and has none, gets that one. */
  async offer(id: string, all: Saver[]) {
    const { screensaver } = this.now;
    if (all.some((s) => s.id === id) && !all.some((s) => s.id === screensaver.chosen)) await this.save({ screensaver: { ...screensaver, chosen: id } });
  }

  /** The screen the frame was set up on. Anything odd is ignored: it can be changed in the builder. */
  async setScreen(screen: unknown) {
    if (isScreen(screen)) await this.save({ screen: { w: screen.w, h: screen.h } });
  }

  /**
   * Puts a newly installed module on the wall: its first view that has room. If its tiles are still there from an
   * earlier install, they stay instead.
   */
  async show(m: InstalledModule) {
    if (this.now.tiles.some((t) => t.module === m.id)) return this.refit(m);
    for (const view of m.views) {
      const tiles = addView(this.now.tiles, m.id, view, crypto.randomUUID(), this.shape);
      if (tiles) return this.save({ tiles });
    }
  }

  /**
   * After a module changed: its tiles stay, and one whose size is gone gets the closest one its view has now. Never adds
   * one, because then people took it off on purpose.
   */
  async refit(m: InstalledModule) {
    const { phone } = this.now;
    await this.save({ tiles: fit(m, this.now.tiles, this.shape), ...(phone && { phone: fitPhone(m, phone) }) });
  }

  async setLayout(want: Record<string, unknown>, modules: InstalledModule[]) {
    await this.save(readLayout(want, this.now.bar, modules));
  }

  /** What's on a phone's home page. */
  async setPhone(want: Record<string, unknown>, modules: InstalledModule[]) {
    await this.save({ phone: this.readPhone(want, modules) });
  }
  readPhone({ tiles, bar }: Record<string, unknown>, modules: InstalledModule[]): PhoneLayout {
    if (!isBar(bar)) throw new Problem("That icon bar doesn't add up. Reload and try again.");
    return { tiles: readTiles(tiles, PHONE, modules), bar: { ...cleanBar(bar), side: "bottom" } };
  }
}
