import { createHash, randomInt, randomUUID } from "node:crypto";
import type { AccessKey, ActionDef, Allowed } from "../contract.ts";
import { toolName } from "./actions.ts";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";

const PREFIX = "ff_";
/** Something that sends to a module, from senders.ts. Easy to tell from an assistant's when someone finds one. */
export const SENDS = "ff_send_";
const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
const LENGTH = 40; // 238 bits
const MOST = 30;
const PER_MINUTE = 120;
const DAY = 24 * 60 * 60_000;

export const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");
export const makeKey = (prefix = PREFIX) => prefix + Array.from({ length: LENGTH }, () => LETTERS[randomInt(LETTERS.length)]).join("");

export const bearer = (header: string | undefined) => /^Bearer +(\S+)$/i.exec(header ?? "")?.[1];

export function readAllowed(want: Record<string, unknown>): Allowed {
  const { can, without = [], also = [] } = want;
  if (can !== "look" && can !== "change") throw new Problem("Choose what it may do.");
  if (!Array.isArray(without) || without.length > 200 || !without.every((m) => typeof m === "string" && m.length <= 60)) throw new Problem("Choose which modules it may use.");
  if (!Array.isArray(also) || also.length > 200 || !also.every((a) => typeof a === "string" && a.length <= 100)) throw new Problem("Choose which private things it may do.");
  return { can, without: [...new Set(without as string[])], also: [...new Set(also as string[])] };
}

export const mayDo = (key: Allowed, module: string, { id, kind, private: own }: ActionDef) =>
  (kind === "look" || key.can === "change") && !key.without.includes(module) && (!own || key.also.includes(toolName(module, id)));

/**
 * Keys that open the frame to an assistant, and nothing else: not Settings, not the screens. Only a hash is kept, so a
 * key can be seen once. They're all in memory, so asking something doesn't touch the database.
 */
export class Access {
  private keys = new Map<string, AccessKey & { hash: string }>();
  private asked = new Map<string, number[]>();
  private constructor(private db: Db) {}

  static async open(db: Db) {
    const all = new Access(db);
    const { rows } = await db.query<any>("SELECT * FROM access_keys ORDER BY created_at");
    for (const r of rows) all.keys.set(r.id, { id: r.id, name: r.name, hash: r.hash, ending: r.ending, person: r.person_id, can: r.can, without: r.without, also: r.also, used: r.used_at && new Date(r.used_at).toISOString() });
    return all;
  }

  list(): AccessKey[] {
    return [...this.keys.values()].map(({ hash, ...k }) => ({ ...k, without: [...k.without], also: [...k.also] }));
  }

  private name(name: unknown) {
    if (typeof name !== "string" || !name.trim()) throw new Problem("Give it a name.");
    if (name.trim().length > 60) throw new Problem("Keep the name to 60 characters.");
    return name.trim();
  }

  /** The key itself is only ever in this answer. */
  async make(person: string, want: Record<string, unknown>): Promise<{ id: string; key: string }> {
    const [name, { can, without, also }] = [this.name(want.name), readAllowed(want)];
    if (this.keys.size >= MOST) throw new Problem(`There's room for ${MOST} assistants. Remove one you don't use.`, 409);
    const [id, key] = [randomUUID(), makeKey()];
    const row = { id, name, hash: hashOf(key), ending: key.slice(-4), person, can, without, also, used: null };
    this.keys.set(id, row); // counted before it's saved, so many at once can't go over
    try {
      await this.db.query("INSERT INTO access_keys (id, name, hash, ending, person_id, can, without, also) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb)", [id, name, row.hash, row.ending, person, can, JSON.stringify(without), JSON.stringify(also)]);
    } catch (e) {
      this.keys.delete(id);
      throw e;
    }
    return { id, key };
  }

  private find(id: string) {
    const key = this.keys.get(id);
    if (!key) throw new Problem("That one isn't there any more.", 404);
    return key;
  }

  async change(id: string, want: Record<string, unknown>) {
    const key = this.find(id);
    const next = { name: this.name(want.name), ...readAllowed(want) };
    await this.db.query("UPDATE access_keys SET name = $2, can = $3, without = $4::jsonb, also = $5::jsonb WHERE id = $1", [id, next.name, next.can, JSON.stringify(next.without), JSON.stringify(next.also)]);
    Object.assign(key, next);
  }

  async remove(id: string) {
    this.find(id);
    this.keys.delete(id); // stops working right away, whatever the database does
    this.asked.delete(id);
    await this.db.query("DELETE FROM access_keys WHERE id = $1", [id]);
  }

  /** Whose key this is, from an "Authorization: Bearer …" header. */
  open(header: string | undefined): AccessKey | null {
    const given = bearer(header);
    if (!given?.startsWith(PREFIX)) return null;
    const hash = hashOf(given); // comparing hashes tells nothing about the key, however long it takes
    for (const key of this.keys.values()) if (key.hash === hash) return key;
    return null;
  }

  /** Counts a question. An assistant that got stuck in a loop shouldn't take the wall with it. */
  count(id: string) {
    const key = this.find(id), now = Date.now();
    const lately = (this.asked.get(id) ?? []).filter((t) => now - t < 60_000);
    if (lately.length >= PER_MINUTE) throw new Problem(`That's more than ${PER_MINUTE} questions in a minute. Wait a bit.`, 429);
    this.asked.set(id, [...lately, now]);
    // To the day is enough for people, and a write for every question would use up a free database.
    if (!key.used || now - Date.parse(key.used) > DAY / 4) {
      key.used = new Date(now).toISOString();
      this.db.query("UPDATE access_keys SET used_at = now() WHERE id = $1", [id]).catch((e) => console.error("saving when a key was used:", e.message));
    }
  }
}
