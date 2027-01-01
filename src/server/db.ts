import { mkdirSync } from "node:fs";

/** The little bit of a database client the rails need. node-postgres and PGlite both fit it. */
export interface Db {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
  close(): Promise<void>;
}

/** Only ever add to the end: each entry runs once per database, all or nothing. */
const MIGRATIONS = [
  `CREATE TABLE people (
     id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
     name text NOT NULL,
     color text NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   -- A person who can sign in. People without a row here are in the family without a login.
   CREATE TABLE accounts (
     person_id uuid PRIMARY KEY REFERENCES people ON DELETE CASCADE,
     email text NOT NULL UNIQUE,
     password text NOT NULL
   );
   CREATE TABLE sessions (
     token_hash text PRIMARY KEY,
     person_id uuid NOT NULL REFERENCES people ON DELETE CASCADE,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE settings (key text PRIMARY KEY, value jsonb NOT NULL);
   CREATE TABLE modules (
     id text PRIMARY KEY,
     link text NOT NULL,
     hash text NOT NULL,
     manifest jsonb NOT NULL,
     -- The last event this module has handled.
     cursor bigint NOT NULL DEFAULT 0,
     installed_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE module_files (
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     name text NOT NULL,
     body text NOT NULL,
     PRIMARY KEY (module_id, name)
   );
   CREATE TABLE module_store (
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     key text NOT NULL,
     value jsonb NOT NULL,
     PRIMARY KEY (module_id, key)
   );
   -- The family's, not the modules': no reference to modules, so rows outlive an uninstall.
   CREATE TABLE shared_state (
     type text NOT NULL,
     id text NOT NULL,
     by_module text NOT NULL,
     at timestamptz NOT NULL DEFAULT now(),
     data jsonb NOT NULL,
     PRIMARY KEY (type, id)
   );
   CREATE TABLE events (
     seq bigserial PRIMARY KEY,
     type text NOT NULL,
     from_module text NOT NULL,
     at timestamptz NOT NULL DEFAULT now(),
     data jsonb NOT NULL
   );
   CREATE INDEX events_at ON events (at);`,
  // The GitHub commit a module was installed from.
  "ALTER TABLE modules ADD COLUMN commit_sha text;",
  // And the version tag it had then, if any.
  "ALTER TABLE modules ADD COLUMN tag text;",
  // What an update replaced, to go back to: its link's commit and tag, hash, manifest and files.
  "ALTER TABLE modules ADD COLUMN previous jsonb;",
  // Themes from links. The ones that come with the frame are read from its own folder.
  `CREATE TABLE themes (
     id text PRIMARY KEY,
     link text NOT NULL,
     commit_sha text,
     tag text,
     hash text NOT NULL,
     theme jsonb NOT NULL,
     installed_at timestamptz NOT NULL DEFAULT now()
   );
   -- Pictures and fonts, as base64.
   CREATE TABLE theme_files (
     theme_id text NOT NULL REFERENCES themes ON DELETE CASCADE,
     name text NOT NULL,
     body text NOT NULL,
     PRIMARY KEY (theme_id, name)
   );`,
  // Keys, locked with a secret that isn't in here (vault.ts), and what each module may use them for.
  `CREATE TABLE keys (
     id uuid PRIMARY KEY,
     name text NOT NULL,
     service text NOT NULL,
     secret text NOT NULL,
     ending text NOT NULL,
     model text,
     workspace text,
     created_at timestamptz NOT NULL DEFAULT now()
   );
   CREATE TABLE module_keys (
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     need text NOT NULL,
     key_id uuid NOT NULL REFERENCES keys ON DELETE CASCADE,
     model text,
     PRIMARY KEY (module_id, need)
   );
   CREATE TABLE ai_use (
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     month text NOT NULL,
     asked int NOT NULL,
     tokens_in bigint NOT NULL,
     tokens_out bigint NOT NULL,
     PRIMARY KEY (module_id, month)
   );`,
  // Programs outside the frame that may talk to a module. Only a hash: the secret itself is shown once.
  `CREATE TABLE module_helpers (
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     helper text NOT NULL,
     secret_hash text NOT NULL,
     PRIMARY KEY (module_id, helper)
   );`,
  // What people gave a module that opens something else, locked like keys are.
  `CREATE TABLE module_secrets (
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     name text NOT NULL,
     secret text NOT NULL,
     PRIMARY KEY (module_id, name)
   );`,
  // Keys for assistants. Only a hash, like a session. "without" lists modules, and may name ones that are gone.
  `CREATE TABLE access_keys (
     id uuid PRIMARY KEY,
     name text NOT NULL,
     hash text NOT NULL UNIQUE,
     ending text NOT NULL,
     person_id uuid NOT NULL REFERENCES people ON DELETE CASCADE,
     can text NOT NULL,
     without jsonb NOT NULL,
     created_at timestamptz NOT NULL DEFAULT now(),
     used_at timestamptz
   );`,
  // Private actions a key may do. None, for the keys that are there already.
  "ALTER TABLE access_keys ADD COLUMN also jsonb NOT NULL DEFAULT '[]';",
  // What a module may do with the others: like a key for an assistant. Null until someone has chosen.
  "ALTER TABLE modules ADD COLUMN may jsonb;",
  // Things outside that may send to one of a module's addresses. Only a hash of their key.
  `CREATE TABLE senders (
     id uuid PRIMARY KEY,
     module_id text NOT NULL REFERENCES modules ON DELETE CASCADE,
     address text NOT NULL,
     name text NOT NULL,
     note text NOT NULL,
     every int NOT NULL,
     hash text NOT NULL UNIQUE,
     ending text NOT NULL,
     person_id uuid NOT NULL REFERENCES people ON DELETE CASCADE,
     created_at timestamptz NOT NULL DEFAULT now(),
     used_at timestamptz
   );`,
  // Seasons and holidays from a link: at most one collection. It's replaced as a whole, so it's never half updated.
  `CREATE TABLE seasons (
     id int PRIMARY KEY CHECK (id = 1),
     link text NOT NULL,
     commit_sha text,
     tag text,
     hash text NOT NULL,
     collection jsonb NOT NULL,
     -- By the folder's name.
     themes jsonb NOT NULL,
     -- As base64, by where they are in the collection.
     files jsonb NOT NULL
   );`,
  // Phones that come in with a link instead of a login: whose they are, the modules they see, and their own home page if they have one.
  `CREATE TABLE phones (
     id text PRIMARY KEY,
     name text NOT NULL,
     person_id uuid NOT NULL REFERENCES people ON DELETE CASCADE,
     hash text NOT NULL UNIQUE,
     pages jsonb NOT NULL,
     home jsonb,
     used_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Screens besides the wall: how they look, the modules they show, and a hash of their link if they have one.
  `CREATE TABLE screens (
     id text PRIMARY KEY,
     name text NOT NULL,
     pages jsonb NOT NULL,
     looks jsonb NOT NULL,
     hash text UNIQUE,
     used_at timestamptz,
     created_at timestamptz NOT NULL DEFAULT now()
   );`,
  // Whether modules can be set up on something that came in with a link.
  "ALTER TABLE screens ADD COLUMN setup boolean NOT NULL DEFAULT false; ALTER TABLE phones ADD COLUMN setup boolean NOT NULL DEFAULT false;",
];

/**
 * Any Postgres when `url` is set. Otherwise PGlite, an embedded Postgres: kept in `dir`, or in memory without one.
 */
export async function openDb({ url, dir }: { url?: string; dir?: string } = {}): Promise<Db> {
  let db: Db;
  let script: (sql: string) => Promise<unknown>;
  if (url) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 20_000 });
    // A sleeping cloud database drops idle connections; the pool opens new ones.
    pool.on("error", (e) => console.error("database connection:", e.message));
    db = { query: (sql, params) => pool.query(sql, params) as never, close: () => pool.end() };
    // Without parameters, one query may hold several statements, and Postgres runs them as one transaction.
    script = (sql) => pool.query(sql);
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    if (dir) mkdirSync(dir, { recursive: true });
    const lite = await PGlite.create(dir);
    db = { query: (sql, params) => lite.query(sql, params) as never, close: () => lite.close() };
    script = (sql) => lite.transaction((tx) => tx.exec(sql));
  }
  await db.query("CREATE TABLE IF NOT EXISTS migrations (n int PRIMARY KEY)");
  const done = new Set((await db.query<{ n: number }>("SELECT n FROM migrations")).rows.map((r) => r.n));
  for (const [n, sql] of MIGRATIONS.entries()) {
    if (!done.has(n)) await script(`${sql}\nINSERT INTO migrations (n) VALUES (${n});`);
  }
  return db;
}
