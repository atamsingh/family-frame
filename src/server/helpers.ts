import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Helper, Manifest, ModuleHelper } from "../contract.ts";
import type { Db } from "./db.ts";
import { Problem, messageOf } from "./errors.ts";

/** How long a helper's question "anything for me?" is kept open. Under a minute, or proxies in between give up. */
const WAIT = 50_000;
/** How long it may stay away between two of those before it counts as gone. */
const AWAY = 15_000;
const MOST = 256 * 1024; // characters in one message
const QUEUE = 100;

interface Waiting { resolve(answer: unknown): void; reject(e: Error): void; timer: NodeJS.Timeout }
/** One helper of one module. */
interface Line {
  hash: string | null;
  connected: boolean;
  /** Messages it hasn't picked up yet. */
  queue: { id: string; body: unknown }[];
  /** Its open question, if it's asking now. */
  open: ((r: { taken?: boolean }) => void) | null;
  away: NodeJS.Timeout | undefined;
  asked: Map<string, Waiting>;
  /** What the module does with what the helper says. */
  handler: ((body: any) => unknown) | null;
}

const hashOf = (secret: string) => createHash("sha256").update(secret).digest("hex");
const small = (body: unknown) => {
  const text = JSON.stringify(body ?? null);
  if (text.length > MOST) throw new Problem("That message is too big. A helper's messages can be 256 kB.");
  return JSON.parse(text);
};

/**
 * Programs outside the frame that belong to a module, like one at home that can reach the cameras. The frame can't reach
 * into a home, so the helper always calls the frame: it asks for messages, and the answer waits until there is one.
 * Each has a secret of its own that opens nothing but its own line.
 */
export class Helpers {
  private lines = new Map<string, Line>();
  private constructor(private db: Db, private changed: (module: string) => void, private times: { wait: number; away: number }) {}

  static async open(db: Db, changed: (module: string) => void, times = { wait: WAIT, away: AWAY }): Promise<Helpers> {
    const all = new Helpers(db, changed, times);
    const { rows } = await db.query<{ module_id: string; helper: string; secret_hash: string }>("SELECT module_id, helper, secret_hash FROM module_helpers");
    for (const r of rows) all.line(r.module_id, r.helper).hash = r.secret_hash;
    return all;
  }

  private line(module: string, helper: string): Line {
    const key = `${module}/${helper}`;
    let line = this.lines.get(key);
    if (!line) this.lines.set(key, (line = { hash: null, connected: false, queue: [], open: null, away: undefined, asked: new Map(), handler: null }));
    return line;
  }

  /** What people see on the module's page. */
  list(module: string, manifest: Manifest): ModuleHelper[] {
    return (manifest.helpers ?? []).map((h) => {
      const line = this.line(module, h.id);
      return { ...h, state: line.connected ? "connected" : line.hash ? "away" : "new" };
    });
  }

  /** A new secret. The one before stops working at once. */
  async make(module: string, helper: string): Promise<string> {
    const secret = randomBytes(32).toString("base64url");
    await this.db.query(
      `INSERT INTO module_helpers (module_id, helper, secret_hash) VALUES ($1, $2, $3)
       ON CONFLICT (module_id, helper) DO UPDATE SET secret_hash = excluded.secret_hash`,
      [module, helper, hashOf(secret)],
    );
    const line = this.line(module, helper);
    line.hash = hashOf(secret);
    this.hangUp(line);
    this.changed(module);
    return secret;
  }

  async remove(module: string, helper: string): Promise<void> {
    await this.db.query("DELETE FROM module_helpers WHERE module_id = $1 AND helper = $2", [module, helper]);
    const line = this.line(module, helper);
    line.hash = null;
    this.hangUp(line);
    this.changed(module);
  }

  /** After a module is removed. Its rows went with it. */
  forget(module: string) {
    for (const [key, line] of this.lines) {
      if (!key.startsWith(`${module}/`)) continue;
      this.hangUp(line);
      this.lines.delete(key);
    }
  }

  /** When a module stops: nobody is left to hear an answer, or what a helper says. */
  silence(module: string) {
    for (const [key, line] of this.lines) {
      if (!key.startsWith(`${module}/`)) continue;
      line.handler = null;
      line.queue = [];
      this.giveUp(line, "The module was stopped.");
    }
  }

  close() {
    for (const line of this.lines.values()) this.hangUp(line);
  }

  /** The module's side. */
  helper(module: string, id: string, name: string, alive: () => void): Helper {
    const line = this.line(module, id);
    return {
      get connected() {
        return line.connected;
      },
      ask: async (body, { seconds = 15 } = {}) => {
        alive();
        const message = { id: randomBytes(9).toString("base64url"), body: small(body) };
        if (!line.connected) throw new Error(line.hash ? `${name}'s helper isn't connected. Check that it's running.` : `Set up ${name}'s helper first, in Settings under Modules.`);
        if (line.queue.length >= QUEUE) throw new Error(`${name}'s helper is too busy.`);
        return new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            line.asked.delete(message.id);
            line.queue = line.queue.filter((m) => m !== message);
            reject(new Error(`${name}'s helper didn't answer.`));
          }, Math.min(Math.max(seconds, 1), 120) * 1000);
          line.asked.set(message.id, { resolve, reject, timer });
          line.queue.push(message);
          line.open?.({});
        });
      },
      on: (handler) => {
        alive();
        line.handler = handler;
      },
    };
  }

  /** The line this secret opens. The same answer for anything wrong, so nobody can find out what's there. */
  private enter(module: string, helper: string, authorization: string | undefined): Line {
    const line = this.lines.get(`${module}/${helper}`);
    const given = Buffer.from(hashOf(/^Bearer (.+)$/.exec(authorization ?? "")?.[1] ?? ""), "hex");
    if (!line?.hash || !timingSafeEqual(given, Buffer.from(line.hash, "hex"))) throw new Problem("This connection code doesn't work any more. Make a new one on the module's page in Settings.", 401);
    return line;
  }

  /** "Anything for me?" Answers as soon as there is, or with nothing after a while. */
  async next(module: string, helper: string, authorization: string | undefined, gone: AbortSignal): Promise<{ messages: { id: string; body: unknown }[] }> {
    const line = this.enter(module, helper, authorization);
    // Only one at a time, and the newest wins: after a lost connection, the old question may still seem open.
    line.open?.({ taken: true });
    clearTimeout(line.away);
    this.setConnected(module, line, true);
    let taken = false;
    if (!line.queue.length) {
      await new Promise<void>((resolve) => {
        const done = (r: { taken?: boolean } = {}) => {
          clearTimeout(timer);
          gone.removeEventListener("abort", left);
          if (line.open === done) line.open = null;
          taken = !!r.taken;
          resolve();
        };
        const left = () => done();
        const timer = setTimeout(done, this.times.wait);
        line.open = done;
        gone.addEventListener("abort", left);
        if (gone.aborted) done();
      });
    }
    if (taken) throw new Problem("Another helper is using this connection code.", 409);
    this.leaves(module, line);
    // Whoever asked is gone: keep the messages for when it's back.
    return { messages: gone.aborted ? [] : line.queue.splice(0) };
  }

  /** An answer to a question, or something the helper says by itself. */
  async say(module: string, helper: string, authorization: string | undefined, read: () => Promise<string>): Promise<unknown> {
    const line = this.enter(module, helper, authorization);
    const text = await read();
    if (text.length > MOST) throw new Problem("That message is too big. A helper's messages can be 256 kB.");
    let said: any;
    try {
      said = JSON.parse(text);
    } catch {}
    if (!said || typeof said !== "object") throw new Problem("Expected JSON.");
    if (typeof said.answer === "string") {
      const asked = line.asked.get(said.answer);
      line.asked.delete(said.answer);
      clearTimeout(asked?.timer);
      if (typeof said.error === "string") asked?.reject(new Error(said.error.slice(0, 300)));
      else asked?.resolve(said.body ?? null);
      return { ok: !!asked };
    }
    if (!line.handler) throw new Problem("The module isn't listening.", 503);
    try {
      return { body: small(await line.handler(said.body ?? null)) };
    } catch (e) {
      if (e instanceof Problem) throw e;
      console.error(`module ${module}, helper ${helper}:`, e);
      throw new Problem(messageOf(e), 502);
    }
  }

  private setConnected(module: string, line: Line, to: boolean) {
    if (line.connected === to) return;
    line.connected = to;
    this.changed(module);
  }

  private leaves(module: string, line: Line) {
    clearTimeout(line.away);
    line.away = setTimeout(() => {
      line.queue = [];
      this.giveUp(line, "The helper went away.");
      this.setConnected(module, line, false);
    }, this.times.away);
    line.away.unref();
  }

  private giveUp(line: Line, why: string) {
    for (const w of line.asked.values()) {
      clearTimeout(w.timer);
      w.reject(new Error(why));
    }
    line.asked.clear();
  }

  private hangUp(line: Line) {
    clearTimeout(line.away);
    line.queue = [];
    line.connected = false;
    this.giveUp(line, "The helper was disconnected.");
    line.open?.({});
  }
}
