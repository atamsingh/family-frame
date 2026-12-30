import type { AiModel, Service } from "../ai.ts";
import { isService } from "../ai.ts";
import type { Asking, Manifest, Model, ModuleNeed, Picture, SavedKey, Tool } from "../contract.ts";
import { type Access, type Used, ask, listModels, work } from "./ai.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";
import type { Vault } from "./vault.ts";

interface Key {
  id: string;
  name: string;
  service: Service | "other";
  /** Locked. */
  secret: string;
  ending: string;
  model: string | null;
  workspace: string | null;
}
/** What someone chose for one thing a module needs. */
interface Pick {
  key: string;
  model: string | null;
}

/** A module that asks more often than this is stuck in a loop, and each question costs money. */
const MOST_A_MINUTE = 60;
const MOST_ROUNDS = 20;
const MOST_TOOLS = 120; // what every service takes
export const MOST_PICTURES = 6;
/** Claude takes 10 MB of base64 for one picture, which is this much. The others take more. */
export const MOST_IN_PICTURE = 7 * 1024 * 1024;

function readPictures(given: unknown): Picture[] {
  if (given === undefined) return [];
  if (!Array.isArray(given) || given.length > MOST_PICTURES) throw new Error(`"pictures" has to be a list of at most ${MOST_PICTURES}`);
  return given.map((p) => {
    if (!["image/jpeg", "image/png", "image/webp"].includes(p?.type) || typeof p.data !== "string" || !/^[A-Za-z0-9+/]+={0,2}$/.test(p.data)) throw new Error('a picture is { type: "image/jpeg", "image/png" or "image/webp", data: base64 }');
    if (p.data.length * 0.75 > MOST_IN_PICTURE) throw new Problem("That picture is too big for AI. Make it smaller first.", 413);
    return { type: p.type, data: p.data };
  });
}

const text = (v: unknown, what: string, max: number) => {
  if (typeof v !== "string" || !v.trim()) throw new Problem(`Enter ${what}.`);
  if (v.trim().length > max) throw new Problem(`That's too long for ${what}.`);
  return v.trim();
};
const maybe = (v: unknown, what: string, max: number) => (v === undefined || v === null || v === "" ? null : text(v, what, max));
const month = () => new Date().toISOString().slice(0, 7);

/** The family's keys, and which module may use which. A module can only use one that was picked for it. */
export class Keys {
  private keys = new Map<string, Key>();
  /** By module, then by what it needs. */
  private picks = new Map<string, Map<string, Pick>>();
  /** By module: this month's questions. */
  private used = new Map<string, { month: string; asked: number; in: number; out: number }>();
  private recent = new Map<string, number[]>();

  private constructor(private db: Db, private vault: Vault) {}

  static async open(db: Db, vault: Vault) {
    const all = new Keys(db, vault);
    const [keys, picks, used] = await Promise.all([
      db.query<Key>("SELECT id, name, service, secret, ending, model, workspace FROM keys ORDER BY created_at"),
      db.query<{ module_id: string; need: string; key_id: string; model: string | null }>("SELECT module_id, need, key_id, model FROM module_keys"),
      db.query<{ module_id: string; asked: number; tokens_in: string; tokens_out: string }>("SELECT module_id, asked, tokens_in, tokens_out FROM ai_use WHERE month = $1", [month()]),
    ]);
    for (const k of keys.rows) all.keys.set(k.id, k);
    for (const p of picks.rows) all.of(p.module_id).set(p.need, { key: p.key_id, model: p.model });
    for (const u of used.rows) all.used.set(u.module_id, { month: month(), asked: u.asked, in: Number(u.tokens_in), out: Number(u.tokens_out) });
    return all;
  }

  private of(module: string) {
    if (!this.picks.has(module)) this.picks.set(module, new Map());
    return this.picks.get(module)!;
  }
  private get(id: unknown) {
    const k = this.keys.get(id as string);
    if (!k) throw new Problem("That key is gone.", 404);
    return k;
  }
  private access(k: Key): Access {
    return { service: k.service as Service, key: this.vault.open(k.secret, k.id), workspace: k.workspace };
  }
  /** The modules that use a key, by id. */
  private usersOf(id: string) {
    return [...this.picks].filter(([, needs]) => [...needs.values()].some((p) => p.key === id)).map(([module]) => module);
  }

  /** For Settings. The key itself never leaves the server. */
  list(): { ready: boolean; keys: SavedKey[] } {
    return { ready: this.vault.ready, keys: [...this.keys.values()].map(({ id, name, service, ending, model }) => ({ id, name, service, ending, model, modules: this.usersOf(id) })) };
  }

  /** Saves a key, once its service has accepted it. */
  async add(body: Record<string, unknown>): Promise<string> {
    const { service } = body;
    if (service !== "other" && !isService(service)) throw new Problem("Choose what the key is for.");
    const name = text(body.name, "a name", 60);
    const key = text(body.key, "the key", 5000);
    if (service !== "other" && /\s/.test(key)) throw new Problem("That key has a space or a line break in it. Copy just the key.");
    const model = service === "other" ? null : maybe(body.model, "a model", 200);
    const workspace = service === "anthropic" ? maybe(body.workspace, "a workspace", 100) : null;
    if (workspace && !/^[\w-]+$/.test(workspace)) throw new Problem("A workspace looks like wrkspc_ and then letters and numbers.");
    const id = crypto.randomUUID();
    const secret = this.vault.lock(key, id);
    if (service !== "other") await listModels({ service, key, workspace });
    // Short ones would give too much away.
    const row: Key = { id, name, service, secret, ending: key.length >= 12 ? key.slice(-4) : "", model, workspace };
    await this.db.query("INSERT INTO keys (id, name, service, secret, ending, model, workspace) VALUES ($1, $2, $3, $4, $5, $6, $7)", [id, name, service, secret, row.ending, model, workspace]);
    this.keys.set(id, row);
    return id;
  }

  /** Changes a key's name or usual model. Returns the modules that notice. */
  async change(id: string, body: Record<string, unknown>): Promise<string[]> {
    const k = this.get(id);
    const name = body.name === undefined ? k.name : text(body.name, "a name", 60);
    const model = body.model === undefined || k.service === "other" ? k.model : maybe(body.model, "a model", 200);
    await this.db.query("UPDATE keys SET name = $2, model = $3 WHERE id = $1", [id, name, model]);
    const same = model === k.model;
    Object.assign(k, { name, model });
    return same ? [] : this.usersOf(id);
  }

  /** Returns the modules that lose it. */
  async remove(id: string): Promise<string[]> {
    this.get(id);
    const users = this.usersOf(id);
    await this.db.query("DELETE FROM keys WHERE id = $1", [id]);
    this.keys.delete(id);
    for (const needs of this.picks.values()) for (const [need, p] of needs) if (p.key === id) needs.delete(need);
    return users;
  }

  async models(id: string): Promise<AiModel[]> {
    const k = this.get(id);
    if (k.service === "other") throw new Problem("That key isn't for an AI service.");
    return listModels(this.access(k));
  }

  /** Lets a module use a key for one thing it needs, or stops it. Picking is the approval. */
  async pick(module: string, manifest: Manifest, need: string, body: Record<string, unknown>) {
    const ai = (manifest.models ?? []).some((m) => m.id === need);
    if (!ai && !(manifest.keys ?? []).some((k) => k.id === need)) throw new Problem(`${manifest.name} doesn't ask for that.`, 404);
    if (body.key === null) {
      await this.db.query("DELETE FROM module_keys WHERE module_id = $1 AND need = $2", [module, need]);
      this.of(module).delete(need);
      return;
    }
    const k = this.get(body.key);
    if ((k.service !== "other") !== ai) throw new Problem(ai ? "Choose a key for an AI service." : "Choose one of your other keys. AI keys are never handed to a module.");
    const model = ai ? maybe(body.model, "a model", 200) : null;
    await this.db.query(
      `INSERT INTO module_keys (module_id, need, key_id, model) VALUES ($1, $2, $3, $4)
       ON CONFLICT (module_id, need) DO UPDATE SET key_id = excluded.key_id, model = excluded.model`,
      [module, need, k.id, model],
    );
    this.of(module).set(need, { key: k.id, model });
  }

  /** The module is gone. The database has already dropped its rows. */
  forget(module: string) {
    for (const map of [this.picks, this.used, this.recent]) map.delete(module);
  }

  /** The key and model for one of a module's AI jobs: what was picked, else the key's usual one, else what the module suggests. */
  private choice(module: string, manifest: Manifest, need: string) {
    const p = this.of(module).get(need);
    const k = p && this.keys.get(p.key);
    if (!k || k.service === "other") return null;
    const model = p.model ?? k.model ?? manifest.models?.find((m) => m.id === need)?.suggest[k.service] ?? null;
    return { key: k, model };
  }

  /** What a module asks for and what it has, for its page in Settings. */
  needs(module: string, manifest: Manifest): ModuleNeed[] {
    const picks = this.of(module);
    return [
      ...(manifest.models ?? []).map((m): ModuleNeed => ({
        kind: "model", id: m.id, for: m.for, optional: m.optional, size: m.size, needs: m.needs, suggest: m.suggest,
        key: picks.get(m.id)?.key ?? null, model: picks.get(m.id)?.model ?? null, using: this.choice(module, manifest, m.id)?.model ?? null,
      })),
      ...(manifest.keys ?? []).map((k): ModuleNeed => ({ kind: "key", id: k.id, for: k.for, optional: k.optional, key: picks.get(k.id)?.key ?? null })),
    ];
  }

  usage(module: string) {
    const u = this.used.get(module);
    return u?.month === month() ? { asked: u.asked, in: u.in, out: u.out } : null;
  }

  private async count(module: string, u: Used) {
    const now = month();
    const had = this.used.get(module);
    const sum = had?.month === now ? had : { month: now, asked: 0, in: 0, out: 0 };
    this.used.set(module, { month: now, asked: sum.asked + 1, in: sum.in + u.in, out: sum.out + u.out });
    await this.db.query(
      `INSERT INTO ai_use (module_id, month, asked, tokens_in, tokens_out) SELECT id, $2, 1, $3, $4 FROM modules WHERE id = $1
       ON CONFLICT (module_id, month) DO UPDATE SET asked = ai_use.asked + 1, tokens_in = ai_use.tokens_in + excluded.tokens_in, tokens_out = ai_use.tokens_out + excluded.tokens_out`,
      [module, now, u.in, u.out],
    ).catch((e) => console.error("counting AI use:", e));
  }

  /** What a module's server gets as rails.model(…). */
  model(module: string, manifest: Manifest, need: string): Model {
    const start = (prompt: unknown, options: Asking | undefined) => {
      if (typeof prompt !== "string" || !prompt.trim()) throw new Error("a model needs a prompt");
      const pictures = readPictures(options?.pictures);
      const c = this.choice(module, manifest, need);
      if (!c) throw new Problem(`Choose an AI key for ${manifest.name} in Settings.`, 409);
      if (!c.model) throw new Problem(`Choose a model for ${manifest.name} in Settings.`, 409);
      return { access: this.access(c.key), model: c.model, what: { prompt, system: options?.system, pictures } };
    };
    const turn = () => {
      const now = Date.now();
      const recent = (this.recent.get(module) ?? []).filter((t) => now - t < 60_000);
      if (recent.length >= MOST_A_MINUTE) throw new Problem(`${manifest.name} is asking the AI too often. Try again in a minute.`, 429);
      this.recent.set(module, [...recent, now]);
      return (used: Used) => this.count(module, used);
    };
    const run = async (prompt: unknown, options: Asking | undefined, schema?: unknown) => {
      const { access, model, what } = start(prompt, options);
      turn();
      try {
        const { answer, used } = await ask(access, model, what, schema);
        await this.count(module, used);
        return answer;
      } catch (e) {
        const { used } = e as { used?: Used };
        if (used) await this.count(module, used);
        throw e;
      }
    };
    const ready = () => !!this.choice(module, manifest, need)?.model;
    return {
      get ready() { return ready(); },
      text: async (prompt, options) => (await run(prompt, options)) as string,
      json: async (prompt, schema, options) => {
        if ((schema as { type?: unknown } | null)?.type !== "object") throw new Error('the shape must be a JSON Schema with "type": "object"');
        return run(prompt, options, schema);
      },
      work: async (prompt, options) => {
        const { access, model, what } = start(prompt, options);
        const tools: Tool[] = options?.tools ?? [];
        if (!Array.isArray(tools) || tools.length > MOST_TOOLS || tools.some((t) => typeof t?.run !== "function" || !/^[\w-]{1,64}$/.test(t.name))) throw new Error(`"tools" has to be a list of at most ${MOST_TOOLS}, each with a "name", "description", "input" and "run"`);
        return work(access, model, { ...what, tools, rounds: Math.min(MOST_ROUNDS, Math.max(1, options.rounds ?? 8)) }, turn);
      },
    };
  }

  /** What a module's server gets as rails.key(…): one of the other keys, as it is. */
  key(module: string, need: string): string | null {
    const k = this.keys.get(this.of(module).get(need)?.key ?? "");
    return k?.service === "other" ? this.vault.open(k.secret, k.id) : null;
  }
}
