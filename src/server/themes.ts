import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { InstalledTheme, Newer } from "../contract.ts";
import { type Theme, filesOf, mapFiles, parseTheme } from "../themes.ts";
import type { Db } from "./db.ts";
import { Problem, messageOf } from "./errors.ts";
import { parseGitHub } from "./github.ts";
import { CHECK_MS, download, findSource, heldLink, inLine } from "./source.ts";

interface Kept {
  link: string;
  commit: string | null;
  tag: string | null;
  hash: string;
  theme: Theme;
  files: Map<string, Buffer>;
}

/** Themes that come with the frame, each a folder in themes/. They're the same as any other, only read from there. */
const SHIPPED = new URL("../../themes/", import.meta.url);
const shippedLink = (id: string) => `builtin:${id}`;
const MAX_FILES = 20;

const check = (text: string) => {
  try {
    return parseTheme(text);
  } catch (e) {
    throw new Problem(messageOf(e));
  }
};

/** A theme for screens: `at` says where its files are. */
export const forScreens = (id: string, { link, commit, tag, hash, theme }: Omit<Kept, "files">, at: (file: string) => string): InstalledTheme => ({
  id, name: theme.name, description: theme.description, version: theme.version, link, commit, tag, hash,
  looks: theme.looks.map((l) => ({ ...l, vars: Object.fromEntries(Object.entries(l.vars).map(([k, v]) => [k, mapFiles(v, at)])) as typeof l.vars })),
  fonts: theme.fonts.map(({ file, ...f }) => ({ ...f, url: at(file) })),
  screensaver: theme.screensaver ? at(theme.screensaver) : null,
});

/** Reads a theme and everything it needs. */
export async function collect(read: (name: string) => Promise<Buffer | undefined>) {
  const json = await read("theme.json");
  if (!json) throw new Problem((await read("module.json")) ? "That's a module, not a theme." : (await read("seasons.json")) ? "Those are seasons, not a theme." : "There's no theme.json at that link.", 404);
  const theme = check(json.toString("utf8"));
  const names = filesOf(theme);
  if (names.length > MAX_FILES) throw new Problem(`theme.json: uses ${names.length} files, and the most is ${MAX_FILES}`);
  const bodies = await Promise.all(names.map(read));
  const missing = names.filter((_, i) => !bodies[i]);
  if (missing.length) throw new Problem(`theme.json: uses ${missing.join(", ")}, which isn't there`);
  const hash = createHash("sha256").update(json);
  for (const [i, name] of names.entries()) hash.update(name).update(bodies[i]!);
  return { theme, files: new Map(names.map((n, i) => [n, bodies[i]!])), hash: hash.digest("hex").slice(0, 16) };
}

/** Which themes a frame has. Installed ones are pinned like modules: what's shown is always the copy in the database. */
export class Themes {
  private inTurn = inLine();
  private checked = new Map<string, { at: number; hash: string; newer: Newer | null }>();
  private constructor(private db: Db, private shipped: Map<string, Kept>, private hidden: Set<string>, private added: Map<string, Kept>) {}

  static async open(db: Db) {
    const ids: string[] = JSON.parse(await readFile(new URL("defaults.json", SHIPPED), "utf8"));
    const shipped = await Promise.all(ids.map(async (id): Promise<[string, Kept]> => {
      const found = await collect((name) => readFile(new URL(`${id}/${name}`, SHIPPED)).catch(() => undefined));
      return [id, { link: shippedLink(id), commit: null, tag: null, ...found }];
    }));
    const [themes, files, hidden] = await Promise.all([
      db.query<{ id: string; link: string; commit: string | null; tag: string | null; hash: string; theme: Theme }>("SELECT id, link, commit_sha AS commit, tag, hash, theme FROM themes ORDER BY installed_at"),
      db.query<{ theme_id: string; name: string; body: string }>("SELECT * FROM theme_files"),
      db.query<{ value: string[] }>("SELECT value FROM settings WHERE key = 'hiddenThemes'"),
    ]);
    const added = new Map(themes.rows.map(({ id, ...t }) => [id, { ...t, files: new Map<string, Buffer>() }]));
    for (const f of files.rows) added.get(f.theme_id)!.files.set(f.name, Buffer.from(f.body, "base64"));
    return new Themes(db, new Map(shipped), new Set(hidden.rows[0]?.value ?? []), added);
  }

  private get all() {
    return [...[...this.shipped].filter(([id]) => !this.hidden.has(id) && !this.added.has(id)), ...this.added];
  }

  has(id: unknown): id is string {
    return this.all.some(([had]) => had === id);
  }

  list(): InstalledTheme[] {
    return this.all.map(([id, t]) => forScreens(id, t, (file) => `/theme-files/${id}/${t.hash}/${file}`));
  }

  /** Themes that came with the frame and were removed. */
  available() {
    return [...this.shipped].filter(([id]) => !this.has(id)).map(([, { theme, link }]) => ({ name: theme.name, link }));
  }

  file(id: string, hash: string, name: string): Buffer | undefined {
    const t = this.added.get(id) ?? this.shipped.get(id);
    return t?.hash === hash ? t.files.get(name) : undefined;
  }

  /** Which added themes have something else at their link now. One that can't be reached is left out, like a module. */
  async newer(): Promise<Record<string, Newer>> {
    const all = await Promise.all([...this.added].map(async ([id, t]) => {
      const known = this.checked.get(id);
      if (known?.hash === t.hash && Date.now() - known.at < CHECK_MS) return [id, known.newer] as const;
      if (heldLink(t)) return [id, null] as const;
      try {
        const source = await findSource(t.link);
        const found = t.commit && t.commit === source.commit ? null : await collect((name) => download(source, name, name === "theme.json" ? 1 : 3));
        const newer = found && found.theme.id === id && found.hash !== t.hash ? { version: found.theme.version } : null;
        if (parseGitHub(t.link)) this.checked.set(id, { at: Date.now(), hash: t.hash, newer });
        return [id, newer] as const;
      } catch (e) {
        console.error(`checking the theme ${id} for updates:`, messageOf(e));
        return [id, null] as const;
      }
    }));
    return Object.fromEntries(all.filter((x): x is readonly [string, Newer] => !!x[1]));
  }

  /** Adds a theme. One that's already here is replaced by what's at the link now: it has no data to lose. */
  install(link: string): Promise<string> {
    return this.inTurn(async () => {
      const shipped = [...this.shipped.keys()].find((id) => shippedLink(id) === link);
      if (shipped) {
        await this.hide(new Set([...this.hidden].filter((id) => id !== shipped)));
        return shipped;
      }
      const source = await findSource(link);
      const found = await collect((name) => download(source, name, name === "theme.json" ? 1 : 3));
      const { id } = found.theme;
      const there = this.added.get(id) ?? this.shipped.get(id);
      const repo = (l: string) => l.replace(/@[^@/]*$/, "");
      if (there && repo(there.link) !== repo(link)) throw new Problem(`There's already a theme with the id "${id}", ${there.theme.name}, from somewhere else.`, 409);
      const { commit, tag } = source;
      // One statement, so a theme is never half installed.
      await this.db.query(
        `WITH gone AS (DELETE FROM theme_files WHERE theme_id = $1 AND name <> ALL($6::text[])), t AS (
           INSERT INTO themes (id, link, commit_sha, tag, hash, theme) VALUES ($1, $2, $3, $4, $5, $8::jsonb)
           ON CONFLICT (id) DO UPDATE SET link = excluded.link, commit_sha = excluded.commit_sha, tag = excluded.tag, hash = excluded.hash, theme = excluded.theme
           RETURNING id
         )
         INSERT INTO theme_files (theme_id, name, body) SELECT t.id, f.name, f.body FROM t, unnest($6::text[], $7::text[]) AS f(name, body)
         ON CONFLICT (theme_id, name) DO UPDATE SET body = excluded.body`,
        [id, link, commit, tag, found.hash, [...found.files.keys()], [...found.files.values()].map((b) => b.toString("base64")), JSON.stringify(found.theme)],
      );
      this.added.set(id, { link, commit, tag, ...found });
      return id;
    });
  }

  remove(id: string): Promise<void> {
    return this.inTurn(async () => {
      if (!this.has(id)) throw new Problem("That theme isn't on this frame.", 404);
      if (this.added.has(id)) {
        await this.db.query("DELETE FROM themes WHERE id = $1", [id]);
        this.added.delete(id);
      } else await this.hide(new Set([...this.hidden, id]));
    });
  }

  private async hide(ids: Set<string>) {
    await this.db.query("INSERT INTO settings (key, value) VALUES ('hiddenThemes', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify([...ids])]);
    this.hidden = ids;
  }
}
