import { randomUUID } from "node:crypto";
import { EVERY, type Sender } from "../contract.ts";
import { SENDS, bearer, hashOf, makeKey } from "./access.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";

const MOST = 20; // for one module
const PER_HOUR = 60;
const AT_ONCE = 4;
const HOUR = 60 * 60_000;

type Row = Sender & { module: string; address: string; hash: string };

/**
 * Things outside the frame, like a phone, that may send to one address of one module. A key only sends: it can't read
 * anything, or reach anything else. Like an assistant's, only a hash of it is kept.
 */
export class Senders {
  private all = new Map<string, Row>();
  private lately = new Map<string, number[]>();
  private busy = new Map<string, number>();
  private constructor(private db: Db) {}

  static async open(db: Db) {
    const s = new Senders(db);
    const { rows } = await db.query<any>("SELECT * FROM senders ORDER BY created_at");
    for (const r of rows) s.all.set(r.id, { id: r.id, module: r.module_id, address: r.address, name: r.name, note: r.note, every: r.every, hash: r.hash, ending: r.ending, person: r.person_id, used: r.used_at && new Date(r.used_at).toISOString() });
    return s;
  }

  list(module: string, address: string): Sender[] {
    return [...this.all.values()].filter((s) => s.module === module && s.address === address).map(({ hash, module: _, address: __, ...s }) => s);
  }

  private read({ name, note = "", every = 0 }: Record<string, unknown>) {
    if (typeof name !== "string" || !name.trim()) throw new Problem("Give it a name.");
    if (name.trim().length > 60) throw new Problem("Keep the name to 60 characters.");
    if (typeof note !== "string" || note.length > 2000) throw new Problem("Keep the note to 2000 characters.");
    if (!EVERY.includes(every as number)) throw new Problem("Choose how often it may send.");
    return { name: name.trim(), note: note.trim(), every: every as number };
  }

  /** The key itself is only ever in this answer. */
  async make(module: string, address: string, person: string, want: Record<string, unknown>): Promise<{ id: string; key: string }> {
    const asked = this.read(want);
    if ([...this.all.values()].filter((s) => s.module === module).length >= MOST) throw new Problem(`There's room for ${MOST}. Remove one you don't use.`, 409);
    const [id, key] = [randomUUID(), makeKey(SENDS)];
    const row: Row = { id, module, address, ...asked, hash: hashOf(key), ending: key.slice(-4), person, used: null };
    this.all.set(id, row); // counted before it's saved, so many at once can't go over
    try {
      await this.db.query("INSERT INTO senders (id, module_id, address, name, note, every, hash, ending, person_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)", [id, module, address, row.name, row.note, row.every, row.hash, row.ending, person]);
    } catch (e) {
      this.all.delete(id);
      throw e;
    }
    return { id, key };
  }

  private find(module: string, id: string) {
    const s = this.all.get(id);
    if (s?.module !== module) throw new Problem("That one isn't there any more.", 404);
    return s;
  }

  async change(module: string, id: string, want: Record<string, unknown>) {
    const s = this.find(module, id), next = this.read(want);
    await this.db.query("UPDATE senders SET name = $2, note = $3, every = $4 WHERE id = $1", [id, next.name, next.note, next.every]);
    Object.assign(s, next);
  }

  async remove(module: string, id: string) {
    this.find(module, id);
    this.drop(id); // stops working right away, whatever the database does
    await this.db.query("DELETE FROM senders WHERE id = $1", [id]);
  }

  private drop(id: string) {
    for (const map of [this.all, this.lately, this.busy]) map.delete(id);
  }

  /** The module is gone. The database has already dropped its rows. */
  forget(module: string) {
    for (const s of [...this.all.values()]) if (s.module === module) this.drop(s.id);
  }

  /** Whose key this is, when it's for this address. */
  open(header: string | undefined, module: string, address: string): Sender | null {
    const given = bearer(header);
    if (!given?.startsWith(SENDS)) return null;
    const hash = hashOf(given);
    for (const s of this.all.values()) if (s.hash === hash) return s.module === module && s.address === address ? s : null;
    return null;
  }

  /**
   * Lets one thing in, or says when the next one can come. Gives what to call when it's done: something that failed
   * doesn't count towards "every", so it can be sent again.
   */
  enter(id: string, zone: string): { skip: string } | { done(ok: boolean): void } {
    const s = this.all.get(id)!, now = Date.now();
    const lately = (this.lately.get(id) ?? []).filter((t) => now - t < Math.max(HOUR, s.every * 60_000));
    const last = lately.at(-1);
    if (s.every && last !== undefined && now - last < s.every * 60_000) {
      const clock = (t: number) => new Date(t).toLocaleTimeString("en", { hour: "numeric", minute: "2-digit", timeZone: zone });
      return { skip: `Skipped. The last one was at ${clock(last)}, and the next can come at ${clock(last + s.every * 60_000)}.` };
    }
    if (lately.filter((t) => now - t < HOUR).length >= PER_HOUR) throw new Problem(`That's more than ${PER_HOUR} in an hour. Try again later.`, 429);
    if ((this.busy.get(id) ?? 0) >= AT_ONCE) throw new Problem("It's still busy with the ones before this. Try again in a minute.", 429);
    this.busy.set(id, (this.busy.get(id) ?? 0) + 1);
    this.lately.set(id, [...lately, now]);
    if (!s.used || now - Date.parse(s.used) > 6 * HOUR) {
      s.used = new Date(now).toISOString();
      this.db.query("UPDATE senders SET used_at = now() WHERE id = $1", [id]).catch((e) => console.error("saving when a sender was used:", e.message));
    }
    return {
      done: (ok) => {
        if (!this.all.has(id)) return;
        this.busy.set(id, Math.max(0, (this.busy.get(id) ?? 1) - 1));
        if (!ok && s.every) this.lately.set(id, (this.lately.get(id) ?? []).filter((t) => t !== now));
      },
    };
  }
}
