import { type InstalledModule, type Layout, type Screen, type Tile } from "../contract.ts";
import { addView, wallFor } from "../layout.ts";
import { MAIN, addressOf } from "../screens.ts";
import { AS_IT_IS, WIDEST } from "../themes.ts";
import { hashOf, makeKey } from "./access.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";
import { fit, isScreen, isStep, readLayout } from "./wall.ts";

const PREFIX = "ff_screen_";
const MOST = 30;
const DAY = 24 * 60 * 60_000;

/** What's kept of a screen as one value: how it looks. */
type Looks = Pick<Screen, keyof Layout | "space">;
type Row = Omit<Screen, "linked"> & { hash: string | null };

/**
 * Screens besides the wall, each with its own size, tiles and modules, at /pages/ and its id. Someone who signs in can open any of
 * them. One that nobody can sign in on gets a link, which opens that screen and its modules and nothing else. The secret is in the
 * link and only its hash is kept, like a phone's (phones.ts).
 */
export class Screens {
  private screens = new Map<string, Row>();
  private constructor(private db: Db) {}

  static async open(db: Db) {
    const all = new Screens(db);
    const { rows } = await db.query<any>("SELECT * FROM screens ORDER BY created_at, id");
    for (const r of rows) all.screens.set(r.id, { ...(r.looks as Looks), id: r.id, name: r.name, pages: r.pages, setup: r.setup, hash: r.hash, used: r.used_at && new Date(r.used_at).toISOString() });
    return all;
  }

  list(): Screen[] {
    return [...this.screens.values()].map(({ hash, ...s }) => ({ ...structuredClone(s), linked: !!hash }));
  }

  private find(id: string): Row {
    const screen = this.screens.get(id);
    if (!screen) throw new Problem("That screen isn't there any more.", 404);
    return screen;
  }

  private read({ name, pages, setup = false }: Record<string, unknown>) {
    if (typeof name !== "string" || !name.trim()) throw new Problem("Give it a name.");
    if (name.trim().length > 40) throw new Problem("Keep the name to 40 characters.");
    if (!Array.isArray(pages) || pages.length > 200 || !pages.every((m) => typeof m === "string" && m.length <= 60)) throw new Problem("Choose what it shows.");
    if (typeof setup !== "boolean") throw new Problem("Choose whether modules can be set up on it.");
    return { name: name.trim(), setup, pages: [...new Set(pages as string[])] };
  }

  /** A new one starts with a tile of each of its modules, as far as they fit. */
  async add(want: Record<string, unknown>, modules: InstalledModule[]): Promise<string> {
    const { name, pages, setup } = this.read(want), id = want.id;
    if (typeof id !== "string" || id !== addressOf(id) || !id) throw new Problem("An address can have small letters, numbers and dashes.");
    if (MAIN.includes(id) || this.screens.has(id)) throw new Problem("Another screen has that address.", 409);
    if (!isScreen(want.screen)) throw new Problem("That's not a screen size.");
    if (this.screens.size >= MOST) throw new Problem(`There's room for ${MOST} more screens. Remove one that isn't used.`, 409);
    const row: Row = {
      id, name, pages, setup, grid: 12, screen: { w: want.screen.w, h: want.screen.h }, tiles: [], bar: { side: "bottom", order: [], hidden: [] },
      space: { edge: AS_IT_IS.edge, gap: AS_IT_IS.gap }, hash: null, used: null,
    };
    for (const m of modules.filter((m) => pages.includes(m.id)))
      for (const view of m.views) {
        const tiles: Tile[] | null = addView(row.tiles, m.id, view, crypto.randomUUID(), wallFor(row));
        if (!tiles) continue;
        row.tiles = tiles;
        break;
      }
    this.screens.set(id, row); // counted before it's saved, so two can't get the same address
    try {
      await this.db.query("INSERT INTO screens (id, name, pages, looks, setup) VALUES ($1, $2, $3::jsonb, $4::jsonb, $5)", [id, name, JSON.stringify(pages), looksOf(row), setup]);
    } catch (e) {
      this.screens.delete(id);
      throw e;
    }
    return id;
  }

  async change(id: string, want: Record<string, unknown>) {
    const screen = this.find(id), next = this.read({ setup: screen.setup, ...want });
    await this.db.query("UPDATE screens SET name = $2, pages = $3::jsonb, setup = $4 WHERE id = $1", [id, next.name, JSON.stringify(next.pages), next.setup]);
    Object.assign(screen, next);
  }

  private async look(screen: Row, next: Looks) {
    await this.db.query("UPDATE screens SET looks = $2::jsonb WHERE id = $1", [screen.id, looksOf(next)]);
    Object.assign(screen, next);
  }

  async arrange(id: string, want: Record<string, unknown>, modules: InstalledModule[]) {
    const screen = this.find(id);
    const { edge, gap } = (want.space ?? screen.space) as Record<string, unknown>;
    if (!isStep(edge, WIDEST.edge, 0.5) || !isStep(gap, WIDEST.gap, 1)) throw new Problem("That much space isn't possible.");
    // A tile of a module it no longer shows would come back by surprise later, so those go.
    const layout = readLayout(want, screen.bar, modules.filter((m) => screen.pages.includes(m.id)));
    await this.look(screen, { ...layout, space: { edge, gap } });
  }

  /** After a module changed: its tiles get a size it still has. */
  async refit(m: InstalledModule) {
    for (const screen of this.screens.values()) {
      const tiles = fit(m, screen.tiles, wallFor(screen));
      if (JSON.stringify(tiles) !== JSON.stringify(screen.tiles)) await this.look(screen, { ...screen, tiles });
    }
  }

  async remove(id: string) {
    this.find(id);
    this.screens.delete(id); // stops working right away, whatever the database does
    await this.db.query("DELETE FROM screens WHERE id = $1", [id]);
  }

  /** A link for it, or another one: the one before stops working. */
  async link(id: string): Promise<string> {
    const screen = this.find(id), key = makeKey(PREFIX), hash = hashOf(key);
    await this.db.query("UPDATE screens SET hash = $2, used_at = NULL WHERE id = $1", [id, hash]);
    Object.assign(screen, { hash, used: null });
    return key;
  }

  async unlink(id: string) {
    const screen = this.find(id);
    screen.hash = null;
    await this.db.query("UPDATE screens SET hash = NULL, used_at = NULL WHERE id = $1", [id]);
  }

  /** Which screen this link opens. */
  enter(key: unknown): Screen | null {
    if (typeof key !== "string" || !key.startsWith(PREFIX)) return null;
    const hash = hashOf(key); // comparing hashes tells nothing about the key, however long it takes
    for (const { hash: its, ...screen } of this.screens.values()) if (its === hash) return { ...screen, linked: true };
    return null;
  }

  /** To the day is enough for people, and a write for every visit would use up a free database. */
  seen(id: string) {
    const screen = this.find(id), now = Date.now();
    if (screen.used && now - Date.parse(screen.used) <= DAY / 4) return;
    screen.used = new Date(now).toISOString();
    this.db.query("UPDATE screens SET used_at = now() WHERE id = $1", [id]).catch((e) => console.error("saving when a screen was used:", e.message));
  }
}

const looksOf = ({ grid, screen, tiles, bar, space }: Looks) => JSON.stringify({ grid, screen, tiles, bar, space });
