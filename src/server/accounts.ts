import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Db } from "./db.ts";
import type { Member, Person } from "../contract.ts";
import { MAX_NAME, MAX_PEOPLE, PERSON_COLORS } from "../people.ts";
import { isTimeZone } from "../settings.ts";
import { Problem } from "./errors.ts";

const MAX_WRONG = 10;
const WRONG_MS = 10 * 60_000;
const COLORS: string[] = Object.values(PERSON_COLORS);

const derive = (password: string, salt: Buffer) =>
  new Promise<Buffer>((ok, fail) => scrypt(password, salt, 32, (e, key) => (e ? fail(e) : ok(key))));

async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return `scrypt:${salt.toString("hex")}:${(await derive(password, salt)).toString("hex")}`;
}

async function passwordMatches(password: string, saved: string) {
  const [, salt, want] = saved.split(":");
  return timingSafeEqual(await derive(password, Buffer.from(salt, "hex")), Buffer.from(want, "hex"));
}

const tokenHash = (token: string) => createHash("sha256").update(token).digest("hex");
const field = (v: unknown, what: string) => {
  if (typeof v !== "string" || !v.trim()) throw new Problem(`Enter ${what}.`);
  return v;
};

/** The family, their time zone, and sign-in. Sessions and people are kept in memory, so a screen's requests don't touch the database. */
export class Accounts {
  private people: Person[] = [];
  private sessions = new Map<string, string>();
  private signingUp = false;
  /** Recent wrong passwords by email, so nobody can guess forever. */
  private wrong = new Map<string, number[]>();

  /** `accounts` has the ids of the people who can sign in. */
  private constructor(private db: Db, private accounts: Set<string>, private zone: string | null) {}

  static async open(db: Db) {
    const accounts = await db.query<{ person_id: string }>("SELECT person_id FROM accounts");
    const zone = await db.query<{ value: string }>("SELECT value FROM settings WHERE key = 'timezone'");
    const a = new Accounts(db, new Set(accounts.rows.map((r) => r.person_id)), zone.rows[0]?.value ?? null);
    a.people = (await db.query<Person>("SELECT id, name, color FROM people ORDER BY created_at")).rows;
    for (const s of (await db.query<{ token_hash: string; person_id: string }>("SELECT token_hash, person_id FROM sessions")).rows)
      a.sessions.set(s.token_hash, s.person_id);
    return a;
  }

  /** Nobody has an account yet, so the next visitor may create the first one. */
  get isNew() {
    return this.accounts.size === 0;
  }

  list(): Person[] {
    return this.people.map((p) => ({ ...p }));
  }

  members(): Member[] {
    return this.people.map((p) => ({ ...p, signsIn: this.accounts.has(p.id) }));
  }

  /** Null until a screen has said where it is. */
  get timezone() {
    return this.zone;
  }

  async setTimezone(zone: unknown) {
    if (typeof zone !== "string" || !zone || zone.length > 60 || !isTimeZone(zone)) throw new Problem("Choose a time zone.");
    await this.db.query("INSERT INTO settings (key, value) VALUES ('timezone', $1::jsonb) ON CONFLICT (key) DO UPDATE SET value = excluded.value", [JSON.stringify(zone)]);
    this.zone = zone;
  }

  /** A name and colour that fit. Two people with one name couldn't be told apart on the wall. */
  private check(want: { name?: unknown; color?: unknown }, but?: string) {
    const name = field(want.name, "a name").trim();
    if (name.length > MAX_NAME) throw new Problem(`Keep the name to ${MAX_NAME} characters.`);
    if (this.people.some((p) => p.id !== but && p.name.toLowerCase() === name.toLowerCase())) throw new Problem(`There's already someone called ${name}.`, 409);
    if (!COLORS.includes(want.color as string)) throw new Problem("Pick one of the colours.");
    return { name, color: want.color as string };
  }

  private find(id: string) {
    const person = this.people.find((p) => p.id === id);
    if (!person) throw new Problem("They aren't in the family any more.", 404);
    return person;
  }

  async add(want: { name?: unknown; color?: unknown }): Promise<Person> {
    if (this.people.length >= MAX_PEOPLE) throw new Problem(`A family holds up to ${MAX_PEOPLE} people.`);
    const { name, color } = this.check(want);
    const { rows } = await this.db.query<{ id: string }>("INSERT INTO people (name, color) VALUES ($1, $2) RETURNING id", [name, color]);
    const person = { id: rows[0].id, name, color };
    this.people.push(person);
    return { ...person };
  }

  async change(id: string, want: { name?: unknown; color?: unknown }) {
    const person = this.find(id);
    const next = this.check(want, id);
    await this.db.query("UPDATE people SET name = $2, color = $3 WHERE id = $1", [id, next.name, next.color]);
    Object.assign(person, next);
  }

  /** Someone who can sign in stays, or a frame could end up with nobody who can. */
  async remove(id: string) {
    const person = this.find(id);
    if (this.accounts.has(id)) throw new Problem(`${person.name} can sign in, so they can't be removed.`, 409);
    await this.db.query("DELETE FROM people WHERE id = $1", [id]);
    this.people = this.people.filter((p) => p.id !== id);
  }

  /** Creates the first account, once. Returns a session token. */
  async signUp(body: { name?: unknown; email?: unknown; password?: unknown }) {
    const name = field(body.name, "your name").trim().slice(0, MAX_NAME);
    const email = field(body.email, "an email").trim().toLowerCase();
    const password = field(body.password, "a password");
    if (!this.isNew || this.signingUp) throw new Problem("This frame already has an account. Sign in instead.", 403);
    this.signingUp = true;
    try {
      const color = COLORS[this.people.length % COLORS.length];
      const { rows } = await this.db.query<{ person_id: string }>(
        `WITH p AS (INSERT INTO people (name, color) VALUES ($1, $2) RETURNING id)
         INSERT INTO accounts (person_id, email, password) SELECT id, $3, $4 FROM p RETURNING person_id`,
        [name, color, email, await hashPassword(password)],
      );
      this.accounts.add(rows[0].person_id);
      this.people.push({ id: rows[0].person_id, name, color });
      return await this.startSession(rows[0].person_id);
    } finally {
      this.signingUp = false;
    }
  }

  async signIn(body: { email?: unknown; password?: unknown }) {
    const email = field(body.email, "your email").trim().toLowerCase();
    const password = field(body.password, "your password");
    const now = Date.now();
    for (const [who, times] of this.wrong) if (now - times.at(-1)! > WRONG_MS) this.wrong.delete(who);
    const tries = (this.wrong.get(email) ?? []).filter((t) => now - t < WRONG_MS);
    if (tries.length >= MAX_WRONG) throw new Problem("Too many wrong passwords. Try again in 10 minutes.", 429);
    this.wrong.set(email, [...tries, now]); // counted first, so many at once can't slip through
    const { rows } = await this.db.query<{ person_id: string; password: string }>(
      "SELECT person_id, password FROM accounts WHERE email = $1",
      [email],
    );
    if (!rows.length || !(await passwordMatches(password, rows[0].password)))
      throw new Problem("That email and password don't match.", 401);
    this.wrong.delete(email);
    return this.startSession(rows[0].person_id);
  }

  personFor(token: string | undefined): Person | undefined {
    const id = token && this.sessions.get(tokenHash(token));
    return id ? this.people.find((p) => p.id === id) : undefined;
  }

  async signOut(token: string) {
    this.sessions.delete(tokenHash(token));
    await this.db.query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash(token)]);
  }

  private async startSession(personId: string) {
    const token = randomBytes(32).toString("base64url");
    await this.db.query("INSERT INTO sessions (token_hash, person_id) VALUES ($1, $2)", [tokenHash(token), personId]);
    this.sessions.set(tokenHash(token), personId);
    return token;
  }
}
