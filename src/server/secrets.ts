import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";
import type { Vault } from "./vault.ts";

const LONGEST = 5000;
const MOST = 200;

/**
 * What people type into a module that opens something else, like a calendar's private link. Locked in the database the
 * way keys are, and only for the module it was given to. In here it stays locked too, until the module asks for it.
 */
export class Secrets {
  /** By module, then by name. */
  private all = new Map<string, Map<string, string>>();
  private constructor(private db: Db, private vault: Vault) {}

  static async open(db: Db, vault: Vault) {
    const secrets = new Secrets(db, vault);
    const { rows } = await db.query<{ module_id: string; name: string; secret: string }>("SELECT module_id, name, secret FROM module_secrets ORDER BY name");
    for (const r of rows) secrets.of(r.module_id).set(r.name, r.secret);
    return secrets;
  }

  private of(module: string) {
    if (!this.all.has(module)) this.all.set(module, new Map());
    return this.all.get(module)!;
  }
  /** Moved to another module or name, it won't open. A module's id can't have a slash. */
  private owner = (module: string, name: string) => `${module}/${name}`;

  list = (module: string) => [...this.of(module).keys()];

  get(module: string, name: string): string | undefined {
    const locked = this.of(module).get(name);
    return locked === undefined ? undefined : this.vault.open(locked, this.owner(module, name));
  }

  async put(module: string, name: string, text: string) {
    // Never repeats what it was given: it could end up in a log.
    if (typeof name !== "string" || !name || name.length > 200) throw new Error("a secret needs a name of at most 200 characters");
    if (typeof text !== "string" || !text) throw new Error("a secret has to be text");
    if (text.length > LONGEST) throw new Problem(`That's too long. It can have ${LONGEST} characters.`);
    const mine = this.of(module);
    if (!mine.has(name) && mine.size >= MOST) throw new Problem(`There can be at most ${MOST} of these.`);
    const secret = this.vault.lock(text, this.owner(module, name));
    await this.db.query(
      "INSERT INTO module_secrets (module_id, name, secret) VALUES ($1, $2, $3) ON CONFLICT (module_id, name) DO UPDATE SET secret = excluded.secret",
      [module, name, secret],
    );
    mine.set(name, secret);
  }

  async delete(module: string, name: string) {
    await this.db.query("DELETE FROM module_secrets WHERE module_id = $1 AND name = $2", [module, name]);
    this.of(module).delete(name);
  }

  /** The database forgets by itself when a module is removed. */
  forget = (module: string) => void this.all.delete(module);
}
