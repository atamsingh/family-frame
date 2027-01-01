import { randomUUID } from "node:crypto";
import type { InstalledModule, LinkedPhone, PhoneLayout } from "../contract.ts";
import { hashOf, makeKey } from "./access.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";

const PREFIX = "ff_phone_";
const MOST = 30;
const DAY = 24 * 60 * 60_000;

type Row = LinkedPhone & { hash: string };

/**
 * Links that let someone's phone in without a login, to the pages that were chosen for it and nothing else. The secret is in the
 * link, and only its hash is kept, so a link can be seen once. It works until it's replaced or removed, also on a second device:
 * an iPhone starts an app from its home screen without the browser's cookies, so it has to be able to come in again.
 */
export class Phones {
  private phones = new Map<string, Row>();
  private constructor(private db: Db) {}

  static async open(db: Db) {
    const all = new Phones(db);
    const { rows } = await db.query<any>("SELECT * FROM phones ORDER BY created_at");
    for (const r of rows) all.phones.set(r.id, { id: r.id, name: r.name, person: r.person_id, pages: r.pages, setup: r.setup, home: r.home, hash: r.hash, used: r.used_at && new Date(r.used_at).toISOString() });
    return all;
  }

  list(): LinkedPhone[] {
    return [...this.phones.values()].map(({ hash, ...p }) => structuredClone(p));
  }

  private read(want: Record<string, unknown>, people: { id: string }[]) {
    const { name, person, pages, setup = false } = want;
    if (typeof name !== "string" || !name.trim()) throw new Problem("Give it a name.");
    if (name.trim().length > 60) throw new Problem("Keep the name to 60 characters.");
    if (!people.some((p) => p.id === person)) throw new Problem("Choose whose phone it is.");
    if (!Array.isArray(pages) || pages.length > 200 || !pages.every((m) => typeof m === "string" && m.length <= 60)) throw new Problem("Choose which pages it shows.");
    if (typeof setup !== "boolean") throw new Problem("Choose whether modules can be set up on it.");
    return { name: name.trim(), person: person as string, setup, pages: [...new Set(pages as string[])] };
  }

  /** The key itself is only ever in this answer. */
  async make(want: Record<string, unknown>, people: { id: string }[]): Promise<{ id: string; key: string }> {
    const read = this.read(want, people);
    if (this.phones.size >= MOST) throw new Problem(`There's room for ${MOST} phones. Remove one that isn't used.`, 409);
    const [id, key] = [randomUUID(), makeKey(PREFIX)];
    const row: Row = { id, ...read, home: null, used: null, hash: hashOf(key) };
    this.phones.set(id, row); // counted before it's saved, so many at once can't go over
    try {
      await this.db.query("INSERT INTO phones (id, name, person_id, hash, pages, setup) VALUES ($1, $2, $3, $4, $5::jsonb, $6)", [id, row.name, row.person, row.hash, JSON.stringify(row.pages), row.setup]);
    } catch (e) {
      this.phones.delete(id);
      throw e;
    }
    return { id, key };
  }

  find(id: string): LinkedPhone {
    const phone = this.phones.get(id);
    if (!phone) throw new Problem("That phone isn't there any more.", 404);
    return phone;
  }

  async change(id: string, want: Record<string, unknown>, people: { id: string }[]) {
    const phone = this.find(id), next = this.read({ setup: phone.setup, ...want }, people);
    await this.db.query("UPDATE phones SET name = $2, person_id = $3, pages = $4::jsonb, setup = $5 WHERE id = $1", [id, next.name, next.person, JSON.stringify(next.pages), next.setup]);
    Object.assign(phone, next);
  }

  /** Another link for the same phone. The one before stops working. */
  async renew(id: string) {
    const phone = this.find(id) as Row, key = makeKey(PREFIX), hash = hashOf(key);
    await this.db.query("UPDATE phones SET hash = $2 WHERE id = $1", [id, hash]);
    phone.hash = hash;
    return { key };
  }

  async arrange(id: string, home: PhoneLayout | null) {
    const phone = this.find(id);
    await this.db.query("UPDATE phones SET home = $2::jsonb WHERE id = $1", [id, home && JSON.stringify(home)]);
    phone.home = home;
  }

  /** After a module changed: its tiles get a size it still has. */
  async refit(fit: (home: PhoneLayout) => PhoneLayout) {
    for (const { id, home } of this.phones.values()) {
      const next = home && fit(home);
      if (next && JSON.stringify(next) !== JSON.stringify(home)) await this.arrange(id, next);
    }
  }

  async remove(id: string) {
    this.find(id);
    this.phones.delete(id); // stops working right away, whatever the database does
    await this.db.query("DELETE FROM phones WHERE id = $1", [id]);
  }

  /** Someone left the family. The database lets go of theirs by itself. */
  leave(person: string) {
    for (const [id, p] of this.phones) if (p.person === person) this.phones.delete(id);
  }

  /** Whose link this is. */
  enter(key: unknown): LinkedPhone | null {
    if (typeof key !== "string" || !key.startsWith(PREFIX)) return null;
    const hash = hashOf(key); // comparing hashes tells nothing about the key, however long it takes
    for (const phone of this.phones.values()) if (phone.hash === hash) return phone;
    return null;
  }

  /** To the day is enough for people, and a write for every visit would use up a free database. */
  seen(id: string) {
    const phone = this.find(id), now = Date.now();
    if (phone.used && now - Date.parse(phone.used) <= DAY / 4) return;
    phone.used = new Date(now).toISOString();
    this.db.query("UPDATE phones SET used_at = now() WHERE id = $1", [id]).catch((e) => console.error("saving when a phone was used:", e.message));
  }
}

/** Only what a phone with a link needs to draw a module: nothing about keys, senders or where it came from. */
export const forPhone = (m: InstalledModule): InstalledModule =>
  ({ ...m, link: "", commit: null, tag: null, held: null, previous: null, needs: [], helpers: [], actions: [], may: null, addresses: [], usage: null });
