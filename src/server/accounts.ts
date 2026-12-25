import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import type { Db } from "./db.ts";
import { Problem } from "./errors.ts";

export interface Person {
  id: string;
  name: string;
  color: string;
}

const MAX_WRONG = 10;
const WRONG_MS = 10 * 60_000;
const COLORS = ["#2f7d6b", "#b4552d", "#5b5fc7", "#a23b72", "#8a6d1a"];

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

/** People and sign-in. Sessions and people are kept in memory, so a screen's requests don't touch the database. */
export class Accounts {
  private people: Person[] = [];
  private sessions = new Map<string, string>();
  private signingUp = false;
  /** Recent wrong passwords by email, so nobody can guess forever. */
  private wrong = new Map<string, number[]>();

  private constructor(private db: Db, private accounts: number) {}

  static async open(db: Db) {
    const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM accounts");
    const a = new Accounts(db, count.rows[0].n);
    a.people = (await db.query<Person>("SELECT id, name, color FROM people ORDER BY created_at")).rows;
    for (const s of (await db.query<{ token_hash: string; person_id: string }>("SELECT token_hash, person_id FROM sessions")).rows)
      a.sessions.set(s.token_hash, s.person_id);
    return a;
  }

  /** Nobody has an account yet, so the next visitor may create the first one. */
  get isNew() {
    return this.accounts === 0;
  }

  list(): Person[] {
    return this.people.map((p) => ({ ...p }));
  }

  /** Creates the first account, once. Returns a session token. */
  async signUp(body: { name?: unknown; email?: unknown; password?: unknown }) {
    const name = field(body.name, "your name").trim();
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
      this.accounts++;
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
