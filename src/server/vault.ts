import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { Problem } from "./errors.ts";

/**
 * Locks keys before they go in the database. The secret that opens them is kept somewhere else, so a copy of the
 * database is useless by itself.
 */
export class Vault {
  private key: Buffer | null;

  constructor(secret: string | undefined) {
    if (secret !== undefined && secret.length < 16) throw new Error("KEYS_SECRET is too short. Use at least 16 random characters.");
    this.key = secret ? Buffer.from(hkdfSync("sha256", secret, "", "family-frame keys", 32)) : null;
  }

  /** The secret in a file next to an embedded database, made the first time. */
  static secretIn(file: string): string {
    mkdirSync(dirname(file), { recursive: true });
    try {
      writeFileSync(file, randomBytes(32).toString("base64url"), { flag: "wx", mode: 0o600 });
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e;
    }
    return readFileSync(file, "utf8").trim();
  }

  get ready() {
    return !!this.key;
  }

  private need() {
    if (!this.key) throw new Problem("This frame can't keep keys and private links yet: set KEYS_SECRET where it's hosted, then restart it.", 503);
    return this.key;
  }

  /** `owner` is the row it belongs to. Moved to another row, it won't open. */
  lock(text: string, owner: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", this.need(), iv).setAAD(Buffer.from(owner));
    const body = Buffer.concat([c.update(text, "utf8"), c.final()]);
    return ["v1", iv, c.getAuthTag(), body].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
  }

  open(locked: string, owner: string): string {
    const key = this.need();
    try {
      const [, iv, tag, body] = locked.split(".").map((p) => Buffer.from(p, "base64url"));
      const d = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 }).setAAD(Buffer.from(owner)).setAuthTag(tag);
      return Buffer.concat([d.update(body), d.final()]).toString("utf8");
    } catch {
      throw new Problem("This can't be opened, because the frame's KEYS_SECRET has changed. Paste the key or link in again.", 409);
    }
  }
}
