import { isDeepStrictEqual } from "node:util";
import type { SharedRow, StreamEvent } from "../contract.ts";
import type { Db } from "./db.ts";
import { Problem, messageOf } from "./errors.ts";

type Handler = (event: StreamEvent<any>) => unknown;
interface Listener {
  handlers: Map<string, Handler[]>;
  /** Deliveries to one module run one after another. */
  pump: Promise<void>;
  stopped: boolean;
}

const KEEP = "7 days";
const SWEEP_EVERY_MS = 60 * 60_000;

const same = (a: unknown, b: unknown) => isDeepStrictEqual(a, b);
/** Turns a value into exactly what the database will hand back, or says why it can't be saved. */
export function plain(value: unknown): unknown {
  const text = JSON.stringify(value);
  if (text === undefined) throw new Error("only plain data (JSON) can be saved or emitted");
  return JSON.parse(text);
}

/**
 * Shared state and the event stream. They live together because every change to shared state is also an event, and the
 * two are saved in one statement so one can't happen without the other.
 */
export class Stream {
  private rows = new Map<string, Map<string, SharedRow>>();
  private listeners = new Map<string, Listener>();
  /** Writes go one at a time, so events become visible in `seq` order and no listener can skip one. */
  private writing: Promise<unknown> = Promise.resolve();
  private lastSweep = 0;

  private constructor(private db: Db, private onHandlerError: (module: string, message: string) => void) {}

  static async open(db: Db, onHandlerError: (module: string, message: string) => void = () => {}) {
    const s = new Stream(db, onHandlerError);
    const saved = await db.query<{ type: string; id: string; by_module: string; at: Date; data: unknown }>("SELECT * FROM shared_state");
    for (const r of saved.rows) s.ofType(r.type).set(r.id, { type: r.type, id: r.id, by: r.by_module, at: new Date(r.at).toISOString(), data: r.data });
    await s.sweep();
    return s;
  }

  private ofType(type: string) {
    let rows = this.rows.get(type);
    if (!rows) this.rows.set(type, (rows = new Map()));
    return rows;
  }

  private inOrder<T>(run: () => Promise<T>): Promise<T> {
    const next = this.writing.then(run, run);
    this.writing = next.catch(() => {});
    return next;
  }

  // Shared state

  get(type: string, id: string) {
    return structuredClone(this.ofType(type).get(id));
  }

  list(type: string) {
    return structuredClone([...this.ofType(type).values()]);
  }

  put(module: string, type: string, givenId: string, value: unknown): Promise<SharedRow> {
    const data = plain(value);
    return this.inOrder(async () => {
      const rows = this.ofType(type);
      // A row's id starts with the module that created it. "abc" means this module's own "abc"; another module's id
      // is only good for changing a row that exists.
      const id = givenId.includes(":") ? givenId : `${module}:${givenId}`;
      const before = rows.get(id);
      if (!before && !id.startsWith(`${module}:`)) throw new Error(`there is no ${type} "${id}" to change`);
      if (before && same(before.data, data)) return structuredClone(before); // nothing changed: no write, no event
      const saved = await this.db.query<{ at: Date }>(
        `WITH put AS (
           INSERT INTO shared_state (type, id, by_module, data) VALUES ($1, $2, $3, $4::jsonb)
           ON CONFLICT (type, id) DO UPDATE SET by_module = excluded.by_module, data = excluded.data, at = now()
         )
         INSERT INTO events (type, from_module, data) VALUES ($5, $6, $7::jsonb) RETURNING at`,
        [type, id, module, JSON.stringify(data), `${type}.set`, module, JSON.stringify({ id, data })],
      );
      const row: SharedRow = { type, id, by: module, at: new Date(saved.rows[0].at).toISOString(), data };
      rows.set(id, row);
      this.wake(`${type}.set`, module);
      return structuredClone(row);
    });
  }

  delete(module: string, type: string, givenId: string): Promise<void> {
    return this.inOrder(async () => {
      const id = givenId.includes(":") ? givenId : `${module}:${givenId}`;
      if (!this.ofType(type).has(id)) return;
      await this.db.query(
        `WITH gone AS (DELETE FROM shared_state WHERE type = $1 AND id = $2)
         INSERT INTO events (type, from_module, data) VALUES ($3, $4, $5::jsonb)`,
        [type, id, `${type}.removed`, module, JSON.stringify({ id })],
      );
      this.ofType(type).delete(id);
      this.wake(`${type}.removed`, module);
    });
  }

  // Events

  emit(module: string, type: string, value: unknown): Promise<void> {
    const data = plain(value ?? null);
    return this.inOrder(async () => {
      await this.db.query("INSERT INTO events (type, from_module, data) VALUES ($1, $2, $3::jsonb)", [type, module, JSON.stringify(data)]);
      this.wake(type, module);
    });
  }

  /** Starts delivering to a module, beginning with whatever it missed while it was stopped. */
  listen(module: string, handlers: Map<string, Handler[]>) {
    this.listeners.set(module, { handlers, pump: Promise.resolve(), stopped: false });
    if (handlers.size) this.deliver(module);
  }

  unlisten(module: string) {
    const l = this.listeners.get(module);
    if (l) l.stopped = true;
    this.listeners.delete(module);
  }

  /** Resolves once everything sent so far has been handled. */
  async settled() {
    await this.writing;
    await Promise.all([...this.listeners.values()].map((l) => l.pump));
  }

  async sweep() {
    this.lastSweep = Date.now();
    await this.db.query(`DELETE FROM events WHERE at < now() - interval '${KEEP}'`);
  }

  private wake(type: string, from: string) {
    if (Date.now() - this.lastSweep > SWEEP_EVERY_MS) this.sweep().catch((e) => console.error("clearing old events:", messageOf(e)));
    for (const [module, l] of this.listeners) if (module !== from && l.handlers.has(type)) this.deliver(module);
  }

  private deliver(module: string) {
    const l = this.listeners.get(module)!;
    l.pump = l.pump.then(async () => {
      if (l.stopped) return;
      const { rows } = await this.db.query<{ seq: string; type: string; from_module: string; at: Date; data: unknown }>(
        `SELECT e.* FROM events e JOIN modules m ON m.id = $1
          WHERE e.seq > m.cursor AND e.from_module <> $1 AND e.type = ANY($2::text[]) AND e.at > now() - interval '${KEEP}'
          ORDER BY e.seq`,
        [module, [...l.handlers.keys()]],
      );
      for (const r of rows) {
        for (const handler of l.handlers.get(r.type) ?? []) {
          if (l.stopped) return;
          try {
            await handler({ type: r.type, from: r.from_module, at: new Date(r.at).toISOString(), data: structuredClone(r.data) });
          } catch (e) {
            // Skipped, not retried: one bad event must not hold up every later one.
            this.onHandlerError(module, `handling ${r.type}: ${messageOf(e)}`);
          }
        }
        await this.db.query("UPDATE modules SET cursor = $2 WHERE id = $1", [module, r.seq]);
      }
    }).catch((e) => this.onHandlerError(module, `reading events: ${messageOf(e)}`));
  }
}

/** Shared types every module may use (SPEC.md section 5). Checks what's written so readers can rely on it. */
const isTime = (v: unknown) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/.test(v);
export const SHARED_TYPES: Record<string, (data: any) => string | null> = {
  "calendar.entry": (d) => {
    if (typeof d?.title !== "string" || !d.title.trim()) return "title is required";
    if (!isTime(d.start)) return 'start must look like "2027-01-12T10:00" or "2027-01-12"';
    if (d.end !== undefined && !isTime(d.end)) return 'end must look like "2027-01-12T10:30" or "2027-01-12"';
    if (d.allDay !== undefined && typeof d.allDay !== "boolean") return "allDay must be true or false";
    return null;
  },
};

/** A module may only write shared types from the spec, or its own ("<its id>.something"). */
export const mayName = (module: string, type: string) => Object.hasOwn(SHARED_TYPES, type) || type.startsWith(`${module}.`);

export function checkShape(type: string, data: unknown) {
  const wrong = Object.hasOwn(SHARED_TYPES, type) ? SHARED_TYPES[type](data) : null;
  if (wrong) throw new Problem(`${type}: ${wrong}`);
}
