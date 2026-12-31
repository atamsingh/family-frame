import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { SERVICES } from "../ai.ts";
import { AI_SKILLS, TAKES } from "../contract.ts";
import type { ActionDef, ActionKind, Actor, AddressDef, Allowed, HelperDef, InstalledModule, Askable, KeyDef, Manifest, ModelDef, ModuleServer, Newer, Parcel, ServerRails, StreamEvent, SettingDef } from "../contract.ts";
import { hasSize, parseSize, tileSizes } from "../layout.ts";
import { fits } from "../settings.ts";
import { mayDo, readAllowed } from "./access.ts";
import type { Accounts } from "./accounts.ts";
import { parseActions, readInput, shapeFor, toolName } from "./actions.ts";
import type { Db } from "./db.ts";
import { Problem, messageOf } from "./errors.ts";
import { parseGitHub } from "./github.ts";
import type { Helpers } from "./helpers.ts";
import type { Keys } from "./keys.ts";
import type { Secrets } from "./secrets.ts";
import type { Senders } from "./senders.ts";
import { type Source, download, findSource, inLine } from "./source.ts";
import { type Stream, checkShape, mayName, plain } from "./stream.ts";

const FILES = ["module.json", "icon.svg", "views.js", "server.js"] as const;
type FileName = (typeof FILES)[number];
type Files = Partial<Record<FileName, string>>;

const START_MS = 10_000;
/** How long an assistant waits for an action. */
const ACT_MS = 60_000;
/** How long to remember what GitHub said, so opening Settings doesn't ask about every module again. */
const CHECK_MS = 10 * 60_000;

/** One exact copy of a module. */
interface Copy {
  link: string;
  commit: string | null;
  tag: string | null;
  hash: string;
  manifest: Manifest;
  files: Files;
}

interface Module extends Copy {
  /** What the last update replaced. */
  previous: Copy | null;
  /** What people let it do with the others. */
  may: Allowed | null;
  store: Map<string, unknown>;
  server: ModuleServer | null;
  error: string | null;
}

/** Reads and checks a manifest. Throws a Problem that says what to fix. */
export function parseManifest(text: string): Manifest {
  let m: any;
  try {
    m = JSON.parse(text);
  } catch {
    throw new Problem("That link's module.json isn't valid JSON.");
  }
  const bad = (what: string) => new Problem(`module.json: ${what}`);
  const strings = (key: string): string[] => {
    const v = m[key] ?? [];
    if (!Array.isArray(v) || !v.every((x) => typeof x === "string" && x)) throw bad(`"${key}" must be a list of names`);
    return v;
  };
  if (!m || typeof m !== "object") throw bad("must be an object");
  if (typeof m.id !== "string" || !/^[a-z][a-z0-9-]{0,40}$/.test(m.id)) throw bad('"id" must be lowercase letters, numbers and dashes');
  if (typeof m.name !== "string" || !m.name.trim()) throw bad('"name" is required');
  if (typeof m.version !== "string" || !m.version) throw bad('"version" is required');
  if (m.description !== undefined && (typeof m.description !== "string" || m.description.length > 300))
    throw bad('"description" must be text of at most 300 characters');
  if (m.contract !== 1) throw bad('"contract" must be 1, the version these rails support');
  if (!Array.isArray(m.views) || !m.views.length) throw bad('"views" needs at least one view');
  const seen = new Set<string>();
  const special = { full: 0, away: 0, screensaver: 0, setup: 0 };
  for (const v of m.views) {
    if (typeof v?.id !== "string" || !/^[\w-]+$/.test(v.id)) throw bad("every view needs an id");
    if (seen.has(v.id)) throw bad(`two views have the id "${v.id}"`);
    seen.add(v.id);
    if (!Array.isArray(v.sizes) || !v.sizes.length) throw bad(`view "${v.id}" needs sizes`);
    for (const s of v.sizes) {
      if (typeof s === "string" && Object.hasOwn(special, s)) special[s as keyof typeof special]++;
      else if (typeof s !== "string" || !parseSize(s)) throw bad(`view "${v.id}": "${s}" isn't a size like "6x4", "full", "screensaver", "setup" or "away"`);
    }
    if (v.min === undefined && v.max === undefined) continue;
    const [min, max] = [v.min, v.max].map((s) => (typeof s === "string" ? parseSize(s) : null));
    if (!min || !max || min.w > max.w || min.h > max.h) throw bad(`view "${v.id}": "min" and "max" go together, both like "6x4", with the smallest in "min"`);
    if (!tileSizes(v).length) throw bad(`view "${v.id}" has "min" and "max", but no size for a tile`);
    const out = tileSizes(v).find((s) => !hasSize({ ...v, sizes: [] }, s));
    if (out) throw bad(`view "${v.id}": "${out}" isn't between its "min" and "max"`);
  }
  for (const [size, n] of Object.entries(special)) if (n > 1) throw bad(`only one view can be "${size}"`);
  const writes = strings("writes");
  const emits = strings("emits");
  for (const type of [...writes, ...emits])
    if (!mayName(m.id, type)) throw bad(`"${type}" isn't a shared type, so it must start with "${m.id}."`);
  const { models, keys, helpers } = parseNeeds(m, bad);
  for (const flag of ["looks", "uses"]) if (m[flag] !== undefined && typeof m[flag] !== "boolean") throw bad(`"${flag}" must be true or false`);
  return {
    id: m.id, name: m.name.trim(), description: m.description?.trim() ?? "", version: m.version, contract: 1, models, keys, helpers, actions: parseActions(m.actions ?? [], m.id, bad), looks: !!m.looks, uses: !!m.uses, addresses: parseAddresses(m.addresses ?? [], bad),
    views: m.views.map((v: any) => ({ id: v.id, sizes: [...v.sizes], ...(v.min && { min: v.min, max: v.max }) })),
    settings: parseSettings(m.settings ?? [], seen, bad),
    reads: strings("reads"), writes, emits, listens: strings("listens"),
  };
}

const isText = (v: unknown, max: number): v is string => typeof v === "string" && !!v.trim() && v.length <= max;

/** What the frame uses itself or may want to, so no module can have it. */
const RESERVED = new Set(["about", "account", "admin", "api", "app", "assets", "assistants", "away", "connect", "family", "files", "frame", "health", "help", "helpers", "home", "in", "index", "install", "keys", "login", "logout", "m", "mcp", "module-files", "modules", "oauth", "p", "phone", "public", "screensaver", "season-files", "seasons", "settings", "setup", "sign-in", "sign-out", "sign-up", "static", "status", "theme-files", "themes", "updates", "wall", "webhook", "webhooks"]);

/** Where others can send something to a module. */
function parseAddresses(list: any, bad: (what: string) => Problem): AddressDef[] {
  if (!Array.isArray(list) || list.length > 5) throw bad('"addresses" must be a list of at most 5');
  const seen = new Set<string>();
  return list.map((a): AddressDef => {
    if (typeof a?.id !== "string" || !/^[a-z][a-z0-9-]{0,40}$/.test(a.id)) throw bad("every address needs an id of lowercase letters, numbers and dashes");
    const no = (what: string) => bad(`address "${a.id}" ${what}`);
    if (seen.has(a.id)) throw bad(`two addresses have the id "${a.id}"`);
    seen.add(a.id);
    if (!isText(a.for, 200)) throw no('needs "for": what it\'s for, in at most 200 characters');
    if (!Array.isArray(a.takes) || !a.takes.length || !a.takes.every((t: any) => TAKES.includes(t))) throw no(`needs "takes": a list of ${TAKES.map((t) => `"${t}"`).join(", ")}`);
    if (a.note !== undefined && !isText(a.note, 200)) throw no('has a "note" that isn\'t text of at most 200 characters');
    if (a.path !== undefined) {
      if (typeof a.path !== "string" || !/^[a-z][a-z0-9-]{2,29}$/.test(a.path)) throw no('has a "path" that isn\'t 3 to 30 lowercase letters, numbers and dashes, like "photos"');
      if (RESERVED.has(a.path)) throw no(`can't have the path "${a.path}": the frame keeps that one for itself`);
      if (seen.has(`/${a.path}`)) throw bad(`two addresses have the path "${a.path}"`);
      seen.add(`/${a.path}`);
    }
    return { id: a.id, for: a.for.trim(), takes: [...new Set<any>(a.takes)], path: a.path ?? null, note: a.note?.trim() ?? null };
  });
}

/** The AI jobs, other keys and helpers a module asks for. */
function parseNeeds(m: any, bad: (what: string) => Problem): { models: ModelDef[]; keys: KeyDef[]; helpers: HelperDef[] } {
  const seen = new Set<string>();
  const list = (key: "models" | "keys" | "helpers") => {
    const v = m[key] ?? [];
    if (!Array.isArray(v) || v.length > 10) throw bad(`"${key}" must be a list of at most 10`);
    return v.map((x: any) => {
      if (typeof x?.id !== "string" || !/^[a-z][a-z0-9-]{0,40}$/.test(x.id)) throw bad(`everything in "${key}" needs an id of lowercase letters, numbers and dashes`);
      if (seen.has(x.id)) throw bad(`"${x.id}" is in "models", "keys" or "helpers" twice`);
      seen.add(x.id);
      if (!isText(x.for, 200)) throw bad(`"${x.id}" needs "for": what it's used for, in at most 200 characters`);
      return x;
    });
  };
  const models = list("models").map((x): ModelDef => {
    const { needs = [], size = "small", suggest = {} } = x;
    if (!Array.isArray(needs) || needs.some((n) => !AI_SKILLS.includes(n))) throw bad(`"${x.id}" can only need ${AI_SKILLS.map((s) => `"${s}"`).join(", ")}`);
    if (size !== "small" && size !== "large") throw bad(`"${x.id}" has a size that isn't "small" or "large"`);
    if (!suggest || typeof suggest !== "object" || !Object.entries(suggest).every(([s, id]) => Object.hasOwn(SERVICES, s) && isText(id, 200)))
      throw bad(`"${x.id}" suggests a model for a service that isn't ${Object.keys(SERVICES).join(", ")}`);
    return { id: x.id, for: x.for.trim(), optional: x.optional === true, needs: [...needs], size, suggest: { ...suggest } };
  });
  const plainly = (x: any) => ({ id: x.id as string, for: x.for.trim() as string, optional: x.optional === true });
  return { models, keys: list("keys").map(plainly), helpers: list("helpers").map((x) => {
    const { steps = [] } = x;
    if (!Array.isArray(steps) || steps.length > 8 || !steps.every((s) => isText(s?.text, 300) && (s.run === undefined || (isText(s.run, 500) && !/[\p{Cc}\p{Cf}]/u.test(s.run)))))
      throw bad(`"${x.id}" can have at most 8 "steps", each with a "text" of at most 300 characters and maybe a "run", a command on one line`);
    return { ...plainly(x), steps: steps.map((s) => ({ text: s.text.trim(), ...(s.run && { run: s.run.trim() }) })) };
  }) };
}

function parseSettings(list: unknown, views: Set<string>, bad: (what: string) => Problem): SettingDef[] {
  if (!Array.isArray(list) || list.length > 30) throw bad('"settings" must be a list of at most 30');
  const seen = new Set<string>();
  return list.map((s): SettingDef => {
    if (typeof s?.id !== "string" || !/^[a-z][A-Za-z0-9_-]{0,40}$/.test(s.id)) throw bad("every setting needs an id that starts with a lowercase letter");
    const no = (what: string) => bad(`setting "${s.id}" ${what}`);
    if (seen.has(s.id)) throw bad(`two settings have the id "${s.id}"`);
    seen.add(s.id);
    if (!isText(s.label, 60)) throw no("needs a label of at most 60 characters");
    if (s.hint !== undefined && !isText(s.hint, 200)) throw no("has a hint that isn't text of at most 200 characters");
    if (s.views !== undefined && !(Array.isArray(s.views) && s.views.length && s.views.every((v: unknown) => views.has(v as string)))) throw no("names a view that doesn't exist");
    const base = { id: s.id, label: s.label, ...(s.hint && { hint: s.hint }), ...(s.views && { views: [...s.views] }) };
    let def: SettingDef;
    if (s.type === "text" || s.type === "timezone") def = { ...base, type: s.type, default: s.default ?? "" };
    else if (s.type === "switch") def = { ...base, type: "switch", default: s.default ?? false };
    else if (s.type === "lookup") {
      if (typeof s.from !== "string" || !/^[\w-]+(\/[\w-]+)*$/.test(s.from)) throw no('needs "from", the address on its own server that it searches, like "places"');
      if (s.several !== undefined && typeof s.several !== "boolean") throw no('has a "several" that isn\'t true or false');
      def = s.several ? { ...base, type: "lookup", from: s.from, several: true, default: [] } : { ...base, type: "lookup", from: s.from, default: null };
    } else if (s.type === "choice") {
      const options = s.options;
      if (!Array.isArray(options) || !options.length || !options.every((o) => typeof o?.value === "string" && isText(o.label, 60)) || new Set(options.map((o) => o.value)).size < options.length)
        throw no("needs options, each with its own value and a label");
      def = { ...base, type: "choice", options: options.map((o) => ({ value: o.value, label: o.label })), default: s.default ?? options[0].value };
    } else throw no(`has the type "${s.type}", which this frame doesn't know`);
    if (!fits(def, def.default)) throw no("has a default that doesn't fit its type");
    return def;
  });
}

/** Modules that come with the frame. They install like any other, only from a folder in place of a web address. */
const SHIPPED = new URL("../../modules/", import.meta.url);
const SHIPPED_LINK = /^builtin:([a-z][a-z0-9-]*)$/;

async function readShipped(id: string): Promise<Files> {
  const read = (n: FileName) =>
    readFile(new URL(`${id}/${n}`, SHIPPED), "utf8").catch((e) => {
      if (e.code === "ENOENT") return undefined;
      throw e;
    });
  const files: Files = Object.fromEntries(await Promise.all(FILES.map(async (n) => [n, await read(n)] as const)));
  if (!files["module.json"]) throw new Problem("This frame doesn't come with that module.", 404);
  return files;
}

/** The default list: what a new frame starts with, in order. Each is a folder in modules/. */
async function listShipped() {
  const ids: string[] = JSON.parse(await readFile(new URL("defaults.json", SHIPPED), "utf8"));
  return Promise.all(ids.map(async (id) => ({ id, name: parseManifest((await readShipped(id))["module.json"]!).name, link: `builtin:${id}` })));
}

/** Gets what's at a link now. `have` is the commit that's installed: if that's still the one, there's nothing to get. */
async function collect(link: string, have?: string | null): Promise<Copy | null> {
  const shipped = SHIPPED_LINK.exec(link);
  const source: Source | null = shipped ? null : await findSource(link);
  if (have && source?.commit === have) return null;
  let files: Files;
  if (source) {
    files = Object.fromEntries(await Promise.all(FILES.map(async (n) => [n, (await download(source, n))?.toString("utf8")] as const)));
    if (!files["module.json"]) throw new Problem((await download(source, "theme.json")) ? "That's a theme. Add it under Themes." : "There's no module.json at that link.", 404);
    if (!files["views.js"]) throw new Problem("There's no views.js at that link.", 404);
  } else files = await readShipped(shipped![1]);
  const manifest = parseManifest(files["module.json"]!);
  const hash = createHash("sha256").update(JSON.stringify(FILES.map((n) => files[n] ?? null))).digest("hex").slice(0, 16);
  return { link, commit: source?.commit ?? null, tag: source?.tag ?? null, hash, manifest, files };
}

const within = <T>(ms: number, run: Promise<T>, message: string) => {
  let timer: NodeJS.Timeout;
  const late = new Promise<never>((_, fail) => (timer = setTimeout(() => fail(new Error(message)), ms)));
  return Promise.race([run, late]).finally(() => clearTimeout(timer));
};

/** The link of one that was added with its version tag, without the tag. */
function heldLink({ link, tag }: Module) {
  const at = parseGitHub(link);
  return at && tag && at.ref === tag ? [at.owner, at.repo, at.path].filter(Boolean).join("/") : null;
}

/**
 * An error nobody wrote for others to read: a mistake in the code, or one from the network or the database, which can have a
 * private link in it. Those have a code, or aren't a plain Error.
 */
const isSlip = (e: unknown) => !(e instanceof Error) || e instanceof TypeError || e instanceof ReferenceError || e instanceof RangeError || e instanceof SyntaxError || "code" in e || e.name === "AbortError" || e.name === "TimeoutError";

let loads = 0;
/**
 * Imports module code straight from memory: the database is the only place it's kept. The counter makes every start a
 * fresh copy, and sourceURL gives errors a readable name in place of the whole encoded file.
 */
function load(id: string, code: string): Promise<{ default?: unknown }> {
  const named = `${code}\n//# sourceURL=module-${id}-${++loads}.js`;
  return import(`data:text/javascript;base64,${Buffer.from(named).toString("base64")}`);
}

/** Installs, runs and removes modules. Their files are pinned: what runs is always the copy in the database. */
export class Modules {
  private modules = new Map<string, Module>();
  private shipped: { id: string; name: string; link: string }[] = [];
  /** Installs, updates and removals go one at a time. */
  private inTurn = inLine();
  private checked = new Map<string, { at: number; hash: string; newer: Newer | null }>();

  private constructor(
    private db: Db,
    private stream: Stream,
    private accounts: Accounts,
    private keys: Keys,
    private secrets: Secrets,
    private helpers: Helpers,
    private senders: Senders,
    private tell: { changed(): void; refresh(module: string): void },
    private off: (id: string) => boolean,
  ) {}

  static async open(
    db: Db, stream: Stream, accounts: Accounts, keys: Keys, secrets: Secrets, helpers: Helpers, senders: Senders,
    tell: { changed(): void; refresh(module: string): void }, off: (id: string) => boolean = () => false,
  ) {
    const all = new Modules(db, stream, accounts, keys, secrets, helpers, senders, tell, off);
    all.shipped = await listShipped();
    const [mods, files, store] = await Promise.all([
      db.query<{ id: string; link: string; commit: string | null; tag: string | null; hash: string; manifest: Manifest; previous: Copy | null; may: Allowed | null }>("SELECT id, link, commit_sha AS commit, tag, hash, manifest, previous, may FROM modules ORDER BY installed_at"),
      db.query<{ module_id: string; name: FileName; body: string }>("SELECT * FROM module_files"),
      db.query<{ module_id: string; key: string; value: unknown }>("SELECT * FROM module_store"),
    ]);
    for (const { id, ...m } of mods.rows) all.modules.set(id, { ...m, files: {}, store: new Map(), server: null, error: null });
    for (const f of files.rows) all.modules.get(f.module_id)!.files[f.name] = f.body;
    for (const s of store.rows) all.modules.get(s.module_id)!.store.set(s.key, s.value);
    await Promise.all([...all.modules.keys()].map((id) => all.start(id)));
    return all;
  }

  list(): InstalledModule[] {
    return [...this.modules].map(([id, m]) => ({
      id, name: m.manifest.name, description: m.manifest.description ?? "", version: m.manifest.version,
      link: m.link, commit: m.commit, tag: m.tag, hash: m.hash,
      views: m.manifest.views, settings: m.manifest.settings ?? [], hasIcon: m.files["icon.svg"] !== undefined, held: heldLink(m), previous: m.previous?.manifest.version ?? null,
      needs: this.keys.needs(id, m.manifest), helpers: this.helpers.list(id, m.manifest), actions: (m.manifest.actions ?? []).map(({ id, title, kind, private: own }) => ({ id, title, kind, ...(own && { private: own }) })), looks: !!m.manifest.looks,
      uses: !!m.manifest.uses, may: m.may, addresses: (m.manifest.addresses ?? []).map((a) => ({ ...a, at: this.placeOf(id, a), senders: this.senders.list(id, a.id) })), usage: this.keys.usage(id), error: m.error,
    }));
  }

  /** For a new frame. One that fails is left out, and can still be added from Settings. */
  async installDefaults(): Promise<string[]> {
    const done: string[] = [];
    for (const { id, link } of this.shipped)
      await this.install(link).then((d) => done.push(d), (e) => console.error(`default module ${id}:`, messageOf(e)));
    return done;
  }

  /** Default modules that aren't installed. */
  available() {
    return this.shipped.filter((s) => !this.modules.has(s.id)).map(({ name, link }) => ({ name, link }));
  }

  /** A file for the browser. server.js is never handed out. */
  file(id: string, hash: string, name: string): string | undefined {
    const m = this.modules.get(id);
    return m?.hash === hash && (name === "views.js" || name === "icon.svg") ? m.files[name] : undefined;
  }

  install(link: string): Promise<string> {
    return this.inTurn(async () => {
      const copy = (await collect(link))!;
      const { id } = copy.manifest;
      const there = this.modules.get(id);
      if (there) throw new Problem(`${there.manifest.name} is already installed, pinned at ${there.manifest.version}.`, 409);
      const names = FILES.filter((n) => copy.files[n] !== undefined);
      // One statement, so a module is never half installed. It starts from now: older events aren't replayed.
      await this.db.query(
        `WITH m AS (
           INSERT INTO modules (id, link, hash, manifest, commit_sha, tag, cursor)
           VALUES ($1, $2, $3, $4::jsonb, $7, $8, (SELECT coalesce(max(seq), 0) FROM events)) RETURNING id
         )
         INSERT INTO module_files (module_id, name, body) SELECT m.id, f.name, f.body FROM m, unnest($5::text[], $6::text[]) AS f(name, body)`,
        [id, link, copy.hash, JSON.stringify(copy.manifest), names, names.map((n) => copy.files[n]), copy.commit, copy.tag],
      );
      this.modules.set(id, { ...copy, previous: null, may: null, store: new Map(), server: null, error: null });
      await this.start(id);
      this.tell.changed();
      return id;
    });
  }

  /**
   * What's newer at each module's link, by id. Someone who asked for one version, like "@v1.2.0", is left alone. A link
   * that can't be reached is left out: not being able to check isn't worth an alarm.
   */
  async newer(): Promise<Record<string, Newer>> {
    const all = await Promise.all([...this.modules].map(async ([id, m]) => {
      const known = this.checked.get(id);
      if (known?.hash === m.hash && Date.now() - known.at < CHECK_MS) return [id, known.newer] as const;
      if (heldLink(m)) return [id, null] as const;
      const github = parseGitHub(m.link);
      try {
        const copy = await collect(m.link, m.commit);
        const newer = copy && copy.manifest.id === id && copy.hash !== m.hash ? { version: copy.manifest.version } : null;
        // Only GitHub counts how often it's asked.
        if (github) this.checked.set(id, { at: Date.now(), hash: m.hash, newer });
        return [id, newer] as const;
      } catch (e) {
        console.error(`checking ${id} for updates:`, messageOf(e));
        return [id, null] as const;
      }
    }));
    return Object.fromEntries(all.filter((x): x is readonly [string, Newer] => !!x[1]));
  }

  /** Moves a module to what's at its link now. What it saved stays, and the copy it had is kept to go back to. */
  update(id: string): Promise<void> {
    return this.inTurn(async () => {
      const m = this.get(id);
      const copy = await collect(m.link, m.commit);
      if (!copy || copy.hash === m.hash) throw new Problem(`${m.manifest.name} is already the newest version.`, 409);
      if (copy.manifest.id !== id) throw new Problem(`That link now has a different module, "${copy.manifest.id}".`, 409);
      await this.replace(id, copy);
    });
  }

  /** Goes back to what the last update replaced. Doing it twice goes forward again. */
  undo(id: string): Promise<void> {
    return this.inTurn(async () => {
      const { previous, manifest, link } = this.get(id);
      if (!previous) throw new Problem(`There's no earlier ${manifest.name} to go back to.`, 409);
      // One from before links could change doesn't say where it was from.
      await this.replace(id, { ...previous, link: previous.link ?? link });
    });
  }

  /** Gives a module a key for something it needs, or takes it away. */
  pick(id: string, need: string, body: Record<string, unknown>): Promise<void> {
    return this.inTurn(async () => {
      await this.keys.pick(id, this.get(id).manifest, need, body);
      await this.again(id);
    });
  }

  /** Makes a secret for a helper. It's the only time anyone sees it. */
  invite(id: string, helper: string): Promise<string> {
    return this.inTurn(async () => (this.helps(id, helper), this.helpers.make(id, helper)));
  }

  dismiss(id: string, helper: string): Promise<void> {
    return this.inTurn(async () => (this.helps(id, helper), this.helpers.remove(id, helper)));
  }

  /** Lets a module use the others, as someone would let an assistant. */
  async allow(id: string, want: Record<string, unknown>) {
    const m = this.get(id);
    if (!m.manifest.uses) throw new Problem(`${m.manifest.name} doesn't use other modules.`, 404);
    const may = readAllowed(want);
    await this.db.query("UPDATE modules SET may = $2::jsonb WHERE id = $1", [id, JSON.stringify(may)]);
    m.may = may;
    this.tell.refresh(id);
  }

  /** Makes a key for something that sends to one of a module's addresses. It's the only time anyone sees it. */
  async addSender(id: string, address: string, person: string, want: Record<string, unknown>) {
    const m = this.get(id), def = (m.manifest.addresses ?? []).find((a) => a.id === address);
    if (!def) throw new Problem(`${m.manifest.name} has no address "${address}".`, 404);
    return { ...(await this.senders.make(id, address, person, want)), at: this.placeOf(id, def) };
  }

  /** The modules' own short addresses. The one that was there first keeps it. */
  private short(path: string): { module: string; address: AddressDef } | null {
    if (RESERVED.has(path)) return null; // the frame may have taken it since
    for (const [module, m] of this.modules) for (const address of m.manifest.addresses ?? []) if (address.path === path) return { module, address };
    return null;
  }

  private placeOf(id: string, { id: address, path }: AddressDef) {
    if (path && this.short(path)?.module === id) return `/${path}`;
    return this.get(id).manifest.addresses[0].id === address ? `/in/${id}` : `/in/${id}/${address}`;
  }

  /** The module and address for the path of a request, or null when there's none. */
  addressAt(path: string): { module: string; address: AddressDef } | null {
    const [first, module, id, ...more] = path.slice(1).split("/");
    if (first !== "in") return module === undefined ? this.short(first) : null;
    const all = this.modules.get(module ?? "")?.manifest.addresses ?? [];
    const address = more.length ? undefined : id === undefined ? all[0] : all.find((a) => a.id === id);
    return address ? { module, address } : null;
  }

  /** Hands over what arrived, and gives the line to answer with. */
  async receive(id: string, address: string, parcel: Parcel): Promise<string> {
    const m = this.get(id), { name } = m.manifest;
    const take = m.server?.addresses?.[address];
    if (m.error || typeof take !== "function") throw new Problem(`${name} isn't running.`, 503);
    try {
      const said = await take.call(m.server!.addresses, parcel);
      return (typeof said === "string" && said.trim() ? said.trim() : "Done.").slice(0, 2000);
    } catch (e) {
      if (e instanceof Problem) throw e;
      if (!isSlip(e)) throw new Problem((e as Error).message, 422);
      console.error(`module ${id}, address ${address}:`, e);
      throw new Problem(`${name} had a problem with that. The frame's log says more.`, 502);
    }
  }

  private helps(id: string, helper: string) {
    if (!(this.get(id).manifest.helpers ?? []).some((h) => h.id === helper)) throw new Problem(`${id} has no helper "${helper}". It belongs in "helpers" in module.json.`, 404);
  }

  /** Starts modules again whose keys changed. */
  restart(ids: string[]): Promise<void> {
    return this.inTurn(async () => {
      for (const id of ids) if (this.modules.has(id)) await this.again(id);
    });
  }

  private async again(id: string) {
    await this.stop(id);
    await this.start(id);
    this.tell.refresh(id);
  }

  /** Moves a module to another link that has the same one, and to what's there now. Everything else is like an update. */
  source(id: string, link: string): Promise<void> {
    return this.inTurn(async () => {
      const m = this.get(id);
      const copy = (await collect(link))!;
      if (copy.manifest.id !== id) throw new Problem(`That link has a different module, "${copy.manifest.id}".`, 409);
      if (copy.hash !== m.hash) return this.replace(id, copy);
      // The very same files: only where to look for new ones changes.
      const { commit, tag } = copy;
      await this.db.query("UPDATE modules SET link = $2, commit_sha = $3, tag = $4 WHERE id = $1", [id, link, commit, tag]);
      Object.assign(m, { link, commit, tag });
      this.checked.delete(id);
    });
  }

  private get(id: string) {
    const m = this.modules.get(id);
    if (!m) throw new Problem("That module isn't installed.", 404);
    return m;
  }

  private async replace(id: string, copy: Copy) {
    const { link, store, commit, tag, hash, manifest, files, may } = this.get(id);
    const previous: Copy = { link, commit, tag, hash, manifest, files };
    const names = FILES.filter((n) => copy.files[n] !== undefined);
    await this.db.query(
      `WITH gone AS (DELETE FROM module_files WHERE module_id = $1 AND name <> ALL($5::text[])), m AS (
         UPDATE modules SET hash = $2, manifest = $3::jsonb, commit_sha = $4, tag = $7, previous = $8::jsonb, link = $9 WHERE id = $1 RETURNING id
       )
       INSERT INTO module_files (module_id, name, body) SELECT m.id, f.name, f.body FROM m, unnest($5::text[], $6::text[]) AS f(name, body)
       ON CONFLICT (module_id, name) DO UPDATE SET body = excluded.body`,
      [id, copy.hash, JSON.stringify(copy.manifest), copy.commit, names, names.map((n) => copy.files[n]), copy.tag, JSON.stringify(previous), copy.link],
    );
    await this.stop(id);
    this.checked.delete(id);
    this.modules.set(id, { ...copy, previous, may, store, server: null, error: null });
    await this.start(id);
  }

  remove(id: string): Promise<void> {
    return this.inTurn(async () => {
      this.get(id);
      await this.stop(id);
      await this.db.query("DELETE FROM modules WHERE id = $1", [id]);
      this.modules.delete(id);
      this.keys.forget(id);
      this.secrets.forget(id);
      this.helpers.forget(id);
      this.senders.forget(id);
      this.tell.changed();
    });
  }

  async stopAll() {
    await Promise.all([...this.modules.keys()].map((id) => this.stop(id)));
  }

  /** Passes a request on to the module's own server code. */
  async fetch(id: string, request: Request): Promise<Response> {
    const m = this.get(id);
    if (m.error) throw new Problem(`${m.manifest.name} isn't running: ${m.error}`, 503);
    if (!m.server?.fetch) throw new Problem(`${m.manifest.name} doesn't answer requests.`, 404);
    try {
      return await m.server.fetch(request);
    } catch (e) {
      console.error(`module ${id}:`, e);
      throw new Problem(`${m.manifest.name} had a problem: ${messageOf(e)}`, 502);
    }
  }

  /** What each module lets assistants do. */
  actions(): { module: string; name: string; actions: ActionDef[] }[] {
    return [...this.modules].map(([module, m]) => ({ module, name: m.manifest.name, actions: m.manifest.actions ?? [] }));
  }

  /**
   * What module `id` can ask the others: only to look, and nothing private. Modules that look at others themselves
   * aren't in it, or two of them could keep asking each other.
   */
  private looksFor(id: string) {
    return this.others(id, (_, a) => a.kind === "look" && !a.private);
  }

  private others(id: string, may: (module: string, a: ActionDef) => boolean): (Askable & { action: string; kind: ActionKind })[] {
    return [...this.modules].filter(([other, m]) => other !== id && !m.manifest.looks && !m.manifest.uses && m.server).flatMap(([module, m]) =>
      (m.manifest.actions ?? []).filter((a) => may(module, a)).map((a) => ({
        name: toolName(module, a.id), module, of: m.manifest.name, title: a.title, description: a.description, input: shapeFor(a.input, this.accounts.list()), action: a.id, kind: a.kind,
      })));
  }

  /** Does one thing for an assistant. Whether it may was checked before. */
  async act(id: string, action: string, given: unknown, by: Actor): Promise<unknown> {
    const m = this.get(id);
    const { name } = m.manifest;
    if (m.error) throw new Problem(`${name} isn't running: ${m.error}`, 503);
    const def = (m.manifest.actions ?? []).find((a) => a.id === action);
    const run = m.server?.actions?.[action];
    if (!def || typeof run !== "function") throw new Problem(`${name} can't do that.`, 404);
    const input = readInput(def, given, this.accounts.list());
    try {
      return await within(ACT_MS, (async () => run.call(m.server!.actions, input, { ...by }))(), `${name} took more than a minute. It may still have worked, so look before you try again.`);
    } catch (e) {
      if (!isSlip(e)) throw e;
      console.error(`module ${id}, action ${action}:`, e);
      throw new Problem(`${name} had a problem. It may have worked partly, so look before you try again.`, 502);
    }
  }

  private async start(id: string) {
    const m = this.modules.get(id)!;
    m.error = null;
    if (this.off(id)) {
      m.error = "switched off when the app was started";
      return;
    }
    const code = m.files["server.js"];
    const actions = m.manifest.actions ?? [], addresses = m.manifest.addresses ?? [];
    if (code === undefined) {
      if (actions.length || addresses.length) m.error = `it has "${actions.length ? "actions" : "addresses"}", but no server.js to do them`;
      return;
    }
    // After a failed start, whatever that code still does must have no effect.
    const life = { over: false };
    try {
      const handlers = new Map<string, ((event: StreamEvent<any>) => unknown)[]>();
      const run = (async () => {
        const { default: start } = await load(id, code);
        if (typeof start !== "function") throw new Error("server.js has no default function");
        return (await start(this.railsFor(id, m, handlers, life))) as ModuleServer | undefined;
      })();
      const server = (await within(START_MS, run, "it took more than 10 seconds to start")) ?? {};
      const missing = [actions.find((a) => typeof server.actions?.[a.id] !== "function"), addresses.find((a) => typeof server.addresses?.[a.id] !== "function")];
      if (missing[0] || missing[1]) {
        await Promise.resolve(server.stop?.()).catch(() => {});
        throw new Error(`server.js gives no ${missing[0] ? "action" : "address"} "${(missing[0] ?? missing[1])!.id}", which is in module.json`);
      }
      m.server = server;
      this.stream.listen(id, handlers);
    } catch (e) {
      life.over = true;
      m.error = messageOf(e);
      console.error(`module ${id} didn't start:`, e);
    }
    if (m.server) {
      const { server } = m;
      const stop = server.stop?.bind(server);
      server.stop = async () => {
        life.over = true;
        await stop?.();
      };
    }
  }

  private async stop(id: string) {
    const m = this.modules.get(id)!;
    this.stream.unlisten(id);
    this.helpers.silence(id);
    try {
      await within(START_MS, Promise.resolve(m.server?.stop?.()), "it took more than 10 seconds to stop");
    } catch (e) {
      console.error(`module ${id} didn't stop cleanly:`, messageOf(e));
    }
    m.server = null;
  }

  private railsFor(id: string, m: Module, handlers: Map<string, ((event: StreamEvent<any>) => unknown)[]>, life: { over: boolean }): ServerRails {
    const { reads, writes, emits, listens } = m.manifest;
    const alive = () => {
      if (life.over) throw new Error(`${id} has been stopped`);
    };
    const need = (ok: boolean, type: string, list: string) => {
      alive();
      if (!ok) throw new Error(`add "${type}" to "${list}" in module.json first`);
    };
    const readable = (type: string) => need(reads.includes(type) || writes.includes(type), type, "reads");
    const writable = (type: string) => need(writes.includes(type), type, "writes");
    return {
      store: {
        get: async (key) => (alive(), structuredClone(m.store.get(key))),
        list: async () => (alive(), [...m.store].map(([key, value]) => ({ key, value: structuredClone(value) }))),
        put: async (key, value) => {
          alive();
          const v = plain(value);
          await this.db.query(
            `INSERT INTO module_store (module_id, key, value) VALUES ($1, $2, $3::jsonb)
             ON CONFLICT (module_id, key) DO UPDATE SET value = excluded.value`,
            [id, key, JSON.stringify(v)],
          );
          m.store.set(key, v);
        },
        delete: async (key) => {
          alive();
          await this.db.query("DELETE FROM module_store WHERE module_id = $1 AND key = $2", [id, key]);
          m.store.delete(key);
        },
      },
      secrets: {
        get: async (name) => (alive(), this.secrets.get(id, name)),
        list: async () => (alive(), this.secrets.list(id)),
        put: async (name, text) => (alive(), this.secrets.put(id, name, text)),
        delete: async (name) => (alive(), this.secrets.delete(id, name)),
      },
      shared: {
        get: async (type, rowId) => (readable(type), this.stream.get(type, rowId.includes(":") ? rowId : `${id}:${rowId}`)),
        list: async (type) => (readable(type), this.stream.list(type)),
        put: async (type, rowId, data) => {
          writable(type);
          checkShape(type, data);
          return this.stream.put(id, type, rowId, data);
        },
        delete: async (type, rowId) => (writable(type), this.stream.delete(id, type, rowId)),
      },
      emit: async (type, data) => (need(emits.includes(type), type, "emits"), this.stream.emit(id, type, data)),
      on: (type, handler) => {
        // Changes to a shared type come with reading it.
        const from = type.replace(/\.(set|removed)$/, "");
        need(listens.includes(type) || (from !== type && reads.includes(from)), type, "listens");
        handlers.set(type, [...(handlers.get(type) ?? []), handler]);
      },
      people: async () => (alive(), this.accounts.list()),
      timezone: async () => (alive(), this.accounts.timezone ?? "UTC"),
      model: (need) => {
        alive();
        if (!(m.manifest.models ?? []).some((x) => x.id === need)) throw new Error(`add "${need}" to "models" in module.json first`);
        return this.keys.model(id, m.manifest, need);
      },
      key: async (need) => {
        alive();
        if (!(m.manifest.keys ?? []).some((x) => x.id === need)) throw new Error(`add "${need}" to "keys" in module.json first`);
        return this.keys.key(id, need);
      },
      helper: (need) => {
        alive();
        this.helps(id, need);
        return this.helpers.helper(id, need, m.manifest.name, alive);
      },
      looks: async () => {
        need(!!m.manifest.looks, "true", "looks");
        return this.looksFor(id).map(({ action, kind, ...look }) => structuredClone(look));
      },
      tools: async ({ for: who } = {}) => {
        need(!!m.manifest.uses, "true", "uses");
        const { may } = m, people = this.accounts.list();
        if (!may) return [];
        const by = { person: (people.find((p) => p.id === who) ?? people[0]).id, name: m.manifest.name };
        return this.others(id, (module, a) => mayDo(may, module, a)).map(({ action, ...tool }) => ({
          ...structuredClone(tool),
          run: async (input: unknown = {}) => {
            alive();
            // What people choose counts from that moment, also for something that's under way.
            const def = this.modules.get(tool.module)?.manifest.actions.find((a) => a.id === action);
            if (!m.may || !def || !mayDo(m.may, tool.module, def)) throw new Problem(`${m.manifest.name} may not do that any more.`, 403);
            return structuredClone(await this.act(tool.module, action, input, by));
          },
        }));
      },
      look: async (name, input = {}) => {
        need(!!m.manifest.looks, "true", "looks");
        const found = this.looksFor(id).find((l) => l.name === name);
        if (!found) throw new Problem(`There's nothing called "${name}" to look at now.`, 404);
        // For whoever set the frame up. It's a copy, so nobody changes what the other module keeps.
        return structuredClone(await this.act(found.module, found.action, input, { person: this.accounts.list()[0].id, name: m.manifest.name }));
      },
      refresh: () => {
        if (!life.over) this.tell.refresh(id);
      },
    };
  }
}
