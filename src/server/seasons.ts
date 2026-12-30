import { createHash } from "node:crypto";
import type { InstalledTheme, Seasons as State, SeasonsChoice } from "../contract.ts";
import { seasonTheme } from "../layout.ts";
import { type Collection, type OwnDay, daysOn, isSpan, parseCollection } from "../seasons.ts";
import type { Theme } from "../themes.ts";
import type { Db } from "./db.ts";
import { Problem, messageOf } from "./errors.ts";
import { download, findSource, inLine } from "./source.ts";
import { collect, forScreens } from "./themes.ts";

interface Kept {
  link: string;
  commit: string | null;
  tag: string | null;
  hash: string;
  collection: Collection;
  /** By the folder's name. */
  themes: Record<string, Theme>;
  files: Map<string, Buffer>;
}

const DAY = 24 * 3600_000;
const MAX_OWN = 30;
const MAX_BYTES = 15 * 1024 * 1024;
const AS_NEW: SeasonsChoice = { look: true, auto: true, off: [], own: [] };

/**
 * Seasons and holidays from a link. Unlike a module, this may bring itself up to date, code and all: a theme is only data,
 * and a screensaver runs in a box of its own (web/Box.tsx). A new version comes as a whole or not at all.
 */
export class Seasons {
  private inTurn = inLine();
  /** When something new was last looked for, and why that didn't work. A restart looks again. */
  private looked = 0;
  private problem: string | null = null;
  private constructor(private db: Db, private kept: Kept | null, public choice: SeasonsChoice) {}

  static async open(db: Db) {
    const [rows, saved] = await Promise.all([
      db.query<Omit<Kept, "files"> & { files: Record<string, string> }>("SELECT link, commit_sha AS commit, tag, hash, collection, themes, files FROM seasons"),
      db.query<{ value: SeasonsChoice }>("SELECT value FROM settings WHERE key = 'seasons'"),
    ]);
    const row = rows.rows[0];
    const kept = row ? { ...row, files: new Map(Object.entries(row.files).map(([name, body]) => [name, Buffer.from(body, "base64")])) } : null;
    return new Seasons(db, kept, { ...AS_NEW, ...saved.rows[0]?.value });
  }

  /** `isTheme` says which themes the frame has, for people's own days. */
  state(date: string, isTheme: (id: string) => boolean): State | null {
    if (!this.kept) return null;
    const { link, hash, collection } = this.kept;
    const { off, own } = this.choice;
    const theirs = daysOn(own.filter((d) => isTheme(d.theme) || this.dayOf(d.theme)), date);
    const others = daysOn(collection.days.filter((d) => !off.includes(d.id)), date);
    // A day of their own with a theme from the collection has that one's screensaver too.
    const shown = (theirs[0] && this.dayOf(theirs[0].theme)) || others[0];
    const today = theirs[0] ?? (others[0] && { ...others[0], theme: seasonTheme(others[0].id) });
    return {
      ...this.choice, ...collection, link, hash, date, problem: this.problem,
      screensaver: collection.screensaver && this.at(collection.screensaver),
      today: today ? { id: today.id, name: today.name, theme: today.theme } : null,
      saver: shown ? { ...shown.show, id: shown.id, name: shown.name } : null,
    };
  }

  private dayOf = (theme: string) => this.kept?.collection.days.find((d) => seasonTheme(d.id) === theme);
  private at = (file: string) => `/season-files/${this.kept!.hash}/${file}`;

  themes(): InstalledTheme[] {
    const { kept } = this;
    return kept?.collection.days.map((d) => ({
      ...forScreens(seasonTheme(d.id), { ...kept, theme: kept.themes[d.theme] }, (file) => this.at(`${d.theme}/${file}`)), name: d.name, screensaver: null,
    })) ?? [];
  }

  file = (hash: string, name: string) => (this.kept?.hash === hash ? this.kept.files.get(name) : undefined);

  /** Adds a collection, in place of the one that's there. */
  install(link: string, now: number): Promise<void> {
    return this.inTurn(async () => {
      const found = await this.read(link);
      const other = this.kept && this.kept.link !== link;
      await this.keep(found!);
      [this.looked, this.problem] = [now, null];
      // Another collection's days are others, also when they're called the same.
      await this.save({ ...this.choice, look: true, ...(other && { off: [] }) });
    });
  }

  /** Looks for something new once a day, or right away. Returns whether there was anything to tell. */
  look(now: number, ask = false): Promise<boolean> {
    if (!this.kept || (!ask && (!this.choice.auto || now - this.looked < DAY))) return Promise.resolve(false);
    this.looked = now;
    return this.inTurn(async () => {
      const { kept, problem } = this;
      if (!kept) return false;
      try {
        const found = await this.read(kept.link, kept);
        if (found && this.kept === kept) await this.keep(found);
        this.problem = null;
        return !!found || problem !== null;
      } catch (e) {
        // What's there stays, and tomorrow it tries again.
        this.problem = messageOf(e);
        return this.problem !== problem;
      }
    });
  }

  /** What's at a link now, or null when that's what we have. */
  private async read(link: string, have?: Kept): Promise<Kept | null> {
    const source = await findSource(link);
    if (have?.commit && have.commit === source.commit) return null;
    const json = await download(source, "seasons.json", 1);
    if (!json) {
      const other = (await download(source, "theme.json", 1)) ? "That's a theme. Add it under Themes." : (await download(source, "module.json", 1)) ? "That's a module. Add it under Modules." : "There's no seasons.json at that link.";
      throw new Problem(other, 404);
    }
    let collection: Collection;
    try {
      collection = parseCollection(json.toString("utf8"));
    } catch (e) {
      throw new Problem(messageOf(e));
    }
    const themes: Record<string, Theme> = {};
    const files = new Map<string, Buffer>();
    const folders = [...new Set(collection.days.map((d) => d.theme))];
    // A few at a time: that's quick enough, and kind to whoever has them.
    for (let i = 0; i < folders.length; i += 5) {
      await Promise.all(folders.slice(i, i + 5).map(async (folder) => {
        const found = await collect((name) => download(source, `${folder}/${name}`, name === "theme.json" ? 1 : 3)).catch((e) => {
          throw e instanceof Problem ? new Problem(`${folder}: ${e.message}`, e.status) : e;
        });
        themes[folder] = found.theme;
        for (const [name, body] of found.files) files.set(`${folder}/${name}`, body);
      }));
    }
    if (collection.screensaver) {
      const script = await download(source, collection.screensaver, 1);
      if (!script) throw new Problem(`seasons.json: uses ${collection.screensaver}, which isn't there`);
      files.set(collection.screensaver, script);
    }
    if ([...files.values()].reduce((n, b) => n + b.length, 0) > MAX_BYTES) throw new Problem("Those seasons are over 15 MB.");
    const hash = createHash("sha256").update(json).update(JSON.stringify(folders.map((f) => themes[f])));
    for (const name of [...files.keys()].sort()) hash.update(name).update(files.get(name)!);
    const found = { link, commit: source.commit, tag: source.tag, hash: hash.digest("hex").slice(0, 16), collection, themes, files };
    // A host without commits: nothing changed when it's all the same.
    return have && !source.commit && have.hash === found.hash ? null : found;
  }

  private async keep(k: Kept) {
    await this.db.query(
      `INSERT INTO seasons (id, link, commit_sha, tag, hash, collection, themes, files) VALUES (1, $1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb)
       ON CONFLICT (id) DO UPDATE SET link = excluded.link, commit_sha = excluded.commit_sha, tag = excluded.tag, hash = excluded.hash,
         collection = excluded.collection, themes = excluded.themes, files = excluded.files`,
      [k.link, k.commit, k.tag, k.hash, JSON.stringify(k.collection), JSON.stringify(k.themes), JSON.stringify(Object.fromEntries([...k.files].map(([name, body]) => [name, body.toString("base64")])))],
    );
    this.kept = k;
  }

  private async save(choice: SeasonsChoice) {
    await this.db.query("INSERT INTO settings (key, value) VALUES ('seasons', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify(choice)]);
    this.choice = choice;
  }

  /** What isn't given stays as it is. */
  async choose(want: Record<string, unknown>, isTheme: (id: string) => boolean) {
    if (!this.kept) throw new Problem("There are no seasons on this frame yet.", 404);
    const { look, auto, off, own }: Record<string, unknown> = { ...this.choice, ...want };
    if (typeof look !== "boolean" || typeof auto !== "boolean") throw new Problem("Choose on or off.");
    if (!Array.isArray(off) || off.length > 200 || !off.every((id) => typeof id === "string" && id.length <= 41)) throw new Problem("Those days don't add up. Reload and try again.");
    if (!Array.isArray(own) || own.length > MAX_OWN) throw new Problem(`You can add up to ${MAX_OWN} days of your own.`);
    const days = own.map((d: any): OwnDay => {
      if (typeof d?.id !== "string" || !/^[\w-]{1,40}$/.test(d.id)) throw new Problem("Those days don't add up. Reload and try again.");
      if (typeof d.name !== "string" || !d.name.trim() || d.name.trim().length > 40) throw new Problem("Give the day a name of at most 40 characters.");
      if (!isSpan(d.when)) throw new Problem(`Choose real dates for ${d.name.trim()}.`);
      // One that was fine when it was added may have lost its theme since.
      const had = this.choice.own.some((o) => o.id === d.id && o.theme === d.theme);
      if (typeof d.theme !== "string" || !(had || isTheme(d.theme) || this.dayOf(d.theme))) throw new Problem(`Choose a theme for ${d.name.trim()}.`);
      return { id: d.id, name: d.name.trim(), when: d.when, theme: d.theme };
    });
    if (new Set(days.map((d) => d.id)).size < days.length) throw new Problem("Those days don't add up. Reload and try again.");
    await this.save({ look, auto, off: [...new Set(off as string[])], own: days });
  }

  /** Their choices stay, for when it's added again. */
  remove(): Promise<void> {
    return this.inTurn(async () => {
      await this.db.query("DELETE FROM seasons");
      this.kept = null;
      this.problem = null;
    });
  }
}
