import { DENSITIES, type Density, type InstalledModule, type Layout, type Tile } from "../contract.ts";
import { addView, gridFor, isPlaced, settle, tileSizes } from "../layout.ts";
import { keepSettings, settingsOf } from "../settings.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";

const MAX_TILES = 200;
const DEFAULT_THEME = "sky";

export interface Settings extends Layout {
  theme: string;
}

const isScreen = (s: any): s is Layout["screen"] => [s?.w, s?.h].every((n) => Number.isInteger(n) && n >= 200 && n <= 20_000);

/** Everything about how the wall looks: which tiles are where, on what grid, in which theme. */
export class Wall {
  private constructor(private db: Db, private now: Settings) {}

  static async open(db: Db, modules: InstalledModule[]) {
    const now: Settings = { grid: 12, theme: DEFAULT_THEME, screen: { w: 1080, h: 1920 }, tiles: [] };
    const saved = await db.query<{ key: string; value: never }>("SELECT key, value FROM settings");
    for (const { key, value } of saved.rows) if (key in now) now[key as keyof Settings] = value;
    // Tiles from before they had settings.
    now.tiles = now.tiles.map((t) => ({ ...t, settings: t.settings ?? {} }));
    const wall = new Wall(db, now);
    // A frame from before there was a builder: put up what it would have shown.
    if (!saved.rows.some((r) => r.key === "tiles")) for (const m of modules) await wall.show(m);
    return wall;
  }

  get state(): Settings {
    return this.now;
  }

  private get shape() {
    const { cols, rows, barRows } = gridFor(this.now.screen.w, this.now.screen.h, this.now.grid);
    return { cols, rows: rows - barRows };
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

  async setTheme(theme: string) {
    await this.save({ theme });
  }

  /** The screen the frame was set up on. Anything odd is ignored: it can be changed in the builder. */
  async setScreen(screen: unknown) {
    if (isScreen(screen)) await this.save({ screen: { w: screen.w, h: screen.h } });
  }

  /**
   * Puts a newly installed module on the wall: its first view that has room. If its tiles are still there from an
   * earlier install, or it was updated, they stay instead. One whose size is gone gets the first size its view has now.
   */
  async show(m: InstalledModule) {
    if (this.now.tiles.some((t) => t.module === m.id)) {
      const tiles = this.now.tiles.map((t) => {
        const view = t.module === m.id && m.views.find((v) => v.id === t.view);
        return view && !tileSizes(view).includes(t.size) && tileSizes(view).length ? { ...t, size: tileSizes(view)[0] } : t;
      });
      return this.save({ tiles: settle(tiles, this.shape) });
    }
    for (const view of m.views) {
      const tiles = addView(this.now.tiles, m.id, view, crypto.randomUUID(), this.shape);
      if (tiles) return this.save({ tiles });
    }
  }

  async setLayout(want: Record<string, unknown>, modules: InstalledModule[]) {
    const { grid, screen, tiles } = want;
    if (!DENSITIES.includes(grid as Density)) throw new Problem("The grid can be 6, 12 or 24.");
    if (!isScreen(screen)) throw new Problem("That's not a screen size.");
    if (!Array.isArray(tiles) || tiles.length > MAX_TILES) throw new Problem(`A wall holds up to ${MAX_TILES} tiles.`);
    const { cols, rows, barRows } = gridFor(screen.w, screen.h, grid as Density);
    const clean: Tile[] = [];
    for (const t of tiles) {
      const module = modules.find((m) => m.id === t?.module);
      const view = module?.views.find((v) => v.id === t.view);
      // Its module was removed while the wall was being arranged.
      if (!module || !view) continue;
      if (typeof t.id !== "string" || !t.id || clean.some((c) => c.id === t.id) || !tileSizes(view).includes(t.size)) throw new Problem("That wall doesn't add up. Reload and try again.");
      const placed = [t.x, t.y].every(Number.isInteger);
      if (!placed && (t.x !== null || t.y !== null)) throw new Problem("That wall doesn't add up. Reload and try again.");
      clean.push({ id: t.id, module: t.module, view: t.view, size: t.size, x: t.x, y: t.y, settings: keepSettings(settingsOf(module, view.id), t.settings) });
    }
    const settled = settle(clean, { cols, rows: rows - barRows });
    if (clean.some((t, i) => isPlaced(t) && (settled[i].x !== t.x || settled[i].y !== t.y)))
      throw new Problem("Some tiles overlap or are off the wall.");
    await this.save({ grid: grid as Density, screen: { w: screen.w, h: screen.h }, tiles: clean });
  }
}
